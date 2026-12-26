import React, { useState } from "react";
import { STAGES, DEFAULT_SCORING, makeStageId, serviceLabel, sourceLabel, stageColor } from "../lib/constants";
import { leadAge, moveStage, saveTenantStages, saveTenantScoring, reassignStageLeads, toDate, fetchLeadsCsv } from "../lib/leads";
import { useLang, labelOr, intlLocale } from "../lib/i18n";
import { uxT } from "../lib/i18nUx";
import { translateNextStep } from "../lib/summaryI18n";
import Avatar from "./Avatar";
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
          → {t("card.next")} {translateNextStep(lead.nextStep, lang)}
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

/**
 * Stage manager — full control over the tenant's pipeline columns:
 * add (with position), rename (label only; ids are stable), reorder,
 * and delete. Deleting a stage with leads in it first moves those leads
 * to a stage the user picks. Every change saves the tenant's stage list
 * immediately (rules allow members to update only that field).
 */
function StageManager({ tenantId, stages, leads, onClose }) {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [drafts, setDrafts] = useState({}); // stageId -> edited label
  const [newName, setNewName] = useState("");
  const [newPos, setNewPos] = useState("end"); // "end" or a stage id = insert before it
  const [deleteTarget, setDeleteTarget] = useState(null); // stage object
  const [moveTo, setMoveTo] = useState("");

  const countOf = (id) => leads.filter((l) => l.stage === id).length;

  async function save(next, after) {
    setBusy(true);
    setError("");
    try {
      await saveTenantStages(tenantId, next);
      if (after) after();
    } catch (err) {
      console.error("stage save failed", err);
      setError(t("sm.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  function commitRename(stage) {
    const label = (drafts[stage.id] != null ? drafts[stage.id] : stage.label).trim();
    if (!label || label === stage.label) {
      setDrafts((d) => ({ ...d, [stage.id]: stage.label }));
      return;
    }
    save(stages.map((s) => (s.id === stage.id ? { ...s, label } : s)));
  }

  function reorder(index, dir) {
    const j = index + dir;
    if (j < 0 || j >= stages.length) return;
    const next = [...stages];
    const [item] = next.splice(index, 1);
    next.splice(j, 0, item);
    save(next);
  }

  function submitAdd(e) {
    e.preventDefault();
    const label = newName.trim();
    if (!label) {
      setError(t("sm.enterStageName"));
      return;
    }
    if (stages.some((s) => s.label.toLowerCase() === label.toLowerCase())) {
      setError(t("sm.stageNameExists"));
      return;
    }
    const stage = { id: makeStageId(label, stages), label };
    const next = [...stages];
    if (newPos === "end") next.push(stage);
    else next.splice(next.findIndex((s) => s.id === newPos), 0, stage);
    save(next, () => {
      setNewName("");
      setNewPos("end");
    });
  }

  function askDelete(stage) {
    setError("");
    setDeleteTarget(stage);
    const others = stages.filter((s) => s.id !== stage.id);
    setMoveTo(others.length ? others[0].id : "");
  }

  async function confirmDelete() {
    const stage = deleteTarget;
    const count = countOf(stage.id);
    setBusy(true);
    setError("");
    try {
      if (count > 0) {
        if (!moveTo) throw new Error("no-target-stage");
        await reassignStageLeads(tenantId, stage.id, moveTo);
      }
      await saveTenantStages(tenantId, stages.filter((s) => s.id !== stage.id));
      setDeleteTarget(null);
    } catch (err) {
      console.error("stage delete failed", err);
      setError(t("sm.deleteFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="confirm-overlay" onClick={() => !busy && onClose()}>
      <div className="confirm-card stage-manager" onClick={(e) => e.stopPropagation()}>
        {!deleteTarget ? (
          <>
            <h3>{t("sm.title")}</h3>
            <p>{t("sm.intro")}</p>
            <div className="stage-list">
              {stages.map((stage, i) => (
                <div className="stage-row" key={stage.id}>
                  <input
                    value={drafts[stage.id] != null ? drafts[stage.id] : stage.label}
                    onChange={(e) => setDrafts((d) => ({ ...d, [stage.id]: e.target.value }))}
                    onBlur={() => commitRename(stage)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                    aria-label={t("sm.stageNameAria")}
                  />
                  <span className="stage-count">{countOf(stage.id)}</span>
                  <button className="btn btn-small" onClick={() => reorder(i, -1)} disabled={busy || i === 0} aria-label={t("sm.moveUp")}>↑</button>
                  <button className="btn btn-small" onClick={() => reorder(i, 1)} disabled={busy || i === stages.length - 1} aria-label={t("sm.moveDown")}>↓</button>
                  <button
                    className="btn btn-danger btn-small"
                    onClick={() => askDelete(stage)}
                    disabled={busy || stages.length <= 1}
                    title={stages.length <= 1 ? t("sm.lastStageTitle") : t("sm.delete")}
                  >
                    {t("sm.delete")}
                  </button>
                </div>
              ))}
            </div>
            <form onSubmit={submitAdd} className="stage-add-form">
              <input
                placeholder={t("sm.newStagePlaceholder")}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
              <select value={newPos} onChange={(e) => setNewPos(e.target.value)} aria-label={t("sm.positionAria")}>
                <option value="end">{t("sm.atEnd")}</option>
                {stages.map((s) => (
                  <option key={s.id} value={s.id}>{t("sm.before", { label: s.label })}</option>
                ))}
              </select>
              <button type="submit" className="btn btn-primary" disabled={busy}>{t("sm.addStage")}</button>
            </form>
            {error && <p className="confirm-error">{error}</p>}
            <div className="confirm-actions">
              <button className="btn" onClick={onClose} disabled={busy}>{t("sm.done")}</button>
            </div>
          </>
        ) : (
          <>
            <h3>{t("sm.deleteTitle", { label: deleteTarget.label })}</h3>
            {countOf(deleteTarget.id) > 0 ? (
              <>
                <p>{t("sm.deleteHasLeads", { count: countOf(deleteTarget.id) })}</p>
                <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} aria-label={t("sm.moveLeadsAria")}>
                  {stages
                    .filter((s) => s.id !== deleteTarget.id)
                    .map((s) => (
                      <option key={s.id} value={s.id}>{s.label}</option>
                    ))}
                </select>
              </>
            ) : (
              <p>{t("sm.deleteEmpty")}</p>
            )}
            {deleteTarget.id === "new" && (
              <p className="confirm-error">{t("sm.newStageWarning")}</p>
            )}
            {error && <p className="confirm-error">{error}</p>}
            <div className="confirm-actions">
              <button className="btn" onClick={() => setDeleteTarget(null)} disabled={busy}>{t("cancel")}</button>
              <button className="btn btn-danger-solid" onClick={confirmDelete} disabled={busy}>
                {busy ? t("sm.deleting") : t("sm.deleteStageConfirm")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Lead scoring settings — the boss sets the quality bar (owner request
 * 2026-12-24). Edits the tenant doc's `scoring` object, which the intake
 * gate reads on every new contact (functions/lib/scoring.js). The hard
 * filters (spam / job seekers / vendors / no contact info) are not
 * editable — they always reject.
 */
function ScoringSettings({ tenantId, scoring, onClose }) {
  const { t } = useLang();
  const initial = { ...DEFAULT_SCORING, ...(scoring || {}) };
  const [months, setMonths] = useState(String(initial.aMaxMonths));
  const [requireDM, setRequireDM] = useState(Boolean(initial.aRequiresDecisionMaker));
  const [requireContact, setRequireContact] = useState(Boolean(initial.aRequiresCompleteContact));
  const [outOfArea, setOutOfArea] = useState(initial.outOfArea === "b" ? "b" : "c");
  const [notOffered, setNotOffered] = useState(initial.serviceNotOffered === "b" ? "b" : "c");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function onSave(e) {
    e.preventDefault();
    const parsed = parseInt(months, 10);
    const aMaxMonths = Number.isFinite(parsed) ? Math.min(24, Math.max(1, parsed)) : DEFAULT_SCORING.aMaxMonths;
    setBusy(true);
    setError("");
    try {
      await saveTenantScoring(tenantId, {
        aMaxMonths,
        aRequiresDecisionMaker: requireDM,
        aRequiresCompleteContact: requireContact,
        outOfArea,
        serviceNotOffered: notOffered,
      });
      onClose();
    } catch (err) {
      console.error("scoring save failed", err);
      setError(t("scoring.saveFailed"));
      setBusy(false);
    }
  }

  return (
    <div className="confirm-overlay" onClick={() => !busy && onClose()}>
      <div className="confirm-card scoring-settings" onClick={(e) => e.stopPropagation()}>
        <h3>{t("scoring.title")}</h3>
        <p>{t("scoring.intro")}</p>
        <form onSubmit={onSave} className="scoring-form">
          <label>
            {t("scoring.aMaxMonths")}
            <input
              type="number"
              min="1"
              max="24"
              step="1"
              value={months}
              onChange={(e) => setMonths(e.target.value)}
            />
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={requireDM} onChange={(e) => setRequireDM(e.target.checked)} />
            {t("scoring.requireDM")}
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={requireContact} onChange={(e) => setRequireContact(e.target.checked)} />
            {t("scoring.requireContact")}
          </label>
          <label>
            {t("scoring.outOfArea")}
            <select value={outOfArea} onChange={(e) => setOutOfArea(e.target.value)}>
              <option value="c">{t("scoring.reject")}</option>
              <option value="b">{t("scoring.keepB")}</option>
            </select>
          </label>
          <label>
            {t("scoring.serviceNotOffered")}
            <select value={notOffered} onChange={(e) => setNotOffered(e.target.value)}>
              <option value="c">{t("scoring.reject")}</option>
              <option value="b">{t("scoring.keepB")}</option>
            </select>
          </label>
          {error && <p className="confirm-error">{error}</p>}
          <div className="confirm-actions">
            <button type="button" className="btn" onClick={onClose} disabled={busy}>{t("cancel")}</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? t("saving") : t("save")}
            </button>
          </div>
        </form>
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
          ⚙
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
