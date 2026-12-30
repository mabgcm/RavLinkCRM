import React, { useState } from "react";
import { ChevronDown } from "lucide-react";
import { DEFAULT_SCORING } from "../lib/constants";
import { saveTenantScoring } from "../lib/leads";
import { useLang } from "../lib/i18n";

/**
 * Lead scoring settings — the boss sets the quality bar (owner request
 * 2026-12-24). Edits the tenant doc's `scoring` object, which the intake
 * gate reads on every new contact (functions/lib/scoring.js). The hard
 * filters (spam / job seekers / vendors / no contact info) are not
 * editable — they always reject.
 *
 * One implementation, two shapes:
 *  - ScoringSettingsForm — the bare form; the Settings screen embeds
 *    it as its Lead scoring section (no Cancel button, stays open
 *    after saving and reports through onSaved).
 *  - ScoringSettings (default export) — the modal dialog the pipeline
 *    board opens: overlay + card around the same form; a successful
 *    save closes it.
 *
 * Props: { tenantId, scoring, onClose?, onSaved?, onBusyChange? }.
 */
export function ScoringSettingsForm({ tenantId, scoring, onClose, onSaved, onBusyChange }) {
  const { t } = useLang();
  const initial = { ...DEFAULT_SCORING, ...(scoring || {}) };
  const [months, setMonths] = useState(String(initial.aMaxMonths));
  const [requireDM, setRequireDM] = useState(Boolean(initial.aRequiresDecisionMaker));
  const [requireContact, setRequireContact] = useState(Boolean(initial.aRequiresCompleteContact));
  const [outOfArea, setOutOfArea] = useState(initial.outOfArea === "b" ? "b" : "c");
  const [notOffered, setNotOffered] = useState(initial.serviceNotOffered === "b" ? "b" : "c");
  const [busy, setBusyState] = useState(false);
  const [error, setError] = useState("");

  function setBusy(v) {
    setBusyState(v);
    if (onBusyChange) onBusyChange(v);
  }

  async function onSave(e) {
    e.preventDefault();
    const parsed = parseInt(months, 10);
    const aMaxMonths = Number.isFinite(parsed) ? Math.min(24, Math.max(1, parsed)) : DEFAULT_SCORING.aMaxMonths;
    setBusy(true);
    setError("");
    try {
      await saveTenantScoring(tenantId, {
        aMaxMonths,
        aRequiresDecisionMaker: requireDM,
        aRequiresCompleteContact: requireContact,
        outOfArea,
        serviceNotOffered: notOffered,
      });
      if (onSaved) onSaved();
      if (onClose) {
        onClose();
      } else {
        setBusy(false);
      }
    } catch (err) {
      console.error("scoring save failed", err);
      setError(t("scoring.saveFailed"));
      setBusy(false);
    }
  }

  return (
    <>
      <h3>{t("scoring.title")}</h3>
      <p className="card-desc">{t("scoring.intro")}</p>
      <form onSubmit={onSave} className="scoring-form">
        <label>
          {t("scoring.aMaxMonths")}
          <input
            type="number"
            min="1"
            max="24"
            step="1"
            value={months}
            onChange={(e) => setMonths(e.target.value)}
          />
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={requireDM} onChange={(e) => setRequireDM(e.target.checked)} />
          {t("scoring.requireDM")}
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={requireContact} onChange={(e) => setRequireContact(e.target.checked)} />
          {t("scoring.requireContact")}
        </label>
        <label>
          {t("scoring.outOfArea")}
          <span className="select-wrap">
            <select value={outOfArea} onChange={(e) => setOutOfArea(e.target.value)}>
              <option value="c">{t("scoring.reject")}</option>
              <option value="b">{t("scoring.keepB")}</option>
            </select>
            <ChevronDown className="select-chevron" size={16} strokeWidth={1.8} aria-hidden />
          </span>
        </label>
        <label>
          {t("scoring.serviceNotOffered")}
          <span className="select-wrap">
            <select value={notOffered} onChange={(e) => setNotOffered(e.target.value)}>
              <option value="c">{t("scoring.reject")}</option>
              <option value="b">{t("scoring.keepB")}</option>
            </select>
            <ChevronDown className="select-chevron" size={16} strokeWidth={1.8} aria-hidden />
          </span>
        </label>
        {error && <p className="confirm-error">{error}</p>}
        <div className="confirm-actions">
          {onClose && (
            <button type="button" className="btn" onClick={onClose} disabled={busy}>{t("cancel")}</button>
          )}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? t("saving") : t("save")}
          </button>
        </div>
      </form>
    </>
  );
}

/** Modal-dialog shape of the scoring settings (pipeline board chip). */
export default function ScoringSettings({ tenantId, scoring, onClose }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="confirm-overlay" onClick={() => !busy && onClose()}>
      <div className="confirm-card scoring-settings" onClick={(e) => e.stopPropagation()}>
        <ScoringSettingsForm
          tenantId={tenantId}
          scoring={scoring}
          onClose={onClose}
          onBusyChange={setBusy}
        />
      </div>
    </div>
  );
}
