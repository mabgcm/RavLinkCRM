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
  getDoc,
  setDoc,
  onSnapshot,
  serverTimestamp,
} from "firebase/firestore";
import { db, auth } from "../firebase-config";
import { normalizePhone, normalizeEmail, normalizeBusinessName, normalizeName } from "./normalize";
import { buildLeadEdit } from "./leadEdit";
import { planNextStepSave } from "./nextStepPrompt";
import { normalizeCalendarSync, normalizeGoogleSync } from "./calendarSync";
import { isSurveyResponse } from "./survey";
import { translate, intlLocale } from "./i18n";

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

export const channelLogsCollection = (tenantId) =>
  collection(db, "tenants", tenantId, "channelLogs");

/**
 * Real-time subscription to the tenant's public-survey responses.
 * Anonymous survey answers land in channelLogs via the intake C gate
 * (see lib/survey.js), mixed in with other channels' C-gated entries,
 * so the query is a plain newest-first page of the log (single-field
 * orderBy — no composite index) and the survey rows are picked out
 * client-side.
 */
export function subscribeSurveyResponses(tenantId, onData, onError) {
  const q = query(channelLogsCollection(tenantId), orderBy("createdAt", "desc"), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const logs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      onData(logs.filter(isSurveyResponse));
    },
    onError
  );
}

export const callbackTestsCollection = (tenantId) =>
  collection(db, "tenants", tenantId, "callbackTests");

/**
 * Real-time subscription to the tenant's callback-test records (Barrie
 * clinic callback study). Records are written by the callbackTestIntake
 * endpoint into their own collection (see lib/callbackTest.js), so —
 * unlike survey responses — no client-side picking is needed: a plain
 * newest-first page (single-field orderBy, no composite index).
 */
export function subscribeCallbackTests(tenantId, onData, onError) {
  const q = query(callbackTestsCollection(tenantId), orderBy("createdAt", "desc"), limit(300));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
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
 * Send an email to one lead via the sendLeadEmail function (F3 front end).
 * Same ID-token POST pattern as fetchTranslations. Returns { status, body }:
 * 200 = sent (the server also writes the timeline activity, which the
 * detail panel picks up through its subscription); 501 = email sending
 * is not configured on the server yet; 400 with body.error ===
 * "lead_has_no_email" = the lead has no email address.
 */
export async function sendLeadEmail(tenantId, leadId, subject, body) {
  const user = auth.currentUser;
  if (!user) throw new Error("not-signed-in");
  const token = await user.getIdToken();
  const res = await fetch(`${FUNCTIONS_BASE}/sendLeadEmail`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ tenant: tenantId, leadId, subject, body }),
  });
  let parsed = null;
  try {
    parsed = await res.json();
  } catch {
    // non-JSON response — body stays null, caller keys off status
  }
  return { status: res.status, body: parsed };
}

/**
 * Download the tenant's leads as CSV from the exportLeads function (F10
 * front end). Same ID-token pattern. Returns { status, text } — text is
 * the CSV body on 200 and null otherwise (501 = not configured yet).
 */
