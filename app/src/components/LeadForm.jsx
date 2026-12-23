import React, { useState } from "react";
import { SERVICES, SERVICE_AREAS, TIMING_OPTIONS, OWNERS, SCORES } from "../lib/constants";
import { createLead } from "../lib/leads";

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
    if (!form.name.trim()) return setError("Name is required.");
    if (!form.phone.trim() && !form.email.trim())
      return setError("At least one contact channel (phone or email) is required.");
    if (!form.scoreReason.trim())
      return setError("Score reason is required — every score must be explainable.");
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
      setError("Could not save the lead. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="detail-overlay" onClick={onClose}>
      <div className="detail-panel form-panel" onClick={(e) => e.stopPropagation()}>
        <header className="detail-head">
          <h2>Add lead</h2>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close">✕</button>
        </header>

        {duplicate && (
          <div className="dup-warning">
            This contact already exists: <strong>{duplicate.name}</strong>
            {duplicate.businessName ? ` (${duplicate.businessName})` : ""}. No new lead was created.
            <button
              className="btn btn-small"
              onClick={() => {
                onClose();
                onOpenLead(duplicate);
              }}
            >
              Open existing lead
            </button>
          </div>
        )}
        {error && <div className="form-error">{error}</div>}

        <form className="lead-form" onSubmit={onSubmit}>
          <label>Name *<input value={form.name} onChange={set("name")} required /></label>
          <label>Business name<input value={form.businessName} onChange={set("businessName")} /></label>
          <label>Phone<input value={form.phone} onChange={set("phone")} placeholder="+1 …" /></label>
          <label>Email<input type="email" value={form.email} onChange={set("email")} /></label>
          <label>
            Service
            <select value={form.service} onChange={set("service")}>
              <option value="">Select…</option>
              {SERVICES.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          </label>
          <label>
            Area
            <select value={form.area} onChange={set("area")}>
              <option value="">Select…</option>
              {SERVICE_AREAS.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </label>
          <label>
            Timing
            <select value={form.timing} onChange={set("timing")}>
              {TIMING_OPTIONS.map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
          </label>
          <label>
            Decision-maker
            <select value={form.decisionMaker} onChange={set("decisionMaker")}>
              <option value="">Unknown</option>
              <option value="true">Yes</option>
              <option value="access">Has access</option>
              <option value="false">No</option>
            </select>
          </label>
          <label>
            Budget signal
            <select value={form.budgetSignal} onChange={set("budgetSignal")}>
              <option value="unknown">Unknown</option>
              <option value="yes">Yes</option>
              <option value="range">Gave a range</option>
              <option value="no">No</option>
            </select>
          </label>
          <label>
            Urgency
            <select value={form.urgency} onChange={set("urgency")}>
              <option value="normal">Normal</option>
              <option value="soon">Soon</option>
              <option value="urgent">Urgent</option>
            </select>
          </label>
          <label>
            Score
            <select value={form.score} onChange={set("score")}>
              {SCORES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Owner
            <select value={form.owner} onChange={set("owner")}>
              {OWNERS.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </label>
          <label className="span2">Score reason *<input value={form.scoreReason} onChange={set("scoreReason")} placeholder="One line — why this score" /></label>
          <label className="span2">Need summary<textarea rows={3} value={form.summary} onChange={set("summary")} /></label>
          <label className="span2">Next step<input value={form.nextStep} onChange={set("nextStep")} placeholder="e.g. Call back tomorrow 10:00" /></label>
          <label>How did they hear about us?<input value={form.sourceDetail} onChange={set("sourceDetail")} /></label>
          <label>
            Language
            <select value={form.language} onChange={set("language")}>
              <option value="EN">EN</option>
              <option value="TR">TR</option>
            </select>
          </label>
          <label className="checkbox span2">
            <input type="checkbox" checked={form.marketingConsent} onChange={set("marketingConsent")} />
            Marketing consent given (CASL) — may receive occasional content/offers
          </label>
          <div className="form-actions span2">
            <button className="btn" type="button" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save lead"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
