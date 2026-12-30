import React, { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import {
  saveSetupState,
  saveTenantBusinessSettings,
  subscribeSetupState,
} from "../lib/leads";
import { SERVICE_AREAS, SERVICES } from "../lib/constants";
import { useLang, labelOr } from "../lib/i18n";
import { uxT } from "../lib/i18nUx";
import { validateWizardStep } from "../lib/setupWizard";
import { StageManagerPanel } from "./StageManager";
import { ScoringSettingsForm } from "./ScoringSettings";

/**
 * Settings screen — every owner-customisable setting in one place
 * (owner request 2026-12-29: the stage manager's board chip was too
 * easy to lose). Four sections, all reading/writing the tenant doc's
 * panel-managed fields (firestore.rules):
 *
 *   1. Pipeline stages  — the shared StageManagerPanel; each change
 *      saves the tenant's `stages` immediately.
 *   2. Business profile — name / sector / serviceAreas / services /
 *      businessHours, with the setup wizard's field semantics and
 *      validation (lib/setupWizard.js), saved via
 *      saveTenantBusinessSettings.
 *   3. Notifications    — notifySmsTo / notifyEmailTo / notifyPrefs
 *      (newLead, nextStep), same wizard validation.
 *   4. Lead scoring     — the shared ScoringSettingsForm over the
 *      tenant's `scoring` object.
 *
 * Saving notifications or stages here also marks the matching setup
 * step done in settings/setup, exactly like the wizard does, so the
 * setup checklist never disagrees with this screen.
 *
 * Props: { tenantId, tenantInfo, scoring, stages, leads } — tenantInfo
 * / scoring / stages are App's live tenant-doc subscriptions.
 */
export default function SettingsView({ tenantId, tenantInfo, scoring, stages, leads }) {
  const { t: baseT, lang } = useLang();
  const t = uxT(baseT, lang);

  // Setup-checklist state, only for the done-flag merges below.
  const setupRef = useRef(null);
  useEffect(() => {
    if (!tenantId) return undefined;
    return subscribeSetupState(
      tenantId,
      (data) => {
        setupRef.current = data;
      },
      (err) => console.error("setup state subscription failed", err)
    );
  }, [tenantId]);

  async function markSetupDone(flag) {
    const s = setupRef.current;
    if (!s || (s.done && s.done[flag])) return;
    try {
      await saveSetupState(tenantId, {
        done: { ...(s.done || {}), [flag]: true },
      });
    } catch (err) {
      console.error("setup done save failed", err);
    }
  }

  const [stagesSaved, setStagesSaved] = useState(false);
  const [scoringSaved, setScoringSaved] = useState(false);
  const flashTimers = useRef({});
  function flash(setter) {
    setter(true);
    const key = setter.name || String(setter);
    if (flashTimers.current[key]) window.clearTimeout(flashTimers.current[key]);
    flashTimers.current[key] = window.setTimeout(() => setter(false), 3000);
  }

  return (
    <div className="settings-view">
      <p className="settings-intro">{t("settings.intro")}</p>

      <section className="today-card settings-card">
        <StageManagerPanel
          tenantId={tenantId}
          stages={stages}
          leads={leads}
          onSaved={() => {
            flash(setStagesSaved);
            markSetupDone("stages");
          }}
        />
        {stagesSaved && <p className="settings-saved settings-saved-row"><Check size={14} strokeWidth={1.8} aria-hidden /> {t("settings.saved")}</p>}
      </section>

      <ProfileSection tenantId={tenantId} tenantInfo={tenantInfo} />
      <NotificationsSection
        tenantId={tenantId}
        tenantInfo={tenantInfo}
        onConfigured={() => markSetupDone("notifications")}
      />

      <section className="today-card settings-card">
        <ScoringSettingsForm
          tenantId={tenantId}
          scoring={scoring}
          onSaved={() => flash(setScoringSaved)}
        />
        {scoringSaved && <p className="settings-saved settings-saved-row"><Check size={14} strokeWidth={1.8} aria-hidden /> {t("settings.saved")}</p>}
      </section>
    </div>
  );
}

/**
 * Business profile + services — the setup wizard's profile and
 * services steps as one always-open form. Form state hydrates from
 * the live tenantInfo subscription until the user starts editing
 * (dirty), so an external change never clobbers an in-progress edit.
 */
function ProfileSection({ tenantId, tenantInfo }) {
  const { t: baseT, lang } = useLang();
  const t = uxT(baseT, lang);
  const [profile, setProfile] = useState(null); // null = not hydrated yet
  const [servicesSel, setServicesSel] = useState(null);
  const dirty = useRef(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState([]);
  const [errorKey, setErrorKey] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!tenantInfo || dirty.current) return;
    setProfile({
      name: tenantInfo.name || "",
      sector: tenantInfo.sector || "",
      serviceAreas: tenantInfo.serviceAreas || [],
      businessHours: tenantInfo.businessHours || "",
    });
    setServicesSel(tenantInfo.services || []);
  }, [tenantInfo]);

  const invalid = (field) => (errors.includes(field) ? " field-invalid" : "");

  function edit(patch) {
    dirty.current = true;
    setSaved(false);
    setProfile((p) => ({ ...p, ...patch }));
  }

  function toggle(list, value, apply) {
    dirty.current = true;
    setSaved(false);
    apply(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  }

  async function onSave(e) {
    e.preventDefault();
    const errs = [
      ...validateWizardStep("profile", profile).errors,
      ...validateWizardStep("services", { services: servicesSel }).errors,
    ];
    setErrors(errs);
    if (errs.length) {
      setErrorKey("wizard.errorRequired");
      setSaved(false);
      return;
    }
    setBusy(true);
    setErrorKey("");
    setSaved(false);
    try {
      await saveTenantBusinessSettings(tenantId, {
        name: profile.name.trim(),
        sector: profile.sector.trim(),
        serviceAreas: profile.serviceAreas,
        services: servicesSel,
        businessHours: profile.businessHours.trim(),
      });
      dirty.current = false;
      setSaved(true);
    } catch (err) {
      console.error("profile settings save failed", err);
      setErrorKey("wizard.saveFailed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="today-card settings-card">
      <h3>{t("wizard.step.profile")}</h3>
      {!profile ? (
        <p className="today-empty">{t("loading")}</p>
      ) : (
        <form onSubmit={onSave}>
          <div className="wizard-fields">
            <label>
              {t("wizard.businessName")}
              <input
                className={`input${invalid("name")}`}
                value={profile.name}
                onChange={(e) => edit({ name: e.target.value })}
              />
            </label>
            <label>
              {t("wizard.sector")}
              <input
                className={`input${invalid("sector")}`}
                value={profile.sector}
                placeholder={t("wizard.sectorPlaceholder")}
                onChange={(e) => edit({ sector: e.target.value })}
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
                          setProfile((p) => ({ ...p, serviceAreas: v }))
                        )
                      }
                    />
                    {area}
                  </label>
                ))}
              </div>
            </div>
            <div className={`wizard-group${invalid("services")}`}>
              <span className="wizard-group-label">{t("wizard.step.services")}</span>
              <p className="muted">{t("wizard.servicesHint")}</p>
              <div className="wizard-checks">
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
            <label>
              {t("wizard.businessHours")}
              <input
                className={`input${invalid("businessHours")}`}
                value={profile.businessHours}
                placeholder={t("wizard.businessHoursPlaceholder")}
                onChange={(e) => edit({ businessHours: e.target.value })}
              />
            </label>
          </div>
          {errorKey && <p className="confirm-error">{t(errorKey)}</p>}
          <div className="settings-save-row">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? t("saving") : t("save")}
            </button>
            {saved && <span className="settings-saved"><Check size={14} strokeWidth={1.8} aria-hidden /> {t("settings.saved")}</span>}
          </div>
        </form>
      )}
    </section>
  );
}

