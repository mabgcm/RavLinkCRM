"use strict";

/**
 * Rav Link CRM — Cloud Functions entry points.
 *
 *   POST /elevenLabsWebhook?tenant=ravlink   ElevenLabs post-call webhook
 *   POST /whatsappIntake?tenant=ravlink      WhatsApp bot intake
 *   POST /emailIntake?tenant=ravlink         Email channel intake
 *   POST /callbackTestIntake?tenant=ravlink  Barrie clinic callback
 *                                            study results (shared secret;
 *                                            NOT a lead intake — writes
 *                                            tenants/{id}/callbackTests)
 *   POST /elevenLabsStudyWebhook?tenant=ravlink
 *                                            Post-call webhook for the
 *                                            callback-study agent ONLY
 *                                            (own HMAC secret; also writes
 *                                            tenants/{id}/callbackTests)
 *   POST /sendLeadEmail                      Panel: email a lead (ID token)
 *   GET|POST /exportLeads?type=leads|calls   Panel CSV export (ID token)
 *   GET  /calendarFeed?tenant=&token=        ICS subscription feed for
 *                                            Google/Apple Calendar (per-
 *                                            tenant token, settings doc)
 *   POST /googleAuthUrl                      Panel: start Google Calendar
 *                                            OAuth (ID token) → consent URL
 *   GET  /googleOAuthCallback                OAuth redirect target; stores
 *                                            the refresh token (googleSecrets)
 *   POST /googleSyncNow                      Panel: reconcile now (ID token)
 *   POST /googleDisconnect                   Panel: disconnect (ID token)
 *   GET  /health
 *   GET|POST /getTranscript?tenant=&conversationId=   Panel transcript fetch
 *   POST /translateContent                   Panel conversation translation
 *   followupSweep (hourly)                   Plan §2.6 follow-up automation
 *                                            + next-step date alerts and
 *                                            appointment task sync
 *   monthlyBackup (06:00, 1st)               Plan §2.7 CSV backup to Firestore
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
const { onSchedule } = require("firebase-functions/v2/scheduler");
const admin = require("firebase-admin");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { processIntake } = require("./lib/intake");
const { saveCallbackTest } = require("./lib/callbackTest");
const {
  STUDY_SECRET_ENV,
  studyWebhookSecret,
  verifyStudySignature,
  processStudyEvent,
} = require("./lib/elevenlabsStudy");
const { cleanTranscriptTurns } = require("./lib/transcript");
const { cleanTranslateRequest } = require("./lib/translate");
const { planFollowups } = require("./lib/followups");
const { planNextStepAlert } = require("./lib/nextStepDue");
const { planAppointmentTask, appointmentTaskId } = require("./lib/appointmentTask");
const { notifyNextStepDue } = require("./lib/notify");
const { getFollowupTemplate } = require("./lib/followupTemplates");
const { extractEmailIntake } = require("./lib/emailExtract");
const { leadsToCsv, callsToCsv, chunkText } = require("./lib/exportCsv");
const { buildCalendarFeed, checkFeedAccess } = require("./lib/calendarFeed");
const {
  buildAuthUrl,
  createGoogleClient,
  runGoogleSync,
} = require("./lib/googleCalendar");
const nodeCrypto = require("node:crypto");
const {
  webhookSecretFor,
  verifyRequestSignature,
  mapElevenLabs,
  enrichVoiceIntake,
  analysisKeyNames,
} = require("./lib/elevenlabs");
const { Translate } = require("@google-cloud/translate").v2;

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
 * signs each request instead (header `ElevenLabs-Signature`). Secrets are
 * per tenant (lib/elevenlabs.js): ELEVENLABS_WEBHOOK_SECRET_<TENANT> wins
 * when set, ELEVENLABS_WEBHOOK_SECRET is the default tenant's. When a
 * secret exists FOR THIS TENANT, the voice endpoint accepts only validly
 * signed requests; a tenant with no secret of its own never inherits the
 * default tenant's, so its signed requests are rejected and only the
 * shared-secret header path remains (which only our own tests use).
 */
function verifyElevenLabsSignature(req, tenantId) {
  return verifyRequestSignature(req, tenantId);
}

function tenantOf(req) {
  return (req.query && req.query.tenant) || (req.body && req.body.tenantId) || "ravlink";
}

/**
 * Shared Resend send (same plain-HTTPS pattern as lib/notify.js).
 * Returns { sent } / { sent:false, reason:"not-configured"|... } and
 * never logs message content — only the HTTP status on failure.
 */
async function sendViaResend({ from, to, subject, text, replyTo }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !from || !to) return { sent: false, reason: "not-configured" };
  try {
    const payload = { from, to: [to], subject, text };
    if (replyTo) payload.reply_to = replyTo;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      console.error(`[resend] HTTP ${res.status}`);
      return { sent: false, reason: `http-${res.status}` };
    }
    return { sent: true };
  } catch (err) {
    console.error("[resend] send failed:", err.message);
    return { sent: false, reason: err.message };
  }
}

