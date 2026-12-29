"use strict";

/**
 * Barrie clinic callback study — ElevenLabs post-call webhook for the
 * STUDY agent only ("Barrie Clinic Study — Patient Caller"). The study
 * agent gets its OWN endpoint (/elevenLabsStudyWebhook?tenant=ravlink)
 * and its OWN HMAC secret — ELEVENLABS_STUDY_WEBHOOK_SECRET — never a
 * tenant voice secret (lib/elevenlabs.js): study calls are not leads,
 * they must never enter the intake pipeline, and one surface's secret
 * must not authorize the other. When the env var is unset the endpoint
 * rejects everything (verification simply fails).
 *
 * Dynamic variables the outbound calls MUST carry (set by whoever
 * places the call — the ElevenLabs outbound/Twilio initiation):
 *   clinic_name   e.g. "Barrie Family Clinic"          (required)
 *   clinic_type   "family" | "dental"                  (required)
 *   scenario      e.g. "new-patient appointment"
 *   external_id   the study's own call id — the upsert key tying the
 *                 outbound record and its later callback together.
 *                 Falls back to the ElevenLabs conversation_id.
 * ElevenLabs echoes initiation dynamic variables back in the post-call
 * payload at data.conversation_initiation_client_data.dynamic_variables
 * (other shapes put them at data.metadata.dynamic_variables; agent
 * data-collection fields of the same names are the last fallback).
 *
 * Direction comes from metadata.phone_call.direction. OUTBOUND calls
 * upsert the test record via lib/callbackTest.js saveCallbackTest.
 * INBOUND calls are clinics calling back: the record is found by
 * external_id when the callback carries one, else it is the most
 * recent still-open (no callback yet) record for the caller's number,
 * and the callback fields are merged onto THAT record so calledAt —
 * and therefore the delay the panel reports — stays the outbound
 * call's time, never the callback's.
 *
 * messageLeft (outbound): ElevenLabs carries no first-class
 * "reached voicemail" flag in the post-call payload, so the best
 * available signals are used, in order:
 *   1. an explicit data-collection field `message_left` (truthy/falsy);
 *   2. the agent actually spoke the callback number on the call —
 *      every study voicemail script ends with "call me back at
 *      365-909-2240", so an agent transcript turn containing the
 *      digits 9092240 means the message was delivered (voicemail or
 *      a live person);
 *   3. analysis.call_successful === "success" with >= 30 s duration —
 *      long enough to clear an IVR and speak the ~20 s message.
 * Anything else counts as no message.
 *
 * Nothing here throws on a malformed payload: extraction is defensive
 * (the lib/elevenlabs.js lesson — the webhook shape is not under our
 * control) and processing returns a status object the endpoint logs
 * and answers 200 with; only a structurally unusable body (not an
 * object / no data at all) is a 400, and that call is the endpoint's.
 */

const { FieldValue } = require("firebase-admin/firestore");
const { verifySignature, dcValue } = require("./elevenlabs");
const { normalizePhone, looseKey } = require("./normalize");
const { cleanTranscriptTurns } = require("./transcript");
const {
  CLINIC_TYPES,
  parseTime,
  normalizeCallbackTest,
  saveCallbackTest,
} = require("./callbackTest");

const STUDY_AGENT_ID = "agent_6501mb1stmdxef7tkmyhwkvz8bp2";
const STUDY_SECRET_ENV = "ELEVENLABS_STUDY_WEBHOOK_SECRET";
const CALLBACK_NUMBER_DIGITS = "9092240"; // digits of the +1 365-909-2240 callback line
const MIN_MESSAGE_DURATION_SEC = 30;
const DYNAMIC_VARIABLE_KEYS = ["clinic_name", "clinic_type", "scenario", "external_id"];

function asString(v) {
  return typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim();
}

/** The study webhook's own HMAC secret, or null when unconfigured. `env` is injectable for tests. */
function studyWebhookSecret(env) {
  const e = env || process.env;
  return e[STUDY_SECRET_ENV] || null;
}

/**
 * Verify an Express/Firebase request against the study secret, using
 * the same ElevenLabs-Signature scheme as lib/elevenlabs.js.
 * No secret → never verifies.
 */
function verifyStudySignature(req, env) {
  const secret = studyWebhookSecret(env);
  if (!secret) return false;
  const raw = req.rawBody ? req.rawBody.toString("utf8") : JSON.stringify(req.body || {});
  return verifySignature({ header: req.get("ElevenLabs-Signature"), rawBody: raw, secret });
}

/** The call's dynamic variables, from every place ElevenLabs puts them (first hit wins). */
function dynamicVariablesOf(d, dc) {
  const sources = [
    d.conversation_initiation_client_data && d.conversation_initiation_client_data.dynamic_variables,
    (d.metadata || {}).dynamic_variables,
    dc,
  ];
  const out = {};
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    for (const key of DYNAMIC_VARIABLE_KEYS) {
      if (out[key] === undefined) {
        const v = asString(dcValue(src[key]));
        if (v) out[key] = v;
      }
    }
  }
  return out;
}

