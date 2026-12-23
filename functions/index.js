"use strict";

/**
 * Rav Link CRM — Cloud Functions entry points.
 *
 *   POST /elevenLabsWebhook?tenant=ravlink   ElevenLabs post-call webhook
 *   POST /whatsappIntake?tenant=ravlink      WhatsApp bot intake
 *   GET  /health
 *
 * Both intake endpoints require the shared-secret header:
 *   x-intake-secret: <INTAKE_SECRET env>
 * and run the same pipeline (lib/intake.js): normalize -> score gate ->
 * dedup -> lead/activity write, or channelLogs for C-score contacts.
 *
 * Outbound calls (Twilio/Resend notifications) require the Blaze plan.
 */

const { onRequest } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const { getFirestore } = require("firebase-admin/firestore");
const { processIntake } = require("./lib/intake");

admin.initializeApp();
const db = getFirestore();

const REGION = "northamerica-northeast2"; // Toronto

function authorized(req) {
  const secret = process.env.INTAKE_SECRET;
  if (!secret) {
    console.error("[intake] INTAKE_SECRET env is not set — rejecting request");
    return false;
  }
  return req.get("x-intake-secret") === secret;
}

function tenantOf(req) {
  return (req.query && req.query.tenant) || (req.body && req.body.tenantId) || "ravlink";
}

async function handleIntake(req, res, source, data) {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "POST only" });
    return;
  }
  if (!authorized(req)) {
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
    // Transcript text itself is never stored in the CRM — id + link only.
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

exports.elevenLabsWebhook = onRequest({ region: REGION }, (req, res) =>
  handleIntake(req, res, "voice", mapElevenLabs(req.body || {}))
);

exports.whatsappIntake = onRequest({ region: REGION }, (req, res) =>
  handleIntake(req, res, "whatsapp", mapWhatsApp(req.body || {}))
);

exports.health = onRequest({ region: REGION }, (req, res) => {
  res.status(200).json({ ok: true, service: "ravlink-crm", time: new Date().toISOString() });
});
