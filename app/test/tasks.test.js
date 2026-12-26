/**
 * Unit tests for the pure task helpers (app/src/lib/tasks.js).
 * The Firestore half (subscribeTasks / completeTask) is not tested here —
 * it needs a live backend. Run with plain node: node --test test/
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { isOverdue, splitTasks, isTaskDone, taskTimeMs } from "../src/lib/tasks.js";

const now = new Date(2026, 11, 25, 12, 0, 0); // 25 Dec 2026, noon local
const at = (h, dayOffset = 0) => new Date(2026, 11, 25 + dayOffset, h, 0, 0);
const task = (id, dueAt, status = "open") => ({ id, dueAt, status });

test("taskTimeMs normalises Dates, numbers, strings and Firestore-like shapes", () => {
  const d = at(9);
  assert.equal(taskTimeMs(d), d.getTime());
  assert.equal(taskTimeMs(d.getTime()), d.getTime());
  assert.equal(taskTimeMs(d.toISOString()), d.getTime());
  assert.equal(taskTimeMs({ toDate: () => d }), d.getTime());
  assert.equal(taskTimeMs({ seconds: Math.floor(d.getTime() / 1000) }), Math.floor(d.getTime() / 1000) * 1000);
  assert.equal(taskTimeMs(null), null);
  assert.equal(taskTimeMs("not a date"), null);
});

test("isTaskDone recognises done/completed only", () => {
  assert.equal(isTaskDone(task("a", at(9), "done")), true);
  assert.equal(isTaskDone(task("a", at(9), "completed")), true);
  assert.equal(isTaskDone(task("a", at(9), "open")), false);
  assert.equal(isTaskDone(null), false);
});

test("isOverdue: open and past due only", () => {
  assert.equal(isOverdue(task("a", at(9)), now), true);
  assert.equal(isOverdue(task("a", at(9, -2)), now), true);
  assert.equal(isOverdue(task("a", at(15)), now), false);
  assert.equal(isOverdue(task("a", at(9), "done"), now), false);
  assert.equal(isOverdue(task("a", null), now), false);
  assert.equal(isOverdue(null, now), false);
});

test("splitTasks buckets by overdue / today / upcoming and sorts by dueAt", () => {
  const tasks = [
    task("up2", at(9, 3)),
    task("today2", at(18)),
    task("over2", at(10, -1)),
    task("today1", at(14)),
    task("over1", at(8)),
    task("up1", at(9, 1)),
  ];
  const { overdue, today, upcoming } = splitTasks(tasks, now);
  assert.deepEqual(overdue.map((t) => t.id), ["over2", "over1"]);
  assert.deepEqual(today.map((t) => t.id), ["today1", "today2"]);
  assert.deepEqual(upcoming.map((t) => t.id), ["up1", "up2"]);
});

test("splitTasks excludes done tasks and tasks without a due date", () => {
  const tasks = [task("done", at(8), "done"), task("nodue", null), task("open", at(8))];
  const { overdue, today, upcoming } = splitTasks(tasks, now);
  assert.deepEqual(overdue.map((t) => t.id), ["open"]);
  assert.deepEqual(today, []);
  assert.deepEqual(upcoming, []);
});

test("splitTasks is safe on empty / non-array input and does not mutate", () => {
  assert.deepEqual(splitTasks([], now), { overdue: [], today: [], upcoming: [] });
  assert.deepEqual(splitTasks(null, now), { overdue: [], today: [], upcoming: [] });
  const input = [task("b", at(18)), task("a", at(14))];
  splitTasks(input, now);
  assert.deepEqual(input.map((t) => t.id), ["b", "a"]);
});
