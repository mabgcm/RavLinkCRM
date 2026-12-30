import React, { useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import {
  LayoutDashboard, SquareKanban, List, BarChart3, CalendarDays,
  ClipboardList, PhoneOutgoing, Settings,
} from "lucide-react";
import { auth, db } from "./firebase-config";
import { subscribeLeads, subscribeTenantStages, subscribeTenantScoring, subscribeTenantInfo, saveUserLanguage } from "./lib/leads";
import { STAGES } from "./lib/constants";
import { LangContext, LANGUAGES, LANGUAGE_IDS, DEFAULT_LANGUAGE, translate, LanguageSwitcher } from "./lib/i18n";
import Login from "./components/Login";
import PipelineBoard from "./components/PipelineBoard";
import LeadList from "./components/LeadList";
import TodayView from "./components/TodayView";
import ReportsView from "./components/ReportsView";
import CalendarView from "./components/CalendarView";
import SurveyView from "./components/SurveyView";
import CallbackTestView from "./components/CallbackTestView";
import SettingsView from "./components/SettingsView";
import LeadDetail from "./components/LeadDetail";
import LeadForm from "./components/LeadForm";

/**
 * One-time first-login prompt: shown before the board when the user's
 * users/{uid} doc has no `language` yet. Bilingual by design — the user
 * has not chosen a language yet, so the question is asked in both.
 * Picking one saves users/{uid}.language (the only field the rules let a
 * user write on their own doc).
 */
function LanguagePrompt({ onPick }) {
  const [busy, setBusy] = useState(false);
  async function pick(id) {
    setBusy(true);
    try {
      await onPick(id);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="confirm-overlay">
      <div className="confirm-card lang-prompt">
        <h3>{translate("en", "langPrompt")}</h3>
        <p>{translate("tr", "langPrompt")}</p>
        <div className="lang-prompt-actions">
          {LANGUAGES.map((l) => (
            <button
              key={l.id}
              className="btn btn-primary btn-block"
              disabled={busy}
              onClick={() => pick(l.id)}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(undefined); // undefined = still loading
  const [membership, setMembership] = useState(null);
  const [leads, setLeads] = useState([]);
  const [tenantStages, setTenantStages] = useState(null);
  const [tenantScoring, setTenantScoring] = useState(null);
  const [tenantInfo, setTenantInfo] = useState(null);
  const [view, setView] = useState("today");
  const [leadsLoaded, setLeadsLoaded] = useState(false);
  const [deepLinkHandled, setDeepLinkHandled] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [lang, setLangState] = useState(DEFAULT_LANGUAGE);
  const [langPromptOpen, setLangPromptOpen] = useState(false);

  const t = (key, vars) => translate(lang, key, vars);
  const langCtx = useMemo(
    () => ({ lang, t, setLang: (next) => changeLang(next) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lang, user, membership]
  );

  useEffect(() => {
    document.documentElement.lang = lang;
    // Arabic is the one RTL panel language: flipping dir on the root
    // mirrors the flex/grid layout automatically (see the [dir="rtl"]
    // overrides in styles.css for the few physical properties that do
    // not flip on their own).
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);

  useEffect(() => onAuthStateChanged(auth, (u) => setUser(u || null)), []);

  useEffect(() => {
    if (!user) {
      setMembership(null);
      return;
    }
    let cancelled = false;
    getDoc(doc(db, "users", user.uid))
      .then((snap) => {
        if (cancelled) return;
        const data = snap.exists() ? snap.data() : null;
        setMembership(data);
        // The stored language wins; no stored language → ask once, now.
        if (data && LANGUAGE_IDS.includes(data.language)) {
          setLangState(data.language);
          setLangPromptOpen(false);
        } else if (data) {
          setLangPromptOpen(true);
        }
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) setLoadError("membership");
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  /**
   * Switch the UI language immediately; when a membership doc exists the
   * choice is also saved to users/{uid}.language so it follows the user.
   */
  async function changeLang(next) {
    if (!LANGUAGE_IDS.includes(next)) return;
    setLangState(next);
    if (user && membership) {
      try {
        await saveUserLanguage(user.uid, next);
        setMembership((m) => (m ? { ...m, language: next } : m));
        setLangPromptOpen(false);
      } catch (err) {
        console.error("could not save language", err);
      }
    }
  }

  const tenantId = membership && membership.tenantId;
  const actorName = (membership && membership.displayName) || (user && user.email) || "user";

  useEffect(() => {
    if (!tenantId) return;
    const unsub = subscribeLeads(
      tenantId,
      (data) => {
        setLeads(data);
        setLeadsLoaded(true);
      },
      (err) => {
        console.error(err);
        setLoadError("leads");
      }
    );
    return unsub;
  }, [tenantId]);

  // Deep link: notification emails link to the panel as ?lead=<id>.
  // Once the leads have loaded, open that lead's detail exactly once.
  useEffect(() => {
    if (deepLinkHandled || !leadsLoaded) return;
    let leadId = null;
    try {
      leadId = new URLSearchParams(window.location.search).get("lead");
    } catch {
      leadId = null;
    }
    setDeepLinkHandled(true);
    if (!leadId) return;
    const lead = leads.find((l) => l.id === leadId);
    if (lead) setSelected(lead);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadsLoaded, deepLinkHandled]);

  useEffect(() => {
    if (!tenantId) return;
    const unsub = subscribeTenantStages(tenantId, setTenantStages, (err) =>
      console.error("tenant stages subscription failed", err)
    );
    return unsub;
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId) return;
    const unsub = subscribeTenantScoring(tenantId, setTenantScoring, (err) =>
      console.error("tenant scoring subscription failed", err)
    );
    return unsub;
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId) return;
    const unsub = subscribeTenantInfo(tenantId, setTenantInfo, (err) =>
      console.error("tenant info subscription failed", err)
    );
    return unsub;
  }, [tenantId]);

  // Custom stages from the tenant doc win (their labels are the tenant's
  // own data, shown as-is); otherwise the built-in defaults, whose labels
  // are panel chrome and follow the UI language.
  const stages = tenantStages && tenantStages.length
    ? tenantStages
    : STAGES.map((s) => ({ ...s, label: t(`stage.${s.id}`) }));

  // Keep the open detail panel in sync with real-time updates.
  useEffect(() => {
    if (!selected) return;
    const fresh = leads.find((l) => l.id === selected.id);
    if (fresh && fresh !== selected) setSelected(fresh);
  }, [leads, selected]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return leads;
    const digits = q.replace(/\D/g, "");
    return leads.filter((l) => {
      if ((l.name || "").toLowerCase().includes(q)) return true;
      if ((l.businessName || "").toLowerCase().includes(q)) return true;
      if (digits && (l.phoneKey || "").replace(/\D/g, "").includes(digits)) return true;
      if ((l.phone || "").replace(/\D/g, "").includes(digits) && digits) return true;
      return false;
    });
  }, [leads, search]);

  let content;
  if (user === undefined) {
    content = <div className="center-note">{t("loading")}</div>;
  } else if (!user) {
    content = <Login />;
  } else if (loadError) {
    content = (
      <div className="center-note error">
        {t(loadError === "leads" ? "leadsLoadError" : "membershipLoadError")}
      </div>
    );
  } else if (!membership) {
    content = (
      <div className="center-note">
        <p>{t("notLinkedTitle")}</p>
        <p className="muted">{t("notLinkedHelp", { uid: user.uid })}</p>
        <button className="btn" onClick={() => signOut(auth)}>{t("signOut")}</button>
      </div>
    );
  } else {
    content = (
      <div className="app">
        <aside className="sidebar">
          <div className="brand">
            <span className="brand-mark">RL</span>
            <span className="brand-name">Rav Link <span>CRM</span></span>
          </div>
          <nav className="side-nav">
            <button className={view === "today" ? "active" : ""} onClick={() => setView("today")}>
              <span className="nav-ico"><LayoutDashboard size={20} strokeWidth={1.8} aria-hidden /></span> {t("nav.today")}
            </button>
            <button className={view === "board" ? "active" : ""} onClick={() => setView("board")}>
              <span className="nav-ico"><SquareKanban size={20} strokeWidth={1.8} aria-hidden /></span> {t("nav.pipeline")}
              <span className="nav-count">{leads.length}</span>
            </button>
            <button className={view === "list" ? "active" : ""} onClick={() => setView("list")}>
              <span className="nav-ico"><List size={20} strokeWidth={1.8} aria-hidden /></span> {t("nav.allLeads")}
              <span className="nav-count">{leads.length}</span>
            </button>
            <button className={view === "reports" ? "active" : ""} onClick={() => setView("reports")}>
              <span className="nav-ico"><BarChart3 size={20} strokeWidth={1.8} aria-hidden /></span> {t("nav.reports")}
            </button>
            <button className={view === "calendar" ? "active" : ""} onClick={() => setView("calendar")}>
              <span className="nav-ico"><CalendarDays size={20} strokeWidth={1.8} aria-hidden /></span> {t("nav.calendar")}
            </button>
            <button className={view === "survey" ? "active" : ""} onClick={() => setView("survey")}>
              <span className="nav-ico"><ClipboardList size={20} strokeWidth={1.8} aria-hidden /></span> {t("nav.survey")}
            </button>
            <button className={view === "callbackTest" ? "active" : ""} onClick={() => setView("callbackTest")}>
              <span className="nav-ico"><PhoneOutgoing size={20} strokeWidth={1.8} aria-hidden /></span> {t("nav.callbackTest")}
            </button>
            <button className={view === "settings" ? "active" : ""} onClick={() => setView("settings")}>
              <span className="nav-ico"><Settings size={20} strokeWidth={1.8} aria-hidden /></span> {t("nav.settings")}
            </button>
          </nav>
          <div className="sidebar-foot">
            <div className="user-chip" title={user.email || ""}>{actorName}</div>
            <LanguageSwitcher />
            <button className="btn btn-ghost btn-small" onClick={() => signOut(auth)}>{t("signOut")}</button>
          </div>
        </aside>

        <div className="content">
          <header className="page-head">
            <div className="page-title">
              <h1>
                {t(
                  {
                    today: "nav.today",
                    board: "nav.pipeline",
                    list: "nav.allLeads",
                    reports: "nav.reports",
                    calendar: "nav.calendar",
                    survey: "nav.survey",
                    callbackTest: "nav.callbackTest",
                    settings: "nav.settings",
                  }[view] || "nav.today"
                )}
              </h1>
              <p className="muted">
                {t("leadsCount", { filtered: filtered.length, total: leads.length })}
                {search.trim() ? t("leadsFilteredSuffix") : ""}
              </p>
            </div>
            <div className="page-actions">
              <input
                className="search"
                placeholder={t("searchPlaceholder")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <button className="btn btn-primary" onClick={() => setShowForm(true)}>{t("addLead")}</button>
            </div>
          </header>

          <main className="main">
            {view === "today" && (
              <TodayView
                leads={filtered}
                tenantId={tenantId}
                actorName={actorName}
                onOpen={setSelected}
                stages={stages}
                onNavigate={setView}
                onQuickAdd={() => setShowForm(true)}
              />
            )}
            {view === "board" && (
              <PipelineBoard
                leads={filtered}
                tenantId={tenantId}
                actorName={actorName}
                onOpen={setSelected}
                stages={stages}
                scoring={tenantScoring}
                tenantInfo={tenantInfo}
                onQuickAdd={() => setShowForm(true)}
              />
            )}
            {view === "list" && (
              <LeadList leads={filtered} onOpen={setSelected} stages={stages} />
            )}
            {view === "reports" && <ReportsView leads={filtered} stages={stages} />}
            {view === "calendar" && <CalendarView leads={filtered} tenantId={tenantId} onOpen={setSelected} />}
            {view === "survey" && <SurveyView tenantId={tenantId} />}
            {view === "callbackTest" && <CallbackTestView tenantId={tenantId} />}
            {view === "settings" && (
              <SettingsView
                tenantId={tenantId}
                tenantInfo={tenantInfo}
                scoring={tenantScoring}
                stages={stages}
                leads={leads}
              />
            )}
          </main>
        </div>

        {selected && (
          <LeadDetail
            lead={selected}
            tenantId={tenantId}
            actorName={actorName}
            onClose={() => setSelected(null)}
            stages={stages}
          />
        )}
        {showForm && (
          <LeadForm
            tenantId={tenantId}
            actorName={actorName}
            onClose={() => setShowForm(false)}
            onOpenLead={setSelected}
          />
        )}
        {langPromptOpen && <LanguagePrompt onPick={changeLang} />}
      </div>
    );
  }

  return <LangContext.Provider value={langCtx}>{content}</LangContext.Provider>;
}
