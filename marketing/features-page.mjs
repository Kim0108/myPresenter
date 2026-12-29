// The page with every feature, /features/ and /id/fitur/. The features come from features.mjs, the figures from charts.mjs.
import { app, featurePages, plan, planStores, remoteStores, repository } from './addresses.mjs'
import { beforeAfter, charts, number, rangeText } from './charts.mjs'
import { formats, methods, specs } from './content.mjs'
import { chapters, featureCount } from './features.mjs'
import { icon } from './icons.mjs'
import { page, shot, style } from './page.mjs'
import { upcoming } from './upcoming.mjs'

const css = style('features.css')
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

const leads = {
  prepare: ['Susun ibadah dari segmen, kartu, dan slide. Satu rundown bisa dipakai untuk semua ibadah hari itu.',
    'Build the service from segments, cards and slides. One rundown can serve every service of the day.'],
  live: ['Bingkai merah sedang tayang, bingkai hijau berikutnya. Tekan Spasi untuk menayangkan yang hijau.',
    'The red frame is on air and the green one comes next. Press Space to put the green one on air.'],
  safety: ['F1 mengosongkan layar dari halaman mana pun. F9 membantu Anda mencari sebab layar hitam atau suara yang hilang.',
    'F1 clears the screens from any page. F9 helps you find the cause of a black screen or missing sound.'],
  screens: ['Ubah lirik sekali saja. Layar jemaat, Stage, dan Broadcast punya tata letak dan ukuran huruf sendiri.',
    'Edit the lyrics once. The Audience, Stage and Broadcast screens each keep their own layout and type size.'],
  songs: ['Tempel lirik. Aplikasi menemukan bait dan refreinnya, lalu membagi baris sesuai layar Anda. Lagunya bisa dalam bahasa apa pun, dengan terjemahan di bawah setiap baris.',
    'Paste the lyrics. The app finds the verses and the chorus and breaks the lines to fit your screens. Songs can be in any language, with a translation under each line.'],
  backgrounds: ['Kartu grafis Anda menggambar 262 latar bergerak secara langsung, dan 150 di antaranya mengikuti kalender gereja. Anda tidak perlu membeli video latar.',
    'Your graphics card draws 262 moving backgrounds live, and 150 of them follow the church year. There are no video loops to buy.'],
  bible: ['Tekan Ctrl+K, ketik kitab dan ayatnya, lalu tayangkan. Nama kitab dikenali dalam 15 bahasa. Bacaan bertanggapan membedakan bagian pemimpin dan jemaat.',
    'Press Ctrl+K, type the book and verse, and put it on air. The search knows the books in 15 languages. Responsive readings tell the leader’s part from the congregation’s.'],
  design: ['Atur tampilan satu kartu, atau simpan sebagai preset untuk semua lagu.', 'Design one card, or save the design as a preset for all songs.'],
  media: ['PowerPoint, PDF, Canva, dan Google Slides menjadi slide. Video bisa diletakkan di antara dua slide.', 'PowerPoint, PDF, Canva and Google Slides become slides. A video can go between two slides.'],
  sound: ['Musik satu segmen terus berjalan saat kartunya berganti.', 'The music of a segment plays on while its cards change.'],
  speakers: ['myPresenter Remote ada di Android, iPhone, dan browser. Pembicara memasukkan kode empat karakter, dan tombol slide muncul di ponselnya saat gilirannya tiba.',
    'myPresenter Remote is on Android, iPhone and in the browser. The speaker enters a code of four characters, and the slide buttons appear on their phone when their turn comes.'],
  plan: ['Susun rundown dari rumah dengan myPlan, juga saat komputer booth mati. Booth menerimanya ketika tersambung.',
    'Build the rundown at home with myPlan, also when the booth computer is off. The booth receives it when it connects.'],
  install: ['Pasang sekali di komputer booth. Pembaruan berikutnya datang lewat aplikasi.', 'Install once on the booth computer. Later updates come through the app.'],
  engine: ['Engine menggambar setiap layar di kartu grafis. Semua angka di bawah berasal dari pengujian kami sendiri, dengan mesin dan tanggalnya.',
    'The engine draws every screen on the graphics card. All figures below come from our own tests, with the machine and the date.']
}
// [height at a width of 1920, Indonesian and English description, the place that a phone shows] of `assets/features/<chapter>-<language>.webp`.
const pictures = {
  prepare: [1147, 'Ruang Edit: seluruh rundown sebagai gambar, dan pratinjau kartu yang dipilih', 'The Edit workspace: the whole rundown in pictures and a preview of the selected card'],
  live: [1147, 'Ruang Live: rundown di kiri, slide lagu di tengah, dan tiga layar dengan slide berikutnya di kanan', 'The Live workspace: the rundown on the left, the slides of a song in the middle, and three screens with the next slide on the right'],
  safety: [933, 'Halaman Darurat dengan enam pilihan masalah', 'The Emergency page with six problems to choose from'],
  screens: [1147, 'Editor tata letak menampilkan slide yang sama di tiga layar', 'The layout editor with the same slide on three screens'],
  songs: [1147, 'Lirik yang ditempel, bagian lagunya, dan pratinjau slide', 'Pasted lyrics, their song sections and a preview of the slides'],
  backgrounds: [1147, 'Pustaka latar, diurutkan menurut kalender gereja', 'The background library, in the order of the church year'],
  bible: [1147, 'Ayat di samping slide khotbah: Yohanes 1:5 sedang tayang, dan slide khotbah siap kembali', 'Verses beside the slides of the sermon: John 1:5 on air, and the slide of the sermon ready to come back'],
  design: [1147, 'Editor tata letak dengan menu untuk menambah teks, gambar, dan bentuk', 'The layout editor with a menu to add text, pictures and shapes'],
  media: [807, 'Panel untuk menyusun slide presentasi dan video', 'The panel that arranges the slides of a presentation and videos'],
  speakers: [1152, 'Tiga ponsel: menunggu giliran, tombol slide muncul, lalu slide berikutnya', 'Three phones: waiting for the turn, the slide buttons, and the next slide'],
  plan: [1080, 'myPlan di laptop dan ponsel dengan rundown yang sama', 'myPlan on a laptop and a phone with the same rundown']
}
const entrances = [['fokus', 'Fokus per huruf', 'Focus by letter'], ['jatuh', 'Huruf berjatuhan', 'Falling letters'], ['sapuan', 'Sapuan cahaya', 'Sweep of light'],
  ['buka', 'Buka dari tengah', 'Open from the center'], ['pantul', 'Pantulan kata', 'Bounce by word'], ['gulir', 'Gulir vertikal', 'Vertical scroll']]
