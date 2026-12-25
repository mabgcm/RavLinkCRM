/**
 * Score-reason translator (owner rule 2026-12-25: when a language is
 * selected, EVERYTHING user-visible is in that language).
 *
 * lead.scoreReason and activity.scoreReason are composed server-side by
 * functions/lib/scoring.js from a FIXED English vocabulary and stored as
 * data — they cannot be re-rendered from keys. This module translates the
 * stored string at display time by splitting it back into its segments.
 *
 * Exact formats produced by scoring.js (do not change scoring.js without
 * updating this catalogue):
 *
 *   A — {area} · {service} · {timingLabel} · decision-maker · contact complete
 *   B — {area} · {service} · gap: {gap}, {gap}, …
 *   C — {cReason}
 *
 *   timingLabel ∈ "starts now" | "starts within {N} months"
 *               | "timing unknown" | "timing 3+ months out"
 *   gap ∈ "area unconfirmed" | "out of service area" | "service not offered"
 *       | "service unconfirmed" | "timing unknown"
 *       | "timing beyond {N} months" | "not the decision-maker"
 *       | "contact info incomplete"
 *   cReason ∈ "spam / automated contact"
 *           | "student inquiry — not a sales lead"
 *           | "job seeker — not a sales lead"
 *           | "vendor pitch — not a sales lead"
 *           | "no usable contact info (no phone, no email)"
 *           | "out of service area ({area})"
 *           | "service not offered ({service})"
 *
 * {area} is the lead's own area text (data — passes through, except the
 * fixed placeholder "unknown area"); {service} is a service id when the
 * channel supplied one (resolved through helpers.serviceLabel, which the
 * panel backs with the per-language service.* dictionary entries) or the
 * lead's own free text (passes through). Anything unrecognized passes
 * through unchanged — a manually typed score reason is user data.
 *
 * Plain module (no JSX, no imports) so it runs under `node --test`.
 * English is the source language and returns the reason unchanged; every
 * other panel language has a pack below.
 */

const RE_STARTS_WITHIN = /^starts within (\d+) months$/;
const RE_TIMING_BEYOND = /^timing beyond (\d+) months$/;
const RE_OUT_OF_AREA = /^out of service area \((.*)\)$/;
const RE_SERVICE_NOT_OFFERED = /^service not offered \((.*)\)$/;
const RE_PREFIX = /^([ABC]) — (.*)$/;

