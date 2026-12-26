// Controlled lists — CRM plan §2.1. No free text for service / area / stage /
// loss reason: controlled values are what make scoring and reporting work.

export const STAGES = [
  { id: "new", label: "New" },
  { id: "contacted", label: "Contacted" },
  { id: "appointment", label: "Appointment Booked" },
  { id: "proposal", label: "Proposal Sent" },
  { id: "won", label: "Won" },
  { id: "lost", label: "Lost" },
  { id: "nurture", label: "Nurture" },
];

export const stageLabel = (id, stages = STAGES) =>
  (stages.find((s) => s.id === id) || {}).label || id || "—";

// Stage colour = status, in the Relate 4-dot palette: every active stage
// is cobalt blue, the holding stage (nurture) is amber, won is mint green
// and lost is coral red. The same colour follows the stage across the
// board header, the mobile chips and the detail stage tracker.
const STAGE_ACTIVE = "#3B82F6";
const STAGE_PENDING = "#FFA64D";
const STAGE_WON = "#16CA2E";
const STAGE_LOST = "#F26052";

export function stageColor(id, stages = STAGES) {
  if (id === "won") return STAGE_WON;
  if (id === "lost") return STAGE_LOST;
  if (id === "nurture") return STAGE_PENDING;
  return STAGE_ACTIVE;
}

/** Slug for a custom stage label, made unique against the existing ids. */
export function makeStageId(label, existing = []) {
  const base =
    (label || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "stage";
  const taken = new Set(existing.map((s) => s.id));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

export const SERVICES = [
  { id: "website-design", label: "Website Design" },
  { id: "local-seo", label: "Local SEO" },
  { id: "google-maps-seo", label: "Google Maps SEO" },
  { id: "google-ads", label: "Google Ads" },
  { id: "meta-ads", label: "Meta Ads" },
  { id: "social-media", label: "Social Media Management" },
  { id: "ai-receptionist", label: "AI Receptionist" },
  { id: "branding", label: "Branding" },
  { id: "other", label: "Other" },
];

export const serviceLabel = (id) => (SERVICES.find((s) => s.id === id) || {}).label || id || "—";

export const SERVICE_AREAS = [
  "Toronto", "North York", "Scarborough", "Etobicoke", "Vaughan",
  "Richmond Hill", "Markham", "Mississauga", "Brampton", "Barrie",
  "Innisfil", "Simcoe County", "Other",
];

export const SOURCES = [
  { id: "voice", label: "Phone (AI)" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "site", label: "Website" },
  { id: "email", label: "Email" },
  { id: "manual", label: "Manual" },
  { id: "referral", label: "Referral" },
];

export const sourceLabel = (id) => (SOURCES.find((s) => s.id === id) || {}).label || id || "—";

export const TIMING_OPTIONS = [
  { id: "immediate", label: "Immediately / this month" },
  { id: "1-3-months", label: "Within 1–3 months" },
  { id: "3-6-months", label: "3–6 months" },
  { id: "6-plus-months", label: "6+ months" },
  { id: "exploring", label: "Just exploring" },
  { id: "unknown", label: "Unknown" },
];

export const timingLabel = (id) => (TIMING_OPTIONS.find((t) => t.id === id) || {}).label || id || "—";

export const LOSS_REASONS = [
  "Price", "Timing", "Went with competitor", "Unreachable", "Not a fit", "No response", "Other",
];

export const OWNERS = ["Matt", "Gizem", "Unassigned"];

export const SCORES = ["A", "B"];

// Lead-scoring defaults — mirror of SCORING_DEFAULTS in
// functions/lib/scoring.js. The tenant doc's `scoring` object overrides
// these; the panel's Lead scoring dialog edits the full object.
export const DEFAULT_SCORING = {
  aMaxMonths: 3,
  aRequiresDecisionMaker: true,
  aRequiresCompleteContact: true,
  outOfArea: "c",
  serviceNotOffered: "c",
};
