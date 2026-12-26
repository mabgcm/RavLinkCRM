/**
 * Setup wizard — pure logic (no imports, runs under `node --test`).
 *
 * The v11 setup strip (components/SetupChecklist.jsx) tracks WHAT is
 * configured; this wizard is the first-run flow that collects it
 * (owner request 2026-12-25): when a business opens a fresh profile,
 * the wizard starts automatically, in the panel language chosen at
 * sign-in, and walks the owner through the settings the data model
 * actually consumes:
 *
 *   1. profile       → tenant.name / sector / serviceAreas / businessHours
 *   2. services      → tenant.services
 *   3. scoring       → tenant.scoring (the owner's existing system)
 *   4. notifications → tenant.notifySmsTo / notifyEmailTo / notifyPrefs
 *   5. stages        → tenant.stages (review + rename)
 *
 * Progress lives in tenants/{id}/settings/setup as
 * `wizard: { status: "in-progress" | "completed", step }` (see
 * leads.js subscribeSetupState). Closing the wizard mid-way leaves the
 * record in place, so it can be resumed from the strip exactly where
 * it stopped; the strip keeps showing whatever is still missing.
 *
 * Steps the strip auto-verifies (profile from tenant fields, scoring
 * from the scoring object) are derived the same way here —
 * `wizardStepDone` mirrors the strip's rules so the two never disagree.
 */

export const WIZARD_STEPS = ["profile", "services", "scoring", "notifications", "stages"];

function hasItems(v) {
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "string") return v.trim().length > 0;
  return Boolean(v);
}

/**
 * A tenant counts as FRESH (a profile that was just opened) when the
 * console-created doc carries none of the business configuration yet:
 * no name, no service areas, no services, no scoring. Configured
 * tenants (Rav Link, McAze) never trip the auto-start.
 */
export function isFreshTenant(tenantInfo, scoring) {
  if (!tenantInfo) return false;
  return (
    !hasItems(tenantInfo.name) &&
    !hasItems(tenantInfo.serviceAreas) &&
    !hasItems(tenantInfo.services) &&
    !(scoring && typeof scoring === "object" && Object.keys(scoring).length > 0)
  );
}

/**
 * Auto-start rule: the setup state has loaded, the wizard has NEVER
 * been opened (no wizard record), the strip was not dismissed, and the
 * tenant is fresh. Opening the wizard writes an in-progress record
 * immediately, so this fires at most once per tenant — closing the
 * wizard can never re-trigger it; resuming is a deliberate click on
 * the strip.
 */
export function shouldAutoStartWizard({ setupState, tenantInfo, scoring } = {}) {
  if (!setupState || setupState.dismissed) return false;
  if (setupState.wizard) return false;
  return isFreshTenant(tenantInfo, scoring);
}

/** Where the wizard opens: the stored step, clamped into range. */
export function resumeStep(setupState) {
  const step = setupState && setupState.wizard ? setupState.wizard.step : 0;
  if (typeof step !== "number" || !Number.isFinite(step)) return 0;
  return Math.min(Math.max(Math.floor(step), 0), WIZARD_STEPS.length - 1);
}

/** Strip-mirroring completion for the auto-verified steps. */
export function wizardStepDone(stepId, { tenantInfo, scoring, setupState } = {}) {
  const doneMap = (setupState && setupState.done) || {};
  switch (stepId) {
    case "profile":
      return Boolean(
        tenantInfo && (hasItems(tenantInfo.serviceAreas) || hasItems(tenantInfo.services))
      );
    case "services":
      return Boolean(tenantInfo && hasItems(tenantInfo.services));
    case "scoring":
      return Boolean(
        scoring && typeof scoring === "object" && Object.keys(scoring).length > 0
      );
    case "notifications":
      return Boolean(doneMap.notifications);
    case "stages":
      return Boolean(doneMap.stages);
    default:
      return false;
  }
}

const PHONE_RE = /^\+[1-9]\d{7,14}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Per-step validation. `values` is the step's form state:
 *   profile:       { name, sector, serviceAreas: [], businessHours }
 *   services:      { services: [] }
 *   scoring:       { aMaxMonths, aRequiresDecisionMaker,
 *                    aRequiresCompleteContact, outOfArea, serviceNotOffered }
 *   notifications: { notifySmsTo, notifyEmailTo, notifyPrefs }
 *   stages:        { stages: [{ id, label }] }
 * Returns { ok, errors } where errors lists the invalid field keys.
 */
export function validateWizardStep(stepId, values = {}) {
  const errors = [];
  switch (stepId) {
    case "profile": {
      if (!hasItems(values.name)) errors.push("name");
      if (!hasItems(values.sector)) errors.push("sector");
      if (!hasItems(values.serviceAreas)) errors.push("serviceAreas");
      if (!hasItems(values.businessHours)) errors.push("businessHours");
      break;
    }
    case "services": {
      if (!hasItems(values.services)) errors.push("services");
      break;
    }
    case "scoring": {
      const months = Number(values.aMaxMonths);
      if (!Number.isInteger(months) || months < 1 || months > 24) {
        errors.push("aMaxMonths");
      }
      if (!["c", "b"].includes(values.outOfArea)) errors.push("outOfArea");
      if (!["c", "b"].includes(values.serviceNotOffered)) {
        errors.push("serviceNotOffered");
      }
      break;
    }
    case "notifications": {
      const phone = String(values.notifySmsTo || "").trim();
      const email = String(values.notifyEmailTo || "").trim();
      if (phone && !PHONE_RE.test(phone.replace(/[\s()-]/g, ""))) {
        errors.push("notifySmsTo");
      }
      if (email && !EMAIL_RE.test(email)) errors.push("notifyEmailTo");
      // At least one reachable channel is the point of the step.
      if (!phone && !email) errors.push("notifySmsTo", "notifyEmailTo");
      break;
    }
    case "stages": {
      const stages = Array.isArray(values.stages) ? values.stages : [];
      if (stages.length === 0) errors.push("stages");
      else if (stages.some((s) => !s || !hasItems(s.label))) errors.push("stages");
      break;
    }
    default:
      break;
  }
  return { ok: errors.length === 0, errors };
}
