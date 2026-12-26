"use strict";

/**
 * Calendar subscription feed (ICS) — PURE (no Firestore).
 *
 * The panel hands each tenant a private subscription URL
 *   GET /calendarFeed?tenant=<id>&token=<token>
 * which Google Calendar ("Add calendar → From URL") and Apple Calendar
 * ("Subscribed calendar") poll on their own schedule. This module owns
 * everything except the Firestore reads:
 *
 *   - the access gate (`checkFeedAccess`) over the tenant's
 *     tenants/{id}/settings/calendar doc { token, enabled }:
 *     missing/wrong token → 401; right token but enabled=false → 404
 *     (a disabled feed should look gone, not forbidden);
 *   - the ICS document itself (`buildCalendarFeed`): one VEVENT per
 *     lead whose `appointmentAt` is set — past appointments of won/lost
 *     leads included, so the external calendar keeps its history.
 *
 * Event shape:
 *   UID         lead-<leadId>@crm.ravlink.ca   (stable across polls, so
 *               subscribers update in place instead of duplicating)
 *   DTSTART     appointmentAt (UTC)
 *   DTEND       DTSTART + 30 minutes (no end field on leads — a fixed
 *               default consultation length)
 *   SUMMARY     "<name> — <businessName> (<service>)" (empty parts drop)
 *   DESCRIPTION phone / email lines + the panel deep link
 *   URL + LOCATION  the meeting link (appointmentLink), when present
 *
 * RFC 5545 text rules are honoured: backslash/semicolon/comma/newline
 * escaping and CRLF line folding at 75 octets (UTF-8 aware — a fold
 * never splits a multi-byte character).
 */

const { toMillis } = require("./followups");

const PANEL_BASE = "https://crm.ravlink.ca";
const EVENT_DOMAIN = "crm.ravlink.ca";
const DEFAULT_DURATION_MS = 30 * 60 * 1000;

/** Escape one TEXT value per RFC 5545 §3.3.11. */
function icsEscape(value) {
  return String(value == null ? "" : value)
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/**
 * Fold one content line to ≤75-octet lines (RFC 5545 §3.1): the first
 * chunk carries 75 octets, continuations a leading space + ≤74 octets.
 * Works on UTF-8 bytes so a fold never cuts a character in half.
 * Returns the folded line (with embedded CRLF + space continuations).
 */
function foldLine(line) {
  const bytes = Buffer.from(String(line), "utf8");
  if (bytes.length <= 75) return String(line);
  const chunks = [];
  let offset = 0;
  let limit = 75;
  while (offset < bytes.length) {
    let end = Math.min(offset + limit, bytes.length);
    // Back off to a UTF-8 boundary: continuation bytes are 10xxxxxx.
    while (end > offset && end < bytes.length && (bytes[end] & 0xc0) === 0x80) {
      end -= 1;
    }
    chunks.push(bytes.subarray(offset, end).toString("utf8"));
    offset = end;
    limit = 74;
  }
  return chunks.join("\r\n ");
}

/** Format epoch-ms as an ICS UTC date-time: YYYYMMDDTHHMMSSZ. */
function formatIcsDate(ms) {
  const d = new Date(ms);
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`
  );
}

/**
 * Access gate over the settings/calendar doc.
 *   settings: the doc's data, or null when it does not exist.
 *   providedToken: the ?token= query value (may be "").
 * Returns { ok: true } or { ok: false, status } — 401 for a missing or
 * wrong token, 404 for a valid token on a disabled feed.
 */
function checkFeedAccess(settings, providedToken) {
  if (!settings || !settings.token || !providedToken || providedToken !== settings.token) {
    return { ok: false, status: 401 };
  }
  if (settings.enabled === false) {
    return { ok: false, status: 404 };
  }
  return { ok: true };
}

/**
 * The feed event one lead should produce, or null when the lead has no
 * usable appointmentAt. Plain data (ms numbers) so tests can assert
 * without parsing ICS.
 */
function leadEvent(lead) {
  if (!lead) return null;
  const startMs = toMillis(lead.appointmentAt);
  if (startMs == null) return null;

  const name = (lead.name || "").trim();
  const business = (lead.businessName || "").trim();
  const service = (lead.service || "").trim();
  const parts = [];
  if (name) parts.push(name);
  if (business && business !== name) parts.push(business);
  let summary = parts.length ? parts.join(" — ") : "Appointment";
  if (service) summary += ` (${service})`;

  const lines = [];
  if (lead.phone) lines.push(`Phone: ${lead.phone}`);
  if (lead.email) lines.push(`Email: ${lead.email}`);
  lines.push(`CRM: ${PANEL_BASE}/?lead=${encodeURIComponent(lead.id || "")}`);

  return {
    uid: `lead-${lead.id || ""}@${EVENT_DOMAIN}`,
    startMs,
    endMs: startMs + DEFAULT_DURATION_MS,
    summary,
    description: lines.join("\n"),
    url: (lead.appointmentLink || "").trim(),
  };
}

/**
 * Build the full ICS document for a tenant's leads. `opts.now` is the
 * DTSTAMP source (Date or ms; defaults to the real now). Leads without
 * an appointment contribute nothing; stage is NOT filtered — won/lost
 * history stays on the calendar.
 */
function buildCalendarFeed(leads, opts = {}) {
  const nowMs = opts.now == null ? Date.now() : toMillis(opts.now) ?? Date.now();
  const stamp = formatIcsDate(nowMs);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//Rav Link CRM//Calendar Feed//EN`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Rav Link CRM",
  ];
  for (const lead of Array.isArray(leads) ? leads : []) {
    const ev = leadEvent(lead);
    if (!ev) continue;
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${ev.uid}`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART:${formatIcsDate(ev.startMs)}`);
    lines.push(`DTEND:${formatIcsDate(ev.endMs)}`);
    lines.push(`SUMMARY:${icsEscape(ev.summary)}`);
    lines.push(`DESCRIPTION:${icsEscape(ev.description)}`);
    if (ev.url) {
      lines.push(`URL:${ev.url}`);
      lines.push(`LOCATION:${icsEscape(ev.url)}`);
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

module.exports = {
  PANEL_BASE,
  EVENT_DOMAIN,
  DEFAULT_DURATION_MS,
  icsEscape,
  foldLine,
  formatIcsDate,
  checkFeedAccess,
  leadEvent,
  buildCalendarFeed,
};
