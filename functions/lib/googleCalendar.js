"use strict";

/**
 * Google Calendar connect (OAuth) — the direct-push alternative to the
 * ICS subscription feed (lib/calendarFeed.js).
 *
 * Why: the feed's "add by URL" deep link proved unreliable in the
 * owner's own test (Google Calendar opened, no add prompt, nothing
 * subscribed). With OAuth the CRM pushes appointments straight into a
 * dedicated calendar it creates in the owner's Google account
 * ("Rav Link CRM"), so the owner connects once with a normal Google
 * sign-in and never pastes a URL.
 *
 * Scope: https://www.googleapis.com/auth/calendar.app.created — the
 * app may create calendars and manage events ONLY on calendars it
 * created. It cannot see or touch the owner's existing calendars.
 * Together with `openid email` (for the connected-account label) both
 * scopes are non-sensitive, so the consent screen needs no Google
 * verification. Override with GOOGLE_OAUTH_SCOPE if that ever changes.
 *
 * Secrets: the refresh token lives in the top-level `googleSecrets`
 * collection, which has NO Firestore-rules match — clients are denied
 * by default; only the Admin SDK (these functions) can read it. The
 * panel reads the public status doc tenants/{id}/settings/google.
 *
 * Sync model: full reconciliation, same event shape as the ICS feed
 * (leadEvent is imported so the two never drift):
 *   desired  = one event per lead with appointmentAt (history kept,
 *              won/lost included — mirrors the feed)
 *   actual   = events in the CRM-created calendar carrying our
 *              extendedProperties.private.leadId marker
 *   plan     = create missing, patch changed (hash compare), delete
 *              events whose lead lost its appointment or was deleted
 * Runs on connect, on the panel's "sync now", and inside the hourly
 * followupSweep for every connected tenant.
 *
 * The API client takes an injectable fetch so tests run offline.
 */

const crypto = require("node:crypto");
const { leadEvent } = require("./calendarFeed");

const DEFAULT_SCOPE =
  "openid email https://www.googleapis.com/auth/calendar.app.created";
const AUTH_BASE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API_BASE = "https://www.googleapis.com/calendar/v3";
const USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";
const CALENDAR_SUMMARY = "Rav Link CRM";
const DEFAULT_TIMEZONE = "America/Toronto";
// Reconcile window: keep a year of history in step, look two years out.
const WINDOW_PAST_MS = 365 * 24 * 60 * 60 * 1000;
const WINDOW_FUTURE_MS = 2 * 365 * 24 * 60 * 60 * 1000;

function oauthScope() {
  return process.env.GOOGLE_OAUTH_SCOPE || DEFAULT_SCOPE;
}

/** The Google consent URL the panel sends the owner to. */
function buildAuthUrl({ clientId, redirectUri, state }) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: oauthScope(),
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `${AUTH_BASE}?${params.toString()}`;
}

/** Stable hash of everything that makes two versions of an event differ. */
function hashEventFields({ summary, description, location, startMs, endMs }) {
  return crypto
    .createHash("sha256")
    .update([summary, description, location, startMs, endMs].join("|"))
    .digest("hex")
    .slice(0, 32);
}

/**
 * The Google Calendar event resource one lead should produce, or null
 * when the lead has no usable appointmentAt. Mirrors the ICS feed's
 * event (same summary/description/location); the meeting link goes in
 * `location`, as in the feed. leadId + content hash ride in private
 * extended properties — that is how reconciliation recognises its own
 * events without touching anything else.
 */
function eventResource(lead, timeZone = DEFAULT_TIMEZONE) {
  const ev = leadEvent(lead);
  if (!ev) return null;
  const fields = {
    summary: ev.summary,
    description: ev.description,
    location: ev.url || "",
    startMs: ev.startMs,
    endMs: ev.endMs,
  };
  return {
    summary: fields.summary,
    description: fields.description,
    ...(fields.location ? { location: fields.location } : {}),
    start: { dateTime: new Date(fields.startMs).toISOString(), timeZone },
    end: { dateTime: new Date(fields.endMs).toISOString(), timeZone },
    extendedProperties: {
      private: {
        leadId: String(lead.id || ""),
        hash: hashEventFields(fields),
      },
    },
  };
}

/**
 * Plan the reconciliation. `existing` = raw Calendar API events from
 * the CRM calendar. Only events carrying our leadId marker are managed;
 * anything else in the calendar is left alone. Returns
 * { create: [resource], update: [{ eventId, resource }], remove: [eventId] }.
 */
function planReconcile(leads, existing) {
  const desired = new Map();
  for (const lead of leads || []) {
    const resource = eventResource(lead);
    if (resource) desired.set(String(lead.id || ""), resource);
  }

  const create = [];
  const update = [];
  const remove = [];
  const seen = new Set();

  for (const ev of existing || []) {
    const priv = (ev.extendedProperties && ev.extendedProperties.private) || {};
    const leadId = priv.leadId ? String(priv.leadId) : "";
    if (!leadId) continue; // not ours — never touch
    const want = desired.get(leadId);
    if (!want) {
      remove.push(ev.id);
      continue;
    }
    seen.add(leadId);
    if (priv.hash !== want.extendedProperties.private.hash) {
      update.push({ eventId: ev.id, resource: want });
    }
  }
  for (const [leadId, resource] of desired) {
    if (!seen.has(leadId)) create.push(resource);
  }
  return { create, update, remove };
}

