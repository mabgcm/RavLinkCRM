/**
 * Callback Test records (Barrie clinic callback study). The study
 * phone agent posts one record per test call to the callbackTestIntake
 * endpoint, which stores it in tenants/{tenantId}/callbackTests
 * (functions/lib/callbackTest.js). This screen's data is NOT channel
 * logs or leads — it is that dedicated collection.
 *
 * Pure helpers only — the Firestore subscription lives in lib/leads.js
 * (subscribeCallbackTests) and the screen in
 * components/CallbackTestView.jsx.
 */

/** Milliseconds for any stored time shape (Timestamp, Date, ISO string, epoch), null when unusable. */
export function toMillis(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v instanceof Date) {
    const t = v.getTime();
    return Number.isNaN(t) ? null : t;
  }
  if (typeof v === "string") {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  if (typeof v.toMillis === "function") return v.toMillis();
  if (typeof v.toDate === "function") {
    const d = v.toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d.getTime() : null;
  }
  if (typeof v.seconds === "number") return v.seconds * 1000;
  return null;
}

/**
 * Hours between the test call and the clinic's callback. The stored
 * callbackDelayHours (computed server-side at intake) wins; when it is
 * absent the delay is derived from the two timestamps. Null when the
 * clinic has not called back or the times are unusable.
 */
export function callbackDelayHours(rec) {
  if (!rec || typeof rec !== "object" || !rec.callbackReceived) return null;
  if (typeof rec.callbackDelayHours === "number" && Number.isFinite(rec.callbackDelayHours)) {
    return rec.callbackDelayHours;
  }
  const called = toMillis(rec.calledAt);
  const back = toMillis(rec.callbackAt);
  if (called == null || back == null || back < called) return null;
  return Math.round(((back - called) / 3600000) * 100) / 100;
}

/** Median of a numeric list, null when empty. */
export function median(values) {
  const nums = (Array.isArray(values) ? values : [])
    .filter((n) => typeof n === "number" && Number.isFinite(n))
    .sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

/**
 * At-a-glance stats over a set of callback-test records:
 * - total test calls and how many got a callback;
 * - callbackRate: percent called back, rounded to 1 decimal
 *   (null when there are no tests);
 * - medianDelayHours over the records that have a delay (null when none);
 * - byType: [{ type, total, callbacks, rate }] — "family" first, then
 *   "dental", then any other stored type alphabetically (rate null
 *   only when total is 0, which cannot happen for a listed type).
 */
export function computeCallbackTestStats(records) {
  const list = Array.isArray(records) ? records : [];
  const delays = [];
  const typeMap = new Map();
  let callbackCount = 0;

  for (const rec of list) {
    if (rec && rec.callbackReceived) {
      callbackCount += 1;
      const d = callbackDelayHours(rec);
      if (d != null) delays.push(d);
    }
    const type = rec && typeof rec.clinicType === "string" && rec.clinicType ? rec.clinicType : "other";
    if (!typeMap.has(type)) typeMap.set(type, { type, total: 0, callbacks: 0 });
    const bucket = typeMap.get(type);
    bucket.total += 1;
    if (rec && rec.callbackReceived) bucket.callbacks += 1;
  }

  const order = { family: 0, dental: 1 };
  const byType = [...typeMap.values()]
    .map((b) => ({ ...b, rate: b.total ? Math.round((b.callbacks / b.total) * 1000) / 10 : null }))
    .sort(
      (a, b) =>
        (order[a.type] ?? 2) - (order[b.type] ?? 2) || a.type.localeCompare(b.type)
    );

  return {
    total: list.length,
    callbackCount,
    callbackRate: list.length ? Math.round((callbackCount / list.length) * 1000) / 10 : null,
    medianDelayHours: median(delays),
    byType,
  };
}
