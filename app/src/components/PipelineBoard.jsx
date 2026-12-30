import React, { useState } from "react";
import { ArrowRight, SlidersHorizontal } from "lucide-react";
import { STAGES, serviceLabel, sourceLabel, stageColor } from "../lib/constants";
import { leadAge, moveStage, toDate, fetchLeadsCsv } from "../lib/leads";
import { useLang, labelOr, intlLocale } from "../lib/i18n";
import { uxT } from "../lib/i18nUx";
import { translateNextStep } from "../lib/summaryI18n";
import Avatar from "./Avatar";
import StageManager from "./StageManager";
import ScoringSettings from "./ScoringSettings";
import SetupChecklist from "./SetupChecklist";
import StageMovePrompt from "./StageMovePrompt";

const CLOSED_STAGES = new Set(["won", "lost"]);
const DAY_MS = 24 * 60 * 60 * 1000;

/** Overdue = a next-step date in the past on a still-open stage. */
export function isLeadOverdue(lead, now = Date.now()) {
  if (!lead || CLOSED_STAGES.has(lead.stage)) return false;
  const d = toDate(lead.nextStepAt);
  return Boolean(d && d.getTime() < now);
}

/** Untouched for 3+ days (lastActivityAt, falling back to updated/created). */
function isStale(lead, now = Date.now()) {
  const d = toDate(lead.lastActivityAt) || toDate(lead.updatedAt) || toDate(lead.createdAt);
  return Boolean(d && now - d.getTime() >= 3 * DAY_MS);
}

function ScoreBadge({ score }) {
  return <span className={`badge badge-${(score || "B").toLowerCase()}`}>{score || "B"}</span>;
}

// Suppresses the click that can fire right after a drag ends on the same card.
let lastDragEndAt = 0;

export function LeadCard({ lead, onOpen, dragging, onDragBegin, onDragFinish }) {
  const { t: baseT, lang } = useLang();
  const t = uxT(baseT, lang);
  const overdue = isLeadOverdue(lead);

  function handleDragStart(e) {
    e.dataTransfer.setData("text/plain", lead.id);
    e.dataTransfer.effectAllowed = "move";
    onDragBegin(lead);
  }

  function handleDragEnd() {
    lastDragEndAt = Date.now();
    onDragFinish();
  }

  return (
    <div
      className={`lead-card${dragging ? " lead-card-dragging" : ""}${overdue ? " lead-card-overdue" : ""}`}
      draggable
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onClick={() => {
        if (Date.now() - lastDragEndAt < 200) return;
        onOpen(lead);
      }}
    >
      <div className="lead-card-top">
        <Avatar name={lead.name} businessName={lead.businessName} size={32} />
        <strong className="lead-card-name">{lead.name || t("card.unnamed")}</strong>
        <ScoreBadge score={lead.score} />
      </div>
      {lead.businessName && <div className="lead-card-biz">{lead.businessName}</div>}
      <div className="lead-card-meta">
        {labelOr(t, `service.${lead.service}`, serviceLabel(lead.service))} · {lead.area || "—"}
      </div>
      {lead.nextStep && (
        <div className="lead-card-next">
          <span className="inline-ico"><ArrowRight size={14} strokeWidth={1.8} aria-hidden /></span> {t("card.next")} {translateNextStep(lead.nextStep, lang)}
          {toDate(lead.nextStepAt) ? (
            <span className="lead-card-next-date">
              {" · "}
              {toDate(lead.nextStepAt).toLocaleDateString(intlLocale(lang), { timeZone: "America/Toronto" })}
            </span>
          ) : (
            <span className="lead-card-next-date muted"> · {t("card.noDate")}</span>
          )}
        </div>
      )}
      <div className="lead-card-foot">
        <span className="source-chip">{labelOr(t, `source.${lead.source}`, sourceLabel(lead.source))}</span>
        <span className="lead-card-age">{leadAge(lead.createdAt, lang)}</span>
        {lead.optOut && <span className="optout-tag">{t("card.optedOut")}</span>}
      </div>
    </div>
  );
}

