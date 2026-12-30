/**
 * Today-dashboard helpers — pure functions, unit-tested under plain
 * `node --test`. Everything the dashboard header / donut / stat tiles /
 * agenda / week strip shows is derived here from the same leads + tasks
 * the classic Today screen used, so the two can never disagree.
 *
 * Date values arrive in the usual Firestore shapes; they are normalised
 * with lib/calendar.js's timeMs/dayKey. Stage colours come from
 * lib/constants.js's stageColor — with one deliberate deviation: every
 * active stage shares stageColor's cobalt, which would make donut
 * segments indistinguishable, so active segments take successive shades
 * of the same blue family (nurture keeps its amber).
 */
import { timeMs, dayKey } from "./calendar.js";
import { stageColor } from "./constants.js";

/** Stages that close a lead's lifecycle — never "active". */
export const TERMINAL_STAGES = ["won", "lost"];

export const isTerminalStage = (stage) => TERMINAL_STAGES.includes(stage);

/**
 * First name for the greeting: the first word of a display name
 * ("Matt Ali" → "Matt"). An email address degrades to its local part's
 * first token ("ma.bugucam@…" → "Ma"); empty input → "".
 */
export function firstNameOf(actorName) {
  const raw = String(actorName || "").trim();
  if (!raw) return "";
  if (raw.includes("@")) {
    const local = raw.split("@")[0].replace(/[._-]+/g, " ").trim();
    const first = local.split(/\s+/)[0] || "";
    return first ? first.charAt(0).toUpperCase() + first.slice(1) : "";
  }
  return raw.split(/\s+/)[0];
}

/** "morning" (before 12) / "afternoon" (12–16) / "evening" (17+), local time. */
export function greetingPeriod(now = new Date()) {
  const d = now instanceof Date ? now : new Date(timeMs(now) ?? Date.now());
  const h = d.getHours();
  if (h < 12) return "morning";
  if (h < 17) return "afternoon";
  return "evening";
}

// Blue-family shades for active donut segments: ONE refined ramp in
// the Royal Signal family (OKLCH hue 260), evenly stepped from Royal
// itself toward pale — never a jumpy mix of unrelated blues.
const ACTIVE_SHADES = ["#145aff", "#297cff", "#4d93ff", "#6ca7ff", "#88b8ff", "#a1c7ff", "#b7d4ff"];

/**
 * Donut colour for one active segment: nurture keeps stageColor's
 * amber; every other active stage takes a shade of the blue family by
 * segment position so neighbouring segments stay distinguishable.
 */
export function donutColor(stageId, index) {
  if (stageId === "nurture") return stageColor(stageId);
  return ACTIVE_SHADES[Math.abs(index) % ACTIVE_SHADES.length];
}

/**
 * Active-lead distribution over the tenant's stages.
 * Returns { total, segments } where segments follows the given stage
 * order: [{ id, label, count, color }] — terminal stages (won/lost)
 * are not segments at all (they can never hold an active lead, so a
 * permanent "0" legend row would be noise), stages with zero leads
 * are included, and any stage id found on a lead but missing from the
 * stage list is appended with the id as label so `total` always
 * equals the number of active leads.
 */
