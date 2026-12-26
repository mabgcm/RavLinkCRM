/**
 * Calendar-sync helper tests (app/src/lib/calendarSync.js): settings
 * normalisation, token generation, the feed URL, the Google Calendar
 * template link and the single-event .ics download.
 * Run with plain node: node --test test/
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FUNCTIONS_BASE,
  normalizeCalendarSync,
  newCalendarToken,
  calendarFeedUrl,
  appleSubscribeUrl,
  googleSubscribeUrl,
  normalizeGoogleSync,
  formatBasicUtc,
  appointmentEvent,
  googleCalendarTemplateUrl,
  buildSingleEventIcs,
  EVENT_DURATION_MS,
} from "../src/lib/calendarSync.js";

const APPT_MS = Date.parse("2026-12-28T15:00:00.000Z");
const NOW = new Date("2026-12-26T15:00:00.000Z");

function lead(over = {}) {
  return {
    id: "lead123",
    name: "Jane Owner",
    businessName: "Jane's Bakery",
    service: "website-design",
    phone: "+1 705 555 0100",
    email: "jane@example.com",
    appointmentAt: new Date(APPT_MS),
    appointmentLink: "https://meet.google.com/abc-defg-hij",
    ...over,
  };
}

test("normalizeCalendarSync: absent/garbage doc → no token, disabled", () => {
  for (const bad of [null, undefined, "x", 42, { token: 7, enabled: "yes" }]) {
    assert.deepEqual(normalizeCalendarSync(bad), { token: "", enabled: false });
  }
  assert.deepEqual(normalizeCalendarSync({ token: "abc", enabled: true }), {
    token: "abc",
    enabled: true,
  });
  assert.deepEqual(normalizeCalendarSync({ token: "abc", enabled: false }), {
    token: "abc",
    enabled: false,
  });
});

test("newCalendarToken: 48 hex chars from the injected byte source", () => {
  const token = newCalendarToken((n) => new Uint8Array(n).fill(0xab));
  assert.equal(token, "ab".repeat(24));
  assert.match(newCalendarToken(), /^[0-9a-f]{48}$/);
  assert.notEqual(newCalendarToken(), newCalendarToken());
});

test("calendarFeedUrl: needs both tenant and token, encodes both", () => {
  assert.equal(calendarFeedUrl("", "tok"), "");
  assert.equal(calendarFeedUrl("ravlink", ""), "");
  assert.equal(
    calendarFeedUrl("ravlink", "a b&c"),
    `${FUNCTIONS_BASE}/calendarFeed?tenant=ravlink&token=a%20b%26c`
  );
});

test("one-tap subscribe URLs wrap the feed URL", () => {
  const feed = calendarFeedUrl("ravlink", "tok123");
  assert.equal(appleSubscribeUrl("ravlink", "tok123"), feed.replace(/^https:/, "webcal:"));
  assert.equal(
    googleSubscribeUrl("ravlink", "tok123"),
    `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(feed)}`,
  );
  assert.equal(appleSubscribeUrl("", ""), "");
  assert.equal(googleSubscribeUrl("", ""), "");
});

test("normalizeGoogleSync: absent doc is a clean disconnected state", () => {
  assert.deepEqual(normalizeGoogleSync(null), {
    connected: false,
    email: "",
    lastSyncAtMs: null,
    lastSyncError: "",
  });
  const on = normalizeGoogleSync({
    connected: true,
    email: "owner@example.com",
    lastSyncAt: new Date(APPT_MS),
    lastSyncError: "boom",
  });
  assert.equal(on.connected, true);
  assert.equal(on.email, "owner@example.com");
  assert.equal(on.lastSyncAtMs, APPT_MS);
  assert.equal(on.lastSyncError, "boom");
});

test("formatBasicUtc renders the Google/ICS basic format", () => {
  assert.equal(formatBasicUtc(APPT_MS), "20261228T150000Z");
});

test("appointmentEvent mirrors the server feed shape", () => {
  const ev = appointmentEvent(lead());
  assert.equal(ev.startMs, APPT_MS);
  assert.equal(ev.endMs - ev.startMs, EVENT_DURATION_MS);
  assert.equal(ev.summary, "Jane Owner — Jane's Bakery (website-design)");
  assert.match(ev.description, /CRM: https:\/\/crm\.ravlink\.ca\/\?lead=lead123/);
  assert.equal(ev.location, "https://meet.google.com/abc-defg-hij");
  assert.equal(appointmentEvent(lead({ appointmentAt: null })), null);
  assert.equal(appointmentEvent(null), null);
});

test("googleCalendarTemplateUrl: prefilled render link, empty without appointment", () => {
  const url = googleCalendarTemplateUrl(lead());
  assert.ok(url.startsWith("https://calendar.google.com/calendar/render?"));
  const params = new URL(url).searchParams;
  assert.equal(params.get("action"), "TEMPLATE");
  assert.equal(params.get("text"), "Jane Owner — Jane's Bakery (website-design)");
  assert.equal(params.get("dates"), "20261228T150000Z/20261228T153000Z");
  assert.equal(params.get("location"), "https://meet.google.com/abc-defg-hij");
  assert.match(params.get("details"), /Phone: \+1 705 555 0100/);
  assert.equal(googleCalendarTemplateUrl(lead({ appointmentAt: null })), "");
  assert.equal(new URL(googleCalendarTemplateUrl(lead({ appointmentLink: "" }))).searchParams.get("location"), null);
});

test("buildSingleEventIcs: a complete one-event document", () => {
  const ics = buildSingleEventIcs(lead(), NOW);
  assert.ok(ics.endsWith("\r\n"));
  assert.ok(!/(?<!\r)\n/.test(ics), "no bare LF line endings");
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
  assert.match(ics, /UID:lead-lead123@crm\.ravlink\.ca/);
  assert.match(ics, /DTSTAMP:20261226T150000Z/);
  assert.match(ics, /DTSTART:20261228T150000Z/);
  assert.match(ics, /DTEND:20261228T153000Z/);
  assert.match(ics, /SUMMARY:Jane Owner — Jane's Bakery \(website-design\)/);
  assert.match(ics, /URL:https:\/\/meet\.google\.com\/abc-defg-hij/);
  assert.equal(buildSingleEventIcs(lead({ appointmentAt: null }), NOW), "");
});

test("buildSingleEventIcs: escapes special characters like the server feed", () => {
  const ics = buildSingleEventIcs(lead({ name: "Doe, John; Jr." }), NOW);
  assert.match(ics, /SUMMARY:Doe\\, John\\; Jr\./);
});
