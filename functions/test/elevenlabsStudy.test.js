"use strict";

/**
 * Tests for the callback-study ElevenLabs webhook
 * (functions/lib/elevenlabsStudy.js): its own-secret signature check,
 * the payload mapping (direction, dynamic variables, messageLeft
 * signals) and the record writes against an in-memory Firestore fake —
 * outbound upsert, callback by external_id, callback matched by
 * caller phone, unmatched callbacks. Run: node --test test/
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
  STUDY_AGENT_ID,
  studyWebhookSecret,
  verifyStudySignature,
  detectMessageLeft,
  extractStudyEvent,
  processStudyEvent,
} = require("../lib/elevenlabsStudy");

const H = 3600; // seconds
const T0 = Date.parse("2026-12-29T14:00:00Z") / 1000; // unix secs
const CLINIC_PHONE = "+17055550142";
const STUDY_PHONE = "+13659092240";

function outboundPayload({
  startSecs = T0,
  conversationId = "conv_out_1",
  externalId = "study-call-1",
  clinicPhone = CLINIC_PHONE,
  agentId = STUDY_AGENT_ID,
  dv = {},
  transcript,
  analysis = {},
  durationSec = 55,
} = {}) {
  return {
    type: "post_call_transcription",
    event_timestamp: startSecs + durationSec + 5,
    data: {
      agent_id: agentId,
      conversation_id: conversationId,
      status: "done",
      transcript:
        transcript !== undefined
          ? transcript
          : [
              {
                role: "agent",
                message:
                  "Hi, this is Sarah calling. Could you please call me back at 365-909-2240? Thank you.",
                time_in_call_secs: 40,
              },
            ],
      metadata: {
        start_time_unix_secs: startSecs,
        call_duration_secs: durationSec,
        phone_call: { direction: "outbound", from_number: STUDY_PHONE, to_number: clinicPhone },
      },
      analysis: {
        call_successful: "success",
        transcript_summary: "Left a voicemail asking for a callback.",
        ...analysis,
      },
      conversation_initiation_client_data: {
        dynamic_variables: {
          clinic_name: "Barrie Family Clinic",
          clinic_type: "family",
          scenario: "new-patient appointment",
          external_id: externalId,
          ...dv,
        },
      },
    },
  };
}

function inboundPayload({ startSecs, externalId, withDv = false, summary } = {}) {
  const data = {
    agent_id: STUDY_AGENT_ID,
    conversation_id: "conv_in_1",
    status: "done",
    transcript: [{ role: "user", message: "Hi, returning your call about an appointment.", time_in_call_secs: 2 }],
    metadata: {
      start_time_unix_secs: startSecs,
      call_duration_secs: 80,
      phone_call: { direction: "inbound", from_number: CLINIC_PHONE, to_number: STUDY_PHONE },
    },
    analysis: {
      call_successful: "success",
      transcript_summary: summary || "Clinic returned the call and offered an appointment.",
    },
  };
  if (withDv) {
    data.conversation_initiation_client_data = {
      dynamic_variables: {
        clinic_name: "Barrie Family Clinic",
        clinic_type: "family",
        ...(externalId ? { external_id: externalId } : {}),
      },
    };
  } else if (externalId) {
    data.conversation_initiation_client_data = { dynamic_variables: { external_id: externalId } };
  }
  return { type: "post_call_transcription", event_timestamp: startSecs + 90, data };
}

/** In-memory Firestore stand-in: where/limit/get with data(), add, ref.update. */
function fakeDb() {
  const docs = new Map();
  let seq = 0;
  const makeDoc = (id) => ({
    id,
    ref: { id, update: async (patch) => docs.set(id, { ...docs.get(id), ...patch }) },
    data: () => docs.get(id),
  });
  const col = {
    where(field, _op, value) {
      return {
        limit() {
          return {
            async get() {
              const hits = [...docs.keys()].filter((id) => docs.get(id)[field] === value).map(makeDoc);
              return { empty: hits.length === 0, docs: hits };
            },
          };
        },
      };
    },
    async add(data) {
      const id = `doc${++seq}`;
      docs.set(id, data);
      return { id };
    },
  };
  return { collection: () => col, docs };
}

