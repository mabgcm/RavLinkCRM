import React, { useEffect, useMemo, useState } from "react";
import { Plus, PhoneOutgoing, BarChart3, ClipboardList } from "lucide-react";
import { subscribeTasks, completeTask, splitTasks } from "../lib/tasks";
import { toDate, fmtDateTime } from "../lib/leads";
import { useLang, intlLocale } from "../lib/i18n";
import { translateSummary } from "../lib/summaryI18n";
import {
  firstNameOf,
  greetingPeriod,
  stageDistribution,
  donutArcs,
  dayCounts,
  mergeAgenda,
  weekStrip,
} from "../lib/dashboard";
import Avatar from "./Avatar";

const STALE_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

// Quick-action icons: Lucide, the panel's single icon system —
// 24px in these feature-card spots, uniform 1.8 stroke, currentColor.
const IconPlus = () => <Plus size={24} strokeWidth={1.8} aria-hidden />;
const IconPhone = () => <PhoneOutgoing size={24} strokeWidth={1.8} aria-hidden />;
const IconChart = () => <BarChart3 size={24} strokeWidth={1.8} aria-hidden />;
const IconClipboard = () => <ClipboardList size={24} strokeWidth={1.8} aria-hidden />;

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
}
function endOfDay(d) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x.getTime();
}
const ms = (v) => {
  const d = toDate(v);
  return d ? d.getTime() : null;
};
const isClosed = (lead) => lead.stage === "won" || lead.stage === "lost";

/**
 * "Today" dashboard: greeting header, quick actions, the active
 * pipeline donut + day stat tiles, then the full-width daily agenda
 * (week strip, overdue tasks, the time-ordered mix of today's
 * appointments and tasks), and finally the next-steps-due and stale
 * sections the classic Today screen had. All derivations come from
 * lib/dashboard.js + the original helpers below, so nothing the old
 * screen showed or did is lost: tasks can still be completed and
 * leads opened from every row.
 * Props: { leads, tenantId, actorName, onOpen, stages, onNavigate,
 *          onQuickAdd }.
 */
