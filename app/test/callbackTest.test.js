/**
 * Tests for the callback-test helpers (app/src/lib/callbackTest.js):
 * delay derivation and the at-a-glance stats the Callback Test view
 * shows. Run with plain node: node --test test/
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  toMillis,
  callbackDelayHours,
  median,
  computeCallbackTestStats,
} from "../src/lib/callbackTest.js";

const H = 3600000;
const T0 = Date.parse("2026-12-29T14:00:00Z");

const rec = (overrides = {}) => ({
  clinicName: "Barrie Family Clinic",
  clinicType: "family",
  calledAt: new Date(T0),
  messageLeft: true,
  callbackReceived: false,
  ...overrides,
});

test("toMillis handles the stored time shapes", () => {
  assert.equal(toMillis(new Date(T0)), T0);
  assert.equal(toMillis(T0), T0);
  assert.equal(toMillis("2026-12-29T14:00:00Z"), T0);
  assert.equal(toMillis({ seconds: T0 / 1000 }), T0);
  assert.equal(toMillis({ toDate: () => new Date(T0) }), T0);
  assert.equal(toMillis(null), null);
  assert.equal(toMillis("not a date"), null);
});

test("callbackDelayHours prefers the stored value, else derives it", () => {
  assert.equal(
    callbackDelayHours(rec({ callbackReceived: true, callbackDelayHours: 5.5, callbackAt: new Date(T0 + 9 * H) })),
    5.5
  );
  assert.equal(
    callbackDelayHours(rec({ callbackReceived: true, callbackAt: new Date(T0 + 3 * H) })),
    3
  );
  assert.equal(callbackDelayHours(rec({ callbackReceived: false, callbackAt: new Date(T0 + 3 * H) })), null);
  assert.equal(callbackDelayHours(rec({ callbackReceived: true, callbackAt: new Date(T0 - H) })), null);
  assert.equal(callbackDelayHours(null), null);
});

test("median of empty, odd and even lists", () => {
  assert.equal(median([]), null);
  assert.equal(median([4]), 4);
  assert.equal(median([1, 9, 2]), 2);
  assert.equal(median([1, 2, 3, 10]), 2.5);
});

test("computeCallbackTestStats: totals, rate, median delay, by type", () => {
  const stats = computeCallbackTestStats([
    rec({ callbackReceived: true, callbackAt: new Date(T0 + 2 * H) }),
    rec({ callbackReceived: true, callbackAt: new Date(T0 + 6 * H) }),
    rec({}),
    rec({ clinicType: "dental", callbackReceived: true, callbackAt: new Date(T0 + 26 * H) }),
    rec({ clinicType: "dental" }),
  ]);
  assert.equal(stats.total, 5);
  assert.equal(stats.callbackCount, 3);
  assert.equal(stats.callbackRate, 60);
  assert.equal(stats.medianDelayHours, 6);
  assert.deepEqual(stats.byType, [
    { type: "family", total: 3, callbacks: 2, rate: 66.7 },
    { type: "dental", total: 2, callbacks: 1, rate: 50 },
  ]);
});

test("computeCallbackTestStats: empty input", () => {
  const stats = computeCallbackTestStats([]);
  assert.equal(stats.total, 0);
  assert.equal(stats.callbackRate, null);
  assert.equal(stats.medianDelayHours, null);
  assert.deepEqual(stats.byType, []);
  assert.deepEqual(computeCallbackTestStats(null).byType, []);
});
