import React from "react";
import { STAGES, serviceLabel, sourceLabel, stageLabel } from "../lib/constants";
import { leadAge } from "../lib/leads";
import { useLang, labelOr } from "../lib/i18n";
import Avatar from "./Avatar";

export default function LeadList({ leads, onOpen, stages = STAGES }) {
  const { t, lang } = useLang();
  if (!leads.length) return <div className="empty-state">{t("list.noMatch")}</div>;
  return (
    <>
      <div className="lead-table-wrap">
        <table className="lead-table">
          <thead>
            <tr>
              <th>{t("list.name")}</th>
              <th>{t("list.business")}</th>
              <th>{t("list.service")}</th>
              <th>{t("list.area")}</th>
              <th>{t("list.source")}</th>
              <th>{t("list.score")}</th>
              <th>{t("list.stage")}</th>
              <th>{t("list.age")}</th>
              <th>{t("list.phone")}</th>
            </tr>
          </thead>
          <tbody>
            {leads.map((lead) => (
              <tr key={lead.id} onClick={() => onOpen(lead)}>
                <td>
                  <span className="cell-person">
                    <Avatar name={lead.name} businessName={lead.businessName} size={28} />
                    <strong>{lead.name || t("card.unnamed")}</strong>
                    {lead.optOut && <span className="optout-tag">{t("card.optedOut")}</span>}
                  </span>
                </td>
                <td>{lead.businessName || "—"}</td>
                <td>{labelOr(t, `service.${lead.service}`, serviceLabel(lead.service))}</td>
                <td>{lead.area || "—"}</td>
                <td>{labelOr(t, `source.${lead.source}`, sourceLabel(lead.source))}</td>
                <td>
                  <span className={`badge badge-${(lead.score || "B").toLowerCase()}`}>
                    {lead.score || "B"}
                  </span>
                </td>
                <td>{stageLabel(lead.stage, stages)}</td>
                <td>{leadAge(lead.createdAt, lang)}</td>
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
              <strong className="lead-card-name">{lead.name || t("card.unnamed")}</strong>
              <span className={`badge badge-${(lead.score || "B").toLowerCase()}`}>
                {lead.score || "B"}
              </span>
            </div>
            {lead.businessName && <div className="lead-card-biz">{lead.businessName}</div>}
            <div className="lead-card-meta">
              {labelOr(t, `service.${lead.service}`, serviceLabel(lead.service))} · {stageLabel(lead.stage, stages)} · {labelOr(t, `source.${lead.source}`, sourceLabel(lead.source))}
            </div>
            <div className="lead-card-meta">
              {lead.area || "—"} · {leadAge(lead.createdAt, lang)}
              {lead.phone ? ` · ${lead.phone}` : ""}
              {lead.optOut && <span className="optout-tag">{t("card.optedOut")}</span>}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
