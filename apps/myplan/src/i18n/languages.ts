/**
 * The languages of the app, each under its own name. `tag` is the one for dates and for the browser.
 * A language stands here only when all its texts are ready. Its file is `<code>.json`, except English: that is the key.
 */
export const languages = [
  { code: "en", tag: "en-GB", name: "English" },
  { code: "id", tag: "id-ID", name: "Bahasa Indonesia" },
  { code: "es", tag: "es", name: "Español" },
  { code: "fr", tag: "fr", name: "Français" },
  { code: "pt-BR", tag: "pt-BR", name: "Português (Brasil)" },
  { code: "hi", tag: "hi-IN", name: "हिन्दी" },
  { code: "ko", tag: "ko", name: "한국어" },
  { code: "zh-Hans", tag: "zh-CN", name: "简体中文" },
  { code: "zh-Hant", tag: "zh-TW", name: "繁體中文" },
] as const;
export type Locale = (typeof languages)[number]["code"];
export type Translated = Exclude<Locale, "en">;
export type Texts = Record<string, string>;

/** The app's language for a saved choice or for the language of a device, such as es-MX or zh-HK. */
export function languageFor(tag: string): Locale {
  const [language] = tag.split("-");
  if (language === "zh") return /-(Hant|TW|HK|MO)\b/i.test(tag) ? "zh-Hant" : "zh-Hans";
  // Android and older browsers can still use the first code of Indonesian.
  if (language === "in") return "id";
  return languages.find(({ code }) => code.split("-")[0] === language)?.code ?? "en";
}
