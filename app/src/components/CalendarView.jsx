import React, { useEffect, useMemo, useRef, useState } from "react";
import { appointmentsByDay, buildMonth, shiftMonth, dayKey } from "../lib/calendar";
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

      {tenantId && sync && (
        <section className="today-card calendar-sync">
          <h2 className="today-card-title">{t("sync.title")}</h2>
          <p className="today-note">{t("sync.intro")}</p>
          {google && (
            <div className="sync-google">
              {!google.connected ? (
                <>
                  <p className="today-note">{t("sync.googleIntro")}</p>
                  <button
                    className="btn btn-primary"
                    disabled={googleBusy}
                    onClick={connectGoogle}
                  >
                    {t("sync.googleConnect")}
                  </button>
                </>
              ) : (
                <>
                  <p className="today-note">
                    {t("sync.googleConnected", { email: google.email || "Google" })}
                  </p>
                  <p className="today-note">
                    {google.lastSyncAtMs
                      ? `${t("sync.googleLastSync")}: ${new Date(google.lastSyncAtMs).toLocaleString(intlLocale(lang), { dateStyle: "medium", timeStyle: "short" })}`
                      : t("sync.googleNever")}
                  </p>
                  {google.lastSyncError && (
                    <p className="today-note sync-warn">{google.lastSyncError}</p>
                  )}
                  <div className="sync-actions">
                    <button className="btn btn-small" disabled={googleBusy} onClick={syncGoogleNow}>
                      {t("sync.googleSyncNow")}
                    </button>
                    <button className="btn btn-small" disabled={googleBusy} onClick={disconnectGoogle}>
                      {t("sync.googleDisconnect")}
                    </button>
                  </div>
                </>
              )}
              {googleNote && <p className="today-note">{googleNote}</p>}
            </div>
          )}
          {!sync.token ? (
            <button className="btn btn-primary" disabled={syncBusy} onClick={enableSync}>
              {t("sync.enable")}
            </button>
          ) : (
            <>
              <p className="today-note">{sync.enabled ? t("sync.active") : t("sync.paused")}</p>
              {sync.enabled && (
                <>
                  <div className="sync-subscribe-actions">
                    <a className="btn btn-primary" href={appleSubscribeUrl(tenantId, sync.token)}>
                      {t("sync.addApple")}
                    </a>
                  </div>
                  <details className="sync-manual">
                    <summary>{t("sync.manualToggle")}</summary>
                    <label className="sync-url-label">{t("sync.urlLabel")}</label>
                    <div className="sync-url-row">
                      <input
                        ref={urlRef}
                        className="sync-url"
                        readOnly
                        value={feedUrl}
                        onFocus={(e) => e.target.select()}
                      />
                      <button className="btn btn-small" onClick={copyUrl}>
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
                  <button className="btn btn-small" disabled={syncBusy} onClick={() => saveSync({ enabled: false })}>
                    {t("sync.disable")}
                  </button>
                ) : (
                  <button className="btn btn-small" disabled={syncBusy} onClick={enableSync}>
                    {t("sync.enable")}
                  </button>
                )}
                {!confirmingRegen ? (
                  <button className="btn btn-small" disabled={syncBusy} onClick={() => setConfirmingRegen(true)}>
                    {t("sync.regenerate")}
                  </button>
                ) : (
                  <>
                    <span className="sync-warn">{t("sync.regenWarn")}</span>
                    <button className="btn btn-small" disabled={syncBusy} onClick={regenerate}>
                      {t("sync.regenConfirm")}
                    </button>
                    <button className="btn btn-small" disabled={syncBusy} onClick={() => setConfirmingRegen(false)}>
                      {t("sync.cancel")}
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