/**
 * ID-token tenant check — the getTranscript pattern: Authorization:
 * Bearer <Firebase ID token> -> users/{uid}.tenantId must exist and
 * match the requested tenant, otherwise 401/403 is written here and
 * null is returned.
 */
async function requireTenantMember(req, res, requestedTenant) {
  const header = req.get("Authorization") || "";
  const bearer = header.match(/^Bearer (.+)$/);
  if (!bearer) {
    res.status(401).json({ error: "unauthorized" });
    return null;
  }
  let uid;
  try {
    uid = (await admin.auth().verifyIdToken(bearer[1])).uid;
  } catch (err) {
    res.status(401).json({ error: "unauthorized" });
    return null;
  }
  const memberSnap = await db.doc(`users/${uid}`).get();
  const memberTenant = memberSnap.exists ? memberSnap.data().tenantId : null;
  const tenantId = requestedTenant || memberTenant;
  if (!memberTenant || tenantId !== memberTenant) {
    res.status(403).json({ error: "forbidden" });
    return null;
  }
  return { uid, tenantId };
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
    sourceContent: body.sourceContent || null,
    transcriptUrl: body.transcriptUrl || "",
    // A consultation the bot already booked travels with the intake —
    // lib/intake.js validates/normalizes both fields before writing.
    appointmentAt: body.appointmentAt,
    appointmentLink: body.appointmentLink || "",
    flags: body.flags || {},
  };
}

exports.elevenLabsWebhook = onRequest({ region: REGION }, async (req, res) => {
  // Once an ElevenLabs HMAC secret is configured FOR THIS TENANT, only
  // requests signed with that tenant's secret pass as pre-authorized.
  const tenantId = tenantOf(req);
  const preAuthorized = webhookSecretFor(tenantId)
    ? verifyElevenLabsSignature(req, tenantId)
    : false;
  const body = req.body || {};
  // Keys-only diagnostics (key NAMES, never values): a real call on
  // 2026-12-25 arrived with transcript_summary but no usable
  // data_collection_results — these two lines show exactly what the next
  // webhook payload actually carries.
  const keys = analysisKeyNames(body);
  console.log(`[elevenlabs] webhook analysis keys: ${keys.analysis.join(", ") || "(none)"}`);
  console.log(`[elevenlabs] webhook data_collection_results keys: ${keys.dataCollection.join(", ") || "(none)"}`);
  // When the webhook mapping comes back without the collected identity
  // fields, enrich from the conversation API before intake (webhook
  // values win; any failure leaves the mapped intake untouched).
  const mapped = await enrichVoiceIntake(mapElevenLabs(body));
  handleIntake(req, res, "voice", mapped, { preAuthorized });
});

exports.whatsappIntake = onRequest({ region: REGION }, (req, res) =>
  handleIntake(req, res, "whatsapp", mapWhatsApp(req.body || {}))
);

// cors:true is REQUIRED here and must not be removed: the website form calls
// this endpoint cross-origin from the browser, and without CORS handling the
// browser's preflight (OPTIONS) is rejected and the submission is silently
// dropped — the form still succeeds, only the CRM copy never arrives. This
// was the root cause of the "form didn't reach the CRM" bug found 2026-12-24
// (direct API tests always passed because they send no preflight).
exports.siteIntake = onRequest({ region: REGION, cors: true }, (req, res) =>
  handleIntake(req, res, "site", mapWhatsApp(req.body || {}), { siteTokenOk: true })
);

/**
 * POST /callbackTestIntake?tenant=ravlink — Barrie clinic callback
 * study results, posted by the study phone agent (ElevenLabs/Twilio)
 * or a test script. Auth is the master intake shared secret ONLY
 * (x-intake-secret header) — the public site token does not unlock
 * this endpoint. This is NOT a lead intake: the payload is one test
 * call's result (lib/callbackTest.js), stored under
 * tenants/{tenant}/callbackTests for the panel's Callback Test view.
 * The study posts twice per call — once after the outbound call, once
 * when the callback arrives — so a repeated `externalId` updates the
 * same record instead of duplicating it.
 */
exports.callbackTestIntake = onRequest({ region: REGION }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "POST only" });
    return;
  }
  if (!authorized(req)) {
    res.status(401).json({ ok: false, error: "unauthorized" });
    return;
  }
  try {
    const result = await saveCallbackTest(db, tenantOf(req), req.body || {});
    if (result.error) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }
    res.status(200).json({ ok: true, id: result.id, created: result.created });
  } catch (err) {
    console.error("[callbackTest] intake failed:", err);
    res.status(500).json({ ok: false, error: "callback test intake failed" });
  }
});