function sign(secret, body, tsSec) {
  const t = String(tsSec || Math.floor(Date.now() / 1000));
  const v0 = crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  return `t=${t},v0=${v0}`;
}

function fakeReq(header, body) {
  return {
    get: (name) => (name === "ElevenLabs-Signature" ? header : undefined),
    rawBody: Buffer.from(body, "utf8"),
    body: {},
  };
}

test("study secret: only its own env var counts", () => {
  assert.equal(studyWebhookSecret({ ELEVENLABS_STUDY_WEBHOOK_SECRET: "study-secret" }), "study-secret");
  // Tenant voice secrets never stand in for the study secret.
  assert.equal(studyWebhookSecret({ ELEVENLABS_WEBHOOK_SECRET: "voice-secret" }), null);
  assert.equal(studyWebhookSecret({}), null);
});

test("verifyStudySignature: study secret passes, anything else fails", () => {
  const body = JSON.stringify(outboundPayload());
  const env = { ELEVENLABS_STUDY_WEBHOOK_SECRET: "study-secret" };
  assert.equal(verifyStudySignature(fakeReq(sign("study-secret", body), body), env), true);
  assert.equal(verifyStudySignature(fakeReq(sign("voice-secret", body), body), env), false);
  assert.equal(verifyStudySignature(fakeReq("", body), env), false);
  // Unset secret → even a correctly-signed request is rejected.
  assert.equal(verifyStudySignature(fakeReq(sign("study-secret", body), body), {}), false);
});

test("extractStudyEvent: outbound mapping, dynamic variables, messageLeft", () => {
  const ev = extractStudyEvent(outboundPayload());
  assert.equal(ev.agentId, STUDY_AGENT_ID);
  assert.equal(ev.direction, "outbound");
  assert.equal(ev.clinicPhone, CLINIC_PHONE);
  assert.equal(ev.startTime.getTime(), T0 * 1000);
  assert.equal(ev.dynamicVariables.clinic_name, "Barrie Family Clinic");
  assert.equal(ev.dynamicVariables.clinic_type, "family");
  assert.equal(ev.dynamicVariables.external_id, "study-call-1");
  assert.equal(ev.messageLeft, true); // agent spoke the callback number
  assert.match(ev.summary, /voicemail/);
});

test("extractStudyEvent never throws on junk", () => {
  for (const junk of [null, undefined, 42, "x", {}, { data: null }, { data: { metadata: "no" } }]) {
    const ev = extractStudyEvent(junk);
    assert.equal(ev.agentId, "");
    assert.equal(ev.direction, "outbound");
  }
});

test("detectMessageLeft: signal order", () => {
  const base = { dc: {}, transcriptTurns: [], durationSec: 10, callSuccessful: "failure" };
  // 1. explicit data-collection value wins both ways
  assert.equal(detectMessageLeft({ ...base, dc: { message_left: { value: true } } }), true);
  assert.equal(
    detectMessageLeft({
      dc: { message_left: "no" },
      transcriptTurns: [{ role: "agent", text: "call me back at 365-909-2240" }],
      durationSec: 90,
      callSuccessful: "success",
    }),
    false
  );
  // 2. agent spoke the callback number
  assert.equal(
    detectMessageLeft({ ...base, transcriptTurns: [{ role: "agent", text: "…call me back at 365 909 2240…" }] }),
    true
  );
  // 3. success + >= 30 s fallback; a user turn saying the number does not count
  assert.equal(detectMessageLeft({ ...base, durationSec: 45, callSuccessful: "success" }), true);
  assert.equal(
    detectMessageLeft({
      ...base,
      transcriptTurns: [{ role: "user", text: "my number is 909-2240" }],
      durationSec: 45,
      callSuccessful: "failure",
    }),
    false
  );
  assert.equal(detectMessageLeft({ ...base, durationSec: 12, callSuccessful: "success" }), false);
});

test("processStudyEvent: another agent's event is ignored, nothing written", async () => {
  const db = fakeDb();
  const res = await processStudyEvent(db, "ravlink", outboundPayload({ agentId: "agent_someone_else" }));
  assert.equal(res.status, "ignored");
  assert.equal(db.docs.size, 0);
});

