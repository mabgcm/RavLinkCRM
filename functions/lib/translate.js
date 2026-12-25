"use strict";

/**
 * Input cleaning for the translateContent function (panel "translate this
 * conversation into the CRM language" feature). Pure + capped so a panel
 * bug can never turn into an unbounded Translation API bill:
 *   - targetLang must be one of the panel languages
 *   - texts: 1..100 strings, each at most 4000 chars
 * Text content is never logged anywhere — only counts and error codes.
 */

const TARGET_LANGS = ["en", "tr", "es", "fr", "pt", "ar", "ru", "zh"];
const MAX_TEXTS = 100;
const MAX_CHARS = 4000;

/**
 * @param {object} body parsed request body { texts, targetLang }
 * @returns {{ texts: string[], targetLang: string } | { error: string }}
 */
function cleanTranslateRequest(body) {
  if (!body || typeof body !== "object") return { error: "invalid_body" };
  if (!TARGET_LANGS.includes(body.targetLang)) return { error: "invalid_target_lang" };
  const texts = body.texts;
  if (!Array.isArray(texts) || texts.length === 0) return { error: "texts_required" };
  if (texts.length > MAX_TEXTS) return { error: "too_many_texts" };
  for (const text of texts) {
    if (typeof text !== "string") return { error: "invalid_text" };
    if (text.length > MAX_CHARS) return { error: "text_too_long" };
  }
  return { texts, targetLang: body.targetLang };
}

module.exports = { cleanTranslateRequest, TARGET_LANGS, MAX_TEXTS, MAX_CHARS };
