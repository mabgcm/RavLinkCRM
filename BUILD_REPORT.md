# Rav Link CRM V1 — Build Report

**Date:** 2026-12-22 · **Location:** `~/workspace/ravlink-crm/` · **Git:** initialized, initial commit `ec03a65` on `main` (no remote — GitHub repo comes later).
**Status:** Code complete for the MVP scope. **Nothing is deployed. No Firebase project exists yet; no live Firebase was touched.** All config values are placeholders.

Design source: `~/workspace/ravlink-ai-agent/crm-plan.md` (target design §2 + 2026-12-22 addendum: own CRM, web-first, Firebase).

## What was built

### Web app (`app/` — React 18 + Vite 5, Firebase JS SDK v11)
- Email/password login (Firebase Auth); membership doc (`users/{uid}`) resolves the user's tenant; unlinked accounts get an explanation screen, not a crash.
- **Pipeline board** — one column per plan stage (New, Contacted, Appointment Booked, Proposal Sent, Won, Lost, Nurture); lead cards show name, business, service, score badge (A green / B amber), source, area, lead age, opt-out tag; stage moved via a per-card select.
- **Lead list** — table view of the same real-time data; **search by name, business or phone** in the top bar filters both views.
- **Lead detail** — slide-over panel: full plan field set, score + mandatory reason, consent block (basis, CASL marketing consent with time/channel, opt-out state), owner/next-step editing, loss-reason picker when Lost, appointment + transcript/recording links, **activity timeline** (real-time), add-note, **mark opt-out** (with confirm; forces marketing consent off).
- **Add-lead form** — manual entry with the same validation as the plan (name required, ≥1 contact channel, score reason required) and the **same dedup check as the server**: phone then email; a duplicate blocks creation and offers to open the existing lead.
- **Real-time everywhere** — Firestore `onSnapshot` listeners for leads and activities.
- **PWA** — `manifest.webmanifest` (navy `#101A33` theme), generated 192/512 icons, service worker (app-shell cache; Firebase traffic never intercepted), responsive layout (board columns become swipe-wide on phones, detail/form grids collapse).
- Brand: navy `#101A33` top bar, purple `#5A2BE7` accents, light `#F6F7FB` UI.

### Cloud Functions (`functions/` — Node 20, firebase-functions v5 gen2, region `northamerica-northeast2`)
- `elevenLabsWebhook` — POST, shared-secret header (`x-intake-secret`). Parses the ElevenLabs post-call payload (caller from `metadata.phone_call.external_number`, summary from `analysis.transcript_summary`, collected fields from `analysis.data_collection_results` incl. `{value}` unwrapping); also accepts flat test payloads. Stores the conversation id + dashboard link — **never transcript text**.
- `whatsappIntake` — POST, same secret, flat JSON from the WhatsApp bot.
- **Shared pipeline** (`lib/intake.js`): tenant config (service areas/services from the tenant doc, Rav Link defaults otherwise) → normalize → **scoring gate** (`lib/scoring.js`, plan §2.5: A/B into CRM, C into `channelLogs` with reason; complaints notify the owner even when C) → **dedup** (`lib/dedup.js`: phone → email search before create; merge = richest record survives, earliest createdAt, stage never moves back, **opt-out always wins**; name+business-only matches open a `duplicateFlags` entry for a human) → lead + activity writes, call records for voice, **A-score owner notification**.
- **Notifications** (`lib/notify.js`) — Twilio SMS + Resend email over plain HTTPS, content follows plan §2.3 (act-without-opening-the-CRM). Fully env-driven; **skips gracefully when unset** (verified in logs during the smoke test).
- `health` — GET liveness endpoint.

