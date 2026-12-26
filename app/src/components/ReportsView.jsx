import React, { useMemo, useState } from "react";
import { STAGES, stageLabel, sourceLabel } from "../lib/constants";
import { computeReport } from "../lib/reporting";
import { useLang, labelOr } from "../lib/i18n";

const PERIODS = [
  { id: "7", days: 7, key: "reports.period7" },
  { id: "30", days: 30, key: "reports.period30" },
  { id: "90", days: 90, key: "reports.period90" },
  { id: "all", days: null, key: "reports.periodAll" },
];

function Bar({ label, value, max }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="report-bar-row">
      <span className="report-bar-label">{label}</span>
      <div className="report-bar-track">
        <div className="report-bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="report-bar-value">{value}</span>
    </div>
  );
}

/**
 * Reports screen (F5): period tabs + CSS-only bar charts and tables,
 * all computed by the pure computeReport() in lib/reporting.js.
 * Props: { leads, stages }.
 */
export default function ReportsView({ leads = [], stages = STAGES }) {
  const { t } = useLang();
  const [periodId, setPeriodId] = useState("30");
  const period = PERIODS.find((p) => p.id === periodId) || PERIODS[1];

  const report = useMemo(
    () => computeReport(leads, { days: period.days, now: new Date(), stages }),
    [leads, period, stages]
  );

  if (!leads.length) return <div className="empty-state">{t("reports.noData")}</div>;

  const stageRows = stages.map((s) => ({ id: s.id, label: stageLabel(s.id, stages), count: report.byStage[s.id] || 0 }));
  // Stages present in the data but not in the tenant list (deleted stages).
  for (const [id, count] of Object.entries(report.byStage)) {
    if (!stageRows.some((r) => r.id === id)) stageRows.push({ id, label: id, count });
  }
  const maxStage = Math.max(0, ...stageRows.map((r) => r.count));

  const scoreRows = [
    { score: "A", count: report.byScore.A },
    { score: "B", count: report.byScore.B },
  ];
  const maxScore = Math.max(0, ...scoreRows.map((r) => r.count));

  const sourceRows = Object.entries(report.bySource)
    .map(([source, v]) => ({ source, ...v }))
    .sort((a, b) => b.count - a.count);

  const lossRows = Object.entries(report.lossReasons)
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count);
  const maxLoss = Math.max(0, ...lossRows.map((r) => r.count));

  return (
    <div className="reports-view">
      <div className="view-tabs" role="tablist">
        {PERIODS.map((p) => (
          <button
            key={p.id}
            className={`view-tab${p.id === periodId ? " active" : ""}`}
            onClick={() => setPeriodId(p.id)}
          >
            {t(p.key)}
          </button>
        ))}
      </div>

      <div className="report-stats">
        <div className="report-stat">
          <span className="report-stat-value">{report.total}</span>
          <span className="report-stat-label">{t("reports.totalLeads")}</span>
        </div>
        <div className="report-stat">
          <span className="report-stat-value">{report.newInPeriod}</span>
          <span className="report-stat-label">{t("reports.newInPeriod")}</span>
        </div>
        <div className="report-stat">
          <span className="report-stat-value">{report.openOverdue}</span>
          <span className="report-stat-label">{t("reports.openOverdue")}</span>
        </div>
        <div className="report-stat">
          <span className="report-stat-value">
            {report.avgFirstTouchHours == null ? "—" : t("reports.hours", { n: report.avgFirstTouchHours.toFixed(1) })}
          </span>
          <span className="report-stat-label">{t("reports.avgFirstTouch")}</span>
        </div>
      </div>

      <section className="today-card">
        <h2 className="today-card-title">{t("reports.byStage")}</h2>
        {stageRows.map((r) => (
          <Bar key={r.id} label={r.label} value={r.count} max={maxStage} />
        ))}
      </section>

      <section className="today-card">
        <h2 className="today-card-title">{t("reports.byScore")}</h2>
        {scoreRows.map((r) => (
          <Bar key={r.score} label={t("reports.scoreLabel", { score: r.score })} value={r.count} max={maxScore} />
        ))}
      </section>

      <section className="today-card">
        <h2 className="today-card-title">{t("reports.bySource")}</h2>
        <div className="lead-table-wrap report-table-wrap">
          <table className="lead-table report-table">
            <thead>
              <tr>
                <th>{t("reports.source")}</th>
                <th>{t("reports.count")}</th>
                <th>{t("reports.aLeads")}</th>
                <th>{t("reports.wonLeads")}</th>
              </tr>
            </thead>
            <tbody>
              {sourceRows.map((r) => (
                <tr key={r.source}>
                  <td>{labelOr(t, `source.${r.source}`, sourceLabel(r.source))}</td>
                  <td>{r.count}</td>
                  <td>{r.aCount}</td>
                  <td>{r.wonCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="today-card">
        <h2 className="today-card-title">{t("reports.conversion")}</h2>
        <div className="lead-table-wrap report-table-wrap">
          <table className="lead-table report-table">
            <thead>
              <tr>
                <th>{t("reports.fromStage")}</th>
                <th>{t("reports.toStage")}</th>
                <th>{t("reports.rate")}</th>
              </tr>
            </thead>
            <tbody>
              {report.conversion.map((c) => (
                <tr key={`${c.from}-${c.to}`}>
                  <td>{stageLabel(c.from, stages)}</td>
                  <td>{stageLabel(c.to, stages)}</td>
                  <td>
                    {`${Math.round(c.rate * 100)}%`}
                    <span className="muted">{` (${c.reachedTo}/${c.reachedFrom})`}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="today-card">
        <h2 className="today-card-title">{t("reports.lossReasons")}</h2>
        {lossRows.length ? (
          lossRows.map((r) => <Bar key={r.reason} label={r.reason} value={r.count} max={maxLoss} />)
        ) : (
          <p className="today-empty">{t("reports.noData")}</p>
        )}
      </section>
    </div>
  );
}
