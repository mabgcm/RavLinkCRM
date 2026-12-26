/**
 * Reporting — pure aggregation over a tenant's leads (plan §F5).
 * No imports, no Firebase: every function takes plain lead objects and a
 * `now`, so the whole module is unit-tested under plain `node --test`.
 *
 * Date fields arrive as Firestore Timestamps (toDate()), Dates, epoch-ms
 * numbers, ISO strings or { seconds } shapes — normalised by timeMs().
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

const DAY_MS = 24 * 60 * 60 * 1000;

const isClosed = (lead) => lead.stage === "won" || lead.stage === "lost";

/**
 * "Reached" rank of a stage for conversion purposes. The pipeline order
 * is the order of the `stages` list the caller passes (tenant stages or
 * the built-in defaults). won/lost are terminal: a won lead counts as
 * having reached every pipeline stage; a lost lead keeps the rank it
 * would have had — we cannot know where it dropped out, so lost leads
 * are counted as reached only via their position being terminal, i.e.
 * they count in the denominator of the first step only through `total`.
 * See computeReport's conversion comment.
 */
function stageIndex(stageId, stages) {
  const idx = (stages || []).findIndex((s) => s.id === stageId);
  return idx;
}

/**
 * computeReport(leads, { days, now, stages })
 *   days: 7 | 30 | 90 | null/0/Infinity → all time. Only `newInPeriod`
 *         is period-scoped; the stage/score/source breakdowns describe
 *         the current pipeline (all leads), matching how the view is
 *         labelled in the UI.
 *   stages: ordered [{id, label}] — the tenant's stages (or defaults).
 *
 * Returns:
 *   {
 *     total, newInPeriod,
 *     byStage: { [stageId]: count },          // every known stage, 0-filled
 *     byScore: { A, B },                        // other scores ignored
 *     bySource: { [source]: { count, aCount, wonCount } },
 *     lossReasons: { [reason]: count },         // lost leads only
 *     conversion: [{ from, to, rate, reachedFrom, reachedTo }],
 *     avgFirstTouchHours,                       // number | null
 *     openOverdue,
 *   }
 */
export function computeReport(leads, { days = null, now = new Date(), stages = [] } = {}) {
  const list = Array.isArray(leads) ? leads.filter(Boolean) : [];
  const nowMs = timeMs(now) ?? Date.now();
  const periodMs = days && Number.isFinite(days) && days > 0 ? days * DAY_MS : null;
  const periodStart = periodMs == null ? null : nowMs - periodMs;

  const total = list.length;

  const newInPeriod = periodStart == null
    ? total
    : list.filter((l) => {
        const c = timeMs(l.createdAt);
        return c != null && c >= periodStart && c <= nowMs;
      }).length;

  // --- by stage (0-filled for every known stage, unknown ids appended)
  const byStage = {};
  for (const s of stages || []) byStage[s.id] = 0;
  for (const lead of list) {
    const id = lead.stage || "new";
    byStage[id] = (byStage[id] || 0) + 1;
  }

  // --- by score
  const byScore = { A: 0, B: 0 };
  for (const lead of list) {
    const score = lead.score === "A" ? "A" : lead.score === "B" ? "B" : null;
    if (score) byScore[score] += 1;
  }

  // --- by source
  const bySource = {};
  for (const lead of list) {
    const source = lead.source || "unknown";
    if (!bySource[source]) bySource[source] = { count: 0, aCount: 0, wonCount: 0 };
    bySource[source].count += 1;
    if (lead.score === "A") bySource[source].aCount += 1;
    if (lead.stage === "won") bySource[source].wonCount += 1;
  }

  // --- loss reasons (lost leads only; missing reason buckets as "Other")
  const lossReasons = {};
  for (const lead of list) {
    if (lead.stage !== "lost") continue;
    const reason = lead.lossReason || "Other";
    lossReasons[reason] = (lossReasons[reason] || 0) + 1;
  }

  // --- conversion between consecutive pipeline stages.
  // A lead has "reached" stage i when its CURRENT stage sits at position
  // >= i in the stage order. won is treated as having reached every
  // stage (it went all the way); lost is excluded from reached counts
  // beyond the entry stage because the drop-off point is not stored —
  // it still counts as reached for the first stage (it entered the
  // pipeline). Unknown stages reach nothing.
  // won / lost are terminal and nurture is a side (parking) stage, so
  // none of them sits inside the funnel chain; won gets a final step
  // appended below, from the last funnel stage.
  const ordered = (stages || []).filter((s) => s.id !== "won" && s.id !== "lost" && s.id !== "nurture");
  const reachedCount = (i) =>
    list.filter((lead) => {
      if (lead.stage === "won") return true;
      if (lead.stage === "lost") return i === 0;
      const idx = stageIndex(lead.stage, ordered);
      return idx >= i;
    }).length;

  const conversion = [];
  for (let i = 0; i + 1 < ordered.length; i += 1) {
    const fromReached = reachedCount(i);
    const toReached = reachedCount(i + 1);
    conversion.push({
      from: ordered[i].id,
      to: ordered[i + 1].id,
      rate: fromReached > 0 ? toReached / fromReached : 0,
      reachedFrom: fromReached,
      reachedTo: toReached,
    });
  }
  // Final step into "won", when the tenant list carries a won stage.
  if (ordered.length && (stages || []).some((s) => s.id === "won")) {
    const last = ordered[ordered.length - 1];
    const fromReached = reachedCount(ordered.length - 1);
    const wonCount = list.filter((l) => l.stage === "won").length;
    conversion.push({
      from: last.id,
      to: "won",
      rate: fromReached > 0 ? wonCount / fromReached : 0,
      reachedFrom: fromReached,
      reachedTo: wonCount,
    });
  }

  // --- average time to first touch (APPROXIMATE).
  // There is no stored "first contacted at" timestamp, so this uses
  // (updatedAt - createdAt) for leads that have left the "new" stage —
  // updatedAt moves on ANY later edit too, so the figure overstates the
  // true first-touch time. It is a rough signal, labelled as such.
  const touchHours = [];
  for (const lead of list) {
    if (!lead.stage || lead.stage === "new") continue;
    const created = timeMs(lead.createdAt);
    const updated = timeMs(lead.updatedAt);
    if (created == null || updated == null || updated < created) continue;
    touchHours.push((updated - created) / (60 * 60 * 1000));
  }
  const avgFirstTouchHours = touchHours.length
    ? touchHours.reduce((a, b) => a + b, 0) / touchHours.length
    : null;

  // --- open leads whose next step is already past
  const openOverdue = list.filter((lead) => {
    if (isClosed(lead)) return false;
    const next = timeMs(lead.nextStepAt);
    return next != null && next < nowMs;
  }).length;

  return {
    total,
    newInPeriod,
    byStage,
    byScore,
    bySource,
    lossReasons,
    conversion,
    avgFirstTouchHours,
    openOverdue,
  };
}
