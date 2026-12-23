# Rav Link CRM

Rav Link's own CRM — built first for Rav Link Inc. (tenant #1), designed to be resold to clients
(McAze pilot next) as part of the AI receptionist / lead-system package.

**Principle (from the CRM plan):** only cleaned, qualified leads enter the CRM. Everything else
stays in the channel logs with a reason. No full transcript text is stored in the CRM — links only.
No payment data, SINs, health data or voiceprints are ever stored.

## Architecture

```
ravlink-crm/
├── app/          React + Vite web app (responsive PWA) — pipeline board, lead list,
│                 lead detail, manual lead entry. Firebase Auth (email/password).
├── functions/    Cloud Functions for Firebase (Node 20)
│                 • elevenLabsWebhook  — post-call intake from ElevenLabs
│                 • whatsappIntake     — intake from the WhatsApp bot
│                 Both share one gate: normalize → score (A/B/C) → dedup → write.
│                 A-score (or complaint-flagged) leads trigger SMS (Twilio) + email
│                 (Resend) notifications to the owner.
├── firestore.rules   Tenant isolation: a signed-in user only sees their own tenant.
├── DATA_MODEL.md     Full Firestore schema, field rules, dedup + scoring rules.
└── firebase.json / .firebaserc
```

- **Backend:** Firebase — Firestore (data), Firebase Auth (users), Cloud Functions (intake).
- **Multi-tenant from day one:** every business is a tenant under `tenants/{tenantId}/…`;
  Rav Link is `ravlink`. A user belongs to exactly one tenant (`users/{uid}.tenantId`).
- **Scoring gate:** A = in-area + service match + timing ≤ 3 months + decision-maker +
  complete contact info → CRM + instant notification. B = fits but something is missing →
  CRM, nurture. C = out-of-area / not a service we sell / student / job seeker / vendor
  pitch / spam → **never enters `leads`**; written to `channelLogs` with the reason.
- **Dedup:** phone (E.164) is the primary identity key, email the secondary. Before any
  create, both are searched. On merge the richest record survives, history is kept, and
  **opt-out always wins**.

## Setup (when the Firebase project exists)

The Firebase project does **not** exist yet. All config values in this repo are placeholders.

1. **Create the project** — https://console.firebase.google.com → Add project (e.g. `ravlink-crm`).
2. **Firestore** — Build → Firestore Database → Create database (production mode).
   Data location: `northamerica-northeast1` (Montreal) keeps data in Canada.
3. **Auth** — Build → Authentication → enable **Email/Password**.
4. **Functions** — Build → Functions → get started. ⚠️ **Plan note:** Cloud Functions need the
   **Blaze (pay-as-you-go) plan** for outbound network calls — the Twilio SMS and Resend email
   calls in `functions/` will not work on the Spark plan. Firestore/Auth/Hosting themselves
   are fine on Spark, but intake notifications require Blaze.
5. **Web app config** — Project settings → "Your apps" → Web app → copy the config into
   `app/.env` (see `app/.env.example` for the variable names).
6. **CLI** — `npm install -g firebase-tools`, `firebase login`, then in this folder set the
   project id in `.firebaserc`.
7. **Seed tenant #1 + first user** (Firestore console):
   - Create doc `tenants/ravlink` — fields: `name: "Rav Link Inc."`, plus `serviceAreas`
     and `services` arrays (see DATA_MODEL.md for the expected values).
   - Create the owner in Auth (Users → Add user, email + password).
   - Create doc `users/{that user's UID}`: `{ tenantId: "ravlink", role: "owner",
     displayName: "Matt", email: "…" }`.
8. **Deploy:**
   ```bash
   cd app && npm install && npm run build && cd ..
   cd functions && npm install && cd ..
   firebase deploy --only firestore:rules,functions,hosting
   ```
9. **Function secrets** — create `functions/.env` (git-ignored) from `functions/.env.example`:
   `INTAKE_SECRET` (shared secret the webhooks must send as header `x-intake-secret`),
   Twilio + Resend keys and the owner's notification number/email. Until those are set,
   notifications are skipped gracefully and intake still works.

## Local development (emulator)

```bash
cd app && npm install
cd ../functions && npm install && cd ..
firebase emulators:start        # Auth 9099 · Firestore 8080 · Functions 5001 · Hosting 5000
cd app && npm run dev           # Vite dev server on 5173
```

To point the app at the emulators instead of production, set `VITE_USE_EMULATOR=true` in
`app/.env` (handled in `app/src/firebase-config.js`).

## Webhook endpoints (after deploy)

```
POST https://northamerica-northeast2-<project>.cloudfunctions.net/elevenLabsWebhook?tenant=ravlink
POST https://northamerica-northeast2-<project>.cloudfunctions.net/whatsappIntake?tenant=ravlink
Header: x-intake-secret: <INTAKE_SECRET>
```

- ElevenLabs: set as the agent's post-call webhook. The function reads the caller number from
  `metadata.phone_call.external_number`, the summary from `analysis.transcript_summary`,
  collected fields from `analysis.data_collection_results`, and stores the conversation id
  (transcript itself stays in ElevenLabs — CRM keeps the id + link only).
- WhatsApp bot: POST a flat JSON body — `{ name, businessName, phone, email, area, service,
  timing, decisionMaker, budgetSignal, summary, language, marketingConsent, transcriptUrl }`.

## Tests

```bash
cd functions && npm test    # node --test — scoring, normalization, dedup/merge rules
```

## Status

Code complete for the V1 MVP scope. Nothing is deployed; no Firebase project exists yet.
See `BUILD_REPORT.md` for exactly what is blocked on project creation.