/**
 * POST /elevenLabsStudyWebhook?tenant=ravlink — post-call webhook for
 * the Barrie clinic callback STUDY agent only (lib/elevenlabsStudy.js).
 * Auth is the ElevenLabs HMAC signature under the study's OWN secret
 * (ELEVENLABS_STUDY_WEBHOOK_SECRET) — deliberately not a tenant voice
 * secret: study calls are not leads and must never enter the intake
 * pipeline, and the voice secrets must not authorize this surface.
 * Secret unset → everything is rejected. Events for any other agent
 * are acknowledged (200) and ignored; payload problems are logged and
 * answered 200 with a status, never thrown on — only a structurally
 * unusable body is a 400.
 */
exports.elevenLabsStudyWebhook = onRequest({ region: REGION }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "POST only" });
    return;
  }
  if (!studyWebhookSecret()) {
    console.error(`[elevenlabs-study] ${STUDY_SECRET_ENV} env is not set — rejecting request`);
    res.status(401).json({ ok: false, error: "unauthorized" });
    return;
  }
  if (!verifyStudySignature(req)) {
    res.status(401).json({ ok: false, error: "unauthorized" });
    return;
  }
  const body = req.body;
  if (!body || typeof body !== "object" || (!body.data && !body.conversation_id && !body.agent_id)) {
    res.status(400).json({ ok: false, error: "malformed payload" });
    return;
  }
  try {
    const result = await processStudyEvent(db, tenantOf(req), body);
    if (result.status === "ignored") {
      console.log("[elevenlabs-study] ignored a post-call event for another agent");
    }
    res.status(200).json({ ok: result.status !== "invalid", ...result });
  } catch (err) {
    console.error("[elevenlabs-study] webhook failed:", err);
    res.status(500).json({ ok: false, error: "study webhook failed" });
  }
});

/**
 * POST /emailIntake?tenant=ravlink — email channel intake.
 *
 * Body is either a raw email { fromEmail, fromName, subject, body, date }
 * (fields are extracted here — OpenAI when configured, heuristic
 * otherwise, see lib/emailExtract.js) or a body that already carries
 * extracted fields (name / businessName / phone / service / summary…),
 * which are used as-is. Either way the shared intake pipeline runs with
 * source "email" and the raw email is kept as the activity's
 * sourceContent (lib/source.js already supports the email shape).
 * Auth is the intake shared secret, checked BEFORE any extraction so
 * unauthenticated callers cannot spend OpenAI calls.
 */
exports.emailIntake = onRequest({ region: REGION }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "POST only" });
    return;
  }
  if (!authorized(req)) {
    res.status(401).json({ ok: false, error: "unauthorized" });
    return;
  }
  const body = req.body || {};
  const nested = body.extracted && typeof body.extracted === "object" ? body.extracted : {};
  const carrier = { ...body, ...nested };
  const hasExtracted = [
    "name", "businessName", "phone", "area", "service", "timing", "summary",
  ].some((k) => typeof carrier[k] === "string" && carrier[k].trim());
  const fromEmail =
    body.fromEmail ||
    body.email ||
    nested.email ||
    ((body.from || "").match(/[^\s<>]+@[^\s<>]+/) || [""])[0] ||
    "";
  const rawEmail = {
    fromEmail,
    fromName: body.fromName || body.from || "",
    subject: body.subject || "",
    body: body.body || body.text || "",
    date: body.date || "",
  };
  let extracted;
  if (hasExtracted) {
    extracted = {
      name: carrier.name,
      businessName: carrier.businessName,
      phone: carrier.phone,
      email: carrier.email || fromEmail,
      area: carrier.area,
      service: carrier.service,
      timing: carrier.timing,
      decisionMaker: carrier.decisionMaker,
      summary: carrier.summary,
      language: carrier.language,
      complaint: Boolean(carrier.complaint),
    };
  } else {
    extracted = await extractEmailIntake(rawEmail);
  }
  const data = {
    name: extracted.name,
    businessName: extracted.businessName,
    phone: extracted.phone,
    email: extracted.email || fromEmail,
    area: extracted.area,
    service: extracted.service,
    timing: extracted.timing,
    decisionMaker: extracted.decisionMaker,
    budgetSignal: carrier.budgetSignal,
    summary: extracted.summary,
    language: extracted.language,
    urgency: carrier.urgency,
    complaint: Boolean(extracted.complaint || carrier.complaint),
    marketingConsent: Boolean(carrier.marketingConsent),
    sourceDetail: carrier.sourceDetail || "",
    sourceContent: {
      type: "email",
      from: rawEmail.fromName ? `${rawEmail.fromName} <${fromEmail}>` : fromEmail,
      subject: rawEmail.subject,
      date: rawEmail.date ? String(rawEmail.date) : "",
      body: rawEmail.body,
    },
    transcriptUrl: carrier.transcriptUrl || "",
    flags: carrier.flags || {},
  };
  handleIntake(req, res, "email", data, { preAuthorized: true });
});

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

