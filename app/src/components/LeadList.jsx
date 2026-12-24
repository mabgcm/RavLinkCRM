import React from "react";
import { STAGES, serviceLabel, sourceLabel, stageLabel } from "../lib/constants";
import { leadAge } from "../lib/leads";
import Avatar from "./Avatar";

export default function LeadList({ leads, onOpen, stages = STAGES }) {
  if (!leads.length) return <div className="empty-state">No leads match.</div>;
  return (
    <>
      <div className="lead-table-wrap">
        <table className="lead-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Business</th>
              <th>Service</th>
              <th>Area</th>
              <th>Source</th>
              <th>Score</th>
              <th>Stage</th>
              <th>Age</th>
              <th>Phone</th>
            </tr>
          </thead>
          <tbody>
            {leads.map((lead) => (
              <tr key={lead.id} onClick={() => onOpen(lead)}>
                <td>
                  <span className="cell-person">
                    <Avatar name={lead.name} businessName={lead.businessName} size={28} />
                    <strong>{lead.name || "Unnamed"}</strong>
                    {lead.optOut && <span className="optout-tag">OPTED OUT</span>}
                  </span>
                </td>
                <td>{lead.businessName || "—"}</td>
                <td>{serviceLabel(lead.service)}</td>
                <td>{lead.area || "—"}</td>
                <td>{sourceLabel(lead.source)}</td>
                <td>
                  <span className={`badge badge-${(lead.score || "B").toLowerCase()}`}>
                    {lead.score || "B"}
                  </span>
                </td>
                <td>{stageLabel(lead.stage, stages)}</td>
                <td>{leadAge(lead.createdAt)}</td>
                <td>{lead.phone || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile only (CSS-gated): stacked cards instead of the wide table. */}
      <div className="lead-cards">
        {leads.map((lead) => (
          <div className="lead-card" key={lead.id} onClick={() => onOpen(lead)}>
            <div className="lead-card-top">
              <Avatar name={lead.name} businessName={lead.businessName} size={32} />
              <strong className="lead-card-name">{lead.name || "Unnamed"}</strong>
              <span className={`badge badge-${(lead.score || "B").toLowerCase()}`}>
                {lead.score || "B"}
              </span>
            </div>
            {lead.businessName && <div className="lead-card-biz">{lead.businessName}</div>}
            <div className="lead-card-meta">
              {serviceLabel(lead.service)} · {stageLabel(lead.stage, stages)} · {sourceLabel(lead.source)}
            </div>
            <div className="lead-card-meta">
              {lead.area || "—"} · {leadAge(lead.createdAt)}
              {lead.phone ? ` · ${lead.phone}` : ""}
              {lead.optOut && <span className="optout-tag">OPTED OUT</span>}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
