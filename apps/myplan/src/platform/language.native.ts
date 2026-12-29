import type { Texts, Translated } from "@/i18n/languages";

// Every language is in the installed app. A file is read once someone uses it.
const catalogs: Record<Translated, () => Texts> = {
  id: () => require("@/i18n/id.json"),
  es: () => require("@/i18n/es.json"),
  fr: () => require("@/i18n/fr.json"),
  "pt-BR": () => require("@/i18n/pt-BR.json"),
  hi: () => require("@/i18n/hi.json"),
  ko: () => require("@/i18n/ko.json"),
  "zh-Hans": () => require("@/i18n/zh-Hans.json"),
  "zh-Hant": () => require("@/i18n/zh-Hant.json"),
};
export const catalog = (code: Translated): Texts | Promise<Texts> => catalogs[code]();
export function showLanguage(_tag: string) {}