/**
 * POST /translateContent  { tenant?, texts: string[], targetLang: <panel language> }
 *
 * Panel feature: translate a call transcript / WhatsApp thread into the
 * signed-in user's CRM language. Auth is a Firebase ID token (like
 * getTranscript) — the caller must have a users/{uid} membership doc; a
 * body.tenant that disagrees with the membership is a 403. Translation
 * runs through the Google Cloud Translation API (v2 client) with the
 * functions service account — the project comes from the runtime
 * (GCLOUD_PROJECT). Input is cleaned/capped by lib/translate.js; text
 * content is NEVER logged. A failed upstream call is a 502 and the panel
 * shows a friendly localized note.
 */
exports.translateContent = onRequest({ region: REGION, cors: true }, async (req, res) => {
  if (req.method !== "POST") {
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
  const clean = cleanTranslateRequest(body);
  if (clean.error) {
    res.status(400).json({ error: clean.error });
    return;
  }

  try {
    const memberSnap = await db.doc(`users/${uid}`).get();
    const memberTenant = memberSnap.exists ? memberSnap.data().tenantId : null;
    if (!memberTenant || (body.tenant && body.tenant !== memberTenant)) {
      res.status(403).json({ error: "forbidden" });
      return;
    }

    const projectId =
      process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || undefined;
    const client = new Translate({ projectId });
    const [result] = await client.translate(clean.texts, clean.targetLang);
    const list = Array.isArray(result) ? result : [result];
    res.status(200).json({
      translations: list.map((x) => (typeof x === "string" ? x : "")),
    });
  } catch (err) {
    // Log only the failure class/code — never the text content.
    console.error(`[translateContent] upstream failed (${(err && err.code) || "unknown"})`);
    res.status(502).json({ error: "translation_failed" });
  }
});

/**
 * POST /sendLeadEmail  { tenant, leadId, subject, body }
 *
 * Panel action: the signed-in owner emails a lead from the CRM. Auth is
 * the getTranscript ID-token pattern (Bearer token -> users/{uid}
 * tenant membership -> 403 on mismatch), copied via requireTenantMember.
 * Sends through Resend; on success the email is recorded as a lead
 * activity (with its source content, like an inbound email) and the
 * lead's lastActivityAt is bumped. Message content is never logged.
 */
exports.sendLeadEmail = onRequest({ region: REGION, cors: true }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }
  const reqBody = req.body || {};
  const requestedTenant =
    (req.query && req.query.tenant) || reqBody.tenant || reqBody.tenantId;
  const auth = await requireTenantMember(req, res, requestedTenant);
  if (!auth) return;
  const tenantId = auth.tenantId;

  const leadId = reqBody.leadId || "";
  const subject = typeof reqBody.subject === "string" ? reqBody.subject : "";
  const emailBody = typeof reqBody.body === "string" ? reqBody.body : "";
  if (!leadId) {
    res.status(400).json({ error: "leadId_required" });
    return;
  }
  if (!subject || !emailBody) {
    res.status(400).json({ error: "subject_and_body_required" });
    return;
  }

  try {
    const leadSnap = await db.doc(`tenants/${tenantId}/leads/${leadId}`).get();
    if (!leadSnap.exists) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const lead = leadSnap.data();
    if (!lead.email) {
      res.status(400).json({ error: "lead_has_no_email" });
      return;
    }
    const from = process.env.LEAD_EMAIL_FROM || process.env.NOTIFY_EMAIL_FROM;
    if (!process.env.RESEND_API_KEY || !from) {
      res.status(501).json({ error: "not_configured" });
      return;
    }
    const tenantSnap = await db.doc(`tenants/${tenantId}`).get();
    const tenant = tenantSnap.exists ? tenantSnap.data() : {};
    // Reply-To is the sender's own address (env wins over the tenant
    // doc's notify address) so lead replies land with the owner.
    const replyTo = process.env.NOTIFY_EMAIL_TO || tenant.notifyEmailTo || "";
    const result = await sendViaResend({
      from,
      to: lead.email,
      subject,
      text: emailBody,
      replyTo,
    });
    if (!result.sent) {
      res.status(502).json({ error: "upstream_failed" });
      return;
    }
    const now = FieldValue.serverTimestamp();
    await leadSnap.ref.collection("activities").add({
      type: "email",
      summary: `Email sent: ${subject}`,
      sourceContent: { type: "email", from, subject, body: emailBody },
      actor: "user",
      createdAt: now,
    });
    await leadSnap.ref.update({ lastActivityAt: now });
    res.status(200).json({ ok: true });
  } catch (err) {
    console.error("[sendLeadEmail] failed:", err.message);
    res.status(500).json({ error: "internal" });
  }
});

/**
 * GET|POST /exportLeads?tenant=&type=leads|calls
 *
 * Panel export: returns the tenant's leads (default) or calls as a CSV
 * body (lib/exportCsv.js). Same ID-token tenant pattern as getTranscript.
 */
