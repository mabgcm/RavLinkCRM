import React, { useEffect, useState } from "react";
import { ArrowRight, ChevronDown, ChevronRight, X } from "lucide-react";
import {
  STAGES, OWNERS, LOSS_REASONS, SERVICES, SOURCES, SERVICE_AREAS, TIMING_OPTIONS,
  serviceLabel, sourceLabel, timingLabel, stageColor,
} from "../lib/constants";
import {
  subscribeActivities, subscribeCalls, fetchTranscript, fetchTranslations,
  addNote, markOptOut, moveStage, editLead, deleteLead, fmtDateTime,
  leadDateInputValue, leadDateTimeInputValue, sendLeadEmail,
} from "../lib/leads";
import { useLang, labelOr, LANGUAGES } from "../lib/i18n";
import { uxT } from "../lib/i18nUx";
import { googleCalendarTemplateUrl, buildSingleEventIcs } from "../lib/calendarSync";
import { translateReason } from "../lib/reasonI18n";
import { translateSummary, translateNextStep } from "../lib/summaryI18n";
import { shouldAutoTranslateSummary, shouldAutoTranslateLeadSummary } from "../lib/callSummaryI18n";
import Avatar from "./Avatar";
import StageMovePrompt from "./StageMovePrompt";

function Row({ label, children }) {
  return (
    <div className="detail-row">
      <span className="detail-label">{label}</span>
      <span className="detail-value">{children || "—"}</span>
    </div>
  );
}

/**
 * A select in the panel's control language (form pass): native
 * browser chrome off, Lucide chevron in a wrapper span — the same
 * .select-wrap treatment Settings and the stage manager use.
 */
function PanelSelect(props) {
  return (
    <span className="select-wrap">
      <select {...props} />
      <ChevronDown className="select-chevron" size={16} strokeWidth={1.8} aria-hidden />
    </span>
  );
}

/**
 * Stage tracker (Monday/HubSpot pattern): the lead's progress through the
 * pipeline as a segmented bar under the detail header. Clicking a segment
 * moves the lead to that stage.
 */
function StageTracker({ stages, currentId, onMove }) {
  const { t: baseT, lang } = useLang();
  const t = uxT(baseT, lang);
  const idx = stages.findIndex((s) => s.id === currentId);
  if (idx < 0) return null;
  return (
    <>
    {/* Mobile-only summary (CSS-gated): the full tracker collapses to
        "3/6 · {label}" on small screens. */}
    <div className="stage-tracker-summary">
      {t("detail.stageSummary", { current: idx + 1, total: stages.length, label: stages[idx].label })}
    </div>
    <div className="stage-tracker" role="tablist" aria-label={t("detail.trackerAria")}>
      {stages.map((s, i) => {
        const state = i < idx ? "done" : i === idx ? "current" : "todo";
        return (
          <button
            key={s.id}
            role="tab"
            aria-selected={state === "current"}
            className={`stage-step stage-step-${state}`}
            style={state === "current" ? { background: stageColor(s.id, stages), borderColor: stageColor(s.id, stages), ...(s.id === "nurture" ? { color: "#6B3A00" } : {}) } : undefined}
            onClick={() => state !== "current" && onMove(s.id)}
            title={state === "current" ? s.label : t("detail.moveToTitle", { label: s.label })}
          >
            {s.label}
          </button>
        );
      })}
    </div>
    </>
  );
}

/**
 * Collapsible detail section (P0): the heading is a <button> with a
 * chevron; content renders only while open. Contact & consent and
 * the danger zone start closed; the activity timeline starts open.
 */
function CollapsibleSection({ title, defaultOpen = false, className = "", children }) {
  const { t: baseT, lang } = useLang();
  const t = uxT(baseT, lang);
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={className}>
      <h3>
        <button
          type="button"
          className="section-toggle"
          aria-expanded={open}
          aria-label={open ? t("detail.collapseSection") : t("detail.expandSection")}
          onClick={() => setOpen(!open)}
        >
          <span>{title}</span>
          {open
            ? <ChevronDown size={16} strokeWidth={1.8} aria-hidden />
            : <ChevronRight size={16} strokeWidth={1.8} aria-hidden />}
        </button>
      </h3>
      {open && children}
    </section>
  );
}

/**
 * Fallback label for an activity type with no dictionary entry:
 * "some_new_type" → "Some new type" — never the raw snake_case.
 */
