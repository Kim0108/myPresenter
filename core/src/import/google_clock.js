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
  window.__mpClock = {
    hold() {
      held = own.now();
      base = own.date() - held;
      // One pixel that nobody can see changes in every frame. The browser then sends exactly one picture
      // for each frame, also when the slide stands still, and the pictures need no other number.
      mark = document.createElement('div');
      mark.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;pointer-events:none';
      document.body.append(mark);
    },
    // One frame of the page. It answers just before the browser draws it.
    async step(ms, press) {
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
      mark.style.background = mark.style.background ? '' : 'rgba(0,0,0,.004)';
      await new Promise(done => own.frame(done));
    }
  };
})()
