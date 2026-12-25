/**
 * Dictionary parity tests (app/src/lib/i18nData.js). Run with plain
 * node:  node --test test/   (from app/) — no deps needed.
 *
 * Owner rule: the panel must be FULLY usable in every offered language,
 * so every dictionary must expose exactly the English key set — a key
 * missing in one language would silently fall back to English in the UI.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DICT, LANGUAGES, LANGUAGE_IDS, INTL_LOCALES, intlLocale } from "../src/lib/i18nData.js";

const enKeys = Object.keys(DICT.en).sort();

test("the offered languages are the eight expected ones", () => {
  assert.deepEqual(LANGUAGE_IDS, ["en", "tr", "es", "fr", "pt", "ar", "ru", "zh"]);
});

test("every offered language has a dictionary and vice versa", () => {
  assert.deepEqual(Object.keys(DICT).sort(), [...LANGUAGE_IDS].sort());
  for (const l of LANGUAGES) {
    assert.ok(DICT[l.id], `missing dictionary for ${l.id}`);
    assert.ok(l.label && l.label.length > 0, `missing label for ${l.id}`);
  }
});

test("every dictionary exposes exactly the English key set", () => {
  assert.ok(enKeys.length >= 245, `expected at least 245 keys, got ${enKeys.length}`);
  for (const [lang, dict] of Object.entries(DICT)) {
    assert.deepEqual(
      Object.keys(dict).sort(),
      enKeys,
      `dictionary "${lang}" does not match the English key set`
    );
  }
});

test("no dictionary value is empty or just the key itself", () => {
  for (const [lang, dict] of Object.entries(DICT)) {
    for (const [key, value] of Object.entries(dict)) {
      assert.equal(typeof value, "string", `${lang}.${key} is not a string`);
      assert.ok(value.trim().length > 0, `${lang}.${key} is empty`);
      assert.notEqual(value, key, `${lang}.${key} was left untranslated (equals the key)`);
    }
  }
});

test("placeholder variables survive translation", () => {
  // Keys whose English value carries {placeholders} must carry the same
  // set in every language, or the UI would print raw "{...}" text.
  const varsOf = (s) => (s.match(/\{[a-zA-Z]+\}/g) || []).sort();
  for (const key of enKeys) {
    const expected = varsOf(DICT.en[key]);
    if (expected.length === 0) continue;
    for (const [lang, dict] of Object.entries(DICT)) {
      assert.deepEqual(varsOf(dict[key]), expected, `${lang}.${key} lost a placeholder`);
    }
  }
});

test("every language has an Intl locale and intlLocale falls back to en-CA", () => {
  for (const id of LANGUAGE_IDS) {
    assert.ok(INTL_LOCALES[id], `missing Intl locale for ${id}`);
    assert.equal(intlLocale(id), INTL_LOCALES[id]);
  }
  assert.equal(intlLocale("de"), "en-CA");
  assert.equal(intlLocale(undefined), "en-CA");
});