test("processStudyEvent: outbound upserts the test record", async () => {
  const db = fakeDb();
  const res = await processStudyEvent(db, "ravlink", outboundPayload());
  assert.equal(res.status, "saved");
  assert.equal(res.created, true);
  assert.equal(db.docs.size, 1);
  const stored = db.docs.get(res.id);
  assert.equal(stored.clinicName, "Barrie Family Clinic");
  assert.equal(stored.clinicType, "family");
  assert.equal(stored.clinicPhone, CLINIC_PHONE);
  assert.equal(stored.externalId, "study-call-1");
  assert.equal(stored.messageLeft, true);
  assert.equal(stored.callbackReceived, false);
  assert.equal(stored.calledAt.getTime(), T0 * 1000);

  // A re-delivered webhook for the same call updates, never duplicates.
  const again = await processStudyEvent(db, "ravlink", outboundPayload());
  assert.equal(again.created, false);
  assert.equal(again.id, res.id);
  assert.equal(db.docs.size, 1);
});

test("processStudyEvent: outbound without clinic dynamic variables is invalid, not thrown", async () => {
  const db = fakeDb();
  const payload = outboundPayload();
  delete payload.data.conversation_initiation_client_data;
  const res = await processStudyEvent(db, "ravlink", payload);
  assert.equal(res.status, "invalid");
  assert.match(res.error, /clinicName/);
  assert.equal(db.docs.size, 0);
});

test("processStudyEvent: callback by external_id updates the same record, delay from outbound time", async () => {
  const db = fakeDb();
  const out = await processStudyEvent(db, "ravlink", outboundPayload());
  const res = await processStudyEvent(
    db,
    "ravlink",
    inboundPayload({ startSecs: T0 + 3 * H, externalId: "study-call-1" })
  );
  assert.equal(res.status, "callback-updated");
  assert.equal(res.id, out.id);
  assert.equal(db.docs.size, 1);
  const stored = db.docs.get(out.id);
  assert.equal(stored.callbackReceived, true);
  assert.equal(stored.callbackAt.getTime(), (T0 + 3 * H) * 1000);
  assert.equal(stored.calledAt.getTime(), T0 * 1000); // outbound time preserved
  assert.equal(stored.callbackDelayHours, 3);
  assert.match(stored.callbackOutcome, /returned the call/);
});

test("processStudyEvent: callback without external_id matches the most recent open record by phone", async () => {
  const db = fakeDb();
  const first = await processStudyEvent(db, "ravlink", outboundPayload({ externalId: "study-call-1" }));
  const second = await processStudyEvent(
    db,
    "ravlink",
    outboundPayload({ startSecs: T0 + H, conversationId: "conv_out_2", externalId: "study-call-2" })
  );
  const res = await processStudyEvent(db, "ravlink", inboundPayload({ startSecs: T0 + 3 * H }));
  assert.equal(res.status, "callback-updated");
  assert.equal(res.id, second.id); // most recent open record wins
  assert.equal(db.docs.get(second.id).callbackDelayHours, 2);
  assert.equal(db.docs.get(first.id).callbackReceived, false); // still open

  // The next callback falls to the remaining open record.
  const res2 = await processStudyEvent(db, "ravlink", inboundPayload({ startSecs: T0 + 5 * H }));
  assert.equal(res2.id, first.id);
  assert.equal(db.docs.get(first.id).callbackDelayHours, 5);
});

test("processStudyEvent: unmatched callback creates only with full dynamic variables", async () => {
  const db = fakeDb();
  const bare = await processStudyEvent(db, "ravlink", inboundPayload({ startSecs: T0 + H }));
  assert.equal(bare.status, "unmatched");
  assert.equal(db.docs.size, 0);

  const full = await processStudyEvent(
    db,
    "ravlink",
    inboundPayload({ startSecs: T0 + H, withDv: true, externalId: "study-call-9" })
  );
  assert.equal(full.status, "callback-created");
  assert.equal(db.docs.size, 1);
  const stored = db.docs.get(full.id);
  assert.equal(stored.callbackReceived, true);
  assert.equal(stored.externalId, "study-call-9");
  assert.match(stored.notes, /no logged outbound/);
});