export default function TodayView({
  leads = [],
  tenantId,
  actorName,
  onOpen,
  stages,
  onNavigate,
  onQuickAdd,
}) {
  const { t, lang } = useLang();
  const [tasks, setTasks] = useState([]);
  const [completingId, setCompletingId] = useState(null);
  const [now] = useState(() => new Date());

  useEffect(() => {
    if (!tenantId) return;
    const unsub = subscribeTasks(tenantId, setTasks, (err) =>
      console.error("tasks subscription failed", err)
    );
    return unsub;
  }, [tenantId]);

  const { overdue, today: todayTasks } = useMemo(() => splitTasks(tasks, now), [tasks, now]);

  const appointments = useMemo(() => {
    const lo = startOfDay(now);
    const hi = endOfDay(now);
    return leads
      .filter((l) => {
        const a = ms(l.appointmentAt);
        return a != null && a >= lo && a <= hi;
      })
      .sort((a, b) => ms(a.appointmentAt) - ms(b.appointmentAt));
  }, [leads, now]);

  const nextStepsDue = useMemo(() => {
    const hi = endOfDay(now);
    return leads
      .filter((l) => {
        if (isClosed(l)) return false;
        const n = ms(l.nextStepAt);
        return n != null && n <= hi;
      })
      .sort((a, b) => ms(a.nextStepAt) - ms(b.nextStepAt));
  }, [leads, now]);

  const stale = useMemo(() => {
    const cutoff = now.getTime() - STALE_DAYS * DAY_MS;
    return leads
      .filter((l) => {
        if (l.stage !== "new" && l.stage !== "contacted") return false;
        const last = ms(l.lastActivityAt) ?? ms(l.updatedAt) ?? ms(l.createdAt);
        return last == null || last <= cutoff;
      })
      .sort((a, b) => (ms(a.lastActivityAt) ?? 0) - (ms(b.lastActivityAt) ?? 0));
  }, [leads, now]);

  const counts = useMemo(() => dayCounts(leads, tasks, now), [leads, tasks, now]);
  const distribution = useMemo(
    () => stageDistribution(leads, stages),
    [leads, stages]
  );
  const arcs = useMemo(
    () => donutArcs(distribution.segments, distribution.total),
    [distribution]
  );
  const agenda = useMemo(
    () => mergeAgenda(appointments, todayTasks),
    [appointments, todayTasks]
  );
  const week = useMemo(() => weekStrip(leads, now), [leads, now]);

  async function handleComplete(task) {
    if (!tenantId || completingId) return;
    setCompletingId(task.id);
    try {
      await completeTask(tenantId, task.id, actorName);
      // The subscription removes the task from the open lists; drop it
      // locally too so the row disappears even before the snapshot lands.
      setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, status: "done" } : x)));
    } catch (err) {
      console.error("completeTask failed", err);
    } finally {
      setCompletingId(null);
    }
  }

  const locale = intlLocale(lang);
  const timeFmt = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Toronto",
  });
  const dateLine = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "America/Toronto",
  }).format(now);
  const weekdayFmt = new Intl.DateTimeFormat(locale, { weekday: "short" });

  const firstName = firstNameOf(actorName);
  const greeting = t(`dash.greet.${greetingPeriod(now)}`);

  const quickActions = [
    {
      key: "new",
      icon: <IconPlus />,
      label: t("dash.qaNewLead"),
      sub: t("dash.qaNewLeadSub"),
      onClick: onQuickAdd,
    },
    {
      key: "callback",
      icon: <IconPhone />,
      label: t("nav.callbackTest"),
      sub: t("dash.qaCallbackSub"),
      onClick: onNavigate ? () => onNavigate("callbackTest") : undefined,
    },
    {
      key: "reports",
      icon: <IconChart />,
      label: t("nav.reports"),
      sub: t("dash.qaReportsSub"),
      onClick: onNavigate ? () => onNavigate("reports") : undefined,
    },
    {
      key: "survey",
      icon: <IconClipboard />,
      label: t("nav.survey"),
      sub: t("dash.qaSurveySub"),
      onClick: onNavigate ? () => onNavigate("survey") : undefined,
    },
  ];

  function renderTask(task, overdueTask) {
    const lead = task.leadId ? leads.find((l) => l.id === task.leadId) : null;
    // An appointment task starting within the hour stands out.
    const dueMs = ms(task.dueAt);
    const soon =
      task.kind === "appointment" &&
      dueMs != null &&
      dueMs >= now.getTime() &&
      dueMs - now.getTime() <= 60 * 60 * 1000;
    return (
      <div
        className={`task-row${overdueTask ? " task-overdue" : ""}${soon ? " task-soon" : ""}`}
        key={task.id}
      >
        <div className="task-main">
          <div className="task-title">{task.title ? translateSummary(task.title, lang) : task.kind || "—"}</div>
          <div className="task-meta">
            {task.leadName || (lead && lead.name) || ""}
            {task.dueAt ? ` · ${t("today.dueAt", { date: fmtDateTime(task.dueAt, lang) })}` : ""}
          </div>
          {task.link && (
            <div className="task-link">
              <a href={task.link} target="_blank" rel="noreferrer">{t("today.joinMeeting")}</a>
            </div>
          )}
        </div>
        <div className="task-actions">
          {lead && (
            <button className="btn btn-small" onClick={() => onOpen && onOpen(lead)}>
              {lead.name || t("card.unnamed")}
            </button>
          )}
          <button
            className="btn btn-small btn-primary"
            disabled={completingId === task.id}
            onClick={() => handleComplete(task)}
          >
            {t("today.complete")}
          </button>
        </div>
      </div>
    );
  }

  function leadRow(lead, { overdueLead = false, meta, action } = {}) {
    return (
      <div
        className={`lead-card today-lead-row${overdueLead ? " lead-card-overdue" : ""}`}
        key={lead.id}
        onClick={() => onOpen && onOpen(lead)}
      >
        <div className="lead-card-top">
          <Avatar name={lead.name} businessName={lead.businessName} size={30} />
          <strong className="lead-card-name">{lead.name || t("card.unnamed")}</strong>
          <span className={`badge badge-${(lead.score || "B").toLowerCase()}`}>{lead.score || "B"}</span>
        </div>
        {lead.businessName && <div className="lead-card-biz">{lead.businessName}</div>}
        {meta && <div className="lead-card-meta">{meta}</div>}
        {action}
      </div>
    );
  }

  function appointmentRow(lead) {
    // No time meta here: the agenda's time gutter already carries it.
    return leadRow(lead, {
      action: lead.appointmentLink ? (
        <div className="lead-card-meta">
          <a
            href={lead.appointmentLink}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
          >
            {t("today.joinMeeting")}
          </a>
        </div>
      ) : null,
    });
  }

  return (
    <div className="today-view dash-view">
      <header className="dash-greeting">
        <h2 className="dash-greeting-title">
          {greeting}
          {firstName ? `, ${firstName}` : ""}
        </h2>
        <p className="dash-date">{dateLine}</p>
        <p className="dash-summary">
          {t("dash.summary", {
            appointments: counts.appointmentsToday,
            tasks: todayTasks.length,
            steps: counts.nextStepsDueToday,
          })}
        </p>
      </header>

      <div className="dash-quick">
        {quickActions.map((qa) => (
          <button key={qa.key} className="dash-qa" onClick={qa.onClick}>
            <span className="dash-qa-icon">{qa.icon}</span>
            <span className="dash-qa-text">
              <span className="dash-qa-label">{qa.label}</span>
              <span className="dash-qa-sub">{qa.sub}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="dash-row">
        <section className="today-card dash-pipeline">
          <h2 className="today-card-title">{t("dash.pipelineTitle")}</h2>
          <div className="dash-donut-wrap">
            <div className="dash-donut">
              <svg viewBox="0 0 168 168" className="dash-donut-svg" role="img">
                <circle cx="84" cy="84" r="64" className="dash-donut-track" />
                <g transform="rotate(-90 84 84)">
                  {arcs.map((arc) => (
                    <circle
                      key={arc.id}
                      cx="84"
                      cy="84"
                      r="64"
                      pathLength="100"
                      className="dash-donut-seg"
                      stroke={arc.color}
                      strokeDasharray={
                        arcs.length === 1 ? "100 0" : `${Math.max(arc.frac - 1.4, 0.6)} ${100 - arc.frac + 1.4}`
                      }
                      strokeDashoffset={-arc.start}
                    />
                  ))}
                </g>
              </svg>
              <div className="dash-donut-center">
                <span className="dash-donut-total">{distribution.total}</span>
                <span className="dash-donut-label">{t("dash.activeLeads")}</span>
              </div>
            </div>
            <ul className="dash-legend">
              {distribution.segments.map((seg) => (
                <li key={seg.id} className={seg.count ? "" : "dash-legend-zero"}>
                  <span className="dash-legend-dot" style={{ background: seg.color }} />
                  <span className="dash-legend-label">{seg.label}</span>
                  <span className="dash-legend-count">{seg.count}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <div className="dash-stats">
          <div className="dash-stat">
            <span className="dash-stat-label">{t("dash.statNew")}</span>
            <span className="dash-stat-value">{counts.newToday}</span>
          </div>
          <div className="dash-stat">
            <span className="dash-stat-label">{t("today.appointments")}</span>
            <span className="dash-stat-value">{counts.appointmentsToday}</span>
          </div>
          <div className="dash-stat">
            <span className="dash-stat-label">{t("today.nextStepsDue")}</span>
            <span className="dash-stat-value">{counts.nextStepsDueToday}</span>
          </div>
          <div className={`dash-stat${counts.overdue ? " dash-stat-alert" : ""}`}>
            <span className="dash-stat-label">{t("dash.statOverdue")}</span>
            <span className="dash-stat-value">{counts.overdue}</span>
          </div>
        </div>
      </div>

      <section className="today-card dash-agenda">
        <h2 className="today-card-title">
          {t("dash.agendaTitle")} <span className="today-count">{agenda.length + overdue.length}</span>
        </h2>
        <div className="dash-week">
          {week.map((day) => (
            <div key={day.key} className={`dash-week-day${day.isToday ? " dash-week-today" : ""}`}>
              <span className="dash-week-dow">{weekdayFmt.format(day.date)}</span>
              <span className="dash-week-num">{day.dayNum}</span>
              <span className={`dash-week-dot${day.hasAppointments ? "" : " dash-week-dot-off"}`} />
            </div>
          ))}
        </div>
        {overdue.length > 0 && (
          <div className="dash-agenda-block">
            <h3 className="dash-agenda-sub">
              {t("today.overdueTasks")} <span className="today-count today-count-alert">{overdue.length}</span>
            </h3>
            {overdue.map((task) => renderTask(task, true))}
          </div>
        )}
        {agenda.length ? (
          <div className="dash-agenda-list">
            {agenda.map((item) =>
              item.kind === "appointment" ? (
                <div className="dash-agenda-item" key={`a-${item.lead.id}`}>
                  <span className="dash-agenda-time">{timeFmt.format(new Date(item.at))}</span>
                  <div className="dash-agenda-body">{appointmentRow(item.lead)}</div>
                </div>
              ) : (
                <div className="dash-agenda-item" key={`t-${item.task.id}`}>
                  <span className="dash-agenda-time">{timeFmt.format(new Date(item.at))}</span>
                  <div className="dash-agenda-body">{renderTask(item.task, false)}</div>
                </div>
              )
            )}
          </div>
        ) : (
          !overdue.length && <p className="today-empty dash-empty">{t("dash.noAgenda")}</p>
        )}
      </section>

      <section className="today-card">
        <h2 className="today-card-title">
          {t("today.nextStepsDue")} <span className="today-count">{nextStepsDue.length}</span>
        </h2>
        {nextStepsDue.length ? (
          nextStepsDue.map((lead) =>
            leadRow(lead, {
              overdueLead: ms(lead.nextStepAt) < now.getTime(),
              meta: `${lead.nextStep || ""}${lead.nextStep ? " · " : ""}${fmtDateTime(lead.nextStepAt, lang)}`,
            })
          )
        ) : (
          <p className="today-empty">{t("today.noNextSteps")}</p>
        )}
      </section>

      <section className="today-card">
        <h2 className="today-card-title">
          {t("today.staleLeads")} <span className="today-count">{stale.length}</span>
        </h2>
        <p className="today-note">{t("today.staleDesc", { days: STALE_DAYS })}</p>
        {stale.length ? (
          stale.map((lead) =>
            leadRow(lead, { meta: fmtDateTime(lead.lastActivityAt || lead.createdAt, lang) })
          )
        ) : (
          <p className="today-empty">{t("today.noStale")}</p>
        )}
      </section>
    </div>
  );
}