exports.exportLeads = onRequest({ region: REGION, cors: true }, async (req, res) => {
  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }
  const reqBody = req.body || {};
  const requestedTenant =
    (req.query && req.query.tenant) || reqBody.tenant || reqBody.tenantId;
  const auth = await requireTenantMember(req, res, requestedTenant);
  if (!auth) return;
  const tenantId = auth.tenantId;

  const type = (req.query && req.query.type) || reqBody.type || "leads";
  if (type !== "leads" && type !== "calls") {
    res.status(400).json({ error: "invalid_type" });
    return;
  }
  try {
    const snap = await db.collection(`tenants/${tenantId}/${type}`).get();
    const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const csv = type === "calls" ? callsToCsv(rows) : leadsToCsv(rows);
    res.set("Content-Type", "text/csv");
    res.set("Content-Disposition", `attachment; filename="${tenantId}-${type}.csv"`);
    res.status(200).send(csv);
  } catch (err) {
    console.error("[exportLeads] failed:", err.message);
    res.status(500).json({ error: "internal" });
  }
});

/**
 * GET /calendarFeed?tenant=<slug>&token=<token>
 *
 * ICS subscription feed of the tenant's appointments, for Google
 * Calendar ("Add calendar → From URL") and Apple Calendar (subscribed
 * calendars). Auth is NOT the ID token or the intake secret: calendar
 * clients cannot send headers, so the URL carries a per-tenant token
 * the panel generates into tenants/{id}/settings/calendar
 * ({ token, enabled }) — the panel can regenerate it (the old URL dies
 * instantly) or disable the feed. Gate + document building are pure
 * (lib/calendarFeed.js): missing/wrong token → 401, valid token on a
 * disabled feed → 404, unknown tenant → 401 (no existence leak).
 */
exports.calendarFeed = onRequest({ region: REGION, cors: true }, async (req, res) => {
  if (req.method !== "GET") {
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }
  const tenantId = (req.query && req.query.tenant) || "";
  const token = (req.query && req.query.token) || "";
  if (!tenantId) {
    res.status(400).json({ error: "tenant_required" });
    return;
  }
  try {
    const settingsSnap = await db.doc(`tenants/${tenantId}/settings/calendar`).get();
    const settings = settingsSnap.exists ? settingsSnap.data() : null;
    const access = checkFeedAccess(settings, token);
    if (!access.ok) {
      res.status(access.status).json({ error: access.status === 404 ? "not_found" : "unauthorized" });
      return;
    }
    const leadsSnap = await db.collection(`tenants/${tenantId}/leads`).get();
    const leads = leadsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const ics = buildCalendarFeed(leads, { now: new Date() });
    res.set("Content-Type", "text/calendar; charset=utf-8");
    res.set("Content-Disposition", `attachment; filename="${tenantId}-calendar.ics"`);
    res.status(200).send(ics);
  } catch (err) {
    console.error("[calendarFeed] failed:", err.message);
    res.status(500).json({ error: "internal" });
  }
});

/**
 * Follow-up sweep (plan §2.6) — hourly. For every tenant, plan each
 * lead's next due follow-up with the pure planner (lib/followups.js)
 * and apply it: email steps go out via Resend (or become a task when
 * Resend is not configured), task steps create a tenants/{id}/tasks
 * doc, and every applied step is written as a "followup" activity and
 * recorded in lead.followupState so it never repeats. At most 50
 * actions per tenant per run; one bad lead never stops the sweep, and
 * logs carry ids only — never names, addresses or message content.
 */
/**
 * Google Calendar connect (lib/googleCalendar.js) — OAuth credentials
 * come from the functions env (GOOGLE_OAUTH_CLIENT_ID /
 * GOOGLE_OAUTH_CLIENT_SECRET, set in Cloud Shell, never in code). The
 * refresh token is stored in googleSecrets/{tenantId} — a top-level
 * collection with no Firestore-rules match, so no client can read it;
 * the panel sees only the status doc tenants/{id}/settings/google.
 */
const PANEL_BASE_URL = "https://crm.ravlink.ca";

function googleOAuthConfig() {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  const project = process.env.GCLOUD_PROJECT || "ravlink-crm";
  return {
    clientId,
    clientSecret,
    redirectUri: `https://${REGION}-${project}.cloudfunctions.net/googleOAuthCallback`,
  };
}

async function setGoogleStatus(tenantId, data, merge = true) {
  await db.doc(`tenants/${tenantId}/settings/google`).set(data, { merge });
}

/** Reconcile one connected tenant's Google calendar with its leads. */
async function syncGoogleForTenant(tenantId) {
  const cfg = googleOAuthConfig();
  if (!cfg) throw new Error("oauth-not-configured");
  const secretSnap = await db.doc(`googleSecrets/${tenantId}`).get();
  const secrets = secretSnap.exists ? secretSnap.data() : null;
  if (!secrets || !secrets.refreshToken) throw new Error("not-connected");
  const client = createGoogleClient(cfg);
  const leadsSnap = await db.collection(`tenants/${tenantId}/leads`).get();
  const leads = leadsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  try {
    const summary = await runGoogleSync({ client, secrets, leads });
    await setGoogleStatus(tenantId, {
      connected: true,
      lastSyncAt: FieldValue.serverTimestamp(),
      lastSyncError: null,
      lastSyncSummary: summary,
    });
    return summary;
  } catch (err) {
    await setGoogleStatus(tenantId, {
      lastSyncError: String((err && err.message) || err).slice(0, 200),
    });
    throw err;
  }
}

