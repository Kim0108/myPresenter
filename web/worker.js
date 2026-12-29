// Runs the booth's drawing engine beside the page, so a busy page never makes the pictures stutter.
// Messages: ui/lib/platform/scene_web.dart
import init, { Booth } from './web.js';

const parts = new Map(); // messages that come in parts, by stream
const asked = new Set();
const software = new URL(self.location).searchParams.has('software');
let booth, canvases = 0, behind = false, loop = 0, frames = 0;
let work = 0, slow = 0, waiting = false; // how long the graphics card takes for a frame, in milliseconds
const begun = []; // frames that it still works on
const now = () => (performance.timeOrigin + performance.now()) / 1000;

function fail(e, tooSlow) {
  booth = undefined;
  postMessage({ failed: String(e?.message ?? e), slow: !!tooSlow });
  close();
}

const next = (run) => behind ? setTimeout(frame, 25, run) : requestAnimationFrame(() => frame(run));
/** Starts the loop, also when the page went behind another window and its frames stopped. */
const start = () => { loop++; waiting = false; if (canvases > 0) next(loop); };

function frame(run) {
  if (run !== loop || !booth || canvases < 1) return;
  begun.push(performance.now());
  try {
    for (const id of booth.draw(now())) postMessage({ shown: id });
    if (frames++ % 10 === 0) booth.wants().forEach(get);
    booth.finish(run);
  } catch (e) { return fail(e); }
  waiting = begun.length > 1 || work > 20;
  if (!waiting) next(run);
}

/** The graphics card finished a frame. A slow one rests as long as it worked: the page itself needs it too. */
self.drawn = (run) => {
  const took = performance.now() - begun.shift();
  if (run !== loop || !booth) return;
  work += (took - work) / 5;
  // The pictures of the booth are smoother than this.
  slow = took > 80 && !behind ? slow + 1 : 0;
  if (slow > 20 && !software) return fail('the graphics card is too slow', true);
  if (!waiting) return;
  waiting = false;
  if (work > 20) setTimeout(next, Math.min(work, 500), run); else next(run);
};

/** The files of a background. A church's own pictures come from its booth. */
async function get(name) {
  if (asked.has(name) || !/^(objects|art)\//.test(name)) return;
  asked.add(name);
  try {
    const reply = await fetch(new URL(name, import.meta.url));
    if (!reply.ok) throw reply.status;
    booth?.give(name, new Uint8Array(await reply.arrayBuffer()));
    asked.delete(name);
  } catch { setTimeout(() => asked.delete(name), 5000); }
}

function scene({ data, stream, more }) {
  const list = parts.get(stream) ?? [];
  list.push(new Uint8Array(data));
  if (more) return parts.set(stream, list);
  parts.delete(stream);
  const whole = list.length === 1 ? list[0] : new Uint8Array(list.reduce((n, p) => n + p.length, 0));
  if (list.length > 1) list.reduce((at, p) => (whole.set(p, at), at + p.length), 0);
  booth.receive(whole, now());
}

onmessage = ({ data: m }) => {
  if (!booth) return;
  try {
    switch (m.do) {
      case 'scene': return scene(m);
      case 'begin': return parts.clear();
      case 'keep': return booth.keep(m.previews);
      case 'place': booth.place(m.id, m.preview, m.canvas); canvases++; return canvases === 1 && start();
      case 'follow': return booth.follow(m.id, m.preview);
      case 'resize': return booth.resize(m.id, m.width, m.height);
      case 'remove': booth.remove(m.id); canvases--; return;
      case 'behind': behind = m.on; return start();
    }
  } catch (e) { fail(e); }
};

try {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw 'no graphics card for a page';
  // A processor that imitates a graphics card is slower than the pictures of the booth.
  if ((adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter) && !software) throw 'only a software graphics card';
  await init({ module_or_path: new URL('web_bg.wasm', import.meta.url) });
  booth = await Booth.open();
  postMessage({ ready: Booth.format() });
} catch (e) { fail(e); }
