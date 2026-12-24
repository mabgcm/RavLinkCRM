"use strict";

const { looseKey } = require("./normalize");

/**
 * Scoring gate — CRM plan §2.5.
 *
 * A: in-area + service match + timing <= aMaxMonths + decision-maker (or access)
 *    + complete contact info            -> CRM lead + instant owner notification
 * B: fits but something is missing      -> CRM lead, nurture
 * C: student / job seeker / vendor pitch / spam / no contact info at all
 *    -> NOT a lead; channel log with reason (these hard gates NEVER change)
 *
 * The A-bar and the out-of-area / service-not-offered handling are
 * owner-configurable per tenant (tenant doc `scoring` object — the boss
 * sets the quality bar from the panel's Lead scoring dialog):
 *
 *   scoring = {
 *     aMaxMonths: number (default 3)        — A lead must start within N months
 *     aRequiresDecisionMaker: bool (default true)
 *     aRequiresCompleteContact: bool (default true)
 *     outOfArea: "c" | "b" (default "c")    — reject to log, or keep as B lead
 *     serviceNotOffered: "c" | "b" (default "c")
 *   }
 *
 * Defaults reproduce the original fixed rules exactly.
 *
 * Every score returns a mandatory one-line reason so any decision can be
 * explained and audited later.
 */

const TIMING_MONTHS = {
  immediate: 0.5,
  immediately: 0.5,
  asap: 0.5,
  "right away": 0.5,
  "this-month": 0.5,
  "this month": 0.5,
  "within a month": 0.5,
  "next month": 1,
  "1-3-months": 2,
  "1-3 months": 2,
  "few months": 3,
  "3-6-months": 4.5,
  "3-6 months": 4.5,
  "6-plus-months": 8,
  "6+ months": 8,
  "6+-months": 8,
  exploring: 9,
  "just exploring": 9,
  unknown: null,
  "not sure": null,
};

function timingToMonths(timing) {
  if (typeof timing === "number" && Number.isFinite(timing)) return timing;
  if (timing == null) return null;
  const key = looseKey(timing);
  return Object.prototype.hasOwnProperty.call(TIMING_MONTHS, key)
    ? TIMING_MONTHS[key]
    : null;
}

function isDecisionMaker(value) {
  return value === true || value === "access" || looseKey(value) === "yes";
}

const SCORING_DEFAULTS = {
  aMaxMonths: 3,
  aRequiresDecisionMaker: true,
  aRequiresCompleteContact: true,
  outOfArea: "c",
  serviceNotOffered: "c",
};

/**
 * Merge a tenant's stored `scoring` object over the defaults, dropping
 * anything malformed (wrong type / out of range) back to the default so a
 * hand-edited tenant doc can never break intake.
 */
function scoringConfig(config) {
  const raw = (config && config.scoring) || {};
  const out = { ...SCORING_DEFAULTS };
  if (typeof raw.aMaxMonths === "number" && Number.isFinite(raw.aMaxMonths)) {
    const months = Math.round(raw.aMaxMonths);
    if (months >= 1 && months <= 24) out.aMaxMonths = months;
  }
  if (typeof raw.aRequiresDecisionMaker === "boolean") {
    out.aRequiresDecisionMaker = raw.aRequiresDecisionMaker;
  }
  if (typeof raw.aRequiresCompleteContact === "boolean") {
    out.aRequiresCompleteContact = raw.aRequiresCompleteContact;
  }
  if (raw.outOfArea === "b" || raw.outOfArea === "c") out.outOfArea = raw.outOfArea;
  if (raw.serviceNotOffered === "b" || raw.serviceNotOffered === "c") {
    out.serviceNotOffered = raw.serviceNotOffered;
  }
  return out;
}

/**
 * @param {object} input normalized intake fields:
 *   { name, businessName, phoneKey, emailKey, area, service, timing,
 *     decisionMaker, budgetSignal, flags: { spam, student, jobSeeker,
 *     vendorPitch, serviceNotOffered } }
 * @param {object} config tenant config: { serviceAreas: string[], services: string[],
 *   scoring?: object } — scoring is the tenant's owner-set overrides (see above)
 * @returns {{ score: "A"|"B"|"C", reason: string, gate: "crm"|"log", inArea: boolean|null }}
 */
function scoreLead(input, config) {
  const flags = input.flags || {};
  const cfg = scoringConfig(config);
  const areas = (config.serviceAreas || []).map(looseKey);
  const services = (config.services || []).map(looseKey);

  const name = input.name || "";
  const areaLabel = input.area || "unknown area";
  const serviceLabel = input.service || "unknown service";

  // ---- Hard C gates (never configurable) ----------------------------------
  if (flags.spam) {
    return cResult("spam / automated contact");
  }
  if (flags.student) {
    return cResult("student inquiry — not a sales lead");
  }
  if (flags.jobSeeker) {
    return cResult("job seeker — not a sales lead");
  }
  if (flags.vendorPitch) {
    return cResult("vendor pitch — not a sales lead");
  }
  if (!input.phoneKey && !input.emailKey) {
    return cResult("no usable contact info (no phone, no email)");
  }

  // ---- Configurable reject gates ------------------------------------------
  // With the tenant's setting at "b" these no longer reject: the contact
  // becomes a B lead and the miss is recorded as a gap instead.
  const areaKey = looseKey(input.area);
  const inArea = areaKey ? areas.includes(areaKey) : null;
  if (inArea === false && cfg.outOfArea === "c") {
    return cResult(`out of service area (${areaLabel})`);
  }

  const serviceKey = looseKey(input.service);
  const serviceMatch = serviceKey ? services.includes(serviceKey) : null;
  const serviceRejected = Boolean(flags.serviceNotOffered) || serviceMatch === false;
  if (serviceRejected && cfg.serviceNotOffered === "c") {
    return cResult(`service not offered (${serviceLabel})`);
  }

  // ---- A vs B --------------------------------------------------------------
  const months = timingToMonths(input.timing);
  const dm = isDecisionMaker(input.decisionMaker);
  const contactComplete = Boolean(
    name && input.phoneKey && (input.emailKey || input.businessName)
  );

  const gaps = [];
  if (inArea === null) gaps.push("area unconfirmed");
  else if (inArea === false) gaps.push("out of service area");
  if (serviceRejected) gaps.push("service not offered");
  else if (serviceMatch === null) gaps.push("service unconfirmed");
  if (months === null) gaps.push("timing unknown");
  else if (months > cfg.aMaxMonths) gaps.push(`timing beyond ${cfg.aMaxMonths} months`);
  if (!dm && cfg.aRequiresDecisionMaker) gaps.push("not the decision-maker");
  if (!contactComplete && cfg.aRequiresCompleteContact) gaps.push("contact info incomplete");

  const timingLabel =
    months === null
      ? "timing unknown"
      : months <= 1
        ? "starts now"
        : months <= cfg.aMaxMonths
          ? `starts within ${cfg.aMaxMonths} months`
          : "timing 3+ months out";

  if (gaps.length === 0) {
    return {
      score: "A",
      gate: "crm",
      inArea: true,
      reason: `A — ${areaLabel} · ${serviceLabel} · ${timingLabel} · decision-maker · contact complete`,
    };
  }
  return {
    score: "B",
    gate: "crm",
    inArea,
    reason: `B — ${areaLabel} · ${serviceLabel} · gap: ${gaps.join(", ")}`,
  };
}

function cResult(reason) {
  return { score: "C", gate: "log", inArea: false, reason: `C — ${reason}` };
}

module.exports = { scoreLead, timingToMonths, isDecisionMaker, SCORING_DEFAULTS, scoringConfig };
