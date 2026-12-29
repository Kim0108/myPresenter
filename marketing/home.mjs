// The home page. It reads like the rundown of a week: planning, preparing, the service, the stream, and what comes after.
import { app, comparePages, demo, featurePages, guideHome, pages, repository } from './addresses.mjs'
import { icon } from './icons.mjs'
import { formats, questions } from './content.mjs'
import { featureCount } from './features.mjs'
import { mission, missionCss } from './mission.mjs'
import { origin } from './preview.mjs'
import { page, shot, style, ways } from './page.mjs'
import { appSchema, faqSchema, organization } from './schema.mjs'

const css = style('home.css') + missionCss
// The song of the opening, in the words of the sample service in the app.
const song = {
  id: [['Bait 1', 'Dalam setiap langkahku', 'kasih-Mu menyertai'], ['Bait 1', 'Saat jalanku gelap', 'Kau menuntun aku'], ['Refrein', 'Kau terang hidupku', 'teguh janji-Mu'], ['Refrein', 'Selamanya kupercaya', 'pada kasih-Mu']],
  en: [['Verse 1', 'In every step I take', 'Your love goes with me'], ['Verse 1', 'And when the path grows dark', 'You lead the way'], ['Chorus', 'You are my light, O Lord', 'Your word stands sure'], ['Chorus', 'Forever I will trust', 'in Your love']]
}

function opening(lang, download) {
  const t = (id, en) => lang === 'id' ? id : en, slides = song[lang], words = ([, a, b]) => `<span>${a}</span><span>${b}</span>`
  const screen = (id, name, text, inner, more = '') => `<div class="${id}"><div class="screen">${inner}</div><div class="under"><p><b>${name}</b> ${text}</p>${more}</div></div>`
  return `<section class="opening wrap" aria-labelledby="title">
  <div class="say">
    <h1 id="title">${t('Visual ibadah yang sinematik di semua layar, cukup satu tombol', 'Cinematic worship visuals on every screen, with one press')}</h1>
    <div>
      <p class="lead">${t('myPresenter menayangkan lirik, ayat Alkitab, slide khotbah, dan video di gereja Anda. Aplikasinya gratis untuk Windows dan Mac.',
        'myPresenter shows lyrics, Bible verses, sermon slides and video in your church. It is free for Windows and Mac.')}</p>
      <p class="start"><a class="button" href="${download || app}">${icon(download ? 'download' : 'launch')} ${download ? t('Unduh gratis', 'Free download') : t('Buka di browser', 'Open in the browser')}</a>
        <span>${t(`Atau <a href="${demo}">coba aplikasinya</a> di browser dengan contoh ibadah, tanpa akun.`, `Or <a href="${demo}">try the app</a> in your browser with a sample service, without an account.`)}</span></p>
    </div>
  </div>
  <figure class="screens" aria-label="${t('Contoh: satu lagu di tiga layar', 'Example: one song on three screens')}">
    <div class="wall">
      ${screen('audience', t('Layar jemaat', 'Audience'), t('Jemaat melihat lirik di atas latar yang bergerak.', 'The room sees the words over a moving background.'),
        `<video poster="/assets/opening/hills.webp" width="1280" height="720" muted loop playsinline preload="none" aria-hidden="true"><source src="/assets/opening/hills.mp4" type="video/mp4"></video><p class="words">${words(slides[0])}</p>
        <button type="button" class="still js-only" aria-label="${t('Jeda gerakan', 'Pause motion')}" data-play="${t('Putar gerakan', 'Play motion')}">${icon('pause')}${icon('play')}</button>`,
        `<button type="button" class="button js-only" id="press" data-again="${t('Ulangi lagu', 'Start again')}"><span>${t('Slide berikutnya', 'Next slide')}</span> <kbd>${t('Spasi', 'Space')}</kbd></button>`)}
      ${screen('stage', 'Stage', t('Pemusik melihat baris ini dan baris berikutnya.', 'The musicians see this line and the next.'),
        `<time>10:04</time><p class="words">${words(slides[0])}</p><p class="words then">${words(slides[1])}</p>`)}
      ${screen('broadcast', 'Broadcast', t('Untuk OBS atau vMix, di atas kamera.', 'For OBS or vMix, over the camera.'),
        `<img src="/assets/broadcast.webp" width="1818" height="865" alt=""><p class="words">${words(slides[0])}</p>`)}
    </div>
    <div class="deck">
      <ol>${slides.map((s, i) => `<li><button type="button" class="${i === 0 ? 'on' : i === 1 ? 'next' : ''}" aria-label="${s[1]} ${s[2]}"><span class="thumb"><span class="words">${words(s)}</span></span><span class="tag"><span>${i + 1} · ${s[0]}</span><b class="is-on">Live</b><b class="is-next">${t('Berikut', 'Next')}</b></span></button></li>`).join('')}</ol>
      <p class="fine">${t('Bingkai merah sedang tayang. Bingkai hijau tampil berikutnya.', 'The red frame is on air. The green frame comes next.')}</p>
    </div>
    <p class="sr" role="status"></p>
  </figure>
</section>`
}

