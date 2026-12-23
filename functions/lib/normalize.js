"use strict";

/**
 * Normalization helpers — shared by intake, scoring and dedup.
 * Identity rules (CRM plan §2.4):
 *  - phone  -> E.164, primary identity key
 *  - email  -> trimmed lowercase, secondary identity key
 *  - business name -> lowercase key with legal suffixes stripped
 */

function normalizePhone(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const hasPlus = s.startsWith("+");
  const digits = s.replace(/\D/g, "");
  if (!digits) return null;

  let out = null;
  if (hasPlus) {
    out = "+" + digits;
  } else if (digits.length === 10) {
    out = "+1" + digits; // NANP default (Canada / US)
  } else if (digits.length === 11 && digits.startsWith("1")) {
    out = "+" + digits;
  } else if (digits.length > 11) {
    out = "+" + digits;
  }
  if (!out) return null;
  const d = out.slice(1);
  if (d.length < 10 || d.length > 15) return null; // E.164 bounds
  return out;
}

function normalizeEmail(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().toLowerCase();
  if (!s) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return null;
  return s;
}

const BIZ_SUFFIXES = new Set([
  "ltd", "inc", "corp", "corporation", "limited", "llc", "lp", "llp",
  "co", "company", "inc.", "ltd.",
]);

function normalizeBusinessName(raw) {
  if (raw == null) return "";
  const s = String(raw)
    .toLowerCase()
    .replace(/[.,'’&]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const parts = s.split(" ").filter(Boolean);
  while (parts.length > 1 && BIZ_SUFFIXES.has(parts[parts.length - 1])) {
    parts.pop();
  }
  return parts.join(" ");
}

function normalizeName(raw) {
  if (raw == null) return "";
  return String(raw).replace(/\s+/g, " ").trim();
}

/** Loose comparison key for controlled-list values ("North York" -> "north york"). */
function looseKey(raw) {
  if (raw == null) return "";
  return String(raw).trim().toLowerCase().replace(/\s+/g, " ");
}

module.exports = {
  normalizePhone,
  normalizeEmail,
  normalizeBusinessName,
  normalizeName,
  looseKey,
};
