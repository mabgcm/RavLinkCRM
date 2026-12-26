"use strict";

/**
 * ElevenLabs post-call webhook signature verification — per tenant.
 *
 * ElevenLabs cannot send custom headers; it signs each webhook request
 * instead (header `ElevenLabs-Signature: t=<unix>,v0=<hex HMAC-SHA256 of
 * "<t>.<raw body>">`) with the secret of that webhook endpoint. Every
 * tenant's agent uses its OWN endpoint (`/elevenLabsWebhook?tenant=<slug>`)
 * and therefore its own secret, so secrets resolve per tenant:
 *
 *   ELEVENLABS_WEBHOOK_SECRET_<TENANT>   e.g. ..._MCAZE — wins when set
 *   ELEVENLABS_WEBHOOK_SECRET            the default (tenant "ravlink")
 *
 * A non-default tenant with no secret of its own resolves to NO secret —
 * never to the default tenant's. Its signed requests are rejected (the
 * verification simply fails), so one tenant's webhook secret can never
 * authorize another tenant's calls. The only remaining path for such a
 * tenant is the shared intake-secret header, which ElevenLabs never sends
 * (only our own tests use it).
 */

const crypto = require("crypto");
const { looseKey } = require("./normalize");
const { cleanTranscriptTurns } = require("./transcript");

const DEFAULT_TENANT = "ravlink";
const BASE_ENV = "ELEVENLABS_WEBHOOK_SECRET";
const MAX_SKEW_SEC = 30 * 60;

