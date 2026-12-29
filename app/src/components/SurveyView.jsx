import React, { useEffect, useMemo, useState } from "react";
import { subscribeSurveyResponses, fmtDateTime } from "../lib/leads";
import { respondentCode, surveyFields, computeSurveyStats } from "../lib/survey";
import { useLang } from "../lib/i18n";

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
 * Survey screen: responses to the public Barrie clinic access survey
 * (ravlink.ca/barrie-clinic-survey.html). Anonymous answers are filed
 * by the intake C gate as channelLogs, not leads — this view reads
 * them back via subscribeSurveyResponses (lib/leads.js) and picks the
 * survey rows out with lib/survey.js. Stats (total, callback spread,
 * average ease rating) are computed client-side from the stored form
 * fields. Props: { tenantId }.
 */
export default function SurveyView({ tenantId }) {
  const { t, lang } = useLang();
  const [responses, setResponses] = useState(null); // null = still loading
  const [loadError, setLoadError] = useState(false);
  const [expandedId, setExpandedId] = useState(null);

  useEffect(() => {
    if (!tenantId) return undefined;
    return subscribeSurveyResponses(
      tenantId,
      (data) => {
        setResponses(data);
        setLoadError(false);
      },
      (err) => {
        console.error("survey responses subscription failed", err);
        setLoadError(true);
      }
    );
  }, [tenantId]);

  const stats = useMemo(() => computeSurveyStats(responses || []), [responses]);

  if (loadError) return <div className="empty-state">{t("survey.loadError")}</div>;
  if (responses === null) return <div className="center-note">{t("loading")}</div>;
  if (!responses.length) return <div className="empty-state">{t("survey.empty")}</div>;

  const maxCallback = Math.max(0, ...stats.callback.map((c) => c.count));

  return (
    <div className="survey-view">
      <div className="report-stats survey-stats">
        <div className="report-stat">
          <span className="report-stat-value">{stats.total}</span>
          <span className="report-stat-label">{t("survey.totalResponses")}</span>
        </div>
        <div className="report-stat">
          <span className="report-stat-value">
            {stats.easeAvg == null ? "—" : t("survey.easeValue", { avg: stats.easeAvg.toFixed(1) })}
          </span>
          <span className="report-stat-label">{t("survey.avgEase")}</span>
        </div>
      </div>

      {stats.callback.length > 0 && (
        <section className="today-card">
          <h2 className="today-card-title">{t("survey.callbackTitle")}</h2>
          {stats.callback.map((c) => (
            <Bar key={c.value} label={c.value} value={c.count} max={maxCallback} />
          ))}
        </section>
      )}

      <section className="today-card">
        <h2 className="today-card-title">
          {t("survey.responses")}
          <span className="today-count">{stats.total}</span>
        </h2>
        {responses.map((log) => {
          const code = respondentCode(log.name);
          const fields = surveyFields(log);
          const expanded = expandedId === log.id;
          return (
            <div className="survey-response" key={log.id}>
              <div className="survey-response-head">
                <span className="survey-code">{code || log.name}</span>
                <span className="survey-date">{fmtDateTime(log.createdAt, lang)}</span>
              </div>
              {log.summary && <div className="survey-summary">{log.summary}</div>}
              {fields.length > 0 && (
                <>
                  <button
                    className="btn btn-ghost btn-small survey-toggle"
                    onClick={() => setExpandedId(expanded ? null : log.id)}
                  >
                    {expanded ? t("survey.hideAnswers") : t("survey.showAnswers")}
                  </button>
                  {expanded && (
                    <dl className="survey-fields">
                      {fields.map((f, i) => (
                        <div className="survey-field" key={`${f.label}-${i}`}>
                          <dt>{f.label}</dt>
                          <dd>{f.value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}
