"use strict";

/**
 * CSV export — PURE helpers for exportLeads + the monthly backup
 * (plan §2.7: monthly CSV export is the backup mechanism).
 * RFC 4180 escaping: fields containing a quote, comma, CR or LF are
 * wrapped in double quotes and inner quotes are doubled. Rows end CRLF.
 * Date-like values (Date, Firestore Timestamp, epoch ms) become ISO
 * strings; everything else is stringified plainly.
 */

const LEAD_COLUMNS = [
  "id", "name", "businessName", "phone", "email", "area", "service",
  "source", "score", "scoreReason", "stage", "timing", "urgency",
  "owner", "language", "consentBasis", "marketingConsent", "optOut",
  "summary", "nextStep", "appointmentAt", "transcriptUrl",
  "recordingUrl", "lossReason", "createdAt", "updatedAt", "lastActivityAt",
];

const CALL_COLUMNS = [
  "id", "leadId", "elevenLabsConversationId", "phoneKey", "direction",
  "durationSec", "summary", "transcriptUrl", "recordingUrl", "createdAt",
];

const DATE_COLUMNS = new Set(["appointmentAt", "createdAt", "updatedAt", "lastActivityAt"]);

function toIso(v) {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString();
  if (typeof v === "number" && Number.isFinite(v)) return new Date(v).toISOString();
  if (typeof v === "string") {
    const t = Date.parse(v);
    return Number.isNaN(t) ? v : new Date(t).toISOString();
  }
  if (v && typeof v === "object") {
    if (typeof v.toDate === "function") return toIso(v.toDate());
    if (typeof v.toMillis === "function") return toIso(v.toMillis());
    if (typeof v.seconds === "number") return toIso(v.seconds * 1000);
    if (typeof v._seconds === "number") return toIso(v._seconds * 1000);
  }
  return null;
}

function cellValue(row, col) {
  const v = row ? row[col] : undefined;
  if (v == null) return "";
  if (DATE_COLUMNS.has(col)) {
    const iso = toIso(v);
    if (iso != null) return iso;
    return "";
  }
  if (v instanceof Date) return toIso(v) || "";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") return String(v);
  if (typeof v === "object") {
    // Firestore Timestamps outside the date columns, arrays, maps…
    const iso = toIso(v);
    if (iso != null && (typeof v.toDate === "function" || typeof v.toMillis === "function")) return iso;
    try {
      return JSON.stringify(v);
    } catch {
      return "";
    }
  }
  return String(v);
}

function escapeCell(s) {
  const str = String(s);
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function toCsv(rows, columns) {
  const lines = [columns.map(escapeCell).join(",")];
  for (const row of rows || []) {
    lines.push(columns.map((c) => escapeCell(cellValue(row, c))).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}

function leadsToCsv(leads) {
  return toCsv(leads, LEAD_COLUMNS);
}

function callsToCsv(calls) {
  return toCsv(calls, CALL_COLUMNS);
}

/**
 * Split a long text into chunks of at most `size` characters
 * (default 800_000 — safely under Firestore's 1 MiB document limit).
 * Joining the result reproduces the input exactly.
 */
function chunkText(text, size) {
  const str = text == null ? "" : String(text);
  const n = typeof size === "number" && Number.isFinite(size) && size > 0 ? Math.floor(size) : 800000;
  if (!str) return [];
  const out = [];
  for (let i = 0; i < str.length; i += n) out.push(str.slice(i, i + n));
  return out;
}

module.exports = { leadsToCsv, callsToCsv, chunkText, LEAD_COLUMNS, CALL_COLUMNS };