exports.googleAuthUrl = onRequest({ region: REGION, cors: true }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }
  const reqBody = req.body || {};
  const requestedTenant = (req.query && req.query.tenant) || reqBody.tenant || reqBody.tenantId;
  const auth = await requireTenantMember(req, res, requestedTenant);
  if (!auth) return;
  const cfg = googleOAuthConfig();
  if (!cfg) {
    res.status(501).json({ error: "not-configured" });
    return;
  }
  const state = nodeCrypto.randomBytes(16).toString("hex");
  await db.doc(`googleSecrets/${auth.tenantId}`).set(
    { pendingState: state, pendingStateAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
  res.status(200).json({ url: buildAuthUrl({ ...cfg, state }) });
});

exports.googleOAuthCallback = onRequest({ region: REGION, cors: true }, async (req, res) => {
  const fail = () => res.redirect(302, `${PANEL_BASE_URL}/?google=error`);
  const code = (req.query && req.query.code) || "";
  const state = (req.query && req.query.state) || "";
  const cfg = googleOAuthConfig();
  if (!cfg || !code || !state || (req.query && req.query.error)) {
    fail();
    return;
  }
  try {
    const pendingSnap = await db
      .collection("googleSecrets")
      .where("pendingState", "==", state)
      .limit(1)
      .get();
    if (pendingSnap.empty) {
      fail();
      return;
    }
    const secretDoc = pendingSnap.docs[0];
    const tenantId = secretDoc.id;
    const existing = secretDoc.data() || {};
    const client = createGoogleClient(cfg);
    const tokens = await client.exchangeCode({ code, redirectUri: cfg.redirectUri });
    if (!tokens.refreshToken) {
      console.error("[googleOAuthCallback] no refresh token returned");
      fail();
      return;
    }
    const email = await client.getUserEmail(tokens.accessToken);
    let calendarId = existing.calendarId || "";
    if (!calendarId) {
      calendarId = await client.createCalendar(tokens.accessToken);
    }
    await secretDoc.ref.set({
      refreshToken: tokens.refreshToken,
      email,
      calendarId,
      connectedAt: FieldValue.serverTimestamp(),
    });
    await setGoogleStatus(tenantId, {
      connected: true,
      email,
      calendarId,
      connectedAt: FieldValue.serverTimestamp(),
    });
    try {
      await syncGoogleForTenant(tenantId);
    } catch (err) {
      console.error(`[googleOAuthCallback] initial sync failed for ${tenantId}: ${err.message}`);
    }
    res.redirect(302, `${PANEL_BASE_URL}/?google=connected`);
  } catch (err) {
    console.error("[googleOAuthCallback] failed:", err.message);
    fail();
  }
});

exports.googleSyncNow = onRequest({ region: REGION, cors: true }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }
  const reqBody = req.body || {};
  const requestedTenant = (req.query && req.query.tenant) || reqBody.tenant || reqBody.tenantId;
  const auth = await requireTenantMember(req, res, requestedTenant);
  if (!auth) return;
  try {
    const summary = await syncGoogleForTenant(auth.tenantId);
    res.status(200).json({ ok: true, ...summary });
  } catch (err) {
    const status = err.message === "not-connected" ? 400 : 500;
    res.status(status).json({ error: err.message });
  }
});

exports.googleDisconnect = onRequest({ region: REGION, cors: true }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }
  const reqBody = req.body || {};
  const requestedTenant = (req.query && req.query.tenant) || reqBody.tenant || reqBody.tenantId;
  const auth = await requireTenantMember(req, res, requestedTenant);
  if (!auth) return;
  await db.doc(`googleSecrets/${auth.tenantId}`).delete();
  // The CRM calendar itself stays in the owner's Google account (they
  // can delete it there); disconnecting only stops the sync.
  await setGoogleStatus(
    auth.tenantId,
    { connected: false, disconnectedAt: FieldValue.serverTimestamp() },
    false,
  );
  res.status(200).json({ ok: true });
});

