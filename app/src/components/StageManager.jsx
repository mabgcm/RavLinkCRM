import React, { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown } from "lucide-react";
import { makeStageId } from "../lib/constants";
import { saveTenantStages, reassignStageLeads } from "../lib/leads";
import { useLang } from "../lib/i18n";

/**
 * Stage manager — full control over the tenant's pipeline columns:
 * add (with position), rename (label only; ids are stable), reorder,
 * and delete. Deleting a stage with leads in it first moves those leads
 * to a stage the user picks. Every change saves the tenant's stage list
 * immediately (rules allow members to update only that field).
 *
 * One implementation, two shapes:
 *  - StageManagerPanel — the bare card content; the Settings screen
 *    embeds it as its Pipeline stages section.
 *  - StageManager (default export) — the modal dialog the pipeline
 *    board's ⚙ chip opens: overlay + card around the same panel.
 *
 * Props: { tenantId, stages, leads, onClose?, onSaved?, onBusyChange? }.
 * onClose (dialog only) renders the Done button; onSaved fires after
 * every successful save; onBusyChange lets the dialog wrapper hold
 * its overlay click-to-close while a save/delete is in flight.
 */
export function StageManagerPanel({ tenantId, stages, leads, onClose, onSaved, onBusyChange }) {
  const { t } = useLang();
  const [busy, setBusyState] = useState(false);
  const [error, setError] = useState("");
  const [drafts, setDrafts] = useState({}); // stageId -> edited label
  const [newName, setNewName] = useState("");
  const [newPos, setNewPos] = useState("end"); // "end" or a stage id = insert before it
  const [deleteTarget, setDeleteTarget] = useState(null); // stage object
  const [moveTo, setMoveTo] = useState("");

  function setBusy(v) {
    setBusyState(v);
    if (onBusyChange) onBusyChange(v);
  }

  const countOf = (id) => leads.filter((l) => l.stage === id).length;

  async function save(next, after) {
    setBusy(true);
    setError("");
    try {
      await saveTenantStages(tenantId, next);
      if (onSaved) onSaved();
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
      if (onSaved) onSaved();
      setDeleteTarget(null);
    } catch (err) {
      console.error("stage delete failed", err);
      setError(t("sm.deleteFailed"));
    } finally {
      setBusy(false);
    }
  }

  function cancelDelete() {
    if (!busy) setDeleteTarget(null);
  }

  // The delete confirmation is a modal (panel-standard confirm dialog),
  // not an inline swap of the panel content: Escape cancels it, like
  // the overlay click. Re-registered when busy flips so the handler
  // never acts on a stale busy flag.
  useEffect(() => {
    if (!deleteTarget) return undefined;
    function onKey(e) {
      if (e.key === "Escape" && !busy) setDeleteTarget(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deleteTarget, busy]);

  return (
    <div className="stage-manager">
        <>
          <h3>{t("sm.title")}</h3>
          <p className="card-desc">{t("sm.intro")}</p>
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
                <button className="btn btn-small btn-icon" onClick={() => reorder(i, -1)} disabled={busy || i === 0} aria-label={t("sm.moveUp")}><ArrowUp size={16} strokeWidth={1.8} aria-hidden /></button>
                <button className="btn btn-small btn-icon" onClick={() => reorder(i, 1)} disabled={busy || i === stages.length - 1} aria-label={t("sm.moveDown")}><ArrowDown size={16} strokeWidth={1.8} aria-hidden /></button>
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
            <span className="select-wrap">
              <select value={newPos} onChange={(e) => setNewPos(e.target.value)} aria-label={t("sm.positionAria")}>
                <option value="end">{t("sm.atEnd")}</option>
                {stages.map((s) => (
                  <option key={s.id} value={s.id}>{t("sm.before", { label: s.label })}</option>
                ))}
              </select>
              <ChevronDown className="select-chevron" size={16} strokeWidth={1.8} aria-hidden />
            </span>
            <button type="submit" className="btn btn-primary" disabled={busy}>{t("sm.addStage")}</button>
          </form>
          {error && !deleteTarget && <p className="confirm-error">{error}</p>}
          {onClose && (
            <div className="confirm-actions">
              <button className="btn" onClick={onClose} disabled={busy}>{t("sm.done")}</button>
            </div>
          )}
        </>

      {deleteTarget && (
        <div className="confirm-overlay" onClick={cancelDelete}>
          <div
            className="confirm-card"
            role="dialog"
            aria-modal="true"
            aria-label={t("sm.deleteTitle", { label: deleteTarget.label })}
            onClick={(e) => e.stopPropagation()}
          >
            <h3>{t("sm.deleteTitle", { label: deleteTarget.label })}</h3>
            {countOf(deleteTarget.id) > 0 ? (
              <>
                <p>{t("sm.deleteHasLeads", { count: countOf(deleteTarget.id) })}</p>
                <span className="select-wrap">
                  <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} aria-label={t("sm.moveLeadsAria")} autoFocus>
                    {stages
                      .filter((s) => s.id !== deleteTarget.id)
                      .map((s) => (
                        <option key={s.id} value={s.id}>{s.label}</option>
                      ))}
                  </select>
                  <ChevronDown className="select-chevron" size={16} strokeWidth={1.8} aria-hidden />
                </span>
              </>
            ) : (
              <p>{t("sm.deleteEmpty")}</p>
            )}
            {deleteTarget.id === "new" && (
              <p className="confirm-error">{t("sm.newStageWarning")}</p>
            )}
            {error && <p className="confirm-error">{error}</p>}
            <div className="confirm-actions">
              <button className="btn" onClick={cancelDelete} disabled={busy} autoFocus={countOf(deleteTarget.id) === 0}>{t("cancel")}</button>
              <button className="btn btn-danger-solid" onClick={confirmDelete} disabled={busy}>
                {busy ? t("sm.deleting") : t("sm.deleteStageConfirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Modal-dialog shape of the stage manager (pipeline board chip). */
export default function StageManager({ tenantId, stages, leads, onClose, onSaved }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="confirm-overlay" onClick={() => !busy && onClose()}>
      <div className="confirm-card stage-manager" onClick={(e) => e.stopPropagation()}>
        <StageManagerPanel
          tenantId={tenantId}
          stages={stages}
          leads={leads}
          onClose={onClose}
          onSaved={onSaved}
          onBusyChange={setBusy}
        />
      </div>
    </div>
  );
}
