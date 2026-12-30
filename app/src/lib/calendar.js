/**
 * Calendar helpers — pure functions, no imports, unit-tested under
 * plain `node --test`.
 *
 * Weeks start on Monday. An "appointment" here is anything carrying a
 * date-like value; callers pass leads and read `appointmentAt` off them.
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

/** Local "YYYY-MM-DD" key for a date-like value (or null). */
export function dayKey(value) {
  const ms = timeMs(value);
  if (ms == null) return null;
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function dayKeyOf(year, month, day) {
  const m = String(month + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

/**
 * Group items by the local day of their appointmentAt, each day's list
 * sorted by time ascending. Items without a valid appointmentAt are
 * skipped. Returns { [dayKey]: item[] }.
 */
export function appointmentsByDay(items) {
  const map = {};
  if (!Array.isArray(items)) return map;
  for (const item of items) {
    if (!item) continue;
    const key = dayKey(item.appointmentAt);
    if (!key) continue;
    if (!map[key]) map[key] = [];
    map[key].push(item);
  }
  for (const key of Object.keys(map)) {
    map[key].sort((a, b) => (timeMs(a.appointmentAt) ?? 0) - (timeMs(b.appointmentAt) ?? 0));
  }
  return map;
}

/**
 * Group items by the local day of their nextStepAt, each day's list
 * sorted by time ascending — the next-step twin of appointmentsByDay.
 * Items without a valid nextStepAt are skipped. Returns
 * { [dayKey]: item[] }.
 */
export function nextStepsByDay(items) {
  const map = {};
  if (!Array.isArray(items)) return map;
  for (const item of items) {
    if (!item) continue;
    const key = dayKey(item.nextStepAt);
    if (!key) continue;
    if (!map[key]) map[key] = [];
    map[key].push(item);
  }
  for (const key of Object.keys(map)) {
    map[key].sort((a, b) => (timeMs(a.nextStepAt) ?? 0) - (timeMs(b.nextStepAt) ?? 0));
  }
  return map;
}

/**
 * Build the month grid for `year` / `month` (month is 0-based, like
 * Date). Returns an array of weeks; each week is 7 cells:
 *   { date: Date (local midnight), day: number, key: "YYYY-MM-DD",
 *     inMonth: boolean, isToday: boolean, appointments: item[],
 *     nextSteps: item[] }
 * Leading/trailing cells from the neighbouring months are included so
 * every week is full. `byDay` is the map from appointmentsByDay()
 * (default: no appointments). `now` decides isToday (defaults to the
 * real today; pass a fixed value in tests). `stepsByDay` is the map
 * from nextStepsByDay() (default: no next steps).
 */
export function buildMonth(year, month, byDay = {}, now = new Date(), stepsByDay = {}) {
  const first = new Date(year, month, 1);
  // Monday-start offset: Mon=0 … Sun=6 for the 1st of the month.
  const leadDays = (first.getDay() + 6) % 7;
  const gridStart = new Date(year, month, 1 - leadDays);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalCells = Math.ceil((leadDays + daysInMonth) / 7) * 7;
  const todayKey = dayKey(now);

  const weeks = [];
  for (let i = 0; i < totalCells; i += 1) {
    const date = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    const key = dayKeyOf(date.getFullYear(), date.getMonth(), date.getDate());
    const cell = {
      date,
      day: date.getDate(),
      key,
      inMonth: date.getMonth() === month && date.getFullYear() === year,
      isToday: key === todayKey,
      appointments: byDay[key] || [],
      nextSteps: stepsByDay[key] || [],
    };
    if (i % 7 === 0) weeks.push([]);
    weeks[weeks.length - 1].push(cell);
  }
  return weeks;
}

/** Convenience wrapper matching the buildMonth shape above. */
export function monthMatrix(year, month, appointmentsMap = {}, now = new Date(), stepsByDay = {}) {
  return buildMonth(year, month, appointmentsMap, now, stepsByDay);
}

/** { year, month } shifted by `delta` months (delta may be negative). */
export function shiftMonth(year, month, delta) {
  const d = new Date(year, month + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
}

/**
 * The date `delta` days after the given date-like value, at local
 * midnight (negative delta goes back). Null for unusable input.
 */
export function shiftDays(dateLike, delta) {
  const ms = timeMs(dateLike);
  if (ms == null) return null;
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta);
}

/**
 * Build the Monday–Sunday week containing `dateLike`: 7 cells shaped
 * like buildMonth's ({ date, day, key, isToday, appointments,
 * nextSteps }) using the same `byDay` map plus the optional
 * `stepsByDay` map from nextStepsByDay(). `now` decides isToday
 * (defaults to the real today; pass a fixed value in tests).
 */
export function buildWeek(dateLike, byDay = {}, now = new Date(), stepsByDay = {}) {
  const baseMs = timeMs(dateLike);
  const base = baseMs == null ? new Date(timeMs(now) ?? Date.now()) : new Date(baseMs);
  const monday = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() - ((base.getDay() + 6) % 7)
  );
  const todayKey = dayKey(now);
  const cells = [];
  for (let i = 0; i < 7; i += 1) {
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const key = dayKeyOf(date.getFullYear(), date.getMonth(), date.getDate());
    cells.push({
      date,
      day: date.getDate(),
      key,
      isToday: key === todayKey,
      appointments: byDay[key] || [],
      nextSteps: stepsByDay[key] || [],
    });
  }
  return cells;
}