exports.followupSweep = onSchedule(
  { schedule: "every 60 minutes", timeZone: "America/Toronto", region: REGION },
  async () => {
    if (process.env.FOLLOWUP_ENABLED === "false") {
      console.log("[followupSweep] disabled by FOLLOWUP_ENABLED=false");
      return;
    }
    const from = process.env.LEAD_EMAIL_FROM || process.env.NOTIFY_EMAIL_FROM;
    const resendConfigured = Boolean(process.env.RESEND_API_KEY && from);
    const tenantsSnap = await db.collection("tenants").get();
    for (const tenantDoc of tenantsSnap.docs) {
      const tenantId = tenantDoc.id;
      const tenant = tenantDoc.data() || {};
      try {
        const leadsSnap = await db.collection(`tenants/${tenantId}/leads`).get();
        let processed = 0;
        for (const leadDoc of leadsSnap.docs) {
          if (processed >= 50) break;
          try {
            const lead = { id: leadDoc.id, ...leadDoc.data() };
            const nowDate = new Date();

            // ---- Next-step date alert --------------------------------
            // The lead's nextStepAt day (Toronto) is today and the
            // stage is still open: create the panel task (deterministic
            // doc id → once per lead+date) and notify the owner on the
            // usual channels. `nextStepNotifiedFor` is stamped only
            // when a channel actually delivered, so an unconfigured
            // channel never swallows the alert — a later run retries.
            try {
              const alert = planNextStepAlert(lead, nowDate);
              if (alert) {
                const taskRef = db.doc(
                  `tenants/${tenantId}/tasks/nextstep-${leadDoc.id}-${alert.dateStr}`
                );
                const taskSnap = await taskRef.get();
                if (!taskSnap.exists) {
                  const stored = leadDoc.data().nextStepAt;
                  await taskRef.set({
                    leadId: leadDoc.id,
                    leadName: lead.name || "",
                    kind: "next-step",
                    title: lead.nextStep ? `Next step: ${lead.nextStep}` : "Next step due",
                    dueAt:
                      stored && typeof stored.toDate === "function"
                        ? stored
                        : new Date(`${alert.dateStr}T12:00:00.000Z`),
                    status: "open",
                    createdBy: "system",
                    createdAt: FieldValue.serverTimestamp(),
                  });
                  await leadDoc.ref.collection("activities").add({
                    type: "next_step",
                    summary: lead.nextStep
                      ? `Next-step reminder sent: ${lead.nextStep}.`
                      : "Next-step reminder sent.",
                    actor: "system",
                    createdAt: FieldValue.serverTimestamp(),
                  });
                }
                const notifyRes = await notifyNextStepDue(lead, tenant);
                if (notifyRes.sms.sent || notifyRes.email.sent) {
                  await leadDoc.ref.update({ nextStepNotifiedFor: alert.dateStr });
                }
                processed += 1;
              }
            } catch (err) {
              console.error(
                `[followupSweep] tenant ${tenantId} lead ${leadDoc.id} next-step alert failed: ${err.message}`
              );
            }

            // ---- Appointment task sync -------------------------------
            // One task per lead mirrors its booked appointment
            // (deterministic doc id `appt-{leadId}`): created when the
            // appointment appears, updated when it moves, closed when
            // it is cleared. The task carries the meeting link.
            try {
              const taskRef = db.doc(
                `tenants/${tenantId}/tasks/${appointmentTaskId(leadDoc.id)}`
              );
              const existingSnap = await taskRef.get();
              const existing = existingSnap.exists
                ? { id: existingSnap.id, ...existingSnap.data() }
                : null;
              const apptPlan = planAppointmentTask(lead, existing, nowDate);
              if (apptPlan.action === "create") {
                await taskRef.set({
                  leadId: apptPlan.task.leadId,
                  leadName: apptPlan.task.leadName,
                  kind: apptPlan.task.kind,
                  title: apptPlan.task.title,
                  link: apptPlan.task.link,
                  dueAt: new Date(apptPlan.task.dueAtMs),
                  status: "open",
                  createdBy: "system",
                  createdAt: FieldValue.serverTimestamp(),
                });
                processed += 1;
              } else if (apptPlan.action === "update") {
                await taskRef.update({
                  leadName: apptPlan.task.leadName,
                  title: apptPlan.task.title,
                  link: apptPlan.task.link,
                  dueAt: new Date(apptPlan.task.dueAtMs),
                  status: "open",
                });
                processed += 1;
              } else if (apptPlan.action === "close") {
                await taskRef.update({
                  status: "done",
                  doneAt: FieldValue.serverTimestamp(),
                  doneBy: "system",
                  cancelled: true,
                });
                processed += 1;
              }
            } catch (err) {
              console.error(
                `[followupSweep] tenant ${tenantId} lead ${leadDoc.id} appointment task failed: ${err.message}`
              );
            }

            const activitiesSnap = await leadDoc.ref.collection("activities").limit(50).get();
            const activities = activitiesSnap.docs.map((d) => d.data());
            const plan = planFollowups(lead, activities, new Date());
            if (!plan.length) continue;
            let applied = 0;
            for (const entry of plan) {
              let effectiveAction = entry.action;
              if (entry.action === "email") {
                if (!resendConfigured) {
                  effectiveAction = "task"; // unconfigured -> task instead of email
                } else {
                  const rendered = getFollowupTemplate(entry.templateKey, lead) || {
                    subject: `Follow-up: ${entry.sequence}`,
                    body: "",
                  };
                  const result = await sendViaResend({
                    from,
                    to: lead.email,
                    subject: rendered.subject,
                    text: rendered.body,
                    replyTo: process.env.NOTIFY_EMAIL_TO || tenant.notifyEmailTo || "",
                  });
                  if (!result.sent) throw new Error(`resend ${result.reason}`);
                }
              }
              if (effectiveAction === "task") {
                const now = FieldValue.serverTimestamp();
                await db.collection(`tenants/${tenantId}/tasks`).add({
                  leadId: leadDoc.id,
                  leadName: lead.name || "",
                  kind: entry.templateKey || entry.sequence,
                  title: `Follow-up: ${entry.sequence} step ${entry.step}`,
                  dueAt: now,
                  status: "open",
                  createdBy: "system",
                  createdAt: now,
                });
                await leadDoc.ref.collection("activities").add({
                  type: "followup",
                  summary: `Follow-up task created: ${entry.sequence} step ${entry.step}.`,
                  actor: "system",
                  createdAt: now,
                });
              } else {
                await leadDoc.ref.collection("activities").add({
                  type: "followup",
                  summary: `Follow-up sent: ${entry.sequence} step ${entry.step} (email).`,
                  actor: "system",
                  createdAt: FieldValue.serverTimestamp(),
                });
              }
              applied += 1;
              processed += 1;
            }
            if (applied === plan.length) {
              const now = FieldValue.serverTimestamp();
              await leadDoc.ref.update({
                followupState: {
                  sequence: plan[0].sequence,
                  step: plan[0].step,
                  lastStepAt: now,
                },
                lastFollowupAt: now,
              });
            }
          } catch (err) {
            console.error(`[followupSweep] tenant ${tenantId} lead ${leadDoc.id} failed: ${err.message}`);
          }
        }
      } catch (err) {
        console.error(`[followupSweep] tenant ${tenantId} failed: ${err.message}`);
      }
    }

    // ---- Google Calendar sync -------------------------------------
    // Every connected tenant's CRM calendar is reconciled hourly, so
    // appointments booked/edited since the last run reach the owner's
    // Google Calendar even without a manual "sync now".
    try {
      const secretsSnap = await db.collection("googleSecrets").get();
      for (const secretDoc of secretsSnap.docs) {
        const secrets = secretDoc.data() || {};
        if (!secrets.refreshToken) continue;
        try {
          await syncGoogleForTenant(secretDoc.id);
        } catch (err) {
          console.error(
            `[followupSweep] google sync tenant ${secretDoc.id} failed: ${err.message}`,
          );
        }
      }
    } catch (err) {
      console.error(`[followupSweep] google sync pass failed: ${err.message}`);
    }
  }
);

