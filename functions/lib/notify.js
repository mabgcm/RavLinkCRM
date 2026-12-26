"use strict";

/**
 * Owner notification for A-score leads (and complaint-flagged contacts).
 * CRM plan §2.3: the owner must be able to act WITHOUT opening the CRM —
 * name + business, service, urgency, score + one-line reason, 2-sentence
 * summary, callback number, summary/transcript link, one-tap actions.
 *
 * Channels: Twilio SMS + Resend email, both plain HTTPS (no extra deps).
 * Everything is env-driven; when a channel is not configured the function
 * logs and skips gracefully — intake never fails because notify is unset.
 * NOTE: outbound calls from Cloud Functions require the Blaze plan.
 */

function notificationText(lead, opts = {}) {
  const lines = [];
  lines.push(opts.urgent ? "URGENT — complaint flagged" : `New A lead — ${lead.area || "area unknown"}`);
  lines.push(`${lead.name || "Unknown"}${lead.businessName ? ` (${lead.businessName})` : ""}`);
  lines.push(`Service: ${lead.service || "—"} · Urgency: ${lead.urgency || "normal"}`);
  lines.push(lead.scoreReason || `Score: ${lead.score || "—"}`);
  if (lead.summary) lines.push(lead.summary);
  if (lead.phone) lines.push(`Call back: ${lead.phone}`);
  if (lead.transcriptUrl) lines.push(`Transcript: ${lead.transcriptUrl}`);
  // Deep link straight to this lead in the panel, so the owner can act in
  // one tap (plan §2.3). Only when we actually have a lead id — C-gate
  // channel-log notifications have no lead to link to.
  const leadId = lead.leadId || lead.id || "";
  if (leadId) {
    const panelUrl = process.env.PANEL_URL || "https://crm.ravlink.ca";
    lines.push(`Panel: ${panelUrl}/?lead=${leadId}`);
  }
  return lines.join("\n");
}

/**
 * Pure notification decision (plan §2.3): notify the owner when a lead is
 * A-score, complaint-flagged, or marked urgent — regardless of the other
 * two signals. Everything else stays quiet.
 */
function shouldNotify({ score, complaint, urgency } = {}) {
  return score === "A" || Boolean(complaint) || urgency === "urgent";
}

async function sendSms(text, tenant) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  const to = (tenant && tenant.notifySmsTo) || process.env.NOTIFY_SMS_TO;
  if (!sid || !token || !from || !to) {
    console.log("[notify] SMS skipped — Twilio env not configured");
    return { sent: false, reason: "not-configured" };
  }
  try {
    const body = new URLSearchParams({ From: from, To: to, Body: text });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64"),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
    if (!res.ok) throw new Error(`Twilio HTTP ${res.status}`);
    return { sent: true };
  } catch (err) {
    console.error("[notify] SMS failed:", err.message);
    return { sent: false, reason: err.message };
  }
}

async function sendEmail(text, lead, tenant) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.NOTIFY_EMAIL_FROM;
  const to = (tenant && tenant.notifyEmailTo) || process.env.NOTIFY_EMAIL_TO;
  if (!apiKey || !from || !to) {
    console.log("[notify] Email skipped — Resend env not configured");
    return { sent: false, reason: "not-configured" };
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: `New A lead: ${lead.name || "Unknown"} — ${lead.service || "service unknown"}`,
        text,
      }),
    });
    if (!res.ok) throw new Error(`Resend HTTP ${res.status}`);
    return { sent: true };
  } catch (err) {
    console.error("[notify] Email failed:", err.message);
    return { sent: false, reason: err.message };
  }
}

/**
 * Notify the owner about a lead. `urgent` (complaint flag) notifies
 * regardless of score, per plan §2.3.
 */
async function notifyOwner(lead, tenant, opts = {}) {
  if (process.env.NOTIFY_ENABLED === "false") {
    return { sms: { sent: false, reason: "disabled" }, email: { sent: false, reason: "disabled" } };
  }
  const text = notificationText(lead, opts);
  const [sms, email] = await Promise.all([sendSms(text, tenant), sendEmail(text, lead, tenant)]);
  return { sms, email };
}

module.exports = { notifyOwner, notificationText, shouldNotify };
