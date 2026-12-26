"use strict";

/**
 * Follow-up planner — CRM plan §2.6. PURE: no Firestore, no sending.
 * Given a lead, its recent activities and "now", it returns the next
 * due follow-up actions (at most one step per call) so the sweep in
 * index.js can apply them and a unit test can pin every rule.
 *
 * Returned item: { sequence, step, action: "email" | "task", templateKey }
 * A step that is "email + task" in the plan returns TWO items with the
 * same sequence/step (one per action).
 *
 * Step progress lives on the lead as:
 *   followupState: { sequence, step, lastStepAt }
 * where `step` is the LAST COMPLETED step of `sequence`. If the stored
 * state names a DIFFERENT sequence, it is ignored for this sequence —
 * the lead has moved stage, so the new sequence starts fresh from
 * step 1 (its due times are anchored to the new stage, see below).
 * State never rewinds: a completed step is never planned again.
 *
 * Anchors:
 *   no-response / proposal / won-review -> stageSince
 *     (fallback when stageSince is absent:
 *      lastActivityAt -> updatedAt -> createdAt)
 *   no-show -> appointmentAt
 *
 * Consent / closure rules:
 *   - optOut leads get nothing, ever.
 *   - lost leads get nothing.
 *   - won leads get ONLY the won-review task sequence (won is handled
 *     separately from the other closed stage, lost).
 *   - An email step on a lead with no email address becomes a "task"
 *     (a phone follow-up task) instead of being dropped.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

// Activity types that count as an interaction FROM the lead. Our own
// outbound/system activities (followup, note, stage_change, created…)
// deliberately do not count.
const INTERACTION_TYPES = new Set(["voice", "whatsapp", "site", "email", "call"]);

function toMillis(v) {
  if (v == null) return null;
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (v instanceof Date) return v.getTime();
  if (typeof v === "string") {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  if (typeof v.toMillis === "function") return v.toMillis(); // Firestore Timestamp
  if (typeof v.toDate === "function") return v.toDate().getTime();
  if (typeof v.seconds === "number") return v.seconds * 1000;
  if (typeof v._seconds === "number") return v._seconds * 1000;
  return null;
}

function stageSinceMs(lead) {
  return (
    toMillis(lead.stageSince) ??
    toMillis(lead.lastActivityAt) ??
    toMillis(lead.updatedAt) ??
    toMillis(lead.createdAt)
  );
}

/** Steps already completed for THIS sequence (0 when state is for another). */
function completedStep(lead, sequence) {
  const state = lead.followupState;
  if (!state || typeof state !== "object") return 0;
  if (state.sequence !== sequence) return 0; // different sequence -> fresh start
  const step = Number(state.step);
  return Number.isFinite(step) && step > 0 ? Math.floor(step) : 0;
}

/**
 * Build the items for the next step of a sequence, if it is due.
 * @param {object} args { lead, sequence, dueTimes: number[] (ms epoch per
 *   step, index 0 = step 1), kinds: Array<"email"|"task"|"both">,
 *   templateKeys: string[] }
 */
function nextStepItems({ lead, sequence, dueTimes, kinds, templateKeys, nowMs }) {
  const done = completedStep(lead, sequence);
  const step = done + 1;
  if (step > dueTimes.length) return [];
  const due = dueTimes[step - 1];
  if (due == null || nowMs < due) return [];

  const kind = kinds[step - 1];
  const templateKey = templateKeys[step - 1];
  const items = [];
  if (kind === "email" || kind === "both") {
    // No email address: the email step becomes a phone follow-up task
    // rather than vanishing — the lead still gets followed up.
    items.push({
      sequence,
      step,
      action: lead.email ? "email" : "task",
      templateKey,
    });
  }
  if (kind === "task" || kind === "both") {
    // For a "both" step with no email, the converted email item above
    // already IS the task — do not create a duplicate task.
    const alreadyTask = items.some((i) => i.action === "task");
    if (!alreadyTask) items.push({ sequence, step, action: "task", templateKey });
  }
  return items;
}

function hasInteractionAfter(activities, sinceMs) {
  if (!Array.isArray(activities)) return false;
  for (const a of activities) {
    if (!a || !INTERACTION_TYPES.has(a.type)) continue;
    const at = toMillis(a.createdAt);
    // An interaction with no usable timestamp is treated as an
    // interaction (conservative: never chase someone who replied).
    if (at == null || at > sinceMs) return true;
  }
  return false;
}

/**
 * @param {object} lead plain lead fields (stage, optOut, email,
 *   stageSince/lastActivityAt/updatedAt/createdAt, appointmentAt,
 *   followupState)
 * @param {Array} activities recent activities for the lead
 * @param {Date|number|string|object} now
 * @returns {Array<{sequence: string, step: number, action: string, templateKey: string}>}
 */
function planFollowups(lead, activities, now) {
  if (!lead || typeof lead !== "object") return [];
  if (lead.optOut) return [];
  if (lead.stage === "lost") return [];

  const nowMs = toMillis(now) ?? Date.now();
  const since = stageSinceMs(lead);

  // ---- Won: review / reference tasks only (separate from "closed"). ------
  if (lead.stage === "won") {
    if (since == null) return [];
    return nextStepItems({
      lead,
      sequence: "won-review",
      dueTimes: [since + 1 * DAY_MS, since + 30 * DAY_MS],
      kinds: ["task", "task"],
      templateKeys: ["review-request", "reference-request"],
      nowMs,
    });
  }

  // ---- No-response: contacted, and the lead never replied. ----------------
  if (lead.stage === "contacted") {
    if (since == null) return [];
    if (hasInteractionAfter(activities, since)) return [];
    return nextStepItems({
      lead,
      sequence: "no-response",
      dueTimes: [since + 1 * DAY_MS, since + 3 * DAY_MS, since + 7 * DAY_MS],
      kinds: ["email", "email", "email"],
      templateKeys: ["noresponse1", "noresponse2", "noresponse3"],
      nowMs,
    });
  }

  // ---- No-show: appointment time passed without a show. -------------------
  if (lead.stage === "appointment") {
    const appt = toMillis(lead.appointmentAt);
    if (appt == null) return [];
    return nextStepItems({
      lead,
      sequence: "no-show",
      dueTimes: [appt + 1 * HOUR_MS, appt + 24 * HOUR_MS],
      kinds: ["both", "both"],
      templateKeys: ["noshow1", "noshow2"],
      nowMs,
    });
  }

  // ---- Proposal sent, then silence. ---------------------------------------
  if (lead.stage === "proposal") {
    if (since == null) return [];
    return nextStepItems({
      lead,
      sequence: "proposal",
      dueTimes: [since + 2 * DAY_MS, since + 5 * DAY_MS, since + 10 * DAY_MS],
      kinds: ["email", "email", "both"],
      templateKeys: ["proposal1", "proposal2", "proposal3"],
      nowMs,
    });
  }

  // new / nurture / anything else: no sequence in plan §2.6.
  return [];
}

module.exports = { planFollowups, toMillis, stageSinceMs };
