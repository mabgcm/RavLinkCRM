import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  CalendarDays,
  CalendarRange,
  CalendarClock,
} from "lucide-react";
import {
  appointmentsByDay,
  buildMonth,
  buildWeek,
  shiftMonth,
  shiftDays,
  dayKey,
} from "../lib/calendar";
import {
  toDate,
  subscribeCalendarSync,
  saveCalendarSync,
  subscribeGoogleSync,
  requestGoogleAuthUrl,
  requestGoogleSyncNow,
  requestGoogleDisconnect,
} from "../lib/leads";
import {
  calendarFeedUrl,
  appleSubscribeUrl,
  newCalendarToken,
} from "../lib/calendarSync";
import { useLang, intlLocale } from "../lib/i18n";
import Avatar from "./Avatar";

/**
 * Calendar screen (F7): Monday-start month grid of appointments
 * (leads.appointmentAt). Clicking a day lists that day's appointments
 * underneath; month navigation + a jump back to today.
 *
 * Below the grid, the calendar-sync card manages the tenant's ICS
 * subscription (tenants/{id}/settings/calendar { token, enabled } —
 * lib/calendarSync.js): the owner enables it once, pastes the URL into
 * Google/Apple Calendar, and can rotate the token (old URL dies at
 * once) or switch the feed off from here.
 * Props: { leads, tenantId, onOpen }.
 */
