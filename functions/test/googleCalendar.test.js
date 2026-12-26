"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildAuthUrl,
  eventResource,
  planReconcile,
  createGoogleClient,
  runGoogleSync,
} = require("../lib/googleCalendar");

const APPT_MS = Date.UTC(2026, 11, 28, 15, 0, 0); // 2026-12-28T15:00Z

function lead(overrides = {}) {
  return {
    id: "lead1",
    name: "Jane Owner",
    businessName: "Jane's Bakery",
    service: "website-design",
    phone: "+1 705-555-0100",
    email: "jane@example.com",
    appointmentAt: APPT_MS,
    appointmentLink: "https://zoom.us/j/123",
    ...overrides,
  };
}

test("buildAuthUrl carries the offline-consent parameters", () => {
  const url = buildAuthUrl({
    clientId: "cid123",
    redirectUri: "https://example.cloudfunctions.net/googleOAuthCallback",
    state: "state42",
  });
  const parsed = new URL(url);
  assert.equal(parsed.origin + parsed.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(parsed.searchParams.get("client_id"), "cid123");
  assert.equal(parsed.searchParams.get("response_type"), "code");
  assert.equal(parsed.searchParams.get("access_type"), "offline");
  assert.equal(parsed.searchParams.get("prompt"), "consent");
  assert.equal(parsed.searchParams.get("state"), "state42");
  assert.match(parsed.searchParams.get("scope"), /calendar\.app\.created/);
  assert.match(parsed.searchParams.get("scope"), /openid/);
});

test("eventResource mirrors the ICS feed shape and stamps leadId + hash", () => {
  const res = eventResource(lead());
  assert.equal(res.summary, "Jane Owner — Jane's Bakery (website-design)");
  assert.match(res.description, /Phone: \+1 705-555-0100/);
  assert.match(res.description, /CRM: https:\/\/crm\.ravlink\.ca\/\?lead=lead1/);
  assert.equal(res.location, "https://zoom.us/j/123");
  assert.equal(res.start.dateTime, new Date(APPT_MS).toISOString());
  assert.equal(res.end.dateTime, new Date(APPT_MS + 30 * 60 * 1000).toISOString());
  assert.equal(res.extendedProperties.private.leadId, "lead1");
  assert.ok(res.extendedProperties.private.hash.length >= 16);
});

test("eventResource is null without an appointment", () => {
  assert.equal(eventResource(lead({ appointmentAt: null })), null);
  assert.equal(eventResource(null), null);
});

test("planReconcile creates missing, patches changed, removes orphaned, spares foreign events", () => {
  const current = eventResource(lead());
  const stale = eventResource(lead({ appointmentAt: APPT_MS + 3600_000 }));
  const existing = [
    // unchanged
    { id: "ev-same", extendedProperties: { private: { leadId: "lead1", hash: current.extendedProperties.private.hash } } },
    // changed appointment time → different hash
    { id: "ev-stale", extendedProperties: { private: { leadId: "lead2", hash: stale.extendedProperties.private.hash } } },
    // lead no longer has an appointment / was deleted
    { id: "ev-gone", extendedProperties: { private: { leadId: "leadGone", hash: "x" } } },
    // not created by the CRM — must never be touched
    { id: "ev-foreign", summary: "Owner's own event" },
  ];
  const leads = [
    lead(), // lead1 unchanged
    lead({ id: "lead2" }), // lead2 at the new time
    lead({ id: "lead3" }), // brand new
  ];
  const plan = planReconcile(leads, existing);
  assert.deepEqual(plan.create.map((r) => r.extendedProperties.private.leadId), ["lead3"]);
  assert.deepEqual(plan.update.map((u) => u.eventId), ["ev-stale"]);
  assert.deepEqual(plan.remove, ["ev-gone"]);
});

test("client exchangeCode and refreshAccessToken hit the token endpoint", async () => {
  const calls = [];
  const fakeFetch = async (url, opts) => {
    calls.push({ url, opts });
    return {
      ok: true,
      status: 200,
      json: async () => ({ access_token: "at-1", refresh_token: "rt-1" }),
      text: async () => "",
    };
  };
  const client = createGoogleClient({ fetchImpl: fakeFetch, clientId: "cid", clientSecret: "sec" });
  const tokens = await client.exchangeCode({ code: "code1", redirectUri: "https://cb" });
  assert.equal(tokens.accessToken, "at-1");
  assert.equal(tokens.refreshToken, "rt-1");
  assert.match(calls[0].opts.body, /grant_type=authorization_code/);
  const at = await client.refreshAccessToken("rt-1");
  assert.equal(at, "at-1");
  assert.match(calls[1].opts.body, /grant_type=refresh_token/);
});

test("runGoogleSync executes the plan through the client", async () => {
  const ops = [];
  const fakeClient = {
    async refreshAccessToken(rt) {
      assert.equal(rt, "rt-1");
      return "at-1";
    },
    async listEvents() {
      return [
        {
          id: "ev-gone",
          extendedProperties: { private: { leadId: "leadGone", hash: "x" } },
        },
      ];
    },
    async insertEvent(_at, _cal, resource) {
      ops.push(["insert", resource.extendedProperties.private.leadId]);
    },
    async patchEvent() {
      ops.push(["patch"]);
    },
    async deleteEvent(_at, _cal, eventId) {
      ops.push(["delete", eventId]);
    },
  };
  const summary = await runGoogleSync({
    client: fakeClient,
    secrets: { refreshToken: "rt-1", calendarId: "cal-1" },
    leads: [lead()],
  });
  assert.deepEqual(summary, { created: 1, updated: 0, removed: 1, calendarId: "cal-1" });
  assert.deepEqual(ops, [["insert", "lead1"], ["delete", "ev-gone"]]);
});

test("runGoogleSync refuses when not connected", async () => {
  await assert.rejects(
    () => runGoogleSync({ client: {}, secrets: {}, leads: [] }),
    /not-connected/,
  );
  await assert.rejects(
    () => runGoogleSync({ client: {}, secrets: { refreshToken: "rt" }, leads: [] }),
    /no-calendar/,
  );
});