const styles = [['patri', 'Kaca patri', 'Stained glass'], ['emas', 'Garis emas', 'Gold lines'], ['balik', 'Siluet bercahaya', 'Backlit silhouette'], ['kertas', 'Kertas berlapis', 'Layered paper'],
  ['lilin', 'Lautan lilin', 'Sea of candles'], ['cakra', 'Cakrawala', 'Horizon'], ['gravir', 'Gravir garis', 'Line engraving'], ['hujan', 'Hujan cahaya', 'Rain of light'],
  ['lorong', 'Lorong lengkung', 'Arched hall'], ['gerhana', 'Lingkar cahaya', 'Ring of light'], ['kaca', 'Kaca bergaris', 'Ribbed glass'], ['ubin', 'Ubin bergambar', 'Picture tiles'],
  ['gradasi', 'Gradasi', 'Gradient'], ['awan', 'Awan', 'Clouds'], ['air', 'Pantulan air', 'Water reflection'], ['batu', 'Batu terbelah', 'Split stone'], ['titik', 'Titik cahaya', 'Points of light'],
  ['pemandangan', 'Pemandangan garis', 'Line landscape'], ['relief', 'Relief garis', 'Line relief'], ['sketsa', 'Sketsa tangan', 'Hand sketch'], ['satugaris', 'Satu garis', 'One line'],
  ['tanaman', 'Tanaman bertinta', 'Plants in ink'], ['pusaran', 'Langit berputar', 'Whirling sky'], ['arsiran', 'Arsiran silang', 'Cross-hatching']]

