import React, { useEffect, useState } from "react";
import {
  STAGES, OWNERS, LOSS_REASONS,
  serviceLabel, sourceLabel, timingLabel,
} from "../lib/constants";
import {
  subscribeActivities, addNote, markOptOut, moveStage, updateLead, fmtDateTime,
} from "../lib/leads";

function Row({ label, children }) {
  return (
    <div className="detail-row">
      <span className="detail-label">{label}</span>
      <span className="detail-value">{children || "—"}</span>
    </div>
  );
}

export default function LeadDetail({ lead, tenantId, actorName, onClose }) {
  const [activities, setActivities] = useState([]);
  const [note, setNote] = useState("");
  const [nextStep, setNextStep] = useState(lead.nextStep || "");
  const [lossReason, setLossReason] = useState(lead.lossReason || "");

  useEffect(() => {
    const unsub = subscribeActivities(tenantId, lead.id, setActivities, (err) =>
      console.error("activities subscription failed", err)
    );
    return unsub;
  }, [tenantId, lead.id]);

  useEffect(() => {
    setNextStep(lead.nextStep || "");
    setLossReason(lead.lossReason || "");
  }, [lead.id, lead.nextStep, lead.lossReason]);

  async function onAddNote(e) {
    e.preventDefault();
    if (!note.trim()) return;
    await addNote(tenantId, lead.id, note.trim(), actorName);
    setNote("");
  }

  async function onOptOut() {
    if (!window.confirm(`Mark ${lead.name} as opted out? This stops all outreach and cannot be undone from here.`)) return;
    await markOptOut(tenantId, lead, actorName);
  }

  async function saveNextStep() {
    await updateLead(tenantId, lead.id, { nextStep });
  }

  async function saveLossReason(value) {
    setLossReason(value);
    await updateLead(tenantId, lead.id, { lossReason: value });
  }

  return (
    <div className="detail-overlay" onClick={onClose}>
      <div className="detail-panel" onClick={(e) => e.stopPropagation()}>
        <header className="detail-head">
          <div>
            <h2>{lead.name || "Unnamed lead"}</h2>
            <div className="detail-sub">
              {lead.businessName || ""} · {sourceLabel(lead.source)} · created {fmtDateTime(lead.createdAt)}
            </div>
          </div>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close">✕</button>
        </header>

        <div className="detail-grid">
          <section>
            <h3>Lead</h3>
            <Row label="Score">
              <span className={`badge badge-${(lead.score || "B").toLowerCase()}`}>{lead.score || "B"}</span>{" "}
              {lead.scoreReason}
            </Row>
            <Row label="Stage">
              <select
                value={lead.stage}
                onChange={(e) => moveStage(tenantId, lead, e.target.value, actorName)}
              >
                {STAGES.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </Row>
            {lead.stage === "lost" && (
              <Row label="Loss reason">
                <select value={lossReason} onChange={(e) => saveLossReason(e.target.value)}>
                  <option value="">Select…</option>
                  {LOSS_REASONS.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </Row>
            )}
            <Row label="Service">{serviceLabel(lead.service)}</Row>
            <Row label="Area">{lead.area}</Row>
            <Row label="Timing">{timingLabel(lead.timing)}</Row>
            <Row label="Decision-maker">
              {lead.decisionMaker === true ? "Yes" : lead.decisionMaker === "access" ? "Has access" : lead.decisionMaker === false ? "No" : "—"}
            </Row>
            <Row label="Urgency">{lead.urgency}</Row>
            <Row label="Owner">
              <select
                value={lead.owner || "Unassigned"}
                onChange={(e) => updateLead(tenantId, lead.id, { owner: e.target.value })}
              >
                {OWNERS.map((o) => (
                  <option key={o} value={o}>{o}</option>
                ))}
              </select>
            </Row>
            <Row label="Summary">{lead.summary}</Row>
            <Row label="Next step">
              <span className="inline-edit">
                <input value={nextStep} onChange={(e) => setNextStep(e.target.value)} />
                <button className="btn btn-small" onClick={saveNextStep}>Save</button>
              </span>
            </Row>
            {lead.appointmentAt && <Row label="Appointment">{fmtDateTime(lead.appointmentAt)}</Row>}
            {lead.appointmentLink && (
              <Row label="Calendar">
                <a href={lead.appointmentLink} target="_blank" rel="noreferrer">Open event</a>
              </Row>
            )}
            {lead.transcriptUrl && (
              <Row label="Transcript">
                <a href={lead.transcriptUrl} target="_blank" rel="noreferrer">Open transcript</a>
              </Row>
            )}
            {lead.recordingUrl && (
              <Row label="Recording">
                <a href={lead.recordingUrl} target="_blank" rel="noreferrer">Open recording</a>
              </Row>
            )}
          </section>

          <section>
            <h3>Contact & consent</h3>
            <Row label="Phone">{lead.phone}</Row>
            <Row label="Email">{lead.email}</Row>
            <Row label="Language">{lead.language}</Row>
            <Row label="Consent basis">{lead.consentBasis}</Row>
            <Row label="Marketing consent">
              {lead.marketingConsent ? `Yes — ${fmtDateTime(lead.marketingConsentAt)} via ${lead.marketingConsentChannel || "—"}` : "No"}
            </Row>
            <Row label="Opt-out">
              {lead.optOut ? (
                <strong className="optout-text">OPTED OUT — do not contact</strong>
              ) : (
                <button className="btn btn-danger btn-small" onClick={onOptOut}>Mark opt-out</button>
              )}
            </Row>
          </section>
        </div>

        <section className="timeline">
          <h3>Activity</h3>
          <form className="note-form" onSubmit={onAddNote}>
            <input
              placeholder="Add a note…"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <button className="btn btn-primary btn-small" type="submit">Add note</button>
          </form>
          <ul className="timeline-list">
            {activities.map((a) => (
              <li key={a.id}>
                <div className="timeline-meta">
                  <span className="timeline-type">{a.type}</span>
                  <span>{fmtDateTime(a.createdAt)}</span>
                  <span>{a.actor || ""}</span>
                </div>
                <div>{a.summary}</div>
                {a.scoreReason && <div className="timeline-sub">{a.scoreReason}</div>}
                {a.transcriptUrl && (
                  <a href={a.transcriptUrl} target="_blank" rel="noreferrer">Transcript</a>
                )}
              </li>
            ))}
            {activities.length === 0 && <li className="timeline-empty">No activity yet.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
