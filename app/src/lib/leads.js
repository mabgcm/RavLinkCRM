import {
  collection,
  doc,
  addDoc,
  updateDoc,
  query,
  where,
  orderBy,
  limit,
  getDocs,
  onSnapshot,
  serverTimestamp,
} from "firebase/firestore";
import { db } from "../firebase-config";
import { normalizePhone, normalizeEmail, normalizeBusinessName, normalizeName } from "./normalize";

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

// ------------------------------------------------------------------ display
export function toDate(ts) {
  if (!ts) return null;
  if (typeof ts.toDate === "function") return ts.toDate();
  if (ts instanceof Date) return ts;
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function leadAge(ts) {
  const d = toDate(ts);
  if (!d) return "";
  const mins = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60000));
  if (mins < 60) return `${mins}m old`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h}h old`;
  return `${Math.floor(h / 24)}d old`;
}

export function fmtDateTime(ts) {
  const d = toDate(ts);
  if (!d) return "—";
  return d.toLocaleString("en-CA", { timeZone: "America/Toronto" });
}
