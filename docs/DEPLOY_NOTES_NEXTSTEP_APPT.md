# Deploy notes — next-step dates + appointment tasks + setup wizard

Branch: `redesign-relate` (on top of the Relate reskin + lead editing).
Merge to `main` only after the v11 deploy is finished, then deploy in
this order from Matt's Mac Cloud Shell (account ma.bugucam), env
preserved first as always — these changes add NO new env values and NO
new secrets.

## 1. Firestore rules (REQUIRED for the setup wizard)

`firestore.rules` changed: tenant members may now update the
setup-wizard business fields on their own tenant doc (`name`, `sector`,
`serviceAreas`, `services`, `businessHours`, `notifySmsTo`,
`notifyEmailTo`, `notifyPrefs`) in addition to `stages` / `scoring`.
Without this deploy the wizard's profile / services / notifications
steps fail with permission errors (its scoring and stages steps already
work under the old rules).

```
firebase deploy --only firestore:rules
```

## 2. Functions redeploy

Files changed under `functions/`:

- `index.js` — `followupSweep` gained two per-lead blocks (next-step
  day alert + appointment-task sync), each in its own try/catch.
- `lib/nextStepDue.js` — NEW (Toronto day math + alert planner).
- `lib/appointmentTask.js` — NEW (appointment → task sync planner).
- `lib/notify.js` — email subject override, `notifyNextStepDue`,
  `notifyAllowed` (tenant `notifyPrefs` gate on owner alerts).

```
firebase deploy --only functions
```

No config changes: the sweep reuses the existing `followupSweep`
schedule, the Twilio/Resend env from the v11 deploy, and the tenant
`notifySmsTo` / `notifyEmailTo` overrides.

## 3. Panel rebuild + hosting deploy

App changes (next-step prompt on stage moves, Today join links +
approaching highlight, setup wizard, i18n in all 8 languages):

```
cd app && npm run build
firebase deploy --only hosting
```

## Post-deploy smoke checks

1. Move a test lead to another stage → the next-step prompt appears;
   save with a date of TODAY → within the hour the sweep creates the
   `next-step` task on Today and the owner SMS/email arrives once.
2. Book an appointment with a link on a test lead → the `appt-…` task
   appears on Today with a working join link; clear the appointment →
   the task closes as cancelled.
3. Open the panel as a FRESH tenant (bare console-created doc) → the
   setup wizard auto-starts in the sign-in language; close it mid-way
   → the strip offers resume; finish it → strip hides, tenant doc
   carries the collected settings.