/**
 * Monthly backup (plan §2.7) — 06:00 Toronto on the 1st. For every
 * tenant, leads + calls are exported to CSV, chunked (lib/exportCsv.js)
 * and stored under tenants/{id}/backups/{YYYY-MM}: a meta doc
 * { period, createdAt, leadCount, callCount, parts } plus a `parts`
 * subcollection of { i, kind, text } docs. Re-running for the same
 * period overwrites it (old parts are deleted first — idempotent).
 * When Resend is configured, the tenant's notify address gets a short
 * "backup taken" email (no attachment).
 */
exports.monthlyBackup = onSchedule(
  { schedule: "0 6 1 * *", timeZone: "America/Toronto", region: REGION },
  async () => {
    const period = new Date().toISOString().slice(0, 7); // YYYY-MM
    const tenantsSnap = await db.collection("tenants").get();
    for (const tenantDoc of tenantsSnap.docs) {
      const tenantId = tenantDoc.id;
      const tenant = tenantDoc.data() || {};
      try {
        const leadsSnap = await db.collection(`tenants/${tenantId}/leads`).get();
        const callsSnap = await db.collection(`tenants/${tenantId}/calls`).get();
        const leads = leadsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const calls = callsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const parts = [
          ...chunkText(leadsToCsv(leads)).map((text, i) => ({ i, kind: "leads", text })),
          ...chunkText(callsToCsv(calls)).map((text, i) => ({ i, kind: "calls", text })),
        ];
        const backupRef = db.doc(`tenants/${tenantId}/backups/${period}`);
        const oldParts = await backupRef.collection("parts").get();
        for (const old of oldParts.docs) await old.ref.delete();
        await backupRef.set({
          period,
          createdAt: FieldValue.serverTimestamp(),
          leadCount: leads.length,
          callCount: calls.length,
          parts: parts.length,
        });
        for (const part of parts) {
          await backupRef.collection("parts").doc(`${part.kind}-${part.i}`).set(part);
        }
        const to = tenant.notifyEmailTo || process.env.NOTIFY_EMAIL_TO;
        const from = process.env.NOTIFY_EMAIL_FROM || process.env.LEAD_EMAIL_FROM;
        if (process.env.RESEND_API_KEY && from && to) {
          await sendViaResend({
            from,
            to,
            subject: `CRM backup taken — ${period}`,
            text: `Monthly CRM backup for ${period} is stored (${leads.length} leads, ${calls.length} calls, ${parts.length} parts).`,
          });
        }
      } catch (err) {
        console.error(`[monthlyBackup] tenant ${tenantId} failed: ${err.message}`);
      }
    }
  }
);
