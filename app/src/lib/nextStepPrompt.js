/**
 * Stage-move next-step prompt — pure helpers (no imports, so this runs
 * under `node --test`; the Firestore write lives in leads.js moveStage).
 *
 * Owner flow (2026-12-25): moving a lead to a new stage asks for the
 * next step toward that stage and the date it should happen. The text
 * comes prefilled with the stage's default below (stored English —
 * summaryI18n translateNextStep localizes the known defaults at
 * render), the date input takes the focus and starts on today
 * (Toronto). Saving writes lead.nextStep + lead.nextStepAt — the SAME
 * fields the detail edit form edits (lib/leadEdit.js) — and resets
 * lead.nextStepNotifiedFor, the stamp the functions sweep sets when
 * the date's alert has gone out (functions/lib/nextStepDue.js), so a
 * freshly set date always gets its own alert.
 *
 * Stored dates are Dates at 12:00 UTC (the leadEdit convention), so
 * the Toronto calendar day survives the Firestore round-trip; every
 * date string in this module is a Toronto "yyyy-mm-dd".
 */

/** Stored-English default next step per built-in stage. */
export const STAGE_NEXT_STEP_DEFAULTS = {
  new: "First contact — same business day",
  contacted: "Follow up and book the appointment",
  appointment: "Prepare for the appointment",
  proposal: "Follow up on the proposal",
  won: "Deliver the work and ask for a review",
  lost: "",
  nurture: "Check in and keep the conversation warm",
};

/** Prefill text for the prompt: the stage default, else the lead's own step. */
export function defaultNextStepText(stageId, lead) {
  if (Object.prototype.hasOwnProperty.call(STAGE_NEXT_STEP_DEFAULTS, stageId)) {
    return STAGE_NEXT_STEP_DEFAULTS[stageId];
  }
  return (lead && lead.nextStep) || "";
}

const torontoFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Toronto",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function partsOf(date) {
  let year = null;
  let month = null;
  let day = null;
  for (const p of torontoFmt.formatToParts(date)) {
    if (p.type === "year") year = p.value;
    else if (p.type === "month") month = p.value;
    else if (p.type === "day") day = p.value;
  }
  return year && month && day ? `${year}-${month}-${day}` : "";
}

/** Any stored timestamp shape → a Date (or null). Mirrors leads.toDate. */
export function storedToDate(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  if (value instanceof Date) return value;
  if (typeof value.seconds === "number") return new Date(value.seconds * 1000);
  if (typeof value._seconds === "number") return new Date(value._seconds * 1000);
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Stored nextStepAt → "yyyy-mm-dd" (Toronto), "" when unset. */
export function storedDateString(value) {
  const d = storedToDate(value);
  return d ? partsOf(d) : "";
}

/** Today as a Toronto "yyyy-mm-dd" — the prompt's starting date. */
export function todayDateString(now = new Date()) {
  return partsOf(now);
}

/** "yyyy-mm-dd" → the stored shape (Date at 12:00 UTC), or null. */
export function dateInputToStored(dateStr) {
  if (!dateStr) return null;
  const d = new Date(`${dateStr}T12:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Diff a prompt submission against the lead's current next step.
 * @param {object} current lead fields { nextStep, nextStepAt, nextStepNotifiedFor }
 * @param {object} patch   prompt values { text, dateStr } (raw strings)
 * @returns {{ fields: object, changed: boolean }} fields ready to merge
 *   into the moveStage update; `nextStepNotifiedFor: null` rides along
 *   on any real change so the new date can alert (a no-change save
 *   leaves the stamp untouched — the alert for that date already went).
 */
export function planNextStepSave(current, patch) {
  const text = String((patch && patch.text) ?? "").trim();
  const dateStr = String((patch && patch.dateStr) ?? "").trim();
  const curText = (current && current.nextStep) || "";
  const curDateStr = storedDateString(current && current.nextStepAt);

  const textChanged = text !== curText;
  const dateChanged = dateStr !== curDateStr;
  if (!textChanged && !dateChanged) return { fields: {}, changed: false };

  const fields = { nextStepNotifiedFor: null };
  if (textChanged) fields.nextStep = text;
  if (dateChanged) fields.nextStepAt = dateInputToStored(dateStr);
  return { fields, changed: true };
}
