"use strict";

const { looseKey } = require("./normalize");

/**
 * Service normalization — maps whatever a channel sends to the tenant's
 * canonical service slugs BEFORE scoring (lib/intake.js).
 *
 * Why this exists (production bug, found 2026-12-25): the ravlink.ca
 * website form and other free-text surfaces send service values that are
 * NOT tenant slugs — goal ids from the LeadWizard ("seo", "paid-ads",
 * "more-leads"), display labels ("SEO", "Website Design", "Yerel SEO"),
 * or plain free text from the embed widget. Scoring compares the raw
 * value against the tenant's slug list, so "SEO" missed "local-seo",
 * scored "service not offered" (C) and the submission never became a
 * lead — it died in channelLogs.
 *
 * Rules:
 *  1. An explicit agent rejection (flags.serviceNotOffered) is NEVER
 *     rewritten — the raw value passes through so scoring's flag gate
 *     behaves exactly as before.
 *  2. A value that already IS a tenant slug (compared loosely: case,
 *     hyphens and spacing ignored) passes through as that slug. This
 *     also covers the panel labels, which are the slugs in words
 *     ("Local SEO" -> "local-seo").
 *  3. Known aliases (form goal ids, site service names, EN + TR label
 *     variants) map to their slug — but only when the tenant actually
 *     offers that slug.
 *  4. Anything else non-empty falls back to "other" when the tenant
 *     offers it, so an unknown-but-real request still becomes a lead
 *     instead of a wrongful C. Without "other" in the tenant list the
 *     raw value is returned unchanged and scoring decides as before.
 *  5. Empty stays empty (service unconfirmed — a B-gap, never a C).
 */

function serviceKey(raw) {
  if (raw == null) return "";
  return looseKey(raw)
    .replace(/[-_/]+/g, " ")
    .replace(/\u0307/g, "") // combining dot left by "İ".toLowerCase()
    .replace(/[ıİ]/g, "i")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/\s+/g, " ")
    .trim();
}

/** alias (serviceKey form) -> canonical slug */
const SERVICE_ALIASES = {
  // local-seo — the production bug's example: form sends "SEO".
  "seo": "local-seo",
  "seo services": "local-seo",
  "seo service": "local-seo",
  "search engine optimization": "local-seo",
  "search engine optimisation": "local-seo",
  "local search": "local-seo",
  "local search seo": "local-seo",
  "yerel seo": "local-seo",
  "seo hizmetleri": "local-seo",
  "seo hizmeti": "local-seo",
  "arama motoru optimizasyonu": "local-seo",
  // google-maps-seo
  "google maps": "google-maps-seo",
  "maps seo": "google-maps-seo",
  "map seo": "google-maps-seo",
  "google business profile": "google-maps-seo",
  "google business profile seo": "google-maps-seo",
  "google business": "google-maps-seo",
  "google my business": "google-maps-seo",
  "gbp": "google-maps-seo",
  "gmb": "google-maps-seo",
  "google haritalar": "google-maps-seo",
  "google haritalar seo": "google-maps-seo",
  "google harita seo": "google-maps-seo",
  "harita seo": "google-maps-seo",
  "google isletme profili": "google-maps-seo",
  // website-design
  "website": "website-design",
  "web site": "website-design",
  "websites": "website-design",
  "web design": "website-design",
  "website development": "website-design",
  "web development": "website-design",
  "web tasarim": "website-design",
  "web tasarimi": "website-design",
  "website tasarimi": "website-design",
  "web sitesi": "website-design",
  "web sitesi tasarimi": "website-design",
  "site tasarimi": "website-design",
  // google-ads — LeadWizard goal id "paid-ads" lands here.
  "paid ads": "google-ads",
  "paid advertising": "google-ads",
  "ppc": "google-ads",
  "pay per click": "google-ads",
  "google adwords": "google-ads",
  "adwords": "google-ads",
  "google reklam": "google-ads",
  "google reklamlari": "google-ads",
  "ucretli reklam": "google-ads",
  "ucretli reklamlar": "google-ads",
  // meta-ads
  "meta advertising": "meta-ads",
  "meta ads management": "meta-ads",
  "facebook ads": "meta-ads",
  "instagram ads": "meta-ads",
  "facebook advertising": "meta-ads",
  "social ads": "meta-ads",
  "facebook reklam": "meta-ads",
  "facebook reklamlari": "meta-ads",
  "instagram reklamlari": "meta-ads",
  "meta reklam": "meta-ads",
  "meta reklamlari": "meta-ads",
  // social-media — panel label is "Social Media Management".
  "social media marketing": "social-media",
  "social media management": "social-media",
  "smm": "social-media",
  "sosyal medya": "social-media",
  "sosyal medya yonetimi": "social-media",
  "sosyal medya pazarlama": "social-media",
  // ai-receptionist
  "ai reception": "ai-receptionist",
  "virtual receptionist": "ai-receptionist",
  "ai phone answering": "ai-receptionist",
  "phone answering": "ai-receptionist",
  "answering service": "ai-receptionist",
  "ai agent": "ai-receptionist",
  "ai agents": "ai-receptionist",
  "yapay zeka resepsiyonist": "ai-receptionist",
  "yapay zeka resepsiyonisti": "ai-receptionist",
  "ai resepsiyonist": "ai-receptionist",
  "sanal resepsiyonist": "ai-receptionist",
  // branding
  "brand identity": "branding",
  "brand design": "branding",
  "logo design": "branding",
  "logo": "branding",
  "marka kimligi": "branding",
  "markalasma": "branding",
  "logo tasarimi": "branding",
  "kurumsal kimlik": "branding",
  // Known form values with no tenant slug of their own -> "other":
  // LeadWizard goals that are outcomes, not services, and the site's
  // "Contractor Marketing" service line (a vertical, not a slug).
  "more leads": "other",
  "increase sales": "other",
  "brand awareness": "other",
  "contractor marketing": "other",
  "diger": "other",
};

/**
 * @param {*} raw the service value a channel sent
 * @param {string[]} tenantServices the tenant's canonical slug list
 * @param {object} [flags] intake flags; serviceNotOffered pins the raw value
 * @returns {string} a tenant slug, "other", or the raw value (see rules)
 */
function normalizeService(raw, tenantServices, flags) {
  if (flags && flags.serviceNotOffered) return raw || "";
  if (raw == null) return "";
  const rawStr = String(raw);
  if (!rawStr.trim()) return "";

  const services = Array.isArray(tenantServices) ? tenantServices : [];
  const byKey = new Map();
  for (const slug of services) {
    if (typeof slug === "string" && slug) byKey.set(serviceKey(slug), slug);
  }
  if (!byKey.size) return rawStr;

  const resolve = (candidate) => {
    const key = serviceKey(candidate);
    if (!key) return null;
    if (byKey.has(key)) return byKey.get(key);
    const target = SERVICE_ALIASES[key];
    if (target && byKey.has(serviceKey(target))) return byKey.get(serviceKey(target));
    return null;
  };

  // Whole value first, then each part of a multi-value string
  // ("SEO, Social Media" / "SEO · Website") — first hit wins.
  const hit = resolve(rawStr);
  if (hit) return hit;
  const parts = rawStr.split(/[,·|/&]+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length > 1) {
    for (const part of parts) {
      const partHit = resolve(part);
      if (partHit) return partHit;
    }
  }

  // Unknown but real: "other" when the tenant offers it (rule 4).
  if (byKey.has("other")) return byKey.get("other");
  return rawStr;
}

module.exports = { normalizeService, serviceKey, SERVICE_ALIASES };
