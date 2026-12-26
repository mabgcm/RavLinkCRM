"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
  mapElevenLabs,
  normalizeDecisionMaker,
  extractCollectedFields,
  enrichVoiceIntake,
  analysisKeyNames,
} = require("../lib/elevenlabs");

/* ---------------------------------------------------------------------------
 * Fixtures shaped on the verified 2026-12-25 case: conversation
 * conv_8101mahwntgheex8jgenp2n0g9ft (caller "Peter"). The webhook payload
 * carried transcript_summary + transcript + phone metadata but NO usable
 * data_collection_results; the conversation API record held everything.
 * ------------------------------------------------------------------------- */

const CONV_ID = "conv_8101mahwntgheex8jgenp2n0g9ft";

const BROKEN_WEBHOOK_BODY = {
  type: "post_call_transcription",
  data: {
    conversation_id: CONV_ID,
    metadata: {
      call_duration_secs: 187,
      phone_call: { external_number: "+14372196444" },
    },
    analysis: {
      transcript_summary: "Peter from İstanbul Doner House asked about a website with online ordering.",
      // data_collection_results absent — the observed failure shape.
    },
    transcript: [
      { role: "agent", message: "Thanks for calling Rav Link.", time_in_call_secs: 0 },
      { role: "user", message: "Hi, this is Peter from İstanbul Doner House.", time_in_call_secs: 3 },
    ],
  },
};

const API_CONVO = {
  conversation_id: CONV_ID,
  analysis: {
    transcript_summary: "Peter from İstanbul Doner House asked about a website with online ordering.",
    data_collection_results: {
      caller_name: { value: "Peter", rationale: "Caller introduced himself as Peter." },
      business_name: { value: "İstanbul Doner House" },
      email: { value: "info@istanbuldonerhouse.ca" },
      area: { value: "Mississauga" },
      service: { value: "website-design" },
      decision_maker: { value: "yes" },
    },
  },
};

function okFetch(payload, calls) {
  return async (url, opts) => {
    if (calls) calls.push({ url, opts });
    return { ok: true, status: 200, json: async () => payload };
  };
}

/* ---- mapElevenLabs: decision_maker normalization ------------------------ */

function webhookWithDc(dc) {
  return {
    data: {
      conversation_id: "conv_dm",
      metadata: { phone_call: { external_number: "+14165550134" } },
      analysis: { data_collection_results: dc },
      transcript: [],
    },
  };
}

test("mapElevenLabs: appointment fields pass through from data collection and body", () => {
  const fromDc = mapElevenLabs(webhookWithDc({
    appointment_at: { value: "2026-12-29T20:00:00.000Z" },
    meeting_link: { value: "https://zoom.us/j/555" },
  }));
  assert.equal(fromDc.appointmentAt, "2026-12-29T20:00:00.000Z");
  assert.equal(fromDc.appointmentLink, "https://zoom.us/j/555");

  const fromBody = mapElevenLabs({
    data: {
      conversation_id: "conv_appt",
      metadata: { phone_call: { external_number: "+14165550134" } },
      analysis: {},
      transcript: [],
    },
    appointmentAt: "2026-12-30T15:00:00.000Z",
    appointmentLink: "https://calendar.google.com/event/abc",
  });
  assert.equal(fromBody.appointmentAt, "2026-12-30T15:00:00.000Z");
  assert.equal(fromBody.appointmentLink, "https://calendar.google.com/event/abc");

  const none = mapElevenLabs(webhookWithDc({ caller_name: { value: "Jane" } }));
  assert.equal(none.appointmentAt, undefined);
  assert.equal(none.appointmentLink, undefined);
});

test("mapElevenLabs: decision_maker 'yes' -> true, 'no' -> false", () => {
  assert.equal(mapElevenLabs(webhookWithDc({ decision_maker: { value: "yes" } })).decisionMaker, true);
  assert.equal(mapElevenLabs(webhookWithDc({ decision_maker: { value: "no" } })).decisionMaker, false);
  assert.equal(mapElevenLabs(webhookWithDc({ decision_maker: { value: true } })).decisionMaker, true);
  assert.equal(mapElevenLabs(webhookWithDc({ decision_maker: { value: false } })).decisionMaker, false);
  // Unwrapped plain values work too.
  assert.equal(mapElevenLabs(webhookWithDc({ decision_maker: "yes" })).decisionMaker, true);
});

test("normalizeDecisionMaker: other values pass through untouched", () => {
  assert.equal(normalizeDecisionMaker("access"), "access");
  assert.equal(normalizeDecisionMaker(undefined), undefined);
  assert.equal(normalizeDecisionMaker(" Yes "), true);
  assert.equal(normalizeDecisionMaker("NO"), false);
});

test("mapElevenLabs: the broken 2026-12-25 payload maps summary/phone but no collected fields", () => {
  const mapped = mapElevenLabs(BROKEN_WEBHOOK_BODY);
  assert.equal(mapped.phone, "+14372196444");
  assert.equal(mapped.elevenLabsConversationId, CONV_ID);
  assert.match(mapped.summary, /Peter from/);
  assert.equal(mapped.name, undefined);
  assert.equal(mapped.businessName, undefined);
  assert.equal(mapped.email, undefined);
  assert.equal(mapped.transcriptTurns.length, 2);
});

/* ---- Enrichment ---------------------------------------------------------- */