function chart(name, lang) {
  const c = charts[name], n = v => number(v, lang, c.unit), width = v => `style="width:${(v / c.max * 100).toFixed(2)}%"`, at = v => `style="left:${(v / c.max * 100).toFixed(2)}%"`
  const pair = r => ['before', 'after'].map(k => `<div class="bar ${k}"><i ${width(r[k])}></i><span><b class="sr">${beforeAfter[k][lang]} </b>${n(r[k])}</span></div>`).join('')
  const range = r => `<div class="range" aria-hidden="true"><i ${width(r.high)}></i>${r.mid ? `<i class="mid" ${width(r.mid)}></i>` : ''}${r.top ? `<u ${at(r.top)}></u>` : ''}${c.limit ? `<s ${at(c.limit[0])}></s>` : ''}</div>
          <small>${rangeText(c, r, lang)}</small>`
  const key = c.kind === 'pair' ? `<p class="key"><span class="before">${beforeAfter.before[lang]}</span><span class="after">${beforeAfter.after[lang]}</span></p>`
    : c.limit ? `<p class="key"><span class="limit">${c.limit[1][lang]} (${n(c.limit[0])})</span></p>` : ''
  return `<figure class="chart"><h3>${c.title[lang]}</h3>${key}
        <dl>${c.rows.map(r => `<div><dt>${r.name[lang]}</dt><dd>${c.kind === 'pair' ? pair(r) : range(r)}</dd></div>`).join('')}</dl>
        <figcaption>${c.source[lang]}</figcaption></figure>`
}

// The work of the engine on three NDI screens before and after December 2026, as [Indonesian, English, before, after, unit].
const optimised = [
  ['Kerja per frame, lirik diam, median', 'Work for one frame, static lyrics, median', 28.9, 2.0, 'ms'],
  ['Kerja per frame, lirik diam, p99', 'Work for one frame, static lyrics, p99', 41.8, 14.8, 'ms'],
  ['Kerja per frame, lirik di atas video, median', 'Work for one frame, lyrics over video, median', 34.2, 11.8, 'ms'],
  ['Kerja per frame, lirik di atas video, p99', 'Work for one frame, lyrics over video, p99', 51.9, 19.9, 'ms'],
  ['GPU (SM), lirik diam', 'GPU (SM), static lyrics', 9.3, 0.8, '%'],
  ['GPU (SM), lirik di atas video', 'GPU (SM), lyrics over video', 10.9, 7.8, '%']
]

