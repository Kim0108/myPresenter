import i18next from "i18next";
import { useCallback } from "react";
import { initReactI18next, useTranslation } from "react-i18next";
import { catalog, showLanguage } from "@/platform/language";
import { getPref, setPref } from "@/platform/preferences";
import { type Locale, languageFor, languages } from "./languages";

const saved = getPref("language");
const first = languageFor(saved ?? Intl.DateTimeFormat().resolvedOptions().locale);
void i18next.use(initReactI18next).init({
  resources: { en: { translation: {} } },
  fallbackLng: "en",
  lng: "en",
  initAsync: false,
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false },
});
function load(code: Locale) {
  if (code === "en" || i18next.hasResourceBundle(code, "translation")) return;
  const add = (texts: Record<string, string>) => {
    i18next.addResourceBundle(code, "translation", texts);
  };
  const texts = catalog(code);
  return texts instanceof Promise ? texts.then(add) : add(texts);
}
function show(code: Locale) {
  void i18next.changeLanguage(code);
  showLanguage(tagOf(code));
}
const tagOf = (code: string) => languages.find((l) => l.code === code)?.tag ?? "en-GB";
const loading = load(first);
/** The browser fetches the first language, and the first screen waits for it. Phones have it at once. */
export const ready = loading?.then(
  () => show(first),
  // Without a connection the app opens in English, and the next visit tries the chosen language again.
  () => {},
);
if (!ready) show(first);

export const locale = () => tagOf(i18next.language);
export function useLocale() {
  const { i18n } = useTranslation();
  return tagOf(i18n.language);
}
export function useLanguage() {
  const { i18n } = useTranslation();
  return i18n.language as Locale;
}
/** Changes the language once its texts are here, so no screen shows half of one. */
export async function language(value: Locale) {
  await load(value);
  setPref("language", value);
  show(value);
}
export function t(key: string, vars?: Record<string, string | number>): string {
  return String(i18next.t(key, { defaultValue: key, ...vars }));
}
export function useT() {
  // The compiler can memoize a label for the lifetime of its translator.
  // Use react-i18next's language-bound function as the dependency.
  const { t: translate } = useTranslation();
  return useCallback(
    (key: string, vars?: Record<string, string | number>) =>
      String(translate(key, { defaultValue: key, ...vars })),
    [translate],
  );
}

export function duration(value: number | null | undefined) {
  return value == null ? "—" : `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}
