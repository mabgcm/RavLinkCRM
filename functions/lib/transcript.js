"use strict";

/**
 * Transcript normalisation for ElevenLabs conversations.
 *
 * Both the post-call webhook payload (`data.transcript`) and the
 * Conversations API response (`transcript`) carry turns shaped
 * `{ role: "agent"|"user", message, time_in_call_secs, ... }`. The CRM
 * stores/serves the compact shape `[{ role, text, secs }]` instead.
 *
 * Caps keep a call record small: at most MAX_TURNS turns, each message
 * truncated to MAX_TURN_CHARS. Empty turns are dropped.
 */

const MAX_TURNS = 300;
const MAX_TURN_CHARS = 4000;

function cleanTranscriptTurns(turns) {
  if (!Array.isArray(turns)) return [];
  const out = [];
  for (const turn of turns) {
    if (!turn || typeof turn !== "object") continue;
    const text = typeof turn.message === "string" ? turn.message.trim() : "";
    if (!text) continue;
    out.push({
      role: turn.role === "agent" ? "agent" : "user",
      text: text.slice(0, MAX_TURN_CHARS),
      secs: typeof turn.time_in_call_secs === "number" ? turn.time_in_call_secs : null,
    });
    if (out.length >= MAX_TURNS) break;
  }
  return out;
}

module.exports = { cleanTranscriptTurns, MAX_TURNS, MAX_TURN_CHARS };
