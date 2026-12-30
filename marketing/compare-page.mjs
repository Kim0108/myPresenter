// The comparison with other church presentation software, /compare/ and /id/perbandingan/.
// Every statement about another product comes from its own site or source code. Read the sources again when you change `checked`.
import { icon } from './icons.mjs'
import { comparePages, demo, featurePages, guideHome, repository } from './addresses.mjs'
import { proof } from './content.mjs'
import { language, pictureOf, translate } from './languages.mjs'
import { get, page, style, trail } from './page.mjs'
import { origin } from './preview.mjs'
import { since } from './upcoming.mjs'

export const checked = '2026-12-24'
const products = ['myPresenter', 'FreeShow', 'OpenLP', 'ProPresenter', 'EasyWorship']
const yes = ['Ya', 'Yes'], no = ['Tidak', 'No'], silent = ['Tidak ada di daftar fiturnya', 'Not in its feature list']
const css = style('reading.css')
// What we do better: [picture from assets/features or '', its height at a width of 1920, Indonesian and English title, Indonesian and English text]
const ahead = [
  ['speakers', 1152, 'myPresenter Remote di Android, iPhone, dan browser', 'myPresenter Remote on Android, iPhone and in the browser',
    'Setiap pembicara mendapat kode 4 karakter dan membukanya di aplikasi atau browser ponsel, tanpa akun. Ponselnya boleh memakai data seluler. Pembicara mengirim slide dari rumah, berlatih dengan catatan pribadi, dan memindahkan slidenya sendiri hanya saat gilirannya. Di keempat aplikasi lain kami tidak menemukan remote yang membatasi pembicara pada slidenya sendiri, dan FreeShow mengharuskan ponsel berada di jaringan booth. Gereja mana pun bisa memakainya lewat server kami.',
    'Each speaker gets a 4-character code and opens it in the app or in the browser of a phone, without an account. The phone can use mobile data. Speakers send their slides from home, rehearse with private notes, and move only their own slides, on their turn. In the other four apps we found no remote that keeps a speaker to their own slides, and FreeShow needs the phone on the network of the booth. Any church can use it through our server.'],
  ['backgrounds', 1147, '262 latar bergerak, 150 untuk tahun gereja', '262 moving backgrounds, 150 of them for the church year',
    'Kartu grafis menggambar latar saat ibadah berlangsung. Tidak ada video yang harus diunduh dan tidak ada sambungan yang terlihat. Warna, cahaya, dan gerak setiap latar bisa diubah. FreeShow membawa 23 efek. EasyWorship memberi pustaka latarnya di paket Premium, mulai $330 per tahun.',
    'The graphics card draws them during the service, so there is no video to download and no visible loop. You can change the colours, light and motion of every one. FreeShow comes with 23 effects. EasyWorship gives its background library with the Premium plan, from $330 a year.'],
  ['ready', 970, 'Masalah ditemukan sebelum jemaat melihatnya', 'Problems found before the church sees them',
    'Kesiapan menggambar setiap slide di rundown dan mengukurnya: baris yang terpotong ke bawah, teks di luar area aman, kontras di atas video, berkas yang hilang, dan ayat yang berbeda dari teks Alkitab. Saat ibadah, F9 mencari penyebab masalah dan menawarkan perbaikannya. Jika mesinnya sendiri berhenti, mesin itu hidup lagi dan menampilkan slide terakhir. Pemeriksaan seperti ini tidak ada di daftar fitur keempat aplikasi lain.',
    'Readiness draws every slide of the rundown and measures it: lines that wrap, text outside the safe area, contrast over a video, missing files, and verses that differ from the Bible text. During the service, F9 looks for the cause of a problem and offers the fix. If the engine itself stops, it starts again and shows the last slide. We found no check like this in the feature lists of the other four apps.'],
  ['plan', 1080, 'Rencana ibadah dari rumah', 'Plan the service from home',
    'myPlan adalah aplikasi kami untuk Android, iPhone, dan browser. Tim menyusun rundown, lagu, ayat, dan berkas walau komputer booth mati, dan booth menerimanya saat tersambung. Masuknya dengan ID dan kode akses booth, tanpa akun.',
    'myPlan is our own app for Android, iPhone and the browser. The team prepares the rundown, songs, verses and files while the booth computer is off, and the booth receives them when it connects. People sign in with the ID and passcode of the booth, without an account.'],
  ['', 0, 'Lirik yang bergerak mengikuti lagu', 'Lyrics that move with the song',
    'Ada 22 cara lirik masuk, per baris, per kata, atau per huruf, dan setiap lagu bisa punya pilihannya sendiri. Refrain yang datang lagi mendapat gerakan yang lebih kuat. Layar siaran bisa memakai gerakan yang berbeda dari layar jemaat.',
    'Lyrics have 22 entrances, by line, word or letter, and each song can have its own. A chorus that comes back gets a stronger one. The stream can use a different entrance from the room.'],
  ['', 0, 'PowerPoint, Canva, Google Slides, dan laptop tamu', 'PowerPoint, Canva, Google Slides and a guest laptop',
    'PowerPoint masuk dengan huruf, catatan, langkah klik, dan transisinya, tanpa Office di komputer booth. Efek yang rumit disederhanakan. Tautan publik Canva atau Google Slides masuk dengan animasinya, lewat Chrome atau Edge. Laptop tamu tampil lewat Chrome atau Edge dengan kode 4 angka, tanpa kabel.',
    'A PowerPoint file comes in with its fonts, notes, click steps and transitions, without Office on the booth computer. Complex effects are simplified. A public link of Canva or Google Slides comes in with its animations, through Chrome or Edge. A guest laptop shows through Chrome or Edge with a 4-digit code and no cable.']
]
// [Indonesian name, English name, then one [Indonesian, English] text for each product]. A cell can also be two texts:
// `now` for a version that has the `feature`, and `soon` for the versions before.
const table = [
  ['Harga', 'Price', ['Gratis, semua fitur', 'Free, with every feature'], ['Gratis', 'Free'], ['Gratis', 'Free'], ['$289 per tahun untuk satu komputer', '$289 a year for each seat'], ['Mulai $210 per tahun, atau mulai $330 untuk Premium, menurut jumlah jemaat', 'From $210 a year, or from $330 for Premium, by attendance']],
  ['Biaya lima tahun', 'Cost of five years', ['$0', '$0'], ['$0', '$0'], ['$0', '$0'], ['$1.445 untuk satu komputer', '$1,445 for each seat'], ['Mulai $1.050', 'From $1,050']],
  ['Remote untuk pembicara', 'Remote for speakers', ['myPresenter Remote di Android, iPhone, dan browser. Tiap pembicara memegang slidenya sendiri, dari jaringan mana pun', 'myPresenter Remote on Android, iPhone and in the browser. Each speaker holds their own slides, from any network'], ['Remote untuk seluruh presentasi dan pengendali slide sederhana, di jaringan booth: browser, Android, dan iOS', 'A remote for the whole presentation and a simple slide controller, on the booth network: browser, Android and iOS'], ['Satu remote untuk seluruh ibadah: browser, Android, dan iOS', 'One remote for the whole service: browser, Android and iOS'], ['Satu aplikasi remote untuk seluruh presentasi', 'One remote app for the whole presentation'], ['Satu aplikasi remote untuk seluruh ibadah: Android dan iOS', 'One remote app for the whole service: Android and iOS']],
  ['Mesin yang menggambar layar', 'The engine that draws the screens', ['Buatan sendiri, di kartu grafis lewat Vulkan, DirectX 12, atau Metal', 'Our own, on the graphics card through Vulkan, DirectX 12 or Metal'], ['Chromium, lewat Electron', 'Chromium, through Electron'], ['Python dengan Qt', 'Python with Qt'], silent, silent],
  ['Latar bergerak bawaan', 'Moving backgrounds included', ['262, digambar langsung oleh kartu grafis dan semuanya bisa diubah', '262, drawn live by the graphics card, and all can be changed'], ['23 efek, dan editor untuk membuat sendiri', '23 effects, and an editor to make your own'], silent, ['1.000 media gratis dari ProContent', '1,000 free media files from ProContent'], ['Lebih dari 52.100 latar dan media, hanya di paket Premium', 'More than 52,100 backgrounds and media, in the Premium plan only']],
  ['Pemeriksaan seluruh rundown sebelum ibadah', 'Check of the whole rundown before the service', ['Ya: teks, kontras, berkas, huruf, dan ayat', 'Yes: text, contrast, files, fonts and verses'], silent, silent, silent, silent],
  ['Menyusun ibadah dari rumah', 'Planning from home', ['myPlan di Android, iPhone, dan browser', 'myPlan on Android, iPhone and in a browser'], ['Lewat Planning Center atau ChurchApps', 'Through Planning Center or ChurchApps'], silent, ['Lewat Planning Center, atau mengedit lewat Cloud', 'Through Planning Center, or editing through its Cloud'], ['Planning, masih beta', 'Planning, in beta']],
  ['Output NDI untuk OBS dan vMix', 'NDI output for OBS and vMix', ['Ya, dengan latar transparan', 'Yes, with transparency'], ['Ya, dengan latar transparan', 'Yes, with transparency'], no, yes, ['Ya, dengan kanal alfa', 'Yes, with an alpha channel']],
  ['Kode sumber', 'Source code', ['Terbuka, GPL-3.0', 'Open, GPL-3.0'], ['Terbuka, GPL-3.0', 'Open, GPL-3.0'], ['Terbuka, GPL-3.0 atau lebih baru', 'Open, GPL-3.0 or later'], ['Tertutup', 'Closed'], ['Tertutup', 'Closed']],
  ['Sistem', 'Runs on', ['Windows, macOS', 'Windows, macOS'], ['Windows, macOS, Linux', 'Windows, macOS, Linux'], ['Windows, macOS, Linux, FreeBSD', 'Windows, macOS, Linux, FreeBSD'], ['Windows, macOS', 'Windows, macOS'], ['Windows, macOS', 'Windows, macOS']],
  ['CCLI SongSelect', 'CCLI SongSelect', ['Salin dan tempel lirik', 'Copy and paste the lyrics'], ['Salin dan tempel lirik. Catatan pemakaian bisa diekspor', 'Copy and paste the lyrics. The usage log can be exported'], ['Impor berkas SongSelect', 'Imports SongSelect files'], ['Impor langsung dan laporan otomatis', 'Direct import and automatic reports'], ['Impor langsung dan laporan otomatis', 'Direct import and automatic reports']],
  ['SDI dan MIDI', 'SDI and MIDI', { feature: 'SDI with key and fill', now: ['Keduanya', 'Both'], soon: ['Keduanya di versi berikutnya', 'Both in the next version'] }, ['Keduanya', 'Both'], silent, ['Keduanya', 'Both'], ['MIDI, dan ATEM dengan key dan fill', 'MIDI, and ATEM with key and fill']],
  ['Pembuat', 'Made by', ['GKBJ Taman Kencana, gereja di Jakarta. Kodenya publik sejak Desember 2026', 'GKBJ Taman Kencana, a church in Jakarta. Its code is public since December 2026'], ['Live Church Solutions, organisasi nirlaba di Amerika. Di GitHub sejak 2021', 'Live Church Solutions, a non-profit in the US. On GitHub since 2021'], ['Komunitas sukarelawan', 'A community of volunteers'], ['Renewed Vision, lebih dari 24 tahun', 'Renewed Vision, for more than 24 years'], ['Softouch Development, lebih dari 25 tahun', 'Softouch Development, for more than 25 years']]
]
const sources = [['FreeShow', 'https://freeshow.app/docs/'], [['kode FreeShow', 'the FreeShow code'], 'https://github.com/ChurchApps/FreeShow'], ['OpenLP', 'https://openlp.org/'], [['kode OpenLP', 'the OpenLP code'], 'https://gitlab.com/openlp/openlp'], ['ProPresenter', 'https://www.renewedvision.com/propresenter/all-features'], ['EasyWorship', 'https://easyworship.com/software/pricing']]

