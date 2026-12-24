"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { cleanSourceContent } = require("../lib/source");

test("whatsapp turns are cleaned and roles normalised", () => {
  const out = cleanSourceContent({
    type: "whatsapp",
    turns: [
      { role: "user", content: "  Hi, I need a website  " },
      { role: "assistant", content: "Sure — what kind of business?" },
      { role: "agent", text: "agent wording also maps to assistant" },
      { role: "user", content: "   " },
      { nope: true },
      "garbage",
    ],
  });
  assert.equal(out.type, "whatsapp");
  assert.equal(out.turns.length, 3);
  assert.deepEqual(out.turns[0], { role: "user", text: "Hi, I need a website" });
  assert.deepEqual(out.turns[2], { role: "assistant", text: "agent wording also maps to assistant" });
});

test("whatsapp with no usable turns returns null", () => {
  assert.equal(cleanSourceContent({ type: "whatsapp", turns: [] }), null);
  assert.equal(cleanSourceContent({ type: "whatsapp", turns: [{ role: "user", content: " " }] }), null);
  assert.equal(cleanSourceContent({ type: "whatsapp" }), null);
});

test("form fields keep label+value pairs only", () => {
  const out = cleanSourceContent({
    type: "form",
    fields: [
      { label: "Business type", value: "Local business" },
      { label: "", value: "orphan" },
      { label: "Goals", value: "" },
      { label: "Budget", value: " $1,000+ " },
    ],
  });
  assert.deepEqual(out, {
    type: "form",
    fields: [
      { label: "Business type", value: "Local business" },
      { label: "Budget", value: "$1,000+" },
    ],
  });
});

test("email requires a body and trims the headers", () => {
  const out = cleanSourceContent({
    type: "email",
    from: " Jane <jane@example.com> ",
    subject: " Quote request ",
    date: "2026-12-23",
    body: "  Hello, we need a new site.  ",
  });
  assert.deepEqual(out, {
    type: "email",
    from: "Jane <jane@example.com>",
    subject: "Quote request",
    date: "2026-12-23",
    body: "Hello, we need a new site.",
  });
  assert.equal(cleanSourceContent({ type: "email", body: "  " }), null);
});

test("unknown types and junk return null; caps hold", () => {
  assert.equal(cleanSourceContent(null), null);
  assert.equal(cleanSourceContent("whatsapp"), null);
  assert.equal(cleanSourceContent({ type: "sms", turns: [{ role: "user", text: "x" }] }), null);
  const many = Array.from({ length: 150 }, (_, i) => ({ role: "user", text: `m${i}` }));
  assert.equal(cleanSourceContent({ type: "whatsapp", turns: many }).turns.length, 100);
  const long = cleanSourceContent({ type: "whatsapp", turns: [{ role: "user", text: "x".repeat(5000) }] });
  assert.equal(long.turns[0].text.length, 2000);
});
