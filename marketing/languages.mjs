// The languages of the site. The English text is the key: texts/<code>.json holds what stands in its place.
// A language stands here only when every page below its address is ready in it. The build stops at a missing text.
import { existsSync, readFileSync } from 'node:fs'

// `path` is where its pages stand, `hreflang` is for search engines, `social` for the preview of a link, `format` for dates and numbers.
export const languages = [
  { code: 'en', path: '/', name: 'English', hreflang: 'en', social: 'en_US', format: 'en-GB' },
  { code: 'id', path: '/id/', name: 'Bahasa Indonesia', hreflang: 'id', social: 'id_ID', format: 'id-ID' },
  { code: 'es', path: '/es/', name: 'Español', hreflang: 'es', social: 'es_ES', format: 'es' },
  { code: 'fr', path: '/fr/', name: 'Français', hreflang: 'fr', social: 'fr_FR', format: 'fr' },
  { code: 'pt-BR', path: '/pt/', name: 'Português', hreflang: 'pt', social: 'pt_BR', format: 'pt-BR' },
  { code: 'hi', path: '/hi/', name: 'हिन्दी', hreflang: 'hi', social: 'hi_IN', format: 'hi-IN' },
  { code: 'ko', path: '/ko/', name: '한국어', hreflang: 'ko', social: 'ko_KR', format: 'ko-KR' },
  { code: 'zh-Hans', path: '/zh-hans/', name: '简体中文', hreflang: 'zh-Hans', social: 'zh_CN', format: 'zh-CN' },
  { code: 'zh-Hant', path: '/zh-hant/', name: '繁體中文', hreflang: 'zh-Hant', social: 'zh_TW', format: 'zh-TW' }
]
export const language = code => languages.find(l => l.code === code)
/** Two languages are written in the pages themselves. The others come from their file. */
export const written = ['id', 'en']
const file = code => new URL(`./texts/${code}.json`, import.meta.url)
const texts = Object.fromEntries(languages.filter(l => !written.includes(l.code)).map(({ code }) => [code, existsSync(file(code)) ? JSON.parse(readFileSync(file(code), 'utf8')) : {}]))

/** What the pages asked for and a language does not have: { code: Set of English texts }. */
export const missing = {}
/** The texts that a page used, so an old one does not stay in the files. */
export const used = new Set()
/** t(Indonesian, English) for one language. */
export function translate(lang) {
  if (lang === 'id') return id => id
  if (lang === 'en') return (_, en) => en
  return (_, en) => {
    used.add(en)
    const text = texts[lang][en]
    if (text === undefined) (missing[lang] ??= new Set()).add(en)
    // The English text names the English pages. Where this language has its own page, the link goes there.
    return (text ?? en).replace(/href="\/(compare|download|remote)\//g, `href="${language(lang).path}$1/`)
  }
}
/** Pictures of the app exist with its two own languages. */
export const pictureOf = lang => lang === 'id' ? 'id' : 'en'
/** Stops the build at a missing text, and with every page built also at one that no page uses. */
export function complete(all) {
  const wrong = [...Object.entries(missing).map(([code, list]) => `${code}: ${list.size} missing, such as "${[...list][0].slice(0, 90)}"`),
    ...Object.entries(all ? texts : {}).flatMap(([code, rows]) => { const old = Object.keys(rows).filter(en => !used.has(en)); return old.length ? [`${code}: ${old.length} not in use, such as "${old[0].slice(0, 90)}"`] : [] })]
  if (wrong.length) throw Error('Texts of the site:\n' + wrong.join('\n'))
}
