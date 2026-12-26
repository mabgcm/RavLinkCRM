"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { notificationText, shouldNotify } = require("../lib/notify");

const LEAD = {
  name: "Jane Owner",
  businessName: "Jane's Dental",
  service: "website-design",
  urgency: "urgent",
  area: "Toronto",
  score: "A",
  scoreReason: "A — Toronto · website-design · starts now · decision-maker · contact complete",
  summary: "Wants a new website this month. Current site is outdated.",
  phone: "+14165550134",
  transcriptUrl: "https://example.com/transcript/abc",
  leadId: "lead123",
};

test("notificationText: carries every plan §2.3 field", () => {
  const text = notificationText(LEAD);
  // name + business
  assert.match(text, /Jane Owner/);
  assert.match(text, /Jane's Dental/);
  // service + urgency
  assert.match(text, /website-design/);
  assert.match(text, /Urgency: urgent/);
  // score + one-line reason
  assert.match(text, /A — Toronto/);
  // summary
  assert.match(text, /Wants a new website this month/);
  // callback number
  assert.match(text, /Call back: \+14165550134/);
  // transcript link
  assert.match(text, /Transcript: https:\/\/example\.com\/transcript\/abc/);
});

test("notificationText: panel deep link uses PANEL_URL default and leadId", () => {
  delete process.env.PANEL_URL;
  const text = notificationText(LEAD);
  assert.match(text, /Panel: https:\/\/crm\.ravlink\.ca\/\?lead=lead123/);
});

test("notificationText: panel deep link honours PANEL_URL env and id field", () => {
  process.env.PANEL_URL = "https://panel.example.ca";
  try {
    const text = notificationText({ ...LEAD, leadId: undefined, id: "leadXYZ" });
    assert.match(text, /Panel: https:\/\/panel\.example\.ca\/\?lead=leadXYZ/);
  } finally {
    delete process.env.PANEL_URL;
  }
});

test("notificationText: no leadId means no panel line", () => {
  const { leadId, ...noId } = LEAD;
  const text = notificationText(noId);
  assert.ok(!/Panel:/.test(text));
});

test("notificationText: urgent flag changes the headline", () => {
  assert.match(notificationText(LEAD, { urgent: true }), /URGENT/);
});

test("shouldNotify: matrix", () => {
  // A alone notifies
  assert.equal(shouldNotify({ score: "A", complaint: false, urgency: "normal" }), true);
  // complaint alone notifies, any score
  assert.equal(shouldNotify({ score: "B", complaint: true, urgency: "normal" }), true);
  assert.equal(shouldNotify({ score: "C", complaint: true, urgency: "normal" }), true);
  // urgent alone notifies, any score
  assert.equal(shouldNotify({ score: "B", complaint: false, urgency: "urgent" }), true);
  // combinations notify
  assert.equal(shouldNotify({ score: "A", complaint: true, urgency: "urgent" }), true);
  // quiet cases
  assert.equal(shouldNotify({ score: "B", complaint: false, urgency: "normal" }), false);
  assert.equal(shouldNotify({ score: "B", complaint: false, urgency: "soon" }), false);
  assert.equal(shouldNotify({ score: "C", complaint: false, urgency: "normal" }), false);
  assert.equal(shouldNotify({}), false);
  assert.equal(shouldNotify(), false);
});

test("notifyAllowed: absent prefs allow everything; explicit false blocks only its kind", () => {
  const { notifyAllowed } = require("../lib/notify");
  assert.equal(notifyAllowed(null, "newLead"), true);
  assert.equal(notifyAllowed({}, "newLead"), true);
  assert.equal(notifyAllowed({ notifyPrefs: {} }, "nextStep"), true);
  assert.equal(notifyAllowed({ notifyPrefs: { newLead: true } }, "newLead"), true);
  assert.equal(notifyAllowed({ notifyPrefs: { newLead: false } }, "newLead"), false);
  assert.equal(notifyAllowed({ notifyPrefs: { newLead: false } }, "nextStep"), true);
  assert.equal(notifyAllowed({ notifyPrefs: { nextStep: false } }, "nextStep"), false);
  assert.equal(notifyAllowed({ notifyPrefs: "junk" }, "newLead"), true);
});
