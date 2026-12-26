"use strict";

const { FieldValue } = require("firebase-admin/firestore");
const {
  normalizePhone,
  normalizeEmail,
  normalizeBusinessName,
  normalizeName,
} = require("./normalize");
const { scoreLead } = require("./scoring");
const { cleanSourceContent } = require("./source");
const { findExactDuplicate, isPossibleDuplicate, mergeLeads } = require("./dedup");
const { notifyOwner, shouldNotify } = require("./notify");
const { normalizeService } = require("./serviceMap");

/** Firestore "document does not exist" failure (grpc NOT_FOUND = 5). */
function isNotFoundError(err) {
  if (!err) return false;
  if (err.code === 5 || err.code === "not-found") return true;
  return /NOT_FOUND|no document to update/i.test(err.message || "");
}

const DEFAULT_SERVICE_AREAS = [
  "Toronto", "North York", "Scarborough", "Etobicoke", "Vaughan",
  "Richmond Hill", "Markham", "Mississauga", "Brampton", "Barrie",
  "Innisfil", "Simcoe County",
];
const DEFAULT_SERVICES = [
  "website-design", "local-seo", "google-maps-seo", "google-ads",
  "meta-ads", "social-media", "ai-receptionist", "branding", "other",
];

async function loadTenantConfig(db, tenantId) {
  const snap = await db.doc(`tenants/${tenantId}`).get();
  const data = snap.exists ? snap.data() : {};
  return {
    tenant: data,
    serviceAreas: data.serviceAreas && data.serviceAreas.length ? data.serviceAreas : DEFAULT_SERVICE_AREAS,
    services: data.services && data.services.length ? data.services : DEFAULT_SERVICES,
    // Owner-set scoring overrides (panel Lead scoring dialog). scoreLead
    // sanitizes this over its defaults; absent/malformed = default rules.
    scoring: data.scoring && typeof data.scoring === "object" ? data.scoring : null,
  };
}

/**
 * Shared intake pipeline for every channel (voice, WhatsApp, site, email):
 *   normalize -> score gate -> dedup -> write lead/activity OR channel log.
 *
 * @param {FirebaseFirestore.Firestore} db
 * @param {object} args { tenantId, source, data } — data is the channel-mapped
 *   raw intake: { name, businessName, phone, email, area, service, timing,
 *   decisionMaker, budgetSignal, summary, language, urgency, complaint,
 *   sourceDetail, marketingConsent, transcriptUrl, recordingUrl,
 *   elevenLabsConversationId, durationSec, transcriptTurns, flags,
 *   sourceContent } — sourceContent is the channel's raw material
 *   (WhatsApp thread / form answers / email), cleaned by lib/source.js
 *   and stored on the activity so the panel shows the lead's origin.
 * @returns {Promise<{status: "created"|"merged"|"logged", score, reason, leadId?}>}
 */
