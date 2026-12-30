/**
 * Unit tests for the activity-summary / next-step translator
 * (app/src/lib/summaryI18n.js). Run with plain node:  node --test test/
 * (from app/) — no deps needed.
 *
 * The English inputs are the exact strings functions/lib/intake.js and
 * app/src/lib/leads.js store; if those templates change, these tests
 * must change with them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { translateSummary, translateNextStep } from "../src/lib/summaryI18n.js";

// Stubs of the panel's label resolvers: known ids get a Turkish label,
// anything else comes back unchanged (tenant data / unknown ids).
const SOURCE_LABELS_TR = { voice: "Telefon (Yapay Zeka)", whatsapp: "WhatsApp", site: "Web Sitesi" };
const STAGE_LABELS_TR = { appointment: "Randevu Alındı", contacted: "İletişim Kuruldu" };
const helpers = {
  sourceLabel: (id) => SOURCE_LABELS_TR[id] || id,
  stageLabel: (id) => STAGE_LABELS_TR[id] || id,
};

test("pattern 1: 'Lead created from {source}.' resolves the source label", () => {
  assert.equal(
    translateSummary("Lead created from voice.", "tr", helpers),
    "Lead Telefon (Yapay Zeka) kanalından oluşturuldu."
  );
  assert.equal(
    translateSummary("Lead created from whatsapp.", "tr", helpers),
    "Lead WhatsApp kanalından oluşturuldu."
  );
});

test("pattern 2: dedup interaction resolves the source label", () => {
  assert.equal(
    translateSummary("New site interaction from an existing contact (dedup match).", "tr", helpers),
    "Mevcut kişiden yeni bir Web Sitesi etkileşimi (yinelenen eşleşmesi)."
  );
});

test("pattern 3: manual entry keeps a display-name actor as data", () => {
  assert.equal(
    translateSummary("Lead entered manually by Matt.", "tr", helpers),
    "Lead, Matt tarafından manuel olarak girildi."
  );
});

test("pattern 3: the 'a user' sentinel is system text and translates", () => {
  assert.equal(
    translateSummary("Lead entered manually by a user.", "tr", helpers),
    "Lead, bir kullanıcı tarafından manuel olarak girildi."
  );
});

test("pattern 4: 'Stage moved to {stageId}.' resolves the tenant stage label", () => {
  assert.equal(
    translateSummary("Stage moved to appointment.", "tr", helpers),
    "Aşama değiştirildi: Randevu Alındı."
  );
});

test("pattern 4: an unknown stage id passes through as data", () => {
  assert.equal(
    translateSummary("Stage moved to follow-up-later.", "tr", helpers),
    "Aşama değiştirildi: follow-up-later."
  );
});

test("pattern 5: opt-out summary", () => {
  assert.equal(
    translateSummary("Marked as opted out. No further outreach.", "tr", helpers),
    "İletişim dışı olarak işaretlendi. Bir daha ulaşılmayacak."
  );
});

test("free-text summaries pass through unchanged (user / conversation content)", () => {
  const note = "Called twice, very keen — follow up Friday";
  assert.equal(translateSummary(note, "tr", helpers), note);
  const callSummary = "Caller wants a quote for a kitchen reno in Barrie.";
  assert.equal(translateSummary(callSummary, "tr", helpers), callSummary);
});

test("missing helpers fall back to the raw ids", () => {
  assert.equal(
    translateSummary("Lead created from voice.", "tr"),
    "Lead voice kanalından oluşturuldu."
  );
  assert.equal(
    translateSummary("Stage moved to appointment.", "tr", {}),
    "Aşama değiştirildi: appointment."
  );
});

test("next steps: the stored defaults translate", () => {
  assert.equal(
    translateNextStep("Call back within 15 min (business hours)", "tr"),
    "15 dk içinde geri ara (mesai saatleri)"
  );
  assert.equal(
    translateNextStep("First contact — same business day", "tr"),
    "İlk temas — aynı iş günü"
  );
  assert.equal(translateNextStep("First contact", "tr"), "İlk temas");
});

test("next steps: user-typed text passes through (exact-match only)", () => {
  const custom = "Call back within 15 min (business hours)!!";
  assert.equal(translateNextStep(custom, "tr"), custom);
  assert.equal(translateNextStep("Ring Ayşe on Tuesday", "tr"), "Ring Ayşe on Tuesday");
});

test("lang 'en' returns summaries and next steps unchanged", () => {
  assert.equal(translateSummary("Lead created from voice.", "en", helpers), "Lead created from voice.");
  assert.equal(
    translateSummary("Marked as opted out. No further outreach.", "en", helpers),
    "Marked as opted out. No further outreach."
  );
  assert.equal(
    translateNextStep("Call back within 15 min (business hours)", "en"),
    "Call back within 15 min (business hours)"
  );
});

test("empty / missing input is safe", () => {
  assert.equal(translateSummary("", "tr", helpers), "");
  assert.equal(translateSummary(null, "tr", helpers), "");
  assert.equal(translateSummary(undefined, "tr", helpers), "");
  assert.equal(translateNextStep("", "tr"), "");
  assert.equal(translateNextStep(null, "tr"), "");
});

// ---------------------------------------------------------------------------
// Additional languages (es/fr/pt/ar/ru/zh): exact spot checks + a sweep
// proving every pack covers the fixed opt-out summary and the next-step
// defaults.
// ---------------------------------------------------------------------------

test("es: created-from resolves the source label; stage move resolves the stage", () => {
  const h = {
    sourceLabel: (id) => ({ voice: "Teléfono (IA)" })[id] || id,
    stageLabel: (id) => ({ appointment: "Cita reservada" })[id] || id,
  };
  assert.equal(
    translateSummary("Lead created from voice.", "es", h),
    "Lead creado desde Teléfono (IA)."
  );
  assert.equal(
    translateSummary("Stage moved to appointment.", "es", h),
    "Etapa cambiada a Cita reservada."
  );
});

test("fr: manual entry keeps the actor name; 'a user' sentinel translates", () => {
  assert.equal(
    translateSummary("Lead entered manually by Matt.", "fr", helpers),
    "Lead saisi manuellement par Matt."
  );
  assert.equal(
    translateSummary("Lead entered manually by a user.", "fr", helpers),
    "Lead saisi manuellement par un utilisateur."
  );
});

test("ru: dedup interaction and opt-out summary", () => {
  const h = { sourceLabel: (id) => ({ whatsapp: "WhatsApp" })[id] || id, stageLabel: (id) => id };
  assert.equal(
    translateSummary("New whatsapp interaction from an existing contact (dedup match).", "ru", h),
    "Новое взаимодействие (WhatsApp) от существующего контакта (совпадение дубля)."
  );
  assert.equal(
    translateSummary("Marked as opted out. No further outreach.", "ru", h),
    "Отмечен как отказавшийся от контактов. Больше не связываться."
  );
});

test("zh: created-from and the 'a user' sentinel", () => {
  const h = { sourceLabel: (id) => ({ site: "网站" })[id] || id, stageLabel: (id) => id };
  assert.equal(translateSummary("Lead created from site.", "zh", h), "线索创建自网站。");
  assert.equal(
    translateSummary("Lead entered manually by a user.", "zh", h),
    "由一位用户手动录入的线索。"
  );
});

test("pattern 6: WhatsApp handoff — skeleton translates, customer words pass through", () => {
  assert.equal(
    translateSummary("WhatsApp handoff: pricing wants a callback", "tr", helpers),
    "WhatsApp yönlendirmesi: pricing wants a callback"
  );
  assert.equal(
    translateSummary("WhatsApp handoff: pricing wants a callback", "es", helpers),
    "Derivación de WhatsApp: pricing wants a callback"
  );
});

test("pattern 7: WhatsApp consultation booked — skeleton translates, segments pass through", () => {
  const stored =
    "WhatsApp consultation booked. Problem: Leaky basement. Preferred: Tuesday 10:00. Alternative: Wednesday 14:00";
  assert.equal(
    translateSummary(stored, "tr", helpers),
    "WhatsApp görüşmesi ayarlandı. Sorun: Leaky basement. Tercih edilen: Tuesday 10:00. Alternatif: Wednesday 14:00"
  );
  assert.equal(
    translateSummary(stored, "fr", helpers),
    "Consultation WhatsApp réservée. Problème : Leaky basement. Préféré : Tuesday 10:00. Alternative : Wednesday 14:00"
  );
});

test("patterns 6-7: every non-English pack translates the skeletons", () => {
  for (const lang of ["tr", "es", "fr", "pt", "ar", "ru", "zh"]) {
    const handoff = translateSummary("WhatsApp handoff: pricing wants a callback", lang, helpers);
    assert.notEqual(handoff, "WhatsApp handoff: pricing wants a callback", `${lang} handoff`);
    assert.ok(handoff.includes("pricing wants a callback"), `${lang} handoff keeps the data`);
    const booked = translateSummary(
      "WhatsApp consultation booked. Problem: Leaky basement. Preferred: Tuesday 10:00. Alternative: Wednesday 14:00",
      lang,
      helpers
    );
    assert.ok(booked.includes("Leaky basement"), `${lang} booked keeps the problem`);
    assert.ok(booked.includes("Tuesday 10:00"), `${lang} booked keeps the preferred time`);
    assert.ok(booked.includes("Wednesday 14:00"), `${lang} booked keeps the alternative time`);
  }
});

test("patterns 6-7: English panel returns them unchanged", () => {
  assert.equal(
    translateSummary("WhatsApp handoff: pricing wants a callback", "en", helpers),
    "WhatsApp handoff: pricing wants a callback"
  );
});

test("every non-English pack covers the opt-out summary and next-step defaults", () => {
  for (const lang of ["tr", "es", "fr", "pt", "ar", "ru", "zh"]) {
    const optOut = translateSummary("Marked as opted out. No further outreach.", lang, helpers);
    assert.notEqual(optOut, "Marked as opted out. No further outreach.", `${lang} opt-out summary`);
    assert.ok(optOut.length > 0, `${lang} opt-out summary empty`);
    for (const en of [
      "Call back within 15 min (business hours)",
      "First contact — same business day",
      "First contact",
    ]) {
      const translated = translateNextStep(en, lang);
      assert.notEqual(translated, en, `${lang} next step "${en}"`);
      assert.ok(translated.length > 0, `${lang} next step "${en}" empty`);
    }
    // Free text still passes through in every language.
    assert.equal(translateSummary("Ring Ayşe on Tuesday", lang, helpers), "Ring Ayşe on Tuesday");
  }
});

test("follow-up automation summaries and task titles translate in every pack", () => {
  for (const lang of ["tr", "es", "fr", "pt", "ar", "ru", "zh"]) {
    const sent = translateSummary("Follow-up sent: no-response step 2 (email).", lang, helpers);
    assert.notEqual(sent, "Follow-up sent: no-response step 2 (email).", `${lang} followup sent`);
    assert.ok(sent.includes("2"), `${lang} followup sent keeps the step number`);
    const task = translateSummary("Follow-up task created: proposal step 3.", lang, helpers);
    assert.notEqual(task, "Follow-up task created: proposal step 3.", `${lang} followup task`);
    const title = translateSummary("Follow-up: won-review step 1", lang, helpers);
    assert.notEqual(title, "Follow-up: won-review step 1", `${lang} followup title`);
    // The email subject is the user's own text — only the prefix localizes.
    const mail = translateSummary("Email sent: Spring offer for you", lang, helpers);
    assert.ok(mail.includes("Spring offer for you"), `${lang} email subject passes through`);
    assert.notEqual(mail, "Email sent: Spring offer for you", `${lang} email prefix localized`);
  }
  // English (no pack) returns the stored string unchanged.
  assert.equal(
    translateSummary("Follow-up sent: no-show step 1 (email).", "en", helpers),
    "Follow-up sent: no-show step 1 (email)."
  );
});

test("pattern 11: 'Edited: {fields}.' resolves field labels in every pack", () => {
  const FIELD_LABELS_TR = { name: "Ad", phone: "Telefon", nextStepAt: "Sonraki adım tarihi" };
  const h = { ...helpers, fieldLabel: (k) => FIELD_LABELS_TR[k] || k };
  assert.equal(
    translateSummary("Edited: name, phone.", "tr", h),
    "Düzenlendi: Ad, Telefon."
  );
  // Unknown field keys pass through as-is (future fields stay readable).
  assert.equal(
    translateSummary("Edited: name, futureField.", "tr", h),
    "Düzenlendi: Ad, futureField."
  );
  // Every non-English pack translates the skeleton.
  for (const lang of ["es", "fr", "pt", "ar", "ru", "zh"]) {
    const out = translateSummary("Edited: name, nextStepAt.", lang, h);
    assert.notEqual(out, "Edited: name, nextStepAt.", `${lang} edited skeleton`);
    assert.ok(out.includes("Ad"), `${lang} edited keeps resolved labels`);
  }
  // Without a fieldLabel helper the keys pass through unchanged.
  const bare = translateSummary("Edited: name.", "tr", helpers);
  assert.equal(bare, "Düzenlendi: name.");
  // English (no pack) keeps the stored skeleton but STILL resolves
  // the field labels — raw keys are developer-speak and the panel's
  // own dictionary already has a label for every field.
  assert.equal(translateSummary("Edited: name, phone.", "en", h), "Edited: Ad, Telefon.");
  const hEn = {
    ...helpers,
    fieldLabel: (k) => ({ nextStep: "Next step", nextStepAt: "Next step date" })[k] || k,
  };
  assert.equal(translateSummary("Edited: nextStep.", "en", hEn), "Edited: Next step.");
  assert.equal(
    translateSummary("Edited: nextStep, nextStepAt.", "en", hEn),
    "Edited: Next step, Next step date."
  );
});
