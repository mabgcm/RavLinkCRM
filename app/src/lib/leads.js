import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  query,
  where,
  orderBy,
  limit,
  getDocs,
  onSnapshot,
  serverTimestamp,
} from "firebase/firestore";
import { db, auth } from "../firebase-config";
import { normalizePhone, normalizeEmail, normalizeBusinessName, normalizeName } from "./normalize";
import { translate } from "./i18n";

export const leadsCollection = (tenantId) => collection(db, "tenants", tenantId, "leads");
export const activitiesCollection = (tenantId, leadId) =>
  collection(db, "tenants", tenantId, "leads", leadId, "activities");

/** Real-time subscription to all leads of a tenant, newest first. */
export function subscribeLeads(tenantId, onData, onError) {
  const q = query(leadsCollection(tenantId), orderBy("createdAt", "desc"));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    onError
  );
}

/** Real-time subscription to one lead's activity timeline, newest first. */
export function subscribeActivities(tenantId, leadId, onData, onError) {
  const q = query(activitiesCollection(tenantId, leadId), orderBy("createdAt", "desc"));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    onError
  );
}

export const callsCollection = (tenantId) => collection(db, "tenants", tenantId, "calls");

/**
 * Real-time subscription to the tenant's call records for one lead.
 * Sorted client-side (few calls per lead) so no composite index is needed.
 * Call docs may carry `transcriptTurns` — the stored ElevenLabs transcript.
 */
export function subscribeCalls(tenantId, leadId, onData, onError) {
  const q = query(callsCollection(tenantId), where("leadId", "==", leadId));
  return onSnapshot(
    q,
    (snap) => {
      const calls = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      calls.sort((a, b) => (toDate(b.createdAt) || 0) - (toDate(a.createdAt) || 0));
      onData(calls);
    },
    onError
  );
}

const FUNCTIONS_BASE = "https://northamerica-northeast2-ravlink-crm.cloudfunctions.net";

/**
 * Fetch a transcript from the getTranscript function (fallback for calls
 * whose turns were not stored at intake). Authenticates with the signed-in
 * user's Firebase ID token. Returns { status, body } — status 501 means
 * transcript fetch is not configured on the server yet.
 */
