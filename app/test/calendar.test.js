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
