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
 *   appointmentAt, appointmentLink,
 *   elevenLabsConversationId, durationSec, transcriptTurns, flags,
 *   sourceContent } — sourceContent is the channel's raw material
 *   (WhatsApp thread / form answers / email), cleaned by lib/source.js
 *   and stored on the activity so the panel shows the lead's origin.
 * @returns {Promise<{status: "created"|"merged"|"logged", score, reason, leadId?}>}
 */
/**
 * Parse a channel-supplied appointment time into a storable value.
 * Accepts ISO strings, epoch millis, Date objects and Timestamp-like
 * values ({ toDate }); the result is a Date (Firestore stores it as a
 * Timestamp, the shape the panel calendar and lib/appointmentTask.js
 * read). Anything unparseable is treated as "no appointment" (null) —
 * a bot's free-text date guess must never land on the lead as garbage.
 */
function parseAppointmentAt(v) {
  if (v == null || v === "") return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === "number") {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof v === "string") {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : new Date(t);
  }
  if (typeof v.toDate === "function") {
    const d = v.toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
  }
  if (typeof v.seconds === "number") {
    const d = new Date(v.seconds * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

async function processIntake(db, { tenantId, source, data }) {
  const config = await loadTenantConfig(db, tenantId);
  const now = FieldValue.serverTimestamp();
  const sourceContent = cleanSourceContent(data.sourceContent);

  const phoneKey = normalizePhone(data.phone);
  const emailKey = normalizeEmail(data.email);
  const businessKey = normalizeBusinessName(data.businessName);
  const name = normalizeName(data.name);

  const scored = scoreLead(
    {
      name,
      businessName: data.businessName || "",
      phoneKey,
      emailKey,
      area: data.area || "",
      service: data.service || "",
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
      service: data.service || "",
      summary: data.summary || "",
      complaint: Boolean(data.complaint),
      rawRef: data.elevenLabsConversationId || data.rawRef || "",
      ...(sourceContent ? { sourceContent } : {}),
      createdAt: now,
    });
    if (data.complaint) {
      // Plan §2.3: complaints are owner-notified instantly, score or not.
      await notifyOwner(
        { name, businessName: data.businessName, service: data.service, area: data.area, urgency: "urgent", scoreReason: scored.reason, summary: data.summary, phone: data.phone },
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
    service: data.service || "",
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
    // A booking the channel already made (voice/WhatsApp bot) lands on
    // the lead so the calendar, the Today list and the appointment task
    // see it. The stage is NOT forced to "appointment" — that decision
    // stays with the existing flow; only the fields are written.
    appointmentAt: parseAppointmentAt(data.appointmentAt),
    appointmentLink: typeof data.appointmentLink === "string" ? data.appointmentLink : "",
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
  if (phoneKey) {
    const snap = await leadsRef.where("phoneKey", "==", phoneKey).limit(1).get();
    if (!snap.empty) existing = { id: snap.docs[0].id, ...snap.docs[0].data() };
  }
  if (!existing && emailKey) {
    const snap = await leadsRef.where("emailKey", "==", emailKey).limit(1).get();
    if (!snap.empty) existing = { id: snap.docs[0].id, ...snap.docs[0].data() };
  }

  if (existing) {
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

module.exports = { processIntake, parseAppointmentAt, DEFAULT_SERVICE_AREAS, DEFAULT_SERVICES };
