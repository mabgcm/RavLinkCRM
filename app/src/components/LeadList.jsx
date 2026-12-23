import React from "react";
import { serviceLabel, sourceLabel, stageLabel } from "../lib/constants";
import { leadAge } from "../lib/leads";

export default function LeadList({ leads, onOpen }) {
  if (!leads.length) return <div className="empty-state">No leads match.</div>;
  return (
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
                <strong>{lead.name || "Unnamed"}</strong>
                {lead.optOut && <span className="optout-tag">OPTED OUT</span>}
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
              <td>{stageLabel(lead.stage)}</td>
              <td>{leadAge(lead.createdAt)}</td>
              <td>{lead.phone || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
