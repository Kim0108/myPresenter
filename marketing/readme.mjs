// Writes what the README shows from the site's own data, in English:
//   node marketing/readme.mjs     docs/readme/charts/*.svg, docs/FEATURES.md, the download buttons and those of the browser and the stores
// It prints the buttons for the text of the GitHub release.
import fs from 'node:fs'
import path from 'node:path'
import { apps } from './addresses.mjs'
import { architecture } from './architecture.mjs'
import { charts, svg, themes } from './charts.mjs'
import { chapters, featureCount } from './features.mjs'
import { icon } from './icons.mjs'
import { released, upcoming } from './upcoming.mjs'

const docs = path.join(import.meta.dirname, '../docs'), out = path.join(docs, 'readme/charts')
fs.mkdirSync(out, { recursive: true })
for (const theme in themes) {
  fs.writeFileSync(path.join(out, `architecture-${theme}.svg`), architecture('en', theme))
  for (const name in charts) fs.writeFileSync(path.join(out, `${name}-${theme}.svg`), svg(name, 'en', theme))
}

const lines = ['# Everything myPresenter does', '',
  `${featureCount} features in ${chapters.length} chapters, in the order of the work: prepare, run, stay safe, then the content, the people and the engine. This page is written by \`node marketing/readme.mjs\` from \`marketing/features.mjs\`.`, '',
  chapters.map(c => `[${c.name[1]}](#${c.name[1].toLowerCase().replace(/[^a-z0-9 -]/g, '').replaceAll(' ', '-')})`).join(' · '), '']
for (const c of chapters) {
  lines.push(`## ${c.name[1]}`, '')
  for (const [name, rows] of c.sections) {
    if (c.sections.length > 1) lines.push(`### ${name[1]}`, '')
    lines.push(...rows.map(r => `- **${r[3]}.** ${r[4]}${upcoming(r[0]) ? ' *(In the next version.)*' : ''}`), '')
  }
}
fs.writeFileSync(path.join(docs, 'FEATURES.md'), lines.join('\n'))

// One button for each system, with its own margin, because GitHub allows no spacing. Windows gets the installer of the release page. The Mac package is only on our site.
const systems = [
  ['windows', 'Windows', 'Windows 10 or 11', 'windows', `https://github.com/blackshrub/myPresenter/releases/download/v${released}/myPresenter-${released}-Windows-x64.exe`],
  ['mac', 'Mac', 'macOS 13 or later', 'apple', `https://mypresenter.app/download/myPresenter-${released}-macOS-Universal.pkg`]
]
for (const [file, name, needs, picture] of systems) {
  fs.writeFileSync(path.join(docs, `readme/download-${file}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -6 296 76" width="296" height="76" role="img" aria-label="Download for ${name}, ${needs}" font-family="-apple-system,'Segoe UI','Noto Sans',Helvetica,Arial,sans-serif" fill="#fff"><rect width="284" height="64" rx="12" fill="#4a61b8"/>${
    icon(picture).replace(/<svg[^>]*>/, '<svg x="20" y="17" width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" color="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">')
  }<text x="66" y="29" font-size="17" font-weight="600">Download for ${name}</text><text x="66" y="48" font-size="13" fill="#e3e8fa">${needs}</text></svg>\n`)
}
const buttons = pictures => '<p align="center">\n' + systems.map(([file, name, needs, , url]) =>
  `  <a href="${url}"><img src="${pictures}docs/readme/download-${file}.svg" alt="Download for ${name}, ${needs}" width="296" height="76"></a>`).join('\n') + '\n</p>'
// The other apps: the address in the browser in the colour of the download, and the two stores in a grey that fits the light and the dark page of GitHub.
const work = { myPresenter: 'Run the booth from another computer', myPlan: 'Build the rundown before Sunday', 'myPresenter Remote': 'Speakers move their own slides' }
const small = (file, text, picture, width, colour) => {
  fs.writeFileSync(path.join(docs, `readme/${file}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ${width + 8} 52" width="${width + 8}" height="52" role="img" aria-label="${text}" font-family="-apple-system,'Segoe UI','Noto Sans',Helvetica,Arial,sans-serif" fill="#fff"><rect width="${width}" height="44" rx="10" fill="${colour}"/>${
    icon(picture).replace(/<svg[^>]*>/, '<svg x="15" y="12" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" color="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">')
  }<text x="45" y="27.5" font-size="15" font-weight="600">${text}</text></svg>\n`)
  return { file, text, width: width + 8 }
}
const stores = [['android', small('google-play', 'Google Play', 'googleplay', 150, '#444c5c')], ['ios', small('app-store', 'App Store', 'apple', 138, '#444c5c')]]
const ways = a => [['web', small(`open-${new URL(a.web).host.split('.')[0]}`, `Open ${new URL(a.web).host}`, 'globe', 292, '#4a61b8')], ...stores].filter(([key]) => a[key])
  .map(([key, { file, text, width }]) => `<a href="${a[key]}"><img src="docs/readme/${file}.svg" alt="${a.name}: ${text}" width="${width}" height="52"></a>`).join('')
// Four facts below the picture: one image each, so a phone shows them two by two.
const facts = [['$0', ['for every feature,', 'on every computer']], ['262', ['moving backgrounds,', 'drawn live']], ['1,000', ['languages with a', 'free Bible']], ['0', ['frames skipped in', '1,551 slide changes']]].map(([number, words], i) => {
  for (const [theme, ink, dim] of [['light', '#1f2328', '#59636e'], ['dark', '#f0f6fc', '#9198a1']]) fs.writeFileSync(path.join(docs, `readme/fact-${i + 1}-${theme}.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 172 96" width="172" height="96" role="img" aria-label="${number} ${words.join(' ')}" font-family="-apple-system,'Segoe UI','Noto Sans',Helvetica,Arial,sans-serif" text-anchor="middle"><text x="86" y="42" font-size="34" font-weight="700" fill="${ink}">${number}</text><text x="86" y="66" font-size="14" fill="${dim}">${words[0]}</text><text x="86" y="84" font-size="14" fill="${dim}">${words[1]}</text></svg>\n`)
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/fact-${i + 1}-dark.svg"><img src="docs/readme/fact-${i + 1}-light.svg" alt="${number} ${words.join(' ')}" width="172" height="96"></picture>`
})
const count = `**[See all ${featureCount} features with pictures](https://mypresenter.app/features/)**, or read [the plain list](docs/FEATURES.md).`
const all = apps.map(a => `<p align="center">\n  <b>${a.name}</b><br>${work[a.name]}<br>\n  ${ways(a)}\n</p>`).join('\n')
const one = name => `<p>\n  ${ways(apps.find(a => a.name === name))}\n</p>`
const readme = path.join(docs, '../README.md'), fill = (text, name, inner) => {
  const block = new RegExp(`(<!-- ${name} -->\\n)[^]*?(<!-- /${name} -->)`)
  if (!block.test(text)) throw Error(`The README has no place for ${name}`)
  return text.replace(block, (_, start, end) => start + inner + '\n' + end)
}
const places = { facts: `<p align="center">\n  ${facts.join('\n  ')}\n</p>`, count, download: buttons(''), apps: all, myplan: one('myPlan'), remote: one('myPresenter Remote'), desktop: buttons('').replace(' align="center"', '') }
fs.writeFileSync(readme, Object.entries(places).reduce((text, [name, inner]) => fill(text, name, inner), fs.readFileSync(readme, 'utf8')))
console.log(buttons('https://raw.githubusercontent.com/blackshrub/myPresenter/main/'))
