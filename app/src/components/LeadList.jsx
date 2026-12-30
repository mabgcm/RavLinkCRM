import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { STAGES, SOURCES, SCORES, serviceLabel, sourceLabel, stageLabel } from "../lib/constants";
import { leadAge } from "../lib/leads";
import { applyView, applyFilters } from "../lib/viewFilters";
import { useLang, labelOr } from "../lib/i18n";
import Avatar from "./Avatar";

const VIEWS = [
  { id: "all", key: "views.all" },
  { id: "scoreA", key: "views.scoreA" },
  { id: "untouched24h", key: "views.untouched24h" },
  { id: "thisWeek", key: "views.thisWeek" },
];

/**
 * Lead list with saved views (F6). The caller (App) passes the
 * search-filtered but otherwise RAW lead list; the saved view and the
 * extra stage/source/score filters are applied here, on top of search.
 */
export default function LeadList({ leads, onOpen, stages = STAGES }) {
  const { t, lang } = useLang();
  const [viewId, setViewId] = useState("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState({ stage: "", source: "", score: "" });
  const [now] = useState(() => new Date());

  const visible = useMemo(
    () => applyFilters(applyView(leads, viewId, now), filters),
    [leads, viewId, now, filters]
  );

  const setFilter = (field) => (e) => setFilters((f) => ({ ...f, [field]: e.target.value }));

  return (
    <>
      <div className="view-tabs" role="tablist">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            className={`view-tab${v.id === viewId ? " active" : ""}`}
            onClick={() => setViewId(v.id)}
          >
            {t(v.key)}
          </button>
        ))}
        <button
          className={`view-tab view-tab-toggle${filtersOpen ? " active" : ""}`}
          onClick={() => setFiltersOpen((o) => !o)}
          aria-expanded={filtersOpen}
        >
          {t("views.moreFilters")} {filtersOpen
            ? <ChevronUp size={16} strokeWidth={1.8} aria-hidden />
            : <ChevronDown size={16} strokeWidth={1.8} aria-hidden />}
        </button>
      </div>

      {filtersOpen && (
        <div className="view-filters">
          <label>
            {t("views.filterStage")}
            <select value={filters.stage} onChange={setFilter("stage")}>
              <option value="">{t("views.any")}</option>
              {stages.map((s) => (
                <option key={s.id} value={s.id}>{stageLabel(s.id, stages)}</option>
              ))}
            </select>
          </label>
          <label>
            {t("views.filterSource")}
            <select value={filters.source} onChange={setFilter("source")}>
              <option value="">{t("views.any")}</option>
              {SOURCES.map((s) => (
                <option key={s.id} value={s.id}>{labelOr(t, `source.${s.id}`, sourceLabel(s.id))}</option>
              ))}
            </select>
          </label>
          <label>
            {t("views.filterScore")}
            <select value={filters.score} onChange={setFilter("score")}>
              <option value="">{t("views.any")}</option>
              {SCORES.map((s) => (
                <option key={s} value={s}>{t("reports.scoreLabel", { score: s })}</option>
              ))}
            </select>
          </label>
        </div>
      )}

      {!visible.length ? (
        <div className="empty-state">{t("list.noMatch")}</div>
      ) : (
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
                {visible.map((lead) => (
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
            {visible.map((lead) => (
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
      )}
    </>
  );
}
