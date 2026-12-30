// Around the real app on https://mypresenter.app/try/: a word of welcome, and a card when no booth is free or one has ended.
(() => {
  // The language that the visitor chose in the app, else the first one of the browser that the app speaks (ui/lib/l10n/languages.dart).
  const language = () => {
    let saved; try { saved = localStorage.getItem('myPresenter.language') } catch { }
    const known = tag => /^(en|id)\b/i.exec(tag)?.[1].toLowerCase() ?? (/^zh\b.*-(tw|hk|mo|hant)\b/i.test(tag) ? 'zh-TW' : '')
    return known(saved ?? '') || navigator.languages.map(known).find(Boolean) || 'en'
  }
  const texts = {
    id: {
      welcome: 'Ini myPresenter yang asli, dengan contoh ibadah.', hint: 'Klik sebuah slide untuk menampilkannya di layar. Semua perubahan hilang setelah Anda selesai.',
      phone: 'Aplikasi operator dibuat untuk layar komputer. Buka halaman ini di laptop agar semuanya terlihat.', close: 'Tutup',
      full: ['Semua booth demo sedang dipakai', 'Booth Anda terbuka sendiri begitu ada yang kosong.'],
      address: ['Jaringan Anda sudah membuka tiga booth demo', 'Tutup salah satunya, lalu booth ini terbuka sendiri.'],
      update: ['Demo sedang diperbarui', 'Booth Anda terbuka sendiri setelah selesai, biasanya dalam beberapa menit.'],
      ended: ['Demo Anda sudah selesai', 'Booth ditutup setelah 5 menit tanpa kegiatan, supaya pengunjung lain bisa memakainya.'], still: 'Masih di sini?', closes: n => `Demo ini ditutup dalam ${n} detik.`, stay: 'Lanjutkan demo', again: 'Mulai demo baru', get: 'Unduh myPresenter', home: '/id/download/'
    },
    'zh-TW': {
      welcome: '這是真正的 myPresenter，附有一場示範聚會。', hint: '點一下投影片，就會顯示在螢幕上。離開後，你的更改會消失。',
      phone: '操作員的應用程式是為電腦螢幕設計的。請在筆記型電腦上開啟這個頁面，才能看到全部內容。', close: '關閉',
      full: ['所有示範控制台都在使用中', '一有空位，你的控制台就會自動開啟。'],
      address: ['你的網路已開啟三個示範控制台', '關閉其中一個，這一個就會自動開啟。'],
      update: ['示範版正在更新', '完成後會自動開啟，通常只需要幾分鐘。'],
      ended: ['你的示範已結束', '控制台閒置 5 分鐘後會關閉，讓其他人也能使用。'], still: '你還在嗎？', closes: n => `示範將在 ${n} 秒後關閉。`, stay: '繼續使用', again: '重新開始示範', get: '下載 myPresenter', home: '/zh-hant/download/'
    },
    en: {
      welcome: 'This is the real myPresenter, with a sample service.', hint: 'Click a slide to put it on the screens. Your changes disappear when you leave.',
      phone: 'The operator app is made for a computer screen. Open this page on a laptop to see all of it.', close: 'Close',
      full: ['All demo booths are in use', 'Yours opens by itself as soon as one is free.'],
      address: ['Your network already has three demo booths open', 'Close one of them, and this one opens by itself.'],
      update: ['We are updating the demo', 'Yours opens by itself when that is done, usually within a few minutes.'],
      ended: ['Your demo has ended', 'A booth closes after 5 minutes without activity, so that someone else can use it.'], still: 'Are you still there?', closes: n => `This demo closes in ${n} seconds.`, stay: 'Keep it open', again: 'Start a new demo', get: 'Download myPresenter', home: '/download/'
    }
  }
  let words = texts[language()]
  document.cookie = `zone=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')}; path=/access; max-age=7200; samesite=lax`
  const make = (tag, text, props) => Object.assign(document.createElement(tag), { textContent: text ?? '' }, props)
  const style = make('style', `
    .demo { font: 15px/1.5 system-ui, "Segoe UI", sans-serif; color: #f2f3f5; position: fixed; z-index: 10; box-sizing: border-box; transition: opacity .2s, translate .2s }
    .demo p { margin: 0; color: #c3c7ce } .demo strong { display: block; font-weight: 600 }
    .demo a, .demo button { font: inherit; font-weight: 600; min-height: 40px; padding: 8px 16px; border-radius: 8px; border: 0; cursor: pointer; text-decoration: none; box-sizing: border-box; display: inline-block }
    .demo .first { background: #3d7eff; color: #fff } .demo .second { background: #ffffff1a; color: #f2f3f5 }
    .demo :focus-visible { outline: 2px solid #8db4ff; outline-offset: 2px }
    .demo-welcome { left: 50%; bottom: 84px; translate: -50% 0; display: flex; gap: 20px; align-items: center; width: max-content; max-width: calc(100vw - 24px); padding: 14px 14px 14px 20px; background: #2a2d32; border-radius: 14px; box-shadow: 0 0 0 1px #ffffff1f, 0 16px 48px #0009 }
    @media (max-width: 640px) { .demo-welcome { width: calc(100vw - 24px); flex-wrap: wrap; gap: 12px; padding: 16px } .demo-welcome > div { flex: 1 1 100% } .demo-welcome > a { flex: 1; text-align: center } }
    .demo-cover { inset: 0; display: grid; place-items: center; padding: 24px; background: #181a1df2 }
    .demo-cover > div { max-width: 440px; text-align: center } .demo-cover strong { font-size: 24px; line-height: 1.25; margin-bottom: 8px; text-wrap: balance }
    .demo-cover nav { display: flex; flex-wrap: wrap; gap: 12px; justify-content: center; margin-top: 24px }
    .demo.away { opacity: 0; translate: -50% 8px; pointer-events: none } .demo-cover.away { translate: 0 0 }
    @media (prefers-reduced-motion: reduce) { .demo { transition: none } }`)
  const leave = node => { node.classList.add('away'); setTimeout(() => node.remove(), 250) }
  const strip = (title, text, button, press) => {
    const bar = make('div', '', { className: 'demo demo-welcome away' }), body = make('div'), line = make('p', text)
    bar.setAttribute('role', 'status'); body.append(make('strong', title), line); bar.append(body, make('button', button, { className: 'second', onclick: press }))
    document.body.append(bar); requestAnimationFrame(() => requestAnimationFrame(() => bar.classList.remove('away')))
    return { bar, line }
  }
  let welcomed = false, cover, shown = '', used = 0, warning, end = Infinity
  const welcome = () => {
    if (welcomed) return
    welcomed = true; words = texts[language()]
    const { bar } = strip(words.welcome, innerWidth < 900 ? words.phone : words.hint, words.close, () => leave(bar))
    bar.lastChild.before(make('a', words.get, { className: 'first', href: words.home }))
    setTimeout(() => bar.isConnected && leave(bar), 20000)
  }
  // The last minute without activity counts down. Any movement keeps the booth.
  const calm = () => { if (warning) { leave(warning.bar); warning = null } }
  setInterval(() => {
    const n = Math.max(0, Math.ceil((end - Date.now()) / 1000))
    if (n > 60 || shown === 'ended') return calm()
    document.querySelectorAll('.demo-welcome').forEach(b => b !== warning?.bar && b.remove())
    if (!warning) words = texts[language()]
    warning ??= strip(words.still, '', words.stay, () => use(true))
    warning.line.textContent = words.closes(n)
  }, 500)
  const card = state => {
    if (shown === state) return
    shown = state; words = texts[language()]
    if (cover) { leave(cover); cover = null }
    if (!words[state]) return
    cover = make('div', '', { className: 'demo demo-cover' }); const box = make('div'), links = make('nav')
    cover.setAttribute('role', 'alertdialog'); cover.setAttribute('aria-label', words[state][0])
    // The app shows its sign-in form behind this card: nobody can see or reach it, and it cannot take the focus.
    if (state === 'ended') { cover.style.background = '#181a1d'; document.querySelector('flutter-view')?.setAttribute('inert', '') }
    if (state === 'ended') links.append(make('button', words.again, { className: 'first', onclick: () => location.reload() }))
    links.append(make('a', words.get, { className: state === 'ended' ? 'second' : 'first', href: words.home }))
    box.append(make('strong', words[state][0]), make('p', words[state][1]), links); cover.append(box); document.body.append(cover); links.firstChild.focus()
  }
  const look = async () => {
    let next = 5000
    try {
      const asked = Date.now(), { state, closes } = await (await fetch('/try/status', { cache: 'no-store' })).json()
      if (asked > used) end = state === 'running' ? asked + closes * 1000 : Infinity
      card(state === 'fault' ? 'ended' : state)
      if (state === 'running') { next = 15000; if (document.querySelector('flutter-view, flt-glass-pane')) welcome(); else next = 1000 } else if (state === 'ready') next = 1000
    } catch { }
    if (shown !== 'ended') setTimeout(look, next)
  }
  const use = now => {
    if (now !== true && !warning && Date.now() - used < 15000) return
    used = Date.now(); end = Infinity; calm(); fetch('/try/used', { method: 'POST', keepalive: true }).catch(() => {})
  }
  addEventListener('DOMContentLoaded', () => { document.head.append(style); look() })
  for (const e of ['pointermove', 'pointerdown', 'keydown', 'wheel']) addEventListener(e, use, { capture: true, passive: true })
})()
