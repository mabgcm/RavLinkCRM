/**
 * Unit tests for the pure calendar helpers (app/src/lib/calendar.js).
 * Run with plain node: node --test test/
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMonth, monthMatrix, appointmentsByDay, dayKey, shiftMonth } from "../src/lib/calendar.js";

const now = new Date(2026, 11, 25, 12, 0, 0); // Fri 25 Dec 2026

test("dayKey formats local dates and rejects junk", () => {
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 30)), "2026-01-05");
  assert.equal(dayKey({ toDate: () => new Date(2026, 11, 25) }), "2026-12-25");
  assert.equal(dayKey(null), null);
  assert.equal(dayKey("nope"), null);
});

test("appointmentsByDay groups by local day and sorts by time", () => {
  const items = [
    { id: "late", appointmentAt: new Date(2026, 11, 25, 15) },
    { id: "early", appointmentAt: new Date(2026, 11, 25, 9) },
    { id: "other", appointmentAt: new Date(2026, 11, 26, 9) },
    { id: "none", appointmentAt: null },
    { id: "missing" },
  ];
  const byDay = appointmentsByDay(items);
  assert.deepEqual(byDay["2026-12-25"].map((i) => i.id), ["early", "late"]);
  assert.deepEqual(byDay["2026-12-26"].map((i) => i.id), ["other"]);
  assert.deepEqual(Object.keys(byDay).sort(), ["2026-12-25", "2026-12-26"]);
  assert.deepEqual(appointmentsByDay(null), {});
});

test("buildMonth: December 2026 starts on Monday 30 Nov and covers the 31st", () => {
  const weeks = buildMonth(2026, 11, {}, now);
  assert.ok(weeks.length >= 5 && weeks.length <= 6);
  for (const week of weeks) assert.equal(week.length, 7);
  const first = weeks[0][0];
  assert.equal(first.date.getDay(), 1, "grid starts on a Monday");
  assert.equal(first.key, "2026-11-30");
  assert.equal(first.inMonth, false);
  const flat = weeks.flat();
  const dec25 = flat.find((c) => c.key === "2026-12-25");
  assert.equal(dec25.inMonth, true);
  assert.equal(dec25.isToday, true);
  assert.equal(flat.filter((c) => c.inMonth).length, 31);
  assert.equal(flat.find((c) => c.key === "2026-12-24").isToday, false);
});

test("buildMonth: February 2027 fits exactly 4 weeks (starts Mon 1 Feb, 28 days)", () => {
  const weeks = buildMonth(2027, 1, {}, now);
  assert.equal(weeks.length, 4);
  assert.equal(weeks[0][0].key, "2027-02-01");
  assert.equal(weeks[3][6].key, "2027-02-28");
  assert.ok(weeks.flat().every((c) => c.inMonth));
});

test("buildMonth attaches appointments from the byDay map", () => {
  const byDay = appointmentsByDay([{ id: "a", appointmentAt: new Date(2026, 11, 25, 10) }]);
  const weeks = buildMonth(2026, 11, byDay, now);
  const cell = weeks.flat().find((c) => c.key === "2026-12-25");
  assert.deepEqual(cell.appointments.map((a) => a.id), ["a"]);
  assert.deepEqual(weeks.flat().find((c) => c.key === "2026-12-24").appointments, []);
});

test("monthMatrix matches buildMonth", () => {
  assert.deepEqual(
    monthMatrix(2026, 11, {}, now).map((w) => w.map((c) => c.key)),
    buildMonth(2026, 11, {}, now).map((w) => w.map((c) => c.key))
  );
});

test("shiftMonth crosses year boundaries both ways", () => {
  assert.deepEqual(shiftMonth(2026, 11, 1), { year: 2027, month: 0 });
  assert.deepEqual(shiftMonth(2027, 0, -1), { year: 2026, month: 11 });
  assert.deepEqual(shiftMonth(2026, 5, 0), { year: 2026, month: 5 });
  assert.deepEqual(shiftMonth(2026, 5, 12), { year: 2027, month: 5 });
});

test("shiftDays moves by whole local days across month/year edges", async () => {
  const { shiftDays } = await import("../src/lib/calendar.js");
  const d = shiftDays(new Date(2026, 11, 30, 15, 45), 3);
  assert.equal(d.getFullYear(), 2027);
  assert.equal(d.getMonth(), 0);
  assert.equal(d.getDate(), 2);
  assert.equal(d.getHours(), 0);
  const back = shiftDays(new Date(2027, 0, 2), -7);
  assert.equal(back.getFullYear(), 2026);
  assert.equal(back.getMonth(), 11);
  assert.equal(back.getDate(), 26);
  assert.equal(shiftDays(null, 1), null);
  assert.equal(shiftDays("nope", 1), null);
});

test("nextStepsByDay groups by local day of nextStepAt and sorts by time", async () => {
  const { nextStepsByDay } = await import("../src/lib/calendar.js");
  const items = [
    { id: "late", nextStepAt: new Date(2026, 11, 25, 15) },
    { id: "early", nextStepAt: new Date(2026, 11, 25, 9) },
    { id: "apptOnly", appointmentAt: new Date(2026, 11, 25, 10) },
    { id: "none", nextStepAt: null },
    { id: "missing" },
  ];
  const byDay = nextStepsByDay(items);
  assert.deepEqual(byDay["2026-12-25"].map((i) => i.id), ["early", "late"]);
  assert.deepEqual(Object.keys(byDay), ["2026-12-25"]);
  assert.deepEqual(nextStepsByDay(null), {});
});

test("buildMonth and buildWeek attach nextSteps alongside appointments", async () => {
  const { buildMonth, buildWeek, appointmentsByDay, nextStepsByDay } = await import("../src/lib/calendar.js");
  const leads = [
    { id: "both", appointmentAt: new Date(2026, 11, 25, 10), nextStepAt: new Date(2026, 11, 25, 9) },
    { id: "stepOnly", nextStepAt: new Date(2026, 11, 30, 14) },
  ];
  const byDay = appointmentsByDay(leads);
  const stepsByDay = nextStepsByDay(leads);
  const weeks = buildMonth(2026, 11, byDay, now, stepsByDay);
  const dec25 = weeks.flat().find((c) => c.key === "2026-12-25");
  assert.deepEqual(dec25.appointments.map((a) => a.id), ["both"]);
  assert.deepEqual(dec25.nextSteps.map((a) => a.id), ["both"]);
  // Without the steps map, cells default to no next steps.
  const plain = buildMonth(2026, 11, byDay, now);
  assert.deepEqual(plain.flat().find((c) => c.key === "2026-12-25").nextSteps, []);

  const cells = buildWeek(new Date(2026, 11, 30, 12), byDay, new Date(2026, 11, 30, 12), stepsByDay);
  const dec30 = cells.find((c) => c.key === "2026-12-30");
  assert.deepEqual(dec30.nextSteps.map((a) => a.id), ["stepOnly"]);
  assert.deepEqual(dec30.appointments, []);
});

test("buildWeek returns the Monday–Sunday week containing the date", async () => {
  const { buildWeek, appointmentsByDay } = await import("../src/lib/calendar.js");
  const byDay = appointmentsByDay([
    { id: "mon", appointmentAt: new Date(2026, 11, 28, 9) },
    { id: "wed", appointmentAt: new Date(2026, 11, 30, 14) },
    { id: "sun", appointmentAt: new Date(2027, 0, 3, 10) },
    { id: "outside", appointmentAt: new Date(2027, 0, 4, 10) },
  ]);
  // Wednesday 30 Dec 2026 → Mon 28 Dec 2026 … Sun 3 Jan 2027.
  const cells = buildWeek(new Date(2026, 11, 30, 12), byDay, new Date(2026, 11, 30, 12));
  assert.equal(cells.length, 7);
  assert.deepEqual(
    cells.map((c) => c.key),
    ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]
  );
  assert.deepEqual(cells.map((c) => c.appointments.map((a) => a.id)), [["mon"], [], ["wed"], [], [], [], ["sun"]]);
  assert.equal(cells[2].isToday, true);
  assert.equal(cells.filter((c) => c.isToday).length, 1);
  // A Sunday belongs to the week that started the previous Monday.
  const sundayWeek = buildWeek(new Date(2027, 0, 3, 9), {}, new Date(2026, 11, 30));
  assert.equal(sundayWeek[0].key, "2026-12-28");
  assert.equal(sundayWeek[6].key, "2027-01-03");
});