async function processIntake(db, { tenantId, source, data }) {
  const config = await loadTenantConfig(db, tenantId);
  const now = FieldValue.serverTimestamp();
  const sourceContent = cleanSourceContent(data.sourceContent);

  const phoneKey = normalizePhone(data.phone);
  const emailKey = normalizeEmail(data.email);
  const businessKey = normalizeBusinessName(data.businessName);
  const name = normalizeName(data.name);
  // Channels send non-slug service values (site-form goal ids and labels
  // like "SEO", widget free text, AI-extracted phrases). Map to the
  // tenant's canonical slug before scoring, or a real request scores
  // "service not offered" (C) and never becomes a lead — lib/serviceMap.js.
  const service = normalizeService(data.service, config.services, data.flags);

  const scored = scoreLead(
    {
      name,
      businessName: data.businessName || "",
      phoneKey,
      emailKey,
      area: data.area || "",
      service,
      timing: data.timing,
      decisionMaker: data.decisionMaker,
      budgetSignal: data.budgetSignal,
      flags: data.flags || {},
    },
    config
  );

  // ---- C gate: never a lead, goes to the channel log with its reason. ------
  if (scored.gate === "log") {
    const logRef = await db.collection(`tenants/${tenantId}/channelLogs`).add({
      source,
      score: "C",
      scoreReason: scored.reason,
      name,
      phoneKey,
      emailKey,
      area: data.area || "",
      service,
      summary: data.summary || "",
      complaint: Boolean(data.complaint),
      rawRef: data.elevenLabsConversationId || data.rawRef || "",
      ...(sourceContent ? { sourceContent } : {}),
      createdAt: now,
    });
    if (data.complaint) {
      // Plan §2.3: complaints are owner-notified instantly, score or not.
      await notifyOwner(
        { name, businessName: data.businessName, service, area: data.area, urgency: "urgent", scoreReason: scored.reason, summary: data.summary, phone: data.phone },
        config.tenant,
        { urgent: true }
      );
    }
    return { status: "logged", score: "C", reason: scored.reason, logId: logRef.id };
  }

  // ---- Build the lead field set --------------------------------------------
  const leadFields = {
    name,
    businessName: data.businessName || "",
    businessKey,
    nameKey: name.toLowerCase(),
    phone: data.phone || "",
    phoneKey,
    email: data.email || "",
    emailKey,
    area: data.area || "",
    service,
    source,
    sourceDetail: data.sourceDetail || "",
    summary: data.summary || "",
    timing: data.timing || "unknown",
    decisionMaker: data.decisionMaker ?? null,
    budgetSignal: data.budgetSignal || "unknown",
    inArea: scored.inArea,
    urgency: data.complaint ? "urgent" : data.urgency || "normal",
    score: scored.score,
    scoreReason: scored.reason,
    stage: "new",
    stageSince: now,
    appointmentAt: null,
    appointmentLink: "",
    nextStep: scored.score === "A" ? "Call back within 15 min (business hours)" : "First contact — same business day",
    nextStepAt: null,
    owner: "Unassigned",
    consentBasis: data.marketingConsent ? "express-marketing" : "reply",
    marketingConsent: Boolean(data.marketingConsent),
    marketingConsentAt: data.marketingConsent ? now : null,
    marketingConsentChannel: data.marketingConsent ? source : "",
    optOut: false,
    transcriptUrl: data.transcriptUrl || "",
    recordingUrl: data.recordingUrl || "",
    language: data.language || "EN",
    lossReason: "",
  };

  const leadsRef = db.collection(`tenants/${tenantId}/leads`);

  // ---- Dedup: search by phone, then email, BEFORE creating anything. -------
  let existing = null;
  let matchType = null;
  if (phoneKey) {
    const snap = await leadsRef.where("phoneKey", "==", phoneKey).limit(1).get();
    if (!snap.empty) {
      existing = { id: snap.docs[0].id, ...snap.docs[0].data() };
      matchType = "phone";
    }
  }
  if (!existing && emailKey) {
    const snap = await leadsRef.where("emailKey", "==", emailKey).limit(1).get();
    if (!snap.empty) {
      existing = { id: snap.docs[0].id, ...snap.docs[0].data() };
      matchType = "email";
    }
  }

  if (existing) {
    // Ghost guard (production bug, found 2026-12-25): a dedup query hit
    // could point at a lead document that no longer exists (deleted in
    // the panel). Merging into it swallowed the submission whole — the
    // intake reported "merged" for a lead nobody could ever see, and
    // nothing reached the panel or even channelLogs. NEVER merge into a
    // document that is not verifiably there: re-read the target directly
    // and, if it is gone, log the ghost and fall through to creating a
    // fresh lead from this submission instead.
    const targetSnap = await leadsRef.doc(existing.id).get();
    if (!targetSnap.exists) {
      console.error(
        `[intake] dedup ghost: ${matchType} match pointed at missing lead ` +
          `tenants/${tenantId}/leads/${existing.id} — creating a new lead instead`
      );
      existing = null;
    } else {
      // Merge against the freshly read document, not the query snapshot.
      existing = { id: targetSnap.id, ...targetSnap.data() };
    }
  }

  if (existing) {
    try {
      // Merge: richest record survives, opt-out wins, stage never moves back.
      const merged = mergeLeads(existing, {
        ...leadFields,
        stage: existing.stage,
        // A re-contact is not a stage change: keep the original stage-entry
        // time so the follow-up planner (lib/followups.js) measures from
        // when the lead actually entered its current stage.
        stageSince: existing.stageSince || existing.updatedAt || existing.createdAt || null,
      });
      delete merged.createdAt; // createdAt is never overwritten on merge
      await leadsRef.doc(existing.id).update({
        ...merged,
        updatedAt: now,
        lastActivityAt: now,
      });
      await leadsRef.doc(existing.id).collection("activities").add({
        type: source === "voice" ? "call" : source,
        channel: source,
        summary: data.summary || `New ${source} interaction from an existing contact (dedup match).`,
        score: scored.score,
        scoreReason: scored.reason,
        transcriptUrl: data.transcriptUrl || "",
        recordingUrl: data.recordingUrl || "",
        ...(source === "voice" && data.elevenLabsConversationId
          ? { elevenLabsConversationId: data.elevenLabsConversationId }
          : {}),
        ...(sourceContent ? { sourceContent } : {}),
        actor: "agent",
        createdAt: now,
      });
      if (source === "voice" && data.elevenLabsConversationId) {
        await db.collection(`tenants/${tenantId}/calls`).add(callRecord(existing.id, data, phoneKey, now));
      }
      // Merge path: notify ONLY on a complaint. A repeat interaction from an
      // existing contact is routine — notifying on every A-score merge would
      // spam the owner with duplicates of a lead they already know about.
      // A complaint, by contrast, always needs instant attention (§2.3).
      if (data.complaint) {
        await notifyOwner(
          { ...merged, leadId: existing.id },
          config.tenant,
          { urgent: true }
        );
      }
      return { status: "merged", score: scored.score, reason: scored.reason, leadId: existing.id };
    } catch (err) {
      // The target vanished between the existence check and the write
      // (deleted in the panel in between). Do NOT let the submission die
      // with the merge — fall through and create it as a new lead.
      if (!isNotFoundError(err)) throw err;
      console.error(
        `[intake] dedup target tenants/${tenantId}/leads/${existing.id} ` +
          `vanished mid-merge — creating a new lead instead`
      );
      existing = null;
    }
  }

  // ---- New lead --------------------------------------------------------------
  const leadRef = await leadsRef.add({
    ...leadFields,
    createdAt: now,
    updatedAt: now,
    lastActivityAt: now,
  });
  await leadRef.collection("activities").add({
    type: "created",
    channel: source,
    summary: data.summary || `Lead created from ${source}.`,
    score: scored.score,
    scoreReason: scored.reason,
    transcriptUrl: data.transcriptUrl || "",
    recordingUrl: data.recordingUrl || "",
    ...(source === "voice" && data.elevenLabsConversationId
      ? { elevenLabsConversationId: data.elevenLabsConversationId }
      : {}),
    ...(sourceContent ? { sourceContent } : {}),
    actor: "agent",
    createdAt: now,
  });
  if (source === "voice" && data.elevenLabsConversationId) {
    await db.collection(`tenants/${tenantId}/calls`).add(callRecord(leadRef.id, data, phoneKey, now));
  }

  // Possible duplicate (name + business, no phone/email match): flag for a
  // human — never auto-merge (plan §2.4 rule 3).
  if (businessKey) {
    const snap = await leadsRef.where("businessKey", "==", businessKey).limit(6).get();
    for (const doc of snap.docs) {
      if (doc.id === leadRef.id) continue;
      const other = { id: doc.id, ...doc.data() };
      const dup = findExactDuplicate([other], { phoneKey, emailKey });
      if (!dup && isPossibleDuplicate({ businessKey, nameKey: name.toLowerCase() }, other)) {
        await db.collection(`tenants/${tenantId}/duplicateFlags`).add({
          leadIdA: leadRef.id,
          leadIdB: other.id,
          reason: "name+business match, no phone/email match",
          status: "open",
          createdAt: now,
        });
        break;
      }
    }
  }

  // New lead: instant owner notification when shouldNotify says so —
  // A-score, complaint-flagged, or urgent (plan §2.3). The leadId goes in
  // so the notification can carry the panel deep link.
  if (
    shouldNotify({
      score: scored.score,
      complaint: Boolean(data.complaint),
      urgency: leadFields.urgency,
    })
  ) {
    await notifyOwner(
      { ...leadFields, phone: leadFields.phone, leadId: leadRef.id },
      config.tenant,
      { urgent: Boolean(data.complaint) }
    );
  }

  return { status: "created", score: scored.score, reason: scored.reason, leadId: leadRef.id };
}

function callRecord(leadId, data, phoneKey, now) {
  const rec = {
    leadId,
    elevenLabsConversationId: data.elevenLabsConversationId || "",
    phoneKey: phoneKey || "",
    direction: "inbound",
    durationSec: typeof data.durationSec === "number" ? data.durationSec : null,
    summary: data.summary || "",
    transcriptUrl: data.transcriptUrl || "",
    recordingUrl: data.recordingUrl || "",
    createdAt: now,
  };
  // Owner request 2026-12-23: the cleaned transcript turns ARE stored on
  // the call record so the panel renders the conversation natively. Only
  // stored when the webhook payload actually carried a transcript —
  // otherwise the record stays exactly as before and the panel falls back
  // to the getTranscript function.
  if (Array.isArray(data.transcriptTurns) && data.transcriptTurns.length) {
    rec.transcriptTurns = data.transcriptTurns;
  }
  return rec;
}

module.exports = { processIntake, DEFAULT_SERVICE_AREAS, DEFAULT_SERVICES };