const PACKS = {
  tr: {
    phrases: {
      // shared segments
      "unknown area": "bilinmeyen bölge",
      "unknown service": "bilinmeyen hizmet",
      // timing labels (A reasons)
      "starts now": "hemen başlıyor",
      "timing unknown": "zamanlama bilinmiyor",
      "timing 3+ months out": "zamanlama 3 aydan ileri",
      // A-reason tail segments
      "decision-maker": "karar verici",
      "contact complete": "iletişim bilgisi eksiksiz",
      // B-reason gaps
      "area unconfirmed": "bölge teyit edilmedi",
      "out of service area": "hizmet bölgesi dışında",
      "service not offered": "sunulmayan hizmet",
      "service unconfirmed": "hizmet teyit edilmedi",
      "not the decision-maker": "karar verici değil",
      "contact info incomplete": "iletişim bilgisi eksik",
      // C reasons (whole-body phrases)
      "spam / automated contact": "spam / otomatik iletişim",
      "student inquiry — not a sales lead": "öğrenci başvurusu — satış lead'i değil",
      "job seeker — not a sales lead": "iş başvurusu — satış lead'i değil",
      "vendor pitch — not a sales lead": "satıcı tanıtımı — satış lead'i değil",
      "no usable contact info (no phone, no email)":
        "kullanılabilir iletişim bilgisi yok (telefon da e-posta da yok)",
    },
    startsWithin: (n) => `${n} ay içinde başlıyor`,
    timingBeyond: (n) => `zamanlama ${n} aydan uzun`,
    gapPrefix: "eksik: ",
    outOfArea: (area) => `hizmet bölgesi dışında (${area})`,
    serviceNotOffered: (service) => `sunulmayan hizmet (${service})`,
  },

  es: {
    phrases: {
      "unknown area": "área desconocida",
      "unknown service": "servicio desconocido",
      "starts now": "empieza ahora",
      "timing unknown": "plazo desconocido",
      "timing 3+ months out": "plazo a más de 3 meses",
      "decision-maker": "persona que decide",
      "contact complete": "datos de contacto completos",
      "area unconfirmed": "área sin confirmar",
      "out of service area": "fuera del área de servicio",
      "service not offered": "servicio no ofrecido",
      "service unconfirmed": "servicio sin confirmar",
      "not the decision-maker": "no es quien decide",
      "contact info incomplete": "datos de contacto incompletos",
      "spam / automated contact": "spam / contacto automatizado",
      "student inquiry — not a sales lead": "consulta de estudiante — no es un lead de ventas",
      "job seeker — not a sales lead": "persona que busca empleo — no es un lead de ventas",
      "vendor pitch — not a sales lead": "oferta de proveedor — no es un lead de ventas",
      "no usable contact info (no phone, no email)":
        "sin datos de contacto utilizables (sin teléfono ni correo)",
    },
    startsWithin: (n) => `empieza dentro de ${n} meses`,
    timingBeyond: (n) => `plazo mayor a ${n} meses`,
    gapPrefix: "falta: ",
    outOfArea: (area) => `fuera del área de servicio (${area})`,
    serviceNotOffered: (service) => `servicio no ofrecido (${service})`,
  },

  fr: {
    phrases: {
      "unknown area": "zone inconnue",
      "unknown service": "service inconnu",
      "starts now": "commence maintenant",
      "timing unknown": "délai inconnu",
      "timing 3+ months out": "délai à plus de 3 mois",
      "decision-maker": "décideur",
      "contact complete": "coordonnées complètes",
      "area unconfirmed": "zone non confirmée",
      "out of service area": "hors zone de service",
      "service not offered": "service non offert",
      "service unconfirmed": "service non confirmé",
      "not the decision-maker": "n'est pas le décideur",
      "contact info incomplete": "coordonnées incomplètes",
      "spam / automated contact": "spam / contact automatisé",
      "student inquiry — not a sales lead": "demande d'étudiant — pas un lead commercial",
      "job seeker — not a sales lead": "demande d'emploi — pas un lead commercial",
      "vendor pitch — not a sales lead": "démarchage fournisseur — pas un lead commercial",
      "no usable contact info (no phone, no email)":
        "aucune coordonnée utilisable (ni téléphone ni courriel)",
    },
    startsWithin: (n) => `commence dans ${n} mois`,
    timingBeyond: (n) => `délai au-delà de ${n} mois`,
    gapPrefix: "manque : ",
    outOfArea: (area) => `hors zone de service (${area})`,
    serviceNotOffered: (service) => `service non offert (${service})`,
  },

  pt: {
    phrases: {
      "unknown area": "área desconhecida",
      "unknown service": "serviço desconhecido",
      "starts now": "começa agora",
      "timing unknown": "prazo desconhecido",
      "timing 3+ months out": "prazo acima de 3 meses",
      "decision-maker": "tomador de decisão",
      "contact complete": "dados de contato completos",
      "area unconfirmed": "área não confirmada",
      "out of service area": "fora da área de atendimento",
      "service not offered": "serviço não oferecido",
      "service unconfirmed": "serviço não confirmado",
      "not the decision-maker": "não é o tomador de decisão",
      "contact info incomplete": "dados de contato incompletos",
      "spam / automated contact": "spam / contato automatizado",
      "student inquiry — not a sales lead": "consulta de estudante — não é um lead de vendas",
      "job seeker — not a sales lead": "candidato a emprego — não é um lead de vendas",
      "vendor pitch — not a sales lead": "oferta de fornecedor — não é um lead de vendas",
      "no usable contact info (no phone, no email)":
        "sem dados de contato utilizáveis (sem telefone nem e-mail)",
    },
    startsWithin: (n) => `começa em até ${n} meses`,
    timingBeyond: (n) => `prazo além de ${n} meses`,
    gapPrefix: "falta: ",
    outOfArea: (area) => `fora da área de atendimento (${area})`,
    serviceNotOffered: (service) => `serviço não oferecido (${service})`,
  },

  ar: {
    phrases: {
      "unknown area": "منطقة غير معروفة",
      "unknown service": "خدمة غير معروفة",
      "starts now": "يبدأ الآن",
      "timing unknown": "التوقيت غير معروف",
      "timing 3+ months out": "التوقيت بعد أكثر من 3 أشهر",
      "decision-maker": "صاحب القرار",
      "contact complete": "بيانات الاتصال مكتملة",
      "area unconfirmed": "المنطقة غير مؤكدة",
      "out of service area": "خارج منطقة الخدمة",
      "service not offered": "خدمة غير مقدمة",
      "service unconfirmed": "الخدمة غير مؤكدة",
      "not the decision-maker": "ليس صاحب القرار",
      "contact info incomplete": "بيانات الاتصال غير مكتملة",
      "spam / automated contact": "بريد مزعج / اتصال آلي",
      "student inquiry — not a sales lead": "استفسار طالب — ليس عميل مبيعات محتمل",
      "job seeker — not a sales lead": "باحث عن عمل — ليس عميل مبيعات محتمل",
      "vendor pitch — not a sales lead": "عرض مورد — ليس عميل مبيعات محتمل",
      "no usable contact info (no phone, no email)":
        "لا توجد بيانات اتصال صالحة (لا هاتف ولا بريد إلكتروني)",
    },
    startsWithin: (n) => `يبدأ خلال ${n} أشهر`,
    timingBeyond: (n) => `التوقيت يتجاوز ${n} أشهر`,
    gapPrefix: "ينقص: ",
    outOfArea: (area) => `خارج منطقة الخدمة (${area})`,
    serviceNotOffered: (service) => `خدمة غير مقدمة (${service})`,
  },

  ru: {
    phrases: {
      "unknown area": "район неизвестен",
      "unknown service": "услуга неизвестна",
      "starts now": "старт сейчас",
      "timing unknown": "сроки неизвестны",
      "timing 3+ months out": "сроки — более 3 месяцев",
      "decision-maker": "лицо, принимающее решение",
      "contact complete": "контакты указаны полностью",
      "area unconfirmed": "район не подтверждён",
      "out of service area": "вне зоны обслуживания",
      "service not offered": "услуга не предоставляется",
      "service unconfirmed": "услуга не подтверждена",
      "not the decision-maker": "не принимает решение",
      "contact info incomplete": "контакты указаны не полностью",
      "spam / automated contact": "спам / автоматическое обращение",
      "student inquiry — not a sales lead": "запрос студента — не лид продаж",
      "job seeker — not a sales lead": "соискатель работы — не лид продаж",
      "vendor pitch — not a sales lead": "предложение поставщика — не лид продаж",
      "no usable contact info (no phone, no email)":
        "нет пригодных контактов (ни телефона, ни почты)",
    },
    startsWithin: (n) => `старт в течение ${n} мес.`,
    timingBeyond: (n) => `сроки — более ${n} мес.`,
    gapPrefix: "не хватает: ",
    outOfArea: (area) => `вне зоны обслуживания (${area})`,
    serviceNotOffered: (service) => `услуга не предоставляется (${service})`,
  },

  zh: {
    phrases: {
      "unknown area": "地区未知",
      "unknown service": "服务未知",
      "starts now": "立即开始",
      "timing unknown": "时间未知",
      "timing 3+ months out": "时间在3个月以上",
      "decision-maker": "决策人",
      "contact complete": "联系方式完整",
      "area unconfirmed": "地区未确认",
      "out of service area": "不在服务区域内",
      "service not offered": "不提供该服务",
      "service unconfirmed": "服务未确认",
      "not the decision-maker": "不是决策人",
      "contact info incomplete": "联系方式不完整",
      "spam / automated contact": "垃圾信息 / 自动联系",
      "student inquiry — not a sales lead": "学生咨询 — 非销售线索",
      "job seeker — not a sales lead": "求职咨询 — 非销售线索",
      "vendor pitch — not a sales lead": "供应商推销 — 非销售线索",
      "no usable contact info (no phone, no email)":
        "无可用联系方式（无电话、无邮箱）",
    },
    startsWithin: (n) => `${n}个月内开始`,
    timingBeyond: (n) => `时间超过${n}个月`,
    gapPrefix: "缺少：",
    outOfArea: (area) => `不在服务区域内（${area}）`,
    serviceNotOffered: (service) => `不提供该服务（${service}）`,
  },
};