export function stageDistribution(leads, stages) {
  const list = Array.isArray(leads) ? leads : [];
  const stageList = Array.isArray(stages) && stages.length ? stages : [];
  const counts = new Map();
  let total = 0;
  for (const lead of list) {
    if (!lead || isTerminalStage(lead.stage)) continue;
    total += 1;
    const id = lead.stage || "new";
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  const seen = new Set();
  const segments = [];
  for (const stage of stageList) {
    if (!stage || !stage.id || seen.has(stage.id) || isTerminalStage(stage.id)) continue;
    seen.add(stage.id);
    segments.push({ id: stage.id, label: stage.label || stage.id, count: counts.get(stage.id) || 0 });
  }
  for (const [id, count] of counts) {
    if (!seen.has(id)) segments.push({ id, label: id, count });
  }
  segments.forEach((seg, i) => {
    seg.color = donutColor(seg.id, i);
  });
  return { total, segments };
}

/**
 * Geometry for an SVG donut drawn with pathLength=100 circles:
 * each non-empty segment gets { start, frac } in percent of the ring,
 * in segment order. Empty input / zero total → [].
 */
export function donutArcs(segments, total) {
  if (!Array.isArray(segments) || !total) return [];
  let acc = 0;
  const arcs = [];
  for (const seg of segments) {
    if (!seg || !seg.count) continue;
    const frac = (seg.count / total) * 100;
    arcs.push({ id: seg.id, color: seg.color, count: seg.count, start: acc, frac });
    acc += frac;
  }
  return arcs;
}

function startOfDayMs(now) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
function endOfDayMs(now) {
  const d = new Date(now);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

const isOpenTask = (task) => !!task && task.status !== "done" && task.status !== "completed";

/**
 * The four stat-tile counts for `now`'s day:
 * - newToday: leads created today;
 * - appointmentsToday: leads whose appointmentAt falls today;
 * - nextStepsDueToday: open leads whose next step is still ahead
 *   today (due from `now` to end of day — a next step from earlier
 *   today counts as overdue instead, so the two tiles never overlap);
 * - overdue: open tasks already past due (same rule as
 *   lib/tasks.splitTasks) + open leads whose next step is past due
 *   (same flag the next-steps card shows).
 */
export function dayCounts(leads, tasks, now = new Date()) {
  const list = Array.isArray(leads) ? leads : [];
  const taskList = Array.isArray(tasks) ? tasks : [];
  const lo = startOfDayMs(now);
  const hi = endOfDayMs(now);
  const nowMs = now instanceof Date ? now.getTime() : (timeMs(now) ?? Date.now());

  let newToday = 0;
  let appointmentsToday = 0;
  let nextStepsDueToday = 0;
  let overdueNextSteps = 0;
  for (const lead of list) {
    if (!lead) continue;
    const created = timeMs(lead.createdAt);
    if (created != null && created >= lo && created <= hi) newToday += 1;
    const appt = timeMs(lead.appointmentAt);
    if (appt != null && appt >= lo && appt <= hi) appointmentsToday += 1;
    if (!isTerminalStage(lead.stage)) {
      const next = timeMs(lead.nextStepAt);
      if (next != null) {
        if (next < nowMs) overdueNextSteps += 1;
        else if (next <= hi) nextStepsDueToday += 1;
      }
    }
  }
  let overdueTasks = 0;
  for (const task of taskList) {
    if (!isOpenTask(task)) continue;
    const due = timeMs(task.dueAt);
    if (due != null && due < nowMs) overdueTasks += 1;
  }
  return {
    newToday,
    appointmentsToday,
    nextStepsDueToday,
    overdue: overdueTasks + overdueNextSteps,
    overdueTasks,
    overdueNextSteps,
  };
}

/**
 * Merge today's appointment leads and today's tasks into one
 * time-ordered agenda: [{ kind: "appointment", at, lead } |
 * { kind: "task", at, task }], sorted by `at` ascending (stable for
 * equal times, appointments first). Items without a usable time are
 * dropped.
 */
export function mergeAgenda(appointmentLeads, todayTasks) {
  const items = [];
  for (const lead of Array.isArray(appointmentLeads) ? appointmentLeads : []) {
    const at = lead ? timeMs(lead.appointmentAt) : null;
    if (at != null) items.push({ kind: "appointment", at, lead });
  }
  for (const task of Array.isArray(todayTasks) ? todayTasks : []) {
    const at = task ? timeMs(task.dueAt) : null;
    if (at != null) items.push({ kind: "task", at, task });
  }
  items.sort((a, b) => a.at - b.at || (a.kind === b.kind ? 0 : a.kind === "appointment" ? -1 : 1));
  return items;
}

/**
 * The Monday–Sunday strip for the week containing `now`:
 * [{ key, date, dayNum, isToday, appointmentCount, hasAppointments }]
 * — appointment counts come from the leads' appointmentAt days.
 */
export function weekStrip(leads, now = new Date()) {
  const counts = new Map();
  for (const lead of Array.isArray(leads) ? leads : []) {
    if (!lead) continue;
    const key = dayKey(lead.appointmentAt);
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  const base = now instanceof Date ? now : new Date(timeMs(now) ?? Date.now());
  const monday = new Date(base.getFullYear(), base.getMonth(), base.getDate() - ((base.getDay() + 6) % 7));
  const todayKey = dayKey(base);
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const key = dayKey(date);
    const appointmentCount = counts.get(key) || 0;
    days.push({
      key,
      date,
      dayNum: date.getDate(),
      isToday: key === todayKey,
      appointmentCount,
      hasAppointments: appointmentCount > 0,
    });
  }
  return days;
}