/** Env var name holding the webhook secret for a tenant. */
function webhookSecretEnvName(tenantId) {
  const suffix = String(tenantId || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_");
  return suffix ? `${BASE_ENV}_${suffix}` : BASE_ENV;
}

/**
 * The HMAC secret for a tenant, or null when none is configured for it.
 * `env` is injectable for tests; defaults to process.env.
 */
function webhookSecretFor(tenantId, env) {
  const e = env || process.env;
  const specific = e[webhookSecretEnvName(tenantId)];
  if (specific) return specific;
  if (!tenantId || tenantId === DEFAULT_TENANT) return e[BASE_ENV] || null;
  return null;
}

/**
 * Verify an `ElevenLabs-Signature` header value against a raw body.
 * Pure — `nowMs` is injectable for tests. No secret → never verifies.
 */
function verifySignature({ header, rawBody, secret, nowMs }) {
  if (!secret) return false;
  const parts = {};
  for (const kv of String(header || "").split(",")) {
    const i = kv.indexOf("=");
    if (i > 0) parts[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
  }
  const t = parts.t;
  const v0 = parts.v0;
  if (!t || !v0) return false;
  const ts = Number(t);
  const now = typeof nowMs === "number" ? nowMs : Date.now();
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > MAX_SKEW_SEC) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(v0);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Verify an Express/Firebase request for a tenant, using its own secret. */
function verifyRequestSignature(req, tenantId, env) {
  const secret = webhookSecretFor(tenantId, env);
  if (!secret) return false;
  const raw = req.rawBody ? req.rawBody.toString("utf8") : JSON.stringify(req.body || {});
  return verifySignature({ header: req.get("ElevenLabs-Signature"), rawBody: raw, secret });
}

/* ---------------------------------------------------------------------------
 * Webhook payload mapping + conversation-API enrichment.
 *
 * Root cause this guards against (verified 2026-12-25, conversation
 * conv_8101mahwntgheex8jgenp2n0g9ft): a real call's post-call webhook
 * payload carried analysis.transcript_summary, the transcript and the
 * phone metadata — but NO usable analysis.data_collection_results, even
 * though ElevenLabs' own conversation record held caller_name,
 * business_name, email, area, service and decision_maker. The lead was
 * created "Unnamed" with every collected field empty. The webhook shape
 * is not under our control, so when the mapped intake is missing the
 * collected identity fields we fall back to the conversation API (the
 * same record getTranscript already reads) and fill ONLY the gaps —
 * webhook values always win.
 * ------------------------------------------------------------------------- */

/** ElevenLabs wraps collected values as { value, rationale } — unwrap. */
function dcValue(v) {
  if (v && typeof v === "object" && "value" in v) return v.value;
  return v;
}

/**
 * The agent's data-collection fields are String type, so decision_maker
 * arrives as "yes"/"no" text (or a real boolean). Normalize to a boolean
 * so scoring sees one shape; anything else ("access", undefined, …)
 * passes through untouched — scoring's isDecisionMaker handles those.
 */
function normalizeDecisionMaker(value) {
  if (value === true || value === false) return value;
  if (typeof value === "string") {
    const key = looseKey(value);
    if (key === "yes") return true;
    if (key === "no") return false;
  }
  return value;
}

/** Map an ElevenLabs post-call webhook body to the shared intake shape. */
function mapElevenLabs(body) {
  const d = body.data || body;
  const md = d.metadata || {};
  const phoneCall = md.phone_call || {};
  const analysis = d.analysis || {};
  const dc = analysis.data_collection_results || {};
  const pick = (...vals) => vals.find((v) => v !== undefined && v !== null && v !== "");

  const conversationId = pick(d.conversation_id, body.conversationId);
  return {
    phone: pick(phoneCall.external_number, phoneCall.from_number, body.phone),
    name: pick(dcValue(dc.caller_name), dcValue(dc.name), body.name),
    businessName: pick(dcValue(dc.business_name), body.businessName),
    email: pick(dcValue(dc.email), body.email),
    area: pick(dcValue(dc.area), dcValue(dc.city), body.area),
    service: pick(dcValue(dc.service), body.service),
    timing: pick(dcValue(dc.timing), body.timing),
    decisionMaker: normalizeDecisionMaker(pick(dcValue(dc.decision_maker), body.decisionMaker)),
    budgetSignal: pick(dcValue(dc.budget_signal), body.budgetSignal),
    summary: pick(analysis.transcript_summary, analysis.call_summary, body.summary),
    // A consultation booked on the call: the agent's data-collection
    // field names are not fixed, so accept the plausible spellings —
    // lib/intake.js validates the value before it is stored.
    appointmentAt: pick(
      dcValue(dc.appointment_at), dcValue(dc.appointmentAt),
      dcValue(dc.appointment_time), dcValue(dc.appointment_datetime),
      body.appointmentAt
    ),
    appointmentLink: pick(
      dcValue(dc.appointment_link), dcValue(dc.appointmentLink),
      dcValue(dc.meeting_link), dcValue(dc.zoom_link),
      body.appointmentLink
    ),
    language: pick(dcValue(dc.language), body.language),
    urgency: body.urgency,
    complaint: Boolean(dcValue(dc.complaint) || body.complaint),
    elevenLabsConversationId: conversationId || "",
    durationSec: typeof md.call_duration_secs === "number" ? md.call_duration_secs : undefined,
    // Owner request 2026-12-23: the cleaned transcript turns ARE passed
    // through and stored on the call record (see lib/intake.js callRecord)
    // so the panel can render the conversation natively.
    transcriptTurns: cleanTranscriptTurns(d.transcript),
    // No ElevenLabs page URL is stored: their conversation-page URL format
    // died (links land on a "Page not found" page — verified 2026-12-23),
    // and the panel renders transcripts natively from the stored turns /
    // the getTranscript function, keyed by elevenLabsConversationId.
    transcriptUrl: "",
  };
}

/**
 * Pull the collected fields out of an ElevenLabs conversation object (the
 * GET /v1/convai/conversations/<id> shape) — same fields, same unwrapping
 * and same decision_maker normalization as the webhook mapping.
 */
function extractCollectedFields(convo) {
  const analysis = (convo && convo.analysis) || {};
  const dc = analysis.data_collection_results || {};
  const pick = (...vals) => vals.find((v) => v !== undefined && v !== null && v !== "");
  return {
    name: pick(dcValue(dc.caller_name), dcValue(dc.name)),
    businessName: pick(dcValue(dc.business_name)),
    email: pick(dcValue(dc.email)),
    area: pick(dcValue(dc.area), dcValue(dc.city)),
    service: pick(dcValue(dc.service)),
    timing: pick(dcValue(dc.timing)),
    decisionMaker: normalizeDecisionMaker(pick(dcValue(dc.decision_maker))),
    budgetSignal: pick(dcValue(dc.budget_signal)),
    language: pick(dcValue(dc.language)),
    summary: pick(analysis.transcript_summary, analysis.call_summary),
    complaint: Boolean(dcValue(dc.complaint)),
  };
}

function isBlank(v) {
  return v === undefined || v === null || (typeof v === "string" && v.trim() === "");
}

/**
 * GET one conversation from the ElevenLabs API. Returns the parsed body,
 * or null on ANY failure (non-200, network, bad JSON) — enrichment is a
 * fallback, never a reason to fail an intake. Logs the failure class
 * only; the API key and all field values stay out of the logs.
 * `fetchImpl` is injectable for tests.
 */
async function fetchConversation(conversationId, opts) {
  const options = opts || {};
  const doFetch = options.fetchImpl || (typeof fetch === "function" ? fetch : null);
  if (!doFetch || !options.apiKey || !conversationId) return null;
  try {
    const resp = await doFetch(
      `https://api.elevenlabs.io/v1/convai/conversations/${encodeURIComponent(conversationId)}`,
      { headers: { "xi-api-key": options.apiKey } }
    );
    if (!resp || !resp.ok) {
      console.warn(
        `[elevenlabs] enrichment fetch failed (HTTP ${resp ? resp.status : "no response"}) — continuing with webhook data only`
      );
      return null;
    }
    return await resp.json();
  } catch (err) {
    console.warn(
      `[elevenlabs] enrichment fetch failed (${(err && err.code) || "network error"}) — continuing with webhook data only`
    );
    return null;
  }
}

const ENRICH_STRING_FIELDS = [
  "name", "businessName", "email", "area", "service",
  "timing", "budgetSignal", "language", "summary",
];

/**
 * Fill a webhook-mapped intake's missing collected fields from the
 * ElevenLabs conversation API. Triggers ONLY when name, businessName AND
 * email all came back empty (the observed failure shape) and a
 * conversation id + ELEVENLABS_API_KEY are available. Fills only fields
 * the webhook left empty — webhook values always win — and returns the
 * input unchanged when there is nothing to fetch or the fetch fails.
 */
async function enrichVoiceIntake(mapped, opts) {
  const options = opts || {};
  if (!mapped) return mapped;
  if (!isBlank(mapped.name) || !isBlank(mapped.businessName) || !isBlank(mapped.email)) {
    return mapped;
  }
  const apiKey = options.apiKey !== undefined ? options.apiKey : process.env.ELEVENLABS_API_KEY;
  if (!mapped.elevenLabsConversationId || !apiKey) return mapped;
  const convo = await fetchConversation(mapped.elevenLabsConversationId, {
    apiKey,
    fetchImpl: options.fetchImpl,
  });
  if (!convo) return mapped;

  const fields = extractCollectedFields(convo);
  const out = { ...mapped };
  for (const key of ENRICH_STRING_FIELDS) {
    if (isBlank(out[key]) && !isBlank(fields[key])) out[key] = fields[key];
  }
  // decisionMaker: false is a real collected value, not a gap.
  if (
    (out.decisionMaker === undefined || out.decisionMaker === null || out.decisionMaker === "") &&
    fields.decisionMaker !== undefined
  ) {
    out.decisionMaker = fields.decisionMaker;
  }
  if (!out.complaint && fields.complaint) out.complaint = true;
  return out;
}

/**
 * Keys-only shape of a webhook payload: the sorted key NAMES of
 * analysis and of analysis.data_collection_results (never values), so
 * the next real call's logs show exactly what the webhook sent.
 */
function analysisKeyNames(body) {
  const d = (body && body.data) || body || {};
  const analysis = d.analysis || {};
  const dc = analysis.data_collection_results || {};
  return {
    analysis: Object.keys(analysis).sort(),
    dataCollection: Object.keys(dc).sort(),
  };
}

module.exports = {
  DEFAULT_TENANT,
  webhookSecretEnvName,
  webhookSecretFor,
  verifySignature,
  verifyRequestSignature,
  dcValue,
  normalizeDecisionMaker,
  mapElevenLabs,
  extractCollectedFields,
  fetchConversation,
  enrichVoiceIntake,
  analysisKeyNames,
};
