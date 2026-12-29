// The four apps of GKBJ: a section of the home page, and a page of its own to share.
import { pages } from './addresses.mjs'
import { page, style } from './page.mjs'
import { origin } from './preview.mjs'
import { organization } from './schema.mjs'

const css = style('mission.css')
const apps = lang => {
  const t = (id, en) => lang === 'id' ? id : en
  return [
    ['myGKBJ', 'https://mygkbj.gkbj.org/', 'mygkbj.png', t('Daftarkan pengunjung baru lewat tablet dan lihat pola kehadiran jemaat.', 'Welcome new visitors, check people in and see attendance trends.')],
    ['myPastoral', 'https://mypastoral.gkbj.org/', 'mypastoral.svg', t('Lihat siapa yang perlu dihubungi dan pantau beban kerja tim pastoral.', 'See who needs a follow-up and track the workload of your pastoral team.')],
    ['myLapor', 'https://mylapor.gkbj.org/', 'mylapor.svg', t('Teruskan laporan ke petugas, atur tenggat, dan periksa foto hasil perbaikan.', 'Assign issues, set deadlines and check repairs with before and after photos.')],
    ['myPresenter', pages[lang][0], 'icon-256.png', t('Susun rundown, lalu tayangkan lirik, ayat, dan video ke tiap layar.', 'Prepare the rundown, then show lyrics, Scripture and video on every screen.')]
  ]
}
const list = (lang, rows, level) => `<ul class="apps">${rows.map(([name, url, logo, text]) => `<li><img src="/assets/${logo}" width="56" height="56" alt="" loading="lazy"><div><${level}><a href="${url}">${name}</a></${level}><p>${text}</p></div></li>`).join('')}</ul>`
export { css as missionCss }

export function mission(lang) {
  const t = (id, en) => lang === 'id' ? id : en
  return `<section class="mission wrap" id="misi-digital" aria-labelledby="mission-title">
  <h2 id="mission-title">${t('Tiga aplikasi gratis lain untuk gereja', 'Three more free apps for churches')}</h2>
  <p>${t('GKBJ membagikan aplikasi yang dipakai pelayanannya sendiri sepanjang pekan.', 'GKBJ shares the apps that its own ministry uses through the week.')}</p>
  ${list(lang, apps(lang).slice(0, 3), 'h3')}
</section>`
}

export function missionPage({ lang, download }) {
  const t = (id, en) => lang === 'id' ? id : en, paths = { id: pages.id[1], en: pages.en[1] }
  const title = t('Misi digital GKBJ: Empat aplikasi gratis untuk gereja', 'GKBJ digital mission: Four free apps for churches')
  const description = t('Kenali myGKBJ, myPastoral, myLapor, dan myPresenter. Empat aplikasi gratis untuk menyambut jemaat, mendampingi mereka, menangani laporan, dan menayangkan ibadah.',
    'Meet myGKBJ, myPastoral, myLapor and myPresenter. Four free apps for welcoming visitors, pastoral care, issue tracking and worship presentation.')
  const about = apps(lang).map(([name, url, , text]) => ({ '@type': 'SoftwareApplication', name, url: new URL(url, origin).href, description: text, isAccessibleForFree: true }))
  return page({ lang, download, paths, title, description, css, picture: 'mission', alt: 'myGKBJ, myPastoral, myLapor, myPresenter',
    schema: [organization, { '@type': 'CollectionPage', name: title, url: origin + paths[lang], inLanguage: lang, description, publisher: { '@id': organization['@id'] }, about }],
    main: `<div class="mission wrap">
  <h1>${t('Empat aplikasi gratis untuk gereja', 'Four free apps for churches')}</h1>
  <p class="lead">${t('GKBJ Taman Kencana, sebuah gereja di Jakarta, membagikan aplikasi yang dipakai pelayanannya sendiri sepanjang pekan.', 'GKBJ Taman Kencana, a church in Jakarta, shares the apps that its own ministry uses through the week.')}</p>
  ${list(lang, apps(lang), 'h2')}
</div>` })
}