/**
 * Did the outbound call leave its message? Signal order documented in
 * the file header: explicit data-collection field, then the agent
 * speaking the callback number, then success + enough duration.
 */
function detectMessageLeft({ dc, transcriptTurns, durationSec, callSuccessful }) {
  const explicit = dcValue(dc && dc.message_left);
  if (explicit === true) return true;
  if (typeof explicit === "string") {
    const k = looseKey(explicit);
    if (k === "true" || k === "yes") return true;
    if (k === "false" || k === "no") return false;
  }
  const spokeNumber = (transcriptTurns || []).some(
    (t) => t.role === "agent" && t.text.replace(/\D/g, "").includes(CALLBACK_NUMBER_DIGITS)
  );
  if (spokeNumber) return true;
  return (
    callSuccessful === "success" &&
    typeof durationSec === "number" &&
    durationSec >= MIN_MESSAGE_DURATION_SEC
  );
}

/**
 * Map an ElevenLabs post-call webhook body to the study event shape.
 * Pure and defensive — any missing/misshaped field degrades to an
 * empty value instead of throwing.
 */
function extractStudyEvent(body) {
  const b = body && typeof body === "object" ? body : {};
  const d = b.data && typeof b.data === "object" ? b.data : b;
  const md = d.metadata && typeof d.metadata === "object" ? d.metadata : {};
  const phoneCall = md.phone_call && typeof md.phone_call === "object" ? md.phone_call : {};
  const analysis = d.analysis && typeof d.analysis === "object" ? d.analysis : {};
  const dc =
    analysis.data_collection_results && typeof analysis.data_collection_results === "object"
      ? analysis.data_collection_results
      : {};

  const direction = phoneCall.direction === "inbound" ? "inbound" : "outbound";
  // Outbound: we called the clinic (to_number). Inbound: the clinic is
  // the caller (from_number). external_number is ElevenLabs' name for
  // the non-agent party on phone calls — the fallback for both.
  const clinicPhoneRaw =
    direction === "inbound"
      ? phoneCall.from_number || phoneCall.external_number
      : phoneCall.to_number || phoneCall.external_number;

  const startSecs =
    typeof md.start_time_unix_secs === "number"
      ? md.start_time_unix_secs
      : typeof b.event_timestamp === "number"
        ? b.event_timestamp
        : null;
  const durationSec = typeof md.call_duration_secs === "number" ? md.call_duration_secs : null;
  const callSuccessful = asString(analysis.call_successful);
  const transcriptTurns = cleanTranscriptTurns(d.transcript);

  return {
    agentId: asString(d.agent_id),
    conversationId: asString(d.conversation_id || b.conversation_id),
    direction,
    startTime: startSecs ? new Date(startSecs * 1000) : null,
    durationSec,
    clinicPhone: normalizePhone(clinicPhoneRaw) || asString(clinicPhoneRaw),
    dynamicVariables: dynamicVariablesOf(d, dc),
    summary: asString(analysis.transcript_summary || analysis.call_summary),
    callSuccessful,
    messageLeft: detectMessageLeft({
      dc,
      transcriptTurns,
      durationSec,
      callSuccessful,
    }),
    transcriptTurns,
  };
}

/** Provenance line stored on records this webhook creates: summary + conversation + duration. */
function studyNotes(event) {
  const bits = [];
  if (event.summary) bits.push(event.summary);
  bits.push(`ElevenLabs ${event.conversationId || "(no conversation id)"}`);
  if (typeof event.durationSec === "number") bits.push(`${event.durationSec}s`);
  return bits.join(" · ").slice(0, 1000);
}

/** The saveCallbackTest body for an outbound study call. */
function buildOutboundBody(event) {
  const dv = event.dynamicVariables;
  return {
    clinicName: dv.clinic_name || "",
    clinicType: (dv.clinic_type || "").toLowerCase(),
    clinicPhone: event.clinicPhone,
    calledAt: event.startTime ? event.startTime.toISOString() : undefined,
    scenario: dv.scenario || "",
    messageLeft: event.messageLeft,
    externalId: dv.external_id || event.conversationId,
    notes: studyNotes(event),
  };
}

/**
 * Find the record an inbound callback belongs to: by external_id when
 * the callback carries one, else the most recent still-open record
 * (callbackReceived falsy) for the caller's number. Returns the
 * Firestore doc or null.
 */