export function homePage({ lang, download, version }) {
  const t = (id, en) => lang === 'id' ? id : en, guide = guideHome[lang], features = featurePages[lang]
  const picture = (name, height, id, en, more) => shot(lang, `/assets/features/${name}-${lang}.webp`, height, t(id, en), more)
  const clip = name => `<video src="/assets/features/lyrics-${name}-${lang}.mp4" poster="/assets/features/lyrics-${name}-${lang}.webp" width="640" height="360" muted loop playsinline preload="none" aria-hidden="true"></video>`
  const faq = questions(t, { guide, repository })
  // [id, time, name in the rail, heading, body]
  const parts = [
    ['myplan', t('Rabu', 'Wednesday'), t('Rencana', 'Plan'), t('Hari Rabu, rundown ibadah mulai diisi', 'On Wednesday, the rundown fills up'), `
      <p>${t('Di ruang Edit, lagu, bacaan, video, dan slide pembicara masuk ke satu rundown sesuai urutan ibadah.',
        'In the Edit screen, songs, readings, videos and the slides of the speaker go into one rundown, in the order of the service.')}</p>
      <p>${t(`Tim di gereja kami mengisinya dari rumah lewat myPlan, juga saat komputer booth mati. myPlan memerlukan server, dan server kami hanya untuk gereja kami. <a href="${repository}/tree/main/gateway">Kodenya terbuka</a>, jadi gereja Anda bisa menjalankan server sendiri.`,
        `The team at our church fills it from home in myPlan, also while the booth computer is off. myPlan needs a server, and ours is only for our church. <a href="${repository}/tree/main/gateway">Its code is open</a>, so your church can run its own.`)}</p>
      ${picture('plan', 1080, 'myPlan di laptop dan ponsel dengan rundown yang sama', 'myPlan on a laptop and a phone with the same rundown', { plain: true })}
      ${ways(lang, 'myPlan')}`],
    ['songs', t('Sabtu', 'Saturday'), t('Lagu dan slide', 'Songs and slides'), t('Hari Sabtu, lirik yang ditempel langsung menjadi slide', 'On Saturday, pasted lyrics turn into slides'), `
      <p>${t('Aplikasi menemukan bait dan refreinnya, lalu memotong baris sesuai layar Anda. Setiap slide terlihat sebelum disimpan.', 'The app finds the verses and the chorus, and breaks the lines where they fit your screens. You see every slide before you save.')}</p>
      ${picture('songs', 1147, 'Lirik yang ditempel, bagian lagunya, dan pratinjau slide', 'Pasted lyrics, their song sections and a preview of the slides')}
      <p>${t(`Lagu dan Alkitab bisa dalam bahasa apa pun, dengan terjemahan di bawah setiap baris. Lagu yang sudah Anda punya di ProPresenter, EasyWorship, OpenLP, atau FreeShow <a href="${guide}impor-lagu-dan-alkitab/">bisa dipindahkan</a>.`,
        `Songs and Bibles can be in any language, with a translation under each line. The songs that you already have in ProPresenter, EasyWorship, OpenLP or FreeShow <a href="${guide}import-songs-and-bibles/">come along</a>.`)}</p>
      <ul class="formats" aria-label="${t('Materi yang bisa dijadikan slide', 'Files that become slides')}">${formats(t).map(([id, name]) => `<li><a href="${features}#${id}"><img src="/assets/formats/${id}.png" width="28" height="28" alt="" loading="lazy">${name}</a></li>`).join('')}</ul>`],
    ['readiness', t('09.30', '9:30'), t('Kesiapan', 'Readiness'), t('Setengah jam sebelumnya, masalah sudah ketahuan', 'Half an hour before, you know what is wrong'), `
      <p>${t('Kesiapan menggambar setiap slide di rundown dan mengukurnya. Anda melihat baris yang terpotong ke bawah, teks yang sulit dibaca di atas video, berkas yang hilang, dan ayat yang berbeda dari teks Alkitab.',
        'Readiness draws every slide of the rundown and measures it. You see lines that wrap, words that are hard to read over a video, missing files, and verses that differ from the Bible text.')}</p>
      ${picture('ready', 970, 'Kesiapan dengan daftar temuan di rundown', 'Readiness with the list of what it found in the rundown', { width: 1480 })}
      <p>${t('ProPresenter, EasyWorship, FreeShow, dan OpenLP tidak mencantumkan pemeriksaan seperti ini di daftar fiturnya.', 'ProPresenter, EasyWorship, FreeShow and OpenLP list no check like this among their features.')}</p>`],
    ['live', t('10.00', '10:00'), t('Pujian', 'Worship'), t('Jam sepuluh, seluruh ibadah berjalan dari satu layar', 'At ten, the whole service runs from one screen'), `
      <p>${t('Tekan Spasi, dan slide berbingkai hijau tampil di semua layar. Kalau pemusik mengulang refrein, klik saja refreinnya.', 'Press Space, and the slide in the green frame goes to every screen. When the band repeats the chorus, click the chorus.')}</p>
      ${picture('live', 1147, 'Ruang Live: rundown di kiri, slide lagu di tengah, dan tiga layar dengan slide berikutnya di kanan', 'The Live workspace: the rundown on the left, the slides of a song in the middle, and three screens with the next slide on the right')}
      <p>${t('Operator kedua bisa ikut dari Chrome atau Edge di komputer lain, dengan ID dan kode akses booth Anda.', 'A second operator can join from Chrome or Edge on another computer, with the ID and passcode of your booth.')}</p>
      ${ways(lang, 'myPresenter')}
      <h3>${t('262 latar bergerak, digambar saat Anda bernyanyi', '262 moving backgrounds, drawn while you sing')}</h3>
      <p>${t('Kartu grafis Anda menggambarnya langsung, jadi tidak ada video latar yang harus dibeli. 150 di antaranya mengikuti tahun gereja, dari Adven sampai Kristus Raja.', 'Your graphics card draws them live, so there are no video loops to buy. 150 of them follow the church year, from Advent to Christ the King.')}</p>
      ${shot(lang, '/assets/features/wall.webp', 724, t('Dua puluh latar: kaca patri, kertas, pola garis emas, lilin, bintang, mahkota, bunga bakung, dan merpati', 'Twenty of the backgrounds: stained glass, paper, gold line patterns, candles, stars, crowns, lilies and a dove'), { width: 1600, plain: true })}
      <h3>${t('Lirik yang bergerak bersama lagunya', 'Lyrics that move with the song')}</h3>
      <p>${t('Ada 22 cara lirik muncul. Aplikasi memilih yang cocok dengan lagunya, dan refrein yang datang lagi mendapat gerakan yang lebih kuat.', 'There are 22 ways for lyrics to appear. The app picks one that fits the song, and a chorus that comes back gets a stronger one.')}</p>
      <div class="clips">${['fokus', 'sapuan', 'jatuh'].map(clip).join('')}</div>`],
    ['remote', t('10.40', '10:40'), t('Khotbah', 'Sermon'), t('Saat khotbah, pembicara memindahkan slidenya sendiri', 'During the sermon, speakers move their own slides'), `
      <p>${t('Pembicara memasukkan kode empat karakter di ponselnya, di aplikasi atau browser, tanpa akun. Tombol slide muncul saat gilirannya tiba dan hanya untuk slidenya sendiri.', 'The speaker enters a code of four characters on their phone, in the app or the browser, without an account. The slide buttons appear when their turn comes, and only for their own slides.')}</p>
      ${picture('speakers', 1152, 'Tiga ponsel: menunggu giliran, tombol slide muncul, lalu slide berikutnya', 'Three phones: waiting for the turn, the slide buttons, and the next slide', { plain: true })}
      ${ways(lang, 'myPresenter Remote')}
      <p>${t('Pembicara mengutip ayat di luar catatan? Tekan <kbd>Ctrl</kbd> <kbd>K</kbd>, ketik “yoh 1 5”, lalu tayangkan. Sesudahnya khotbah kembali ke slide yang sama.', 'The speaker quotes a verse that is not in the notes? Press <kbd>Ctrl</kbd> <kbd>K</kbd>, type “john 1 5” and put it on air. After that, the sermon comes back at the same slide.')}</p>
      <p class="fine">${t('Remote memakai server yang sama dengan myPlan, jadi gereja lain perlu menjalankan servernya sendiri.', 'Remote uses the same server as myPlan, so another church has to run its own.')}</p>`],
    ['siaran', t('Di rumah', 'At home'), t('Siaran', 'Stream'), t('Di rumah, lirik tampil di atas gambar kamera', 'At home, the words sit over the camera'), `
      <p>${t(`myPresenter mengirim lirik dengan latar transparan lewat NDI. OBS atau vMix meletakkannya di atas gambar kamera, lalu menyiarkannya. <a href="${guide}lirik-di-obs-dan-vmix/">Ikuti langkahnya di panduan</a>.`,
        `myPresenter sends the lyrics over NDI with a transparent background. OBS or vMix puts them over the camera picture and streams the result. <a href="${guide}lyrics-in-obs-and-vmix/">Follow the steps in the guide</a>.`)}</p>
      <div class="over" role="img" aria-label="${t('Lirik dua bahasa di bagian bawah gambar kamera', 'Lyrics in two languages in the lower part of a camera picture')}"><img src="/assets/broadcast.webp" width="1818" height="865" alt="" loading="lazy" decoding="async"><p><b>${song[lang][2][1]}</b><span>${song[lang === 'id' ? 'en' : 'id'][2][1]}</span></p></div>
      <p>${t('Memakai switcher video? Lirik keluar juga lewat HDMI, atau lewat SDI dengan key dan fill.', 'Do you use a video switcher? The lyrics also go out over HDMI, or over SDI with key and fill.')}</p>`],
    ['trouble', 'F9', t('Kalau ada gangguan', 'If something fails'), t('Kalau ada gangguan, layar tetap menyala', 'When something fails, the screens stay on'), `
      <p>${t('Jendela operator boleh berhenti mendadak: tayangan jalan terus, dan dalam uji kami jendelanya kembali setelah 3,3 detik. Kalau mesinnya sendiri yang berhenti, gambar terakhir tetap di layar sampai mesin menyala lagi dan memasang slidenya kembali.',
        'The operator window can stop at a bad moment: the show goes on, and in our test the window was back after 3.3 seconds. If the engine itself stops, the last picture stays on the screens until it has started again and put the slide back.')}</p>
      ${picture('safety', 933, 'Halaman Darurat dengan enam pilihan masalah', 'The Emergency page with six problems to choose from')}
      <p>${t('Tekan <kbd>F9</kbd> dan pilih yang Anda lihat, misalnya layar hitam atau tidak ada suara. Aplikasi mencari sebabnya dan menawarkan perbaikan. <kbd>F1</kbd> mengosongkan semua layar dari halaman mana pun.',
        'Press <kbd>F9</kbd> and choose what you see, such as a black screen or no sound. The app looks for the cause and offers the fix. <kbd>F1</kbd> clears every screen, from any page.')}</p>
      <h3 id="performa">${t('Mesinnya buatan kami sendiri, dan sudah diuji berjam-jam', 'The engine is our own, and we tested it for hours')}</h3>
      <p>${t(`Dalam 1.551 pergantian slide pada 60 fps di PC Windows, tidak ada satu frame pun yang terlewat. Di komputer booth, mesin ini berjalan delapan jam bersama OBS, vMix, dan empat penerima NDI, dan 99,65% framenya tepat waktu. <a href="${features}#engine">Semua hasil dan cara mengujinya</a>.`,
        `In 1,551 slide changes at 60 fps on a Windows PC it skipped no frame. On a booth computer it ran for eight hours next to OBS, vMix and four NDI receivers, with 99.65% of the frames on time. <a href="${features}#engine">All results and how we tested</a>.`)}</p>`],
    ['open-source', t('Sesudahnya', 'Afterwards'), t('Biaya', 'Price'), t('Tidak ada tagihan sesudah ibadah', 'No bill comes after the service'), `
      <p>${t(`myPresenter gratis dengan semua fiturnya, di komputer sebanyak yang Anda perlukan. Lima tahun ProPresenter berharga $1.445 untuk satu komputer, dan lima tahun EasyWorship mulai $1.050. <a href="${comparePages.id}">Bandingkan lima aplikasi</a>.`,
        `myPresenter is free with every feature, on as many computers as you need. Five years of ProPresenter cost $1,445 for each seat, and five years of EasyWorship start at $1,050. <a href="${comparePages.en}">Compare five apps</a>.`)}</p>
      <p>${t(`GKBJ Taman Kencana, sebuah gereja di Jakarta, membuatnya untuk ibadahnya sendiri. <a href="${repository}">Kode sumbernya ada di GitHub</a> dengan lisensi <span class="nb">GPL-3.0</span>, dan bantuan Anda diterima: laporkan yang mengganggu di booth, terjemahkan aplikasinya, atau kirim perbaikan.`,
        `GKBJ Taman Kencana, a church in Jakarta, makes it for its own services. <a href="${repository}">The source code is on GitHub</a> under the <span class="nb">GPL-3.0</span> licence, and your help is welcome: tell us what got in the way at your booth, translate the app or send a fix.`)}</p>
      <p><a class="button" href="${download || app}">${icon(download ? 'download' : 'launch')} ${download ? t('Unduh gratis', 'Free download') : t('Buka di browser', 'Open in the browser')}</a></p>`],
    ['panduan', '', t('Pertanyaan', 'Questions'), t('Sebelum Anda memasangnya', 'Before you install it'), `
      <dl class="questions">${faq.map(([q, a]) => `<div><dt>${q}</dt><dd>${a}</dd></div>`).join('')}</dl>
      <p>${t(`Jawaban lain ada di <a href="${guide}">panduan</a> dan di <a href="${features}">halaman dengan semua ${featureCount} fitur</a>.`, `There are more answers in the <a href="${guide}">guide</a> and on the <a href="${features}">page with all ${featureCount} features</a>.`)}</p>`]
  ]
  const title = t('myPresenter: Aplikasi presentasi gereja gratis, open source', 'myPresenter: Free, open-source church presentation software')
  const description = t('Aplikasi gratis untuk menayangkan lirik lagu, ayat Alkitab, slide khotbah, dan video di setiap layar gereja. Untuk Windows dan Mac, dengan NDI untuk OBS dan vMix.',
    'Free church presentation software for Windows and Mac. Show song lyrics, Bible verses, sermon slides and video on every screen, with NDI for OBS and vMix.')
  const home = origin + pages[lang][0]
  return page({ lang, download, paths: { id: pages.id[0], en: pages.en[0] }, title, description, css, script: 'home.js', preload: ['/assets/opening/hills.webp'],
    schema: [organization, { '@type': 'WebSite', '@id': origin + '/#site', name: 'myPresenter', url: home, inLanguage: lang, description, publisher: { '@id': organization['@id'] } },
      appSchema({ lang, description, home, download: download && origin + download, version, help: origin + guide, features: origin + features }), faqSchema(faq, home)],
    main: `${opening(lang, download)}
<div class="service wrap railed">
  <nav class="rail" aria-label="${t('Urutan halaman ini', 'The order of this page')}"><ol>${parts.map(([id, time, name]) => `<li><a href="#${id}">${time ? `<small>${time}</small>` : ''}${name}</a></li>`).join('')}</ol></nav>
  <div>
${parts.map(([id, , , heading, body]) => `    <section class="moment" id="${id}" aria-labelledby="${id}-title">
      <h2 id="${id}-title">${heading}</h2>${body}
    </section>`).join('\n')}
  </div>
</div>
<section class="again"><div class="wrap">
  <h2>${t('Siap untuk Minggu depan?', 'Ready for next Sunday?')}</h2>
  <p class="lead">${t(`Pasang di komputer booth, lalu latihan lima menit dengan slide contoh. <a href="${guide}pasang/">Panduannya</a> menemani dari langkah pertama.`, `Install it on the booth computer and take the five-minute practice with sample slides. <a href="${guide}install/">The guide</a> starts at the first step.`)}</p>
  <a class="button" href="${download || app}">${icon(download ? 'download' : 'launch')} ${download ? t('Unduh gratis', 'Free download') : t('Buka di browser', 'Open in the browser')}</a>
  <p class="fine">${version ? `${t('Versi', 'Version')} ${version}. ` : ''}${t('Windows 10 atau 11, macOS 13 ke atas', 'Windows 10 or 11, macOS 13 or later')}</p>
</div></section>
${mission(lang)}` })
}
