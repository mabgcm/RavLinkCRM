/**
 * Unit tests for the score-reason translator (app/src/lib/reasonI18n.js).
 * Run with plain node:  node --test test/   (from app/) — no deps needed.
 *
 * The English inputs are the exact strings functions/lib/scoring.js
 * composes; if scoring.js changes its vocabulary, these tests must change
 * with it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { translateReason } from "../src/lib/reasonI18n.js";

// Stub of the panel's service-label resolver: known ids get a Turkish
// label, anything else comes back unchanged (free text = lead data).
const SERVICE_LABELS_TR = {
  "local-seo": "Yerel SEO",
  "website-design": "Web Sitesi Tasarımı",
  "google-ads": "Google Reklamları",
};
const helpers = {
  serviceLabel: (seg) => SERVICE_LABELS_TR[seg] || seg,
};

test("A reason: area + service id + timing + tail segments", () => {
  const en = "A — Barrie · local-seo · starts now · decision-maker · contact complete";
  assert.equal(
    translateReason(en, "tr", helpers),
    "A — Barrie · Yerel SEO · hemen başlıyor · karar verici · iletişim bilgisi eksiksiz"
  );
});

test("A reason: parameterized 'starts within N months' with non-default N=6", () => {
  const en = "A — Vaughan · google-ads · starts within 6 months · decision-maker · contact complete";
  assert.equal(
    translateReason(en, "tr", helpers),
    "A — Vaughan · Google Reklamları · 6 ay içinde başlıyor · karar verici · iletişim bilgisi eksiksiz"
  );
});

test("B reason: gaps incl. parameterized 'timing beyond N months' with N=6", () => {
  const en = "B — Toronto · website-design · gap: timing beyond 6 months, not the decision-maker";
  assert.equal(
    translateReason(en, "tr", helpers),
    "B — Toronto · Web Sitesi Tasarımı · eksik: zamanlama 6 aydan uzun, karar verici değil"
  );
});

test("B reason: unconfirmed area/service placeholders and gaps", () => {
  const en = "B — unknown area · unknown service · gap: area unconfirmed, service unconfirmed, timing unknown";
  assert.equal(
    translateReason(en, "tr", helpers),
    "B — bilinmeyen bölge · bilinmeyen hizmet · eksik: bölge teyit edilmedi, hizmet teyit edilmedi, zamanlama bilinmiyor"
  );
});

test("C reason: out of service area keeps the area name as data", () => {
  assert.equal(
    translateReason("C — out of service area (Hamilton)", "tr", helpers),
    "C — hizmet bölgesi dışında (Hamilton)"
  );
});

test("C reason: out of service area with the unknown-area placeholder", () => {
  assert.equal(
    translateReason("C — out of service area (unknown area)", "tr", helpers),
    "C — hizmet bölgesi dışında (bilinmeyen bölge)"
  );
});

test("C reason: service not offered resolves the service id", () => {
  assert.equal(
    translateReason("C — service not offered (local-seo)", "tr", helpers),
    "C — sunulmayan hizmet (Yerel SEO)"
  );
});

test("C reason: fixed hard-gate phrases", () => {
  assert.equal(
    translateReason("C — spam / automated contact", "tr", helpers),
    "C — spam / otomatik iletişim"
  );
  assert.equal(
    translateReason("C — job seeker — not a sales lead", "tr", helpers),
    "C — iş başvurusu — satış lead'i değil"
  );
  assert.equal(
    translateReason("C — no usable contact info (no phone, no email)", "tr", helpers),
    "C — kullanılabilir iletişim bilgisi yok (telefon da e-posta da yok)"
  );
});

test("unknown segments pass through unchanged (free-text service is data)", () => {
  const en = "B — Hamilton · Teeth whitening · gap: area unconfirmed, contact info incomplete";
  assert.equal(
    translateReason(en, "tr", helpers),
    "B — Hamilton · Teeth whitening · eksik: bölge teyit edilmedi, iletişim bilgisi eksik"
  );
});

test("user-typed free-text reason is never rewritten", () => {
  const free = "Called twice, very keen — follow up Friday";
  assert.equal(translateReason(free, "tr", helpers), free);
});

test("lang 'en' returns the reason unchanged", () => {
  const en = "A — Barrie · local-seo · starts now · decision-maker · contact complete";
  assert.equal(translateReason(en, "en", helpers), en);
  assert.equal(translateReason("C — spam / automated contact", "en", helpers), "C — spam / automated contact");
});

test("empty / missing reason is safe", () => {
  assert.equal(translateReason("", "tr", helpers), "");
  assert.equal(translateReason(null, "tr", helpers), "");
  assert.equal(translateReason(undefined, "tr", helpers), "");
});

// ---------------------------------------------------------------------------
// One A reason + one C reason per additional language (es/fr/pt/ar/ru/zh).
// Service-label stubs mirror each language's service.* dictionary entries.
// ---------------------------------------------------------------------------

const A_REASON = "A — Barrie · local-seo · starts now · decision-maker · contact complete";
const helpersFor = (labels) => ({ serviceLabel: (seg) => labels[seg] || seg });

test("es: A reason and C reason (out of area)", () => {
  const h = helpersFor({ "local-seo": "SEO local" });
  assert.equal(
    translateReason(A_REASON, "es", h),
    "A — Barrie · SEO local · empieza ahora · persona que decide · datos de contacto completos"
  );
  assert.equal(
    translateReason("C — out of service area (Hamilton)", "es", h),
    "C — fuera del área de servicio (Hamilton)"
  );
});

test("fr: A reason and C reason (service not offered)", () => {
  const h = helpersFor({ "local-seo": "SEO local" });
  assert.equal(
    translateReason(A_REASON, "fr", h),
    "A — Barrie · SEO local · commence maintenant · décideur · coordonnées complètes"
  );
  assert.equal(
    translateReason("C — service not offered (local-seo)", "fr", h),
    "C — service non offert (SEO local)"
  );
});

test("pt: A reason and C reason (spam)", () => {
  const h = helpersFor({ "local-seo": "SEO local" });
  assert.equal(
    translateReason(A_REASON, "pt", h),
    "A — Barrie · SEO local · começa agora · tomador de decisão · dados de contato completos"
  );
  assert.equal(
    translateReason("C — spam / automated contact", "pt", h),
    "C — spam / contato automatizado"
  );
});

test("ar: A reason and C reason (job seeker)", () => {
  const h = helpersFor({ "local-seo": "تحسين محركات البحث المحلي" });
  assert.equal(
    translateReason(A_REASON, "ar", h),
    "A — Barrie · تحسين محركات البحث المحلي · يبدأ الآن · صاحب القرار · بيانات الاتصال مكتملة"
  );
  assert.equal(
    translateReason("C — job seeker — not a sales lead", "ar", h),
    "C — باحث عن عمل — ليس عميل مبيعات محتمل"
  );
});

test("ru: A reason and C reason (out of area)", () => {
  const h = helpersFor({ "local-seo": "Локальное SEO" });
  assert.equal(
    translateReason(A_REASON, "ru", h),
    "A — Barrie · Локальное SEO · старт сейчас · лицо, принимающее решение · контакты указаны полностью"
  );
  assert.equal(
    translateReason("C — out of service area (Hamilton)", "ru", h),
    "C — вне зоны обслуживания (Hamilton)"
  );
});

test("zh: A reason and C reason (no contact info)", () => {
  const h = helpersFor({ "local-seo": "本地 SEO" });
  assert.equal(
    translateReason(A_REASON, "zh", h),
    "A — Barrie · 本地 SEO · 立即开始 · 决策人 · 联系方式完整"
  );
  assert.equal(
    translateReason("C — no usable contact info (no phone, no email)", "zh", h),
    "C — 无可用联系方式（无电话、无邮箱）"
  );
});
