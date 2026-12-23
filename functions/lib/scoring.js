"use strict";

const { looseKey } = require("./normalize");

/**
 * Scoring gate — CRM plan §2.5.
 *
 * A: in-area + service match + timing <= 3 months + decision-maker (or access)
 *    + complete contact info            -> CRM lead + instant owner notification
 * B: fits but something is missing      -> CRM lead, nurture
 * C: out of area / service not offered / student / job seeker / vendor pitch /
 *    spam / no contact info at all      -> NOT a lead; channel log with reason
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

/**
 * @param {object} input normalized intake fields:
 *   { name, businessName, phoneKey, emailKey, area, service, timing,
 *     decisionMaker, budgetSignal, flags: { spam, student, jobSeeker,
 *     vendorPitch, serviceNotOffered } }
 * @param {object} config tenant config: { serviceAreas: string[], services: string[] }
 * @returns {{ score: "A"|"B"|"C", reason: string, gate: "crm"|"log", inArea: boolean|null }}
 */
function scoreLead(input, config) {
  const flags = input.flags || {};
  const areas = (config.serviceAreas || []).map(looseKey);
  const services = (config.services || []).map(looseKey);

  const name = input.name || "";
  const areaLabel = input.area || "unknown area";
  const serviceLabel = input.service || "unknown service";

  // ---- Hard C gates -------------------------------------------------------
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

  const areaKey = looseKey(input.area);
  const inArea = areaKey ? areas.includes(areaKey) : null;
  if (inArea === false) {
    return cResult(`out of service area (${areaLabel})`);
  }

  const serviceKey = looseKey(input.service);
  const serviceMatch = serviceKey ? services.includes(serviceKey) : null;
  if (flags.serviceNotOffered || serviceMatch === false) {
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
  if (serviceMatch === null) gaps.push("service unconfirmed");
  if (months === null) gaps.push("timing unknown");
  else if (months > 3) gaps.push("timing beyond 3 months");
  if (!dm) gaps.push("not the decision-maker");
  if (!contactComplete) gaps.push("contact info incomplete");

  const timingLabel =
    months === null ? "timing unknown" : months <= 1 ? "starts now" : months <= 3 ? "starts within 3 months" : "timing 3+ months out";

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

module.exports = { scoreLead, timingToMonths, isDecisionMaker };
