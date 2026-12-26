import React, { useMemo, useState } from "react";
import { appointmentsByDay, buildMonth, shiftMonth, dayKey } from "../lib/calendar";
import { toDate } from "../lib/leads";
import { useLang, intlLocale } from "../lib/i18n";
import Avatar from "./Avatar";

/**
 * Calendar screen (F7): Monday-start month grid of appointments
 * (leads.appointmentAt). Clicking a day lists that day's appointments
 * underneath; month navigation + a jump back to today.
 * Props: { leads, onOpen }.
 */
export default function CalendarView({ leads = [], onOpen }) {
  const { t, lang } = useLang();
  const today = useMemo(() => new Date(), []);
  const [cursor, setCursor] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [selectedKey, setSelectedKey] = useState(() => dayKey(today));

  const byDay = useMemo(() => appointmentsByDay(leads), [leads]);
  const weeks = useMemo(
    () => buildMonth(cursor.year, cursor.month, byDay, today),
    [cursor, byDay, today]
  );

  const locale = intlLocale(lang);
  const monthLabel = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(
    new Date(cursor.year, cursor.month, 1)
  );
  // Weekday header, Monday first, in the panel language.
  const weekdayLabels = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { weekday: "short" });
    // 4 Jan 2026 was a Sunday; 5 Jan 2026 a Monday.
    return [0, 1, 2, 3, 4, 5, 6].map((i) => fmt.format(new Date(2026, 0, 5 + i)));
  }, [locale]);

  const selected = byDay[selectedKey] || [];
  const selectedLabel = selectedKey
    ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(`${selectedKey}T12:00:00`))
    : "";
  const timeFmt = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Toronto",
  });

  function go(delta) {
    setCursor((c) => shiftMonth(c.year, c.month, delta));
  }
  function goToday() {
    setCursor({ year: today.getFullYear(), month: today.getMonth() });
    setSelectedKey(dayKey(today));
  }

  return (
    <div className="calendar-view">
      <div className="calendar-head">
        <button className="btn btn-small" onClick={() => go(-1)} aria-label={t("calendar.prevMonth")}>
          ← {t("calendar.prevMonth")}
        </button>
        <h2 className="calendar-title">{monthLabel}</h2>
        <button className="btn btn-small" onClick={goToday}>{t("calendar.today")}</button>
        <button className="btn btn-small" onClick={() => go(1)} aria-label={t("calendar.nextMonth")}>
          {t("calendar.nextMonth")} →
        </button>
      </div>

      <div className="calendar-grid" role="grid">
        {weekdayLabels.map((label, i) => (
          <div className="calendar-dow" key={i}>{label}</div>
        ))}
        {weeks.flat().map((cell) => (
          <button
            key={cell.key}
            className={[
              "calendar-cell",
              cell.inMonth ? "" : "calendar-cell-out",
              cell.isToday ? "calendar-cell-today" : "",
              cell.key === selectedKey ? "calendar-cell-selected" : "",
            ].filter(Boolean).join(" ")}
            onClick={() => setSelectedKey(cell.key)}
          >
            <span className="calendar-day-num">{cell.day}</span>
            {cell.appointments.length > 0 && (
              <span className="calendar-dots">
                {cell.appointments.slice(0, 3).map((a) => (
                  <span className="calendar-dot" key={a.id} />
                ))}
                <span className="calendar-count">{cell.appointments.length}</span>
              </span>
            )}
          </button>
        ))}
      </div>

      <section className="today-card calendar-day-list">
        <h2 className="today-card-title">{t("calendar.appointmentsOn", { date: selectedLabel })}</h2>
        {selected.length ? (
          selected.map((lead) => {
            const d = toDate(lead.appointmentAt);
            return (
              <div className="task-row" key={lead.id} onClick={() => onOpen && onOpen(lead)}>
                <Avatar name={lead.name} businessName={lead.businessName} size={30} />
                <div className="task-main">
                  <div className="task-title">{lead.name || t("card.unnamed")}</div>
                  <div className="task-meta">
                    {d ? timeFmt.format(d) : ""}
                    {lead.businessName ? ` · ${lead.businessName}` : ""}
                  </div>
                </div>
                {lead.appointmentLink && (
                  <a
                    className="btn btn-small"
                    href={lead.appointmentLink}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {t("calendar.openLink")}
                  </a>
                )}
              </div>
            );
          })
        ) : (
          <p className="today-empty">{t("calendar.noAppointments")}</p>
        )}
      </section>
    </div>
  );
}
