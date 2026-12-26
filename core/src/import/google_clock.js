// Runs before the page of Google Slides. Until `hold` it changes nothing. After `hold` the time of the
// page stands still and moves one output frame at a time, so a slow computer misses no frame of an effect.
(() => {
  if (location.origin !== 'https://docs.google.com' || window !== top) return;
  const own = {
    frame: requestAnimationFrame.bind(window), cancel: cancelAnimationFrame.bind(window),
    set: setTimeout.bind(window), clear: clearTimeout.bind(window),
    now: performance.now.bind(performance), date: Date.now
  };
  const frames = new Map(), timers = new Map();
  let held = null, base = 0, id = 1e9;
  performance.now = () => held ?? own.now();
  const RealDate = Date;
  window.Date = class extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(held === null ? own.date() : base + held); }
    static now() { return held === null ? own.date() : base + held; }
  };
  window.requestAnimationFrame = f => { if (held === null) return own.frame(f); frames.set(++id, f); return id; };
  window.cancelAnimationFrame = n => { if (!frames.delete(n)) own.cancel(n); };
  window.setTimeout = (f, ms = 0, ...a) => {
    if (held === null || typeof f !== 'function') return own.set(f, ms, ...a);
    timers.set(++id, [held + (Number(ms) || 0), f, a]);
    return id;
  };
  window.clearTimeout = n => { if (!timers.delete(n)) own.clear(n); };
  const run = f => { try { f(); } catch (_) { /* the page reports its own errors */ } };
  let mark = null;

  // Animated pictures (GIF) follow the held clock too. The browser alone runs them on real time.
  const gifs = new Map(), playing = new Map();
  // The time of each frame. A browser shows a frame of 10 ms or less for 100 ms.
  const waits = data => {
    const table = at => data[at] & 128 ? 3 * 2 ** ((data[at] & 7) + 1) : 0, list = [];
    let at = 13 + table(10), ms = 0;
    const blocks = () => { while (data[at]) at += data[at] + 1; at++; };
    while (data[at] === 0x21 || data[at] === 0x2c) {
      if (data[at] === 0x2c) {
        list.push(ms > 10 ? ms : 100);
        at += 11 + table(at + 9);
        ms = 0;
      } else {
        if (data[at + 1] === 0xf9) ms = (data[at + 4] | data[at + 5] << 8) * 10;
        at += 2;
      }
      blocks();
    }
    return list;
  };
  const picture = async (gif, n) => {
    const { image } = await gif.decoder.decode({ frameIndex: n });
    const copy = await createImageBitmap(image);
    image.close();
    return copy;
  };
  const load = async (gif, address) => {
    const raw = await (await fetch(address)).arrayBuffer();
    if (String.fromCharCode(...new Uint8Array(raw, 0, 4)) !== 'GIF8') return;
    const times = waits(new Uint8Array(raw));
    if (times.length < 2) return;
    gif.decoder = new ImageDecoder({ data: raw, type: 'image/gif' });
    await gif.decoder.tracks.ready;
    gif.plays = gif.decoder.tracks.selectedTrack.repetitionCount + 1;
    gif.length = 0;
    gif.ends = times.map(ms => gif.length += ms);
    gif.first = await picture(gif, 0);
    gif.moves = true;
  };
  const frameAt = ({ gif, from }, time) => {
    const t = time - from;
    return t >= gif.length * gif.plays ? gif.ends.length - 1 : gif.ends.findIndex(end => t % gif.length < end);
  };
  // Decoding takes real time, so it comes before anything on the page changes.
  const decode = time => Promise.all([...playing.values()].map(async play => {
    const n = frameAt(play, time);
    if (n !== play.shown) play.next = [n, await picture(play.gif, n)];
  }));
  const draw = () => {
    for (const [node, play] of playing) {
      if (node.isConnected) continue;
      play.box.remove();
      playing.delete(node);
    }
    for (const node of document.querySelectorAll('.sketchyViewerContent image')) {
      const gif = gifs.get(node.href.baseVal);
      if (!gif?.moves) continue;
      if (!playing.has(node)) {
        const box = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
        for (const { name, value } of node.attributes) if (!/href$|^(id|style|aria)/.test(name)) box.setAttribute(name, value);
        const canvas = document.createElement('canvas');
        canvas.style.cssText = 'display:block;width:100%;height:100%';
        canvas.width = gif.first.width;
        canvas.height = gif.first.height;
        box.append(canvas);
        node.after(box);
        node.style.visibility = 'hidden';
        playing.set(node, { gif, box, pen: canvas.getContext('2d'), from: held, shown: -1, next: [0, gif.first] });
      }
      const play = playing.get(node);
      if (!play.next) continue;
      const [n, image] = play.next;
      play.pen.clearRect(0, 0, image.width, image.height);
      play.pen.drawImage(image, 0, 0);
      if (image !== gif.first) image.close();
      play.shown = n;
      play.next = null;
    }
  };
  window.__mpClock = {
    // Get the animated pictures behind these addresses. True when all of them are here.
    prepare(addresses) {
      let done = true;
      for (const address of addresses) {
        if (!gifs.has(address)) {
          const gif = { done: false };
          gifs.set(address, gif);
          load(gif, address).catch(() => {}).finally(() => gif.done = true);
        }
        done &&= gifs.get(address).done;
      }
      return done;
    },
    // One round of the pictures that repeat for ever: its length, and when something changes.
    round(frame) {
      const seen = [...playing.values()].filter(({ gif, box }) => {
        const r = box.getBoundingClientRect();
        return gif.plays === Infinity && r.width > 1 && r.height > 1 && r.right > 0 && r.bottom > 0
          && r.left < innerWidth && r.top < innerHeight && box.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      });
      if (!seen.length) return null;
      // Several pictures rarely share a length. Take the round of up to 15 s that fits all of them best.
      const longest = Math.max(...seen.map(p => p.gif.length));
      let length = longest, best = Infinity;
      for (let n = 1; n === 1 || n * longest <= 15000; n++) {
        const off = Math.max(...seen.map(({ gif }) => { const rest = n * longest % gif.length; return Math.min(rest, gif.length - rest); }));
        if (off < best - 20) [best, length] = [off, n * longest];
      }
      length = Math.round(Math.min(length, 60000) / frame) * frame;
      const times = new Set();
      for (const { gif, from } of seen) {
        for (let start = -((held - from) % gif.length); start < length; start += gif.length) {
          for (const end of gif.ends) {
            const at = Math.round((start + end) / frame) * frame;
            if (at > 0 && at < length) times.add(at);
          }
        }
      }
      const list = [...times].sort((a, b) => a - b);
      return list.length > 1200 ? { length: list[1200], times: list.slice(0, 1200) } : { length, times: list };
    },
    hold() {
      held = own.now();
      base = own.date() - held;
      // One pixel that nobody can see changes in every frame. The browser then sends exactly one picture
      // for each frame, also when the slide stands still, and the pictures need no other number.
      mark = document.createElement('div');
      mark.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;pointer-events:none';
      document.body.append(mark);
      draw();
    },
    // One frame of the page. It answers just before the browser draws it.
    async step(ms, press) {
      await decode(held + ms);
      if (press) {
        for (const type of ['keydown', 'keyup']) {
          (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(type,
            { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39, which: 39, bubbles: true, cancelable: true }));
        }
      }
      held += ms;
      for (const [n, [at, f, a]] of [...timers].sort((x, y) => x[1][0] - y[1][0])) {
        if (at <= held && timers.delete(n)) run(() => f(...a));
      }
      const due = [...frames.values()];
      frames.clear();
      for (const f of due) run(() => f(held));
      draw();
      mark.style.background = mark.style.background ? '' : 'rgba(0,0,0,.004)';
      await new Promise(done => own.frame(done));
    }
  };
})()
