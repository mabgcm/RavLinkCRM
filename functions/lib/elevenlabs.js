"use strict";

/**
 * ElevenLabs post-call webhook signature verification — per tenant.
 *
 * ElevenLabs cannot send custom headers; it signs each webhook request
 * instead (header `ElevenLabs-Signature: t=<unix>,v0=<hex HMAC-SHA256 of
 * "<t>.<raw body>">`) with the secret of that webhook endpoint. Every
 * tenant's agent uses its OWN endpoint (`/elevenLabsWebhook?tenant=<slug>`)
 * and therefore its own secret, so secrets resolve per tenant:
 *
 *   ELEVENLABS_WEBHOOK_SECRET_<TENANT>   e.g. ..._MCAZE — wins when set
 *   ELEVENLABS_WEBHOOK_SECRET            the default (tenant "ravlink")
 *
 * A non-default tenant with no secret of its own resolves to NO secret —
 * never to the default tenant's. Its signed requests are rejected (the
 * verification simply fails), so one tenant's webhook secret can never
 * authorize another tenant's calls. The only remaining path for such a
 * tenant is the shared intake-secret header, which ElevenLabs never sends
 * (only our own tests use it).
 */

const crypto = require("crypto");

const DEFAULT_TENANT = "ravlink";
const BASE_ENV = "ELEVENLABS_WEBHOOK_SECRET";
const MAX_SKEW_SEC = 30 * 60;

/** Env var name holding the webhook secret for a tenant. */
function webhookSecretEnvName(tenantId) {
  const suffix = String(tenantId || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_");
  return suffix ? `${BASE_ENV}_${suffix}` : BASE_ENV;
}

/**
 * The HMAC secret for a tenant, or null when none is configured for it.
 * `env` is injectable for tests; defaults to process.env.
 */
function webhookSecretFor(tenantId, env) {
  const e = env || process.env;
  const specific = e[webhookSecretEnvName(tenantId)];
  if (specific) return specific;
  if (!tenantId || tenantId === DEFAULT_TENANT) return e[BASE_ENV] || null;
  return null;
}

/**
 * Verify an `ElevenLabs-Signature` header value against a raw body.
 * Pure — `nowMs` is injectable for tests. No secret → never verifies.
 */
function verifySignature({ header, rawBody, secret, nowMs }) {
  if (!secret) return false;
  const parts = {};
  for (const kv of String(header || "").split(",")) {
    const i = kv.indexOf("=");
    if (i > 0) parts[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
  }
  const t = parts.t;
  const v0 = parts.v0;
  if (!t || !v0) return false;
  const ts = Number(t);
  const now = typeof nowMs === "number" ? nowMs : Date.now();
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > MAX_SKEW_SEC) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(v0);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Verify an Express/Firebase request for a tenant, using its own secret. */
function verifyRequestSignature(req, tenantId, env) {
  const secret = webhookSecretFor(tenantId, env);
  if (!secret) return false;
  const raw = req.rawBody ? req.rawBody.toString("utf8") : JSON.stringify(req.body || {});
  return verifySignature({ header: req.get("ElevenLabs-Signature"), rawBody: raw, secret });
}

module.exports = {
  DEFAULT_TENANT,
  webhookSecretEnvName,
  webhookSecretFor,
  verifySignature,
  verifyRequestSignature,
};