### Data + rules
- `DATA_MODEL.md` — tenants, users, leads (full §2.1 field set incl. `phoneKey`/`emailKey` identity keys, consent/opt-out fields), activities, calls, channelLogs, duplicateFlags; dedup + scoring rules restated.
- `firestore.rules` — tenant isolation: a user reads/writes only their own tenant's subtree (checked against `users/{uid}.tenantId`); membership and tenant docs are console/admin-only writes.
- `firebase.json` (hosting → `app/dist`, functions, emulator ports), `.firebaserc` (placeholder project id), `.gitignore`, `app/.env.example`, `functions/.env.example`.

## File tree

```
ravlink-crm/
├── README.md · DATA_MODEL.md · BUILD_REPORT.md
├── firebase.json · .firebaserc · .gitignore · firestore.rules
├── app/
│   ├── package.json · vite.config.js · index.html · .env.example
│   ├── public/ manifest.webmanifest · sw.js · icons/icon-192.png · icons/icon-512.png
│   └── src/
│       ├── main.jsx · App.jsx · styles.css · firebase-config.js
│       ├── lib/ constants.js · normalize.js · leads.js
│       └── components/ Login.jsx · PipelineBoard.jsx · LeadList.jsx · LeadDetail.jsx · LeadForm.jsx
└── functions/
    ├── package.json · .env.example · index.js
    ├── lib/ normalize.js · scoring.js · dedup.js · intake.js · notify.js
    └── test/ scoring.test.js
```

## Verification actually performed (local only)

| Check | Result |
|---|---|
| `node --check` on all functions JS | Pass (7 files) |
| `npm install` in `functions/` and `app/` | Pass (deps resolve; lockfiles written) |
| `npm test` in `functions/` | **14/14 pass** — normalization, A/B/C scoring cases, dedup match, possible-duplicate, merge with opt-out-wins |
| `functions/index.js` loads, exports present | Pass — `elevenLabsWebhook, whatsappIntake, health` |
| Intake pipeline smoke test (in-memory Firestore stub, throwaway script, deleted after) | Pass — A-lead created via WhatsApp path; voice re-contact merged into the same lead with a call record + 2 activities; out-of-area contact went to `channelLogs` only; opt-out survived a later merge; notifications skipped gracefully with env unset |
| `npm run build` in `app/` (Vite production build) | Pass — `dist/` produced with manifest, service worker and icons (chunk-size warning only: Firebase SDK bundle, expected) |

Not verified (impossible without a project): live Auth/Firestore behaviour, security-rules enforcement in the emulator or production, real webhook delivery from ElevenLabs/Twilio, real SMS/email sends.

## Run locally with the emulator (once Firebase CLI is available)

```bash
cd ~/workspace/ravlink-crm
firebase emulators:start          # Auth 9099 · Firestore 8080 · Functions 5001 · Hosting 5000
cd app && npm run dev             # Vite on 5173; set VITE_USE_EMULATOR=true in app/.env
cd ../functions && npm test       # unit tests (no emulator needed)
```

## Blocked on Firebase project creation — exactly what remains

1. **Create the Firebase project** (Matt's Google account) and set the real id in `.firebaserc`.
2. **Enable** Firestore (suggested location `northamerica-northeast1`, Montreal), Auth → Email/Password, and Functions. **Upgrade to Blaze** — required for the functions' outbound Twilio/Resend calls; without it intake still writes leads but notifications cannot leave Google's network.
3. **Paste the web config** into `app/.env` (from `app/.env.example`).
4. **Seed tenant #1 + owner:** create `tenants/ravlink` (name, serviceAreas, services), create the owner in Auth, create `users/{uid}` with `tenantId: "ravlink"`. Steps are in README → Setup.
5. **Create `functions/.env`** from `functions/.env.example`: `INTAKE_SECRET`, Twilio keys, Resend key, owner notification number/email.
6. **Deploy:** `firebase deploy --only firestore:rules,functions,hosting`, then point the ElevenLabs agent's post-call webhook and the WhatsApp bot at the deployed URLs (README has the shapes).
7. **Then, separately (not part of this build):** GitHub repo creation/push (per Matt's rule, new projects go on mabgcm), and the Capacitor packaging for iOS/iPadOS/macOS after the web MVP proves out.
