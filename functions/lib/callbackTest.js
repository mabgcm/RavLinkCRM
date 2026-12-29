"use strict";

const { FieldValue } = require("firebase-admin/firestore");

/**
 * Barrie clinic callback study — one record per test call the study
 * phone agent (ElevenLabs/Twilio) places to a clinic's voicemail.
 *
 * Records live in tenants/{tenantId}/callbackTests (written only via
 * the callbackTestIntake endpoint, functions/index.js; the panel reads
 * them with the tenant-member rules that already cover every tenant
 * subcollection). The study runs in two beats — the outbound call is
 * posted when it happens, the callback (if any) is posted when it
 * arrives — so the write path upserts on `externalId` (the agent's own
 * call id): a second POST with the same externalId updates the same
 * record instead of duplicating it.
 *
 * normalizeCallbackTest is pure and unit-tested; saveCallbackTest is
 * the thin Firestore wrapper.
 */

const CLINIC_TYPES = ["family", "dental"];

function asString(v) {
  return typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim();
}

/**
 * Parse a supplied time into a Date. Accepts ISO strings, epoch
 * millis, Date objects and Timestamp-like values ({ toDate }) — the
 * same shapes lib/intake.js accepts for appointmentAt. Unparseable
 * input → null.
 */
function parseTime(v) {
  if (v == null || v === "") return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === "number") {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof v === "string") {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : new Date(t);
  }
  if (typeof v.toDate === "function") {
    const d = v.toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
  }
  if (typeof v.seconds === "number") {
    const d = new Date(v.seconds * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** Whole-and-fractional hours between two Dates, 2 decimals; null when not computable or negative. */
function delayHoursBetween(calledAt, callbackAt) {
  if (!calledAt || !callbackAt) return null;
  const diff = callbackAt.getTime() - calledAt.getTime();
  if (Number.isNaN(diff) || diff < 0) return null;
  return Math.round((diff / 3600000) * 100) / 100;
}

/**
 * Validate + normalize one posted test-call result.
 * Required: clinicName, clinicType ("family"|"dental"), a parseable
 * calledAt. callbackReceived defaults to true when a callbackAt is
 * supplied; callbackDelayHours is always recomputed here from the two
 * timestamps so a caller-supplied value can never skew the stats.
 *
 * @returns {{record: object} | {error: string}}
 */
function normalizeCallbackTest(body) {
  const b = body && typeof body === "object" ? body : {};

  const clinicName = asString(b.clinicName);
  if (!clinicName) return { error: "clinicName is required" };

  const clinicType = asString(b.clinicType).toLowerCase();
  if (!CLINIC_TYPES.includes(clinicType)) {
    return { error: `clinicType must be one of: ${CLINIC_TYPES.join(", ")}` };
  }

  const calledAt = parseTime(b.calledAt);
  if (!calledAt) return { error: "calledAt is required and must be a parseable date/time" };

  const callbackAt = parseTime(b.callbackAt);
  const callbackReceived =
    b.callbackReceived == null ? Boolean(callbackAt) : Boolean(b.callbackReceived);

  return {
    record: {
      clinicName,
      clinicType,
      clinicPhone: asString(b.clinicPhone),
      calledAt,
      scenario: asString(b.scenario),
      ivrPath: asString(b.ivrPath),
      messageLeft: Boolean(b.messageLeft),
      callbackReceived,
      callbackAt: callbackReceived ? callbackAt : null,
      callbackDelayHours: callbackReceived ? delayHoursBetween(calledAt, callbackAt) : null,
      callbackOutcome: asString(b.callbackOutcome),
      notes: asString(b.notes),
      externalId: asString(b.externalId),
      testRecord: Boolean(b.testRecord),
    },
  };
}

/**
 * Write one normalized test-call record under the tenant, upserting on
 * externalId when the caller supplies one (outbound post first, the
 * callback update later). Returns { id, created } or { error }.
 */
async function saveCallbackTest(db, tenantId, body) {
  const { record, error } = normalizeCallbackTest(body);
  if (error) return { error };

  const col = db.collection(`tenants/${tenantId}/callbackTests`);
  const now = FieldValue.serverTimestamp();

  if (record.externalId) {
    const snap = await col.where("externalId", "==", record.externalId).limit(1).get();
    if (!snap.empty) {
      const ref = snap.docs[0].ref;
      await ref.update({ ...record, updatedAt: now });
      return { id: ref.id, created: false };
    }
  }
  const ref = await col.add({ ...record, createdAt: now, updatedAt: now });
  return { id: ref.id, created: true };
}

module.exports = {
  CLINIC_TYPES,
  parseTime,
  delayHoursBetween,
  normalizeCallbackTest,
  saveCallbackTest,
};
