"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { torontoDateString, planNextStepAlert } = require("../lib/nextStepDue");
const { nextStepNotificationText, nextStepSubject } = require("../lib/notify");

// "Now" for the alert tests: 2026-12-25 10:00 in Toronto (EST, UTC-5).
const NOW = new Date("2026-12-25T15:00:00.000Z");
// Stored nextStepAt for 2026-12-25 — the panel writes dates at 12:00 UTC.
const TODAY_STORED = new Date("2026-12-25T12:00:00.000Z");

function lead(over = {}) {
  return {
    name: "Jane Owner",
    businessName: "Jane's Dental",
    stage: "contacted",
    nextStep: "Call to confirm the quote",
    nextStepAt: TODAY_STORED,
    ...over,
  };
}

test("torontoDateString: stored noon-UTC date maps to the same Toronto day", () => {
  assert.equal(torontoDateString(TODAY_STORED), "2026-12-25");
  assert.equal(torontoDateString("2026-12-25T12:00:00.000Z"), "2026-12-25");
  assert.equal(torontoDateString(TODAY_STORED.getTime()), "2026-12-25");
});

test("torontoDateString: Toronto day boundary, not the UTC one", () => {
  // 04:30 UTC is still 23:30 on Dec 25 in Toronto (EST).
  assert.equal(torontoDateString(new Date("2026-12-26T04:30:00.000Z")), "2026-12-25");
  // 05:30 UTC is 00:30 on Dec 26 in Toronto.
  assert.equal(torontoDateString(new Date("2026-12-26T05:30:00.000Z")), "2026-12-26");
});

test("torontoDateString: Firestore-ish shapes and junk", () => {
  assert.equal(torontoDateString({ seconds: Math.floor(TODAY_STORED.getTime() / 1000) }), "2026-12-25");
  assert.equal(
    torontoDateString({ toDate: () => TODAY_STORED }),
    "2026-12-25"
  );
  assert.equal(torontoDateString(null), null);
  assert.equal(torontoDateString(undefined), null);
  assert.equal(torontoDateString("not a date"), null);
});

test("planNextStepAlert: due today on an open stage fires", () => {
  assert.deepEqual(planNextStepAlert(lead(), NOW), { dateStr: "2026-12-25" });
  assert.deepEqual(planNextStepAlert(lead({ stage: "new" }), NOW), { dateStr: "2026-12-25" });
  assert.deepEqual(planNextStepAlert(lead({ stage: "nurture" }), NOW), { dateStr: "2026-12-25" });
  // a custom tenant stage is open too — only won/lost are closed
  assert.deepEqual(planNextStepAlert(lead({ stage: "discovery-call" }), NOW), { dateStr: "2026-12-25" });
});

test("planNextStepAlert: won and lost never fire", () => {
  assert.equal(planNextStepAlert(lead({ stage: "won" }), NOW), null);
  assert.equal(planNextStepAlert(lead({ stage: "lost" }), NOW), null);
});

test("planNextStepAlert: only today — past and future dates stay quiet", () => {
  assert.equal(
    planNextStepAlert(lead({ nextStepAt: new Date("2026-12-24T12:00:00.000Z") }), NOW),
    null
  );
  assert.equal(
    planNextStepAlert(lead({ nextStepAt: new Date("2026-12-26T12:00:00.000Z") }), NOW),
    null
  );
  assert.equal(planNextStepAlert(lead({ nextStepAt: null }), NOW), null);
  assert.equal(planNextStepAlert(lead({ nextStepAt: undefined }), NOW), null);
  assert.equal(planNextStepAlert(null, NOW), null);
});

test("planNextStepAlert: the notified stamp suppresses repeats for that date only", () => {
  assert.equal(planNextStepAlert(lead({ nextStepNotifiedFor: "2026-12-25" }), NOW), null);
  // a stamp for an older date does not suppress today's alert
  assert.deepEqual(planNextStepAlert(lead({ nextStepNotifiedFor: "2026-12-20" }), NOW), {
    dateStr: "2026-12-25",
  });
});

test("nextStepNotificationText: EN carries name, business, step and panel link", () => {
  const text = nextStepNotificationText({ ...lead(), id: "lead123" });
  assert.match(text, /Next step due today — Jane Owner \(Jane's Dental\)/);
  assert.match(text, /Next step: Call to confirm the quote/);
  assert.match(text, /Panel: https:\/\/crm\.ravlink\.ca\/\?lead=lead123/);
  assert.doesNotMatch(text, /Meeting:/);
});

test("nextStepNotificationText: the meeting link rides along when the lead has one", () => {
  const text = nextStepNotificationText({
    ...lead(),
    id: "lead123",
    appointmentLink: "https://calendar.google.com/event/abc",
  });
  assert.match(text, /Meeting: https:\/\/calendar\.google\.com\/event\/abc/);
});

test("nextStepNotificationText + subject: TR lead gets the Turkish template", () => {
  const trLead = { ...lead(), id: "lead9", language: "TR", appointmentLink: "https://zoom.us/j/123" };
  const text = nextStepNotificationText(trLead);
  assert.match(text, /Sonraki adım bugün — Jane Owner/);
  assert.match(text, /Sonraki adım: Call to confirm the quote/);
  assert.match(text, /Toplantı: https:\/\/zoom\.us\/j\/123/);
  assert.equal(nextStepSubject(trLead), "Sonraki adım bugün: Jane Owner");
  assert.equal(nextStepSubject(lead()), "Next step due today: Jane Owner");
});