function phrase(pack, segment) {
  return pack.phrases[segment] || null;
}

function parameterized(pack, segment) {
  let m = segment.match(RE_STARTS_WITHIN);
  if (m) return pack.startsWithin(m[1]);
  m = segment.match(RE_TIMING_BEYOND);
  if (m) return pack.timingBeyond(m[1]);
  return null;
}

/** Area segment: only the fixed placeholder translates; real areas are data. */
function areaSegment(pack, segment) {
  return phrase(pack, segment) || segment;
}

/** Service segment: known ids resolve via the helper; the rest is data. */
function serviceSegment(pack, segment, helpers) {
  const p = phrase(pack, segment);
  if (p) return p;
  if (helpers && typeof helpers.serviceLabel === "function") {
    const label = helpers.serviceLabel(segment);
    if (label && label !== segment) return label;
  }
  return segment;
}

function genericSegment(pack, segment, helpers) {
  return phrase(pack, segment) || parameterized(pack, segment) || serviceSegment(pack, segment, helpers);
}

function gapList(pack, text, helpers) {
  return text
    .split(", ")
    .map((gap) => phrase(pack, gap) || parameterized(pack, gap) || gap)
    .join(", ");
}

/** Translate a C-reason body (the part after "C — ", or a bare C phrase). */
function cBody(pack, body, helpers) {
  const p = phrase(pack, body);
  if (p) return p;
  let m = body.match(RE_OUT_OF_AREA);
  if (m) return pack.outOfArea(areaSegment(pack, m[1]));
  m = body.match(RE_SERVICE_NOT_OFFERED);
  if (m) return pack.serviceNotOffered(serviceSegment(pack, m[1], helpers));
  return body;
}

