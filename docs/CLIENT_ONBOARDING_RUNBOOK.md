# Rav Link CRM — Client Onboarding Runbook

**Purpose.** This is the exact method used to set up Rav Link's own CRM (tenant #1,
2026-12-23). Every new client (next: McAze) is onboarded with the same steps, in
the same order, so nothing is improvised and nothing differs between clients.
If a step's state can be checked, check it — never assume.

**Golden rules**
- One Firebase project serves all clients: `ravlink-crm` (owner account:
  ma.bugucam@gmail.com). Clients are **tenants** inside it — never create a
  second Firebase project per client.
- Verify the signed-in Google account before touching the console. The console
  happily opens under the wrong account (it did on day one: bgcm35 was open,
  the project lives under ma.bugucam).
- Secrets (Twilio/Resend keys, the intake secret) are never written into this
  document, chat, or the repo. They live in `functions/.env` (git-ignored) and
  in each system's own config.
- The client's customer-facing systems (WhatsApp bot, phone agent) are never
  rebuilt during onboarding. CRM wiring is **additive**: a parallel write into
  the CRM next to whatever already works.

---

## Part A — Platform setup (done once, 2026-12-23; reference only)

1. **Firebase project** `ravlink-crm` (Project number 747524889177), plan
   **Blaze** (pay as you go). Blaze is required because Cloud Functions make
   outbound calls (notifications).
2. **Authentication** → Sign-in method → **Email/Password** enabled.
   "Email link (passwordless)" stays OFF.
3. **Firestore Database** → Create database → **Production mode**, location
   **northamerica-northeast1 (Montreal)** — client data stays in Canada; this
   is also a sales point. Location cannot be changed later.
4. **Web app registration** → Project settings → Your apps → Web →
   nickname "Rav Link CRM Web". The `firebaseConfig` values are public web
   identifiers (they ship in the client bundle); they go into `app/.env`
   locally and into Vercel as environment variables. They are not secrets.
5. **Security rules** — the tenant-isolation rules in `firestore.rules` are
   published (Firestore → Rules → paste → Publish). A user can only read/write
   the tenant named in their own `users/{uid}` doc; tenant and membership docs
   are console-only writes, so nobody can self-assign a tenant.
6. **Hosting of the panel** — Vercel project `ravlinkcrm`, repo
   `mabgcm/RavLinkCRM`, **Root Directory = `app`**, Framework Preset = **Vite**,
   Production branch = **`main`**. (The repo also has a leftover `master`
   branch with only a README — the first 404 came from Vercel serving that
   branch. Production must track `main`.) Env vars: the six `VITE_FIREBASE_*`
   values + `VITE_USE_EMULATOR=false`, Production scope.
   Panel URL: https://ravlinkcrm.vercel.app/ (custom domain `crm.ravlink.ca`
   is a later step). Railway is the documented scale-up path if Vercel limits
   are ever hit.

## Part B — Onboard a tenant (repeat per client)

Tenant #1 (Rav Link) values are shown as the worked example.

