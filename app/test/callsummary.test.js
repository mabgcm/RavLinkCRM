/**
 * Unit tests for the call-summary auto-translation predicates
 * (app/src/lib/callSummaryI18n.js). Run with plain node:
 * node --test test/  (from app/) — no deps needed.
 *
 * The AI call summary is ElevenLabs' English post-call analysis text,
 * stored verbatim by the intake as the call activity's summary and as
 * the lead's summary (functions/index.js mapElevenLabs →
 * functions/lib/intake.js). Only those summaries may auto-translate —
 * user notes and channel source content must never match.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isCallActivity,
  shouldAutoTranslateSummary,
  shouldAutoTranslateLeadSummary,
} from "../src/lib/callSummaryI18n.js";

const AI_SUMMARY =
  "The user, John, representing a döner kebab restaurant in Toronto, contacted Rav Link to inquire about website development costs.";

test("isCallActivity: the three call signals", () => {
  assert.equal(isCallActivity({ type: "call" }), true);
  assert.equal(isCallActivity({ type: "created", elevenLabsConversationId: "conv_123" }), true);
  assert.equal(isCallActivity({ type: "created", channel: "voice" }), true);
});

test("isCallActivity: non-call activities and junk input", () => {
  assert.equal(isCallActivity({ type: "note", channel: "" }), false);
  assert.equal(isCallActivity({ type: "created", channel: "manual" }), false);
  assert.equal(isCallActivity({ type: "whatsapp", channel: "whatsapp" }), false);
  assert.equal(isCallActivity({ type: "created", channel: "site" }), false);
  assert.equal(isCallActivity({ type: "opt_out" }), false);
  assert.equal(isCallActivity({ type: "stage_change" }), false);
  assert.equal(isCallActivity({ elevenLabsConversationId: "" }), false);
  assert.equal(isCallActivity(null), false);
  assert.equal(isCallActivity(undefined), false);
  assert.equal(isCallActivity("call"), false);
});

test("shouldAutoTranslateSummary: a call activity with an AI summary, non-English panel", () => {
  assert.equal(shouldAutoTranslateSummary({ type: "call", summary: AI_SUMMARY }, "tr"), true);
  assert.equal(
    shouldAutoTranslateSummary(
      { type: "created", channel: "voice", elevenLabsConversationId: "conv_1", summary: AI_SUMMARY },
      "es"
    ),
    true
  );
  assert.equal(shouldAutoTranslateSummary({ type: "call", summary: AI_SUMMARY }, "zh"), true);
});

test("shouldAutoTranslateSummary: English panel never auto-translates", () => {
  assert.equal(shouldAutoTranslateSummary({ type: "call", summary: AI_SUMMARY }, "en"), false);
  assert.equal(shouldAutoTranslateSummary({ type: "call", summary: AI_SUMMARY }, ""), false);
  assert.equal(shouldAutoTranslateSummary({ type: "call", summary: AI_SUMMARY }, undefined), false);
});

test("shouldAutoTranslateSummary: empty or missing summary never auto-translates", () => {
  assert.equal(shouldAutoTranslateSummary({ type: "call", summary: "" }, "tr"), false);
  assert.equal(shouldAutoTranslateSummary({ type: "call", summary: "   " }, "tr"), false);
  assert.equal(shouldAutoTranslateSummary({ type: "call" }, "tr"), false);
  assert.equal(shouldAutoTranslateSummary({ type: "call", summary: null }, "tr"), false);
});

test("shouldAutoTranslateSummary: user data is never auto-translated", () => {
  // A user's own note.
  assert.equal(
    shouldAutoTranslateSummary({ type: "note", summary: "Called twice, very keen" }, "tr"),
    false
  );
  // A WhatsApp activity's bot summary is pattern-translated instead.
  assert.equal(
    shouldAutoTranslateSummary(
      { type: "whatsapp", channel: "whatsapp", summary: "WhatsApp handoff: pricing question" },
      "tr"
    ),
    false
  );
  // A manually created lead's activity.
  assert.equal(
    shouldAutoTranslateSummary({ type: "created", channel: "manual", summary: "Walk-in referral" }, "tr"),
    false
  );
});

test("shouldAutoTranslateLeadSummary: a voice lead's summary is the AI call summary", () => {
  assert.equal(
    shouldAutoTranslateLeadSummary({ source: "voice", summary: AI_SUMMARY }, [], "tr"),
    true
  );
  assert.equal(
    shouldAutoTranslateLeadSummary({ source: "voice", summary: AI_SUMMARY }, undefined, "tr"),
    true
  );
});

test("shouldAutoTranslateLeadSummary: a summary matching a stored call record qualifies", () => {
  const lead = { source: "whatsapp", summary: AI_SUMMARY };
  const calls = [{ summary: "An earlier, different call." }, { summary: AI_SUMMARY }];
  assert.equal(shouldAutoTranslateLeadSummary(lead, calls, "tr"), true);
});

test("shouldAutoTranslateLeadSummary: user-typed and bot summaries do not qualify", () => {
  // Manual lead — the summary is the user's own "need summary" text.
  assert.equal(
    shouldAutoTranslateLeadSummary({ source: "manual", summary: "Needs a new website" }, [], "tr"),
    false
  );
  // WhatsApp lead whose summary came from the bot (pattern-translated instead).
  assert.equal(
    shouldAutoTranslateLeadSummary(
      { source: "whatsapp", summary: "WhatsApp handoff: pricing question" },
      [{ summary: "Some call summary" }],
      "tr"
    ),
    false
  );
});

test("shouldAutoTranslateLeadSummary: English panel and empty summaries are excluded", () => {
  assert.equal(
    shouldAutoTranslateLeadSummary({ source: "voice", summary: AI_SUMMARY }, [], "en"),
    false
  );
  assert.equal(shouldAutoTranslateLeadSummary({ source: "voice", summary: "" }, [], "tr"), false);
  assert.equal(shouldAutoTranslateLeadSummary({ source: "voice", summary: "  " }, [], "tr"), false);
  assert.equal(shouldAutoTranslateLeadSummary(null, [], "tr"), false);
  assert.equal(shouldAutoTranslateLeadSummary({ source: "voice" }, [], "tr"), false);
});
