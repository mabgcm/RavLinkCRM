"use strict";

/**
 * Email intake extraction — turn a raw inbound email into the shared
 * intake field set. When OPENAI_API_KEY is set, an OpenAI chat
 * completion (JSON response) does the extraction; on ANY failure (no
 * key, HTTP error, unparseable reply) we fall back to a deterministic
 * heuristic so an email lead is never lost because the AI was down.
 *
 * fetch is injectable for tests: extractEmailIntake(raw, fetchImpl).
 * Raw email content is sent only to OpenAI (when configured) — it is
 * never logged here.
 */

const TR_HINT_CHARS = /[çğıöşüÇĞİÖŞÜ]/;
const TR_HINT_WORDS = [
  "merhaba", "istiyorum", "istiyoruz", "için", "teşekkür", "tesekkur",
  "lütfen", "lutfen", "hizmet", "fiyat", "randevu", "web sitesi",
  "işletme", "isletme", "görüşmek", "gorusmek",
];

function detectLanguage(subject, body) {
  const text = `${subject || ""} ${body || ""}`;
  if (TR_HINT_CHARS.test(text)) return "TR";
  const lower = text.toLocaleLowerCase("tr-TR");
  return TR_HINT_WORDS.some((w) => lower.includes(w)) ? "TR" : "EN";
}

function heuristicExtract(raw) {
  const fromName = (raw.fromName || "").trim();
  const fromEmail = (raw.fromEmail || "").trim();
  const subject = (raw.subject || "").trim();
  const body = (raw.body || "").trim();
  // summary = subject + the first 280 characters of the body.
  const summary = [subject, body.slice(0, 280)].filter(Boolean).join(" ").trim();
  return {
    name: fromName,
    businessName: "",
    phone: "",
    email: fromEmail,
    area: "",
    service: "",
    timing: "unknown",
    decisionMaker: null,
    summary,
    language: detectLanguage(subject, body),
    complaint: false,
  };
}

function asString(v) {
  return typeof v === "string" ? v.trim() : v == null ? "" : String(v);
}

function normalizeExtracted(parsed, raw, fallback) {
  const out = { ...fallback };
  for (const k of ["name", "businessName", "phone", "area", "service", "timing", "summary"]) {
    if (parsed[k] != null && asString(parsed[k])) out[k] = asString(parsed[k]);
  }
  if (parsed.decisionMaker !== undefined) out.decisionMaker = parsed.decisionMaker;
  if (parsed.complaint !== undefined) out.complaint = Boolean(parsed.complaint);
  const lang = asString(parsed.language).toUpperCase();
  if (lang === "TR" || lang === "EN") out.language = lang;
  // The sender address is ground truth from the envelope, never the model.
  out.email = (raw.fromEmail || "").trim() || out.email || "";
  if (!out.name) out.name = (raw.fromName || "").trim();
  return out;
}

async function extractEmailIntake(raw, fetchImpl) {
  const input = raw && typeof raw === "object" ? raw : {};
  const fallback = heuristicExtract(input);
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return fallback;

  const doFetch = fetchImpl || (typeof fetch === "function" ? fetch : null);
  if (!doFetch) return fallback;

  try {
    const res = await doFetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        response_format: { type: "json_object" },
        temperature: 0,
        messages: [
          {
            role: "system",
            content:
              "Extract lead intake fields from the email as JSON with keys: " +
              "name, businessName, phone, area, service, timing, decisionMaker, " +
              "summary (2-3 sentences), language (\"TR\" or \"EN\"), complaint (boolean). " +
              "Use empty string / null when a field is not present. Return JSON only.",
          },
          {
            role: "user",
            content: JSON.stringify({
              fromEmail: input.fromEmail || "",
              fromName: input.fromName || "",
              subject: input.subject || "",
              body: input.body || "",
              date: input.date || "",
            }),
          },
        ],
      }),
    });
    if (!res || !res.ok) return fallback;
    const data = await res.json();
    const content =
      data && data.choices && data.choices[0] && data.choices[0].message
        ? data.choices[0].message.content
        : "";
    if (!content) return fallback;
    const cleaned = String(content).replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
    const parsed = JSON.parse(cleaned);
    if (!parsed || typeof parsed !== "object") return fallback;
    return normalizeExtracted(parsed, input, fallback);
  } catch (err) {
    // Any AI failure falls back to the heuristic — never lose the lead.
    return fallback;
  }
}

module.exports = { extractEmailIntake, heuristicExtract, detectLanguage };
