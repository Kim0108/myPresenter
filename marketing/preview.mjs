// What chat and social apps show for a link to a page: title, text and a picture of 1200 × 630.
import { language, pictureOf, translate } from './languages.mjs'

export const origin = 'https://mypresenter.app'
const attr = s => s.replace(/&(?!\w+;|#)/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

export function preview({ lang, path, title, description, picture = 'social', alt, type = 'website' }) {
  const image = `${origin}/assets/${picture}-${pictureOf(lang)}.jpg`
  alt ??= translate(lang)('Lirik di layar gereja, dengan logo myPresenter', 'Lyrics on the screen of a church, with the myPresenter logo')
  return [['og:type', type], ['og:site_name', 'myPresenter'], ['og:locale', language(lang).social],
    ['og:url', origin + path], ['og:title', title], ['og:description', description],
    ['og:image', image], ['og:image:type', 'image/jpeg'], ['og:image:width', '1200'], ['og:image:height', '630'], ['og:image:alt', alt]]
    .map(([name, value]) => `<meta property="${name}" content="${attr(value)}">`)
    .concat('<meta name="twitter:card" content="summary_large_image">').join('\n  ')
}