/**
 * Notifications — the setup wizard's notifications step as an
 * always-open form: alert destinations (SMS / email) and the two
 * notifyPrefs toggles. A pref counts as on unless explicitly false,
 * matching functions/lib/notify.js.
 */
function NotificationsSection({ tenantId, tenantInfo, onConfigured }) {
  const { t: baseT, lang } = useLang();
  const t = uxT(baseT, lang);
  const [form, setForm] = useState(null); // null = not hydrated yet
  const dirty = useRef(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState([]);
  const [errorKey, setErrorKey] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!tenantInfo || dirty.current) return;
    const prefs = tenantInfo.notifyPrefs || {};
    setForm({
      notifySmsTo: tenantInfo.notifySmsTo || "",
      notifyEmailTo: tenantInfo.notifyEmailTo || "",
      newLead: prefs.newLead !== false,
      nextStep: prefs.nextStep !== false,
    });
  }, [tenantInfo]);

  const invalid = (field) => (errors.includes(field) ? " field-invalid" : "");

  function edit(patch) {
    dirty.current = true;
    setSaved(false);
    setForm((f) => ({ ...f, ...patch }));
  }

  async function onSave(e) {
    e.preventDefault();
    const result = validateWizardStep("notifications", form);
    setErrors(result.errors);
    if (!result.ok) {
      setErrorKey("wizard.errorRequired");
      setSaved(false);
      return;
    }
    setBusy(true);
    setErrorKey("");
    setSaved(false);
    try {
      await saveTenantBusinessSettings(tenantId, {
        notifySmsTo: form.notifySmsTo.trim(),
        notifyEmailTo: form.notifyEmailTo.trim(),
        notifyPrefs: { newLead: form.newLead, nextStep: form.nextStep },
      });
      dirty.current = false;
      setSaved(true);
      if (onConfigured) onConfigured();
    } catch (err) {
      console.error("notification settings save failed", err);
      setErrorKey("wizard.saveFailed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="today-card settings-card">
      <h3>{t("wizard.step.notifications")}</h3>
      {!form ? (
        <p className="today-empty">{t("loading")}</p>
      ) : (
        <form onSubmit={onSave}>
          <div className="wizard-fields">
            <p className="muted">{t("wizard.notificationsHint")}</p>
            <label>
              {t("wizard.notifyPhone")}
              <input
                className={`input${invalid("notifySmsTo")}`}
                type="tel"
                placeholder="+1 416 555 0123"
                value={form.notifySmsTo}
                onChange={(e) => edit({ notifySmsTo: e.target.value })}
              />
            </label>
            <label>
              {t("wizard.notifyEmail")}
              <input
                className={`input${invalid("notifyEmailTo")}`}
                type="email"
                placeholder="owner@example.com"
                value={form.notifyEmailTo}
                onChange={(e) => edit({ notifyEmailTo: e.target.value })}
              />
            </label>
            <label className="wizard-check">
              <input
                type="checkbox"
                checked={form.newLead}
                onChange={(e) => edit({ newLead: e.target.checked })}
              />
              {t("wizard.notifyNewLead")}
            </label>
            <label className="wizard-check">
              <input
                type="checkbox"
                checked={form.nextStep}
                onChange={(e) => edit({ nextStep: e.target.checked })}
              />
              {t("wizard.notifyNextStep")}
            </label>
          </div>
          {errorKey && <p className="confirm-error">{t(errorKey)}</p>}
          <div className="settings-save-row">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? t("saving") : t("save")}
            </button>
            {saved && <span className="settings-saved"><Check size={14} strokeWidth={1.8} aria-hidden /> {t("settings.saved")}</span>}
          </div>
        </form>
      )}
    </section>
  );
}
