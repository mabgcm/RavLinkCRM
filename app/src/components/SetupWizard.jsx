import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import {
  saveSetupState,
  saveTenantBusinessSettings,
  saveTenantScoring,
  saveTenantStages,
} from "../lib/leads";
import { useLang, labelOr } from "../lib/i18n";
import { uxT } from "../lib/i18nUx";
import { SERVICE_AREAS, SERVICES, DEFAULT_SCORING } from "../lib/constants";
import {
  WIZARD_STEPS,
  resumeStep,
  validateWizardStep,
  wizardStepDone,
} from "../lib/setupWizard";

/**
 * First-run setup wizard — the setup strip's guided flow (owner
 * request 2026-12-25). A fresh tenant auto-starts it on first sign-in
 * (SetupChecklist decides via lib/setupWizard.shouldAutoStartWizard);
 * anyone can (re)open it from the strip. It runs entirely in the
 * current panel language — every string resolves at render time, so
 * switching the panel language switches the wizard too.
 *
 * Each step writes the real settings the system consumes (tenant doc
 * business fields / scoring / stages — see lib/setupWizard.js), then
 * records progress in settings/setup (`wizard: { status, step }`), so
 * closing mid-way resumes exactly where it stopped. Steps the strip
 * auto-verifies (profile, scoring) show as done here too, from the
 * same derivations.
 */
