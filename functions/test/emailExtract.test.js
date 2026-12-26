"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { extractEmailIntake } = require("../lib/emailExtract");

const RAW = {
  fromEmail: "jane@example.ca",
  fromName: "Jane Owner",
  subject: "Website quote",
  body: "Hello, we need a new website for our dental clinic in Toronto this month.",
  date: "2026-12-24",
};

test("heuristic path (no API key): name/email from envelope, summary from subject+body", async () => {
  delete process.env.OPENAI_API_KEY;
  const out = await extractEmailIntake(RAW, async () => {
    throw new Error("fetch must not be called without a key");
  });
  assert.equal(out.name, "Jane Owner");
  assert.equal(out.email, "jane@example.ca");
  assert.ok(out.summary.startsWith("Website quote"));
  assert.ok(out.summary.includes("new website"));
  assert.equal(out.language, "EN");
  assert.equal(out.complaint, false);
});

test("heuristic path: summary body is capped at 280 chars after the subject", async () => {
  delete process.env.OPENAI_API_KEY;
  const long = { ...RAW, subject: "S", body: "x".repeat(1000) };
  const out = await extractEmailIntake(long);
  assert.equal(out.summary, `S ${"x".repeat(280)}`);
});

test("heuristic path: Turkish hints detect TR", async () => {
  delete process.env.OPENAI_API_KEY;
  const tr = await extractEmailIntake({
    fromEmail: "ayse@example.com.tr",
    fromName: "Ayşe Yılmaz",
    subject: "Web sitesi teklifi",
    body: "Merhaba, işletmemiz için yeni bir web sitesi istiyorum. Teşekkürler.",
    date: "",
  });
  assert.equal(tr.language, "TR");
  const trWords = await extractEmailIntake({
    fromEmail: "a@b.ca",
    fromName: "A",
    subject: "Teklif",
    body: "Merhaba, randevu almak istiyorum, lutfen donus yapin.",
    date: "",
  });
  assert.equal(trWords.language, "TR");
});

test("AI path: parsed JSON wins, envelope email is kept, request shape is right", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  process.env.OPENAI_MODEL = "gpt-test";
  try {
    let seen = null;
    const mockFetch = async (url, opts) => {
      seen = { url, opts };
      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  name: "Jane Owner",
                  businessName: "Jane's Dental",
                  phone: "+14165550134",
                  email: "model-invented@wrong.ca",
                  area: "Toronto",
                  service: "website-design",
                  timing: "immediate",
                  decisionMaker: true,
                  summary: "Dental clinic wants a new website this month.",
                  language: "EN",
                  complaint: false,
                }),
              },
            },
          ],
        }),
      };
    };
    const out = await extractEmailIntake(RAW, mockFetch);
    assert.equal(out.businessName, "Jane's Dental");
    assert.equal(out.phone, "+14165550134");
    assert.equal(out.service, "website-design");
    assert.equal(out.decisionMaker, true);
    assert.equal(out.email, "jane@example.ca"); // envelope wins over the model
    assert.match(seen.url, /api\.openai\.com\/v1\/chat\/completions/);
    const sent = JSON.parse(seen.opts.body);
    assert.equal(sent.model, "gpt-test");
    assert.equal(sent.response_format.type, "json_object");
    assert.equal(seen.opts.headers.Authorization, "Bearer test-key");
  } finally {
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_MODEL;
  }
});

test("AI path: HTTP failure and bad JSON both fall back to the heuristic", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  try {
    const httpFail = async () => ({ ok: false, status: 500, json: async () => ({}) });
    const out1 = await extractEmailIntake(RAW, httpFail);
    assert.equal(out1.name, "Jane Owner");
    assert.equal(out1.businessName, "");

    const badJson = async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: "not json at all" } }] }),
    });
    const out2 = await extractEmailIntake(RAW, badJson);
    assert.equal(out2.name, "Jane Owner");

    const throwing = async () => {
      throw new Error("network down");
    };
    const out3 = await extractEmailIntake(RAW, throwing);
    assert.equal(out3.email, "jane@example.ca");
  } finally {
    delete process.env.OPENAI_API_KEY;
  }
});
