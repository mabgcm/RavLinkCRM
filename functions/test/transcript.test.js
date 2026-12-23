"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

const { cleanTranscriptTurns, MAX_TURNS, MAX_TURN_CHARS } = require("../lib/transcript");

test("cleanTranscriptTurns: maps role/message/time_in_call_secs", () => {
  const turns = cleanTranscriptTurns([
    { role: "agent", message: "Thanks for calling Rav Link.", time_in_call_secs: 0 },
    { role: "user", message: "Hi, I need a website.", time_in_call_secs: 4 },
    { role: "agent", message: "Of course — what kind of business?", time_in_call_secs: 9 },
  ]);
  assert.deepEqual(turns, [
    { role: "agent", text: "Thanks for calling Rav Link.", secs: 0 },
    { role: "user", text: "Hi, I need a website.", secs: 4 },
    { role: "agent", text: "Of course — what kind of business?", secs: 9 },
  ]);
});

test("cleanTranscriptTurns: skips empty and malformed turns", () => {
  const turns = cleanTranscriptTurns([
    { role: "agent", message: "   " },
    { role: "user", message: "" },
    { role: "user" },
    null,
    "junk",
    { role: "user", message: "Real words", time_in_call_secs: "soon" },
  ]);
  assert.deepEqual(turns, [{ role: "user", text: "Real words", secs: null }]);
});

test("cleanTranscriptTurns: non-agent roles become user, non-arrays become []", () => {
  assert.deepEqual(cleanTranscriptTurns(undefined), []);
  assert.deepEqual(cleanTranscriptTurns("nope"), []);
  assert.deepEqual(cleanTranscriptTurns([{ role: "system", message: "hi" }]), [
    { role: "user", text: "hi", secs: null },
  ]);
});

test("cleanTranscriptTurns: caps turn count and message length", () => {
  const many = Array.from({ length: MAX_TURNS + 50 }, (_, i) => ({
    role: "user",
    message: `turn ${i}`,
    time_in_call_secs: i,
  }));
  assert.equal(cleanTranscriptTurns(many).length, MAX_TURNS);

  const long = cleanTranscriptTurns([
    { role: "agent", message: "x".repeat(MAX_TURN_CHARS + 500), time_in_call_secs: 1 },
  ]);
  assert.equal(long[0].text.length, MAX_TURN_CHARS);
});
