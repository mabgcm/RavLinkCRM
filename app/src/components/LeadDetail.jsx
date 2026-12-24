import React, { useEffect, useState } from "react";
import {
  STAGES, OWNERS, LOSS_REASONS,
  serviceLabel, sourceLabel, timingLabel, stageColor,
} from "../lib/constants";
import {
  subscribeActivities, subscribeCalls, fetchTranscript,
  addNote, markOptOut, moveStage, updateLead, deleteLead, fmtDateTime,
} from "../lib/leads";
import Avatar from "./Avatar";

function Row({ label, children }) {
  return (
    <div className="detail-row">
      <span className="detail-label">{label}</span>
      <span className="detail-value">{children || "—"}</span>
    </div>
  );
}

/**
 * Stage tracker (Monday/HubSpot pattern): the lead's progress through the
 * pipeline as a segmented bar under the detail header. Clicking a segment
 * moves the lead to that stage.
 */
function StageTracker({ stages, currentId, onMove }) {
  const idx = stages.findIndex((s) => s.id === currentId);
  if (idx < 0) return null;
  return (
    <div className="stage-tracker" role="tablist" aria-label="Pipeline stage">
      {stages.map((s, i) => {
        const state = i < idx ? "done" : i === idx ? "current" : "todo";
        return (
          <button
            key={s.id}
            role="tab"
            aria-selected={state === "current"}
            className={`stage-step stage-step-${state}`}
            style={state === "current" ? { background: stageColor(s.id, stages), borderColor: stageColor(s.id, stages) } : undefined}
            onClick={() => state !== "current" && onMove(s.id)}
            title={state === "current" ? s.label : `Move to ${s.label}`}
          >
            {s.label}
          </button>
        );
      })}
    </div>
  );
}

function fmtSecs(secs) {
  if (typeof secs !== "number") return "";
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Chat-style rendering of transcript turns: agent left, caller right. */
function TranscriptThread({ turns }) {
  if (!turns.length) return <div className="transcript-note">No transcript turns were captured for this call.</div>;
  return (
    <div className="transcript-thread">
      {turns.map((t, i) => (
        <div key={i} className={`tt-row ${t.role === "agent" ? "agent" : "user"}`}>
          <div className="tt-meta">
            {t.role === "agent" ? "Agent" : "Caller"}
            {fmtSecs(t.secs) ? ` · ${fmtSecs(t.secs)}` : ""}
          </div>
          <div className="tt-bubble">{t.text}</div>
        </div>
      ))}
    </div>
  );
}

/**
 * "View transcript" toggle for one call in the timeline. Renders the turns
 * stored on the call record when present; otherwise fetches them through
 * the getTranscript function (501 → friendly note + ElevenLabs link).
 */
function CallTranscript({ tenantId, conversationId, storedTurns, transcriptUrl }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState({ status: "idle", turns: null });

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (!next || storedTurns || state.status !== "idle") return;
    setState({ status: "loading", turns: null });
    try {
      const { status, body } = await fetchTranscript(tenantId, conversationId);
      if (status === 200 && body && Array.isArray(body.turns)) {
        setState({ status: "ready", turns: body.turns });
      } else if (status === 501) {
        setState({ status: "not-configured", turns: null });
      } else {
        setState({ status: "error", turns: null });
      }
    } catch {
      setState({ status: "error", turns: null });
    }
  }

  return (
    <div className="transcript">
      <button type="button" className="btn btn-small" onClick={toggle}>
        {open ? "Hide transcript" : "View transcript"}
      </button>
      {open && storedTurns && <TranscriptThread turns={storedTurns} />}
      {open && !storedTurns && state.status === "loading" && (
        <div className="transcript-note">Loading transcript…</div>
      )}
      {open && !storedTurns && state.status === "ready" && (
        <TranscriptThread turns={state.turns || []} />
      )}
      {open && !storedTurns && state.status === "not-configured" && (
        <div className="transcript-note">Transcript fetch is not configured yet.</div>
      )}
      {open && !storedTurns && state.status === "error" && (
        <div className="transcript-note">Could not load the transcript.</div>
      )}
    </div>
  );
}

/**
 * "View source" toggle for one activity: the raw material the lead came
 * from, stored on the activity at intake — the WhatsApp conversation,
 * the website form's answers, or the email itself.
 */
function SourceContent({ content }) {
  const [open, setOpen] = useState(false);
  if (!content || !content.type) return null;
  return (
    <div className="transcript">
      <button type="button" className="btn btn-small" onClick={() => setOpen(!open)}>
        {open ? "Hide source" : "View source"}
      </button>
      {open && content.type === "whatsapp" && (
        <div className="transcript-thread">
          {(content.turns || []).map((t, i) => (
            <div key={i} className={`tt-row ${t.role === "assistant" ? "agent" : "user"}`}>
              <div className="tt-meta">{t.role === "assistant" ? "Assistant" : "Customer"}</div>
              <div className="tt-bubble">{t.text}</div>
            </div>
          ))}
          {(content.turns || []).length === 0 && (
            <div className="transcript-note">No messages were captured for this conversation.</div>
          )}
        </div>
      )}
      {open && content.type === "form" && (
        <div className="source-fields">
          {(content.fields || []).map((f, i) => (
            <div className="detail-row" key={i}>
              <span className="detail-label">{f.label}</span>
              <span className="detail-value">{f.value}</span>
            </div>
          ))}
        </div>
      )}
      {open && content.type === "email" && (
        <div className="source-email">
          <div className="detail-row">
            <span className="detail-label">From</span>
            <span className="detail-value">{content.from || "—"}</span>
          </div>
          <div className="detail-row">
            <span className="detail-label">Subject</span>
            <span className="detail-value">{content.subject || "—"}</span>
          </div>
          {content.date && (
            <div className="detail-row">
              <span className="detail-label">Date</span>
              <span className="detail-value">{content.date}</span>
            </div>
          )}
          <div className="source-email-body">{content.body}</div>
        </div>
      )}
    </div>
  );
}

