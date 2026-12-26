import React, { useState } from "react";
import { useLang } from "../lib/i18n";
import { uxT } from "../lib/i18nUx";
import {
  defaultNextStepText,
  storedDateString,
  todayDateString,
} from "../lib/nextStepPrompt";

/**
 * Stage-move next-step prompt (owner flow, 2026-12-25): whenever a
 * stage change is about to happen — the detail panel's stage tracker
 * or stage select, or a board drag & drop — this compact card asks
 * for the next step toward the new stage and the date it should
 * happen. The step text starts prefilled with the stage's default
 * (localized at render everywhere else; here it is an editable input,
 * so it starts from the stored English default, exactly like the
 * detail panel's next-step editor) and the date starts on the lead's
 * existing date, or today (Toronto). Focus lands on the date.
 *
 * Save  → onSave({ text, dateStr }) — the move happens WITH the step.
 * Skip  → onSkip() — the move happens, the stored step/date stay as-is.
 * Close → onCancel() — nothing moves.
 * Clearing the date before saving is allowed: the step is then saved
 * without a date (and shows as dateless on the lead).
 */
export default function StageMovePrompt({ lead, stage, onSave, onSkip, onCancel }) {
  const { t: baseT, lang } = useLang();
  const t = uxT(baseT, lang);
  const [text, setText] = useState(() => defaultNextStepText(stage.id, lead));
  const [dateStr, setDateStr] = useState(
    () => storedDateString(lead.nextStepAt) || todayDateString()
  );
  const [busy, setBusy] = useState(false);

  async function run(fn) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="confirm-overlay" onClick={() => !busy && onCancel()}>
      <div className="confirm-card stage-move-card" onClick={(e) => e.stopPropagation()}>
        <h3>{t("prompt.title", { stage: stage.label })}</h3>
        <div className="stage-move-fields">
          <label>
            {t("field.nextStep")}
            <input value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <label>
            {t("field.nextStepAt")}
            <input
              type="date"
              autoFocus
              value={dateStr}
              onChange={(e) => setDateStr(e.target.value)}
            />
          </label>
        </div>
        <p className="stage-move-hint">{t("prompt.hint")}</p>
        <div className="confirm-actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onCancel}>
            {t("cancel")}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => run(onSkip)}>
            {t("prompt.skip")}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => run(() => onSave({ text, dateStr }))}
          >
            {t("prompt.save")}
          </button>
        </div>
      </div>
    </div>
  );
}
