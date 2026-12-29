'use strict'
// Without this script the page shows every feature. It adds the search, the closed lists, the rail and the videos.
const all = (selector, from = document) => [...from.querySelectorAll(selector)]
const one = selector => document.querySelector(selector)
const plain = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('’', "'")

const field = one('#find'), result = one('.result'), chapters = all('.chapter')
const index = chapters.map(chapter => ({ chapter, groups: all('.group', chapter).map(group => ({ group,
  rows: all('dl > div', group).map(row => ({ row, text: plain(row.textContent + ' ' + chapter.querySelector('h2').textContent) })) })) }))
const buttons = all('.more'), listOf = button => document.getElementById(button.getAttribute('aria-controls'))
function open(button, yes) {
  button.setAttribute('aria-expanded', yes)
  if (yes || field.value) listOf(button).removeAttribute('hidden'); else listOf(button).setAttribute('hidden', 'until-found')
}
for (const button of buttons) {
  button.addEventListener('click', () => open(button, button.getAttribute('aria-expanded') !== 'true'))
  // The browser's own search found a feature in a closed list.
  listOf(button).addEventListener('beforematch', () => open(button, true))
}
function search() {
  const words = plain(field.value).split(/\s+/).filter(Boolean)
  let found = 0
  document.body.classList.toggle('searching', words.length > 0)
  for (const { chapter, groups } of index) {
    let here = 0
    for (const { group, rows } of groups) {
      let shown = 0
      for (const { row, text } of rows) { row.hidden = !words.every(word => text.includes(word)); shown += !row.hidden }
      group.hidden = !shown; here += shown
    }
    chapter.hidden = words.length > 0 && !here; found += here
  }
  for (const button of buttons) open(button, button.getAttribute('aria-expanded') === 'true')
  result.textContent = !words.length ? '' : !found ? result.dataset.none : found === 1 ? result.dataset.one : result.dataset.many.replace('{n}', found)
}
field.addEventListener('input', search)
const clear = () => { if (field.value) { field.value = ''; search() } }
field.addEventListener('keydown', event => { if (event.key === 'Escape') clear() })
for (const link of all('a[href^="#"]')) link.addEventListener('click', clear)
addEventListener('pageshow', () => { if (field.value) search() })

// A link to a technical detail opens it.
const reveal = () => { const target = document.getElementById(location.hash.slice(1)); if (target?.matches('details')) { target.open = true; target.scrollIntoView() } }
addEventListener('hashchange', reveal); reveal()

const box = one('.rail'), rail = all('.rail a'), languages = all('[data-same]').map(link => [link, link.getAttribute('href')])
let here
const spy = new IntersectionObserver(entries => {
  for (const { isIntersecting, target } of entries) {
    const at = chapters.indexOf(target)
    if (isIntersecting) here = at; else if (here === at) here = undefined
  }
  rail.forEach((link, i) => { link.toggleAttribute('aria-current', i === here); link.classList.toggle('next', i === here + 1) })
  if (here !== undefined && box.scrollHeight > box.clientHeight) box.scrollTop = rail[here].offsetTop - box.clientHeight / 2
  if (here !== undefined && box.scrollWidth > box.clientWidth) box.scrollTo({ left: rail[here].offsetLeft - (box.clientWidth - rail[here].offsetWidth) / 2 })
  for (const [link, page] of languages) link.setAttribute('href', here === undefined ? page : page + '#' + chapters[here].id)
}, { rootMargin: '-30% 0px -69% 0px' })
for (const chapter of chapters) spy.observe(chapter)

// Videos play only in view, and not for people who ask for less motion.
const videos = all('video'), still = one('.still'), seen = new Set()
let moving = !matchMedia('(prefers-reduced-motion:reduce)').matches
const play = video => { if (moving && seen.has(video)) video.play().catch(() => {}); else video.pause() }
const label = () => { still.textContent = moving ? still.dataset.pause : still.dataset.play }
const view = new IntersectionObserver(entries => { for (const { isIntersecting, target } of entries) { seen[isIntersecting ? 'add' : 'delete'](target); play(target) } }, { threshold: .25 })
for (const video of videos) view.observe(video)
label()
still.addEventListener('click', () => { moving = !moving; label(); videos.forEach(play) })
