import {
  collection,
  doc,
  query,
  orderBy,
  onSnapshot,
  updateDoc,
  serverTimestamp,
} from "firebase/firestore";

/**
 * Follow-up tasks — tenants/{tenantId}/tasks.
 *
 * Task shape:
 *   { leadId, leadName, kind, title, dueAt, status, createdBy, createdAt,
 *     doneAt, doneBy }
 * `status` is "open" until completed, then "done" (doneAt / doneBy set).
 *
 * The Firestore handle is loaded lazily (dynamic import) so the pure
 * helpers in this file (isOverdue / splitTasks) stay importable under
 * plain `node --test` — firebase-config.js reads import.meta.env, which
 * only exists under Vite. The Firestore half is not unit-tested.
 */

let dbPromise = null;
function loadDb() {
  if (!dbPromise) dbPromise = import("../firebase-config").then((m) => m.db);
  return dbPromise;
}

export const tasksCollectionPath = (tenantId) => ["tenants", tenantId, "tasks"];

/** Real-time subscription to a tenant's tasks, dueAt ascending. */
export function subscribeTasks(tenantId, onData, onError) {
  let unsub = null;
  let cancelled = false;
  loadDb()
    .then((db) => {
      if (cancelled) return;
      const q = query(collection(db, ...tasksCollectionPath(tenantId)), orderBy("dueAt", "asc"));
      unsub = onSnapshot(
        q,
        (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
        onError
      );
    })
    .catch((err) => {
      if (onError) onError(err);
    });
  return () => {
    cancelled = true;
    if (unsub) unsub();
  };
}

/** Mark a task done, stamping who did it and when. No snooze — by design. */
export async function completeTask(tenantId, taskId, actorName) {
  const db = await loadDb();
  await updateDoc(doc(db, ...tasksCollectionPath(tenantId), taskId), {
    status: "done",
    doneAt: serverTimestamp(),
    doneBy: actorName || "user",
  });
}

// ------------------------------------------------------------------ pure
// Date values arrive as Firestore Timestamps (with toDate()), Dates,
// epoch-ms numbers, ISO strings, or { seconds } shapes. Normalise all of
// them to epoch ms (or null) so the helpers work on any of them.

export function taskTimeMs(value) {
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

export function isTaskDone(task) {
  return !!task && (task.status === "done" || task.status === "completed");
}

/** An open task whose due time has already passed. */
export function isOverdue(task, now = new Date()) {
  if (!task || isTaskDone(task)) return false;
  const due = taskTimeMs(task.dueAt);
  const nowMs = taskTimeMs(now);
  if (due == null || nowMs == null) return false;
  return due < nowMs;
}

function endOfDayMs(nowMs) {
  const d = new Date(nowMs);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

const byDueAsc = (a, b) => (taskTimeMs(a.dueAt) ?? Infinity) - (taskTimeMs(b.dueAt) ?? Infinity);

/**
 * Split open tasks into what needs attention on the Today screen:
 *   overdue  — due before `now` (includes earlier today and any past day)
 *   today    — due later today (from `now` to end of the local day)
 *   upcoming — due after today
 * Done tasks and tasks without a due date are excluded from every bucket.
 * Each bucket is sorted by dueAt ascending. Input is not mutated.
 */
export function splitTasks(tasks, now = new Date()) {
  const result = { overdue: [], today: [], upcoming: [] };
  if (!Array.isArray(tasks)) return result;
  const nowMs = taskTimeMs(now);
  if (nowMs == null) return result;
  const dayEnd = endOfDayMs(nowMs);
  for (const task of tasks) {
    if (!task || isTaskDone(task)) continue;
    const due = taskTimeMs(task.dueAt);
    if (due == null) continue;
    if (due < nowMs) result.overdue.push(task);
    else if (due <= dayEnd) result.today.push(task);
    else result.upcoming.push(task);
  }
  result.overdue.sort(byDueAsc);
  result.today.sort(byDueAsc);
  result.upcoming.sort(byDueAsc);
  return result;
}
