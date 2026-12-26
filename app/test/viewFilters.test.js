/**
 * Unit tests for the saved-view / extra-filter logic
 * (app/src/lib/viewFilters.js). Run with plain node: node --test test/
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyView, applyFilters, startOfWeekMs } from "../src/lib/viewFilters.js";

// Friday 25 Dec 2026, noon local. That week's Monday is 21 Dec.
const now = new Date(2026, 11, 25, 12, 0, 0);
const hoursAgo = (h) => new Date(now.getTime() - h * 3600000);

const leads = [
  { id: "freshA", score: "A", stage: "new", source: "site", createdAt: hoursAgo(2), lastActivityAt: hoursAgo(1) },
  { id: "oldA", score: "A", stage: "contacted", source: "voice", createdAt: hoursAgo(24 * 20), lastActivityAt: hoursAgo(30) },
  { id: "oldB", score: "B", stage: "new", source: "site", createdAt: hoursAgo(24 * 20), lastActivityAt: hoursAgo(24) },
  { id: "weekB", score: "B", stage: "proposal", source: "referral", createdAt: new Date(2026, 11, 22, 9), lastActivityAt: hoursAgo(3) },
  { id: "noStamp", score: "B", stage: "new", source: "manual" },
];

const ids = (list) => list.map((l) => l.id);

test("applyView all returns everything, unknown view behaves like all", () => {
  assert.deepEqual(ids(applyView(leads, "all", now)), ids(leads));
  assert.deepEqual(ids(applyView(leads, "bogus", now)), ids(leads));
});

test("applyView scoreA keeps only A leads", () => {
  assert.deepEqual(ids(applyView(leads, "scoreA", now)), ["freshA", "oldA"]);
});

test("applyView untouched24h: last activity at least 24h ago (boundary inclusive)", () => {
  // oldB is exactly 24h old → untouched; noStamp has no stamp → untouched.
  assert.deepEqual(ids(applyView(leads, "untouched24h", now)), ["oldA", "oldB", "noStamp"]);
});

test("applyView untouched24h falls back to createdAt when lastActivityAt is missing", () => {
  const list = [{ id: "x", createdAt: hoursAgo(48) }, { id: "y", createdAt: hoursAgo(2) }];
  assert.deepEqual(ids(applyView(list, "untouched24h", now)), ["x"]);
});

test("startOfWeekMs returns Monday 00:00 local", () => {
  const monday = new Date(startOfWeekMs(now.getTime()));
  assert.equal(monday.getDay(), 1);
  assert.equal(monday.getDate(), 21);
  assert.equal(monday.getHours(), 0);
  // A Sunday belongs to the week that started the previous Monday.
  const sunday = new Date(2026, 11, 27, 15); // 27 Dec 2026 is a Sunday
  assert.equal(new Date(startOfWeekMs(sunday.getTime())).getDate(), 21);
});

test("applyView thisWeek keeps leads created since Monday 00:00", () => {
  assert.deepEqual(ids(applyView(leads, "thisWeek", now)), ["freshA", "weekB"]);
});

test("applyFilters combines stage + source + score with AND", () => {
  assert.deepEqual(ids(applyFilters(leads, { stage: "new" })), ["freshA", "oldB", "noStamp"]);
  assert.deepEqual(ids(applyFilters(leads, { stage: "new", source: "site" })), ["freshA", "oldB"]);
  assert.deepEqual(ids(applyFilters(leads, { stage: "new", source: "site", score: "A" })), ["freshA"]);
  assert.deepEqual(ids(applyFilters(leads, { score: "A" })), ["freshA", "oldA"]);
});

test("applyFilters treats empty / 'all' / missing fields as no filter", () => {
  assert.deepEqual(ids(applyFilters(leads, {})), ids(leads));
  assert.deepEqual(ids(applyFilters(leads, { stage: "all", source: "", score: null })), ids(leads));
  assert.deepEqual(ids(applyFilters(leads)), ids(leads));
});

test("applyView / applyFilters are safe on non-array input", () => {
  assert.deepEqual(applyView(null, "scoreA", now), []);
  assert.deepEqual(applyFilters(undefined, { stage: "new" }), []);
});
