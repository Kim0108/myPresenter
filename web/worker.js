// Runs the booth's drawing engine beside the page, so a busy page never makes the pictures stutter.
// Messages: ui/lib/platform/scene_web.dart
import init, { Booth } from './web.js';

const parts = new Map(); // messages that come in parts, by stream
const asked = new Set();
const software = new URL(self.location).searchParams.has('software');
const canvases = new Map(), changed = new Set(); // the canvases, and those without a copy of what they show now
let booth, copied = 0, behind = false, loop = 0, frames = 0;
let work = 0, slow = 0, waiting = false; // how long the graphics card takes for a frame, in milliseconds
const begun = []; // frames that it still works on
const now = () => (performance.timeOrigin + performance.now()) / 1000;

/** After a crash the engine answers nothing any more. */
const refused = () => { try { return !!booth?.refused(); } catch { return false; } };

/** The pictures of the booth come instead. `ends`: another try would go the same way. */
function fail(e, ends = refused()) {
  booth = undefined;
  console.warn(`The booth's pictures come instead: ${e?.message ?? e}`);
  postMessage({ failed: String(e?.message ?? e), ends });
  close();
}

const next = (run) => behind ? setTimeout(frame, 25, run) : requestAnimationFrame(() => frame(run));
/** Starts the loop, also when the page went behind another window and its frames stopped. */
const start = () => { loop++; waiting = false; if (canvases.size) next(loop); };

function frame(run) {
  if (run !== loop || !booth || !canvases.size) return;
  begun.push(performance.now());
  try {
    const copy = performance.now() - copied > 500;
    if (copy) {
      for (const id of changed) booth.again(id);
      // Only canvases successfully drawn on this frame can be copied.
      changed.clear();
    }
    for (const id of booth.draw(now())) postMessage({ shown: id, preview: canvases.get(id).preview });
    for (const id of booth.drawn()) if (canvases.get(id)?.copy) changed.add(id);
    if (copy && changed.size) copyOf([...changed]);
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

/** Small copies for the page under the canvases. The page removes a canvas before it paints what comes after it, and
    the copy fills that moment. A canvas can be read only right after it was drawn. */
let paper;
async function copyOf(ids) {
  copied = performance.now();
  changed.clear();
  try {
    const sources = ids.map((id) => canvases.get(id));
    const pictures = await Promise.allSettled(sources.map(({ surface }) => {
      const { width, height } = surface, scale = Math.min(1, 480 / width);
      return createImageBitmap(surface, { resizeWidth: Math.round(width * scale), resizeHeight: Math.round(height * scale) });
    }));
    paper ??= new OffscreenCanvas(480, 480).getContext('2d', { willReadFrequently: true });
    for (const [i, result] of pictures.entries()) {
      if (result.status !== 'fulfilled') continue;
      const picture = result.value;
      if (sources[i] !== canvases.get(ids[i])) { picture.close(); continue; }
      const { width, height } = picture;
      if (height > paper.canvas.height) paper.canvas.height = height;
      paper.drawImage(picture, 0, 0);
      picture.close();
      const copy = paper.getImageData(0, 0, width, height).data;
      postMessage({ copyOf: ids[i], preview: sources[i].preview, copy, width, height }, [copy.buffer]);
    }
  } catch { /* the page keeps the copy before it */ }
}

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
  for (const id of booth.receive(whole, now())) {
    changed.delete(id);
    postMessage({ pictures: id, preview: canvases.get(id).preview });
  }
}

onmessage = ({ data: m }) => {
  if (!booth) return;
  try {
    switch (m.do) {
      case 'scene': return scene(m);
      case 'begin': return parts.clear();
      case 'keep': return booth.keep(m.previews);
      case 'place': booth.place(m.id, m.preview, m.canvas); canvases.set(m.id, { surface: m.canvas, copy: m.copy, preview: m.preview }); return canvases.size === 1 && start();
      case 'follow':
        changed.delete(m.id);
        if (canvases.has(m.id)) canvases.set(m.id, { ...canvases.get(m.id), preview: m.preview });
        return booth.follow(m.id, m.preview);
      case 'resize': return booth.resize(m.id, m.width, m.height);
      case 'remove': booth.remove(m.id); canvases.delete(m.id); changed.delete(m.id); return;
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
