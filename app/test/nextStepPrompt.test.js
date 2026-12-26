/**
 * Stage-move next-step prompt helpers (app/src/lib/nextStepPrompt.js),
 * the new summaryI18n patterns for the sweep's next-step strings, the
 * stage defaults' translations, and parity for the prompt's i18nUx
 * keys. Run with plain node: node --test test/ (from app/).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  STAGE_NEXT_STEP_DEFAULTS,
  defaultNextStepText,
  storedDateString,
  todayDateString,
  dateInputToStored,
  planNextStepSave,
} from "../src/lib/nextStepPrompt.js";
import { translateSummary, translateNextStep } from "../src/lib/summaryI18n.js";
import { NEW_KEYS as UX_KEYS } from "../src/lib/i18nUx.js";

test("stage defaults: every built-in stage has one, custom stages fall back to the lead's step", () => {
  for (const id of ["new", "contacted", "appointment", "proposal", "won", "lost", "nurture"]) {
    assert.ok(id in STAGE_NEXT_STEP_DEFAULTS, `missing default for ${id}`);
  }
  assert.equal(defaultNextStepText("contacted", {}), "Follow up and book the appointment");
  assert.equal(defaultNextStepText("lost", {}), "");
  assert.equal(defaultNextStepText("custom-stage", { nextStep: "Ring the owner" }), "Ring the owner");
  assert.equal(defaultNextStepText("custom-stage", {}), "");
});

test("the stage defaults are exactly the strings summaryI18n can translate", () => {
  // A default the translator does not know would show raw English in a
  // non-English panel — every non-empty default must translate in TR.
  for (const value of Object.values(STAGE_NEXT_STEP_DEFAULTS)) {
    if (!value) continue;
    assert.notEqual(translateNextStep(value, "tr"), value, `no TR translation for: ${value}`);
    assert.notEqual(translateNextStep(value, "zh"), value, `no ZH translation for: ${value}`);
  }
});

test("storedDateString: every stored shape lands on the Toronto day", () => {
  const stored = new Date("2026-12-25T12:00:00.000Z"); // panel writes noon UTC
  assert.equal(storedDateString(stored), "2026-12-25");
  assert.equal(storedDateString({ toDate: () => stored }), "2026-12-25");
  assert.equal(storedDateString({ seconds: Math.floor(stored.getTime() / 1000) }), "2026-12-25");
  assert.equal(storedDateString("2026-12-25T12:00:00.000Z"), "2026-12-25");
  // 04:30 UTC is still Dec 25 in Toronto (EST)
  assert.equal(storedDateString(new Date("2026-12-26T04:30:00.000Z")), "2026-12-25");
  assert.equal(storedDateString(null), "");
  assert.equal(storedDateString(undefined), "");
  assert.equal(storedDateString("junk"), "");
});

test("todayDateString uses the Toronto day", () => {
  assert.equal(todayDateString(new Date("2026-12-26T04:30:00.000Z")), "2026-12-25");
  assert.equal(todayDateString(new Date("2026-12-26T05:30:00.000Z")), "2026-12-26");
});

test("dateInputToStored writes noon UTC; empty/garbage -> null", () => {
  assert.equal(dateInputToStored("2026-12-25").toISOString(), "2026-12-25T12:00:00.000Z");
  assert.equal(dateInputToStored(""), null);
  assert.equal(dateInputToStored("not-a-date"), null);
});

const LEAD = {
  nextStep: "First contact — same business day",
  nextStepAt: new Date("2026-12-25T12:00:00.000Z"),
  nextStepNotifiedFor: "2026-12-25",
};

test("planNextStepSave: saving the same text and date changes nothing (stamp survives)", () => {
  const plan = planNextStepSave(LEAD, {
    text: "First contact — same business day",
    dateStr: "2026-12-25",
  });
  assert.deepEqual(plan, { fields: {}, changed: false });
});

test("planNextStepSave: a new date writes the stored date and resets the notified stamp", () => {
  const plan = planNextStepSave(LEAD, {
    text: "First contact — same business day",
    dateStr: "2026-12-28",
  });
  assert.equal(plan.changed, true);
  assert.equal(plan.fields.nextStepAt.toISOString(), "2026-12-28T12:00:00.000Z");
  assert.equal(plan.fields.nextStepNotifiedFor, null);
  assert.ok(!("nextStep" in plan.fields), "unchanged text is not rewritten");
});

test("planNextStepSave: edited text rides along and resets the stamp", () => {
  const plan = planNextStepSave(LEAD, { text: "  Send the quote  ", dateStr: "2026-12-25" });
  assert.equal(plan.changed, true);
  assert.equal(plan.fields.nextStep, "Send the quote");
  assert.equal(plan.fields.nextStepNotifiedFor, null);
  assert.ok(!("nextStepAt" in plan.fields), "unchanged date is not rewritten");
});

test("planNextStepSave: clearing the date saves a dateless step", () => {
  const plan = planNextStepSave(LEAD, {
    text: "First contact — same business day",
    dateStr: "",
  });
  assert.equal(plan.changed, true);
  assert.equal(plan.fields.nextStepAt, null);
  assert.equal(plan.fields.nextStepNotifiedFor, null);
});

test("planNextStepSave: setting a first date on a dateless lead", () => {
  const plan = planNextStepSave(
    { nextStep: "Call them", nextStepAt: null, nextStepNotifiedFor: null },
    { text: "Call them", dateStr: "2026-12-30" }
  );
  assert.equal(plan.changed, true);
  assert.equal(plan.fields.nextStepAt.toISOString(), "2026-12-30T12:00:00.000Z");
});

test("summaryI18n pattern 12: next-step task titles and reminder summaries translate", () => {
  assert.equal(translateSummary("Next step: Send the quote", "tr"), "Sonraki adım: Send the quote");
  assert.equal(translateSummary("Next step due", "tr"), "Sonraki adımın zamanı geldi");
  assert.equal(
    translateSummary("Next-step reminder sent: Send the quote.", "tr"),
    "Sonraki adım hatırlatması gönderildi: Send the quote."
  );
  assert.equal(
    translateSummary("Next-step reminder sent.", "tr"),
    "Sonraki adım hatırlatması gönderildi."
  );
  // English (no pack) and unrecognized text pass through untouched
  assert.equal(translateSummary("Next step: Send the quote", "en"), "Next step: Send the quote");
  assert.equal(translateSummary("Appointment: Send the quote", "tr"), "Appointment: Send the quote");
});

test("prompt i18nUx keys exist in all eight languages with placeholders intact", () => {
  const keys = [
    "prompt.title",
    "prompt.save",
    "prompt.skip",
    "prompt.hint",
    "detail.nextStepNoDate",
    "card.noDate",
  ];
  for (const [lang, dict] of Object.entries(UX_KEYS)) {
    for (const key of keys) {
      assert.ok(dict[key] && dict[key].trim().length > 0, `${lang}.${key} missing`);
      assert.notEqual(dict[key], key, `${lang}.${key} untranslated`);
    }
    assert.match(dict["prompt.title"], /\{stage\}/, `${lang}.prompt.title lost {stage}`);
  }
});
