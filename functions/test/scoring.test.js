"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
  normalizePhone,
  normalizeEmail,
  normalizeBusinessName,
} = require("../lib/normalize");
const { scoreLead } = require("../lib/scoring");
const { findExactDuplicate, isPossibleDuplicate, mergeLeads } = require("../lib/dedup");

const CONFIG = {
  serviceAreas: ["Toronto", "Barrie", "Vaughan"],
  services: ["website-design", "local-seo", "ai-receptionist"],
};

// ---------------------------------------------------------------- normalize
test("normalizePhone: 10-digit NANP gets +1", () => {
  assert.equal(normalizePhone("416 555 0134"), "+14165550134");
  assert.equal(normalizePhone("(416) 555-0134"), "+14165550134");
});

test("normalizePhone: keeps explicit country code", () => {
  assert.equal(normalizePhone("+1 416 555 0134"), "+14165550134");
  assert.equal(normalizePhone("14165550134"), "+14165550134");
  assert.equal(normalizePhone("+90 532 000 00 00"), "+905320000000");
});

test("normalizePhone: rejects junk", () => {
  assert.equal(normalizePhone(""), null);
  assert.equal(normalizePhone(null), null);
  assert.equal(normalizePhone("123"), null);
});

test("normalizeEmail: lowercase + trim, rejects junk", () => {
  assert.equal(normalizeEmail("  Owner@Example.CA "), "owner@example.ca");
  assert.equal(normalizeEmail("not-an-email"), null);
  assert.equal(normalizeEmail(""), null);
});

test("normalizeBusinessName: strips legal suffixes", () => {
  assert.equal(normalizeBusinessName("McAze Renovation Inc."), "mcaze renovation");
  assert.equal(normalizeBusinessName("Acme Homes Ltd"), "acme homes");
  assert.equal(normalizeBusinessName(""), "");
});

// ------------------------------------------------------------------ scoring
test("scoreLead: full A profile", () => {
  const r = scoreLead(
    {
      name: "Jane Owner",
      businessName: "Jane's Dental",
      phoneKey: "+14165550134",
      emailKey: "jane@example.ca",
      area: "Toronto",
      service: "website-design",
      timing: "1-3-months",
      decisionMaker: true,
    },
    CONFIG
  );
  assert.equal(r.score, "A");
  assert.equal(r.gate, "crm");
  assert.match(r.reason, /^A — /);
});

test("scoreLead: B when timing is far out", () => {
  const r = scoreLead(
    {
      name: "Bob",
      phoneKey: "+14165550134",
      emailKey: "",
      area: "Barrie",
      service: "local-seo",
      timing: "6-plus-months",
      decisionMaker: true,
    },
    CONFIG
  );
  assert.equal(r.score, "B");
  assert.equal(r.gate, "crm");
});

test("scoreLead: B when not the decision-maker", () => {
  const r = scoreLead(
    {
      name: "Staff Member",
      phoneKey: "+14165550134",
      emailKey: "staff@example.ca",
      area: "Toronto",
      service: "ai-receptionist",
      timing: "immediate",
      decisionMaker: false,
    },
    CONFIG
  );
  assert.equal(r.score, "B");
});

test("scoreLead: C for out-of-area", () => {
  const r = scoreLead(
    {
      name: "Far Away",
      phoneKey: "+16045550134",
      emailKey: "",
      area: "Vancouver",
      service: "website-design",
      timing: "immediate",
      decisionMaker: true,
    },
    CONFIG
  );
  assert.equal(r.score, "C");
  assert.equal(r.gate, "log");
});

test("scoreLead: C for service not offered", () => {
  const r = scoreLead(
    {
      name: "Wrong Ask",
      phoneKey: "+14165550134",
      emailKey: "",
      area: "Toronto",
      service: "plumbing",
      timing: "immediate",
      decisionMaker: true,
    },
    CONFIG
  );
  assert.equal(r.score, "C");
  assert.equal(r.gate, "log");
});

test("scoreLead: C for job seeker / spam / no contact info", () => {
  const base = {
    name: "X",
    phoneKey: "+14165550134",
    emailKey: "",
    area: "Toronto",
    service: "website-design",
    timing: "immediate",
    decisionMaker: true,
  };
  assert.equal(scoreLead({ ...base, flags: { jobSeeker: true } }, CONFIG).score, "C");
  assert.equal(scoreLead({ ...base, flags: { spam: true } }, CONFIG).score, "C");
  assert.equal(
    scoreLead({ ...base, phoneKey: null, emailKey: null }, CONFIG).score,
    "C"
  );
});

// -------------------------------------------------------------------- dedup
test("findExactDuplicate: phone wins, then email", () => {
  const candidates = [
    { id: "1", phoneKey: "+14165550134", emailKey: "a@example.ca" },
    { id: "2", phoneKey: "+16475550134", emailKey: "b@example.ca" },
  ];
  assert.equal(
    findExactDuplicate(candidates, { phoneKey: "+16475550134", emailKey: null }).lead.id,
    "2"
  );
  assert.equal(
    findExactDuplicate(candidates, { phoneKey: null, emailKey: "a@example.ca" }).lead.id,
    "1"
  );
  assert.equal(
    findExactDuplicate(candidates, { phoneKey: "+19055550134", emailKey: null }),
    null
  );
});

test("isPossibleDuplicate: same business + same name only", () => {
  const a = { businessKey: "mcaze renovation", nameKey: "john smith" };
  const b = { businessKey: "mcaze renovation", nameKey: "john smith" };
  const c = { businessKey: "mcaze renovation", nameKey: "jane smith" };
  assert.equal(isPossibleDuplicate(a, b), true);
  assert.equal(isPossibleDuplicate(a, c), false);
});

test("mergeLeads: richest survives, gaps filled, opt-out wins", () => {
  const existing = {
    name: "Jane Owner",
    phoneKey: "+14165550134",
    emailKey: "",
    stage: "contacted",
    score: "B",
    scoreReason: "B — gap: timing",
    optOut: false,
    marketingConsent: true,
    createdAt: "2026-12-01T10:00:00.000Z",
  };
  const incoming = {
    name: "Jane Owner",
    businessName: "Jane's Dental",
    phoneKey: "+14165550134",
    emailKey: "jane@example.ca",
    area: "Toronto",
    service: "website-design",
    summary: "Wants a new site this quarter.",
    stage: "new",
    score: "A",
    scoreReason: "A — full profile",
    optOut: true,
    createdAt: "2026-12-20T10:00:00.000Z",
  };
  const merged = mergeLeads(existing, incoming);
  assert.equal(merged.businessName, "Jane's Dental"); // gap filled
  assert.equal(merged.emailKey, "jane@example.ca"); // gap filled
  assert.equal(merged.stage, "contacted"); // never moves backwards
  assert.equal(merged.score, "A"); // stronger score kept
  assert.equal(merged.optOut, true); // opt-out always wins
  assert.equal(merged.marketingConsent, false); // forced off by opt-out
  assert.equal(merged.createdAt, "2026-12-01T10:00:00.000Z"); // earliest kept
});
