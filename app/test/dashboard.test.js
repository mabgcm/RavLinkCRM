/**
 * Unit tests for the Today-dashboard helpers (app/src/lib/dashboard.js).
 * Run with plain node: node --test test/ (from app/).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TERMINAL_STAGES,
  isTerminalStage,
  firstNameOf,
  greetingPeriod,
  donutColor,
  stageDistribution,
  donutArcs,
  dayCounts,
  mergeAgenda,
  weekStrip,
} from "../src/lib/dashboard.js";
import { STAGES } from "../src/lib/constants.js";

// Fixed "now": Wednesday 30 Dec 2026, 10:00 local.
const NOW = new Date(2026, 11, 30, 10, 0, 0);
const at = (dayOffset, h, m = 0) => new Date(2026, 11, 30 + dayOffset, h, m);

test("terminal stages are exactly won/lost", () => {
  assert.deepEqual(TERMINAL_STAGES, ["won", "lost"]);
  assert.equal(isTerminalStage("won"), true);
  assert.equal(isTerminalStage("lost"), true);
  assert.equal(isTerminalStage("new"), false);
  assert.equal(isTerminalStage(undefined), false);
});

test("firstNameOf takes the first word of a display name", () => {
  assert.equal(firstNameOf("Matt Ali"), "Matt");
  assert.equal(firstNameOf("Matt"), "Matt");
  assert.equal(firstNameOf("  Gizem  Boz "), "Gizem");
  assert.equal(firstNameOf(""), "");
  assert.equal(firstNameOf(null), "");
  assert.equal(firstNameOf("ma.bugucam@gmail.com"), "Ma");
});

test("greetingPeriod splits the day at 12 and 17", () => {
  assert.equal(greetingPeriod(new Date(2026, 11, 30, 8, 0)), "morning");
  assert.equal(greetingPeriod(new Date(2026, 11, 30, 11, 59)), "morning");
  assert.equal(greetingPeriod(new Date(2026, 11, 30, 12, 0)), "afternoon");
  assert.equal(greetingPeriod(new Date(2026, 11, 30, 16, 59)), "afternoon");
  assert.equal(greetingPeriod(new Date(2026, 11, 30, 17, 0)), "evening");
  assert.equal(greetingPeriod(new Date(2026, 11, 30, 23, 30)), "evening");
});

test("stageDistribution counts active leads per stage, in stage order", () => {
  const leads = [
    { stage: "new" }, { stage: "new" }, { stage: "contacted" },
    { stage: "won" }, { stage: "lost" }, { stage: "nurture" },
    { stage: "proposal" },
  ];
  const { total, segments } = stageDistribution(leads, STAGES);
  assert.equal(total, 5);
  // Terminal stages are not segments (they never hold active leads).
  assert.deepEqual(
    segments.map((s) => [s.id, s.count]),
    [["new", 2], ["contacted", 1], ["appointment", 0], ["proposal", 1], ["nurture", 1]]
  );
  // Every segment carries a colour, and active neighbours differ.
  assert.ok(segments.every((s) => typeof s.color === "string" && s.color.startsWith("#")));
  assert.notEqual(segments[0].color, segments[1].color);
});

test("stageDistribution appends stage ids missing from the stage list", () => {
  const stages = [{ id: "new", label: "New" }];
  const { total, segments } = stageDistribution([{ stage: "new" }, { stage: "custom-x" }], stages);
  assert.equal(total, 2);
  assert.deepEqual(segments.map((s) => s.id), ["new", "custom-x"]);
  assert.equal(segments[1].label, "custom-x");
});

test("stageDistribution tolerates junk input", () => {
  assert.deepEqual(stageDistribution(null, null), { total: 0, segments: [] });
  assert.equal(stageDistribution([null, { stage: "won" }], STAGES).total, 0);
});

test("donutColor keeps nurture amber and shades other active stages", () => {
  assert.equal(donutColor("nurture", 3), "#FFA64D");
  assert.equal(donutColor("new", 0), "#145aff");
  assert.notEqual(donutColor("contacted", 1), donutColor("new", 0));
});

test("donutArcs partitions the ring by count", () => {
  const segments = [
    { id: "new", count: 3, color: "#111" },
    { id: "contacted", count: 0, color: "#222" },
    { id: "proposal", count: 1, color: "#333" },
  ];
  const arcs = donutArcs(segments, 4);
  assert.equal(arcs.length, 2);
  assert.deepEqual(arcs[0], { id: "new", color: "#111", count: 3, start: 0, frac: 75 });
  assert.deepEqual(arcs[1], { id: "proposal", color: "#333", count: 1, start: 75, frac: 25 });
  assert.deepEqual(donutArcs(segments, 0), []);
  assert.deepEqual(donutArcs([], 5), []);
});

test("dayCounts buckets leads and tasks for today", () => {
  const leads = [
    { stage: "new", createdAt: at(0, 9) },                       // new today
    { stage: "new", createdAt: at(-1, 9) },                      // new yesterday
    { stage: "contacted", appointmentAt: at(0, 14) },            // appointment today
    { stage: "contacted", appointmentAt: at(1, 14) },            // appointment tomorrow
    { stage: "proposal", nextStepAt: at(0, 16) },                // next step today
    { stage: "proposal", nextStepAt: at(0, 8) },                 // next step earlier today → overdue
    { stage: "won", nextStepAt: at(-2, 8) },                     // closed: ignored
    { stage: "new", nextStepAt: at(2, 8) },                      // future: ignored
  ];
  const tasks = [
    { status: "open", dueAt: at(0, 7) },                         // overdue task
    { status: "open", dueAt: at(0, 18) },                        // later today
    { status: "done", dueAt: at(-1, 7) },                        // done: ignored
    { status: "open", dueAt: at(-3, 7) },                        // overdue task
  ];
  const counts = dayCounts(leads, tasks, NOW);
  assert.equal(counts.newToday, 1);
  assert.equal(counts.appointmentsToday, 1);
  assert.equal(counts.nextStepsDueToday, 1);
  assert.equal(counts.overdueTasks, 2);
  assert.equal(counts.overdueNextSteps, 1);
  assert.equal(counts.overdue, 3);
});

test("mergeAgenda interleaves appointments and tasks by time", () => {
  const apptLead = { id: "L1", appointmentAt: at(0, 11) };
  const earlyLead = { id: "L2", appointmentAt: at(0, 9) };
  const task = { id: "T1", dueAt: at(0, 10) };
  const items = mergeAgenda([apptLead, earlyLead], [task]);
  assert.deepEqual(items.map((i) => i.kind), ["appointment", "task", "appointment"]);
  assert.deepEqual(items.map((i) => (i.lead ? i.lead.id : i.task.id)), ["L2", "T1", "L1"]);
  assert.deepEqual(mergeAgenda([{ appointmentAt: null }], [{ dueAt: null }]), []);
});

test("weekStrip covers Mon–Sun of the current week with appointment dots", () => {
  // NOW is Wed 30 Dec 2026; the week is Mon 28 Dec 2026 – Sun 3 Jan 2027.
  const leads = [
    { appointmentAt: new Date(2026, 11, 28, 9) },  // Mon
    { appointmentAt: new Date(2026, 11, 30, 9) },  // Wed (today)
    { appointmentAt: new Date(2026, 11, 30, 15) }, // Wed again
    { appointmentAt: new Date(2027, 0, 3, 9) },    // Sun
    { appointmentAt: new Date(2027, 0, 4, 9) },    // next Mon: outside
    {},
  ];
  const days = weekStrip(leads, NOW);
  assert.equal(days.length, 7);
  assert.deepEqual(days.map((d) => d.dayNum), [28, 29, 30, 31, 1, 2, 3]);
  assert.deepEqual(days.map((d) => d.appointmentCount), [1, 0, 2, 0, 0, 0, 1]);
  assert.equal(days[2].isToday, true);
  assert.equal(days.filter((d) => d.isToday).length, 1);
  assert.equal(days[0].hasAppointments, true);
  assert.equal(days[1].hasAppointments, false);
});
