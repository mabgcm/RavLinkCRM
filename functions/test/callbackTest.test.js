/**
 * Tests for the callback-study write path (functions/lib/callbackTest.js):
 * payload validation/normalization and the server-side delay
 * computation. saveCallbackTest's Firestore upsert is exercised
 * against a minimal in-memory fake. Run: node --test test/
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  parseTime,
  delayHoursBetween,
  normalizeCallbackTest,
  saveCallbackTest,
} = require("../lib/callbackTest");

const H = 3600000;
const T0 = Date.parse("2026-12-29T14:00:00Z");

const body = (overrides = {}) => ({
  clinicName: "Barrie Family Clinic",
  clinicType: "family",
  clinicPhone: "+17055550142",
  calledAt: "2026-12-29T14:00:00Z",
  scenario: "new-patient appointment",
  ivrPath: "1 > 2 > voicemail",
  messageLeft: true,
  ...overrides,
});

test("parseTime accepts ISO strings, millis and Timestamp-likes only", () => {
  assert.equal(parseTime("2026-12-29T14:00:00Z").getTime(), T0);
  assert.equal(parseTime(T0).getTime(), T0);
  assert.equal(parseTime({ seconds: T0 / 1000 }).getTime(), T0);
  assert.equal(parseTime("whenever"), null);
  assert.equal(parseTime(undefined), null);
});

test("delayHoursBetween rounds to 2 decimals and rejects negatives", () => {
  assert.equal(delayHoursBetween(new Date(T0), new Date(T0 + 2.5 * H)), 2.5);
  assert.equal(delayHoursBetween(new Date(T0), new Date(T0 - H)), null);
  assert.equal(delayHoursBetween(new Date(T0), null), null);
});

test("normalizeCallbackTest: full record with a callback", () => {
  const { record, error } = normalizeCallbackTest(
    body({ callbackAt: "2026-12-29T17:30:00Z", callbackOutcome: "Offered an appointment" })
  );
  assert.equal(error, undefined);
  assert.equal(record.clinicName, "Barrie Family Clinic");
  assert.equal(record.clinicType, "family");
  assert.equal(record.callbackReceived, true); // inferred from callbackAt
  assert.equal(record.callbackDelayHours, 3.5);
  assert.equal(record.callbackOutcome, "Offered an appointment");
  assert.equal(record.calledAt.getTime(), T0);
});

test("normalizeCallbackTest: no callback yet", () => {
  const { record } = normalizeCallbackTest(body());
  assert.equal(record.callbackReceived, false);
  assert.equal(record.callbackAt, null);
  assert.equal(record.callbackDelayHours, null);
});

test("normalizeCallbackTest: callbackReceived=false discards a stray callbackAt", () => {
  const { record } = normalizeCallbackTest(
    body({ callbackReceived: false, callbackAt: "2026-12-29T17:30:00Z" })
  );
  assert.equal(record.callbackAt, null);
  assert.equal(record.callbackDelayHours, null);
});

test("normalizeCallbackTest: caller-supplied delay is recomputed, never trusted", () => {
  const { record } = normalizeCallbackTest(
    body({ callbackAt: "2026-12-29T16:00:00Z", callbackDelayHours: 999 })
  );
  assert.equal(record.callbackDelayHours, 2);
});

test("normalizeCallbackTest: validation errors", () => {
  assert.match(normalizeCallbackTest(body({ clinicName: "  " })).error, /clinicName/);
  assert.match(normalizeCallbackTest(body({ clinicType: "walk-in" })).error, /clinicType/);
  assert.match(normalizeCallbackTest(body({ calledAt: "soon" })).error, /calledAt/);
  assert.match(normalizeCallbackTest(null).error, /clinicName/);
});

/** Minimal in-memory Firestore stand-in for the upsert test. */
function fakeDb() {
  const docs = new Map();
  let seq = 0;
  const col = {
    where(field, _op, value) {
      return {
        limit() {
          return {
            async get() {
              const hits = [...docs.entries()]
                .filter(([, d]) => d[field] === value)
                .map(([id, data]) => ({ ref: { id, update: async (patch) => docs.set(id, { ...data, ...patch }) } }));
              return { empty: hits.length === 0, docs: hits };
            },
          };
        },
      };
    },
    async add(data) {
      const id = `doc${++seq}`;
      docs.set(id, data);
      return { id };
    },
  };
  return { collection: () => col, docs };
}

test("saveCallbackTest: creates, then upserts on externalId", async () => {
  const db = fakeDb();
  const first = await saveCallbackTest(db, "ravlink", body({ externalId: "conv-1" }));
  assert.equal(first.created, true);
  assert.equal(db.docs.size, 1);

  const second = await saveCallbackTest(
    db,
    "ravlink",
    body({ externalId: "conv-1", callbackAt: "2026-12-29T18:00:00Z", callbackOutcome: "Booked" })
  );
  assert.equal(second.created, false);
  assert.equal(second.id, first.id);
  assert.equal(db.docs.size, 1);
  const stored = db.docs.get(first.id);
  assert.equal(stored.callbackReceived, true);
  assert.equal(stored.callbackDelayHours, 4);

  const invalid = await saveCallbackTest(db, "ravlink", body({ clinicName: "" }));
  assert.match(invalid.error, /clinicName/);
  assert.equal(db.docs.size, 1);
});
