import React, { useEffect, useState } from "react";
import { subscribeSetupState, saveSetupState } from "../lib/leads";
import { useLang } from "../lib/i18n";
import { uxT } from "../lib/i18nUx";

function hasItems(v) {
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "string") return v.trim().length > 0;
  return Boolean(v);
}

/**
 * Tenant setup strip (F9) — mounted above the pipeline board.
 *
 * Steps:
 *  1. Business profile — auto, ONLY when the caller passes `tenantInfo`
 *     ({ serviceAreas, services, scoring }); App does not currently hand
 *     the full tenant doc to the board, so without that prop the step is
 *     skipped entirely ("no info → don't show it") rather than guessed.
 *  2. Scoring bar — auto from the board's existing `scoring` prop.
 *  3. Stage list reviewed — manual check-off.
 *  4. First lead received — auto from leads.length.
 *  5. Notifications — info step, manual check-off; our team sets it up.
 *
 * Progress + dismissal persist in tenants/{tenantId}/settings/setup
 * ({ dismissed, done: {} }). Hidden once dismissed or fully done.
 */
export default function SetupChecklist({ tenantId, leads = [], scoring = null, tenantInfo = null }) {
  const { t: baseT, lang } = useLang();
  const t = uxT(baseT, lang);
  const [state, setState] = useState(null);

  useEffect(() => {
    if (!tenantId) return undefined;
    const unsub = subscribeSetupState(tenantId, setState, (err) =>
      console.error("setup state subscription failed", err)
    );
    return unsub;
  }, [tenantId]);

  if (!tenantId || !state || state.dismissed) return null;

  const doneMap = state.done || {};
  const steps = [];

  if (tenantInfo) {
    steps.push({
      id: "profile",
      label: t("setup.profile"),
      done: hasItems(tenantInfo.serviceAreas) || hasItems(tenantInfo.services),
      manual: false,
    });
  }
  steps.push({
    id: "scoring",
    label: t("setup.scoring"),
    done: Boolean(scoring && typeof scoring === "object" && Object.keys(scoring).length > 0),
    manual: false,
  });
  steps.push({
    id: "stages",
    label: t("setup.stages"),
    done: Boolean(doneMap.stages),
    manual: true,
  });
  steps.push({
    id: "firstLead",
    label: t("setup.firstLead"),
    done: leads.length > 0,
    manual: false,
  });
  steps.push({
    id: "notifications",
    label: t("setup.notifications"),
    note: t("setup.notificationsNote"),
    done: Boolean(doneMap.notifications),
    manual: true,
  });

  const doneCount = steps.filter((s) => s.done).length;
  if (steps.length > 0 && doneCount === steps.length) return null;

  async function markDone(id) {
    try {
      await saveSetupState(tenantId, { done: { ...doneMap, [id]: true } });
    } catch (err) {
      console.error("setup state save failed", err);
    }
  }

  async function dismiss() {
    try {
      await saveSetupState(tenantId, { dismissed: true });
    } catch (err) {
      console.error("setup dismiss failed", err);
    }
  }

  return (
    <div className="setup-strip">
      <div className="setup-strip-head">
        <strong>{t("setup.title")}</strong>
        <span className="setup-progress">
          {t("setup.progress", { done: doneCount, total: steps.length })}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-small setup-dismiss"
          onClick={dismiss}
          aria-label={t("setup.dismiss")}
        >
          ✕
        </button>
      </div>
      <ol className="setup-steps">
        {steps.map((step) => (
          <li key={step.id} className={`setup-step${step.done ? " setup-step-done" : ""}`}>
            <span className="setup-step-mark" aria-hidden="true">{step.done ? "✓" : "○"}</span>
            {step.manual && !step.done ? (
              <button type="button" className="setup-step-btn" onClick={() => markDone(step.id)}>
                {step.label}
              </button>
            ) : (
              <span>{step.label}</span>
            )}
            {step.note && <span className="setup-step-note">{step.note}</span>}
            <span className="setup-step-state">{step.done ? t("setup.done") : t("setup.pending")}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
