/**
 * Public-survey responses (Barrie clinic access survey, live on
 * ravlink.ca/barrie-clinic-survey.html). The page posts to the CRM
 * siteIntake endpoint; anonymous answers carry no usable contact info,
 * so the intake C gate files them as channelLogs instead of leads
 * (functions/lib/intake.js). A survey response is therefore a
 * channelLog with source "site" whose name carries the respondent
 * prefix the page generates ("Survey respondent <code>").
 *
 * Pure helpers only — the Firestore subscription lives in lib/leads.js
 * (subscribeSurveyResponses) and the screen in components/SurveyView.jsx.
 */

export const SURVEY_NAME_PREFIX = "Survey respondent";

/** True when a channelLog doc is a public-survey response. */
export function isSurveyResponse(log) {
  if (!log || typeof log !== "object") return false;
  return (
    log.source === "site" &&
    typeof log.name === "string" &&
    log.name.startsWith(SURVEY_NAME_PREFIX)
  );
}

/** The respondent code the survey page generated ("A3F9K"), "" when absent. */
export function respondentCode(name) {
  if (typeof name !== "string" || !name.startsWith(SURVEY_NAME_PREFIX)) return "";
  return name.slice(SURVEY_NAME_PREFIX.length).trim();
}

/**
 * The stored form answers of a response: sourceContent.fields as
 * [{ label, value }] with string values, [] when the doc carries none.
 */
export function surveyFields(log) {
  const fields = log && log.sourceContent && log.sourceContent.fields;
  if (!Array.isArray(fields)) return [];
  return fields
    .filter((f) => f && typeof f.label === "string" && f.value != null && String(f.value) !== "")
    .map((f) => ({ label: f.label, value: String(f.value) }));
}

/** One answer by its stored label ("Callback", "Ease rating (1-5)"), "" when absent. */
export function fieldValue(log, label) {
  const hit = surveyFields(log).find((f) => f.label === label);
  return hit ? hit.value : "";
}

/**
 * Parse the numeric part of an ease-rating answer ("3", "1 - Very hard"
 * …). Only whole ratings 1–5 count; anything else → null.
 */
export function parseEaseRating(value) {
  if (value == null) return null;
  const m = String(value).match(/^\s*(\d)/);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 5 ? n : null;
}

/**
 * At-a-glance stats over a set of survey responses:
 * - total response count;
 * - callback: [{ value, count }] for the "Callback" field, most
 *   frequent first (ties broken by value so the order is stable);
 * - easeAvg / easeCount: mean of the parseable "Ease rating (1-5)"
 *   answers and how many answers went into it (easeAvg null when none).
 */
export function computeSurveyStats(responses) {
  const list = Array.isArray(responses) ? responses : [];
  const callbackCounts = new Map();
  let easeSum = 0;
  let easeCount = 0;
  for (const log of list) {
    const cb = fieldValue(log, "Callback");
    if (cb) callbackCounts.set(cb, (callbackCounts.get(cb) || 0) + 1);
    const ease = parseEaseRating(fieldValue(log, "Ease rating (1-5)"));
    if (ease != null) {
      easeSum += ease;
      easeCount += 1;
    }
  }
  const callback = [...callbackCounts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  return {
    total: list.length,
    callback,
    easeAvg: easeCount ? easeSum / easeCount : null,
    easeCount,
  };
}
