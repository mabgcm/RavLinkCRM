/**
 * Calendar-sync helpers — pure functions, no imports beyond the pure
 * lib/calendar.js, unit-tested under plain `node --test`.
 *
 * Two surfaces:
 *   1. The subscription feed: the tenant's settings/calendar doc
 *      ({ token, enabled }) backs a private ICS URL served by the
 *      calendarFeed Cloud Function; Google/Apple Calendar poll it.
 *      Here: token generation, doc normalisation, the feed URL.
 *   2. Per-appointment quick actions in the lead detail: a Google
 *      Calendar "render template" link and a single-event .ics file
 *      built client-side (same event shape as the server feed —
 *      functions/lib/calendarFeed.js — duplicated because the two
 *      runtimes share no code).
 */

import { timeMs } from "./calendar.js";

// Same functions origin lib/leads.js calls (kept as a literal here so
// this module stays import-light and node-testable).
export const FUNCTIONS_BASE = "https://northamerica-northeast2-ravlink-crm.cloudfunctions.net";
export const PANEL_BASE = "https://crm.ravlink.ca";
export const EVENT_DURATION_MS = 30 * 60 * 1000;

/**
 * Normalise the tenants/{id}/settings/calendar doc. Absent doc (or
 * garbage) → a never-configured state: no token, disabled.
 */
export function normalizeCalendarSync(data) {
  const d = data && typeof data === "object" ? data : {};
  return {
    token: typeof d.token === "string" ? d.token : "",
    enabled: d.enabled === true,
  };
}

/**
 * A fresh subscription token: 24 random bytes as 48 hex chars.
 * `randomBytes` is injectable for tests — a function returning a
 * Uint8Array; the default uses Web Crypto.
 */
export function newCalendarToken(randomBytes) {
  const bytes = randomBytes
    ? randomBytes(24)
    : globalThis.crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The subscription URL for a tenant, or "" until a token exists. */
export function calendarFeedUrl(tenantId, token) {
  if (!tenantId || !token) return "";
  return (
    `${FUNCTIONS_BASE}/calendarFeed?tenant=${encodeURIComponent(tenantId)}` +
    `&token=${encodeURIComponent(token)}`
  );
}

/**
 * Normalise the tenants/{id}/settings/google doc — the PUBLIC status
 * of the Google Calendar OAuth connection, written by the functions
 * (the refresh token itself never reaches the client; it lives in the
 * server-only googleSecrets collection). Absent doc → not connected.
 */
export function normalizeGoogleSync(data) {
  const d = data && typeof data === "object" ? data : {};
  return {
    connected: d.connected === true,
    email: typeof d.email === "string" ? d.email : "",
    lastSyncAtMs: timeMs(d.lastSyncAt),
    lastSyncError: typeof d.lastSyncError === "string" ? d.lastSyncError : "",
  };
}

/**
 * One-tap subscribe links for the feed (the simple path — no copying
 * the URL into settings):
 *   - Apple: the same feed over webcal://; iOS/macOS hand it to the
 *     Calendar app, which asks "Subscribe?" once.
 *   - Google: calendar.google.com's add-by-URL deep link (?cid=<feed>)
 *     opens the owner's Google Calendar with the feed prefilled; one
 *     "Add calendar" confirmation finishes it.
 * "" until a token exists.
 */
export function appleSubscribeUrl(tenantId, token) {
  const url = calendarFeedUrl(tenantId, token);
  return url ? url.replace(/^https:/, "webcal:") : "";
}

export function googleSubscribeUrl(tenantId, token) {
  const url = calendarFeedUrl(tenantId, token);
  return url
    ? `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(url)}`
    : "";
}

/** UTC basic format (YYYYMMDDTHHMMSSZ) shared by both quick actions. */
export function formatBasicUtc(ms) {
  const d = new Date(ms);
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`
  );
}

/**
 * The event fields one lead's appointment produces (mirrors the server
 * feed): null when the lead has no usable appointmentAt.
 *   { startMs, endMs, summary, description, location }
 */
export function appointmentEvent(lead) {
  if (!lead) return null;
  const startMs = timeMs(lead.appointmentAt);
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
    startMs,
    endMs: startMs + EVENT_DURATION_MS,
    summary,
    description: lines.join("\n"),
    location: (lead.appointmentLink || "").trim(),
  };
}

/**
 * "Add to Google Calendar" link for one lead's appointment (opens the
 * prefilled event editor in a new tab). "" when no appointment.
 */
export function googleCalendarTemplateUrl(lead) {
  const ev = appointmentEvent(lead);
  if (!ev) return "";
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: ev.summary,
    dates: `${formatBasicUtc(ev.startMs)}/${formatBasicUtc(ev.endMs)}`,
    details: ev.description,
  });
  if (ev.location) params.set("location", ev.location);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

// ---- single-event ICS (client-side mirror of the server builder) ----

function icsEscape(value) {
  return String(value == null ? "" : value)
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

function foldLine(line) {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(String(line));
  if (bytes.length <= 75) return String(line);
  const decoder = new TextDecoder();
  const chunks = [];
  let offset = 0;
  let limit = 75;
  while (offset < bytes.length) {
    let end = Math.min(offset + limit, bytes.length);
    while (end > offset && end < bytes.length && (bytes[end] & 0xc0) === 0x80) {
      end -= 1;
    }
    chunks.push(decoder.decode(bytes.subarray(offset, end)));
    offset = end;
    limit = 74;
  }
  return chunks.join("\r\n ");
}

/**
 * A complete one-event .ics document for a lead's appointment (the
 * download the detail panel offers). "" when no appointment. `now`
 * (Date/ms) is the DTSTAMP source — injectable for tests.
 */
export function buildSingleEventIcs(lead, now = new Date()) {
  const ev = appointmentEvent(lead);
  if (!ev) return "";
  const stampMs = timeMs(now) ?? Date.now();
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Rav Link CRM//Calendar Feed//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:lead-${lead.id || ""}@crm.ravlink.ca`,
    `DTSTAMP:${formatBasicUtc(stampMs)}`,
    `DTSTART:${formatBasicUtc(ev.startMs)}`,
    `DTEND:${formatBasicUtc(ev.endMs)}`,
    `SUMMARY:${icsEscape(ev.summary)}`,
    `DESCRIPTION:${icsEscape(ev.description)}`,
  ];
  if (ev.location) {
    lines.push(`URL:${ev.location}`);
    lines.push(`LOCATION:${icsEscape(ev.location)}`);
  }
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
