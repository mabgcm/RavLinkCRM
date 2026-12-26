"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { planFollowups } = require("../lib/followups");

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const T0 = Date.parse("2026-12-20T12:00:00.000Z");
const at = (ms) => new Date(ms);

function lead(over = {}) {
  return {
    name: "Jane Owner",
    email: "jane@example.ca",
    stage: "contacted",
    stageSince: at(T0),
    optOut: false,
    ...over,
  };
}

test("no-response: nothing before +1d, step1 at +1d", () => {
  assert.deepEqual(planFollowups(lead(), [], at(T0 + 12 * HOUR)), []);
  assert.deepEqual(planFollowups(lead(), [], at(T0 + 1 * DAY)), [
    { sequence: "no-response", step: 1, action: "email", templateKey: "noresponse1" },
  ]);
});

test("no-response: state advances step2 at +3d, step3 at +7d, then done", () => {
  const s1 = lead({ followupState: { sequence: "no-response", step: 1, lastStepAt: at(T0 + DAY) } });
  assert.deepEqual(planFollowups(s1, [], at(T0 + 2 * DAY)), []);
  assert.deepEqual(planFollowups(s1, [], at(T0 + 3 * DAY)), [
    { sequence: "no-response", step: 2, action: "email", templateKey: "noresponse2" },
  ]);
  const s2 = lead({ followupState: { sequence: "no-response", step: 2, lastStepAt: at(T0 + 3 * DAY) } });
  assert.deepEqual(planFollowups(s2, [], at(T0 + 7 * DAY)), [
    { sequence: "no-response", step: 3, action: "email", templateKey: "noresponse3" },
  ]);
  const s3 = lead({ followupState: { sequence: "no-response", step: 3, lastStepAt: at(T0 + 7 * DAY) } });
  assert.deepEqual(planFollowups(s3, [], at(T0 + 30 * DAY)), []);
});

test("no-response: a lead interaction after stageSince blocks the sequence", () => {
  const acts = [{ type: "whatsapp", createdAt: at(T0 + 2 * HOUR) }];
  assert.deepEqual(planFollowups(lead(), acts, at(T0 + 2 * DAY)), []);
  // interaction BEFORE stageSince does not block
  const old = [{ type: "email", createdAt: at(T0 - HOUR) }];
  assert.equal(planFollowups(lead(), old, at(T0 + 2 * DAY)).length, 1);
  // our own followup activity does not count as a reply
  const own = [{ type: "followup", createdAt: at(T0 + 2 * HOUR) }];
  assert.equal(planFollowups(lead(), own, at(T0 + 2 * DAY)).length, 1);
});

test("no-response: state from another sequence starts fresh", () => {
  const l = lead({ followupState: { sequence: "proposal", step: 3, lastStepAt: at(T0) } });
  assert.deepEqual(planFollowups(l, [], at(T0 + DAY)), [
    { sequence: "no-response", step: 1, action: "email", templateKey: "noresponse1" },
  ]);
});

test("stageSince fallback: lastActivityAt, then updatedAt, then createdAt", () => {
  const noStage = lead({ stageSince: undefined, lastActivityAt: at(T0) });
  assert.equal(planFollowups(noStage, [], at(T0 + DAY)).length, 1);
  const onlyCreated = lead({ stageSince: undefined, lastActivityAt: undefined, updatedAt: undefined, createdAt: at(T0) });
  assert.equal(planFollowups(onlyCreated, [], at(T0 + DAY)).length, 1);
  const noDates = lead({ stageSince: undefined, lastActivityAt: undefined, updatedAt: undefined, createdAt: undefined });
  assert.deepEqual(planFollowups(noDates, [], at(T0 + DAY)), []);
});

test("optOut and lost get nothing; new/nurture have no sequence", () => {
  assert.deepEqual(planFollowups(lead({ optOut: true }), [], at(T0 + 10 * DAY)), []);
  assert.deepEqual(planFollowups(lead({ stage: "lost" }), [], at(T0 + 10 * DAY)), []);
  assert.deepEqual(planFollowups(lead({ stage: "new" }), [], at(T0 + 10 * DAY)), []);
  assert.deepEqual(planFollowups(lead({ stage: "nurture" }), [], at(T0 + 10 * DAY)), []);
  assert.deepEqual(planFollowups(null, [], at(T0)), []);
});

