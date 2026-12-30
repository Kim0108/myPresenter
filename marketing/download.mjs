import { readFileSync } from 'node:fs'
import { apps, demo, downloadPages, guideHome } from './addresses.mjs'
import { icon } from './icons.mjs'
import { language, translate, written } from './languages.mjs'
import { page, style, ways } from './page.mjs'

export function readDownloads(path) {
  const data = JSON.parse(readFileSync(path, 'utf8'))
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(data.version)) {
    throw Error('A public download requires a stable version')
  }
  for (const os of ['windows', 'macos']) {
    const file = data[os]
    if (!Number.isSafeInteger(file?.bytes) || file.bytes < 1 || !/^[a-f0-9]{64}$/.test(file.sha256)) {
      throw Error('Missing installer size or checksum for ' + os)
    }
  }
  if (typeof data.windows.authenticode !== 'boolean') throw Error('Missing Windows publisher status')
  return data
}

const css = style('download.css')

export function renderDownload({ lang, download, downloads }) {
  const t = translate(lang), { version } = downloads
  const unit = new Intl.NumberFormat(language(lang).format, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 0 })
  const target = (os, name, system, suffix, note, mark = '') => `<li data-os="${os}">
      <h2>${name}${mark}</h2><p>${system}</p>
      <a class="button" href="/download/myPresenter-${version}-${suffix}" download>${icon(os === 'macos' ? 'apple' : os)} ${t('Unduh untuk', 'Download for')} ${name}</a>
      <p class="fine">${t('Versi', 'Version')} ${version}, ${unit.format(downloads[os].bytes / 1e6)}</p>
      <p class="fine">${note}</p>
    </li>`
  const steps = [
    t('Buka berkas yang sudah diunduh, lalu pasang di komputer booth.', 'Open the downloaded file and install the app on the booth computer.'),
    t('Sambungkan proyektor atau layar, lalu ikuti latihan lima menit dengan slide contoh.', 'Connect the projector or screen, then take the five-minute practice with sample slides.'),
    t('Sesudah itu aplikasinya memperbarui diri sendiri, dan hanya saat Anda memulai ulang.', 'From then on the app updates itself, and only when you restart it.')
  ]
  return page({ lang, download, paths: downloadPages, css, script: 'download.js',
    title: t('Unduh myPresenter gratis untuk Windows dan Mac', 'Download myPresenter free for Windows and Mac'),
    description: t('Aplikasi presentasi gereja gratis dan open source untuk Windows 10, Windows 11, dan macOS 13 ke atas. Pasang sekali, lalu perbarui dari aplikasi.', 'Free, open-source church presentation software for Windows 10, Windows 11 and macOS 13 or later. Install once, then update in the app.'),
    main: `<div class="get wrap">
  <h1>${t('Unduh myPresenter', 'Download myPresenter')}</h1>
  <p class="lead">${t('Gratis dengan semua fiturnya, tanpa mendaftar. Untuk mulai, Anda tidak perlu kartu grafis terpisah.', 'Free with every feature, without an account. You do not need a separate graphics card to start.')}</p>
  ${written.includes(lang) ? '' : `<p class="tongue">${t('', 'The buttons of the app at the booth are in English and Indonesian for now. myPlan and Remote are in your language.')}</p>`}
  <div class="send"><h2>${t('Kirim ke komputer booth', 'Send it to the booth computer')}</h2>
    <p>${t('myPresenter dipasang di komputer Windows atau Mac. Kirim tautan halaman ini ke komputer itu.', 'myPresenter runs on a Windows computer or a Mac. Send the link of this page to that computer.')}</p>
    <button type="button" class="button" data-done="${t('Tautan disalin', 'Link copied')}">${icon('launch')} <span>${t('Kirim tautan', 'Send the link')}</span></button>
    <a class="button quiet" href="${demo}">${icon('globe')} ${t('Coba di browser', 'Try it in the browser')}</a></div>
  <ul class="systems">
    ${target('windows', 'Windows', t('Windows 10 atau 11, x64', 'Windows 10 or 11, x64'), 'Windows-x64.exe', [t('Windows bisa menampilkan “penerbit tidak dikenal”, karena kami belum memakai sertifikat berbayar. Pilih “Info selengkapnya”, lalu “Tetap jalankan”.', 'Windows can show “Unknown publisher”, because we have no paid certificate yet. Choose “More info” and then “Run anyway”.'),
      t('Aplikasi memeriksa tanda tangan setiap pembaruan.', 'The app checks the signature of each update.')][Number(downloads.windows.authenticode)])}
    ${target('macos', 'Mac', t('macOS 13 ke atas, Apple silicon dan Intel', 'macOS 13 or later, Apple silicon and Intel'), 'macOS-Universal.pkg',
      t('Proyektor, audio USB, clicker, dan kamera siaran belum kami uji di Mac dalam ibadah. Uji peralatan Anda lebih dulu.', 'We have not yet tested a projector, USB audio, a clicker and a broadcast camera on a Mac in a service. Test your equipment first.'), ` <span class="new">${t('Baru', 'New')}</span>`)}
  </ul>
  <section class="others" aria-labelledby="others"><h2 id="others">${t('Di browser dan di ponsel', 'In the browser and on the phone')}</h2>
    <ul>${apps.map(({ name }) => `<li><div><h3>${name}</h3><p>${{
      myPresenter: t('Kendalikan booth dari komputer lain.', 'Run the booth from another computer.'),
      myPlan: t('Susun rundown sebelum hari Minggu.', 'Build the rundown before Sunday.'),
      'myPresenter Remote': t('Pembicara memindahkan slidenya sendiri.', 'Speakers move their own slides.')
    }[name]}</p></div>${ways(lang, name)}</li>`).join('')}</ul>
  </section>
  <section class="after"><h2>${t('Sesudah diunduh', 'After the download')}</h2>
    <ol>${steps.map(s => `<li>${s}</li>`).join('')}</ol>
    <p>${t(`Panduan <a href="${guideHome.id}pasang/">memasang myPresenter</a> menunjukkan setiap langkahnya. Operator kedua bisa bekerja di Chrome atau Edge, tersambung ke komputer booth.`,
      `The guide shows <a href="${guideHome.en}install/">how to install myPresenter</a> step by step. A second operator can work in Chrome or Edge, connected to the booth computer.`)}</p>
    <details>
      <summary>${t('Periksa keaslian berkas dengan SHA-256', 'Check the file with SHA-256')}</summary>
      <p>${t('Buka folder unduhan di PowerShell atau Terminal, lalu jalankan perintah untuk perangkat Anda. Jika hasilnya berbeda, jangan pasang aplikasinya.',
        'Open the download folder in PowerShell or Terminal and run the command for your computer. If the result differs, do not install the app.')}</p>
      <dl>${['windows', 'macos'].map(os => `<dt>${os === 'windows' ? 'Windows' : 'Mac'}</dt>
        <dd><code>${os === 'windows' ? `Get-FileHash myPresenter-${version}-Windows-x64.exe` : `shasum -a 256 myPresenter-${version}-macOS-Universal.pkg`}</code></dd>
        <dd><code>${downloads[os].sha256}</code></dd>`).join('')}</dl>
    </details>
  </section>
</div>` })
}
