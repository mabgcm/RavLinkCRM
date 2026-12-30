# Rav Link CRM — Data Model (Firestore)

Implements the target design in `~/workspace/ravlink-ai-agent/crm-plan.md` (§2.1 field set,
§2.2 pipeline, §2.4 dedup, §2.5 scoring). Multi-tenant from day one: Rav Link is tenant
`ravlink`; every client business gets its own tenant id later (McAze pilot next).

All timestamps are Firestore `Timestamp`s written with `serverTimestamp()` (Toronto time is a
display concern; storage is UTC). Money, payment data, SINs, health data and voiceprints are
**never** stored. Call recordings are links only. Call transcript text: originally links/ids
only, but by **owner decision on 2026-12-23** the cleaned transcript turns are now stored on
the call record (see `calls` below) so the panel can render conversations natively; calls
recorded before that change are fetched on demand via the `getTranscript` function.

---

## `tenants/{tenantId}`

One doc per business. Created in the console (or by an admin script), never by the web app.

| Field | Type | Notes |
|---|---|---|
| `name` | string | Business display name, e.g. `"Rav Link Inc."` |
| `sector` | string | Optional — the business's sector, collected by the setup wizard (display/intake context only) |
| `serviceAreas` | string[] | Controlled list used by the scoring gate, e.g. `["Toronto","Barrie","Vaughan", …]` |
| `services` | string[] | Controlled list of sellable service ids (see `app/src/lib/constants.js`) |
| `stages` | array | Optional — the tenant's custom pipeline columns `[{id, label}]`, edited from the panel's stage manager (Settings screen section; the same manager also opens from the pipeline board's ⚙ chip). Absent/empty → the built-in defaults. Panel members may update ONLY this field and `scoring` (firestore.rules) |
| `scoring` | map | Optional — the owner's lead-scoring overrides, edited from the panel's Lead scoring form (Settings screen section; the same form also opens as a dialog from the pipeline board). Shape + semantics in the Scoring gate section below. Absent → built-in defaults |
| `businessHours` | string | Optional — free-text working hours from the setup wizard, e.g. `"Mon–Fri 9:00–18:00"` (display only) |
| `notifySmsTo` | string (E.164) | Optional override; falls back to function env |
| `notifyEmailTo` | string | Optional override; falls back to function env |
| `notifyPrefs` | map | Optional — owner alert preferences from the setup wizard: `{ newLead: bool, nextStep: bool }`. `functions/lib/notify.js` (`notifyAllowed`) skips a kind only when it is explicitly `false`; absent = allowed |

Panel members may update the tenant doc's panel-managed field set —
`stages`, `scoring`, and the setup-wizard business fields (`name`,
`sector`, `serviceAreas`, `services`, `businessHours`, `notifySmsTo`,
`notifyEmailTo`, `notifyPrefs`) — and nothing else (firestore.rules).
All of these are gathered on the panel's Settings screen
(`app/src/components/SettingsView.jsx`: stage manager, business
profile, notifications, lead scoring sections).
| `createdAt` | timestamp | |

## `users/{uid}`

Firebase Auth uid → tenant membership. This doc is what `firestore.rules` checks.

| Field | Type | Notes |
|---|---|---|
| `tenantId` | string | The one tenant this user belongs to |
| `role` | string | `owner` \| `admin` \| `member` |
| `displayName` | string | e.g. `"Matt"`, `"Gizem"` |
| `email` | string | Same as the Auth account |
| `language` | string | Optional — the user's panel language: `"en"` \| `"tr"` \| `"es"` \| `"fr"` \| `"pt"` \| `"ar"` \| `"ru"` \| `"zh"` (dictionaries in `app/src/lib/i18nData.js`, exact key parity enforced by `app/test/i18n.test.js`). Absent → the panel asks once at first login (in-app dialog) and saves the choice here. This is the ONLY field a user may write on their own doc (firestore.rules: self-update with `affectedKeys` = `['language']` only); everything else on this doc is console-managed |

## `tenants/{tenantId}/leads/{leadId}`

The CRM record. One record per person per tenant, across all channels.

| Field | Type | Rule / notes |
|---|---|---|
| `name` | string | **Required** — a lead cannot be created without it |
| `businessName` | string | Business name (B2B); used as a dedup signal |
| `businessKey` | string | Normalized business name (lowercase, punctuation + Ltd/Inc/Corp suffixes stripped) — possible-duplicate matching |
| `phone` | string | Display form as provided |
| `phoneKey` | string | **Primary identity key** — E.164 normalized (`+1XXXXXXXXXX`); indexed for dedup |
| `email` | string | As provided |
| `emailKey` | string | **Secondary identity key** — trimmed, lowercased; indexed for dedup |
| `area` | string | City / service area, from the tenant's controlled list |
| `service` | string | Service id from the controlled list (no free text) |
| `source` | string | `voice` \| `whatsapp` \| `site` \| `email` \| `manual` \| `referral` |
| `sourceDetail` | string | Campaign / page / UTM / "how did you hear" answer |
| `summary` | string | Agent-written 2–3 sentence need summary |
| `timing` | string | `immediate` \| `1-3-months` \| `3-6-months` \| `6-plus-months` \| `exploring` \| `unknown` |
| `decisionMaker` | bool \| string | `true`, `false`, or `"access"` (has access to the decision-maker) |
| `budgetSignal` | string | `yes` \| `no` \| `range` \| `unknown` (signal only; the agent never quotes prices) |
| `inArea` | bool | Computed by the scoring gate |
| `urgency` | string | `normal` \| `soon` \| `urgent` |
| `score` | string | `A` \| `B` (C never reaches this collection) |
| `scoreReason` | string | **Mandatory** one line, e.g. `"A — Toronto · Website Design · 1–3 months · decision-maker"` |
| `stage` | string | See pipeline below |
| `appointmentAt` | timestamp \| null | Booked call/meeting time |
| `appointmentLink` | string | Calendar event link, if booked |
| `nextStep` | string | **Required on open leads** — no lead is ownerless |
| `nextStepAt` | timestamp \| null | When the next step is due (the edit form / stage prompt write noon UTC of the picked day; the detail panel's quick editor may write an exact Toronto wall-clock time; all day math is America/Toronto; dated next steps also render on the Calendar in every mode) |
| `nextStepNotifiedFor` | string \| null | Toronto `yyyy-mm-dd` the next-step day alert was sent for. The sweep stamps it only after a real send; the panel clears it (null) whenever the step text or date changes, so an edited step re-alerts |
| `owner` | string | `Matt` \| `Gizem` \| `Unassigned` |
| `consentBasis` | string | `reply` (implied — they contacted us) \| `express-marketing` \| `none` (CASL record) |
| `marketingConsent` | bool | CASL marketing consent |
| `marketingConsentAt` | timestamp \| null | When consent was given |
| `marketingConsentChannel` | string | Channel where consent was captured (`voice`, `whatsapp`, …) |
| `optOut` | bool | If true: no outreach. **On merge, opt-out always wins.** Setting it also forces `marketingConsent = false` |
| `transcriptUrl` | string | Link only — transcript text lives in the channel system |
| `recordingUrl` | string | Link only |
| `language` | string | `EN` \| `TR` |
| `lossReason` | string | Controlled list: `Price` \| `Timing` \| `Went with competitor` \| `Unreachable` \| `Not a fit` \| `No response` \| `Other` (required when stage = `lost`) |
| `createdAt` | timestamp | First contact — speed-to-lead is measured from here |
| `updatedAt` | timestamp | |
| `lastActivityAt` | timestamp | Drives the stale-lead routine (14 days untouched in early stages) |
| `stageSince` | timestamp | When the lead entered its current stage (set at intake + on every panel stage move). Drives the follow-up automation's per-stage clocks (`functions/lib/followups.js`). Older leads may lack it — the planner falls back to `lastActivityAt` → `updatedAt` → `createdAt` |
| `followupState` | map \| null | Follow-up automation progress: `{ sequence, step, lastStepAt }` — the last completed step of the active sequence (`no-response` \| `no-show` \| `proposal` \| `won-review`). A state belonging to another sequence is ignored (the lead changed stage; the new sequence starts at step 1) |
| `lastFollowupAt` | timestamp \| null | When the sweep last acted on this lead |

**Pipeline (`stage`):** `new` → `contacted` → `appointment` → `proposal` → `won` / `lost`,
plus `nurture` (timing off / undecided / B-score). Stage changes happen on an event
(appointment booked, proposal sent, reply received) or an owner decision — the agent
suggests, it does not advance stages on its own.

## `tenants/{tenantId}/leads/{leadId}/activities/{activityId}`

Append-only timeline per lead.

| Field | Type | Notes |
|---|---|---|
| `type` | string | `created` \| `call` \| `whatsapp` \| `site` \| `email` \| `note` \| `stage_change` \| `opt_out` \| `merge` \| `system` \| `followup` (automation sends/tasks; summaries follow the fixed templates `Follow-up sent: {sequence} step {n} (email).` / `Follow-up task created: {sequence} step {n}.`, pattern-translated by `summaryI18n.js`) |
| `summary` | string | What happened, 1–3 sentences |
| `channel` | string | Source channel of the interaction |
| `score` / `scoreReason` | string | Present on `created` and re-score events |
| `transcriptUrl` / `recordingUrl` | string | Links for this interaction, if any |
| `elevenLabsConversationId` | string | Voice activities only — matches the activity to its `calls` record (and its stored transcript) |
| `sourceContent` | map | **Optional** — the raw material the lead came from (owner requirement 2026-12-23: the panel must show every lead's origin). Cleaned by `functions/lib/source.js`: WhatsApp → `{ type: "whatsapp", turns: [{ role, text }] }`; website form → `{ type: "form", fields: [{ label, value }] }`; email → `{ type: "email", from, subject, date, body }`. The panel renders it behind a "View source" toggle on the activity |
| `actor` | string | `agent` \| `system` \| user display name |
| `createdAt` | timestamp | |

## `tenants/{tenantId}/calls/{callId}`

One doc per voice call handled by the AI receptionist.

| Field | Type | Notes |
|---|---|---|
| `leadId` | string | Lead the call was attached to (after dedup) |
| `elevenLabsConversationId` | string | Transcript/audio live in ElevenLabs under this id |
| `phoneKey` | string | Caller number, E.164 |
| `direction` | string | `inbound` |
| `durationSec` | number | From ElevenLabs metadata, when provided |
| `summary` | string | Post-call summary (ElevenLabs `transcript_summary`) |
| `transcriptUrl` / `recordingUrl` | string | Links only |
| `transcriptTurns` | array | **Optional** — cleaned transcript turns `[{ role: "agent"\|"user", text, secs }]` from the post-call webhook payload (max 300 turns, each text ≤ 4000 chars). Stored since 2026-12-23 by owner decision so the panel renders the conversation without leaving the CRM. Absent when the webhook carried no transcript |
| `createdAt` | timestamp | |

Calls recorded before transcripts were stored (no `transcriptTurns`) are served on demand by
the `getTranscript` Cloud Function: the panel calls it with the signed-in user's Firebase ID
token, the function checks `users/{uid}.tenantId`, verifies a `calls` doc with that
`elevenLabsConversationId` exists under the tenant (otherwise 404), then reads the
conversation from the ElevenLabs API (`ELEVENLABS_API_KEY`; when unset it returns
`501 { error: "not_configured" }` and the panel offers the ElevenLabs link instead).

Voice intake enrichment (2026-12-25): a post-call webhook payload can arrive with
`analysis.transcript_summary` but no usable `analysis.data_collection_results` (verified
on a real call — the lead was created "Unnamed" with name/business/email empty while the
conversation record held them all). When the mapped intake has name, businessName AND
email all empty and a conversation id is present, `elevenLabsWebhook` fetches the
conversation from the ElevenLabs API (`ELEVENLABS_API_KEY`) and fills ONLY the fields
the webhook left empty — webhook values always win, and any fetch failure leaves the
intake untouched. `decision_maker` is normalized to a boolean ("yes"/true → true,
"no"/false → false) in both the webhook mapping and the enrichment path.

## `tenants/{tenantId}/channelLogs/{logId}`

Where C-score contacts live. They **never** become leads.

| Field | Type | Notes |
|---|---|---|
| `source` | string | Channel the contact came in on |
| `score` | string | Always `"C"` |
| `scoreReason` | string | Why they were gated out (out of area, job seeker, spam…) |
| `name` / `phoneKey` / `emailKey` / `area` / `service` | string | Whatever was captured |
| `summary` | string | Short summary of the contact |
| `complaint` | bool | Complaint-flagged contacts are still owner-notified instantly |
| `rawRef` | string | Pointer to the raw record in the channel system (e.g. ElevenLabs conversation id) |
| `createdAt` | timestamp | |

## `tenants/{tenantId}/tasks/{taskId}`

Work items for the owner, shown on the panel's Today view. Created by the
follow-up sweep (`createdBy: "system"`) when a sequence step needs a human
(a call, a review request) and completed from the panel.

| Field | Type | Notes |
|---|---|---|
| `leadId` / `leadName` | string | The lead this task belongs to (name denormalized for list rendering) |
| `kind` | string | The sequence template key (`noresponse1`, `review-request`, …), or one of the sweep's standing kinds below |
| `title` | string | Fixed English template `` `Follow-up: {sequence} step {n}` `` — pattern-translated at render by `summaryI18n.js` |
| `dueAt` | timestamp | |
| `status` | string | `open` \| `done` |
| `createdBy` | string | `system` \| user display name |
| `createdAt` | timestamp | |
| `doneAt` / `doneBy` | timestamp / string | Set when completed from the panel |
| `link` | string | Optional — the meeting link on `appointment` tasks; the Today view renders it as a join link |
| `cancelled` | bool | Optional — set when the sweep closes an `appointment` task because the appointment was cleared |

Two standing task kinds are kept in sync by the follow-up sweep under
deterministic ids (one per lead, never duplicated):

- `next-step` — id `nextstep-{leadId}-{yyyy-mm-dd}` (Toronto day of
  `nextStepAt`): created on the day an open lead's next step falls due,
  titled `` `Next step: {text}` `` (or `Next step due` when the step has
  no text), `dueAt` = the stored `nextStepAt`.
- `appointment` — id `appt-{leadId}`: mirrors the lead's booked
  appointment (`appointmentAt` / `appointmentLink`); `dueAt` = the
  appointment time, `link` = the meeting link. Rescheduling updates the
  task in place (reopening it if it was completed); clearing the
  appointment closes the task with `cancelled: true`.

## `tenants/{tenantId}/backups/{YYYY-MM}`

Monthly dated export written by the `monthlyBackup` scheduled function
(1st of the month, 06:00 Toronto). Meta doc: `{ period, createdAt,
leadCount, callCount, parts }`; the CSV text lives in the `parts`
subcollection as docs `{leads|calls}-{i}` with `{ i, kind, text }`
(≈800 KB chunks, `functions/lib/exportCsv.js`). Re-running a period
rewrites its parts (idempotent). The same CSV builders power the panel's
one-click `exportLeads` download.

## `tenants/{tenantId}/settings/setup`

Panel setup-checklist state (feature pack 2026-12-25): `{ dismissed,
done: { stepId: true }, updatedAt }`. Auto-verified steps (business
profile, scoring, first lead) are derived from tenant data at render; the
map only carries the owner's manual confirmations and the dismissal.

The same doc carries the setup wizard's progress:
`wizard: { status: "in-progress" | "completed", step }`, written the
moment the wizard is opened and on every step transition (pure logic in
`app/src/lib/setupWizard.js`). No `wizard` key = the wizard has never
been opened — combined with a fresh (unconfigured) tenant doc, that is
the first-run auto-start trigger. The wizard's notification and stage
steps also set `done.notifications` / `done.stages` here.

## `tenants/{tenantId}/settings/calendar`

Calendar-sync settings for the ICS subscription feed: `{ token,
enabled }`. The panel's Calendar screen writes it (member-writable via
the generic tenant subcollection rule, like `settings/setup`); the
`calendarFeed` HTTPS function reads it with the Admin SDK. `token` is
the feed's only credential — calendar clients cannot send headers, so
the subscription URL carries it
(`GET /calendarFeed?tenant=<id>&token=<token>`); regenerating the
token retires every previously shared URL at once, and
`enabled: false` makes the feed answer 404 (a wrong/absent token is
401). The feed emits one VEVENT per lead with `appointmentAt` set
(stable UID `lead-<leadId>@crm.ravlink.ca`, fixed 30-minute duration,
meeting link as URL/LOCATION, panel deep link in the description);
won/lost leads keep their past appointments. Pure builder + access
gate: `functions/lib/calendarFeed.js`; panel helpers:
`app/src/lib/calendarSync.js` (also the lead detail's Google-template
link and single-event .ics download).

## `tenants/{tenantId}/settings/google` + `googleSecrets/{tenantId}`

Google Calendar connect (OAuth, direct push — the reliable alternative
to the ICS feed, whose add-by-URL deep link Google does not honour
consistently). `settings/google` is the PUBLIC status the functions
maintain and the panel reads: `{ connected, email, calendarId,
connectedAt, lastSyncAt, lastSyncError, lastSyncSummary }`. The OAuth
refresh token lives ONLY in the top-level `googleSecrets/{tenantId}`
doc (`{ refreshToken, email, calendarId, connectedAt }`, plus a
transient `pendingState` during the consent round-trip) — that
collection has no Firestore-rules match, so clients are denied by
default and only the Admin SDK can read it. Scope is
`calendar.app.created` (+ `openid email`): the CRM creates one
calendar named "Rav Link CRM" in the owner's Google account and
reconciles its events against leads with `appointmentAt` (same event
shape as the ICS feed; events carry `extendedProperties.private.leadId`
+ a content hash). Reconciliation runs on connect, from the panel's
"sync now" (`googleSyncNow`), and hourly inside `followupSweep`.
Disconnect deletes the secrets doc and flips `connected` off; the
created calendar stays in the owner's account. Endpoints:
`googleAuthUrl` / `googleOAuthCallback` / `googleSyncNow` /
`googleDisconnect`; logic: `functions/lib/googleCalendar.js`.

## Follow-up automation (`followupSweep`, plan §2.6)

Hourly scheduled sweep (America/Toronto; `FOLLOWUP_ENABLED=false` disables
it). The pure planner `functions/lib/followups.js` decides due steps from
stage + `stageSince` + `followupState`; templates are EN/TR
(`functions/lib/followupTemplates.js`, chosen by `lead.language`) and are
transactional follow-ups about the lead's own enquiry — CASL reply basis,
with sender identity + an unsubscribe line in every body. `optOut` blocks
everything; a step that would email a lead with no address becomes an
owner task instead. Won leads get tasks only (review request at +1 day,
reference request at +30 days). Sends go through Resend; when Resend is
not configured the step degrades to a task rather than failing.

The same sweep also runs, per lead (pure planners in
`functions/lib/nextStepDue.js` and `functions/lib/appointmentTask.js`):
the next-step day alert — when an open lead's `nextStepAt` falls on
today (Toronto) it creates the `next-step` task and sends the owner the
SMS + email reminder (lead language EN/TR, panel deep link, meeting
link when the lead has one), stamping `nextStepNotifiedFor` only after
a real send — and the appointment-task sync described under Tasks.

## Email channel

`emailIntake` runs the same intake pipeline with `source: "email"`; when
the caller posts only a raw email, `functions/lib/emailExtract.js`
extracts the intake fields with OpenAI (`OPENAI_API_KEY`, model
`OPENAI_MODEL` || `gpt-4o-mini`) and falls back to heuristics on any
failure — the channel never hard-depends on the AI call. `sendLeadEmail`
(ID-token auth, tenant membership enforced) sends from the panel's lead
detail via Resend and records the send as an `email` activity with the
message as its `sourceContent`.

## `tenants/{tenantId}/duplicateFlags/{flagId}`

Possible-duplicate queue (plan §2.4 rule 3): same normalized business name + same person name
but no phone/email match → **no auto-merge**; a human reviews.

| Field | Type | Notes |
|---|---|---|
| `leadIdA` / `leadIdB` | string | The two lead ids |
| `reason` | string | e.g. `"name+business match, no phone/email match"` |
| `status` | string | `open` \| `merged` \| `dismissed` |
| `createdAt` | timestamp | |

---

## Dedup rule (enforced in `functions/lib/intake.js` + the manual-entry form)

1. Normalize first: phone → E.164, email → lowercase, business name → suffix-stripped key.
2. Search `phoneKey`, then `emailKey`. A hit = same record: **no new lead**; the new
   interaction is appended as an activity (and a call record for voice).
3. Name + business-name match without a phone/email hit → create the lead, open a
   `duplicateFlags` entry for human review. Shared switchboard numbers and generic
   `info@` addresses are never a merge reason on their own.
4. Merge: the **richest** record (most filled fields) survives; gaps are filled from the
   other record; the earliest `createdAt` is kept; history (activities) is never deleted;
   **if either record has `optOut = true`, the merged record has `optOut = true`**
   (and marketing consent is forced off).

## Scoring gate (enforced in `functions/lib/scoring.js`)

| Score | Rule | Result |
|---|---|---|
| **A** | In-area + service matches the tenant's list + timing ≤ `aMaxMonths` + decision-maker (or has access) + complete contact info (name + phone + email or business) | Lead created · owner notified by SMS + email within seconds |
| **B** | Fits, but something is missing (timing far out, decision-maker unclear, info incomplete) | Lead created · nurture |
| **C** | Student · job seeker · vendor pitch · spam · no contact info at all — plus out-of-area / service-not-offered when the tenant's setting says reject | **Not a lead** — `channelLogs` entry with the reason |

Every score carries a mandatory one-line `scoreReason`; the rules are code, so any score can
be explained and the rules can be tuned (review monthly against A → Won conversion).

**Owner-configurable bar (2026-12-24).** The boss sets the quality bar from the panel's
Lead scoring dialog, in their own language; it is stored as the tenant doc's `scoring`
object and read by the intake gate on every contact:

| Field | Type | Default | Meaning |
|---|---|---|---|
| `aMaxMonths` | number (1–24) | `3` | An A lead must start within this many months; later timing is a B gap (`"timing beyond N months"` in the reason) |
| `aRequiresDecisionMaker` | bool | `true` | When on, a non-decision-maker cannot score A |
| `aRequiresCompleteContact` | bool | `true` | When on, incomplete contact info cannot score A |
| `outOfArea` | `"c"` \| `"b"` | `"c"` | `"c"` = out-of-area contacts are rejected to the channel log; `"b"` = they become B leads with an "out of service area" gap |
| `serviceNotOffered` | `"c"` \| `"b"` | `"c"` | Same choice for services the tenant does not offer |

The hard gates — spam, student, job seeker, vendor pitch, no usable contact info — are
**never** configurable and always score C. Malformed values in the stored object fall
back to the defaults (`scoringConfig` in `functions/lib/scoring.js`), so a hand-edited
tenant doc cannot break intake. Defaults reproduce the original fixed rules exactly.

## Panel translation (`translateContent` function)

The panel can translate a call transcript or WhatsApp thread into the signed-in user's
CRM language (owner request 2026-12-24). The `translateContent` Cloud Function takes a
Firebase ID token (same pattern as `getTranscript`), verifies the caller's
`users/{uid}.tenantId` membership (a `tenant` in the body that disagrees → 403), and
translates `{ texts, targetLang }` — one of `"en" | "tr" | "es" | "fr" | "pt" | "ar" | "ru" | "zh"` (the panel languages, enforced by `functions/lib/translate.js`) — through the Google Cloud Translation API
(v2 client, runtime project). Input is capped (max 100 texts × 4000 chars, cleaned by
`functions/lib/translate.js`); an upstream failure returns 502 and the panel shows a
friendly localized note. Translations are cached in panel component state only — the
stored turns are never modified, and text content is never logged.

## Stored English system strings (render-time localization)

Some stored strings are system text written in English and are localized by the panel
at render — the stored data is never rewritten (owner rule 2026-12-25: everything
user-visible follows the selected language):

- `leads.scoreReason` / activity `scoreReason` — composed by `functions/lib/scoring.js`
  from a fixed vocabulary; pattern-translated by `app/src/lib/reasonI18n.js`.
- Activity `summary` values that match the system templates — `` `Lead created from
  {source}.` ``, `` `New {source} interaction from an existing contact (dedup match).` ``
  (both `functions/lib/intake.js`), `` `Lead entered manually by {actor}.` ``,
  `` `Stage moved to {stageId}.` ``, `"Marked as opted out. No further outreach."`
  (all `app/src/lib/leads.js`) — pattern-translated by `app/src/lib/summaryI18n.js`.
  Any other summary (notes, agent-written call summaries) is content and passes through.
- `leads.nextStep` values equal to the intake defaults (`"Call back within 15 min
  (business hours)"`, `"First contact — same business day"`, `"First contact"`) —
  exact-match translated by `summaryI18n.translateNextStep`; user-typed next steps are
  data and pass through.

All three translators cover every panel language (en is the identity). Arabic (`ar`)
additionally sets `dir="rtl"` on the app root; see the `[dir="rtl"]` overrides in
`app/src/styles.css`.
