"use strict";

/**
 * Rav Link CRM — Cloud Functions entry points.
 *
 *   POST /elevenLabsWebhook?tenant=ravlink   ElevenLabs post-call webhook
 *   POST /whatsappIntake?tenant=ravlink      WhatsApp bot intake
 *   GET  /health
 *   GET|POST /getTranscript?tenant=&conversationId=   Panel transcript fetch
 *
 * Both intake endpoints require the shared-secret header:
 *   x-intake-secret: <INTAKE_SECRET env>
 * and run the same pipeline (lib/intake.js): normalize -> score gate ->
 * dedup -> lead/activity write, or channelLogs for C-score contacts.
 *
 * getTranscript is different: it is called by the signed-in panel with a
 * Firebase ID token, verifies the caller's tenant membership, and fetches
 * the transcript of one of that tenant's calls from the ElevenLabs API
 * (fallback for calls whose transcript turns were not stored at intake).
 *
 * Outbound calls (Twilio/Resend notifications) require the Blaze plan.
 */

const { onRequest } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const crypto = require("crypto");
const { getFirestore } = require("firebase-admin/firestore");
const { processIntake } = require("./lib/intake");
const { cleanTranscriptTurns } = require("./lib/transcript");

admin.initializeApp();
const db = getFirestore();

const REGION = "northamerica-northeast2"; // Toronto

function authorized(req, siteTokenOk) {
  const provided = req.get("x-intake-secret");
  const secret = process.env.INTAKE_SECRET;
  if (secret && provided === secret) return true;
  // The website form is public — it cannot hold the master secret. It uses a
  // separate, independently rotatable token that unlocks ONLY siteIntake.
  if (siteTokenOk && process.env.SITE_INTAKE_TOKEN && provided === process.env.SITE_INTAKE_TOKEN) {
    return true;
  }
  if (!secret) {
    console.error("[intake] INTAKE_SECRET env is not set — rejecting request");
  }
  return false;
}

/**
 * ElevenLabs post-call webhooks cannot send custom headers — ElevenLabs
 * signs each request instead (header `ElevenLabs-Signature: t=<unix>,v0=<hex
 * HMAC-SHA256 of "<t>.<raw body>">` with the webhook's own secret). When
 * ELEVENLABS_WEBHOOK_SECRET is set, the voice endpoint accepts ONLY validly
 * signed requests; until then it falls back to the shared-secret header.
 */
function verifyElevenLabsSignature(req) {
  const secret = process.env.ELEVENLABS_WEBHOOK_SECRET;
  if (!secret) return false;
  const header = req.get("ElevenLabs-Signature") || "";
  const parts = {};
  for (const kv of header.split(",")) {
    const i = kv.indexOf("=");
    if (i > 0) parts[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
  }
  const t = parts.t;
  const v0 = parts.v0;
  if (!t || !v0) return false;
  const ts = Number(t);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 30 * 60) return false;
  const raw = req.rawBody ? req.rawBody.toString("utf8") : JSON.stringify(req.body || {});
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(v0);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function tenantOf(req) {
  return (req.query && req.query.tenant) || (req.body && req.body.tenantId) || "ravlink";
}

async function handleIntake(req, res, source, data, opts) {
  const options = opts || {};
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "POST only" });
    return;
  }
  if (!options.preAuthorized && !authorized(req, options.siteTokenOk)) {
    res.status(401).json({ ok: false, error: "unauthorized" });
    return;
  }
  try {
    const result = await processIntake(db, { tenantId: tenantOf(req), source, data });
    res.status(200).json({ ok: true, ...result });
  } catch (err) {
    console.error(`[intake:${source}] failed:`, err);
    res.status(500).json({ ok: false, error: "intake failed" });
  }
}

/** ElevenLabs wraps collected values as { value, rationale } — unwrap. */
function dcValue(v) {
  if (v && typeof v === "object" && "value" in v) return v.value;
  return v;
}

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
    decisionMaker: pick(dcValue(dc.decision_maker), body.decisionMaker),
    budgetSignal: pick(dcValue(dc.budget_signal), body.budgetSignal),
    summary: pick(analysis.transcript_summary, analysis.call_summary, body.summary),
    language: pick(dcValue(dc.language), body.language),
    urgency: body.urgency,
    complaint: Boolean(dcValue(dc.complaint) || body.complaint),
    elevenLabsConversationId: conversationId || "",
    durationSec: typeof md.call_duration_secs === "number" ? md.call_duration_secs : undefined,
    // Owner request 2026-12-23: the cleaned transcript turns ARE passed
    // through and stored on the call record (see lib/intake.js callRecord)
    // so the panel can render the conversation natively.
    transcriptTurns: cleanTranscriptTurns(d.transcript),
    transcriptUrl: conversationId
      ? `https://elevenlabs.io/app/conversational-ai/conversations/${conversationId}`
      : "",
  };
}