/** Minimal Calendar API client over an injectable fetch. */
function createGoogleClient({ fetchImpl, clientId, clientSecret }) {
  const doFetch = fetchImpl || globalThis.fetch;

  async function call(url, opts = {}, accessToken) {
    const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const res = await doFetch(url, { ...opts, headers });
    if (res.status === 204) return null;
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const err = new Error(`google http ${res.status}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  return {
    /** Authorization-code exchange → { accessToken, refreshToken }. */
    async exchangeCode({ code, redirectUri }) {
      const body = new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      });
      const res = await doFetch(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !data.access_token) {
        const err = new Error(`token exchange failed (http ${res.status})`);
        err.status = res.status;
        throw err;
      }
      return { accessToken: data.access_token, refreshToken: data.refresh_token || "" };
    },

    /** Refresh-token → fresh access token. */
    async refreshAccessToken(refreshToken) {
      const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      });
      const res = await doFetch(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !data.access_token) {
        const err = new Error(`token refresh failed (http ${res.status})`);
        err.status = res.status;
        throw err;
      }
      return data.access_token;
    },

    /** Connected account's email (openid email scope), or "" when unavailable. */
    async getUserEmail(accessToken) {
      try {
        const data = await call(USERINFO_URL, {}, accessToken);
        return (data && data.email) || "";
      } catch {
        return "";
      }
    },

    /** Create the dedicated CRM calendar; returns its id. */
    async createCalendar(accessToken, timeZone = DEFAULT_TIMEZONE) {
      const data = await call(
        `${API_BASE}/calendars`,
        {
          method: "POST",
          body: JSON.stringify({ summary: CALENDAR_SUMMARY, timeZone }),
        },
        accessToken,
      );
      return data && data.id;
    },

    /** All events in the reconcile window (follows pagination). */
    async listEvents(accessToken, calendarId, now = new Date()) {
      const nowMs = now.getTime();
      const params = new URLSearchParams({
        timeMin: new Date(nowMs - WINDOW_PAST_MS).toISOString(),
        timeMax: new Date(nowMs + WINDOW_FUTURE_MS).toISOString(),
        singleEvents: "true",
        maxResults: "2500",
      });
      const events = [];
      let pageToken = "";
      do {
        const p = new URLSearchParams(params);
        if (pageToken) p.set("pageToken", pageToken);
        const data = await call(
          `${API_BASE}/calendars/${encodeURIComponent(calendarId)}/events?${p.toString()}`,
          {},
          accessToken,
        );
        for (const item of (data && data.items) || []) events.push(item);
        pageToken = (data && data.nextPageToken) || "";
      } while (pageToken);
      return events;
    },

    async insertEvent(accessToken, calendarId, resource) {
      return call(
        `${API_BASE}/calendars/${encodeURIComponent(calendarId)}/events`,
        { method: "POST", body: JSON.stringify(resource) },
        accessToken,
      );
    },

    async patchEvent(accessToken, calendarId, eventId, resource) {
      return call(
        `${API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
        { method: "PATCH", body: JSON.stringify(resource) },
        accessToken,
      );
    },

    async deleteEvent(accessToken, calendarId, eventId) {
      return call(
        `${API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
        { method: "DELETE" },
        accessToken,
      );
    },
  };
}

/**
 * Execute one tenant's reconciliation end to end. `client` from
 * createGoogleClient; `secrets` = the tenant's googleSecrets doc data
 * ({ refreshToken, calendarId }). Returns
 * { created, updated, removed, calendarId } — calendarId echoes the
 * stored one (creation happens in the connect flow, not here; a
 * missing calendar is an error the caller surfaces).
 */
async function runGoogleSync({ client, secrets, leads, now = new Date() }) {
  if (!secrets || !secrets.refreshToken) {
    throw new Error("not-connected");
  }
  if (!secrets.calendarId) {
    throw new Error("no-calendar");
  }
  const accessToken = await client.refreshAccessToken(secrets.refreshToken);
  const existing = await client.listEvents(accessToken, secrets.calendarId, now);
  const plan = planReconcile(leads, existing);
  for (const resource of plan.create) {
    await client.insertEvent(accessToken, secrets.calendarId, resource);
  }
  for (const { eventId, resource } of plan.update) {
    await client.patchEvent(accessToken, secrets.calendarId, eventId, resource);
  }
  for (const eventId of plan.remove) {
    await client.deleteEvent(accessToken, secrets.calendarId, eventId);
  }
  return {
    created: plan.create.length,
    updated: plan.update.length,
    removed: plan.remove.length,
    calendarId: secrets.calendarId,
  };
}

module.exports = {
  DEFAULT_SCOPE,
  CALENDAR_SUMMARY,
  DEFAULT_TIMEZONE,
  oauthScope,
  buildAuthUrl,
  hashEventFields,
  eventResource,
  planReconcile,
  createGoogleClient,
  runGoogleSync,
};