1. **Tenant doc** — Firestore → Data → collection `tenants`, document ID =
   short slug (`ravlink`, next: `mcaze`). Fields:
   - `name` (string) — business display name, e.g. "Rav Link Inc."
   - `services` (array of string) — the controlled service IDs the business
     sells, from `app/src/lib/constants.js` (e.g. website-design, local-seo,
     google-maps-seo, google-ads, meta-ads, social-media, ai-receptionist,
     branding, other). For a non-agency client use their own trade services —
     the list drives the scoring gate.
   - `serviceAreas` (array of string) — towns/areas they actually serve
     (Rav Link: Toronto, North York, Scarborough, Etobicoke, Vaughan,
     Richmond Hill, Markham, Mississauga, Brampton, Barrie, Innisfil,
     Simcoe County, Other).
   - `notifyEmailTo` (string), `notifySmsTo` (string, E.164) — where A-score
     lead alerts go (the owner's own email/phone).
   - `createdAt` (timestamp).
2. **Owner user** — Authentication → Users → Add user with the owner's email
   and a random temporary password (never recorded anywhere). Then open the
   user's row menu (⋮) → **Reset password** — Firebase emails the owner a link
   to set their own password. The owner sets it; nobody else ever knows it.
3. **Membership doc** — Firestore → collection `users`, document ID = the
   Auth user's UID (copy it from the Users table). Fields: `tenantId` (string)
   = the tenant slug, `role` = `owner`, `displayName`, `email` (same as the
   Auth account). **Without this doc the panel opens empty after login** —
   it is the step that makes login "ready".
4. **Verify** — owner signs in at the panel URL: the (empty) pipeline board
   must appear. Empty columns = ready; leads arrive only after Part C.

## Part C — Connect the channels (per tenant)

All channels write through the same intake pipeline (normalize → A/B/C score
gate → dedup → lead write). C-score contacts never enter the CRM; they land
in `channelLogs` with the reason. Every intake call is a POST with header
`x-intake-secret: <INTAKE_SECRET>` and query `?tenant=<slug>` — with two
channel exceptions: the **website form** sends the separate
`SITE_INTAKE_TOKEN` in that header (a public page cannot hold the master
secret; the token unlocks siteIntake only and rotates independently), and
**ElevenLabs** cannot send custom headers at all — it signs requests with
its own HMAC secret (step 2).

1. **Cloud Functions (once for the platform)** — functions live in
   `functions/` (region northamerica-northeast2, Toronto; runtime **Node.js
   22** — Node 20 was decommissioned by Firebase on 2026-10-30). Deploy
   method used: Google **Cloud Shell** in the owner's console session
   (already authenticated): upload the project zip, run `npm install`
   inside `functions/` first (the zip ships no node_modules — without it
   the deploy fails with "Cannot find module 'firebase-functions'"), then
   `firebase deploy --only functions,firestore:rules`. Endpoints:
   - `POST /elevenLabsWebhook?tenant=<slug>`
   - `POST /whatsappIntake?tenant=<slug>`
   - `POST /siteIntake?tenant=<slug>`
   `functions/.env` holds `INTAKE_SECRET`, `SITE_INTAKE_TOKEN`,
   `ELEVENLABS_WEBHOOK_SECRET`, notification targets and the Twilio/Resend
   keys (per deployment, not per tenant; tenant-level targets in the tenant
   doc override). If notification keys are unset the functions skip alerts
   gracefully — leads still land in the panel.
2. **Phone (AI receptionist)** — in the client's ElevenLabs agent settings
   (Settings → Security → Post-call webhook, agent-level override), set the
   webhook URL to the `elevenLabsWebhook` URL with the tenant's slug.
   ElevenLabs offers **no custom-header field**: it generates an HMAC
   secret for the webhook and signs every request (`ElevenLabs-Signature`).
   The secret is shown **only once, at creation** — the Edit dialog never
   reveals it again and there is no rotate button. To set (or recover) it:
   remove the agent's post-call override (Publish), delete the endpoint,
   recreate it with the same name + URL, copy the secret shown at creation,
   re-select it as the agent's override, Publish again. Put the secret in
   `ELEVENLABS_WEBHOOK_SECRET` in `functions/.env` and redeploy — from then
   on the endpoint accepts only validly signed requests (before that it
   falls back to the x-intake-secret header, which only our own tests use). The agent must have data-collection fields:
   caller_name, business_name, email, area, service, timing,
   decision_maker (the webhook maps ElevenLabs' `data_collection_results`
   + the call's external number). **Publish the agent after any change** —
   an unpublished draft is the #1 cause of "the agent answers wrong"
   (learned 2026-12-22: the first test call reached the unpublished
   generic default).
3. **WhatsApp** — the bot itself is untouched. In the bot's event loop, the
   `appointment_request` and `handoff` events additionally POST to
   `whatsappIntake` (phone, name, business, problem/service summary). The
   POST is wrapped so a CRM outage can never break the bot's replies
   (fail-silent, try/except). Booking still goes to Google Calendar exactly
   as before.
4. **Website form** — the site's growth-check/contact form additionally POSTs
   to `siteIntake` (name, phone, email, service, area, message), sending
   `SITE_INTAKE_TOKEN` as the `x-intake-secret` header value (the token
   lives in the site's JS by design — if it is ever abused, rotate just
   that token in functions/.env + the site code). The form keeps its
   existing behaviour; the CRM write is a parallel `fetch`, and a failed
   CRM call must not block the form's success message.
5. **End-to-end test (mandatory before calling it done)** — one test per
   channel with a recognisable name ("Test — delete me"): a test call to the
   agent number, a test WhatsApp message that books, a test form submit.
   Each must appear in the panel within a minute, correctly scored, and a
   second contact from the same number must **merge** into the same lead
   (dedup check). Delete the test leads afterwards.

## Part D — What a client gets / does not get

- The client gets: panel login (their tenant only), real-time pipeline,
  A-score alerts to their phone/email.
- The client never gets: Firebase console access, another tenant's data,
  the intake secret, or admin rights. Membership changes are made by Rav
  Link from the console only (Part B, step 3).

## Known pitfalls (all hit or verified on day one)

- Wrong Google account in the console → verify before every session.
- **Browser form submissions silently missing from the CRM** → the intake
  endpoint must answer CORS preflights. The site form calls `siteIntake`
  cross-origin from the browser; if the function rejects the OPTIONS
  preflight (or omits `Access-Control-Allow-Origin`), the browser drops
  the POST without any visible error — the form itself still succeeds
  (its own email/API path works), so the failure is invisible everywhere
  except the CRM. API-level tests do NOT catch this (they send no
  preflight). Rule: `siteIntake` keeps `cors: true`, and every
  site-channel verification MUST include one real browser submission
  watched landing in the panel — an API replay plus an already-existing
  panel record is a false positive (hit exactly this way on 2026-12-23).
- Vercel serving the `master` branch → Production branch must be `main`,
  root directory `app`.
- ElevenLabs agent left unpublished → always Publish, then re-test by phone.
- Login works but panel is empty/broken → the `users/{uid}` membership doc
  is missing or its `tenantId` doesn't match the tenant slug.
- `app/.env` is git-ignored on purpose — a fresh clone needs the values
  re-entered from the Firebase console (Part A, step 4).
- Deploy zips with the **same filename** can collide in Cloud Shell (the
  earlier upload gets reused) → give every package a versioned name
  (ravlink-crm-deploy-v3.zip) and, after unzipping, VERIFY the contents
  before deploying (e.g. `wc -c functions/.env`, grep for a marker string
  from the new build). A deploy of the wrong package "succeeds" silently.
- The Cloud Shell copy is a scratch copy — fixes made there (e.g. a runtime
  bump) must be mirrored into the repo the same day, or the next deploy
  reverts them.
- `ELEVENLABS_WEBHOOK_SECRET` exists **only** in the Cloud Shell working
  copy's `functions/.env` (it was captured during the webhook recreation
  and never written anywhere else). A fresh package carries it EMPTY — so
  before any redeploy, preserve the current value from the shell copy, or
  the voice endpoint silently falls back to header auth and real
  ElevenLabs calls start failing with 401.
- Current Cloud Shell working copy (2026-12-24):
  `~/ravlink-crm-v7`, deployed for the siteIntake CORS fix (see the
  preflight pitfall above; verified with a real browser submission
  landing in the panel the same morning). The previous copy
  `~/ravlink-crm-v6` carried the source-content release (every lead's
  origin material — WhatsApp thread, form answers, email — stored on
  its activity and rendered in the panel; cross-channel dedup verified
  live). `ELEVENLABS_API_KEY` (key name "Rav Link CRM",
  ElevenAgents Read, created 2026-12-23 under the bugucam ElevenLabs
  account) exists ONLY in the shell copies' `functions/.env` — preserve
  the whole env before any redeploy. Env backups in the same Cloud
  Shell home: `~/preserved-v7.env` (current), `~/preserved-v6.env`,
  `~/preserved-v5.env`, `~/preserved.env`.
- ElevenLabs conversation-page URLs are DEAD (their
  /app/conversational-ai/conversations/<id> links land on a "Page not
  found" page — verified 2026-12-23). The CRM stores no transcript URL
  and renders transcripts natively; do not reintroduce ElevenLabs links.
- **Panel translation needs the Cloud Translation API enabled**
  (2026-12-24): the `translateContent` function (transcript / WhatsApp
  thread translation into the user's CRM language) calls
  `translate.googleapis.com` with the functions service account — there
  is no API key in `functions/.env`. A deploy that adds this function
  must also: (1) enable the Cloud Translation API in the `ravlink-crm`
  project, and (2) make sure the functions service account is allowed to
  use it (e.g. `roles/cloudtranslate.user`, or the project's default
  Editor grant). The deploy steps handle both; if the panel's translate
  button returns a 502, check API enablement and the service-account
  grant FIRST, before debugging code. The project id comes from the
  runtime (`GCLOUD_PROJECT`) — nothing to configure in the env file.
