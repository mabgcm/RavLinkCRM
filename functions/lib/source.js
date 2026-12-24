"use strict";

/**
 * Source content — the raw material a lead came from, kept on the lead's
 * activity so the panel can show WHERE the lead came from, not just a
 * summary (owner requirement, 2026-12-23):
 *   whatsapp → { type: "whatsapp", turns: [{ role: "user"|"assistant", text }] }
 *   form     → { type: "form", fields: [{ label, value }] }
 *   email    → { type: "email", from, subject, date, body }
 * Anything malformed is dropped; sizes are capped so a channel cannot
 * bloat a Firestore document.
 */

const MAX_TURNS = 100;
const MAX_FIELDS = 60;
const MAX_TEXT = 2000;
const MAX_BODY = 8000;

function cleanText(v, max) {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function cleanSourceContent(raw) {
  if (!raw || typeof raw !== "object") return null;

  if (raw.type === "whatsapp" && Array.isArray(raw.turns)) {
    const turns = [];
    for (const t of raw.turns) {
      if (!t || typeof t !== "object") continue;
      const text = cleanText(t.text != null ? t.text : t.content, MAX_TEXT);
      if (!text) continue;
      turns.push({ role: t.role === "assistant" || t.role === "agent" ? "assistant" : "user", text });
      if (turns.length >= MAX_TURNS) break;
    }
    return turns.length ? { type: "whatsapp", turns } : null;
  }

  if (raw.type === "form" && Array.isArray(raw.fields)) {
    const fields = [];
    for (const f of raw.fields) {
      if (!f || typeof f !== "object") continue;
      const label = cleanText(f.label, 200);
      const value = cleanText(f.value, MAX_TEXT);
      if (!label || !value) continue;
      fields.push({ label, value });
      if (fields.length >= MAX_FIELDS) break;
    }
    return fields.length ? { type: "form", fields } : null;
  }

  if (raw.type === "email") {
    const body = cleanText(raw.body, MAX_BODY);
    if (!body) return null;
    return {
      type: "email",
      from: cleanText(raw.from, 300),
      subject: cleanText(raw.subject, 300),
      date: cleanText(raw.date, 100),
      body,
    };
  }

  return null;
}

module.exports = { cleanSourceContent };