export async function fetchLeadsCsv(tenantId) {
  const user = auth.currentUser;
  if (!user) throw new Error("not-signed-in");
  const token = await user.getIdToken();
  const url =
    `${FUNCTIONS_BASE}/exportLeads?type=leads` +
    `&tenant=${encodeURIComponent(tenantId)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status !== 200) return { status: res.status, text: null };
  return { status: res.status, text: await res.text() };
}

/**
 * Tenant setup-checklist state (F9): tenants/{tenantId}/settings/setup
 * holds { dismissed, done: { <stepId>: true } }. The generic tenant
 * subcollection rule lets members read/write it. Absent doc → a fresh,
 * not-dismissed, nothing-done state.
 */
export function subscribeSetupState(tenantId, onData, onError) {
  return onSnapshot(
    doc(db, "tenants", tenantId, "settings", "setup"),
    (snap) => {
      const data = snap.exists() ? snap.data() : {};
      onData({
        dismissed: Boolean(data.dismissed),
        done: data.done && typeof data.done === "object" ? data.done : {},
        // Setup-wizard progress (lib/setupWizard.js): { status, step }
        // once the wizard has ever been opened; null before that — the
        // null is what marks a never-touched setup for auto-start.
        wizard:
          data.wizard && typeof data.wizard === "object"
            ? {
                status: data.wizard.status || "in-progress",
                step: typeof data.wizard.step === "number" ? data.wizard.step : 0,
              }
            : null,
      });
    },
    onError
  );
}

/**
 * Calendar-sync settings: tenants/{tenantId}/settings/calendar holds
 * { token, enabled } for the ICS subscription feed (calendarFeed
 * function; pure helpers in lib/calendarSync.js). The token IS the
 * credential — calendar clients cannot send headers — so regenerating
 * it retires every previously shared URL at once. Same generic tenant
 * subcollection rule as settings/setup: members read/write it.
 */
export function subscribeCalendarSync(tenantId, onData, onError) {
  return onSnapshot(
    doc(db, "tenants", tenantId, "settings", "calendar"),
    (snap) => onData(normalizeCalendarSync(snap.exists() ? snap.data() : null)),
    onError
  );
}

/**
 * Google Calendar connection status: tenants/{tenantId}/settings/google
 * holds the public status the functions maintain ({ connected, email,
 * lastSyncAt, lastSyncError }). Read-only for the panel — connecting,
 * syncing and disconnecting go through the functions below (the OAuth
 * refresh token is server-only and never in Firestore client reach).
 */
export function subscribeGoogleSync(tenantId, onData, onError) {
  return onSnapshot(
    doc(db, "tenants", tenantId, "settings", "google"),
    (snap) => onData(normalizeGoogleSync(snap.exists() ? snap.data() : null)),
    onError
  );
}

/** Shared ID-token POST to a panel function. Returns { status, body }. */
async function callPanelFunction(path, tenantId, extraBody = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error("not-signed-in");
  const token = await user.getIdToken();
  const res = await fetch(`${FUNCTIONS_BASE}/${path}`, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ tenant: tenantId, ...extraBody }),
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
 * Start the Google Calendar OAuth flow: the function returns the
 * Google consent URL (state-checked server-side); the caller navigates
 * the browser to it. 501 = OAuth not configured on the server yet.
 */
export async function requestGoogleAuthUrl(tenantId) {
  return callPanelFunction("googleAuthUrl", tenantId);
}

/** Reconcile the tenant's Google calendar with its leads right now. */
export async function requestGoogleSyncNow(tenantId) {
  return callPanelFunction("googleSyncNow", tenantId);
}

/** Disconnect Google Calendar (stops the sync; the calendar stays). */
export async function requestGoogleDisconnect(tenantId) {
  return callPanelFunction("googleDisconnect", tenantId);
}

/** Merge-save calendar-sync settings (pass only the fields that change). */
export async function saveCalendarSync(tenantId, state) {
  await setDoc(
    doc(db, "tenants", tenantId, "settings", "calendar"),
    state,
    { merge: true }
  );
}

/** Merge-save setup-checklist state (pass only the fields that change). */
export async function saveSetupState(tenantId, state) {
  await setDoc(
    doc(db, "tenants", tenantId, "settings", "setup"),
    state,
    { merge: true }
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
    stageSince: now,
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
 * Format a stored timestamp as a "yyyy-mm-dd" input value (the Toronto
 * calendar day) — the shape the edit form's date input and the
 * leadEdit diff engine both speak. "" when unset.
 */
export function leadDateInputValue(ts) {
  const d = toDate(ts);
  if (!d) return "";
  return d.toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
}

const torontoDateTimeFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Toronto",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/**
 * Format a stored timestamp as a "yyyy-mm-ddThh:mm" input value (the
 * Toronto wall-clock time) — the shape the edit form's datetime-local
 * input and the leadEdit diff engine both speak for appointmentAt.
 * "" when unset.
 */
export function leadDateTimeInputValue(ts) {
  const d = toDate(ts);
  if (!d) return "";
  const parts = {};
  for (const p of torontoDateTimeFmt.formatToParts(d)) {
    if (p.type !== "literal") parts[p.type] = p.value;
  }
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/**
 * Save the detail panel's edit form: diff the raw form values against
 * the lead (lib/leadEdit.js), write only what changed, and drop an
 * "edited" activity on the timeline naming the changed fields — the
 * stored summary is composed from field keys and localized at render
 * (summaryI18n pattern 11). Granting marketing consent stamps the
 * consent time + "manual" channel, mirroring createLead; revoking it
 * keeps the historical stamp, mirroring markOptOut. Returns
 * { changed } — empty when the form matched the lead and nothing was
 * written.
 */
export async function editLead(tenantId, lead, form, actorName) {
  const current = {
    name: lead.name || "",
    businessName: lead.businessName || "",
    phone: lead.phone || "",
    email: lead.email || "",
    service: lead.service || "",
    area: lead.area || "",
    timing: lead.timing || "unknown",
    decisionMaker: lead.decisionMaker === undefined ? null : lead.decisionMaker,
    budgetSignal: lead.budgetSignal || "unknown",
    urgency: lead.urgency || "normal",
    score: lead.score || "B",
    scoreReason: lead.scoreReason || "",
    source: lead.source || "",
    sourceDetail: lead.sourceDetail || "",
    owner: lead.owner || "Unassigned",
    nextStep: lead.nextStep || "",
    nextStepAt: leadDateInputValue(lead.nextStepAt),
    appointmentAt: leadDateTimeInputValue(lead.appointmentAt),
    appointmentLink: lead.appointmentLink || "",
    language: lead.language || "EN",
    consentBasis: lead.consentBasis || "",
    marketingConsent: Boolean(lead.marketingConsent),
    summary: lead.summary || "",
    lossReason: lead.lossReason || "",
  };
  const { fields, changed, summary } = buildLeadEdit(current, form);
  if (!changed.length) return { changed };
  if (fields.marketingConsent === true && !lead.marketingConsent) {
    fields.marketingConsentAt = serverTimestamp();
    if (!lead.marketingConsentChannel) fields.marketingConsentChannel = "manual";
  }
  await updateLead(tenantId, lead.id, fields);
  await addActivity(tenantId, lead.id, {
    type: "edited",
    summary,
    actor: actorName || "user",
  });
  return { changed };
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

/** Save the tenant's full scoring object (one of the member-writable tenant fields in firestore.rules). */
export async function saveTenantScoring(tenantId, scoring) {
  await updateDoc(doc(db, "tenants", tenantId), { scoring });
}

/**
 * The tenant's business profile + notification settings from the tenant
 * doc. Used by the setup checklist (profile auto-verify) and prefilled
 * into the setup wizard, which is also where these fields are edited —
 * firestore.rules lets members update exactly this field set on the
 * tenant doc (plus stages/scoring).
 */
export function subscribeTenantInfo(tenantId, onData, onError) {
  return onSnapshot(
    doc(db, "tenants", tenantId),
    (snap) => {
      if (!snap.exists()) return onData(null);
      const d = snap.data();
      return onData({
        name: d.name || "",
        sector: d.sector || "",
        serviceAreas: d.serviceAreas || null,
        services: d.services || null,
        businessHours: d.businessHours || "",
        notifySmsTo: d.notifySmsTo || "",
        notifyEmailTo: d.notifyEmailTo || "",
        notifyPrefs:
          d.notifyPrefs && typeof d.notifyPrefs === "object" ? d.notifyPrefs : null,
      });
    },
    onError
  );
}

/**
 * Save setup-wizard business settings onto the tenant doc (name, sector,
 * serviceAreas, services, businessHours, notifySmsTo, notifyEmailTo,
 * notifyPrefs — the exact field set firestore.rules grants members).
 */
export async function saveTenantBusinessSettings(tenantId, fields) {
  await updateDoc(doc(db, "tenants", tenantId), fields);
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

export async function moveStage(tenantId, lead, stage, actorName, nextStepPatch = null) {
  // stageSince drives the follow-up automation's per-stage clocks
  // (functions/lib/followups.js); every stage change restarts them.
  const fields = { stage, stageSince: serverTimestamp() };
  if (stage === "lost" && !lead.lossReason) fields.lossReason = "Other";
  // Stage-move prompt (lib/nextStepPrompt.js): when the caller collected
  // a next step + date for the new stage, they ride along in the same
  // write — same nextStep / nextStepAt fields the edit form uses, plus
  // the nextStepNotifiedFor reset that lets the new date alert.
  if (nextStepPatch) {
    Object.assign(fields, planNextStepSave(lead, nextStepPatch).fields);
  }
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
  return d.toLocaleString(intlLocale(lang), { timeZone: "America/Toronto" });
}
