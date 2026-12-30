'use strict'
// The page is complete without this script. It adds the three screens that change together, the rail and the videos.
const one = selector => document.querySelector(selector), all = selector => [...document.querySelectorAll(selector)]
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches

// The technical details moved to the page with all features. An old link still finds them.
const hash = location.hash.slice(1)
if (hash && !document.getElementById(hash)) location.replace(one('header nav a').getAttribute('href') + '#' + hash)

const figure = one('.screens'), cues = all('.deck li button'), press = one('#press'), label = press.querySelector('span'), next = label.textContent
const lines = cues.map(cue => [...cue.querySelectorAll('.words span')].map(line => line.textContent))
const fill = (selector, words = ['', '']) => all(selector + ' span').forEach((line, i) => { line.textContent = words[i] })
const texts = all('.screen .words')
let now = 0, touched = false
function show(to) {
  now = to
  // The words on the screens fade out under the new ones, also when a change interrupts the one before.
  all('.leave').forEach(words => words.remove())
  const old = calm ? [] : texts.map(words => words.cloneNode(true))
  figure.classList.remove('swap'); void figure.offsetWidth; figure.classList.add('swap')
  fill('.audience .words', lines[to]); fill('.stage .words:not(.then)', lines[to]); fill('.stage .then', lines[to + 1]); fill('.broadcast .words', lines[to])
  old.forEach((words, i) => { words.classList.add('leave'); words.addEventListener('animationend', () => words.remove()); texts[i].before(words) })
  cues.forEach((cue, i) => { cue.className = i === to ? 'on' : i === to + 1 ? 'next' : ''; cue.toggleAttribute('aria-current', i === to) })
  const last = to === lines.length - 1
  label.textContent = last ? press.dataset.again : next; press.querySelector('kbd').hidden = last
}
function go(to) { touched = true; show(to); one('.screens [role=status]').textContent = lines[to].join(' ') }
const forward = () => go((now + 1) % lines.length)
press.addEventListener('click', forward)
cues.forEach((cue, i) => cue.addEventListener('click', () => go(i)))

// Space moves the slides while they are in view. After the last slide it scrolls the page again, as everywhere.
let inView = false
new IntersectionObserver(([entry]) => {
  inView = entry.isIntersecting
  // One change by itself shows what the button does.
  if (inView && !calm) setTimeout(() => { if (inView && !touched && now === 0) show(1) }, 1800)
}, { threshold: .55 }).observe(figure)
addEventListener('keydown', event => {
  if (event.code !== 'Space' || event.repeat || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return
  const slide = event.target.closest('.deck li button')
  if (!inView || now === lines.length - 1 || (!slide && event.target.closest('a,button,input,summary'))) return
  // As in the app: after a click on a slide, Space goes on from there.
  event.preventDefault(); slide?.blur(); forward()
})

// Videos play only in view, and not for people who ask for less motion.
const still = one('.still'), pause = still.getAttribute('aria-label'), seen = new Set()
let moving = !calm
const play = video => { if (moving && seen.has(video)) video.play().catch(() => {}); else video.pause() }
const say = () => { still.classList.toggle('stopped', !moving); still.setAttribute('aria-label', moving ? pause : still.dataset.play) }
const view = new IntersectionObserver(entries => { for (const { isIntersecting, target } of entries) { seen[isIntersecting ? 'add' : 'delete'](target); play(target) } }, { threshold: .25 })
all('video').forEach(video => view.observe(video))
still.addEventListener('click', () => { moving = !moving; say(); all('video').forEach(play) })
say()

const box = one('.rail'), rail = all('.rail ol a'), parts = rail.map(link => document.getElementById(link.hash.slice(1)))
let here
const spy = new IntersectionObserver(entries => {
  // Above the first part and below the last one, no part is on air.
  for (const { isIntersecting, target } of entries) {
    const at = parts.indexOf(target)
    if (isIntersecting) here = at; else if (here === at) here = undefined
  }
  rail.forEach((link, i) => { link.toggleAttribute('aria-current', i === here); link.classList.toggle('next', i === here + 1) })
  if (here !== undefined && box.scrollWidth > box.clientWidth) box.scrollTo({ left: rail[here].offsetLeft - (box.clientWidth - rail[here].offsetWidth) / 2 })
}, { rootMargin: '-30% 0px -69% 0px' })
parts.forEach(part => spy.observe(part))
