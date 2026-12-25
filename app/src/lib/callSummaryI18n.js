/**
 * Call-summary auto-translation predicates (owner rule 2026-12-25: when a
 * language is selected, EVERYTHING user-visible is in that language).
 *
 * An AI phone call's summary is generated content: ElevenLabs' post-call
 * analysis writes `analysis.transcript_summary` (English) and the intake
 * stores it verbatim as the call activity's `summary` and as the lead's
 * `summary` field (functions/index.js mapElevenLabs → functions/lib/
 * intake.js). It is not user data and not a fixed system string, so the
 * pattern translators (summaryI18n / reasonI18n) rightly pass it through —
 * instead the panel translates it at render through the translateContent
 * function (see AutoTranslatedText in LeadDetail.jsx). Stored data is
 * never modified; translations live in component state only.
 *
 * These predicates decide WHICH stored summaries are AI call summaries.
 * Everything else — user notes, WhatsApp/form/email source content, the
 * bot's own summaries — is deliberately excluded: source content has its
 * own manual translate toggle, and user data is never auto-translated.
 *
 * Plain module (no JSX, no imports) so it runs under `node --test`.
 */

/**
 * True when an activity belongs to a phone call. Signals, any of:
 *  - type "call" (written on a merged repeat call, intake.js);
 *  - an ElevenLabs conversation id on the activity (voice intakes,
 *    including the "created" activity of a voice-created lead);
 *  - channel "voice" (intake stamps channel = source on every activity).
 */
export function isCallActivity(activity) {
  if (!activity || typeof activity !== "object") return false;
  if (activity.type === "call") return true;
  if (activity.elevenLabsConversationId) return true;
  if (activity.channel === "voice") return true;
  return false;
}

function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * True when an activity's stored summary is an AI call summary that
 * should be auto-translated into the panel language: a call activity
 * with a non-empty summary, in any panel language other than English.
 * (System-pattern summaries are handled before this is consulted —
 * see SummaryBody in LeadDetail.jsx.)
 */
export function shouldAutoTranslateSummary(activity, lang) {
  if (!lang || lang === "en") return false;
  if (!isCallActivity(activity)) return false;
  return nonEmpty(activity.summary);
}

/**
 * True when a LEAD's `summary` field holds an AI call summary (the same
 * ElevenLabs text the intake stored on the lead). Signals, any of:
 *  - the lead's source is "voice" — its summary only ever comes from
 *    mapElevenLabs (a manual lead's summary is user-typed and its source
 *    is "manual", so it never matches);
 *  - the summary exactly equals one of the lead's stored call records'
 *    summaries (covers a lead created on another channel whose summary
 *    a later merged call supplied).
 */
export function shouldAutoTranslateLeadSummary(lead, calls, lang) {
  if (!lang || lang === "en") return false;
  if (!lead || !nonEmpty(lead.summary)) return false;
  if (lead.source === "voice") return true;
  if (Array.isArray(calls)) {
    return calls.some((c) => c && nonEmpty(c.summary) && c.summary === lead.summary);
  }
  return false;
}

export default shouldAutoTranslateSummary;
