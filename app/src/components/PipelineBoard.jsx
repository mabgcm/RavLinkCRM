import React, { useRef, useState } from "react";
import { STAGES, serviceLabel, sourceLabel } from "../lib/constants";
import { leadAge, moveStage } from "../lib/leads";

function ScoreBadge({ score }) {
  return <span className={`badge badge-${(score || "B").toLowerCase()}`}>{score || "B"}</span>;
}

// Suppresses the click that can fire right after a drag ends on the same card.
let lastDragEndAt = 0;

export function LeadCard({ lead, tenantId, actorName, onOpen, dragging, onDragBegin, onDragFinish }) {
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
          {STAGES.map((s) => (
            <option key={s.id} value={s.id}>
              Move to: {s.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

export default function PipelineBoard({ leads, tenantId, actorName, onOpen }) {
  // Mobile only (CSS-gated): a stage switcher shows one column at a time.
  // Defaults to the first stage that has leads; desktop ignores this state.
  const firstWithLeads = STAGES.find((s) => leads.some((l) => l.stage === s.id));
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

  return (
    <div className="board-wrap">
      <div className="board-switcher" role="tablist" aria-label="Pipeline stage">
        {STAGES.map((stage) => {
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
      </div>
      <div className="board">
        {STAGES.map((stage) => {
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
      </div>
    </div>
  );
}