test("no-show: +1h email+task, +24h step2, anchored to appointmentAt", () => {
  const l = lead({ stage: "appointment", appointmentAt: at(T0) });
  assert.deepEqual(planFollowups(l, [], at(T0 + 30 * 60 * 1000)), []);
  const step1 = planFollowups(l, [], at(T0 + HOUR));
  assert.deepEqual(step1, [
    { sequence: "no-show", step: 1, action: "email", templateKey: "noshow1" },
    { sequence: "no-show", step: 1, action: "task", templateKey: "noshow1" },
  ]);
  const s1 = lead({
    stage: "appointment",
    appointmentAt: at(T0),
    followupState: { sequence: "no-show", step: 1, lastStepAt: at(T0 + HOUR) },
  });
  assert.deepEqual(planFollowups(s1, [], at(T0 + 12 * HOUR)), []);
  assert.equal(planFollowups(s1, [], at(T0 + 24 * HOUR)).length, 2);
  // no appointment time -> nothing
  assert.deepEqual(planFollowups(lead({ stage: "appointment", appointmentAt: null }), [], at(T0 + DAY)), []);
});

test("proposal: +2d/+5d email, +10d email+task", () => {
  const l = lead({ stage: "proposal" });
  assert.deepEqual(planFollowups(l, [], at(T0 + DAY)), []);
  assert.deepEqual(planFollowups(l, [], at(T0 + 2 * DAY)), [
    { sequence: "proposal", step: 1, action: "email", templateKey: "proposal1" },
  ]);
  const s2 = lead({ stage: "proposal", followupState: { sequence: "proposal", step: 2, lastStepAt: at(T0 + 5 * DAY) } });
  const step3 = planFollowups(s2, [], at(T0 + 10 * DAY));
  assert.deepEqual(step3, [
    { sequence: "proposal", step: 3, action: "email", templateKey: "proposal3" },
    { sequence: "proposal", step: 3, action: "task", templateKey: "proposal3" },
  ]);
});

test("won-review: tasks at +1d and +30d; won is not treated like lost", () => {
  const l = lead({ stage: "won" });
  assert.deepEqual(planFollowups(l, [], at(T0 + 12 * HOUR)), []);
  assert.deepEqual(planFollowups(l, [], at(T0 + DAY)), [
    { sequence: "won-review", step: 1, action: "task", templateKey: "review-request" },
  ]);
  const s1 = lead({ stage: "won", followupState: { sequence: "won-review", step: 1, lastStepAt: at(T0 + DAY) } });
  assert.deepEqual(planFollowups(s1, [], at(T0 + 29 * DAY)), []);
  assert.deepEqual(planFollowups(s1, [], at(T0 + 30 * DAY)), [
    { sequence: "won-review", step: 2, action: "task", templateKey: "reference-request" },
  ]);
  // optOut still blocks won tasks
  assert.deepEqual(planFollowups(lead({ stage: "won", optOut: true }), [], at(T0 + DAY)), []);
});

test("email step without an email address becomes a task", () => {
  const l = lead({ email: "" });
  assert.deepEqual(planFollowups(l, [], at(T0 + DAY)), [
    { sequence: "no-response", step: 1, action: "task", templateKey: "noresponse1" },
  ]);
  // email+task step without email collapses to a single task (no duplicate)
  const ns = lead({ stage: "appointment", appointmentAt: at(T0), email: undefined });
  assert.deepEqual(planFollowups(ns, [], at(T0 + HOUR)), [
    { sequence: "no-show", step: 1, action: "task", templateKey: "noshow1" },
  ]);
});

test("Firestore-like timestamps are accepted", () => {
  const ts = (ms) => ({ toMillis: () => ms });
  const l = lead({ stageSince: ts(T0) });
  assert.equal(planFollowups(l, [], ts(T0 + DAY)).length, 1);
});
