/**
 * Parity tests for the feature-pack strings (app/src/lib/i18nViews.js).
 * Same rules as the main dictionary tests: identical key sets in all
 * eight languages, no empty / untranslated values, placeholders intact.
 * Run with plain node: node --test test/
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { NEW_KEYS } from "../src/lib/i18nViews.js";

const LANGS = ["en", "tr", "es", "fr", "pt", "ar", "ru", "zh"];
const enKeys = Object.keys(NEW_KEYS.en).sort();

test("NEW_KEYS covers exactly the eight panel languages", () => {
  assert.deepEqual(Object.keys(NEW_KEYS).sort(), [...LANGS].sort());
});

test("every language exposes exactly the English key set", () => {
  assert.ok(enKeys.length > 0);
  for (const [lang, dict] of Object.entries(NEW_KEYS)) {
    assert.deepEqual(Object.keys(dict).sort(), enKeys, `"${lang}" key set differs`);
  }
});

test("no value is empty or just the key itself", () => {
  for (const [lang, dict] of Object.entries(NEW_KEYS)) {
    for (const [key, value] of Object.entries(dict)) {
      assert.equal(typeof value, "string", `${lang}.${key} is not a string`);
      assert.ok(value.trim().length > 0, `${lang}.${key} is empty`);
      assert.notEqual(value, key, `${lang}.${key} was left untranslated`);
    }
  }
});

test("placeholder variables survive translation", () => {
  const varsOf = (s) => (s.match(/\{[a-zA-Z]+\}/g) || []).sort();
  for (const key of enKeys) {
    const expected = varsOf(NEW_KEYS.en[key]);
    for (const [lang, dict] of Object.entries(NEW_KEYS)) {
      assert.deepEqual(varsOf(dict[key]), expected, `${lang}.${key} lost a placeholder`);
    }
  }
});