export default function PipelineBoard({ leads, tenantId, actorName, onOpen, stages = STAGES, scoring = null, onQuickAdd = null, tenantInfo = null }) {
  const { t: baseT, lang } = useLang();
  const t = uxT(baseT, lang);
  // Board-local A/B score filter (P0: search + score chips on one row —
  // the search box itself lives in App; these chips are the board side).
  const [scoreFilter, setScoreFilter] = useState("all");
  const visibleLeads = scoreFilter === "all"
    ? leads
    : leads.filter((l) => (l.score || "B") === scoreFilter);
  const [csvBusy, setCsvBusy] = useState(false);
  const [csvError, setCsvError] = useState("");

  async function onDownloadCsv() {
    setCsvBusy(true);
    setCsvError("");
    try {
      const { status, text } = await fetchLeadsCsv(tenantId);
      if (status !== 200 || text == null) throw new Error(`export-${status}`);
      const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ravlink-leads-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("csv export failed", err);
      setCsvError(t("export.failed"));
    } finally {
      setCsvBusy(false);
    }
  }
  // Mobile only (CSS-gated): a stage switcher shows one column at a time.
  // Defaults to the first stage that has leads; desktop ignores this state.
  const firstWithLeads = stages.find((s) => visibleLeads.some((l) => l.stage === s.id));
  const [mobileStage, setMobileStage] = useState(null);
  const activeMobileStage = mobileStage || (firstWithLeads ? firstWithLeads.id : "new");

  // Drag & drop between stage columns (desktop pointer flow; on touch the
  // detail panel's stage tracker is the move path).
  const [dragLead, setDragLead] = useState(null);
  const [dragOverStage, setDragOverStage] = useState(null);

  // A drop does not move immediately: it opens the stage-move prompt
  // (next step + date for the new stage). Save moves with the step,
  // Skip moves only, Cancel leaves the lead where it was.
  const [pendingDrop, setPendingDrop] = useState(null);

  function handleDrop(e, stage) {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain") || (dragLead && dragLead.id);
    const lead = leads.find((l) => l.id === id);
    setDragLead(null);
    setDragOverStage(null);
    if (lead && lead.stage !== stage.id) {
      setPendingDrop({ lead, stage });
    }
  }

  async function confirmDrop(patch) {
    const pending = pendingDrop;
    setPendingDrop(null);
    if (pending) {
      await moveStage(tenantId, pending.lead, pending.stage.id, actorName, patch || null);
    }
  }

  const [showManager, setShowManager] = useState(false);
  const [showScoring, setShowScoring] = useState(false);

  // Leads whose stage is not in the tenant's list (e.g. the stage was
  // removed elsewhere) still get a column — a lead must never disappear.
  const knownIds = new Set(stages.map((s) => s.id));
  const orphanStages = [...new Set(visibleLeads.map((l) => l.stage).filter((id) => id && !knownIds.has(id)))];

  function renderColumn(stage, label, isOrphan) {
    const inStage = visibleLeads.filter((l) => l.stage === stage.id);
    const staleCount = inStage.filter((l) => isStale(l)).length;
    const isDropTarget = !isOrphan && dragLead && dragOverStage === stage.id && dragLead.stage !== stage.id;
    return (
      <section
        className={`board-col${stage.id === activeMobileStage ? " board-col-active" : ""}${isDropTarget ? " board-col-drop" : ""}`}
        key={stage.id}
        onDragOver={(e) => {
          if (!dragLead || isOrphan) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setDragOverStage(stage.id);
        }}
        onDragLeave={() => {
          if (dragOverStage === stage.id) setDragOverStage(null);
        }}
        onDrop={isOrphan ? undefined : (e) => handleDrop(e, stage)}
      >
        <header className="board-col-head">
          <div className="board-col-head-main">
            <span className="board-col-title">
              {!isOrphan && <span className="stage-dot" style={{ background: stageColor(stage.id, stages) }} />}
              {label}
            </span>
            <span className="count">{inStage.length}</span>
          </div>
          {staleCount > 0 && (
            <div className="board-stale-note">{t("board.staleNote", { count: staleCount })}</div>
          )}
        </header>
        <div className="board-col-body">
          {inStage.map((lead) => (
            <LeadCard
              key={lead.id}
              lead={lead}
              onOpen={onOpen}
              dragging={Boolean(dragLead && dragLead.id === lead.id)}
              onDragBegin={setDragLead}
              onDragFinish={() => {
                setDragLead(null);
                setDragOverStage(null);
              }}
            />
          ))}
          {inStage.length === 0 && (
            onQuickAdd ? (
              <button type="button" className="board-empty-add" onClick={onQuickAdd}>
                {t("board.addToStage")}
              </button>
            ) : (
              <div className="board-empty">{t("board.noLeads")}</div>
            )
          )}
        </div>
      </section>
    );
  }

  return (
    <div className="board-wrap">
      <SetupChecklist
        tenantId={tenantId}
        leads={leads}
        scoring={scoring}
        tenantInfo={tenantInfo}
        stages={stages}
      />
      <div className="board-toolbar">
        <div className="board-score-chips" role="group" aria-label={t("board.scoreFilter")}>
          {[
            { id: "all", label: t("board.scoreAll") },
            { id: "A", label: t("board.scoreA") },
            { id: "B", label: t("board.scoreB") },
          ].map((chip) => (
            <button
              key={chip.id}
              type="button"
              className={`board-filter-chip${scoreFilter === chip.id ? " active" : ""}`}
              aria-pressed={scoreFilter === chip.id}
              onClick={() => setScoreFilter(chip.id)}
            >
              {chip.label}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-small" onClick={onDownloadCsv} disabled={csvBusy}>
          {t("export.csvDownload")}
        </button>
        {csvError && <span className="board-csv-error">{csvError}</span>}
      </div>
      <div className="board-switcher" role="tablist" aria-label={t("board.pipelineAria")}>
        {stages.map((stage) => {
          const count = visibleLeads.filter((l) => l.stage === stage.id).length;
          return (
            <button
              key={stage.id}
              role="tab"
              aria-selected={stage.id === activeMobileStage}
              className={`board-chip${stage.id === activeMobileStage ? " active" : ""}`}
              onClick={() => setMobileStage(stage.id)}
            >
              {stage.label} <span className="board-chip-count">{count}</span>
              <span className="stage-dot" style={{ background: stageColor(stage.id, stages) }} />
            </button>
          );
        })}
        <button className="board-chip board-chip-add" onClick={() => setShowManager(true)} aria-label={t("board.manageStagesAria")}>
          <SlidersHorizontal size={18} strokeWidth={1.8} aria-hidden />
        </button>
        <button className="board-chip" onClick={() => setShowScoring(true)}>
          {t("scoring.title")}
        </button>
      </div>
      <div className="board">
        {stages.map((stage) => renderColumn(stage, stage.label, false))}
        {orphanStages.map((id) => renderColumn({ id }, t("board.unknownStage", { id }), true))}
      </div>

      {showManager && (
        <StageManager
          tenantId={tenantId}
          stages={stages}
          leads={leads}
          onClose={() => setShowManager(false)}
        />
      )}
      {showScoring && (
        <ScoringSettings
          tenantId={tenantId}
          scoring={scoring}
          onClose={() => setShowScoring(false)}
        />
      )}
      {pendingDrop && (
        <StageMovePrompt
          lead={pendingDrop.lead}
          stage={pendingDrop.stage}
          onSave={(patch) => confirmDrop(patch)}
          onSkip={() => confirmDrop(null)}
          onCancel={() => setPendingDrop(null)}
        />
      )}
    </div>
  );
}