/** Translate an A/B-reason body: "{area} · {service} · …segments…". */
function abBody(pack, body, helpers) {
  const parts = body.split(" · ");
  if (parts.length < 3) return body; // not a composed reason — user data
  return parts
    .map((segment, i) => {
      if (i === 0) return areaSegment(pack, segment);
      if (i === 1) return serviceSegment(pack, segment, helpers);
      if (segment.startsWith("gap: ")) {
        return `${pack.gapPrefix}${gapList(pack, segment.slice("gap: ".length), helpers)}`;
      }
      return genericSegment(pack, segment, helpers);
    })
    .join(" · ");
}

/**
 * Translate a stored score reason into `lang`.
 *
 * @param {string} reason  the stored English reason (may be empty/null)
 * @param {string} lang    panel language; "en" (and any language without
 *                         a pack) returns the reason unchanged
 * @param {object} [helpers] { serviceLabel?: (segment) => string } —
 *                         resolves a service-id segment to its localized
 *                         label (return the segment itself when unknown)
 * @returns {string}
 */
export function translateReason(reason, lang, helpers = {}) {
  if (!reason || typeof reason !== "string") return reason || "";
  const pack = PACKS[lang];
  if (!pack) return reason;

  const prefixed = reason.match(RE_PREFIX);
  if (!prefixed) {
    // No score prefix: only translate when the whole string is a known
    // C-style phrase; anything else is user-typed data.
    return cBody(pack, reason, helpers);
  }
  const [, score, body] = prefixed;
  const translated = score === "C" ? cBody(pack, body, helpers) : abBody(pack, body, helpers);
  return `${score} — ${translated}`;
}

export default translateReason;
