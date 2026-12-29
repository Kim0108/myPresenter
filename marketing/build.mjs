// Run "node marketing/build.mjs <preview-directory> [release.json]" then serve the directory at /.
// Every page is complete HTML in both languages, so search, navigation and reading need no script.
import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { comparePages, downloadPages, featurePages, pages, remotePages } from './addresses.mjs'
import { comparePage } from './compare-page.mjs'
import { announce } from './discovery.mjs'
import { readDownloads, renderDownload } from './download.mjs'
import { featureCount } from './features.mjs'
import { renderFeatures } from './features-page.mjs'
import { guidePages } from './guide-page.mjs'
import { homePage } from './home.mjs'
import { missionPage } from './mission.mjs'
import { origin } from './preview.mjs'
import { remotePage } from './remote.mjs'
import { renderTrial } from './trial.mjs'

const source = fileURLToPath(new URL('.', import.meta.url))
const out = resolve(process.argv[2] || join(source, 'dist'))
// Only a paired stable release supplies a public download manifest. Without it the site has no download page.
const downloads = process.argv[3] ? readDownloads(process.argv[3]) : null

function write(path, html) {
  mkdirSync(join(out, path), { recursive: true })
  writeFileSync(join(out, path, 'index.html'), html)
}

cpSync(join(source, 'assets'), join(out, 'assets'), { recursive: true })
cpSync(join(source, '../ui/assets/formats'), join(out, 'assets/formats'), { recursive: true })

// The sources of each page date it in the sitemap. The titles are for llms.txt, which is in English.
const list = []
const reading = []
for (const lang of ['id', 'en']) {
  const site = { lang, download: downloads && downloadPages[lang], version: downloads?.version, downloads }
  const add = (path, html, sources, title, summary) => { write(path, html); list.push({ path, sources: sources.map(name => 'marketing/' + name), title, summary }) }
  add(pages[lang][0], homePage(site), ['home.mjs', 'content.mjs'], 'myPresenter', 'What the app does, from planning the service to the stream, with test results and answers to common questions')
  add(pages[lang][1], missionPage(site), ['mission.mjs'], 'GKBJ digital mission', 'Four free apps for churches')
  add(pages[lang][2], renderTrial(site), ['trial.mjs'], 'Sample service', 'A simulation that runs in the browser without an account')
  if (downloads) {
    add(downloadPages[lang], renderDownload(site), ['download.mjs'], 'Download', 'Installers for Windows and Mac')
    list.at(-1).sources.push('ui/pubspec.yaml')
  }
  add(remotePages[lang], remotePage(site), ['remote.mjs'], 'myPresenter Remote', 'Help and privacy of the speaker remote for Android, iPhone and the browser')
  add(featurePages[lang], renderFeatures(site), ['features.mjs', 'features-page.mjs', 'content.mjs'], 'All features', `${featureCount} features in the order of a service, with the technical details`)
  for (const page of [comparePage(site), ...guidePages(site)]) {
    write(page.path, page.html)
    reading.push({ ...page, sources: [page.source] })
  }
}
// Links and printed codes from before English became the default keep their page. Its canonical link names the new address.
for (const [before, now] of [['en', pages.en[0]], ['en/mission', pages.en[1]], ['en/try', pages.en[2]], ['en/remote', remotePages.en], ['misi', pages.id[1]], ['coba', pages.id[2]],
  ['en/features', featurePages.en], ['fitur', featurePages.id], ...(downloads ? [['en/download', downloadPages.en]] : [])]) {
  mkdirSync(join(out, before), { recursive: true })
  cpSync(join(out, now, 'index.html'), join(out, before, 'index.html'))
}
announce(out, origin, [...list, ...reading], downloads?.version)