function mapWhatsApp(body) {
  return {
    name: body.name,
    businessName: body.businessName,
    phone: body.phone,
    email: body.email,
    area: body.area,
    service: body.service,
    timing: body.timing,
    decisionMaker: body.decisionMaker,
    budgetSignal: body.budgetSignal,
    summary: body.summary,
    language: body.language,
    urgency: body.urgency,
    complaint: Boolean(body.complaint),
    marketingConsent: Boolean(body.marketingConsent),
    sourceDetail: body.sourceDetail || "",
    transcriptUrl: body.transcriptUrl || "",
    flags: body.flags || {},
  };
}

exports.elevenLabsWebhook = onRequest({ region: REGION }, (req, res) => {
  // Once the ElevenLabs HMAC secret is configured, only signed requests pass.
  const preAuthorized = process.env.ELEVENLABS_WEBHOOK_SECRET
    ? verifyElevenLabsSignature(req)
    : false;
  handleIntake(req, res, "voice", mapElevenLabs(req.body || {}), { preAuthorized });
});

exports.whatsappIntake = onRequest({ region: REGION }, (req, res) =>
  handleIntake(req, res, "whatsapp", mapWhatsApp(req.body || {}))
);

exports.siteIntake = onRequest({ region: REGION }, (req, res) =>
  handleIntake(req, res, "site", mapWhatsApp(req.body || {}), { siteTokenOk: true })
);

exports.health = onRequest({ region: REGION }, (req, res) => {
  res.status(200).json({ ok: true, service: "ravlink-crm", time: new Date().toISOString() });
});

/**
 * GET|POST /getTranscript?tenant=<slug>&conversationId=<id>
 *
 * Panel fallback for calls whose transcript turns were not stored at
 * intake (older calls). Auth is a Firebase ID token (Authorization:
 * Bearer <token>) — NOT the intake secret. The caller must belong to the
 * tenant, and the conversation must exist as a call record under that
 * tenant, otherwise 404. Fetches the conversation from the ElevenLabs
 * API with ELEVENLABS_API_KEY; when that env is unset the panel gets
 * 501 { error: "not_configured" } and shows a friendly note instead.
 * The API key is never logged or returned.
 */
exports.getTranscript = onRequest({ region: REGION, cors: true }, async (req, res) => {
  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }
  const header = req.get("Authorization") || "";
  const bearer = header.match(/^Bearer (.+)$/);
  if (!bearer) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  let uid;
  try {
    uid = (await admin.auth().verifyIdToken(bearer[1])).uid;
  } catch (err) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }

  const body = req.body || {};
  const conversationId = (req.query && req.query.conversationId) || body.conversationId || "";
  if (!conversationId) {
    res.status(400).json({ error: "conversationId_required" });
    return;
  }

  try {
    const memberSnap = await db.doc(`users/${uid}`).get();
    const memberTenant = memberSnap.exists ? memberSnap.data().tenantId : null;
    const tenantId = (req.query && req.query.tenant) || body.tenantId || memberTenant;
    if (!memberTenant || tenantId !== memberTenant) {
      res.status(403).json({ error: "forbidden" });
      return;
    }

    // Only serve conversations that belong to this tenant's calls.
    const callSnap = await db
      .collection(`tenants/${tenantId}/calls`)
      .where("elevenLabsConversationId", "==", conversationId)
      .limit(1)
      .get();
    if (callSnap.empty) {
      res.status(404).json({ error: "not_found" });
      return;
    }

    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (!apiKey) {
      res.status(501).json({ error: "not_configured" });
      return;
    }

    const upstream = await fetch(
      `https://api.elevenlabs.io/v1/convai/conversations/${encodeURIComponent(conversationId)}`,
      { headers: { "xi-api-key": apiKey } }
    );
    if (!upstream.ok) {
      console.error(`[getTranscript] ElevenLabs HTTP ${upstream.status}`);
      res.status(502).json({ error: "upstream_failed" });
      return;
    }
    const convo = await upstream.json();
    res.status(200).json({
      turns: cleanTranscriptTurns(convo.transcript),
      summary: (convo.analysis && convo.analysis.transcript_summary) || "",
    });
  } catch (err) {
    console.error("[getTranscript] failed:", err);
    res.status(500).json({ error: "internal" });
  }
});