export function comparePage({ lang, download, version }) {
  const t = translate(lang), pick = pair => t(...(pair.feature ? since(pair.feature, version, pair.now, pair.soon) : pair))
  const title = t('Alternatif gratis untuk ProPresenter dan EasyWorship', 'Free alternative to ProPresenter and EasyWorship')
  const heading = t('myPresenter dibandingkan dengan ProPresenter, EasyWorship, FreeShow, dan OpenLP', 'myPresenter vs ProPresenter, EasyWorship, FreeShow and OpenLP')
  const description = t('myPresenter gratis dan open source: mesin buatan sendiri yang berperforma tinggi, 262 latar bergerak, dan remote pembicara di Android dan iPhone. Bandingkan dengan empat aplikasi lain.',
    'myPresenter is free and open source: its own high-performance engine, 262 moving backgrounds and a speaker remote for phones. Compare five apps.')
  const date = new Date(checked).toLocaleDateString(language(lang).format, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  const moves = [
    [t('Pindah dalam satu kali impor', 'Move with one import'), t(`Dari ProPresenter 7 masuk lagu, presentasi, tampilan, dan playlist. Berkas .pro dan .pro6 bisa ditambahkan satu per satu, dan F1 sampai F6 tetap mengosongkan layar. <a href="${guideHome.id}pindah-dari-propresenter/">Lihat apa yang sama dan apa yang berbeda</a>. Lagu dari OpenLP, EasyWorship, FreeShow, OpenSong, OpenLyrics, dan ChordPro juga masuk: <a href="${guideHome.id}impor-lagu-dan-alkitab/">begini caranya</a>.`,
      `From ProPresenter 7 you get your songs, presentations, looks and playlists. You can add single .pro and .pro6 files too, and F1 to F6 still clear the screens. <a href="${guideHome.en}from-propresenter/">See what stays the same and what is different</a>. The songs of OpenLP, EasyWorship, FreeShow, OpenSong, OpenLyrics and ChordPro come in too: <a href="${guideHome.en}import-songs-and-bibles/">see how</a>.`)],
    [t('Lagu dan Alkitab dalam bahasa Anda', 'Songs and Bibles in your language'), t('Lagu dan Alkitab bisa dalam bahasa apa pun, dengan terjemahan di bawah setiap baris. Alkitab Mandarin Union Version tersedia dalam aksara tradisional dan sederhana, dan nama kitab dikenali dalam 15 bahasa. myPlan dan Remote ada dalam sembilan bahasa. Aplikasi di booth dan panduannya dalam bahasa Indonesia dan Inggris, dan seorang relawan sedang menerjemahkan aplikasinya ke bahasa Tionghoa tradisional.',
      'Songs and Bibles can be in any language, with a translation under each line. The Chinese Union Version comes in Traditional and Simplified characters, and the search knows the books of the Bible in 15 languages. myPlan and Remote are in nine languages. The app at the booth and its guide are in English and Indonesian, and a volunteer is translating the app into Traditional Chinese.')],
    [t('Pakai peralatan yang sudah ada', 'Use the equipment you have'), t('Kamera USB, alat capture HDMI, atau sumber NDI bisa menjadi latar lagu. Lirik keluar ke switcher lewat HDMI atau SDI dengan key dan fill. Pedal MIDI, OSC, dan Stream Deck mengganti slide.',
      'A USB camera, an HDMI capture device or an NDI source can be the background of a song. The lyrics go to a switcher over HDMI, or over SDI with key and fill. A MIDI pedal, OSC and Stream Deck change the slides.')],
    [t('Yang belum ada', 'What is not there yet'), t(`Laporan CCLI otomatis dan versi Linux. <a href="${repository}/issues/new/choose">Beri tahu kami</a> apa yang diperlukan booth Anda.`,
      `Automatic CCLI reports and a Linux version. <a href="${repository}/issues/new/choose">Tell us</a> what your booth needs.`)]
  ]
  return { source: 'marketing/compare-page.mjs', path: comparePages[lang], title, summary: description, html: page({ lang, download, paths: comparePages, title: `${title} | myPresenter`, heading: title, description, css, type: 'article',
    schema: [trail(lang, title, comparePages[lang]).schema, { '@type': 'WebPage', name: heading, description, url: origin + comparePages[lang], inLanguage: lang, dateModified: checked, about: { '@id': origin + '/#app' }, publisher: { '@id': origin + '/#gkbj' } }],
    main: `<div class="head wrap"><h1>${heading}</h1>
  <p class="lead">${t('myPresenter memberi gereja Anda semua fitur gratis, di komputer sebanyak yang diperlukan. Lima tahun ProPresenter berharga $1.445 untuk satu komputer, dan lima tahun EasyWorship mulai $1.050.',
    'myPresenter gives your church every feature free, on as many computers as you need. Five years of ProPresenter cost $1,445 for each seat, and five years of EasyWorship start at $1,050.')}</p></div>
<div class="wrap">
  <h2 id="versus">${t('Lima aplikasi berdampingan', 'Five apps side by side')}</h2>
  <p class="choice js-only"><label for="other">${t('Bandingkan myPresenter dengan', 'Compare myPresenter with')}</label>
    <select id="other">${products.slice(1).map((p, i) => `<option value="${i + 3}"${p === 'ProPresenter' ? ' selected' : ''}>${p}</option>`).join('')}</select></p>
  <div class="versus" role="region" aria-labelledby="versus" tabindex="0"><table>
    <thead><tr><td></td>${products.map(p => `<th scope="col">${p}</th>`).join('')}</tr></thead>
    <tbody>${table.map(([id, en, ...cells]) => `<tr><th scope="row">${t(id, en)}</th>${cells.map(c => `<td>${pick(c)}</td>`).join('')}</tr>`).join('\n    ')}</tbody>
  </table></div>
  <script>{ const box = document.querySelector('.versus'), other = document.getElementById('other'); const show = () => { box.dataset.with = other.value }; other.onchange = show; show() }</script>
  <div class="fine sources"><p>${t('Diperiksa pada {date} di situs dan dokumentasi resmi:', 'Checked on {date} on the official sites and documentation:').replace('{date}', date)} ${sources.map(([name, url]) => `<a href="${url}">${Array.isArray(name) ? pick(name) : name}</a>`).join(', ')}. ${t('Harga dalam dolar Amerika untuk pembayaran tahunan.', 'Prices are in US dollars, billed yearly.')} ${t(`Ada yang sudah berubah? <a href="${repository}/issues/new/choose">Beri tahu kami</a>.`, `Has something changed? <a href="${repository}/issues/new/choose">Tell us</a>.`)}</p>
    <p>${t('ProPresenter, EasyWorship, FreeShow, dan OpenLP adalah nama milik pembuatnya masing-masing. myPresenter tidak berafiliasi dengan mereka.', 'ProPresenter, EasyWorship, FreeShow and OpenLP are names of their own makers. myPresenter is not affiliated with them.')}</p></div>
  <section class="ahead" aria-labelledby="ahead"><h2 id="ahead">${t('Yang kami kerjakan lebih baik', 'What we do better')}</h2>
    ${ahead.map(([file, height, idTitle, enTitle, id, en]) => `<div${file ? '' : ' class="words"'}>${file ? `<img src="/assets/features/${file}-${pictureOf(lang)}.webp" width="${file === 'ready' ? 1480 : 1920}" height="${height}" loading="lazy" decoding="async" alt="">` : ''}<div><h3>${t(idTitle, enTitle)}</h3><p>${t(id, en)}</p></div></div>`).join('\n    ')}
  </section>
  <section class="proof" aria-labelledby="proof"><h2 id="proof">${t('Mesin berperforma tinggi, buatan sendiri', 'A high-performance engine of our own')}</h2>
    <p>${t('Mesin myPresenter kami tulis sendiri, dan mesin itu menggambar setiap layar langsung di kartu grafis. Layar yang tidak berubah tidak digambar ulang, dan pengiriman NDI berjalan terpisah supaya penerima yang lambat tidak menahan gambar. FreeShow menggambar layarnya di jendela Chromium lewat Electron. OpenLP ditulis dengan Python dan Qt.',
      'We wrote the myPresenter engine ourselves, and it draws every screen straight on the graphics card. A screen that does not change is not drawn again, and NDI runs apart so that a slow receiver does not hold up a picture. FreeShow draws its screens in Chromium windows through Electron. OpenLP is written in Python with Qt.')}</p>
    <dl class="figures">${proof(t).map(([figure, text]) => `<div><dt>${figure}</dt><dd>${text}</dd></div>`).join('')}</dl>
    <p class="fine">${t(`Uji kami sendiri, Desember 2026. Latar dan uji dua jam memakai NVIDIA Tesla T4 di Linux, dua uji lainnya PC Windows. Dalam uji delapan jam bersama OBS, vMix, dan empat penerima NDI, 99,65% dari 1,7 juta frame tepat waktu. <a href="${featurePages.id}#engine">Lihat hasil uji lainnya</a>. Kami tidak menemukan angka seperti ini di daftar fitur keempat aplikasi lain.`,
      `Our own tests, December 2026. The backgrounds and the two-hour run used an NVIDIA Tesla T4 on Linux, the other two a Windows PC. In an eight-hour run next to OBS, vMix and four NDI receivers, 99.65% of 1.7 million frames were on time. <a href="${featurePages.en}#engine">See more test results</a>. We found no such figures in the feature lists of the other four apps.`)}</p></section>
  <section class="moves" aria-labelledby="moves"><h2 id="moves">${t('Sebelum Anda pindah', 'Before you move')}</h2>
    ${moves.map(([name, text]) => `<div><h3>${name}</h3><p>${text}</p></div>`).join('\n    ')}</section>
  <p class="start">${get(lang, download)} <a class="button quiet" href="${demo}">${icon('globe')} ${t('Coba di browser', 'Try it in the browser')}</a></p>
</div>` }) }
}
