import React, { createContext, useContext } from "react";
import { DICT, LANGUAGES, DEFAULT_LANGUAGE } from "./i18nData.js";

/**
 * Panel localization — React side. The dictionaries and language list
 * live in i18nData.js (pure data, unit-tested for key parity); this file
 * only adds the lookup helpers, the language context and the switcher.
 * See i18nData.js for the language-system rules.
 */

export { LANGUAGES, LANGUAGE_IDS, DEFAULT_LANGUAGE, DICT, INTL_LOCALES, intlLocale } from "./i18nData.js";

/** Look up a string in the given language (falls back to English, then the key). */
export function translate(lang, key, vars) {
  let s = (DICT[lang] && DICT[lang][key]) ?? DICT.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.split(`{${k}}`).join(String(v));
    }
  }
  return s;
}

/** A t() bound to one language: t(key, vars?). */
export const tFor = (lang) => (key, vars) => translate(lang, key, vars);

/** t() with an explicit fallback when the key is not in the dictionary. */
export function labelOr(t, key, fallback) {
  const v = t(key);
  return v === key ? fallback : v;
}

export const LangContext = createContext({
  lang: DEFAULT_LANGUAGE,
  t: tFor(DEFAULT_LANGUAGE),
  setLang: () => {},
});

export const useLang = () => useContext(LangContext);

/** Language <select> used in the sidebar and on the login screen. */
export function LanguageSwitcher({ className }) {
  const { lang, setLang, t } = useLang();
  return (
    <select
      className={className || "lang-select"}
      aria-label={t("language")}
      value={lang}
      onChange={(e) => setLang(e.target.value)}
    >
      {LANGUAGES.map((l) => (
        <option key={l.id} value={l.id}>{l.label}</option>
      ))}
    </select>
  );
}
