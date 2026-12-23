import React, { useState } from "react";
import { STAGES, serviceLabel, sourceLabel } from "../lib/constants";
import { leadAge, moveStage } from "../lib/leads";

function ScoreBadge({ score }) {
  return <span className={`badge badge-${(score || "B").toLowerCase()}`}>{score || "B"}</span>;
}

export function LeadCard({ lead, tenantId, actorName, onOpen }) {
  return (
    <div className="lead-card" onClick={() => onOpen(lead)}>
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
      <div className="lead-card-actions" onClick={(e) => e.stopPropagation()}>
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
          return (
            <section
              className={`board-col${stage.id === activeMobileStage ? " board-col-active" : ""}`}
              key={stage.id}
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