export function renderFeatures({ lang, download, version }) {
  const id = lang === 'id', t = (a, b) => id ? a : b, pick = pair => pair[id ? 0 : 1]
  const title = t('Semua fitur myPresenter', 'All myPresenter features')
  const description = t(`${featureCount} fitur untuk operator, pembicara, dan tim teknis: lirik, ayat, latar bergerak, tiga layar, remote pembicara, dan myPlan.`,
    `${featureCount} features for operators, speakers and the technical team: lyrics, Scripture, moving backgrounds, three screens, the speaker’s remote and myPlan.`)
  const count = c => c.sections.reduce((n, [, rows]) => n + rows.length, 0)
  const picture = c => pictures[c.id] ? shot(lang, `/assets/features/${c.id}-${lang}.webp`, pictures[c.id][0], pictures[c.id][id ? 1 : 2], { plain: ['speakers', 'plan'].includes(c.id), eager: c.id === chapters[0].id }) : ''
  const clip = name => `<video src="/assets/features/lyrics-${name}-${lang}.mp4" poster="/assets/features/lyrics-${name}-${lang}.webp" width="640" height="360" muted loop playsinline preload="none" aria-hidden="true"></video>`
  const n = (v, unit) => v.toLocaleString(id ? 'id-ID' : 'en-GB', { minimumFractionDigits: 1 }) + (unit === '%' ? '%' : ' ' + unit)
  const server = t(`Perlu server yang mengenali penggunanya. Server kami melayani gereja kami sendiri, dan <a href="${repository}/tree/main/gateway">kodenya terbuka</a> untuk gereja yang ingin menjalankan server sendiri.`,
    `This needs a server that knows its users. Ours serves our own church, and <a href="${repository}/tree/main/gateway">its code is open</a> for a church that wants to run its own.`)
  const extra = {
    songs: `<h3>${t('Enam dari 22 cara lirik muncul', 'Six of the 22 ways for lyrics to appear')}</h3>
      <ul class="clips">${entrances.map(([name, a, b]) => `<li>${clip(name)}<span>${t(a, b)}</span></li>`).join('')}</ul>
      <button type="button" class="still js-only" data-play="${t('Putar gerakan', 'Play motion')}" data-pause="${t('Jeda gerakan', 'Pause motion')}">${t('Jeda gerakan', 'Pause motion')}</button>`,
    backgrounds: `<h3>${t('24 gaya gambar', '24 styles of drawing')}</h3>
      <ul class="styles">${styles.map(([name, a, b]) => `<li><img src="/assets/features/style-${name}.webp" width="480" height="270" loading="lazy" decoding="async" alt=""><span>${t(a, b)}</span></li>`).join('')}</ul>
      <p>${t('Ganti lapisan, warna, dan cahayanya untuk membuat latar sendiri.', 'Change the layers, colours and light to make your own.')}</p>`,
    plan: `<p>${t(`myPlan ada di <a href="${planStores.android}">Google Play</a>, di <a href="${planStores.ios}">App Store</a>, dan <a href="${plan}">di browser</a>. Admin gereja memberi akses lebih dulu, dan masuknya memakai nomor ponsel Indonesia.`,
      `myPlan is on <a href="${planStores.android}">Google Play</a>, on the <a href="${planStores.ios}">App Store</a> and <a href="${plan}">in the browser</a>. An administrator of the church gives access first, and signing in needs an Indonesian phone number.`)}</p><p class="fine">${server}</p>`,
    speakers: `<p>${t(`Remote ada di <a href="${remoteStores.android}">Google Play</a> dan di <a href="${remoteStores.ios}">App Store</a>, dan terbuka juga di browser ponsel tanpa memasang apa pun.`,
      `Remote is on <a href="${remoteStores.android}">Google Play</a> and on the <a href="${remoteStores.ios}">App Store</a>. It also opens in the browser of a phone, with nothing to install.`)}</p><p class="fine">${server}</p>`,
    install: `<p><a class="button" href="${download || app}">${icon(download ? 'download' : 'launch')} ${download ? t('Unduh gratis', 'Free download') : t('Buka di browser', 'Open in the browser')}</a></p>`,
    engine: `<div class="charts">${Object.keys(charts).map(name => chart(name, lang)).join('')}</div>`
  }
  const chapter = c => `<section class="chapter" id="${c.id}" aria-labelledby="${c.id}-title">
      <h2 id="${c.id}-title">${esc(pick(c.name))}</h2>
      <p class="lead">${leads[c.id][id ? 0 : 1]}</p>
      <div class="show">${picture(c)}${extra[c.id] ?? ''}</div>
      <button type="button" class="button quiet more js-only" aria-expanded="false" aria-controls="${c.id}-list">${t(`Lihat ${count(c)} fitur`, `See ${count(c)} features`)} ${icon('chevron')}</button>
      <div class="lists" id="${c.id}-list" hidden="until-found">${c.sections.map(([name, rows]) => `<div class="group">${c.sections.length > 1 ? `<h3>${esc(pick(name))}</h3>` : ''}
        <dl>${rows.map(r => `<div><dt>${esc(r[id ? 1 : 3])}${upcoming(r[0], version) ? ` <small>${t('Versi berikutnya', 'Next version')}</small>` : ''}</dt><dd>${esc(r[id ? 2 : 4])}</dd></div>`).join('\n        ')}</dl></div>`).join('')}</div>
    </section>`
  const fold = (name, heading, body) => `<details id="${name}"><summary>${icon('chevron')}${heading}</summary><div>${body}</div></details>`
  const technical = `<section class="chapter technical" id="spesifikasi" aria-labelledby="spesifikasi-title">
      <h2 id="spesifikasi-title">${t('Rincian teknis', 'Technical details')}</h2>
      <p class="lead">${t('Format, codec, keluaran, dan jaringan, untuk Anda yang menyiapkan sistemnya.', 'Formats, codecs, outputs and networks, for the person who sets up the system.')}</p>
      <div class="folds">
      ${specs(t).map(([name, , heading, rows]) => fold(name, heading, `<dl>${rows.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>`)).join('\n      ')}
      ${formats(t).map(([name, heading, , text]) => fold(name, `<img src="/assets/formats/${name}.png" width="24" height="24" alt="" loading="lazy">${heading}`, `<p>${text}</p>`)).join('\n      ')}
      ${fold('pengujian', t('Cara kami menguji', 'How we test'), `<dl>${methods(t).map(([name, first, last]) => `<div><dt>${name}</dt><dd>${first}</dd><dd>${last}</dd></div>`).join('')}</dl>
        <h3>${t('Tiga layar NDI, sebelum dan sesudah pengirimannya dipisah', 'Three NDI screens, before and after delivery moved to its own thread')}</h3>
        <table><thead><tr><td></td><th scope="col">${t('Sebelum', 'Before')}</th><th scope="col">${t('Sesudah', 'After')}</th></tr></thead><tbody>${optimised.map(([a, b, from, to, unit]) => `<tr><th scope="row">${t(a, b)}</th><td>${n(from, unit)}</td><td><b>${n(to, unit)}</b></td></tr>`).join('')}</tbody></table>`)}
      </div>
    </section>`
  return page({ lang, download, paths: featurePages, title, description, css, script: 'features.js', preload: [`/assets/features/${chapters[0].id}-${lang}.webp`], picture: 'features/social', alt: 'myPlan, myPresenter, myPresenter Remote',
    main: `<div class="hero wrap">
  <h1>${t('Semua yang bisa dilakukan myPresenter', 'Everything myPresenter does')}</h1>
  <p class="lead">${t(`${featureCount} fitur, urut dari persiapan sampai ibadah selesai. Semuanya gratis.`, `${featureCount} features, in the order of a service. All of them are free.`)}</p>
  <search class="find js-only"><label class="sr" for="find">${t('Cari fitur', 'Search features')}</label>${icon('search')}<input id="find" type="search" placeholder="${t('Cari fitur', 'Search features')}" autocomplete="off" enterkeyhint="search"></search>
</div>
<div class="layout wrap railed">
  <nav class="rail" aria-label="${t('Bab', 'Chapters')}"><ul>${chapters.map(c => `<li><a href="#${c.id}">${esc(pick(c.name))}</a></li>`).join('')}<li><a href="#spesifikasi">${t('Rincian teknis', 'Technical details')}</a></li></ul></nav>
  <div class="chapters">
    <p class="result" role="status" data-one="${t('1 fitur cocok', '1 feature found')}" data-many="${t('{n} fitur cocok', '{n} features found')}" data-none="${t('Tidak ada fitur yang cocok. Coba satu kata saja, misalnya “lirik”.', 'No feature found. Try a single word, such as “lyrics”.')}"></p>
    ${chapters.map(chapter).join('\n    ')}
    ${technical}
  </div>
</div>` })
}