function prettifyType(type) {
  if (!type) return "";
  const s = String(type).replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function fmtSecs(secs) {
  if (typeof secs !== "number") return "";
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Chat-style rendering of turns: agent left, other side right. */
function Thread({ turns, agentLabel, userLabel, showSecs }) {
  return (
    <div className="transcript-thread">
      {turns.map((t, i) => (
        <div key={i} className={`tt-row ${t.role === "agent" ? "agent" : "user"}`}>
          <div className="tt-meta">
            {t.role === "agent" ? agentLabel : userLabel}
            {showSecs && fmtSecs(t.secs) ? ` · ${fmtSecs(t.secs)}` : ""}
          </div>
          <div className="tt-bubble">{t.text}</div>
        </div>
      ))}
    </div>
  );
}

/**
 * A conversation thread (call transcript or WhatsApp source) with a
 * "Translate to <CRM language>" toggle. Translation goes through the
 * translateContent function and is cached in component state only —
 * the stored turns are never modified; "Show original" switches back.
 */
function TranslatableThread({ tenantId, turns, agentLabel, userLabel, showSecs, emptyNote }) {
  const { t, lang } = useLang();
  const [translated, setTranslated] = useState(null); // string[] aligned with turns
  const [showing, setShowing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  if (!turns || !turns.length) return <div className="transcript-note">{emptyNote}</div>;

  const langName = (LANGUAGES.find((l) => l.id === lang) || {}).label || lang;

  async function onTranslate() {
    setBusy(true);
    setError(false);
    try {
      const { status, body } = await fetchTranslations(
        tenantId,
        turns.map((x) => x.text),
        lang
      );
      if (status === 200 && body && Array.isArray(body.translations)) {
        setTranslated(body.translations);
        setShowing(true);
      } else {
        setError(true);
      }
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  const displayTurns = showing && translated
    ? turns.map((x, i) => ({ ...x, text: translated[i] != null ? translated[i] : x.text }))
    : turns;

  return (
    <div>
      <div className="translate-bar">
        {!translated ? (
          <button type="button" className="btn btn-small" onClick={onTranslate} disabled={busy}>
            {busy ? t("tx.translating") : t("tx.to", { lang: langName })}
          </button>
        ) : (
          <button type="button" className="btn btn-small" onClick={() => setShowing(!showing)}>
            {showing ? t("tx.showOriginal") : t("tx.showTranslation")}
          </button>
        )}
        {error && <span className="transcript-note">{t("tx.error")}</span>}
      </div>
      <Thread turns={displayTurns} agentLabel={agentLabel} userLabel={userLabel} showSecs={showSecs} />
    </div>
  );
}

/**
 * "View transcript" toggle for one call in the timeline. Renders the turns
 * stored on the call record when present; otherwise fetches them through
 * the getTranscript function (501 → friendly note).
 */
function CallTranscript({ tenantId, conversationId, storedTurns }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState({ status: "idle", turns: null });

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (!next || storedTurns || state.status !== "idle") return;
    setState({ status: "loading", turns: null });
    try {
      const { status, body } = await fetchTranscript(tenantId, conversationId);
      if (status === 200 && body && Array.isArray(body.turns)) {
        setState({ status: "ready", turns: body.turns });
      } else if (status === 501) {
        setState({ status: "not-configured", turns: null });
      } else {
        setState({ status: "error", turns: null });
      }
    } catch {
      setState({ status: "error", turns: null });
    }
  }

  const turns = storedTurns || (state.status === "ready" ? state.turns : null);

  return (
    <div className="transcript">
      <button type="button" className="btn btn-small" onClick={toggle}>
        {open ? t("tr.hide") : t("tr.view")}
      </button>
      {open && turns && (
        <TranslatableThread
          tenantId={tenantId}
          turns={turns}
          agentLabel={t("tr.agent")}
          userLabel={t("tr.caller")}
          showSecs
          emptyNote={t("tr.noTurns")}
        />
      )}
      {open && !turns && state.status === "loading" && (
        <div className="transcript-note">{t("tr.loading")}</div>
      )}
      {open && !turns && state.status === "not-configured" && (
        <div className="transcript-note">{t("tr.notConfigured")}</div>
      )}
      {open && !turns && state.status === "error" && (
        <div className="transcript-note">{t("tr.error")}</div>
      )}
    </div>
  );
}

/**
 * "View source" toggle for one activity: the raw material the lead came
 * from, stored on the activity at intake — the WhatsApp conversation,
 * the website form's answers, or the email itself.
 */
function SourceContent({ tenantId, content }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  if (!content || !content.type) return null;
  return (
    <div className="transcript">
      <button type="button" className="btn btn-small" onClick={() => setOpen(!open)}>
        {open ? t("src.hide") : t("src.view")}
      </button>
      {open && content.type === "whatsapp" && (
        <TranslatableThread
          tenantId={tenantId}
          turns={(content.turns || []).map((x) => ({
            role: x.role === "assistant" ? "agent" : "user",
            text: x.text,
          }))}
          agentLabel={t("tr.assistant")}
          userLabel={t("tr.customer")}
          showSecs={false}
          emptyNote={t("src.noMessages")}
        />
      )}
      {open && content.type === "form" && (
        <div className="source-fields">
          {(content.fields || []).map((f, i) => (
            <div className="detail-row" key={i}>
              <span className="detail-label">{f.label}</span>
              <span className="detail-value">{f.value}</span>
            </div>
          ))}
        </div>
      )}
      {open && content.type === "email" && (
        <div className="source-email">
          <div className="detail-row">
            <span className="detail-label">{t("src.from")}</span>
            <span className="detail-value">{content.from || "—"}</span>
          </div>
          <div className="detail-row">
            <span className="detail-label">{t("src.subject")}</span>
            <span className="detail-value">{content.subject || "—"}</span>
          </div>
          {content.date && (
            <div className="detail-row">
              <span className="detail-label">{t("src.date")}</span>
              <span className="detail-value">{content.date}</span>
            </div>
          )}
          <div className="source-email-body">{content.body}</div>
        </div>
      )}
    </div>
  );
}

/**
 * An AI-generated call summary, auto-translated into the panel language
 * through the translateContent function. The original shows while the
 * translation loads and whenever it fails; once translated, a small
 * toggle switches between the translation and the original (same chrome
 * as the transcript threads). Stored data is never modified — the
 * translation lives in this component's state, keyed by language + text
 * so a language switch re-fetches and a stale translation never shows.
 */
function AutoTranslatedText({ tenantId, text }) {
  const { t, lang } = useLang();
  const [fetched, setFetched] = useState({ key: "", translated: null });
  const [showing, setShowing] = useState(true);

  useEffect(() => {
    setShowing(true);
    if (!text || lang === "en") return undefined;
    let cancelled = false;
    (async () => {
      try {
        const { status, body } = await fetchTranslations(tenantId, [text], lang);
        if (cancelled) return;
        if (status === 200 && body && Array.isArray(body.translations) && body.translations[0]) {
          setFetched({ key: `${lang}\n${text}`, translated: body.translations[0] });
        }
      } catch {
        // Translation failed — the original stays on screen, no toggle.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tenantId, text, lang]);

  const translated = fetched.key === `${lang}\n${text}` ? fetched.translated : null;
  if (!translated) return <>{text}</>;
  return (
    <div>
      <div>{showing ? translated : text}</div>
      <div className="translate-bar">
        <button type="button" className="btn btn-small" onClick={() => setShowing(!showing)}>
          {showing ? t("tx.showOriginal") : t("tx.showTranslation")}
        </button>
      </div>
    </div>
  );
}

/**
 * One stored summary, rendered in the panel language by the first rule
 * that applies: (1) a known system/bot template → the offline pattern
 * translation (summaryI18n); (2) an AI call summary → auto-translation
 * (callSummaryI18n + AutoTranslatedText); (3) anything else is user /
 * conversation data and renders exactly as stored.
 */
function SummaryBody({ tenantId, text, patternText, autoEligible }) {
  if (!text) return null;
  if (patternText && patternText !== text) return <>{patternText}</>;
  if (autoEligible) return <AutoTranslatedText tenantId={tenantId} text={text} />;
  return <>{text}</>;
}

/** Match a timeline activity to its call record (by conversation id, else by transcript link). */
function findCall(activity, calls) {  if (activity.elevenLabsConversationId) {
    return calls.find((c) => c.elevenLabsConversationId === activity.elevenLabsConversationId) || null;
  }
  if (activity.transcriptUrl) {
    return calls.find((c) => c.transcriptUrl && c.transcriptUrl === activity.transcriptUrl) || null;
  }
  return null;
}

/** Conversation id for an activity: stored field, matched call, or parsed from the ElevenLabs link. */
function conversationIdOf(activity, call) {
  if (activity.elevenLabsConversationId) return activity.elevenLabsConversationId;
  if (call && call.elevenLabsConversationId) return call.elevenLabsConversationId;
  const m = (activity.transcriptUrl || "").match(/conversations\/([^/?#]+)/);
  return m ? m[1] : "";
}

export default function LeadDetail({ lead, tenantId, actorName, onClose, stages = STAGES }) {
  const { t: baseT, lang } = useLang();
  const t = uxT(baseT, lang);

  // Stored score reasons are composed server-side in English from a fixed
  // vocabulary — translate them at display time (see lib/reasonI18n.js).
  const reasonHelpers = {
    serviceLabel: (seg) => labelOr(t, `service.${seg}`, serviceLabel(seg)),
  };
  const showReason = (reason) => translateReason(reason, lang, reasonHelpers);
  // System summaries are stored in English — translate them at display
  // time too (see lib/summaryI18n.js). Stage labels come from the
  // tenant's own stage list (already localized for the defaults).
  const summaryHelpers = {
    sourceLabel: (seg) => labelOr(t, `source.${seg}`, sourceLabel(seg)),
    stageLabel: (id) => {
      const s = stages.find((x) => x.id === id);
      return s ? s.label : labelOr(t, `stage.${id}`, id);
    },
    fieldLabel: (key) => labelOr(t, `field.${key}`, key),
  };
  const showSummary = (summary) => translateSummary(summary, lang, summaryHelpers);
  // Actor is a person's display name (data) except for two sentinels.
  const actorLabel = (actor) =>
    !actor ? "" : actor === "agent" ? t("actor.agent") : actor === "user" ? t("actor.user") : actor;
  const [activities, setActivities] = useState([]);
  const [calls, setCalls] = useState([]);
  const [note, setNote] = useState("");
  const [nextStep, setNextStep] = useState(lead.nextStep || "");
  // Until the user actually types, the next-step input DISPLAYS the
  // localized form of a stored English default while `nextStep` keeps
  // the raw stored value — saving without editing never writes a
  // translation back over the stored default.
  const [nextStepDirty, setNextStepDirty] = useState(false);
  // The quick editor's date half: a datetime-local value in Toronto
  // wall clock (leadDateTimeInputValue), saved together with the text
  // into nextStepAt (leadEdit accepts both the date-only and the
  // datetime shape and compares them as instants).
  const [nextStepAtInput, setNextStepAtInput] = useState(() =>
    leadDateTimeInputValue(lead.nextStepAt)
  );
  const [lossReason, setLossReason] = useState(lead.lossReason || "");

  // ---- Full edit form: every stored field editable after the fact.
  // The form holds RAW input values; lib/leadEdit.js (via leads.js
  // editLead) converts, diffs and writes only what changed, then drops
  // an "edited" activity naming the changed fields. Stage is NOT part
  // of the form — it stays on moveStage (stage tracker + select),
  // which owns the stageSince clocks and the stage_change activity.
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState(null);
  const [editError, setEditError] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editBusy, setEditBusy] = useState(false);

  // ---- Calendar quick actions: push this lead's appointment into the
  // owner's own calendar — a prefilled Google Calendar link, or a
  // single-event .ics download (lib/calendarSync.js). Both are pure
  // client-side; the tenant-wide subscription lives on the Calendar
  // screen.
  function downloadAppointmentIcs() {
    const ics = buildSingleEventIcs(lead);
    if (!ics) return;
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `appointment-${lead.id || "event"}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function formFromLead(l) {
    return {
      name: l.name || "",
      businessName: l.businessName || "",
      phone: l.phone || "",
      email: l.email || "",
      service: l.service || "",
      area: l.area || "",
      timing: l.timing || "unknown",
      decisionMaker:
        l.decisionMaker === true ? "true"
        : l.decisionMaker === false ? "false"
        : l.decisionMaker === "access" ? "access" : "",
      budgetSignal: l.budgetSignal || "unknown",
      urgency: l.urgency || "normal",
      score: l.score || "B",
      scoreReason: l.scoreReason || "",
      source: l.source || "",
      sourceDetail: l.sourceDetail || "",
      owner: l.owner || "Unassigned",
      nextStep: l.nextStep || "",
      nextStepAt: leadDateInputValue(l.nextStepAt),
      appointmentAt: leadDateTimeInputValue(l.appointmentAt),
      appointmentLink: l.appointmentLink || "",
      language: l.language || "EN",
      consentBasis: l.consentBasis || "",
      marketingConsent: Boolean(l.marketingConsent),
      summary: l.summary || "",
      lossReason: l.lossReason || "",
    };
  }

  function startEdit() {
    setEditForm(formFromLead(lead));
    setEditError("");
    setEditNote("");
    setEditing(true);
  }

  const setField = (k) => (e) => {
    const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setEditForm((f) => ({ ...f, [k]: v }));
  };

  async function saveEdit(e) {
    e.preventDefault();
    if (!editForm.name.trim()) return setEditError(t("form.nameRequired"));
    setEditBusy(true);
    setEditError("");
    setEditNote("");
    try {
      const { changed } = await editLead(tenantId, lead, editForm, actorName);
      if (!changed.length) {
        setEditNote(t("edit.noChanges"));
      } else {
        setEditing(false);
      }
    } catch (err) {
      console.error("edit lead failed", err);
      setEditError(t("edit.failed"));
    } finally {
      setEditBusy(false);
    }
  }

  /** Quick single-field editors (owner select, loss reason, next-step
      save) go through the same diff + "edited" activity path. */
  async function quickEdit(patch) {
    try {
      await editLead(tenantId, lead, { ...formFromLead(lead), ...patch }, actorName);
    } catch (err) {
      console.error("quick edit failed", err);
    }
  }

  useEffect(() => {
    const unsub = subscribeActivities(tenantId, lead.id, setActivities, (err) =>
      console.error("activities subscription failed", err)
    );
    return unsub;
  }, [tenantId, lead.id]);

  useEffect(() => {
    const unsub = subscribeCalls(tenantId, lead.id, setCalls, (err) =>
      console.error("calls subscription failed", err)
    );
    return unsub;
  }, [tenantId, lead.id]);

  useEffect(() => {
    setNextStep(lead.nextStep || "");
    setNextStepDirty(false);
    setNextStepAtInput(leadDateTimeInputValue(lead.nextStepAt));
    setLossReason(lead.lossReason || "");
  }, [lead.id, lead.nextStep, lead.nextStepAt, lead.lossReason]);

  async function onAddNote(e) {
    e.preventDefault();
    if (!note.trim()) return;
    await addNote(tenantId, lead.id, note.trim(), actorName);
    setNote("");
  }

  const [confirmingOptOut, setConfirmingOptOut] = useState(false);

  async function confirmOptOut() {
    setConfirmingOptOut(false);
    await markOptOut(tenantId, lead, actorName);
  }

  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  function askDelete() {
    setDeleteError("");
    setConfirmingDelete(true);
  }

  async function confirmDelete() {
    setDeleting(true);
    try {
      await deleteLead(tenantId, lead.id);
      onClose();
    } catch (err) {
      console.error("delete lead failed", err);
      setDeleting(false);
      setDeleteError(t("detail.deleteError"));
    }
  }

  async function saveNextStep() {
    // Text and date save together into nextStep / nextStepAt.
    // Clearing the text clears the date with it — a step that does
    // not exist cannot sit on the calendar.
    if (!nextStep.trim()) {
      await quickEdit({ nextStep: "", nextStepAt: "" });
      setNextStepAtInput("");
    } else {
      await quickEdit({ nextStep, nextStepAt: nextStepAtInput });
    }
    setNextStepDirty(false);
  }

  // ---- Stage-move prompt: a stage change first asks for the next
  // step toward the new stage + its date (StageMovePrompt). Save moves
  // WITH the step, Skip moves only, Cancel stays. Both the tracker and
  // the stage select route through here.
  const [pendingStage, setPendingStage] = useState(null);

  function requestMove(stageId) {
    if (!stageId || stageId === lead.stage) return;
    setPendingStage(stages.find((s) => s.id === stageId) || { id: stageId, label: stageId });
  }

  async function confirmMove(patch) {
    const target = pendingStage;
    setPendingStage(null);
    if (target) await moveStage(tenantId, lead, target.id, actorName, patch || null);
  }

  async function saveLossReason(value) {
    setLossReason(value);
    await quickEdit({ lossReason: value });
  }

  // Email compose (F3 front end) — lives in the contact section.
  const [mailSubject, setMailSubject] = useState("");
  const [mailBody, setMailBody] = useState("");
  const [mailState, setMailState] = useState("idle"); // idle|sending|sent|not-configured|no-email|error
  const [mailOpen, setMailOpen] = useState(true);

  async function onSendMail(e) {
    e.preventDefault();
    if (!mailSubject.trim() || !mailBody.trim() || mailState === "sending") return;
    setMailState("sending");
    try {
      const { status, body } = await sendLeadEmail(
        tenantId, lead.id, mailSubject.trim(), mailBody.trim()
      );
      if (status === 200) {
        // Success: note shown, form closed. The server writes the
        // timeline activity; the subscription surfaces it below.
        setMailState("sent");
        setMailOpen(false);
        setMailSubject("");
        setMailBody("");
      } else if (status === 501) {
        setMailState("not-configured");
      } else if (status === 400 && body && body.error === "lead_has_no_email") {
        setMailState("no-email");
      } else {
        setMailState("error");
      }
    } catch (err) {
      console.error("send lead email failed", err);
      setMailState("error");
    }
  }

  return (
    <div className="detail-overlay" onClick={onClose}>
      <div className="detail-panel" onClick={(e) => e.stopPropagation()}>
        <div className="detail-sticky">
        <header className="detail-head">
          <div className="detail-title">
            <Avatar name={lead.name} businessName={lead.businessName} size={44} />
            <div>
              <h2>{lead.name || t("detail.unnamedLead")}</h2>
              <div className="detail-sub">
                {lead.businessName || ""} · {labelOr(t, `source.${lead.source}`, sourceLabel(lead.source))} · {t("detail.created")} {fmtDateTime(lead.createdAt, lang)}
              </div>
            </div>
          </div>
          <button className="btn btn-ghost detail-close" onClick={onClose} aria-label={t("close")}><X size={20} strokeWidth={1.8} aria-hidden /></button>
        </header>

        <StageTracker
          stages={stages}
          currentId={lead.stage}
          onMove={requestMove}
        />
        </div>

        <div className="detail-grid">
          {editing ? (
          <form className="lead-edit-form" onSubmit={saveEdit}>
            {editError && <div className="form-error span2">{editError}</div>}
            {editNote && <div className="muted span2">{editNote}</div>}
            <label>{t("form.name")}<input value={editForm.name} onChange={setField("name")} required /></label>
            <label>{t("form.businessName")}<input value={editForm.businessName} onChange={setField("businessName")} /></label>
            <label>{t("form.phone")}<input value={editForm.phone} onChange={setField("phone")} placeholder="+1 …" /></label>
            <label>{t("form.email")}<input type="email" value={editForm.email} onChange={setField("email")} /></label>
            <label>
              {t("form.service")}
              <PanelSelect value={editForm.service} onChange={setField("service")}>
                <option value="">{t("selectPlaceholder")}</option>
                {editForm.service && !SERVICES.some((s) => s.id === editForm.service) && (
                  <option value={editForm.service}>{editForm.service}</option>
                )}
                {SERVICES.map((s) => (
                  <option key={s.id} value={s.id}>{labelOr(t, `service.${s.id}`, s.label)}</option>
                ))}
              </PanelSelect>
            </label>
            <label>
              {t("form.area")}
              <PanelSelect value={editForm.area} onChange={setField("area")}>
                <option value="">{t("selectPlaceholder")}</option>
                {editForm.area && !SERVICE_AREAS.includes(editForm.area) && (
                  <option value={editForm.area}>{editForm.area}</option>
                )}
                {SERVICE_AREAS.map((a) => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </PanelSelect>
            </label>
            <label>
              {t("field.source")}
              <PanelSelect value={editForm.source} onChange={setField("source")}>
                <option value="">{t("selectPlaceholder")}</option>
                {editForm.source && !SOURCES.some((s) => s.id === editForm.source) && (
                  <option value={editForm.source}>{editForm.source}</option>
                )}
                {SOURCES.map((s) => (
                  <option key={s.id} value={s.id}>{labelOr(t, `source.${s.id}`, s.label)}</option>
                ))}
              </PanelSelect>
            </label>
            <label>{t("form.sourceDetail")}<input value={editForm.sourceDetail} onChange={setField("sourceDetail")} /></label>
            <label>
              {t("form.timing")}
              <PanelSelect value={editForm.timing} onChange={setField("timing")}>
                {TIMING_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>{labelOr(t, `timing.${opt.id}`, opt.label)}</option>
                ))}
              </PanelSelect>
            </label>
            <label>
              {t("form.decisionMaker")}
              <PanelSelect value={editForm.decisionMaker} onChange={setField("decisionMaker")}>
                <option value="">{t("form.unknown")}</option>
                <option value="true">{t("yes")}</option>
                <option value="access">{t("detail.hasAccess")}</option>
                <option value="false">{t("no")}</option>
              </PanelSelect>
            </label>
            <label>
              {t("form.budgetSignal")}
              <PanelSelect value={editForm.budgetSignal} onChange={setField("budgetSignal")}>
                <option value="unknown">{t("form.unknown")}</option>
                <option value="yes">{t("form.budgetYes")}</option>
                <option value="range">{t("form.budgetRange")}</option>
                <option value="no">{t("form.budgetNo")}</option>
              </PanelSelect>
            </label>
            <label>
              {t("form.urgency")}
              <PanelSelect value={editForm.urgency} onChange={setField("urgency")}>
                <option value="normal">{t("form.urgencyNormal")}</option>
                <option value="soon">{t("form.urgencySoon")}</option>
                <option value="urgent">{t("form.urgencyUrgent")}</option>
              </PanelSelect>
            </label>
            <label>
              {t("form.score")}
              <PanelSelect value={editForm.score} onChange={setField("score")}>
                {["A", "B", "C"].map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </PanelSelect>
            </label>
            <label>
              {t("form.owner")}
              <PanelSelect value={editForm.owner} onChange={setField("owner")}>
                {OWNERS.map((o) => (
                  <option key={o} value={o}>{o === "Unassigned" ? t("detail.unassigned") : o}</option>
                ))}
              </PanelSelect>
            </label>
            <label className="span2">{t("form.scoreReason")}<input value={editForm.scoreReason} onChange={setField("scoreReason")} placeholder={t("form.scoreReasonPlaceholder")} /></label>
            <label className="span2">{t("form.needSummary")}<textarea rows={3} value={editForm.summary} onChange={setField("summary")} /></label>
            <label>{t("form.nextStep")}<input value={editForm.nextStep} onChange={setField("nextStep")} /></label>
            <label>{t("field.nextStepAt")}<input type="date" value={editForm.nextStepAt} onChange={setField("nextStepAt")} /></label>
            <label>{t("field.appointmentAt")}<input type="datetime-local" value={editForm.appointmentAt} onChange={setField("appointmentAt")} /></label>
            <label>{t("field.appointmentLink")}<input value={editForm.appointmentLink} onChange={setField("appointmentLink")} placeholder="https://…" /></label>
            <label>
              {t("form.language")}
              <PanelSelect value={editForm.language} onChange={setField("language")}>
                <option value="EN">{t("leadLang.EN")}</option>
                <option value="TR">{t("leadLang.TR")}</option>
              </PanelSelect>
            </label>
            <label>
              {t("detail.consentBasis")}
              <PanelSelect value={editForm.consentBasis} onChange={setField("consentBasis")}>
                <option value="">{t("selectPlaceholder")}</option>
                {editForm.consentBasis && !["reply", "express-marketing"].includes(editForm.consentBasis) && (
                  <option value={editForm.consentBasis}>{editForm.consentBasis}</option>
                )}
                <option value="reply">{t("consent.reply")}</option>
                <option value="express-marketing">{t("consent.express-marketing")}</option>
              </PanelSelect>
            </label>
            {lead.stage === "lost" && (
              <label>
                {t("detail.lossReason")}
                <PanelSelect value={editForm.lossReason} onChange={setField("lossReason")}>
                  <option value="">{t("selectPlaceholder")}</option>
                  {LOSS_REASONS.map((r) => (
                    <option key={r} value={r}>{labelOr(t, `loss.${r}`, r)}</option>
                  ))}
                </PanelSelect>
              </label>
            )}
            <label className="checkbox span2">
              <input type="checkbox" checked={editForm.marketingConsent} onChange={setField("marketingConsent")} />
              {t("form.marketingConsentLabel")}
            </label>
            <div className="form-actions span2">
              <button className="btn" type="button" onClick={() => setEditing(false)}>{t("cancel")}</button>
              <button className="btn btn-primary" type="submit" disabled={editBusy}>
                {editBusy ? t("saving") : t("save")}
              </button>
            </div>
          </form>
          ) : (
          <>
          <section>
            <div className="detail-section-head">
              <h3>{t("detail.lead")}</h3>
              <button type="button" className="btn btn-small" onClick={startEdit}>{t("detail.edit")}</button>
            </div>
            <Row label={t("detail.score")}>
              <span className={`badge badge-${(lead.score || "B").toLowerCase()}`}>{lead.score || "B"}</span>{" "}
              {showReason(lead.scoreReason)}
            </Row>
            <Row label={t("detail.stage")}>
              <PanelSelect
                value={lead.stage}
                onChange={(e) => requestMove(e.target.value)}
              >
                {!stages.some((s) => s.id === lead.stage) && (
                  <option value={lead.stage}>{lead.stage}</option>
                )}
                {stages.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </PanelSelect>
            </Row>
            {lead.stage === "lost" && (
              <Row label={t("detail.lossReason")}>
                <PanelSelect value={lossReason} onChange={(e) => saveLossReason(e.target.value)}>
                  <option value="">{t("selectPlaceholder")}</option>
                  {LOSS_REASONS.map((r) => (
                    <option key={r} value={r}>{labelOr(t, `loss.${r}`, r)}</option>
                  ))}
                </PanelSelect>
              </Row>
            )}
            <Row label={t("detail.service")}>{labelOr(t, `service.${lead.service}`, serviceLabel(lead.service))}</Row>
            <Row label={t("detail.area")}>{lead.area}</Row>
            <Row label={t("detail.timing")}>{labelOr(t, `timing.${lead.timing}`, timingLabel(lead.timing))}</Row>
            <Row label={t("detail.decisionMaker")}>
              {lead.decisionMaker === true ? t("yes") : lead.decisionMaker === "access" ? t("detail.hasAccess") : lead.decisionMaker === false ? t("no") : "—"}
            </Row>
            <Row label={t("detail.urgency")}>{labelOr(t, `urgency.${lead.urgency}`, lead.urgency)}</Row>
            <Row label={t("detail.owner")}>
              <PanelSelect
                value={lead.owner || "Unassigned"}
                onChange={(e) => quickEdit({ owner: e.target.value })}
              >
                {OWNERS.map((o) => (
                  <option key={o} value={o}>{o === "Unassigned" ? t("detail.unassigned") : o}</option>
                ))}
              </PanelSelect>
            </Row>
            <Row label={t("detail.summary")}>
              {lead.summary ? (
                <SummaryBody
                  tenantId={tenantId}
                  text={lead.summary}
                  patternText={showSummary(lead.summary)}
                  autoEligible={shouldAutoTranslateLeadSummary(lead, calls, lang)}
                />
              ) : null}
            </Row>
            <Row label={t("detail.nextStep")}>
              <span className="inline-edit nextstep-edit">
                <input
                  className="nextstep-text"
                  value={nextStepDirty ? nextStep : translateNextStep(nextStep, lang)}
                  onChange={(e) => {
                    setNextStep(e.target.value);
                    setNextStepDirty(true);
                  }}
                />
                <input
                  type="datetime-local"
                  className="nextstep-date"
                  aria-label={t("field.nextStepAt")}
                  value={nextStepAtInput}
                  onChange={(e) => setNextStepAtInput(e.target.value)}
                />
                <button className="btn btn-small" onClick={saveNextStep}>{t("save")}</button>
              </span>
            </Row>
            {lead.appointmentAt && <Row label={t("detail.appointment")}>{fmtDateTime(lead.appointmentAt, lang)}</Row>}
            {lead.appointmentLink && (
              <Row label={t("detail.calendar")}>
                <a href={lead.appointmentLink} target="_blank" rel="noreferrer">{t("detail.openEvent")}</a>
              </Row>
            )}
            {lead.appointmentAt && (
              <Row label={t("detail.calendar")}>
                <span className="appt-actions">
                  <a
                    className="btn btn-small"
                    href={googleCalendarTemplateUrl(lead)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t("detail.addToGoogle")}
                  </a>
                  <button type="button" className="btn btn-small" onClick={downloadAppointmentIcs}>
                    {t("detail.downloadIcs")}
                  </button>
                </span>
              </Row>
            )}
            {lead.recordingUrl && (
              <Row label={t("detail.recording")}>
                <a href={lead.recordingUrl} target="_blank" rel="noreferrer">{t("detail.openRecording")}</a>
              </Row>
            )}
          </section>

          <CollapsibleSection title={t("detail.contactConsent")} defaultOpen={false}>
            <Row label={t("detail.phone")}>{lead.phone}</Row>
            <Row label={t("detail.email")}>{lead.email}</Row>
            <Row label={t("detail.language")}>{labelOr(t, `leadLang.${String(lead.language || "").toUpperCase()}`, lead.language)}</Row>
            <Row label={t("detail.consentBasis")}>{labelOr(t, `consent.${lead.consentBasis}`, lead.consentBasis)}</Row>
            <Row label={t("detail.marketingConsent")}>
              {lead.marketingConsent
                ? t("detail.marketingYes", {
                    date: fmtDateTime(lead.marketingConsentAt, lang),
                    channel: lead.marketingConsentChannel
                      ? labelOr(t, `source.${lead.marketingConsentChannel}`, sourceLabel(lead.marketingConsentChannel))
                      : "—",
                  })
                : t("no")}
            </Row>
            <Row label={t("detail.optOut")}>
              {lead.optOut ? (
                <strong className="optout-text">{t("detail.optedOutStrong")}</strong>
              ) : (
                <button className="btn btn-danger btn-small" onClick={() => setConfirmingOptOut(true)}>{t("detail.markOptOut")}</button>
              )}
            </Row>
            <div className="mail-compose">
              <h4>{t("mail.title")}</h4>
              {!lead.email ? (
                <p className="timeline-sub">{t("mail.noEmail")}</p>
              ) : mailState === "sent" && !mailOpen ? (
                <p className="mail-note mail-note-ok">{t("mail.sent")}</p>
              ) : (
                <form onSubmit={onSendMail}>
                  <label>
                    {t("mail.subject")}
                    <input
                      value={mailSubject}
                      onChange={(e) => setMailSubject(e.target.value)}
                      placeholder={t("mail.subjectPlaceholder")}
                    />
                  </label>
                  <label>
                    {t("mail.body")}
                    <textarea
                      rows={5}
                      value={mailBody}
                      onChange={(e) => setMailBody(e.target.value)}
                      placeholder={t("mail.bodyPlaceholder")}
                    />
                  </label>
                  {/* Outlined (btn), NOT primary: the panel's one filled
                      primary button stays "Add note" (P0 rule). */}
                  <button className="btn" type="submit" disabled={mailState === "sending"}>
                    {mailState === "sending" ? t("mail.sending") : t("mail.send")}
                  </button>
                </form>
              )}
              {mailState === "not-configured" && <p className="mail-note">{t("mail.notConfigured")}</p>}
              {mailState === "no-email" && <p className="mail-note">{t("mail.noEmail")}</p>}
              {mailState === "error" && <p className="mail-note mail-note-error">{t("mail.failed")}</p>}
            </div>
          </CollapsibleSection>
          </>
          )}
        </div>

        <CollapsibleSection title={t("detail.activity")} className="timeline">
          {(lead.score || lead.summary || lead.nextStep) && (
            <div className="detail-auto-summary">
              <div className="detail-auto-summary-title">{t("detail.autoSummary")}</div>
              <div>
                <span className={`badge badge-${(lead.score || "B").toLowerCase()}`}>{lead.score || "B"}</span>{" "}
                {showReason(lead.scoreReason)}
              </div>
              {lead.summary && (
                <div>
                  <SummaryBody
                    tenantId={tenantId}
                    text={(lead.summary || "").split(/(?<=[.!?])\s+/)[0]}
                    patternText={showSummary((lead.summary || "").split(/(?<=[.!?])\s+/)[0])}
                    autoEligible={shouldAutoTranslateLeadSummary(lead, calls, lang)}
                  />
                </div>
              )}
              {lead.nextStep && (
                <div><span className="inline-ico"><ArrowRight size={14} strokeWidth={1.8} aria-hidden /></span> {t("card.next")} {translateNextStep(lead.nextStep, lang)}</div>
              )}
            </div>
          )}
          <form className="note-form" onSubmit={onAddNote}>
            <input
              placeholder={t("detail.notePlaceholder")}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <button className="btn btn-primary btn-small" type="submit">{t("detail.addNote")}</button>
          </form>
          <ul className="timeline-list">
            {activities.map((a) => {
              const call = findCall(a, calls);
              const convId = conversationIdOf(a, call);
              return (
                <li key={a.id}>
                  <div className="timeline-meta">
                    <span className="timeline-type">{labelOr(t, `activity.${a.type}`, prettifyType(a.type))}</span>
                    <span>{fmtDateTime(a.createdAt, lang)}</span>
                    <span>{actorLabel(a.actor)}</span>
                  </div>
                  <div>
                    <SummaryBody
                      tenantId={tenantId}
                      text={a.summary}
                      patternText={showSummary(a.summary)}
                      autoEligible={shouldAutoTranslateSummary(a, lang)}
                    />
                  </div>
                  {a.scoreReason && <div className="timeline-sub">{showReason(a.scoreReason)}</div>}
                  {convId && (
                    <CallTranscript
                      tenantId={tenantId}
                      conversationId={convId}
                      storedTurns={call && call.transcriptTurns ? call.transcriptTurns : null}
                    />
                  )}
                  {a.sourceContent && <SourceContent tenantId={tenantId} content={a.sourceContent} />}
                </li>
              );
            })}
            {activities.length === 0 && <li className="timeline-empty">{t("detail.noActivity")}</li>}
          </ul>
        </CollapsibleSection>

        <div className="detail-danger-wrap">
          <CollapsibleSection title={t("detail.dangerZone")} defaultOpen={false}>
            <Row label={t("detail.deleteLabel")}>
              <button className="btn btn-danger btn-small" onClick={askDelete}>
                {t("detail.deleteLead")}
              </button>
            </Row>
          </CollapsibleSection>
        </div>
      </div>

      {pendingStage && (
        <StageMovePrompt
          lead={lead}
          stage={pendingStage}
          onSave={(patch) => confirmMove(patch)}
          onSkip={() => confirmMove(null)}
          onCancel={() => setPendingStage(null)}
        />
      )}

      {confirmingOptOut && (
        <div className="confirm-overlay" onClick={() => setConfirmingOptOut(false)}>
          <div className="confirm-card" onClick={(e) => e.stopPropagation()}>
            <h3>{t("detail.optOutTitle")}</h3>
            <p>
              <strong>{lead.name || t("detail.thisLead")}</strong> {t("detail.optOutBody")}
            </p>
            <div className="confirm-actions">
              <button className="btn" onClick={() => setConfirmingOptOut(false)}>
                {t("cancel")}
              </button>
              <button className="btn btn-danger-solid" onClick={confirmOptOut}>
                {t("detail.optOutConfirm")}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmingDelete && (
        <div className="confirm-overlay" onClick={() => !deleting && setConfirmingDelete(false)}>
          <div className="confirm-card" onClick={(e) => e.stopPropagation()}>
            <h3>{t("detail.deleteTitle")}</h3>
            <p>
              <strong>{lead.name || t("detail.thisLead")}</strong> {t("detail.deleteBody")}
            </p>
            {deleteError && <p className="confirm-error">{deleteError}</p>}
            <div className="confirm-actions">
              <button className="btn" onClick={() => setConfirmingDelete(false)} disabled={deleting}>
                {t("cancel")}
              </button>
              <button className="btn btn-danger-solid" onClick={confirmDelete} disabled={deleting}>
                {deleting ? t("detail.deleting") : t("detail.deletePermanently")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
