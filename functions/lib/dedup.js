"use strict";

/**
 * Dedup + merge — CRM plan §2.4.
 *
 * 1. Phone exact match  -> same record.
 * 2. Email exact match  -> same record.
 * 3. Name + business match (no phone/email hit) -> possible duplicate,
 *    flagged for a human; never auto-merged.
 * 4. Merge: the richest record survives, gaps are filled from the other,
 *    the earliest createdAt is kept, and OPT-OUT ALWAYS WINS.
 */

const RICHNESS_FIELDS = [
  "name", "businessName", "phone", "phoneKey", "email", "emailKey", "area",
  "service", "summary", "sourceDetail", "appointmentAt", "appointmentLink",
  "transcriptUrl", "recordingUrl", "nextStep",
];

function richness(lead) {
  return RICHNESS_FIELDS.reduce((n, f) => (lead && lead[f] ? n + 1 : n), 0);
}

/** Find an exact duplicate of `keys` inside `candidates` (array of lead docs). */
function findExactDuplicate(candidates, keys) {
  if (!candidates || !candidates.length) return null;
  if (keys.phoneKey) {
    const hit = candidates.find((c) => c.phoneKey && c.phoneKey === keys.phoneKey);
    if (hit) return { lead: hit, matchType: "phone" };
  }
  if (keys.emailKey) {
    const hit = candidates.find((c) => c.emailKey && c.emailKey === keys.emailKey);
    if (hit) return { lead: hit, matchType: "email" };
  }
  return null;
}

/**
 * Possible-duplicate test (rule 3): same normalized business key AND same
 * normalized full name, but no shared phone/email. Returns boolean.
 */
function isPossibleDuplicate(a, b) {
  if (!a || !b) return false;
  if (!a.businessKey || !b.businessKey || a.businessKey !== b.businessKey) return false;
  const an = (a.nameKey || "").trim();
  const bn = (b.nameKey || "").trim();
  return Boolean(an && bn && an === bn);
}

const STAGE_RANK = {
  new: 0,
  contacted: 1,
  nurture: 1,
  appointment: 2,
  proposal: 3,
  lost: 4,
  won: 5,
};

const SCORE_RANK = { A: 3, B: 2, C: 1 };

function toMillis(v) {
  if (v == null) return null;
  if (typeof v === "number") return v;
  if (v instanceof Date) return v.getTime();
  if (typeof v === "string") {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  if (typeof v.toMillis === "function") return v.toMillis(); // Firestore Timestamp
  return null;
}

/**
 * Merge `incoming` into `existing`. Pure: works on plain field objects and
 * returns the merged field set (timestamps are the caller's job, except
 * createdAt which is resolved here when both sides carry a comparable value).
 */
function mergeLeads(existing, incoming) {
  const existingRicher = richness(existing) >= richness(incoming);
  const base = { ...(existingRicher ? existing : incoming) };
  const other = existingRicher ? incoming : existing;
  // Fill gaps in the richer record from the other one.
  for (const [k, v] of Object.entries(other)) {
    if (base[k] === undefined || base[k] === null || base[k] === "") {
      if (v !== undefined && v !== null && v !== "") base[k] = v;
    }
  }

  // Earliest createdAt wins.
  const ea = toMillis(existing.createdAt);
  const ia = toMillis(incoming.createdAt);
  if (ea !== null && ia !== null) base.createdAt = ea <= ia ? existing.createdAt : incoming.createdAt;
  else if (existing.createdAt != null) base.createdAt = existing.createdAt;
  else if (incoming.createdAt != null) base.createdAt = incoming.createdAt;

  // Appointment: an incoming record that carries a booking replaces the
  // existing one — the bot just booked (or moved) the meeting, and the
  // old slot must not survive. The link travels WITH the appointment:
  // the incoming link wins even when empty, so a stale meeting link
  // never outlives the booking it belonged to. An incoming record
  // WITHOUT an appointment leaves the existing booking untouched.
  if (incoming.appointmentAt != null && incoming.appointmentAt !== "") {
    base.appointmentAt = incoming.appointmentAt;
    base.appointmentLink = incoming.appointmentLink || "";
  }

  // Stage: keep the further-along stage, never move a lead backwards.
  const es = STAGE_RANK[existing.stage] ?? 0;
  const is = STAGE_RANK[incoming.stage] ?? 0;
  base.stage = es >= is ? existing.stage || "new" : incoming.stage;

  // Score: keep the stronger score, with its reason.
  const esc = SCORE_RANK[existing.score] ?? 0;
  const isc = SCORE_RANK[incoming.score] ?? 0;
  if (isc > esc) {
    base.score = incoming.score;
    base.scoreReason = incoming.scoreReason;
  } else {
    base.score = existing.score;
    base.scoreReason = existing.scoreReason;
  }

  // Opt-out ALWAYS wins; an opted-out record can never carry marketing consent.
  base.optOut = Boolean(existing.optOut || incoming.optOut);
  if (base.optOut) {
    base.marketingConsent = false;
  } else if (base.marketingConsent === undefined) {
    base.marketingConsent = Boolean(existing.marketingConsent || incoming.marketingConsent);
  }

  return base;
}

module.exports = { findExactDuplicate, isPossibleDuplicate, mergeLeads, richness };
