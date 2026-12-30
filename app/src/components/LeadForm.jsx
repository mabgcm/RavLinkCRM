import React, { useState } from "react";
import { X } from "lucide-react";
import { SERVICES, SERVICE_AREAS, TIMING_OPTIONS, OWNERS, SCORES } from "../lib/constants";
import { createLead } from "../lib/leads";
import { useLang, labelOr } from "../lib/i18n";

const EMPTY = {
  name: "",
  businessName: "",
  phone: "",
  email: "",
  area: "",
  service: "",
  sourceDetail: "",
  summary: "",
  timing: "unknown",
  decisionMaker: "",
  budgetSignal: "unknown",
  urgency: "normal",
  score: "B",
  scoreReason: "",
  nextStep: "",
  owner: "Unassigned",
  language: "EN",
  marketingConsent: false,
};

export default function LeadForm({ tenantId, actorName, onClose, onOpenLead }) {
  const { t } = useLang();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");
  const [duplicate, setDuplicate] = useState(null);
  const [busy, setBusy] = useState(false);

  const set = (k) => (e) => {
    const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [k]: v }));
  };

  async function onSubmit(e) {
    e.preventDefault();
    setError("");
    setDuplicate(null);
    if (!form.name.trim()) return setError(t("form.nameRequired"));
    if (!form.phone.trim() && !form.email.trim())
      return setError(t("form.contactRequired"));
    if (!form.scoreReason.trim())
      return setError(t("form.scoreReasonRequired"));
    setBusy(true);
    try {
      const normalized = {
        ...form,
        decisionMaker:
          form.decisionMaker === "true" ? true : form.decisionMaker === "false" ? false : form.decisionMaker === "access" ? "access" : "",
      };
      const result = await createLead(tenantId, normalized, actorName);
      if (result.duplicate) {
        setDuplicate(result.duplicate);
      } else {
        onClose();
      }
    } catch (err) {
      console.error(err);
      setError(t("form.saveError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="detail-overlay" onClick={onClose}>
      <div className="detail-panel form-panel" onClick={(e) => e.stopPropagation()}>
        <header className="detail-head">
          <h2>{t("form.title")}</h2>
          <button className="btn btn-ghost detail-close" onClick={onClose} aria-label={t("close")}><X size={20} strokeWidth={1.8} aria-hidden /></button>
        </header>

        {duplicate && (
          <div className="dup-warning">
            {t("form.duplicatePrefix")} <strong>{duplicate.name}</strong>
            {duplicate.businessName ? ` (${duplicate.businessName})` : ""}. {t("form.duplicateSuffix")}
            <button
              className="btn btn-small"
              onClick={() => {
                onClose();
                onOpenLead(duplicate);
              }}
            >
              {t("form.openExisting")}
            </button>
          </div>
        )}
        {error && <div className="form-error">{error}</div>}

        <form className="lead-form" onSubmit={onSubmit}>
          <label>{t("form.name")}<input value={form.name} onChange={set("name")} required /></label>
          <label>{t("form.businessName")}<input value={form.businessName} onChange={set("businessName")} /></label>
          <label>{t("form.phone")}<input value={form.phone} onChange={set("phone")} placeholder="+1 …" /></label>
          <label>{t("form.email")}<input type="email" value={form.email} onChange={set("email")} /></label>
          <label>
            {t("form.service")}
            <select value={form.service} onChange={set("service")}>
              <option value="">{t("selectPlaceholder")}</option>
              {SERVICES.map((s) => (
                <option key={s.id} value={s.id}>{labelOr(t, `service.${s.id}`, s.label)}</option>
              ))}
            </select>
          </label>
          <label>
            {t("form.area")}
            <select value={form.area} onChange={set("area")}>
              <option value="">{t("selectPlaceholder")}</option>
              {SERVICE_AREAS.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </label>
          <label>
            {t("form.timing")}
            <select value={form.timing} onChange={set("timing")}>
              {TIMING_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>{labelOr(t, `timing.${opt.id}`, opt.label)}</option>
              ))}
            </select>
          </label>
          <label>
            {t("form.decisionMaker")}
            <select value={form.decisionMaker} onChange={set("decisionMaker")}>
              <option value="">{t("form.unknown")}</option>
              <option value="true">{t("yes")}</option>
              <option value="access">{t("detail.hasAccess")}</option>
              <option value="false">{t("no")}</option>
            </select>
          </label>
          <label>
            {t("form.budgetSignal")}
            <select value={form.budgetSignal} onChange={set("budgetSignal")}>
              <option value="unknown">{t("form.unknown")}</option>
              <option value="yes">{t("form.budgetYes")}</option>
              <option value="range">{t("form.budgetRange")}</option>
              <option value="no">{t("form.budgetNo")}</option>
            </select>
          </label>
          <label>
            {t("form.urgency")}
            <select value={form.urgency} onChange={set("urgency")}>
              <option value="normal">{t("form.urgencyNormal")}</option>
              <option value="soon">{t("form.urgencySoon")}</option>
              <option value="urgent">{t("form.urgencyUrgent")}</option>
            </select>
          </label>
          <label>
            {t("form.score")}
            <select value={form.score} onChange={set("score")}>
              {SCORES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            {t("form.owner")}
            <select value={form.owner} onChange={set("owner")}>
              {OWNERS.map((o) => (
                <option key={o} value={o}>{o === "Unassigned" ? t("detail.unassigned") : o}</option>
              ))}
            </select>
          </label>
          <label className="span2">{t("form.scoreReason")}<input value={form.scoreReason} onChange={set("scoreReason")} placeholder={t("form.scoreReasonPlaceholder")} /></label>
          <label className="span2">{t("form.needSummary")}<textarea rows={3} value={form.summary} onChange={set("summary")} /></label>
          <label className="span2">{t("form.nextStep")}<input value={form.nextStep} onChange={set("nextStep")} placeholder={t("form.nextStepPlaceholder")} /></label>
          <label>{t("form.sourceDetail")}<input value={form.sourceDetail} onChange={set("sourceDetail")} /></label>
          <label>
            {t("form.language")}
            <select value={form.language} onChange={set("language")}>
              <option value="EN">{t("leadLang.EN")}</option>
              <option value="TR">{t("leadLang.TR")}</option>
            </select>
          </label>
          <label className="checkbox span2">
            <input type="checkbox" checked={form.marketingConsent} onChange={set("marketingConsent")} />
            {t("form.marketingConsentLabel")}
          </label>
          <div className="form-actions span2">
            <button className="btn" type="button" onClick={onClose}>{t("cancel")}</button>
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? t("saving") : t("form.saveLead")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
