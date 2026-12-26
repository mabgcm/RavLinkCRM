/**
 * Setup wizard pure logic (app/src/lib/setupWizard.js): the first-run
 * trigger, per-step validation, resume, and the strip-mirroring done
 * derivations — plus 8-language parity for the wizard's i18nUx keys.
 * Run with plain node: node --test test/ (from app/).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WIZARD_STEPS,
  isFreshTenant,
  shouldAutoStartWizard,
  resumeStep,
  wizardStepDone,
  validateWizardStep,
} from "../src/lib/setupWizard.js";
import { NEW_KEYS as UX_KEYS } from "../src/lib/i18nUx.js";

const FRESH = { name: "", sector: "", serviceAreas: null, services: null, businessHours: "" };
const CONFIGURED = {
  name: "Rav Link Inc.",
  sector: "Marketing",
  serviceAreas: ["Barrie"],
  services: ["web-design"],
  businessHours: "Mon–Fri 9–5",
};
const LOADED = { dismissed: false, done: {}, wizard: null };

test("steps are the five owner-approved settings, in order", () => {
  assert.deepEqual(WIZARD_STEPS, ["profile", "services", "scoring", "notifications", "stages"]);
});

test("trigger: a fresh tenant with a never-opened wizard auto-starts", () => {
  assert.equal(isFreshTenant(FRESH, null), true);
  assert.equal(
    shouldAutoStartWizard({ setupState: LOADED, tenantInfo: FRESH, scoring: null }),
    true
  );
  // an empty scoring object still counts as unconfigured
  assert.equal(
    shouldAutoStartWizard({ setupState: LOADED, tenantInfo: FRESH, scoring: {} }),
    true
  );
});

test("trigger: configured tenants never auto-start (Rav Link / McAze safety)", () => {
  assert.equal(isFreshTenant(CONFIGURED, null), false);
  assert.equal(
    shouldAutoStartWizard({ setupState: LOADED, tenantInfo: CONFIGURED, scoring: null }),
    false
  );
  // any single configured piece already ends "fresh"
  assert.equal(isFreshTenant({ ...FRESH, name: "X" }, null), false);
  assert.equal(isFreshTenant({ ...FRESH, services: ["web-design"] }, null), false);
  assert.equal(isFreshTenant(FRESH, { aMaxMonths: 6 }), false);
});

test("trigger: an existing wizard record, a dismissal, or unloaded state blocks auto-start", () => {
  assert.equal(
    shouldAutoStartWizard({
      setupState: { ...LOADED, wizard: { status: "in-progress", step: 2 } },
      tenantInfo: FRESH,
      scoring: null,
    }),
    false
  );
  assert.equal(
    shouldAutoStartWizard({
      setupState: { ...LOADED, wizard: { status: "completed", step: 4 } },
      tenantInfo: FRESH,
      scoring: null,
    }),
    false
  );
  assert.equal(
    shouldAutoStartWizard({
      setupState: { ...LOADED, dismissed: true },
      tenantInfo: FRESH,
      scoring: null,
    }),
    false
  );
  assert.equal(shouldAutoStartWizard({ setupState: null, tenantInfo: FRESH }), false);
  assert.equal(shouldAutoStartWizard({ setupState: LOADED, tenantInfo: null }), false);
  assert.equal(shouldAutoStartWizard(), false);
});

test("resume: the stored step is honored and clamped", () => {
  assert.equal(resumeStep(null), 0);
  assert.equal(resumeStep({ wizard: null }), 0);
  assert.equal(resumeStep({ wizard: { status: "in-progress", step: 3 } }), 3);
  assert.equal(resumeStep({ wizard: { status: "in-progress", step: 99 } }), 4);
  assert.equal(resumeStep({ wizard: { status: "in-progress", step: -2 } }), 0);
  assert.equal(resumeStep({ wizard: { status: "in-progress", step: "x" } }), 0);
});

test("validation: profile requires all four fields", () => {
  const ok = validateWizardStep("profile", {
    name: "Garage Barber",
    sector: "Barber",
    serviceAreas: ["Barrie"],
    businessHours: "Tue–Sat 10–7",
  });
  assert.deepEqual(ok, { ok: true, errors: [] });
  const bad = validateWizardStep("profile", {
    name: " ",
    sector: "",
    serviceAreas: [],
    businessHours: "",
  });
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.errors, ["name", "sector", "serviceAreas", "businessHours"]);
});

test("validation: services needs at least one pick", () => {
  assert.equal(validateWizardStep("services", { services: [] }).ok, false);
  assert.equal(validateWizardStep("services", { services: ["seo"] }).ok, true);
});

test("validation: scoring months are an integer 1..24 and grades are c/b", () => {
  const base = {
    aMaxMonths: "6",
    outOfArea: "c",
    serviceNotOffered: "b",
  };
  assert.equal(validateWizardStep("scoring", base).ok, true);
  assert.equal(validateWizardStep("scoring", { ...base, aMaxMonths: "0" }).ok, false);
  assert.equal(validateWizardStep("scoring", { ...base, aMaxMonths: "25" }).ok, false);
  assert.equal(validateWizardStep("scoring", { ...base, aMaxMonths: "abc" }).ok, false);
  assert.equal(validateWizardStep("scoring", { ...base, aMaxMonths: 24 }).ok, true);
  assert.equal(validateWizardStep("scoring", { ...base, outOfArea: "x" }).ok, false);
});

test("validation: notifications need at least one valid channel", () => {
  assert.deepEqual(
    validateWizardStep("notifications", { notifySmsTo: "", notifyEmailTo: "" }).errors,
    ["notifySmsTo", "notifyEmailTo"]
  );
  assert.equal(
    validateWizardStep("notifications", { notifySmsTo: "+1 437 219 6444", notifyEmailTo: "" }).ok,
    true
  );
  assert.equal(
    validateWizardStep("notifications", { notifySmsTo: "", notifyEmailTo: "owner@example.com" }).ok,
    true
  );
  assert.equal(
    validateWizardStep("notifications", { notifySmsTo: "4372196444", notifyEmailTo: "" }).ok,
    false,
    "a phone without the + country code is not E.164"
  );
  assert.equal(
    validateWizardStep("notifications", { notifySmsTo: "", notifyEmailTo: "not-an-email" }).ok,
    false
  );
});

test("validation: stages need at least one stage and no blank labels", () => {
  assert.equal(validateWizardStep("stages", { stages: [] }).ok, false);
  assert.equal(
    validateWizardStep("stages", { stages: [{ id: "new", label: " " }] }).ok,
    false
  );
  assert.equal(
    validateWizardStep("stages", { stages: [{ id: "new", label: "New" }] }).ok,
    true
  );
});

test("step-done mirrors the strip's auto-verification", () => {
  const ctx = { tenantInfo: CONFIGURED, scoring: { aMaxMonths: 6 }, setupState: LOADED };
  assert.equal(wizardStepDone("profile", ctx), true);
  assert.equal(wizardStepDone("services", ctx), true);
  assert.equal(wizardStepDone("scoring", ctx), true);
  assert.equal(wizardStepDone("notifications", ctx), false);
  assert.equal(wizardStepDone("stages", ctx), false);
  const confirmed = {
    ...ctx,
    setupState: { done: { notifications: true, stages: true }, wizard: null },
  };
  assert.equal(wizardStepDone("notifications", confirmed), true);
  assert.equal(wizardStepDone("stages", confirmed), true);
  assert.equal(wizardStepDone("profile", { tenantInfo: FRESH, scoring: null }), false);
});

test("wizard i18nUx keys exist in all eight languages with placeholders intact", () => {
  const keys = [
    "setup.wizardStart", "wizard.title", "wizard.stepOf", "wizard.back", "wizard.next",
    "wizard.finish", "wizard.later", "wizard.errorRequired", "wizard.saveFailed",
    "wizard.step.profile", "wizard.step.services", "wizard.step.scoring",
    "wizard.step.notifications", "wizard.step.stages", "wizard.businessName",
    "wizard.sector", "wizard.sectorPlaceholder", "wizard.serviceAreas",
    "wizard.businessHours", "wizard.businessHoursPlaceholder", "wizard.servicesHint",
    "wizard.notificationsHint", "wizard.stagesHint", "wizard.notifyPhone",
    "wizard.notifyEmail", "wizard.notifyNewLead", "wizard.notifyNextStep",
  ];
  for (const [lang, dict] of Object.entries(UX_KEYS)) {
    for (const key of keys) {
      assert.ok(dict[key] && dict[key].trim().length > 0, `${lang}.${key} missing`);
      assert.notEqual(dict[key], key, `${lang}.${key} untranslated`);
    }
    assert.match(dict["wizard.stepOf"], /\{current\}/, `${lang}.wizard.stepOf lost {current}`);
    assert.match(dict["wizard.stepOf"], /\{total\}/, `${lang}.wizard.stepOf lost {total}`);
  }
});
