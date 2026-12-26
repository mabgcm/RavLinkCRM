/**
 * Unit tests for the pure reporting aggregation (app/src/lib/reporting.js).
 * Run with plain node: node --test test/
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { computeReport } from "../src/lib/reporting.js";

const STAGES = [
  { id: "new", label: "New" },
  { id: "contacted", label: "Contacted" },
  { id: "appointment", label: "Appointment Booked" },
  { id: "proposal", label: "Proposal Sent" },
  { id: "won", label: "Won" },
  { id: "lost", label: "Lost" },
  { id: "nurture", label: "Nurture" },
];

const now = new Date(2026, 11, 25, 12, 0, 0);
const daysAgo = (n, h = 0) => new Date(now.getTime() - n * 86400000 + h * 3600000);

const leads = [
  // in "proposal": reached new/contacted/appointment/proposal
  { id: "1", stage: "proposal", score: "A", source: "site", createdAt: daysAgo(2), updatedAt: daysAgo(1), nextStepAt: daysAgo(1) },
  // won
  { id: "2", stage: "won", score: "A", source: "voice", createdAt: daysAgo(10), updatedAt: daysAgo(8) },
  // lost with a reason
  { id: "3", stage: "lost", score: "B", source: "voice", lossReason: "Price", createdAt: daysAgo(40), updatedAt: daysAgo(39) },
  // still new, old — outside a 7-day period
  { id: "4", stage: "new", score: "B", source: "site", createdAt: daysAgo(20), updatedAt: daysAgo(20), nextStepAt: daysAgo(2) },
  // contacted, no source/score edge cases
  { id: "5", stage: "contacted", score: "B", source: "referral", createdAt: daysAgo(1), updatedAt: new Date(now.getTime() - 12 * 3600000) },
  // lost without a reason → "Other"
  { id: "6", stage: "lost", score: "A", source: "site", createdAt: daysAgo(3), updatedAt: daysAgo(2) },
];

test("totals and newInPeriod respect the period window", () => {
  const all = computeReport(leads, { days: null, now, stages: STAGES });
  assert.equal(all.total, 6);
  assert.equal(all.newInPeriod, 6);
  const week = computeReport(leads, { days: 7, now, stages: STAGES });
  assert.equal(week.total, 6);
  assert.equal(week.newInPeriod, 3); // ids 1, 5, 6
  const month = computeReport(leads, { days: 30, now, stages: STAGES });
  assert.equal(month.newInPeriod, 5); // all but id 3 (40 days)
});

test("byStage is 0-filled for known stages and counts current stages", () => {
  const r = computeReport(leads, { days: null, now, stages: STAGES });
  assert.equal(r.byStage.new, 1);
  assert.equal(r.byStage.contacted, 1);
  assert.equal(r.byStage.proposal, 1);
  assert.equal(r.byStage.won, 1);
  assert.equal(r.byStage.lost, 2);
  assert.equal(r.byStage.appointment, 0);
  assert.equal(r.byStage.nurture, 0);
});

test("byScore counts A and B", () => {
  const r = computeReport(leads, { days: null, now, stages: STAGES });
  assert.deepEqual(r.byScore, { A: 3, B: 3 });
});

test("bySource carries count, aCount and wonCount", () => {
  const r = computeReport(leads, { days: null, now, stages: STAGES });
  assert.deepEqual(r.bySource.site, { count: 3, aCount: 2, wonCount: 0 });
  assert.deepEqual(r.bySource.voice, { count: 2, aCount: 1, wonCount: 1 });
  assert.deepEqual(r.bySource.referral, { count: 1, aCount: 0, wonCount: 0 });
});

test("lossReasons counts lost leads only, missing reason becomes Other", () => {
  const r = computeReport(leads, { days: null, now, stages: STAGES });
  assert.deepEqual(r.lossReasons, { Price: 1, Other: 1 });
});

test("conversion: reached is based on the current stage's position; won reaches all", () => {
  const r = computeReport(leads, { days: null, now, stages: STAGES });
  const byPair = Object.fromEntries(r.conversion.map((c) => [`${c.from}->${c.to}`, c]));
  // Funnel chain excludes won/lost/nurture; lost counts as reached only
  // for the first stage, won counts everywhere and closes the chain.
  assert.deepEqual(
    r.conversion.map((c) => `${c.from}->${c.to}`),
    ["new->contacted", "contacted->appointment", "appointment->proposal", "proposal->won"]
  );
  assert.equal(byPair["new->contacted"].reachedFrom, 6); // everyone entered
  assert.equal(byPair["new->contacted"].reachedTo, 3); // ids 1 (proposal), 2 (won), 5 (contacted)
  assert.equal(byPair["new->contacted"].rate, 3 / 6);
  assert.equal(byPair["contacted->appointment"].reachedTo, 2); // ids 1, 2
  assert.equal(byPair["appointment->proposal"].rate, 1);
  assert.equal(byPair["proposal->won"].reachedFrom, 2);
  assert.equal(byPair["proposal->won"].reachedTo, 1);
  assert.equal(byPair["proposal->won"].rate, 1 / 2);
});

test("avgFirstTouchHours averages (updatedAt-createdAt) for leads past new, else null", () => {
  const r = computeReport(leads, { days: null, now, stages: STAGES });
  // leads past new: 1 (24h), 2 (48h), 3 (24h), 5 (12h), 6 (24h) → 26.4h
  assert.ok(Math.abs(r.avgFirstTouchHours - 26.4) < 1e-9, `got ${r.avgFirstTouchHours}`);
  const onlyNew = computeReport([{ id: "x", stage: "new", createdAt: daysAgo(1), updatedAt: daysAgo(1) }], { now, stages: STAGES });
  assert.equal(onlyNew.avgFirstTouchHours, null);
});

test("openOverdue counts open leads with a past nextStepAt only", () => {
  const r = computeReport(leads, { days: null, now, stages: STAGES });
  assert.equal(r.openOverdue, 2); // ids 1 and 4; won/lost excluded
});

test("empty input produces a zeroed report", () => {
  const r = computeReport([], { days: 30, now, stages: STAGES });
  assert.equal(r.total, 0);
  assert.equal(r.newInPeriod, 0);
  assert.equal(r.avgFirstTouchHours, null);
  assert.equal(r.openOverdue, 0);
  assert.deepEqual(r.byScore, { A: 0, B: 0 });
  assert.ok(r.conversion.every((c) => c.rate === 0));
});
