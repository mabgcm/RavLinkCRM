import React, { useRef, useState } from "react";
import { STAGES, makeStageId, serviceLabel, sourceLabel, stageColor } from "../lib/constants";
import { leadAge, moveStage, saveTenantStages, reassignStageLeads } from "../lib/leads";
import Avatar from "./Avatar";

function ScoreBadge({ score }) {
  return <span className={`badge badge-${(score || "B").toLowerCase()}`}>{score || "B"}</span>;
}

// Suppresses the click that can fire right after a drag ends on the same card.
let lastDragEndAt = 0;

export function LeadCard({ lead, tenantId, actorName, onOpen, stages, dragging, onDragBegin, onDragFinish }) {
  const grabBlocked = useRef(false);

  function handleDragStart(e) {
    if (grabBlocked.current) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData("text/plain", lead.id);
    e.dataTransfer.effectAllowed = "move";
    onDragBegin(lead);
  }

  function handleDragEnd() {
    lastDragEndAt = Date.now();
    onDragFinish();
  }

  return (
    <div
      className={`lead-card${dragging ? " lead-card-dragging" : ""}`}
      draggable
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onClick={() => {
        if (Date.now() - lastDragEndAt < 200) return;
        onOpen(lead);
      }}
    >
      <div className="lead-card-top">
        <Avatar name={lead.name} businessName={lead.businessName} size={32} />
        <strong className="lead-card-name">{lead.name || "Unnamed"}</strong>
        <ScoreBadge score={lead.score} />
      </div>
      {lead.businessName && <div className="lead-card-biz">{lead.businessName}</div>}
      <div className="lead-card-meta">
        {serviceLabel(lead.service)} · {lead.area || "—"}
      </div>
      {lead.nextStep && <div className="lead-card-next">→ Next: {lead.nextStep}</div>}
      <div className="lead-card-foot">
        <span className="source-chip">{sourceLabel(lead.source)}</span>
        <span className="lead-card-age">{leadAge(lead.createdAt)}</span>
        {lead.optOut && <span className="optout-tag">OPTED OUT</span>}
      </div>
      <div
        className="lead-card-actions"
        onClick={(e) => e.stopPropagation()}
        onMouseDownCapture={(e) => {
          // Grabbing the stage dropdown must not start a card drag.
          grabBlocked.current = Boolean(e.target.closest("select"));
        }}
      >
        <select
          aria-label="Move stage"
          value={lead.stage}
          onChange={(e) => moveStage(tenantId, lead, e.target.value, actorName)}
        >
          {!stages.some((s) => s.id === lead.stage) && (
            <option value={lead.stage}>{lead.stage}</option>
          )}
          {stages.map((s) => (
            <option key={s.id} value={s.id}>
              Move to: {s.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/**
 * Stage manager — full control over the tenant's pipeline columns:
 * add (with position), rename (label only; ids are stable), reorder,
 * and delete. Deleting a stage with leads in it first moves those leads
 * to a stage the user picks. Every change saves the tenant's stage list
 * immediately (rules allow members to update only that field).
 */
function StageManager({ tenantId, stages, leads, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [drafts, setDrafts] = useState({}); // stageId -> edited label
  const [newName, setNewName] = useState("");
  const [newPos, setNewPos] = useState("end"); // "end" or a stage id = insert before it
  const [deleteTarget, setDeleteTarget] = useState(null); // stage object
  const [moveTo, setMoveTo] = useState("");

  const countOf = (id) => leads.filter((l) => l.stage === id).length;

  async function save(next, after) {
    setBusy(true);
    setError("");
    try {
      await saveTenantStages(tenantId, next);
      if (after) after();
    } catch (err) {
      console.error("stage save failed", err);
      setError("Could not save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function commitRename(stage) {
    const label = (drafts[stage.id] != null ? drafts[stage.id] : stage.label).trim();
    if (!label || label === stage.label) {
      setDrafts((d) => ({ ...d, [stage.id]: stage.label }));
      return;
    }
    save(stages.map((s) => (s.id === stage.id ? { ...s, label } : s)));
  }

  function reorder(index, dir) {
    const j = index + dir;
    if (j < 0 || j >= stages.length) return;
    const next = [...stages];
    const [item] = next.splice(index, 1);
    next.splice(j, 0, item);
    save(next);
  }

  function submitAdd(e) {
    e.preventDefault();
    const label = newName.trim();
    if (!label) {
      setError("Enter a stage name.");
      return;
    }
    if (stages.some((s) => s.label.toLowerCase() === label.toLowerCase())) {
      setError("A stage with that name already exists.");
      return;
    }
    const stage = { id: makeStageId(label, stages), label };
    const next = [...stages];
    if (newPos === "end") next.push(stage);
    else next.splice(next.findIndex((s) => s.id === newPos), 0, stage);
    save(next, () => {
      setNewName("");
      setNewPos("end");
    });
  }

  function askDelete(stage) {
    setError("");
    setDeleteTarget(stage);
    const others = stages.filter((s) => s.id !== stage.id);
    setMoveTo(others.length ? others[0].id : "");
  }

  async function confirmDelete() {
    const stage = deleteTarget;
    const count = countOf(stage.id);
    setBusy(true);
    setError("");
    try {
      if (count > 0) {
        if (!moveTo) throw new Error("no-target-stage");
        await reassignStageLeads(tenantId, stage.id, moveTo);
      }
      await saveTenantStages(tenantId, stages.filter((s) => s.id !== stage.id));
      setDeleteTarget(null);
    } catch (err) {
      console.error("stage delete failed", err);
      setError("Could not delete the stage. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="confirm-overlay" onClick={() => !busy && onClose()}>
      <div className="confirm-card stage-manager" onClick={(e) => e.stopPropagation()}>
        {!deleteTarget ? (
          <>
            <h3>Pipeline stages</h3>
            <p>Rename, reorder, add or delete columns. Changes apply to your whole team right away.</p>
            <div className="stage-list">
              {stages.map((stage, i) => (
                <div className="stage-row" key={stage.id}>
                  <input
                    value={drafts[stage.id] != null ? drafts[stage.id] : stage.label}
                    onChange={(e) => setDrafts((d) => ({ ...d, [stage.id]: e.target.value }))}
                    onBlur={() => commitRename(stage)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                    aria-label="Stage name"
                  />
                  <span className="stage-count">{countOf(stage.id)}</span>
                  <button className="btn btn-small" onClick={() => reorder(i, -1)} disabled={busy || i === 0} aria-label="Move up">↑</button>
                  <button className="btn btn-small" onClick={() => reorder(i, 1)} disabled={busy || i === stages.length - 1} aria-label="Move down">↓</button>
                  <button
                    className="btn btn-danger btn-small"
                    onClick={() => askDelete(stage)}
                    disabled={busy || stages.length <= 1}
                    title={stages.length <= 1 ? "The last stage cannot be deleted" : "Delete stage"}
                  >
                    Delete
                  </button>
                </div>
              ))}
            </div>
            <form onSubmit={submitAdd} className="stage-add-form">
              <input
                placeholder="New stage name — e.g. Follow-up"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
              <select value={newPos} onChange={(e) => setNewPos(e.target.value)} aria-label="Position">
                <option value="end">At the end</option>
                {stages.map((s) => (
                  <option key={s.id} value={s.id}>Before: {s.label}</option>
                ))}
              </select>
              <button type="submit" className="btn btn-primary" disabled={busy}>Add stage</button>
            </form>
            {error && <p className="confirm-error">{error}</p>}
            <div className="confirm-actions">
              <button className="btn" onClick={onClose} disabled={busy}>Done</button>
            </div>
          </>
        ) : (
          <>
            <h3>Delete “{deleteTarget.label}”?</h3>
            {countOf(deleteTarget.id) > 0 ? (
              <>
                <p>
                  This stage has <strong>{countOf(deleteTarget.id)} lead(s)</strong>. They are not
                  deleted — they move to the stage you pick:
                </p>
                <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} aria-label="Move leads to">
                  {stages
                    .filter((s) => s.id !== deleteTarget.id)
                    .map((s) => (
                      <option key={s.id} value={s.id}>{s.label}</option>
                    ))}
                </select>
              </>
            ) : (
              <p>This stage is empty. Deleting it only removes the column.</p>
            )}
            {deleteTarget.id === "new" && (
              <p className="confirm-error">
                Heads-up: new leads arrive into “New”. Without that column they will land in an
                “Unknown stage” column until you add “New” back.
              </p>
            )}
            {error && <p className="confirm-error">{error}</p>}
            <div className="confirm-actions">
              <button className="btn" onClick={() => setDeleteTarget(null)} disabled={busy}>Cancel</button>
              <button className="btn btn-danger-solid" onClick={confirmDelete} disabled={busy}>
                {busy ? "Deleting…" : "Delete stage"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function PipelineBoard({ leads, tenantId, actorName, onOpen, stages = STAGES }) {
  // Mobile only (CSS-gated): a stage switcher shows one column at a time.
  // Defaults to the first stage that has leads; desktop ignores this state.
  const firstWithLeads = stages.find((s) => leads.some((l) => l.stage === s.id));
  const [mobileStage, setMobileStage] = useState(null);
  const activeMobileStage = mobileStage || (firstWithLeads ? firstWithLeads.id : "new");

  // Drag & drop between stage columns (desktop pointer flow; the dropdown
  // on each card remains as the fallback and the touch path).
  const [dragLead, setDragLead] = useState(null);
  const [dragOverStage, setDragOverStage] = useState(null);

  function handleDrop(e, stage) {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain") || (dragLead && dragLead.id);
    const lead = leads.find((l) => l.id === id);
    setDragLead(null);
    setDragOverStage(null);
    if (lead && lead.stage !== stage.id) {
      moveStage(tenantId, lead, stage.id, actorName);
    }
  }

  const [showManager, setShowManager] = useState(false);

  // Leads whose stage is not in the tenant's list (e.g. the stage was
  // removed elsewhere) still get a column — a lead must never disappear.
  const knownIds = new Set(stages.map((s) => s.id));
  const orphanStages = [...new Set(leads.map((l) => l.stage).filter((id) => id && !knownIds.has(id)))];

  function renderColumn(stage, label, isOrphan) {
    const inStage = leads.filter((l) => l.stage === stage.id);
    const isDropTarget = !isOrphan && dragLead && dragOverStage === stage.id && dragLead.stage !== stage.id;
    return (
      <section
        className={`board-col${stage.id === activeMobileStage ? " board-col-active" : ""}${isDropTarget ? " board-col-drop" : ""}`}
        key={stage.id}
        onDragOver={(e) => {
          if (!dragLead || isOrphan) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setDragOverStage(stage.id);
        }}
        onDragLeave={() => {
          if (dragOverStage === stage.id) setDragOverStage(null);
        }}
        onDrop={isOrphan ? undefined : (e) => handleDrop(e, stage)}
      >
        <header className="board-col-head">
          <span className="board-col-title">
            {!isOrphan && <span className="stage-dot" style={{ background: stageColor(stage.id, stages) }} />}
            {label}
          </span>
          <span className="count">{inStage.length}</span>
        </header>
        <div className="board-col-body">
          {inStage.map((lead) => (
            <LeadCard
              key={lead.id}
              lead={lead}
              tenantId={tenantId}
              actorName={actorName}
              onOpen={onOpen}
              stages={stages}
              dragging={Boolean(dragLead && dragLead.id === lead.id)}
              onDragBegin={setDragLead}
              onDragFinish={() => {
                setDragLead(null);
                setDragOverStage(null);
              }}
            />
          ))}
          {inStage.length === 0 && <div className="board-empty">No leads</div>}
        </div>
      </section>
    );
  }

  return (
    <div className="board-wrap">
      <div className="board-switcher" role="tablist" aria-label="Pipeline stage">
        {stages.map((stage) => {
          const count = leads.filter((l) => l.stage === stage.id).length;
          return (
            <button
              key={stage.id}
              role="tab"
              aria-selected={stage.id === activeMobileStage}
              className={`board-chip${stage.id === activeMobileStage ? " active" : ""}`}
              onClick={() => setMobileStage(stage.id)}
            >
              {stage.label} <span className="board-chip-count">{count}</span>
              <span className="stage-dot" style={{ background: stageColor(stage.id, stages) }} />
            </button>
          );
        })}
        <button className="board-chip board-chip-add" onClick={() => setShowManager(true)} aria-label="Manage stages">
          ⚙
        </button>
      </div>
      <div className="board">
        {stages.map((stage) => renderColumn(stage, stage.label, false))}
        {orphanStages.map((id) => renderColumn({ id }, `Unknown stage (${id})`, true))}
        <section className="board-col board-add-col">
          <button className="board-add-btn" onClick={() => setShowManager(true)}>
            ⚙ Stages
          </button>
        </section>
      </div>

      {showManager && (
        <StageManager
          tenantId={tenantId}
          stages={stages}
          leads={leads}
          onClose={() => setShowManager(false)}
        />
      )}
    </div>
  );
}