test("enrichVoiceIntake: fills missing collected fields from the conversation API", async () => {
  const calls = [];
  const mapped = mapElevenLabs(BROKEN_WEBHOOK_BODY);
  const enriched = await enrichVoiceIntake(mapped, {
    apiKey: "test-key",
    fetchImpl: okFetch(API_CONVO, calls),
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, new RegExp(`/v1/convai/conversations/${CONV_ID}$`));
  assert.equal(calls[0].opts.headers["xi-api-key"], "test-key");
  assert.equal(enriched.name, "Peter");
  assert.equal(enriched.businessName, "İstanbul Doner House");
  assert.equal(enriched.email, "info@istanbuldonerhouse.ca");
  assert.equal(enriched.area, "Mississauga");
  assert.equal(enriched.service, "website-design");
  assert.equal(enriched.decisionMaker, true);
  // Webhook-carried fields survive untouched.
  assert.equal(enriched.phone, "+14372196444");
  assert.equal(enriched.summary, mapped.summary);
});

test("enrichVoiceIntake: webhook values take precedence over API values", async () => {
  const mapped = {
    ...mapElevenLabs(BROKEN_WEBHOOK_BODY),
    summary: "Webhook summary wins.",
    timing: "immediate",
    decisionMaker: false, // the webhook collected an explicit "no"
  };
  const apiConvo = {
    analysis: {
      transcript_summary: "API summary must NOT win.",
      data_collection_results: {
        caller_name: { value: "Peter" },
        business_name: { value: "İstanbul Doner House" },
        email: { value: "info@istanbuldonerhouse.ca" },
        timing: { value: "exploring" },
        decision_maker: { value: "yes" },
      },
    },
  };
  const enriched = await enrichVoiceIntake(mapped, { apiKey: "k", fetchImpl: okFetch(apiConvo) });
  assert.equal(enriched.summary, "Webhook summary wins.");
  assert.equal(enriched.timing, "immediate");
  assert.equal(enriched.decisionMaker, false);
  // Genuine gaps still fill.
  assert.equal(enriched.name, "Peter");
  assert.equal(enriched.email, "info@istanbuldonerhouse.ca");
});

test("enrichVoiceIntake: API failure leaves the intake result unchanged", async () => {
  const mapped = mapElevenLabs(BROKEN_WEBHOOK_BODY);
  const throwing = async () => {
    throw new Error("network down");
  };
  assert.deepEqual(await enrichVoiceIntake(mapped, { apiKey: "k", fetchImpl: throwing }), mapped);

  const http500 = async () => ({ ok: false, status: 500, json: async () => ({}) });
  assert.deepEqual(await enrichVoiceIntake(mapped, { apiKey: "k", fetchImpl: http500 }), mapped);

  const badJson = async () => ({
    ok: true,
    status: 200,
    json: async () => {
      throw new Error("not json");
    },
  });
  assert.deepEqual(await enrichVoiceIntake(mapped, { apiKey: "k", fetchImpl: badJson }), mapped);
});

test("enrichVoiceIntake: no fetch when a key exists or the trigger is not met", async () => {
  let calls = 0;
  const counting = async () => {
    calls += 1;
    return { ok: true, status: 200, json: async () => API_CONVO };
  };
  const mapped = mapElevenLabs(BROKEN_WEBHOOK_BODY);
  // No API key configured -> unchanged, no fetch.
  assert.deepEqual(await enrichVoiceIntake(mapped, { apiKey: "", fetchImpl: counting }), mapped);
  assert.equal(calls, 0);
  // No conversation id -> unchanged, no fetch.
  assert.deepEqual(
    await enrichVoiceIntake({ ...mapped, elevenLabsConversationId: "" }, { apiKey: "k", fetchImpl: counting }),
    { ...mapped, elevenLabsConversationId: "" }
  );
  assert.equal(calls, 0);
  // Identity fields already present -> trigger not met, no fetch.
  const complete = { ...mapped, name: "Peter", businessName: "İstanbul Doner House", email: "info@istanbuldonerhouse.ca" };
  assert.deepEqual(await enrichVoiceIntake(complete, { apiKey: "k", fetchImpl: counting }), complete);
  assert.equal(calls, 0);
});

test("extractCollectedFields: unwraps { value } objects and normalizes decision_maker", () => {
  const fields = extractCollectedFields(API_CONVO);
  assert.equal(fields.name, "Peter");
  assert.equal(fields.businessName, "İstanbul Doner House");
  assert.equal(fields.email, "info@istanbuldonerhouse.ca");
  assert.equal(fields.area, "Mississauga");
  assert.equal(fields.service, "website-design");
  assert.equal(fields.decisionMaker, true);
  assert.match(fields.summary, /Peter from/);
  assert.deepEqual(extractCollectedFields(null).name, undefined);
  assert.deepEqual(extractCollectedFields({}).summary, undefined);
});

/* ---- Diagnostics ---------------------------------------------------------- */

test("analysisKeyNames: sorted key names only, both payload shapes", () => {
  const keys = analysisKeyNames(BROKEN_WEBHOOK_BODY);
  assert.deepEqual(keys.analysis, ["transcript_summary"]);
  assert.deepEqual(keys.dataCollection, []);

  const withDc = analysisKeyNames({
    analysis: {
      transcript_summary: "x",
      data_collection_results: { email: { value: "a@b.ca" }, caller_name: { value: "P" } },
    },
  });
  assert.deepEqual(withDc.analysis, ["data_collection_results", "transcript_summary"]);
  assert.deepEqual(withDc.dataCollection, ["caller_name", "email"]);
  assert.deepEqual(analysisKeyNames({}), { analysis: [], dataCollection: [] });
});
