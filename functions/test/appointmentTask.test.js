"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { planAppointmentTask, appointmentTaskId } = require("../lib/appointmentTask");

// "Now": 2026-12-25 10:00 Toronto (EST).
const NOW = new Date("2026-12-25T15:00:00.000Z");
const APPT = new Date("2026-12-28T15:00:00.000Z"); // Dec 28, 10:00 Toronto
const LINK = "https://calendar.google.com/event/abc";

function lead(over = {}) {
  return {
    id: "lead123",
    name: "Jane Owner",
    nextStep: "First contact — same business day",
    appointmentAt: APPT,
    appointmentLink: LINK,
    ...over,
  };
}

/** The task doc the create plan would have written, as read back. */
function existingFromPlan(l, over = {}) {
  const plan = planAppointmentTask(l, null, NOW);
  assert.equal(plan.action, "create");
  return {
    leadId: plan.task.leadId,
    leadName: plan.task.leadName,
    kind: plan.task.kind,
    title: plan.task.title,
    link: plan.task.link,
    dueAt: new Date(plan.task.dueAtMs),
    status: "open",
    ...over,
  };
}

test("appointmentTaskId is deterministic per lead", () => {
  assert.equal(appointmentTaskId("lead123"), "appt-lead123");
});

test("appointment set, no task yet -> create carrying time and link", () => {
  const plan = planAppointmentTask(lead(), null, NOW);
  assert.equal(plan.action, "create");
  assert.equal(plan.taskId, "appt-lead123");
  assert.equal(plan.task.kind, "appointment");
  assert.equal(plan.task.dueAtMs, APPT.getTime());
  assert.equal(plan.task.link, LINK);
  assert.equal(plan.task.leadName, "Jane Owner");
  assert.match(plan.task.title, /Appointment:/);
});

test("create is idempotent: planning against the created task is a no-op", () => {
  const l = lead();
  const existing = existingFromPlan(l);
  assert.deepEqual(planAppointmentTask(l, existing, NOW), { action: "none" });
});

test("appointment moved -> update with the new time", () => {
  const l = lead();
  const existing = existingFromPlan(l);
  const moved = lead({ appointmentAt: new Date("2026-12-29T16:00:00.000Z") });
  const plan = planAppointmentTask(moved, existing, NOW);
  assert.equal(plan.action, "update");
  assert.equal(plan.task.dueAtMs, Date.parse("2026-12-29T16:00:00.000Z"));
  assert.equal(plan.task.link, LINK);
});

test("link changed -> update carries the new link", () => {
  const l = lead();
  const existing = existingFromPlan(l);
  const relinked = lead({ appointmentLink: "https://zoom.us/j/999" });
  const plan = planAppointmentTask(relinked, existing, NOW);
  assert.equal(plan.action, "update");
  assert.equal(plan.task.link, "https://zoom.us/j/999");
});

test("appointment cleared -> the open task closes; done/absent stay quiet", () => {
  const l = lead();
  const existing = existingFromPlan(l);
  const cleared = lead({ appointmentAt: null, appointmentLink: "" });
  assert.deepEqual(planAppointmentTask(cleared, existing, NOW), {
    action: "close",
    taskId: "appt-lead123",
  });
  assert.deepEqual(planAppointmentTask(cleared, { ...existing, status: "done" }, NOW), {
    action: "none",
  });
  assert.deepEqual(planAppointmentTask(cleared, null, NOW), { action: "none" });
});

test("a completed task for the same appointment stays done; a change reopens it", () => {
  const l = lead();
  const done = existingFromPlan(l, { status: "done" });
  assert.deepEqual(planAppointmentTask(l, done, NOW), { action: "none" });
  const moved = lead({ appointmentAt: new Date("2026-12-30T15:00:00.000Z") });
  assert.equal(planAppointmentTask(moved, done, NOW).action, "update");
});

test("long-past appointment with no task is not created; same-day earlier still is", () => {
  const past = lead({ appointmentAt: new Date("2026-12-20T15:00:00.000Z") });
  assert.deepEqual(planAppointmentTask(past, null, NOW), { action: "none" });
  // today 08:00 Toronto, "now" is 10:00 — creates, lands overdue
  const earlierToday = lead({ appointmentAt: new Date("2026-12-25T13:00:00.000Z") });
  assert.equal(planAppointmentTask(earlierToday, null, NOW).action, "create");
});

test("no lead / no id -> none", () => {
  assert.deepEqual(planAppointmentTask(null, null, NOW), { action: "none" });
  assert.deepEqual(planAppointmentTask({ appointmentAt: APPT }, null, NOW), { action: "none" });
});
