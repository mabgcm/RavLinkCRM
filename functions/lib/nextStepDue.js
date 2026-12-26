"use strict";

/**
 * Next-step date alerts — PURE planner (no Firestore, no sending).
 *
 * The panel stores a lead's next step as `nextStep` (text) +
 * `nextStepAt` (timestamp; the edit form writes it as a Date at 12:00
 * UTC so the Toronto calendar day survives the round-trip). When the
 * Toronto calendar day of `nextStepAt` IS today and the lead is still
 * on an open stage, the owner is reminded once for that date:
 * followupSweep creates the panel task + sends the notification, then
 * stamps `nextStepNotifiedFor` with the date string so the same date
 * never alerts twice. The panel resets that stamp whenever the step
 * text or its date is edited (app/src/lib/nextStepPrompt.js), so a
 * newly set date always gets its own alert.
 *
 * Past dates do NOT alert here — they surface as overdue in the
 * panel's Today view ("Next steps due"), which reads `nextStepAt`
 * directly. Alerting late, every day, would just be noise.
 */

const { toMillis } = require("./followups");

const CLOSED_STAGES = new Set(["won", "lost"]);

const torontoFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Toronto",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * "yyyy-mm-dd" in America/Toronto for any stored timestamp shape
 * (Firestore Timestamp, Date, epoch ms, ISO string, { seconds }).
 * null when the value is missing or unparseable.
 */
function torontoDateString(value) {
  const ms = toMillis(value);
  if (ms == null) return null;
  const parts = torontoFmt.formatToParts(new Date(ms));
  let year = null;
  let month = null;
  let day = null;
  for (const p of parts) {
    if (p.type === "year") year = p.value;
    else if (p.type === "month") month = p.value;
    else if (p.type === "day") day = p.value;
  }
  if (!year || !month || !day) return null;
  return `${year}-${month}-${day}`;
}

/**
 * Decide whether `lead` gets its next-step alert at `now`.
 * @returns {null | { dateStr: string }} the Toronto date string the
 *   alert is for (also the value stamped into nextStepNotifiedFor).
 */
function planNextStepAlert(lead, now) {
  if (!lead || typeof lead !== "object") return null;
  if (CLOSED_STAGES.has(lead.stage)) return null;
  const dateStr = torontoDateString(lead.nextStepAt);
  if (!dateStr) return null;
  const todayStr = torontoDateString(now);
  if (!todayStr || dateStr !== todayStr) return null;
  if (lead.nextStepNotifiedFor === dateStr) return null;
  return { dateStr };
}

module.exports = { torontoDateString, planNextStepAlert, CLOSED_STAGES };
