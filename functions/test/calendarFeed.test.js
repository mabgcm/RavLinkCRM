"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  icsEscape,
  foldLine,
  formatIcsDate,
  checkFeedAccess,
  leadEvent,
  buildCalendarFeed,
  DEFAULT_DURATION_MS,
} = require("../lib/calendarFeed");

const NOW = new Date("2026-12-26T15:00:00.000Z");
const APPT_MS = Date.parse("2026-12-28T15:00:00.000Z"); // Dec 28, 10:00 Toronto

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

// ---------------------------------------------------------------- access gate

test("checkFeedAccess: missing settings doc is a 401", () => {
  assert.deepEqual(checkFeedAccess(null, "tok"), { ok: false, status: 401 });
  assert.deepEqual(checkFeedAccess(undefined, "tok"), { ok: false, status: 401 });
});

test("checkFeedAccess: no stored token or no provided token is a 401", () => {
  assert.deepEqual(checkFeedAccess({ enabled: true }, "tok"), { ok: false, status: 401 });
  assert.deepEqual(checkFeedAccess({ token: "tok", enabled: true }, ""), { ok: false, status: 401 });
  assert.deepEqual(checkFeedAccess({ token: "tok", enabled: true }, undefined), { ok: false, status: 401 });
});

test("checkFeedAccess: wrong token is a 401, even on a disabled feed", () => {
  assert.deepEqual(checkFeedAccess({ token: "tok", enabled: true }, "nope"), { ok: false, status: 401 });
  assert.deepEqual(checkFeedAccess({ token: "tok", enabled: false }, "nope"), { ok: false, status: 401 });
});

test("checkFeedAccess: right token on a disabled feed is a 404", () => {
  assert.deepEqual(checkFeedAccess({ token: "tok", enabled: false }, "tok"), { ok: false, status: 404 });
});

test("checkFeedAccess: right token passes (enabled true or unset)", () => {
  assert.deepEqual(checkFeedAccess({ token: "tok", enabled: true }, "tok"), { ok: true });
  assert.deepEqual(checkFeedAccess({ token: "tok" }, "tok"), { ok: true });
});

// ---------------------------------------------------------------- event shape

test("leadEvent: no usable appointmentAt → null", () => {
  assert.equal(leadEvent(lead({ appointmentAt: null })), null);
  assert.equal(leadEvent(lead({ appointmentAt: "" })), null);
  assert.equal(leadEvent(lead({ appointmentAt: "not a date" })), null);
  assert.equal(leadEvent(null), null);
});

test("leadEvent: stable UID and a fixed 30-minute duration", () => {
  const ev = leadEvent(lead());
  assert.equal(ev.uid, "lead-lead123@crm.ravlink.ca");
  assert.equal(ev.startMs, APPT_MS);
  assert.equal(ev.endMs - ev.startMs, DEFAULT_DURATION_MS);
  assert.equal(ev.endMs - ev.startMs, 30 * 60 * 1000);
});

test("leadEvent: summary is name — business (service), empty parts drop out", () => {
  assert.equal(leadEvent(lead()).summary, "Jane Owner — Jane's Bakery (website-design)");
  assert.equal(leadEvent(lead({ businessName: "" })).summary, "Jane Owner (website-design)");
  assert.equal(leadEvent(lead({ service: "" })).summary, "Jane Owner — Jane's Bakery");
  assert.equal(leadEvent(lead({ name: "", businessName: "Solo Biz", service: "" })).summary, "Solo Biz");
  assert.equal(
    leadEvent(lead({ name: "Jane's Bakery", businessName: "Jane's Bakery" })).summary,
    "Jane's Bakery (website-design)"
  );
});

test("leadEvent: description carries phone, email and the panel deep link", () => {
  const ev = leadEvent(lead());
  assert.match(ev.description, /Phone: \+1 705 555 0100/);
  assert.match(ev.description, /Email: jane@example\.com/);
  assert.match(ev.description, /https:\/\/crm\.ravlink\.ca\/\?lead=lead123/);
  const bare = leadEvent(lead({ phone: "", email: "" }));
  assert.equal(bare.description, "CRM: https://crm.ravlink.ca/?lead=lead123");
});

test("leadEvent: meeting link rides along, empty when absent", () => {
  assert.equal(leadEvent(lead()).url, "https://meet.google.com/abc-defg-hij");
  assert.equal(leadEvent(lead({ appointmentLink: "" })).url, "");
});