export async function fetchTranscript(tenantId, conversationId) {
  const user = auth.currentUser;
  if (!user) throw new Error("not-signed-in");
  const token = await user.getIdToken();
  const url =
    `${FUNCTIONS_BASE}/getTranscript?tenant=${encodeURIComponent(tenantId)}` +
    `&conversationId=${encodeURIComponent(conversationId)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  let body = null;
  try {
    body = await res.json();
  } catch {
    // non-JSON response — body stays null, caller keys off status
  }
  return { status: res.status, body };
}

/**
 * Translate texts into the panel language via the translateContent
 * function. Same ID-token pattern as fetchTranscript. Returns
 * { status, body } — body.translations aligns with the input order;
 * status 502 means the translation service failed upstream.
 */
export async function fetchTranslations(tenantId, texts, targetLang) {
  const user = auth.currentUser;
  if (!user) throw new Error("not-signed-in");
  const token = await user.getIdToken();
  const res = await fetch(`${FUNCTIONS_BASE}/translateContent`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ tenant: tenantId, texts, targetLang }),
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    // non-JSON response — body stays null, caller keys off status
  }
  return { status: res.status, body };
}

/**
 * Dedup check — same rule as the server intake (plan §2.4):
 * search phoneKey first, then emailKey. Returns the existing lead or null.
 */
export async function findDuplicateLead(tenantId, { phoneKey, emailKey }) {
  const col = leadsCollection(tenantId);
  if (phoneKey) {
    const snap = await getDocs(query(col, where("phoneKey", "==", phoneKey), limit(1)));
    if (!snap.empty) return { id: snap.docs[0].id, ...snap.docs[0].data() };
  }
  if (emailKey) {
    const snap = await getDocs(query(col, where("emailKey", "==", emailKey), limit(1)));
    if (!snap.empty) return { id: snap.docs[0].id, ...snap.docs[0].data() };
  }
  return null;
}

/**
 * Create a manual lead. Applies the dedup check first — if a duplicate
 * exists, returns { duplicate } and creates nothing.
 */
export async function createLead(tenantId, form, actorName) {
  const phoneKey = normalizePhone(form.phone);
  const emailKey = normalizeEmail(form.email);
  const duplicate = await findDuplicateLead(tenantId, { phoneKey, emailKey });
  if (duplicate) return { duplicate };

  const now = serverTimestamp();
  const name = normalizeName(form.name);
  const lead = {
    name,
    businessName: form.businessName || "",
    businessKey: normalizeBusinessName(form.businessName),
    nameKey: name.toLowerCase(),
    phone: form.phone || "",
    phoneKey,
    email: form.email || "",
    emailKey,
    area: form.area || "",
    service: form.service || "",
    source: "manual",
    sourceDetail: form.sourceDetail || "",
    summary: form.summary || "",
    timing: form.timing || "unknown",
    decisionMaker: form.decisionMaker === "" ? null : form.decisionMaker,
    budgetSignal: form.budgetSignal || "unknown",
    inArea: null,
    urgency: form.urgency || "normal",
    score: form.score || "B",
    scoreReason: form.scoreReason || "",
    stage: "new",
    appointmentAt: null,
    appointmentLink: "",
    nextStep: form.nextStep || "First contact",
    nextStepAt: null,
    owner: form.owner || "Unassigned",
    consentBasis: form.marketingConsent ? "express-marketing" : "reply",
    marketingConsent: Boolean(form.marketingConsent),
    marketingConsentAt: form.marketingConsent ? now : null,
    marketingConsentChannel: form.marketingConsent ? "manual" : "",
    optOut: false,
    transcriptUrl: "",
    recordingUrl: "",
    language: form.language || "EN",
    lossReason: "",
    createdAt: now,
    updatedAt: now,
    lastActivityAt: now,
  };
  const ref = await addDoc(leadsCollection(tenantId), lead);
  await addDoc(activitiesCollection(tenantId, ref.id), {
    type: "created",
    channel: "manual",
    summary: `Lead entered manually by ${actorName || "a user"}.`,
    score: lead.score,
    scoreReason: lead.scoreReason,
    actor: actorName || "user",
    createdAt: serverTimestamp(),
  });
  return { id: ref.id };
}

export async function updateLead(tenantId, leadId, fields) {
  await updateDoc(doc(db, "tenants", tenantId, "leads", leadId), {
    ...fields,
    updatedAt: serverTimestamp(),
    lastActivityAt: serverTimestamp(),
  });
}

/**
 * The tenant's custom pipeline stages live on the tenant doc
 * (tenants/{id}.stages: [{id, label}]). Absent/empty → the caller falls
 * back to the built-in STAGES. Live subscription so every signed-in
 * member sees stage changes immediately.
 */
export function subscribeTenantStages(tenantId, onData, onError) {
  return onSnapshot(
    doc(db, "tenants", tenantId),
    (snap) => onData(snap.exists() ? snap.data().stages || null : null),
    onError
  );
}

/** Save the tenant's full stage list. Rules allow members to update ONLY this field. */
export async function saveTenantStages(tenantId, stages) {
  await updateDoc(doc(db, "tenants", tenantId), { stages });
}

/**
 * The tenant's lead-scoring overrides live on the tenant doc
 * (tenants/{id}.scoring — see functions/lib/scoring.js for the shape).
 * Absent → null and the intake gate uses its built-in defaults.
 */
export function subscribeTenantScoring(tenantId, onData, onError) {
  return onSnapshot(
    doc(db, "tenants", tenantId),
    (snap) => onData(snap.exists() ? snap.data().scoring || null : null),
    onError
  );
}

/** Save the tenant's full scoring object. Rules allow members to update ONLY stages/scoring. */
export async function saveTenantScoring(tenantId, scoring) {
  await updateDoc(doc(db, "tenants", tenantId), { scoring });
}

/**
 * Save the signed-in user's panel language on their own users/{uid} doc.
 * Rules allow a user to update ONLY the `language` field of their own doc.
 */
export async function saveUserLanguage(uid, language) {
  await updateDoc(doc(db, "users", uid), { language });
}

/**
 * Move every lead in one stage to another stage (used when a stage is
 * deleted). Batched stage-only updates — no per-lead activity entries,
 * this is housekeeping, not a pipeline event.
 */
export async function reassignStageLeads(tenantId, fromStage, toStage) {
  const snap = await getDocs(
    query(leadsCollection(tenantId), where("stage", "==", fromStage))
  );
  if (snap.empty) return 0;
  const batch = writeBatch(db);
  snap.docs.forEach((d) => {
    batch.update(d.ref, { stage: toStage, updatedAt: serverTimestamp() });
  });
  await batch.commit();
  return snap.size;
}

export async function moveStage(tenantId, lead, stage, actorName) {
  const fields = { stage };
  if (stage === "lost" && !lead.lossReason) fields.lossReason = "Other";
  await updateLead(tenantId, lead.id, fields);
  await addActivity(tenantId, lead.id, {
    type: "stage_change",
    summary: `Stage moved to ${stage}.`,
    actor: actorName || "user",
  });
}

export async function addActivity(tenantId, leadId, activity) {
  await addDoc(activitiesCollection(tenantId, leadId), {
    channel: "",
    transcriptUrl: "",
    recordingUrl: "",
    ...activity,
    createdAt: serverTimestamp(),
  });
}

export async function addNote(tenantId, leadId, text, actorName) {
  await addActivity(tenantId, leadId, {
    type: "note",
    summary: text,
    actor: actorName || "user",
  });
  await updateLead(tenantId, leadId, {}); // touch lastActivityAt
}

/** Opt-out always wins (plan §2.4): sets optOut and kills marketing consent. */
export async function markOptOut(tenantId, lead, actorName) {
  await updateLead(tenantId, lead.id, { optOut: true, marketingConsent: false });
  await addActivity(tenantId, lead.id, {
    type: "opt_out",
    summary: "Marked as opted out. No further outreach.",
    actor: actorName || "user",
  });
}

/**
 * Permanently delete a lead and everything attached to it: the activity
 * timeline (subcollection under the lead doc), the tenant-level call
 * records carrying this leadId, then the lead doc itself. Tenant members
 * may write under their tenant (firestore.rules), which includes delete.
 * Irreversible — the UI confirms before calling this.
 */
export async function deleteLead(tenantId, leadId) {
  const acts = await getDocs(activitiesCollection(tenantId, leadId));
  await Promise.all(acts.docs.map((d) => deleteDoc(d.ref)));
  const callSnap = await getDocs(query(callsCollection(tenantId), where("leadId", "==", leadId)));
  await Promise.all(callSnap.docs.map((d) => deleteDoc(d.ref)));
  await deleteDoc(doc(db, "tenants", tenantId, "leads", leadId));
}

// ------------------------------------------------------------------ display
export function toDate(ts) {
  if (!ts) return null;
  if (typeof ts.toDate === "function") return ts.toDate();
  if (ts instanceof Date) return ts;
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function leadAge(ts, lang = "en") {
  const d = toDate(ts);
  if (!d) return "";
  const mins = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60000));
  if (mins < 60) return translate(lang, "age.minutes", { n: mins });
  const h = Math.floor(mins / 60);
  if (h < 24) return translate(lang, "age.hours", { n: h });
  return translate(lang, "age.days", { n: Math.floor(h / 24) });
}

export function fmtDateTime(ts, lang = "en") {
  const d = toDate(ts);
  if (!d) return "—";
  return d.toLocaleString(lang === "tr" ? "tr-TR" : "en-CA", { timeZone: "America/Toronto" });
}
