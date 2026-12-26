/**
 * Unit tests for the lead-edit diff engine (app/src/lib/leadEdit.js).
 * Run with plain node:  node --test test/  (from app/) — no deps needed.
 *
 * The engine converts the detail panel's raw form values to stored
 * shapes and diffs them against the lead's current values; these tests
 * pin the conversion rules, the derived dedup keys and the stored
 * "Edited: …" timeline summary format (summaryI18n pattern 11).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLeadEdit, EDITABLE_FIELDS } from "../src/lib/leadEdit.js";

const CURRENT = {
  name: "Ayşe Yılmaz",
  businessName: "Ayşe's Bakery",
  phone: "+14165550142",
  email: "ayse@example.com",
  service: "website-design",
  area: "Toronto",
  timing: "1-3-months",
  decisionMaker: true,
  budgetSignal: "yes",
  urgency: "normal",
  score: "A",
  scoreReason: "Owner, in area, wants to start this month.",
  source: "whatsapp",
  sourceDetail: "",
  owner: "Matt",
  nextStep: "First contact",
  nextStepAt: "",
  language: "EN",
  consentBasis: "reply",
  marketingConsent: false,
  summary: "Needs a website.",
  lossReason: "",
};

/** The form exactly as formFromLead would seed it from CURRENT. */
const FORM = {
  name: "Ayşe Yılmaz",
  businessName: "Ayşe's Bakery",
  phone: "+14165550142",
  email: "ayse@example.com",
  service: "website-design",
  area: "Toronto",
  timing: "1-3-months",
  decisionMaker: "true",
  budgetSignal: "yes",
  urgency: "normal",
  score: "A",
  scoreReason: "Owner, in area, wants to start this month.",
  source: "whatsapp",
  sourceDetail: "",
  owner: "Matt",
  nextStep: "First contact",
  nextStepAt: "",
  language: "EN",
  consentBasis: "reply",
  marketingConsent: false,
  summary: "Needs a website.",
  lossReason: "",
};

test("an untouched form produces no changes and no summary", () => {
  const { fields, changed, summary } = buildLeadEdit(CURRENT, FORM);
  assert.deepEqual(changed, []);
  assert.deepEqual(fields, {});
  assert.equal(summary, "");
});

test("changed fields are written, listed in EDITABLE_FIELDS order, and summarized by key", () => {
  const form = { ...FORM, email: "new@example.com", name: "Ayşe Y.", score: "B" };
  const { fields, changed, summary } = buildLeadEdit(CURRENT, form);
  assert.deepEqual(changed, ["name", "email", "score"]);
  assert.equal(fields.name, "Ayşe Y.");
  assert.equal(fields.email, "new@example.com");
  assert.equal(fields.score, "B");
  assert.equal(summary, "Edited: name, email, score.");
  // Untouched fields are not written.
  assert.equal("phone" in fields, false);
  assert.equal("summary" in fields, false);
});

test("identity changes derive dedup keys that stay out of the change list", () => {
  const form = {
    ...FORM,
    name: "  Mehmet   Ali ",
    businessName: "Rav Link Inc.",
    phone: "(416) 555-0142",
    email: "MEHMET@Example.com",
  };
  const { fields, changed } = buildLeadEdit(CURRENT, form);
  assert.deepEqual(changed, ["name", "businessName", "phone", "email"]);
  assert.equal(fields.name, "Mehmet Ali");
  assert.equal(fields.nameKey, "mehmet ali");
  assert.equal(fields.businessKey, "rav link");
  assert.equal(fields.phoneKey, "+14165550142");
  assert.equal(fields.emailKey, "mehmet@example.com");
});

test("decisionMaker converts between form strings and stored values", () => {
  assert.deepEqual(buildLeadEdit(CURRENT, { ...FORM, decisionMaker: "true" }).changed, []);
  const toAccess = buildLeadEdit(CURRENT, { ...FORM, decisionMaker: "access" });
  assert.deepEqual(toAccess.changed, ["decisionMaker"]);
  assert.equal(toAccess.fields.decisionMaker, "access");
  const toNull = buildLeadEdit(CURRENT, { ...FORM, decisionMaker: "" });
  assert.deepEqual(toNull.changed, ["decisionMaker"]);
  assert.equal(toNull.fields.decisionMaker, null);
  // Stored false vs form "false" is not a change.
  const cur = { ...CURRENT, decisionMaker: false };
  assert.deepEqual(buildLeadEdit(cur, { ...FORM, decisionMaker: "false" }).changed, []);
});

test("nextStepAt compares as a date string and writes a noon-UTC Date", () => {
  const set = buildLeadEdit(CURRENT, { ...FORM, nextStepAt: "2027-01-05" });
  assert.deepEqual(set.changed, ["nextStepAt"]);
  assert.ok(set.fields.nextStepAt instanceof Date);
  assert.equal(set.fields.nextStepAt.toISOString(), "2027-01-05T12:00:00.000Z");

  const cur = { ...CURRENT, nextStepAt: "2027-01-05" };
  assert.deepEqual(buildLeadEdit(cur, { ...FORM, nextStepAt: "2027-01-05" }).changed, []);

  const cleared = buildLeadEdit(cur, { ...FORM, nextStepAt: "" });
  assert.deepEqual(cleared.changed, ["nextStepAt"]);
  assert.equal(cleared.fields.nextStepAt, null);
});

test("marketingConsent is a boolean diff; whitespace-only edits are not changes", () => {
  const on = buildLeadEdit(CURRENT, { ...FORM, marketingConsent: true });
  assert.deepEqual(on.changed, ["marketingConsent"]);
  assert.equal(on.fields.marketingConsent, true);
  const padded = buildLeadEdit(CURRENT, { ...FORM, summary: "  Needs a website.  " });
  assert.deepEqual(padded.changed, []);
});

test("EDITABLE_FIELDS covers the full editable set exactly once", () => {
  assert.equal(new Set(EDITABLE_FIELDS).size, EDITABLE_FIELDS.length);
  for (const key of [
    "name", "businessName", "phone", "email", "service", "area", "source",
    "score", "scoreReason", "nextStep", "nextStepAt", "owner",
    "consentBasis", "marketingConsent", "summary", "lossReason",
  ]) {
    assert.ok(EDITABLE_FIELDS.includes(key), `missing ${key}`);
  }
});