export default function SetupWizard({
  tenantId,
  tenantInfo,
  scoring,
  stages,
  setupState,
  onClose,
}) {
  const { t: baseT, lang } = useLang();
  const t = uxT(baseT, lang);
  const [stepIdx, setStepIdx] = useState(() => resumeStep(setupState));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState([]);

  // Step form state, prefilled from the tenant's current settings.
  const [profile, setProfile] = useState({
    name: (tenantInfo && tenantInfo.name) || "",
    sector: (tenantInfo && tenantInfo.sector) || "",
    serviceAreas: (tenantInfo && tenantInfo.serviceAreas) || [],
    businessHours: (tenantInfo && tenantInfo.businessHours) || "",
  });
  const [servicesSel, setServicesSel] = useState(
    (tenantInfo && tenantInfo.services) || []
  );
  const scoringInit = { ...DEFAULT_SCORING, ...(scoring || {}) };
  const [scoringForm, setScoringForm] = useState({
    aMaxMonths: String(scoringInit.aMaxMonths),
    aRequiresDecisionMaker: Boolean(scoringInit.aRequiresDecisionMaker),
    aRequiresCompleteContact: Boolean(scoringInit.aRequiresCompleteContact),
    outOfArea: scoringInit.outOfArea === "b" ? "b" : "c",
    serviceNotOffered: scoringInit.serviceNotOffered === "b" ? "b" : "c",
  });
  const prefsInit = (tenantInfo && tenantInfo.notifyPrefs) || {};
  const [notifyForm, setNotifyForm] = useState({
    notifySmsTo: (tenantInfo && tenantInfo.notifySmsTo) || "",
    notifyEmailTo: (tenantInfo && tenantInfo.notifyEmailTo) || "",
    newLead: prefsInit.newLead !== false,
    nextStep: prefsInit.nextStep !== false,
  });
  const [stageRows, setStageRows] = useState(() =>
    (stages || []).map((s) => ({ id: s.id, label: s.label || s.id }))
  );

  // Opening the wizard writes the in-progress record at once — that
  // record is what stops the auto-start from ever firing again, and it
  // is where a later visit resumes.
  const openedRef = useRef(false);
  useEffect(() => {
    if (openedRef.current || !tenantId) return;
    openedRef.current = true;
    const status =
      setupState && setupState.wizard && setupState.wizard.status === "completed"
        ? "completed"
        : "in-progress";
    saveSetupState(tenantId, { wizard: { status, step: resumeStep(setupState) } }).catch(
      (err) => console.error("wizard progress save failed", err)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);

  const stepId = WIZARD_STEPS[stepIdx];
  const isLast = stepIdx === WIZARD_STEPS.length - 1;
  const stepDone = wizardStepDone(stepId, { tenantInfo, scoring, setupState });

  function valuesFor(id) {
    switch (id) {
      case "profile":
        return profile;
      case "services":
        return { services: servicesSel };
      case "scoring":
        return scoringForm;
      case "notifications":
        return notifyForm;
      case "stages":
        return { stages: stageRows };
      default:
        return {};
    }
  }

  async function persistStep(id) {
    if (id === "profile") {
      await saveTenantBusinessSettings(tenantId, {
        name: profile.name.trim(),
        sector: profile.sector.trim(),
        serviceAreas: profile.serviceAreas,
        businessHours: profile.businessHours.trim(),
      });
    } else if (id === "services") {
      await saveTenantBusinessSettings(tenantId, { services: servicesSel });
    } else if (id === "scoring") {
      await saveTenantScoring(tenantId, {
        aMaxMonths: parseInt(scoringForm.aMaxMonths, 10),
        aRequiresDecisionMaker: scoringForm.aRequiresDecisionMaker,
        aRequiresCompleteContact: scoringForm.aRequiresCompleteContact,
        outOfArea: scoringForm.outOfArea,
        serviceNotOffered: scoringForm.serviceNotOffered,
      });
    } else if (id === "notifications") {
      await saveTenantBusinessSettings(tenantId, {
        notifySmsTo: notifyForm.notifySmsTo.trim(),
        notifyEmailTo: notifyForm.notifyEmailTo.trim(),
        notifyPrefs: { newLead: notifyForm.newLead, nextStep: notifyForm.nextStep },
      });
      await saveSetupState(tenantId, {
        done: { ...((setupState && setupState.done) || {}), notifications: true },
      });
    } else if (id === "stages") {
      await saveTenantStages(
        tenantId,
        stageRows.map((s) => ({ id: s.id, label: s.label.trim() }))
      );
      await saveSetupState(tenantId, {
        done: { ...((setupState && setupState.done) || {}), stages: true },
      });
    }
  }

  async function next() {
    const result = validateWizardStep(stepId, valuesFor(stepId));
    if (!result.ok) {
      setErrors(result.errors);
      setError(t("wizard.errorRequired"));
      return;
    }
    setBusy(true);
    setError("");
    setErrors([]);
    try {
      await persistStep(stepId);
      if (isLast) {
        await saveSetupState(tenantId, {
          wizard: { status: "completed", step: stepIdx },
        });
        onClose();
      } else {
        await saveSetupState(tenantId, {
          wizard: { status: "in-progress", step: stepIdx + 1 },
        });
        setStepIdx(stepIdx + 1);
      }
    } catch (err) {
      console.error("wizard step save failed", err);
      setError(t("wizard.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  function back() {
    setErrors([]);
    setError("");
    setStepIdx(Math.max(0, stepIdx - 1));
  }

  async function later() {
    // Record where we stopped so the strip can resume from here.
    try {
      await saveSetupState(tenantId, {
        wizard: {
          status:
            setupState && setupState.wizard && setupState.wizard.status === "completed"
              ? "completed"
              : "in-progress",
          step: stepIdx,
        },
      });
    } catch (err) {
      console.error("wizard progress save failed", err);
    }
    onClose();
  }

  function toggle(list, value, setList) {
    setList(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  }

  const invalid = (field) => (errors.includes(field) ? " field-invalid" : "");

  return (
    <div className="confirm-overlay">
      <div className="confirm-card wizard-card">
        <div className="wizard-head">
          <strong>{t("wizard.title")}</strong>
          <span className="muted">
            {t("wizard.stepOf", { current: stepIdx + 1, total: WIZARD_STEPS.length })}
          </span>
        </div>
        <div className="wizard-progress" aria-hidden="true">
          <div
            className="wizard-progress-bar"
            style={{ width: `${((stepIdx + 1) / WIZARD_STEPS.length) * 100}%` }}
          />
        </div>
        <h3 className="wizard-step-title">
          {t(`wizard.step.${stepId}`)}
          {stepDone && <span className="wizard-done-badge"><Check size={14} strokeWidth={1.8} aria-hidden /> {t("setup.done")}</span>}
        </h3>

        {stepId === "profile" && (
          <div className="wizard-fields">
            <label>
              {t("wizard.businessName")}
              <input
                className={`input${invalid("name")}`}
                value={profile.name}
                onChange={(e) => setProfile({ ...profile, name: e.target.value })}
              />
            </label>
            <label>
              {t("wizard.sector")}
              <input
                className={`input${invalid("sector")}`}
                value={profile.sector}
                placeholder={t("wizard.sectorPlaceholder")}
                onChange={(e) => setProfile({ ...profile, sector: e.target.value })}
              />
            </label>
            <div className={`wizard-group${invalid("serviceAreas")}`}>
              <span className="wizard-group-label">{t("wizard.serviceAreas")}</span>
              <div className="wizard-checks">
                {SERVICE_AREAS.map((area) => (
                  <label key={area} className="wizard-check">
                    <input
                      type="checkbox"
                      checked={profile.serviceAreas.includes(area)}
                      onChange={() =>
                        toggle(profile.serviceAreas, area, (v) =>
                          setProfile({ ...profile, serviceAreas: v })
                        )
                      }
                    />
                    {area}
                  </label>
                ))}
              </div>
            </div>
            <label>
              {t("wizard.businessHours")}
              <input
                className={`input${invalid("businessHours")}`}
                value={profile.businessHours}
                placeholder={t("wizard.businessHoursPlaceholder")}
                onChange={(e) =>
                  setProfile({ ...profile, businessHours: e.target.value })
                }
              />
            </label>
          </div>
        )}

        {stepId === "services" && (
          <div className="wizard-fields">
            <p className="muted">{t("wizard.servicesHint")}</p>
            <div className={`wizard-checks${invalid("services")}`}>
              {SERVICES.map((s) => (
                <label key={s.id} className="wizard-check">
                  <input
                    type="checkbox"
                    checked={servicesSel.includes(s.id)}
                    onChange={() => toggle(servicesSel, s.id, setServicesSel)}
                  />
                  {labelOr(t, `service.${s.id}`, s.id)}
                </label>
              ))}
            </div>
          </div>
        )}

        {stepId === "scoring" && (
          <div className="wizard-fields">
            <label>
              {t("scoring.aMaxMonths")}
              <input
                className={`input${invalid("aMaxMonths")}`}
                type="number"
                min="1"
                max="24"
                value={scoringForm.aMaxMonths}
                onChange={(e) =>
                  setScoringForm({ ...scoringForm, aMaxMonths: e.target.value })
                }
              />
            </label>
            <label className="wizard-check">
              <input
                type="checkbox"
                checked={scoringForm.aRequiresDecisionMaker}
                onChange={(e) =>
                  setScoringForm({
                    ...scoringForm,
                    aRequiresDecisionMaker: e.target.checked,
                  })
                }
              />
              {t("scoring.requireDM")}
            </label>
            <label className="wizard-check">
              <input
                type="checkbox"
                checked={scoringForm.aRequiresCompleteContact}
                onChange={(e) =>
                  setScoringForm({
                    ...scoringForm,
                    aRequiresCompleteContact: e.target.checked,
                  })
                }
              />
              {t("scoring.requireContact")}
            </label>
            <label>
              {t("scoring.outOfArea")}
              <span className="select-wrap">
                <select
                  className={`input${invalid("outOfArea")}`}
                  value={scoringForm.outOfArea}
                  onChange={(e) =>
                    setScoringForm({ ...scoringForm, outOfArea: e.target.value })
                  }
                >
                  <option value="c">{t("scoring.reject")}</option>
                  <option value="b">{t("scoring.keepB")}</option>
                </select>
                <ChevronDown className="select-chevron" size={16} strokeWidth={1.8} aria-hidden />
              </span>
            </label>
            <label>
              {t("scoring.serviceNotOffered")}
              <span className="select-wrap">
                <select
                  className={`input${invalid("serviceNotOffered")}`}
                  value={scoringForm.serviceNotOffered}
                  onChange={(e) =>
                    setScoringForm({ ...scoringForm, serviceNotOffered: e.target.value })
                  }
                >
                  <option value="c">{t("scoring.reject")}</option>
                  <option value="b">{t("scoring.keepB")}</option>
                </select>
                <ChevronDown className="select-chevron" size={16} strokeWidth={1.8} aria-hidden />
              </span>
            </label>
          </div>
        )}

        {stepId === "notifications" && (
          <div className="wizard-fields">
            <p className="muted">{t("wizard.notificationsHint")}</p>
            <label>
              {t("wizard.notifyPhone")}
              <input
                className={`input${invalid("notifySmsTo")}`}
                type="tel"
                placeholder="+1 416 555 0123"
                value={notifyForm.notifySmsTo}
                onChange={(e) =>
                  setNotifyForm({ ...notifyForm, notifySmsTo: e.target.value })
                }
              />
            </label>
            <label>
              {t("wizard.notifyEmail")}
              <input
                className={`input${invalid("notifyEmailTo")}`}
                type="email"
                placeholder="owner@example.com"
                value={notifyForm.notifyEmailTo}
                onChange={(e) =>
                  setNotifyForm({ ...notifyForm, notifyEmailTo: e.target.value })
                }
              />
            </label>
            <label className="wizard-check">
              <input
                type="checkbox"
                checked={notifyForm.newLead}
                onChange={(e) =>
                  setNotifyForm({ ...notifyForm, newLead: e.target.checked })
                }
              />
              {t("wizard.notifyNewLead")}
            </label>
            <label className="wizard-check">
              <input
                type="checkbox"
                checked={notifyForm.nextStep}
                onChange={(e) =>
                  setNotifyForm({ ...notifyForm, nextStep: e.target.checked })
                }
              />
              {t("wizard.notifyNextStep")}
            </label>
          </div>
        )}

        {stepId === "stages" && (
          <div className="wizard-fields">
            <p className="muted">{t("wizard.stagesHint")}</p>
            {stageRows.map((s, i) => (
              <label key={s.id}>
                {labelOr(t, `stage.${s.id}`, s.id)}
                <input
                  className={`input${invalid("stages")}`}
                  value={s.label}
                  onChange={(e) =>
                    setStageRows(
                      stageRows.map((r, j) =>
                        j === i ? { ...r, label: e.target.value } : r
                      )
                    )
                  }
                />
              </label>
            ))}
          </div>
        )}

        {error && <p className="confirm-error">{error}</p>}
        <div className="confirm-actions">
          <button type="button" className="btn btn-ghost" onClick={later} disabled={busy}>
            {t("wizard.later")}
          </button>
          {stepIdx > 0 && (
            <button type="button" className="btn" onClick={back} disabled={busy}>
              {t("wizard.back")}
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            onClick={next}
            disabled={busy}
          >
            {busy ? t("saving") : isLast ? t("wizard.finish") : t("wizard.next")}
          </button>
        </div>
      </div>
    </div>
  );
}