async function findCallbackTarget(db, tenantId, event) {
  const col = db.collection(`tenants/${tenantId}/callbackTests`);
  const dv = event.dynamicVariables;
  if (dv.external_id) {
    const snap = await col.where("externalId", "==", dv.external_id).limit(1).get();
    if (!snap.empty) return snap.docs[0];
  }
  if (event.clinicPhone) {
    const snap = await col.where("clinicPhone", "==", event.clinicPhone).limit(50).get();
    let best = null;
    let bestMs = -Infinity;
    for (const doc of snap.docs) {
      const data = doc.data() || {};
      if (data.callbackReceived) continue;
      const t = parseTime(data.calledAt);
      const ms = t ? t.getTime() : 0;
      if (ms >= bestMs) {
        best = doc;
        bestMs = ms;
      }
    }
    return best;
  }
  return null;
}

/**
 * Merge a callback onto an existing record: the outbound fields (above
 * all calledAt, so the delay stays honest) come from the record, the
 * callback fields from the event. The merge goes through
 * normalizeCallbackTest so validation and the server-side delay
 * recompute are identical to the intake endpoint's. Returns
 * { id } or { error }.
 */
async function applyCallback(doc, event) {
  const existing = doc.data() || {};
  const dv = event.dynamicVariables;
  const merged = {
    clinicName: existing.clinicName || dv.clinic_name || "",
    clinicType: existing.clinicType || (dv.clinic_type || "").toLowerCase(),
    clinicPhone: existing.clinicPhone || event.clinicPhone,
    calledAt: existing.calledAt || event.startTime,
    scenario: existing.scenario || dv.scenario || "",
    ivrPath: existing.ivrPath || "",
    messageLeft: Boolean(existing.messageLeft),
    callbackReceived: true,
    callbackAt: event.startTime,
    callbackOutcome: event.summary || existing.callbackOutcome || "",
    notes: existing.notes || studyNotes(event),
    externalId: existing.externalId || dv.external_id || event.conversationId,
    testRecord: Boolean(existing.testRecord),
  };
  const { record, error } = normalizeCallbackTest(merged);
  if (error) return { error };
  await doc.ref.update({ ...record, updatedAt: FieldValue.serverTimestamp() });
  return { id: doc.id };
}

/**
 * Process one post-call webhook body for the study agent. Returns a
 * status object — { status: "saved"|"callback-updated"|
 * "callback-created", id, created } on a write, { status: "ignored" }
 * for another agent's event, { status: "unmatched" } for a callback
 * with nothing to attach to, { status: "invalid", error } when the
 * record fails validation. Never throws on payload shape.
 */
async function processStudyEvent(db, tenantId, body) {
  const event = extractStudyEvent(body);
  if (event.agentId !== STUDY_AGENT_ID) {
    return { status: "ignored", reason: "other-agent" };
  }
  // The webhook lands moments after the call ends; when the payload
  // carries no start time, receipt time is the closest honest value.
  if (!event.startTime) event.startTime = new Date();

  if (event.direction === "inbound") {
    const target = await findCallbackTarget(db, tenantId, event);
    if (target) {
      const applied = await applyCallback(target, event);
      if (applied.error) {
        console.warn(`[elevenlabs-study] callback merge rejected: ${applied.error}`);
        return { status: "invalid", error: applied.error };
      }
      return { status: "callback-updated", id: applied.id, created: false };
    }
    // No open record to attach to: create one only when the callback
    // itself carries the full dynamic variables (calledAt is then the
    // callback time — flagged in the notes); otherwise log and drop.
    const dv = event.dynamicVariables;
    if (dv.clinic_name && CLINIC_TYPES.includes((dv.clinic_type || "").toLowerCase())) {
      const created = await saveCallbackTest(db, tenantId, {
        clinicName: dv.clinic_name,
        clinicType: dv.clinic_type.toLowerCase(),
        clinicPhone: event.clinicPhone,
        calledAt: event.startTime.toISOString(),
        scenario: dv.scenario || "",
        callbackReceived: true,
        callbackAt: event.startTime.toISOString(),
        callbackOutcome: event.summary,
        externalId: dv.external_id || event.conversationId,
        notes: "Callback arrived with no logged outbound call — calledAt approximated by the callback time.",
      });
      if (created.error) {
        console.warn(`[elevenlabs-study] callback create rejected: ${created.error}`);
        return { status: "invalid", error: created.error };
      }
      return { status: "callback-created", id: created.id, created: true };
    }
    console.warn(
      "[elevenlabs-study] inbound callback matched no open record and carried no clinic dynamic variables — dropped"
    );
    return { status: "unmatched" };
  }

  // Outbound: upsert the test record (saveCallbackTest keys on externalId).
  const saved = await saveCallbackTest(db, tenantId, buildOutboundBody(event));
  if (saved.error) {
    console.warn(`[elevenlabs-study] outbound record rejected: ${saved.error}`);
    return { status: "invalid", error: saved.error };
  }
  return { status: "saved", id: saved.id, created: saved.created };
}

module.exports = {
  STUDY_AGENT_ID,
  STUDY_SECRET_ENV,
  studyWebhookSecret,
  verifyStudySignature,
  detectMessageLeft,
  extractStudyEvent,
  buildOutboundBody,
  findCallbackTarget,
  processStudyEvent,
};