/** Match a timeline activity to its call record (by conversation id, else by transcript link). */
function findCall(activity, calls) {  if (activity.elevenLabsConversationId) {
    return calls.find((c) => c.elevenLabsConversationId === activity.elevenLabsConversationId) || null;
  }
  if (activity.transcriptUrl) {
    return calls.find((c) => c.transcriptUrl && c.transcriptUrl === activity.transcriptUrl) || null;
  }
  return null;
}

/** Conversation id for an activity: stored field, matched call, or parsed from the ElevenLabs link. */
function conversationIdOf(activity, call) {
  if (activity.elevenLabsConversationId) return activity.elevenLabsConversationId;
  if (call && call.elevenLabsConversationId) return call.elevenLabsConversationId;
  const m = (activity.transcriptUrl || "").match(/conversations\/([^/?#]+)/);
  return m ? m[1] : "";
}

export default function LeadDetail({ lead, tenantId, actorName, onClose, stages = STAGES }) {
  const [activities, setActivities] = useState([]);
  const [calls, setCalls] = useState([]);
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
    const unsub = subscribeCalls(tenantId, lead.id, setCalls, (err) =>
      console.error("calls subscription failed", err)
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

  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  function askDelete() {
    setDeleteError("");
    setConfirmingDelete(true);
  }

  async function confirmDelete() {
    setDeleting(true);
    try {
      await deleteLead(tenantId, lead.id);
      onClose();
    } catch (err) {
      console.error("delete lead failed", err);
      setDeleting(false);
      setDeleteError("Could not delete this lead. Please try again.");
    }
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
          <div className="detail-title">
            <Avatar name={lead.name} businessName={lead.businessName} size={44} />
            <div>
              <h2>{lead.name || "Unnamed lead"}</h2>
              <div className="detail-sub">
                {lead.businessName || ""} · {sourceLabel(lead.source)} · created {fmtDateTime(lead.createdAt)}
              </div>
            </div>
          </div>
          <button className="btn btn-ghost detail-close" onClick={onClose} aria-label="Close">✕</button>
        </header>

        <StageTracker
          stages={stages}
          currentId={lead.stage}
          onMove={(stageId) => moveStage(tenantId, lead, stageId, actorName)}
        />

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
                {!stages.some((s) => s.id === lead.stage) && (
                  <option value={lead.stage}>{lead.stage}</option>
                )}
                {stages.map((s) => (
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
            <Row label="Delete">
              <button className="btn btn-danger btn-small" onClick={askDelete}>
                Delete lead
              </button>{" "}
              <span className="timeline-sub">Permanent — removes the lead, its activity and call records.</span>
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
            {activities.map((a) => {
              const call = findCall(a, calls);
              const convId = conversationIdOf(a, call);
              return (
                <li key={a.id}>
                  <div className="timeline-meta">
                    <span className="timeline-type">{a.type}</span>
                    <span>{fmtDateTime(a.createdAt)}</span>
                    <span>{a.actor || ""}</span>
                  </div>
                  <div>{a.summary}</div>
                  {a.scoreReason && <div className="timeline-sub">{a.scoreReason}</div>}
                  {convId && (
                    <CallTranscript
                      tenantId={tenantId}
                      conversationId={convId}
                      storedTurns={call && call.transcriptTurns ? call.transcriptTurns : null}
                      transcriptUrl={a.transcriptUrl || call?.transcriptUrl || lead.transcriptUrl || ""}
                    />
                  )}
                  {a.sourceContent && <SourceContent content={a.sourceContent} />}
                </li>
              );
            })}
            {activities.length === 0 && <li className="timeline-empty">No activity yet.</li>}
          </ul>
        </section>
      </div>

      {confirmingDelete && (
        <div className="confirm-overlay" onClick={() => !deleting && setConfirmingDelete(false)}>
          <div className="confirm-card" onClick={(e) => e.stopPropagation()}>
            <h3>Delete this lead?</h3>
            <p>
              <strong>{lead.name || "This lead"}</strong> will be permanently deleted,
              together with its activity history and call records. This cannot be undone.
            </p>
            {deleteError && <p className="confirm-error">{deleteError}</p>}
            <div className="confirm-actions">
              <button className="btn" onClick={() => setConfirmingDelete(false)} disabled={deleting}>
                Cancel
              </button>
              <button className="btn btn-danger-solid" onClick={confirmDelete} disabled={deleting}>
                {deleting ? "Deleting…" : "Delete permanently"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
