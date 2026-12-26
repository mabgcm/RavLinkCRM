"use strict";

/**
 * Appointment task planner — PURE (no Firestore).
 *
 * Every lead carries at most one booked appointment (`appointmentAt` +
 * `appointmentLink`, written by the intake / bot flows). The owner
 * should see that appointment as a work item, so followupSweep keeps
 * exactly one task per lead in sync with it:
 *
 *   task doc id:  `appt-{leadId}`        (deterministic → idempotent)
 *   kind:         "appointment"
 *   dueAt:        the appointment time
 *   link:         the meeting / calendar link, carried onto the task
 *
 * Rules:
 *   - appointment set, no task yet      → create (only when the
 *     appointment day is today or later, Toronto — a long-past
 *     appointment that was never tracked stays untracked; the no-show
 *     follow-up sequence already chases those)
 *   - appointment time or link changed  → update (a completed task
 *     reopens: a rescheduled meeting is new work)
 *   - appointment cleared               → close the open task
 *   - everything already in sync        → none
 */

const { toMillis } = require("./followups");
const { torontoDateString } = require("./nextStepDue");

const APPOINTMENT_TASK_KIND = "appointment";

function appointmentTaskId(leadId) {
  return `appt-${leadId}`;
}

/** The task fields the appointment on `lead` should produce. */
function desiredAppointmentTask(lead) {
  return {
    leadId: lead.id || "",
    leadName: lead.name || "",
    kind: APPOINTMENT_TASK_KIND,
    title: lead.nextStep ? `Appointment: ${lead.nextStep}` : "Appointment",
    link: lead.appointmentLink || "",
    dueAtMs: toMillis(lead.appointmentAt),
  };
}

/**
 * @param {object} lead plain lead fields (id, name, nextStep,
 *   appointmentAt, appointmentLink)
 * @param {object|null} existing the current `appt-{leadId}` task doc
 *   (plain fields: status, dueAt, link, title, leadName) or null
 * @param {Date|number|string|object} now
 * @returns {{action:"none"} | {action:"create"|"update", taskId:string, task:object}
 *   | {action:"close", taskId:string}}
 */
function planAppointmentTask(lead, existing, now) {
  if (!lead || typeof lead !== "object" || !lead.id) return { action: "none" };
  const taskId = appointmentTaskId(lead.id);
  const apptMs = toMillis(lead.appointmentAt);

  // Appointment cleared → an open task for it closes; anything else is
  // already history.
  if (apptMs == null) {
    if (existing && existing.status === "open") return { action: "close", taskId };
    return { action: "none" };
  }

  const desired = desiredAppointmentTask(lead);

  if (!existing) {
    // Create gate: today or later (Toronto). Same-day-but-earlier
    // still creates — the task lands overdue, which is the point.
    const apptDay = torontoDateString(lead.appointmentAt);
    const today = torontoDateString(now);
    if (!apptDay || !today || apptDay < today) return { action: "none" };
    return { action: "create", taskId, task: desired };
  }

  const changed =
    toMillis(existing.dueAt) !== apptMs ||
    (existing.link || "") !== desired.link ||
    (existing.title || "") !== desired.title ||
    (existing.leadName || "") !== desired.leadName;

  if (!changed) return { action: "none" };
  // A change always (re)opens the task — even a previously completed
  // one, because a moved meeting is new work.
  return { action: "update", taskId, task: desired };
}

module.exports = { planAppointmentTask, desiredAppointmentTask, appointmentTaskId, APPOINTMENT_TASK_KIND };
