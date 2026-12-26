/**
 * Saved views + extra filters for the lead list — pure functions, no
 * imports, unit-tested under plain `node --test`.
 *
 * Date fields arrive as Firestore Timestamps (toDate()), Dates, epoch-ms
 * numbers, ISO strings or { seconds } shapes — normalised by timeMs().
 *
 * "Untouched" is measured on lastActivityAt, falling back to updatedAt,
 * then createdAt (older leads may not carry lastActivityAt).
 */

export function timeMs(value) {
  if (value == null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof value === "string") {
    const ms = new Date(value).getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof value.toDate === "function") {
    const d = value.toDate();
    const ms = d instanceof Date ? d.getTime() : new Date(d).getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof value.seconds === "number") return value.seconds * 1000 + Math.floor((value.nanoseconds || 0) / 1e6);
  if (typeof value._seconds === "number") return value._seconds * 1000;
  return null;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const VIEW_IDS = ["all", "scoreA", "untouched24h", "thisWeek"];

export function lastActivityMs(lead) {
  if (!lead) return null;
  return timeMs(lead.lastActivityAt) ?? timeMs(lead.updatedAt) ?? timeMs(lead.createdAt);
}

/** Monday 00:00 (local) of the week containing `nowMs`. */
export function startOfWeekMs(nowMs) {
  const d = new Date(nowMs);
  d.setHours(0, 0, 0, 0);
  const dow = d.getDay(); // 0 = Sunday … 6 = Saturday
  const sinceMonday = (dow + 6) % 7;
  return d.getTime() - sinceMonday * DAY_MS;
}

/**
 * Apply one saved view. Unknown view ids behave like "all".
 *   all           — every lead
 *   scoreA        — score === "A"
 *   untouched24h  — last activity at least 24h before `now`
 *                   (leads with no activity timestamp at all count as
 *                   untouched — nothing has ever happened on them)
 *   thisWeek      — createdAt within the current week (Mon 00:00 local
 *                   through `now`)
 * Input order is preserved; input is not mutated.
 */
export function applyView(leads, viewId, now = new Date()) {
  const list = Array.isArray(leads) ? leads.filter(Boolean) : [];
  const nowMs = timeMs(now) ?? Date.now();
  switch (viewId) {
    case "scoreA":
      return list.filter((l) => l.score === "A");
    case "untouched24h":
      return list.filter((l) => {
        const last = lastActivityMs(l);
        return last == null || last <= nowMs - 24 * HOUR_MS;
      });
    case "thisWeek": {
      const weekStart = startOfWeekMs(nowMs);
      return list.filter((l) => {
        const created = timeMs(l.createdAt);
        return created != null && created >= weekStart && created <= nowMs;
      });
    }
    case "all":
    default:
      return list;
  }
}

/**
 * Apply the "more filters" selects. Any of { stage, source, score } may
 * be empty / "all" / missing, meaning "no filter on that field".
 * Filters combine with AND. Input is not mutated.
 */
export function applyFilters(leads, filters = {}) {
  const list = Array.isArray(leads) ? leads.filter(Boolean) : [];
  const { stage, source, score } = filters || {};
  const wanted = (v) => (v && v !== "all" ? v : null);
  const wStage = wanted(stage);
  const wSource = wanted(source);
  const wScore = wanted(score);
  return list.filter((lead) => {
    if (wStage && lead.stage !== wStage) return false;
    if (wSource && lead.source !== wSource) return false;
    if (wScore && lead.score !== wScore) return false;
    return true;
  });
}