test("leadEvent: Firestore Timestamp shapes are accepted", () => {
  const ev = leadEvent(lead({ appointmentAt: { seconds: APPT_MS / 1000, nanoseconds: 0 } }));
  assert.equal(ev.startMs, APPT_MS);
});

// ---------------------------------------------------------------- ICS building

test("formatIcsDate renders UTC basic format", () => {
  assert.equal(formatIcsDate(APPT_MS), "20261228T150000Z");
  assert.equal(formatIcsDate(0), "19700101T000000Z");
});

test("icsEscape escapes backslash, semicolon, comma and newlines", () => {
  assert.equal(icsEscape("a;b,c\\d\ne"), "a\\;b\\,c\\\\d\\ne");
  assert.equal(icsEscape("plain"), "plain");
  assert.equal(icsEscape(null), "");
});

test("buildCalendarFeed: CRLF document, one VEVENT per appointed lead", () => {
  const ics = buildCalendarFeed(
    [lead(), lead({ id: "no-appt", appointmentAt: null }), lead({ id: "l2", appointmentAt: new Date(APPT_MS + 3600e3) })],
    { now: NOW }
  );
  assert.ok(ics.endsWith("\r\n"));
  assert.ok(!/(?<!\r)\n/.test(ics), "no bare LF line endings");
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.match(ics, /BEGIN:VCALENDAR\r\nVERSION:2\.0/);
  assert.match(ics, /UID:lead-lead123@crm\.ravlink\.ca/);
  assert.match(ics, /DTSTAMP:20261226T150000Z/);
  assert.match(ics, /DTSTART:20261228T150000Z/);
  assert.match(ics, /DTEND:20261228T153000Z/);
});

test("buildCalendarFeed: won/lost leads keep their past appointments (history)", () => {
  const past = new Date("2026-12-01T15:00:00.000Z");
  const ics = buildCalendarFeed(
    [lead({ id: "won1", stage: "won", appointmentAt: past }), lead({ id: "lost1", stage: "lost", appointmentAt: past })],
    { now: NOW }
  );
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
});

test("buildCalendarFeed: summary/description are escaped, URL + LOCATION carry the link", () => {
  const ics = buildCalendarFeed([lead({ name: "Doe, John; Jr." })], { now: NOW });
  assert.match(ics, /SUMMARY:Doe\\, John\\; Jr\. — Jane's Bakery \(website-design\)/);
  assert.match(ics, /URL:https:\/\/meet\.google\.com\/abc-defg-hij/);
  assert.match(ics, /LOCATION:https:\/\/meet\.google\.com\/abc-defg-hij/);
  const noLink = buildCalendarFeed([lead({ appointmentLink: "" })], { now: NOW });
  assert.ok(!/URL:/.test(noLink));
  assert.ok(!/LOCATION:/.test(noLink));
});

test("foldLine: long lines fold at 75 octets with space continuations", () => {
  const long = `SUMMARY:${"x".repeat(200)}`;
  const folded = foldLine(long);
  const physical = folded.split("\r\n");
  assert.ok(physical.length > 2);
  for (const [i, line] of physical.entries()) {
    assert.ok(Buffer.byteLength(line, "utf8") <= 75, `line ${i} within 75 octets`);
    if (i > 0) assert.ok(line.startsWith(" "), "continuation starts with a space");
  }
  // Unfolding restores the original content.
  assert.equal(folded.replace(/\r\n /g, ""), long);
  assert.equal(foldLine("short"), "short");
});

test("foldLine: never splits a multi-byte character", () => {
  const long = `SUMMARY:${"ş".repeat(60)}`; // ş = 2 UTF-8 bytes
  const folded = foldLine(long);
  for (const line of folded.split("\r\n")) {
    assert.ok(Buffer.byteLength(line, "utf8") <= 75);
  }
  assert.equal(folded.replace(/\r\n /g, ""), long);
});

test("buildCalendarFeed: empty / garbage input still yields a valid shell", () => {
  for (const input of [[], null, undefined, "nope"]) {
    const ics = buildCalendarFeed(input, { now: NOW });
    assert.match(ics, /BEGIN:VCALENDAR/);
    assert.match(ics, /END:VCALENDAR\r\n$/);
    assert.ok(!/VEVENT/.test(ics));
  }
});