export default function CalendarView({ leads = [], tenantId, onOpen }) {
  const { t, lang } = useLang();
  const [sync, setSync] = useState(null);
  const [copied, setCopied] = useState(false);
  const [confirmingRegen, setConfirmingRegen] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const urlRef = useRef(null);
  const [google, setGoogle] = useState(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleNote, setGoogleNote] = useState("");

  useEffect(() => {
    if (!tenantId) return undefined;
    return subscribeCalendarSync(tenantId, setSync, () => {});
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId) return undefined;
    return subscribeGoogleSync(tenantId, setGoogle, () => {});
  }, [tenantId]);

  // The regenerate-link confirmation is a modal (panel-standard
  // confirm dialog), not an inline swap in the actions row: Escape
  // cancels it, like the overlay click.
  useEffect(() => {
    if (!confirmingRegen) return undefined;
    function onKey(e) {
      if (e.key === "Escape" && !syncBusy) setConfirmingRegen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmingRegen, syncBusy]);

  async function connectGoogle() {
    setGoogleBusy(true);
    setGoogleNote("");
    try {
      const { status, body } = await requestGoogleAuthUrl(tenantId);
      if (status === 200 && body && body.url) {
        window.location.href = body.url;
        return;
      }
      setGoogleNote(t("sync.googleFailed"));
    } catch {
      setGoogleNote(t("sync.googleFailed"));
    }
    setGoogleBusy(false);
  }

  async function syncGoogleNow() {
    setGoogleBusy(true);
    setGoogleNote("");
    try {
      const { status } = await requestGoogleSyncNow(tenantId);
      setGoogleNote(status === 200 ? t("sync.googleSynced") : t("sync.googleFailed"));
    } catch {
      setGoogleNote(t("sync.googleFailed"));
    }
    setGoogleBusy(false);
  }

  async function disconnectGoogle() {
    setGoogleBusy(true);
    setGoogleNote("");
    try {
      await requestGoogleDisconnect(tenantId);
    } catch {
      setGoogleNote(t("sync.googleFailed"));
    }
    setGoogleBusy(false);
  }

  const feedUrl = sync ? calendarFeedUrl(tenantId, sync.token) : "";

  async function saveSync(patch) {
    setSyncBusy(true);
    try {
      await saveCalendarSync(tenantId, patch);
    } catch {
      // The subscription reflects the stored state; a failed save
      // simply leaves the card showing what is actually saved.
    } finally {
      setSyncBusy(false);
    }
  }

  function enableSync() {
    // First enable mints the token; re-enable keeps the existing one.
    saveSync(sync && sync.token ? { enabled: true } : { token: newCalendarToken(), enabled: true });
  }

  function regenerate() {
    setConfirmingRegen(false);
    saveSync({ token: newCalendarToken() });
  }

  async function copyUrl() {
    if (!feedUrl) return;
    try {
      await navigator.clipboard.writeText(feedUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      if (urlRef.current) urlRef.current.select();
    }
  }
  const today = useMemo(() => new Date(), []);
  const [cursor, setCursor] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [selectedKey, setSelectedKey] = useState(() => dayKey(today));
  const [mode, setMode] = useState("month");

  const byDay = useMemo(() => appointmentsByDay(leads), [leads]);
  const weeks = useMemo(
    () => buildMonth(cursor.year, cursor.month, byDay, today),
    [cursor, byDay, today]
  );
  // The focus date every mode agrees on: the selected day. Week and
  // day modes are built around it; month mode around `cursor`.
  const focusDate = useMemo(() => new Date(`${selectedKey}T12:00:00`), [selectedKey]);
  const weekCells = useMemo(
    () => buildWeek(focusDate, byDay, today),
    [focusDate, byDay, today]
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
  const weekDayFmt = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" });
  const weekTitle = weekCells.length
    ? `${weekDayFmt.format(weekCells[0].date)} – ${weekDayFmt.format(weekCells[6].date)}, ${weekCells[6].date.getFullYear()}`
    : "";
  const dayTitle = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(focusDate);
  const title = mode === "month" ? monthLabel : mode === "week" ? weekTitle : dayTitle;

  function selectDay(key, syncCursor = false) {
    if (!key) return;
    setSelectedKey(key);
    if (syncCursor) {
      const d = new Date(`${key}T12:00:00`);
      setCursor({ year: d.getFullYear(), month: d.getMonth() });
    }
  }
  function go(delta) {
    if (mode === "month") {
      setCursor((c) => shiftMonth(c.year, c.month, delta));
      return;
    }
    const next = shiftDays(focusDate, delta * (mode === "week" ? 7 : 1));
    if (next) selectDay(dayKey(next), true);
  }
  function goToday() {
    setCursor({ year: today.getFullYear(), month: today.getMonth() });
    setSelectedKey(dayKey(today));
  }
  function switchMode(next) {
    setMode(next);
    if (next === "month") {
      setCursor({ year: focusDate.getFullYear(), month: focusDate.getMonth() });
    }
  }

  const MODES = [
    { id: "month", icon: CalendarDays, label: t("calendar.viewMonth") },
    { id: "week", icon: CalendarRange, label: t("calendar.viewWeek") },
    { id: "day", icon: CalendarClock, label: t("calendar.viewDay") },
  ];

  function appointmentRow(lead, { hideTime = false } = {}) {
    const d = toDate(lead.appointmentAt);
    const meta = [
      hideTime ? "" : d ? timeFmt.format(d) : "",
      lead.businessName || "",
    ].filter(Boolean).join(" · ");
    return (
      <div className="task-row" key={lead.id} onClick={() => onOpen && onOpen(lead)}>
        <Avatar name={lead.name} businessName={lead.businessName} size={30} />
        <div className="task-main">
          <div className="task-title">{lead.name || t("card.unnamed")}</div>
          {meta && <div className="task-meta">{meta}</div>}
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
  }

  return (
    <div className="calendar-view">
      <div className="calendar-head">
        <button className="btn btn-small cal-nav-btn" onClick={() => go(-1)} aria-label={t("calendar.prev")}>
          <ChevronLeft size={16} strokeWidth={1.8} aria-hidden /> {t("calendar.prev")}
        </button>
        <h2 className="calendar-title">{title}</h2>
        <button className="btn btn-small" onClick={goToday}>{t("calendar.today")}</button>
        <button className="btn btn-small cal-nav-btn" onClick={() => go(1)} aria-label={t("calendar.next")}>
          {t("calendar.next")} <ChevronRight size={16} strokeWidth={1.8} aria-hidden />
        </button>
        <div className="cal-switch" role="group" aria-label={t("calendar.viewLabel")}>
          {MODES.map((m) => {
            const Icon = m.icon;
            return (
              <button
                key={m.id}
                className={`cal-switch-btn${mode === m.id ? " active" : ""}`}
                onClick={() => switchMode(m.id)}
                aria-pressed={mode === m.id}
              >
                <Icon size={16} strokeWidth={1.8} aria-hidden /> {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {mode === "month" && (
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
                <span className="calendar-chips">
                  {cell.appointments.slice(0, 3).map((a) => {
                    const d = toDate(a.appointmentAt);
                    return (
                      <span
                        key={a.id}
                        className="calendar-chip"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onOpen) onOpen(a);
                        }}
                      >
                        <span className="calendar-chip-time">{d ? timeFmt.format(d) : ""}</span>
                        <span className="calendar-chip-name">{a.name || t("card.unnamed")}</span>
                      </span>
                    );
                  })}
                  {cell.appointments.length > 3 && (
                    <span className="calendar-more">
                      {t("calendar.moreCount", { n: cell.appointments.length - 3 })}
                    </span>
                  )}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {mode === "week" && (
        <div className="cal-week">
          {weekCells.map((cell) => (
            <div
              key={cell.key}
              className={[
                "cal-week-col",
                cell.isToday ? "cal-week-today" : "",
                cell.key === selectedKey ? "cal-week-selected" : "",
              ].filter(Boolean).join(" ")}
            >
              <button className="cal-week-head" onClick={() => selectDay(cell.key, true)}>
                <span className="cal-week-dow">{weekdayLabels[(cell.date.getDay() + 6) % 7]}</span>
                <span className="cal-week-num">{cell.day}</span>
              </button>
              <div className="cal-week-body">
                {cell.appointments.length ? (
                  cell.appointments.map((lead) => {
                    const d = toDate(lead.appointmentAt);
                    return (
                      <button key={lead.id} className="cal-appt" onClick={() => onOpen && onOpen(lead)}>
                        <span className="cal-appt-time">{d ? timeFmt.format(d) : ""}</span>
                        <span className="cal-appt-name">{lead.name || t("card.unnamed")}</span>
                        {lead.businessName && <span className="cal-appt-biz">{lead.businessName}</span>}
                      </button>
                    );
                  })
                ) : (
                  <span className="cal-week-empty">—</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {mode === "day" && (
        <section className="today-card cal-day">
          {selected.length ? (
            selected.map((lead) => {
              const d = toDate(lead.appointmentAt);
              return (
                <div className="cal-day-item" key={lead.id}>
                  <span className="cal-day-time">{d ? timeFmt.format(d) : ""}</span>
                  <div className="cal-day-body">{appointmentRow(lead, { hideTime: true })}</div>
                </div>
              );
            })
          ) : (
            <p className="today-empty">{t("calendar.noAppointments")}</p>
          )}
        </section>
      )}

      {mode !== "day" && (
        <section className="today-card calendar-day-list">
          <h2 className="today-card-title">{t("calendar.appointmentsOn", { date: selectedLabel })}</h2>
          {selected.length ? (
            selected.map((lead) => appointmentRow(lead))
          ) : (
            <p className="today-empty">{t("calendar.noAppointments")}</p>
          )}
        </section>
      )}

      {tenantId && sync && (
        <section className="today-card calendar-sync">
          <h2 className="today-card-title">{t("sync.title")}</h2>
          <p className="today-note">{t("sync.intro")}</p>
          {google && (
            <div className="sync-google">
              {!google.connected ? (
                <>
                  <p className="today-note">{t("sync.googleIntro")}</p>
                  <div className="sync-actions">
                    <button
                      className="btn btn-primary"
                      disabled={googleBusy}
                      onClick={connectGoogle}
                    >
                      {t("sync.googleConnect")}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <ul className="sync-status">
                    <li>
                      <span className="sync-dot sync-dot-on" aria-hidden="true" />
                      <span>{t("sync.googleConnected", { email: google.email || "Google" })}</span>
                    </li>
                    <li>
                      <span className="sync-status-label">{t("sync.googleLastSync")}</span>
                      <span className="sync-status-value">
                        {google.lastSyncAtMs
                          ? new Date(google.lastSyncAtMs).toLocaleString(intlLocale(lang), { dateStyle: "medium", timeStyle: "short" })
                          : t("sync.googleNever")}
                      </span>
                    </li>
                  </ul>
                  {google.lastSyncError && (
                    <p className="today-note sync-warn">{google.lastSyncError}</p>
                  )}
                  <div className="sync-actions">
                    <button className="btn btn-primary" disabled={googleBusy} onClick={syncGoogleNow}>
                      {t("sync.googleSyncNow")}
                    </button>
                    <button className="btn btn-danger" disabled={googleBusy} onClick={disconnectGoogle}>
                      {t("sync.googleDisconnect")}
                    </button>
                  </div>
                </>
              )}
              {googleNote && <p className="today-note sync-note">{googleNote}</p>}
            </div>
          )}
          {!sync.token ? (
            <div className="sync-actions">
              <button className="btn btn-primary" disabled={syncBusy} onClick={enableSync}>
                {t("sync.enable")}
              </button>
            </div>
          ) : (
            <>
              <ul className="sync-status">
                <li>
                  <span className={`sync-dot ${sync.enabled ? "sync-dot-on" : "sync-dot-off"}`} aria-hidden="true" />
                  <span>{sync.enabled ? t("sync.active") : t("sync.paused")}</span>
                </li>
              </ul>
              {sync.enabled && (
                <>
                  <div className="sync-subscribe-actions">
                    <a className="btn btn-primary" href={appleSubscribeUrl(tenantId, sync.token)}>
                      {t("sync.addApple")}
                    </a>
                  </div>
                  <details className="sync-manual">
                    <summary>
                      {t("sync.manualToggle")}
                      <ChevronDown className="sync-manual-chevron" size={16} strokeWidth={1.8} aria-hidden />
                    </summary>
                    <label className="sync-url-label">{t("sync.urlLabel")}</label>
                    <div className="sync-url-row">
                      <input
                        ref={urlRef}
                        className="sync-url"
                        readOnly
                        value={feedUrl}
                        onFocus={(e) => e.target.select()}
                      />
                      <button className="btn" onClick={copyUrl}>
                        {copied ? t("sync.copied") : t("sync.copy")}
                      </button>
                    </div>
                    <p className="today-note">{t("sync.googleHelp")}</p>
                    <p className="today-note">{t("sync.appleHelp")}</p>
                  </details>
                </>
              )}
              <div className="sync-actions">
                {sync.enabled ? (
                  <button className="btn btn-danger" disabled={syncBusy} onClick={() => saveSync({ enabled: false })}>
                    {t("sync.disable")}
                  </button>
                ) : (
                  <button className="btn btn-primary" disabled={syncBusy} onClick={enableSync}>
                    {t("sync.enable")}
                  </button>
                )}
                <button className="btn" disabled={syncBusy} onClick={() => setConfirmingRegen(true)}>
                  {t("sync.regenerate")}
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {confirmingRegen && (
        <div className="confirm-overlay" onClick={() => !syncBusy && setConfirmingRegen(false)}>
          <div
            className="confirm-card"
            role="dialog"
            aria-modal="true"
            aria-label={t("sync.regenerate")}
            onClick={(e) => e.stopPropagation()}
          >
            <h3>{t("sync.regenerate")}</h3>
            <p>{t("sync.regenWarn")}</p>
            <div className="confirm-actions">
              <button className="btn" disabled={syncBusy} onClick={() => setConfirmingRegen(false)} autoFocus>
                {t("sync.cancel")}
              </button>
              <button className="btn btn-danger-solid" disabled={syncBusy} onClick={regenerate}>
                {t("sync.regenConfirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
