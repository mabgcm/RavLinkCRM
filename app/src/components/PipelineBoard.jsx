import React, { useRef, useState } from "react";
import { STAGES, makeStageId, serviceLabel, sourceLabel } from "../lib/constants";
import { leadAge, moveStage, saveTenantStages } from "../lib/leads";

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
        <strong>{lead.name || "Unnamed"}</strong>
        <ScoreBadge score={lead.score} />
      </div>
      {lead.businessName && <div className="lead-card-biz">{lead.businessName}</div>}
      <div className="lead-card-meta">
        {serviceLabel(lead.service)} · {sourceLabel(lead.source)}
      </div>
      <div className="lead-card-meta">
        {lead.area || "—"} · {leadAge(lead.createdAt)}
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

  // Add-a-stage dialog (the tenant's list is stored on the tenant doc).
  const [showAddStage, setShowAddStage] = useState(false);
  const [newStageName, setNewStageName] = useState("");
  const [addError, setAddError] = useState("");
  const [addingStage, setAddingStage] = useState(false);

  function openAddStage() {
    setNewStageName("");
    setAddError("");
    setShowAddStage(true);
  }

  async function submitAddStage(e) {
    e.preventDefault();
    const label = newStageName.trim();
    if (!label) {
      setAddError("Enter a stage name.");
      return;
    }
    if (stages.some((s) => s.label.toLowerCase() === label.toLowerCase())) {
      setAddError("A stage with that name already exists.");
      return;
    }
    setAddingStage(true);
    try {
      await saveTenantStages(tenantId, [...stages, { id: makeStageId(label, stages), label }]);
      setShowAddStage(false);
    } catch (err) {
      console.error("add stage failed", err);
      setAddError("Could not save the stage. Please try again.");
    } finally {
      setAddingStage(false);
    }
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
            </button>
          );
        })}
        <button className="board-chip board-chip-add" onClick={openAddStage} aria-label="Add stage">
          +
        </button>
      </div>
      <div className="board">
        {stages.map((stage) => {
          const inStage = leads.filter((l) => l.stage === stage.id);
          const isDropTarget = dragLead && dragOverStage === stage.id && dragLead.stage !== stage.id;
          return (
            <section
              className={`board-col${stage.id === activeMobileStage ? " board-col-active" : ""}${isDropTarget ? " board-col-drop" : ""}`}
              key={stage.id}
              onDragOver={(e) => {
                if (!dragLead) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setDragOverStage(stage.id);
              }}
              onDragLeave={() => {
                if (dragOverStage === stage.id) setDragOverStage(null);
              }}
              onDrop={(e) => handleDrop(e, stage)}
            >
              <header className="board-col-head">
                {stage.label} <span className="count">{inStage.length}</span>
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
        })}
        <section className="board-col board-add-col">
          <button className="board-add-btn" onClick={openAddStage}>
            + Add stage
          </button>
        </section>
      </div>

      {showAddStage && (
        <div className="confirm-overlay" onClick={() => !addingStage && setShowAddStage(false)}>
          <div className="confirm-card" onClick={(e) => e.stopPropagation()}>
            <h3>New stage</h3>
            <form onSubmit={submitAddStage}>
              <p>Add a new column to your pipeline. It appears on the board right away and leads can be moved into it.</p>
              <input
                autoFocus
                placeholder="Stage name — e.g. Follow-up"
                value={newStageName}
                onChange={(e) => setNewStageName(e.target.value)}
              />
              {addError && <p className="confirm-error">{addError}</p>}
              <div className="confirm-actions">
                <button type="button" className="btn" onClick={() => setShowAddStage(false)} disabled={addingStage}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={addingStage}>
                  {addingStage ? "Adding…" : "Add stage"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
