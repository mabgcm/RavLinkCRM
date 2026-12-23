"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
  webhookSecretEnvName,
  webhookSecretFor,
  verifySignature,
  verifyRequestSignature,
} = require("../lib/elevenlabs");

const BODY = JSON.stringify({ type: "post_call_transcription", data: { conversation_id: "conv_1" } });

function sign(secret, body, tsSec) {
  const t = String(tsSec || Math.floor(Date.now() / 1000));
  const v0 = crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  return `t=${t},v0=${v0}`;
}

function fakeReq(header, body) {
  return {
    get: (name) => (name === "ElevenLabs-Signature" ? header : undefined),
    rawBody: Buffer.from(body || BODY, "utf8"),
    body: {},
  };
}

test("webhookSecretEnvName: per-tenant pattern", () => {
  assert.equal(webhookSecretEnvName("mcaze"), "ELEVENLABS_WEBHOOK_SECRET_MCAZE");
  assert.equal(webhookSecretEnvName("ravlink"), "ELEVENLABS_WEBHOOK_SECRET_RAVLINK");
  assert.equal(webhookSecretEnvName(""), "ELEVENLABS_WEBHOOK_SECRET");
});

test("default secret still verifies (ravlink behaviour unchanged)", () => {
  const env = { ELEVENLABS_WEBHOOK_SECRET: "rav-secret" };
  assert.equal(webhookSecretFor("ravlink", env), "rav-secret");
  assert.equal(webhookSecretFor(undefined, env), "rav-secret");

  const header = sign("rav-secret", BODY);
  assert.equal(verifyRequestSignature(fakeReq(header), "ravlink", env), true);
  // A signature made with any other secret does not pass.
  assert.equal(verifyRequestSignature(fakeReq(sign("other-secret", BODY)), "ravlink", env), false);
  // A tenant-specific env for the default tenant, when set, wins.
  const env2 = { ELEVENLABS_WEBHOOK_SECRET: "rav-secret", ELEVENLABS_WEBHOOK_SECRET_RAVLINK: "rav-own" };
  assert.equal(webhookSecretFor("ravlink", env2), "rav-own");
});

test("tenant override verifies with its own secret and rejects the default one", () => {
  const env = {
    ELEVENLABS_WEBHOOK_SECRET: "rav-secret",
    ELEVENLABS_WEBHOOK_SECRET_MCAZE: "mcaze-secret",
  };
  assert.equal(webhookSecretFor("mcaze", env), "mcaze-secret");
  // Signed with McAze's own secret → passes for tenant mcaze.
  assert.equal(verifyRequestSignature(fakeReq(sign("mcaze-secret", BODY)), "mcaze", env), true);
  // Signed with the default (Rav Link) secret → rejected for tenant mcaze.
  assert.equal(verifyRequestSignature(fakeReq(sign("rav-secret", BODY)), "mcaze", env), false);
  // And McAze's secret does not authorize the default tenant either.
  assert.equal(verifyRequestSignature(fakeReq(sign("mcaze-secret", BODY)), "ravlink", env), false);
});

test("missing secret for a tenant falls back safely: signed requests rejected", () => {
  // Only the default secret exists; tenant mcaze has none of its own.
  const env = { ELEVENLABS_WEBHOOK_SECRET: "rav-secret" };
  assert.equal(webhookSecretFor("mcaze", env), null);
  // Even a perfectly valid signature under the default secret is rejected
  // for mcaze — it is NOT treated as verified.
  assert.equal(verifyRequestSignature(fakeReq(sign("rav-secret", BODY)), "mcaze", env), false);
  // Unsigned requests never verify, for any tenant.
  assert.equal(verifyRequestSignature(fakeReq(""), "mcaze", env), false);
  assert.equal(verifyRequestSignature(fakeReq(undefined), "ravlink", {}), false);
  assert.equal(verifySignature({ header: sign("x", BODY), rawBody: BODY, secret: null }), false);
});

test("verifySignature: tampered body, stale timestamp and malformed headers fail", () => {
  const secret = "s3cret";
  const nowMs = 1_700_000_000_000;
  const ts = Math.floor(nowMs / 1000);
  const good = sign(secret, BODY, ts);
  assert.equal(verifySignature({ header: good, rawBody: BODY, secret, nowMs }), true);
  assert.equal(verifySignature({ header: good, rawBody: BODY + " ", secret, nowMs }), false);
  assert.equal(verifySignature({ header: sign(secret, BODY, ts - 3600), rawBody: BODY, secret, nowMs }), false);
  assert.equal(verifySignature({ header: "garbage", rawBody: BODY, secret, nowMs }), false);
  assert.equal(verifySignature({ header: `t=${ts}`, rawBody: BODY, secret, nowMs }), false);
});
