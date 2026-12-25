"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

const { cleanTranslateRequest, MAX_TEXTS, MAX_CHARS } = require("../lib/translate");

test("cleanTranslateRequest: accepts a valid request", () => {
  const r = cleanTranslateRequest({ texts: ["Hello", "Good morning"], targetLang: "tr" });
  assert.deepEqual(r, { texts: ["Hello", "Good morning"], targetLang: "tr" });
});

test("cleanTranslateRequest: accepts every panel language", () => {
  for (const targetLang of ["en", "tr", "es", "fr", "pt", "ar", "ru", "zh"]) {
    const r = cleanTranslateRequest({ texts: ["x"], targetLang });
    assert.equal(r.error, undefined, `expected ${targetLang} to be accepted`);
    assert.equal(r.targetLang, targetLang);
  }
});

test("cleanTranslateRequest: rejects bad target languages", () => {
  assert.equal(cleanTranslateRequest({ texts: ["x"], targetLang: "de" }).error, "invalid_target_lang");
  assert.equal(cleanTranslateRequest({ texts: ["x"], targetLang: "EN" }).error, "invalid_target_lang");
  assert.equal(cleanTranslateRequest({ texts: ["x"] }).error, "invalid_target_lang");
});

test("cleanTranslateRequest: rejects missing / empty / non-array texts", () => {
  assert.equal(cleanTranslateRequest({ targetLang: "en" }).error, "texts_required");
  assert.equal(cleanTranslateRequest({ texts: [], targetLang: "en" }).error, "texts_required");
  assert.equal(cleanTranslateRequest({ texts: "hello", targetLang: "en" }).error, "texts_required");
});

test("cleanTranslateRequest: enforces the caps", () => {
  const many = Array.from({ length: MAX_TEXTS + 1 }, () => "x");
  assert.equal(cleanTranslateRequest({ texts: many, targetLang: "en" }).error, "too_many_texts");
  const atCap = Array.from({ length: MAX_TEXTS }, () => "x");
  assert.equal(cleanTranslateRequest({ texts: atCap, targetLang: "en" }).error, undefined);
  assert.equal(
    cleanTranslateRequest({ texts: ["x".repeat(MAX_CHARS + 1)], targetLang: "en" }).error,
    "text_too_long"
  );
  assert.equal(
    cleanTranslateRequest({ texts: ["x".repeat(MAX_CHARS)], targetLang: "en" }).error,
    undefined
  );
});

test("cleanTranslateRequest: rejects non-string entries and junk bodies", () => {
  assert.equal(cleanTranslateRequest({ texts: ["ok", 42], targetLang: "en" }).error, "invalid_text");
  assert.equal(cleanTranslateRequest(null).error, "invalid_body");
  assert.equal(cleanTranslateRequest("nope").error, "invalid_body");
});
