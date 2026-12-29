import type { Texts, Translated } from "@/i18n/languages";

// The browser loads the one language that is in use, never all of them.
const catalogs: Record<Translated, () => Promise<{ default: Texts }>> = {
  id: () => import("@/i18n/id.json"),
  es: () => import("@/i18n/es.json"),
  fr: () => import("@/i18n/fr.json"),
  "pt-BR": () => import("@/i18n/pt-BR.json"),
  hi: () => import("@/i18n/hi.json"),
  ko: () => import("@/i18n/ko.json"),
  "zh-Hans": () => import("@/i18n/zh-Hans.json"),
  "zh-Hant": () => import("@/i18n/zh-Hant.json"),
};
export const catalog = (code: Translated): Texts | Promise<Texts> =>
  catalogs[code]().then((file) => file.default);
/** Screen readers use this for their voice, and the browser for the right shapes of Chinese characters. */
export function showLanguage(tag: string) {
  document.documentElement.lang = tag;
}
