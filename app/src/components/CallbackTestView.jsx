import React, { useEffect, useMemo, useState } from "react";
import { subscribeCallbackTests, fmtDateTime } from "../lib/leads";
import { callbackDelayHours, computeCallbackTestStats } from "../lib/callbackTest";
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

function fmtHours(hours) {
  return hours == null ? "—" : String(Math.round(hours * 10) / 10);
}

/**
 * Callback Test screen: results of the Barrie clinic callback study.
 * The study phone agent posts one record per test call to the
 * callbackTestIntake endpoint, which stores it in the tenant's
 * callbackTests collection — this view reads them back via
 * subscribeCallbackTests (lib/leads.js) and computes the at-a-glance
 * stats client-side (lib/callbackTest.js). Each row expands to the
 * full record. Props: { tenantId }.
 */
export default function CallbackTestView({ tenantId }) {
  const { t, lang } = useLang();
  const [records, setRecords] = useState(null); // null = still loading
  const [loadError, setLoadError] = useState(false);
  const [expandedId, setExpandedId] = useState(null);

  useEffect(() => {
    if (!tenantId) return undefined;
    return subscribeCallbackTests(
      tenantId,
      (data) => {
        setRecords(data);
        setLoadError(false);
      },
      (err) => {
        console.error("callback tests subscription failed", err);
        setLoadError(true);
      }
    );
  }, [tenantId]);

  const stats = useMemo(() => computeCallbackTestStats(records || []), [records]);

  if (loadError) return <div className="empty-state">{t("callbackTest.loadError")}</div>;
  if (records === null) return <div className="center-note">{t("loading")}</div>;
  if (!records.length) return <div className="empty-state">{t("callbackTest.empty")}</div>;

  const typeLabel = (type) =>
    type === "family"
      ? t("callbackTest.typeFamily")
      : type === "dental"
        ? t("callbackTest.typeDental")
        : type;
  const maxTypeCallbacks = Math.max(0, ...stats.byType.map((b) => b.callbacks));

  return (
    <div className="survey-view">
      <div className="report-stats callback-stats">
        <div className="report-stat">
          <span className="report-stat-value">{stats.total}</span>
          <span className="report-stat-label">{t("callbackTest.totalTests")}</span>
        </div>
        <div className="report-stat">
          <span className="report-stat-value">
            {stats.callbackRate == null
              ? "—"
              : t("callbackTest.rateValue", { rate: stats.callbackRate })}
          </span>
          <span className="report-stat-label">{t("callbackTest.callbackRate")}</span>
        </div>
        <div className="report-stat">
          <span className="report-stat-value">
            {stats.medianDelayHours == null
              ? "—"
              : t("callbackTest.delayValue", { hours: fmtHours(stats.medianDelayHours) })}
          </span>
          <span className="report-stat-label">{t("callbackTest.medianDelay")}</span>
        </div>
      </div>

      {stats.byType.length > 0 && (
        <section className="today-card">
          <h2 className="today-card-title">{t("callbackTest.byType")}</h2>
          {stats.byType.map((b) => (
            <Bar
              key={b.type}
              label={`${typeLabel(b.type)} · ${t("callbackTest.typeSummary", {
                callbacks: b.callbacks,
                total: b.total,
                rate: b.rate == null ? "—" : b.rate,
              })}`}
              value={b.callbacks}
              max={maxTypeCallbacks}
            />
          ))}
        </section>
      )}

      <section className="today-card">
        <h2 className="today-card-title">
          {t("callbackTest.tests")}
          <span className="today-count">{stats.total}</span>
        </h2>
        {records.map((rec) => {
          const delay = callbackDelayHours(rec);
          const expanded = expandedId === rec.id;
          const status = !rec.messageLeft
            ? t("callbackTest.noMessage")
            : rec.callbackReceived
              ? delay == null
                ? t("callbackTest.callback")
                : t("callbackTest.calledBackIn", { hours: fmtHours(delay) })
              : t("callbackTest.noCallback");
          const fields = [
            [t("callbackTest.clinic"), rec.clinicName],
            [t("callbackTest.type"), typeLabel(rec.clinicType)],
            [t("callbackTest.phone"), rec.clinicPhone],
            [t("callbackTest.calledAt"), fmtDateTime(rec.calledAt, lang)],
            [t("callbackTest.scenario"), rec.scenario],
            [t("callbackTest.ivrPath"), rec.ivrPath],
            [t("callbackTest.messageLeft"), rec.messageLeft ? t("yes") : t("no")],
            [t("callbackTest.callback"), rec.callbackReceived ? t("yes") : t("no")],
            [t("callbackTest.callbackAt"), rec.callbackReceived ? fmtDateTime(rec.callbackAt, lang) : ""],
            [
              t("callbackTest.delay"),
              delay == null ? "" : t("callbackTest.delayValue", { hours: fmtHours(delay) }),
            ],
            [t("callbackTest.outcome"), rec.callbackOutcome],
            [t("callbackTest.notes"), rec.notes],
          ].filter(([, v]) => v != null && String(v) !== "");
          return (
            <div className="survey-response" key={rec.id}>
              <div className="survey-response-head">
                <span className="survey-code">{rec.clinicName}</span>
                <span className="survey-date">{fmtDateTime(rec.calledAt, lang)}</span>
              </div>
              <div className="survey-summary">
                {[typeLabel(rec.clinicType), rec.scenario, status].filter(Boolean).join(" · ")}
              </div>
              <button
                className="btn btn-ghost btn-small survey-toggle"
                onClick={() => setExpandedId(expanded ? null : rec.id)}
              >
                {expanded ? t("callbackTest.hideDetails") : t("callbackTest.showDetails")}
              </button>
              {expanded && (
                <dl className="survey-fields">
                  {fields.map(([label, value], i) => (
                    <div className="survey-field" key={`${label}-${i}`}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}
