import React, { useEffect, useMemo, useState } from "react";
import { subscribeTasks, completeTask, splitTasks } from "../lib/tasks";
import { toDate, fmtDateTime } from "../lib/leads";
import { useLang, intlLocale } from "../lib/i18n";
import { translateSummary } from "../lib/summaryI18n";
import Avatar from "./Avatar";

const STALE_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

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
 * "Today" screen (F4): everything that needs attention today, in five
 * sections — overdue tasks, today's tasks, today's appointments, leads
 * whose next step is due/overdue, and stale early-stage leads.
 * The tasks subscription lives here; leads arrive as a prop.
 * Props: { leads, tenantId, actorName, onOpen }.
 */
export default function TodayView({ leads = [], tenantId, actorName, onOpen }) {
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

  const timeFmt = new Intl.DateTimeFormat(intlLocale(lang), {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Toronto",
  });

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

  return (
    <div className="today-view">
      <section className="today-card">
        <h2 className="today-card-title">
          {t("today.overdueTasks")} <span className="today-count">{overdue.length}</span>
        </h2>
        {overdue.length ? overdue.map((task) => renderTask(task, true)) : (
          <p className="today-empty">{t("today.noOverdue")}</p>
        )}
      </section>

      <section className="today-card">
        <h2 className="today-card-title">
          {t("today.todayTasks")} <span className="today-count">{todayTasks.length}</span>
        </h2>
        {todayTasks.length ? todayTasks.map((task) => renderTask(task, false)) : (
          <p className="today-empty">{t("today.noTodayTasks")}</p>
        )}
      </section>

      <section className="today-card">
        <h2 className="today-card-title">
          {t("today.appointments")} <span className="today-count">{appointments.length}</span>
        </h2>
        {appointments.length ? (
          appointments.map((lead) => {
            const d = toDate(lead.appointmentAt);
            return leadRow(lead, {
              meta: d ? timeFmt.format(d) : "",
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
          })
        ) : (
          <p className="today-empty">{t("today.noAppointments")}</p>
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
