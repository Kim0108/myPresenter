// Web QA for tools/qa/run: Chrome without a screen drives the shared Web build against a real core.
//   node qa.mjs run [task...]   run the operator tasks in tasks.mjs and check each against its step budget. Then `screens`
//                               compares the screens that the browser draws with the booth's pictures, and `backgrounds`
//                               has the browser draw every background of the app
//   node qa.mjs serve           keep Chrome open for hand steps (DevTools port QA_CDP, default 9333)
//   node qa.mjs drive STEP...   run steps in the Chrome of `serve`
// Steps: open URL | size W H | shot NAME [X Y W H] | click X Y | rclick X Y | dbl X Y | move X Y
//   scroll X Y DY | drag X1 Y1 X2 Y2 | key KEY | type TEXT | clickl LABEL [N] | expect LABEL
//   focus LABEL | wait MS | labels [FILTER] | eval JS
// click, rclick, dbl, drag, key, type and clickl are operator steps. Each one counts against the budget.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(path.join(here, '../../apps/myplan/package.json'))('playwright-core');
const env = process.env;
const app = `http://127.0.0.1:${env.QA_PORT ?? 17950}/`;
const cdp = `http://127.0.0.1:${env.QA_CDP ?? 9333}`;
const out = env.QA_OUT ?? path.join(here, '../../target/qa/shots');
const viewport = { width: 1920, height: 1032 };
const args = ['--enable-unsafe-swiftshader', '--hide-scrollbars', '--mute-audio', '--force-device-scale-factor=1'];
const operator = new Set(['click', 'rclick', 'dbl', 'drag', 'key', 'type', 'clickl']);

// The operators' language, and the moment Flutter paints its first frame.
const init = () => {
  localStorage.setItem('myPresenter.language', 'id');
  window.qaFirstFrame = 0;
  window.addEventListener('flutter-first-frame', () => { window.qaFirstFrame = performance.now(); });
};

// Flutter Web shows its controls to the browser only through the semantics tree.
const nodes = (page, filter) => page.evaluate((f) => [...document.querySelectorAll('flt-semantics, [role]')].map((e) => {
  const r = e.getBoundingClientRect();
  const label = (e.getAttribute('aria-label') || (e.querySelector('flt-semantics, [role]') ? '' : e.textContent) || '')
    .replace(/\s+/g, ' ').trim();
  return { role: e.getAttribute('role') || '', label, x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2),
    w: Math.round(r.width), h: Math.round(r.height), off: e.getAttribute('aria-disabled') === 'true',
    sel: e.getAttribute('aria-selected') || e.getAttribute('aria-checked') || '' };
}).filter((o) => o.label && o.w > 0 && o.h > 0 && (!f || o.label.toLowerCase().includes(f.toLowerCase()))), filter);

// Waits for the label and for its place to settle: a page that is still sliding in moves its controls.
// The control with exactly this name comes first, then names that begin with it: while a rundown is checked, the
// readiness button also contains the word "pustaka".
async function find(page, label, timeout = 10000) {
  const wanted = label.toLowerCase();
  const rank = ({ label: l }) => l.toLowerCase() === wanted ? 0 : l.toLowerCase().startsWith(wanted) ? 1 : 2;
  let before = '';
  for (const end = Date.now() + timeout; ;) {
    const hits = (await nodes(page, label)).sort((a, b) => rank(a) - rank(b));
    const buttons = hits.filter((o) => o.role === 'button' && !o.off);
    const found = buttons.length ? buttons : hits;
    const place = JSON.stringify(found.map((o) => [o.x, o.y, o.w, o.h]));
    if (found.length && place === before) return found;
    if (Date.now() > end) return found;
    before = place;
    await page.waitForTimeout(120);
  }
}

async function load(page) {
  await page.goto(app, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.qaFirstFrame > 0, null, { timeout: 60000, polling: 20 });
  await page.evaluate(() => document.querySelector('flt-semantics-placeholder')?.click());
  // Keys work once the service is open, so every task starts there.
  for (const end = Date.now() + 30000; !(await nodes(page, 'Slide 1 dari')).length; await page.waitForTimeout(20)) {
    if (Date.now() > end) throw new Error('the service slides did not show');
  }
  return page.evaluate(() => [Math.round(window.qaFirstFrame), Math.round(performance.now())]);
}

// Returns the operator steps taken and the longest wait from a step to the result it expects.
async function steps(page, list, log = console.log) {
  const a = [...list];
  const n = () => Number(a.shift());
  let count = 0, last = Date.now(), slowest = 0;
  while (a.length) {
    const c = a.shift();
    if (c === 'open') await page.goto(a.shift(), { waitUntil: 'load' });
    else if (c === 'size') await page.setViewportSize({ width: n(), height: n() });
    else if (c === 'shot') {
      const name = a.shift();
      const clip = /^\d+$/.test(a[0] ?? '') ? { x: n(), y: n(), width: n(), height: n() } : undefined;
      fs.mkdirSync(out, { recursive: true });
      await page.screenshot({ path: path.join(out, `${name}.png`), clip });
      log(`shot ${path.join(out, `${name}.png`)}`);
    } else if (c === 'click') await page.mouse.click(n(), n());
    else if (c === 'rclick') await page.mouse.click(n(), n(), { button: 'right' });
    else if (c === 'dbl') await page.mouse.dblclick(n(), n());
    else if (c === 'move') await page.mouse.move(n(), n());
    else if (c === 'scroll') { await page.mouse.move(n(), n()); await page.mouse.wheel(0, n()); }
    else if (c === 'drag') {
      await page.mouse.move(n(), n()); await page.mouse.down();
      await page.mouse.move(n(), n(), { steps: 12 }); await page.mouse.up();
    } else if (c === 'key') await page.keyboard.press(a.shift());
    else if (c === 'type') await page.keyboard.type(a.shift(), { delay: 15 });
    else if (c === 'clickl') {
      const label = a.shift();
      const hit = (await find(page, label))[/^\d+$/.test(a[0] ?? '') ? n() : 0];
      if (!hit) throw new Error(`no control labelled "${label}"`);
      await page.mouse.click(hit.x, hit.y);
      log(`clicked ${hit.label.slice(0, 60)} @${hit.x},${hit.y}`);
    } else if (c === 'expect') {
      const label = a.shift();
      for (const end = Date.now() + 15000; !(await nodes(page, label)).length; await page.waitForTimeout(20)) {
        if (Date.now() > end) throw new Error(`"${label}" did not appear`);
      }
      slowest = Math.max(slowest, Date.now() - last);
    } else if (c === 'focus') {
      // A new field takes the focus a frame after it appears. Letters typed before that go elsewhere.
      const label = a.shift();
      await page.waitForFunction((l) => (document.activeElement?.getAttribute('aria-label') ?? '').includes(l), label,
        { timeout: 10000, polling: 20 }).catch(() => { throw new Error(`"${label}" did not take the focus`); });
    } else if (c === 'wait') await page.waitForTimeout(n());
    else if (c === 'labels') {
      for (const o of await nodes(page, a.shift())) {
        log(`${o.role || '-'}\t${o.label.slice(0, 70)}\t@${o.x},${o.y} ${o.w}x${o.h}${o.off ? ' disabled' : ''}${o.sel ? ` sel=${o.sel}` : ''}`);
      }
    } else if (c === 'eval') log(await page.evaluate(a.shift()));
    else throw new Error(`unknown step ${c}`);
    if (operator.has(c)) { count++; last = Date.now(); }
  }
  return { count, slowest };
}

// The screens in Live, first drawn by the browser itself, then as the pictures that the booth sends: both show the same.
// Chrome has no graphics card here, so a processor imitates one, and it draws only a few frames in a second.
const webgpu = ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--use-angle=gl-egl', '--no-sandbox', '--disable-gpu-sandbox'];
// tools/check.sh gives the core a software graphics driver. Chrome brings its own and does not start with that one.
const { VK_DRIVER_FILES: _, ...settings } = env;
async function screens() {
  let places, own;
  const open = async (drawn, work) => {
    const browser = await chromium.launch({ executablePath: env.CHROME, env: settings, chromiumSandbox: false, args: [...args, '--no-sandbox', ...(drawn ? webgpu : [])] });
    try {
      const context = await browser.newContext({ viewport });
      await context.addInitScript(init);
      if (drawn) await context.addInitScript(() => localStorage.setItem('scene', 'software'));
      // The booth pictures must also reach browsers that run the JavaScript build with CanvasKit.
      else await context.addInitScript(() => { Reflect.deleteProperty(globalThis, 'createImageBitmap'); });
      const page = await context.newPage(), said = [];
      page.on('console', (m) => said.push(m.text()));
      page.on('pageerror', (e) => said.push(e.message));
      try {
        await load(page);
        await work(page);
      } catch (e) {
        console.error(said.slice(-20).join('\n'));
        await page.screenshot({ path: path.join(out, 'screens-failed.png') });
        throw e;
      }
    } finally { await browser.close(); }
  };
  const shoot = async (page, name) => {
    const list = [];
    for (const [i, clip] of places.entries()) list.push((await page.screenshot({ path: path.join(out, `screens-${name}-${i}.png`), clip })).toString('base64'));
    return list;
  };
  // Mean difference of two pictures at a size where the sharper letters of the browser no longer count, and the brightest point
  const compare = (page, a, b) => page.evaluate(async (files) => {
    const [x, y] = await Promise.all(files.map(async (f) => {
      const c = new OffscreenCanvas(64, 36).getContext('2d');
      c.imageSmoothingQuality = 'high';
      const image = new Image();
      image.src = `data:image/png;base64,${f}`;
      await image.decode();
      // Decode at full size first, as createImageBitmap did. Scaling an HTML image
      // directly aliases the fine lettering on Stage in the JavaScript browser.
      const pixels = new OffscreenCanvas(image.width, image.height);
      pixels.getContext('2d').drawImage(image, 0, 0);
      c.drawImage(pixels, 0, 0, 64, 36);
      return c.getImageData(0, 0, 64, 36).data;
    }));
    return [x.reduce((sum, v, i) => sum + Math.abs(v - y[i]), 0) / (64 * 36 * 3), Math.max(...x.filter((_, i) => i % 4 < 3))];
  }, [a, b]);
  await open(true, async (page) => {
    const canvases = () => page.evaluate(() => {
      const all = [], walk = (root) => root.querySelectorAll('*').forEach((e) => {
        if (e.tagName === 'CANVAS' && e.style.visibility === 'visible') { const r = e.getBoundingClientRect(); all.push({ x: r.x, y: r.y, width: r.width, height: r.height }); }
        if (e.shadowRoot) walk(e.shadowRoot);
      });
      walk(document);
      return all.sort((a, b) => b.width - a.width);
    });
    await steps(page, ['clickl', 'Hai Dunia Gembiralah', 'clickl', 'Slide 1 dari 9', 'wait', '3000'], () => {});
    for (const end = Date.now() + 20000; (places = await canvases()).length < 3; await page.waitForTimeout(100)) {
      if (Date.now() > end) throw new Error(`the browser draws ${places.length} of 3 screens`);
    }
    // Nothing else on the page moves there, and some backgrounds are slow
    const first = await shoot(page, 'moving');
    for (const end = Date.now() + 8000; (await compare(page, first[0], (await shoot(page, 'moving'))[0]))[0] < 0.05;) {
      if (Date.now() > end) throw new Error('the background stands still');
    }
    await steps(page, ['clickl', 'Ibrani 10_17-18', 'clickl', 'Slide 1 dari 1', 'wait', '3500'], () => {});
    own = await shoot(page, 'browser');
  });
  await open(false, async (page) => {
    await page.waitForTimeout(2500);
    const sent = await shoot(page, 'booth');
    for (const i of places.keys()) {
      const [apart, bright] = await compare(page, own[i], sent[i]);
      console.log(`screen ${i}: ${apart.toFixed(2)} apart, brightest ${bright}`);
      if (apart > 5 || bright < 90) throw new Error(`screen ${i} is not what the booth shows`);
    }
  });
}

// A browser is stricter with a shader than the graphics drivers of a booth. It leaves out the whole picture then, words included.
async function backgrounds() {
  const parts = 4;
  const bad = (await Promise.all(Array.from({ length: parts }, async (_, part) => {
    const browser = await chromium.launch({ executablePath: env.CHROME, env: settings, chromiumSandbox: false, args: [...args, ...webgpu] });
    try {
      const page = await browser.newPage();
      await page.goto(`${app}scene/web.js`);
      return await page.evaluate(async ({ part, parts }) => {
        const { default: init, Booth } = await import(location.href);
        await init({ module_or_path: new URL('web_bg.wasm', location.href) });
        const files = new Map(), bad = [], now = () => performance.now() / 1000 + 100;
        const file = async (name) => {
          if (!files.has(name)) files.set(name, new Uint8Array(await (await fetch(new URL(name, location.href))).arrayBuffer()));
          return files.get(name);
        };
        let booth = await Booth.open();
        for (const [number, id] of Booth.backgrounds().entries()) {
          if (number % parts !== part) continue;
          try {
            booth.place(id, id, new OffscreenCanvas(160, 90));
            booth.receive(Booth.background(id, id, number + 1, now()), now());
            for (const end = Date.now() + 20000; !booth.draw(now()).includes(id); await new Promise((r) => setTimeout(r, 15))) {
              if (Date.now() > end) throw 'it never appeared';
              for (const name of booth.wants()) booth.give(name, await file(name));
            }
            // The graphics card says what it refused before it says that it finished.
            await new Promise((finished) => { self.drawn = finished; booth.finish(1); });
            await new Promise((r) => setTimeout(r));
            if (booth.refused()) throw booth.refused();
            booth.remove(id);
            booth.keep([]);
          } catch (e) { bad.push(`${id}: ${e}`); booth.free(); booth = await Booth.open(); }
        }
        return bad;
      }, { part, parts });
    } finally { await browser.close(); }
  }))).flat();
  if (bad.length) { console.log(bad.join('\n')); throw new Error(`${bad.length} backgrounds do not appear in a browser`); }
}

const checks = { screens, backgrounds };
const [mode, ...rest] = process.argv.slice(2);
if (mode === 'run') {
  const tasks = (await import('./tasks.mjs')).default;
  const unknown = rest.filter((name) => !checks[name] && !tasks.some((t) => t.name === name));
  if (unknown.length) { console.error(`unknown task: ${unknown.join(' ')}`); process.exit(2); }
  const browser = await chromium.launch({ executablePath: env.CHROME, args });
  const context = await browser.newContext({ viewport });
  await context.addInitScript(init);
  const page = await context.newPage();
  fs.mkdirSync(out, { recursive: true });
  const rows = [['task', 'steps', 'budget', 'result ms', 'first frame ms', 'slides ms', '']];
  let failed = 0;
  for (const t of tasks.filter((t) => !rest.length || rest.includes(t.name))) {
    let row;
    try {
      const [frame, slides] = await load(page);
      const { count, slowest } = await steps(page, t.steps, () => {});
      const over = count > t.budget;
      failed += over ? 1 : 0;
      row = [t.name, count, t.budget, slowest, frame, slides, over ? 'FAIL: more steps than the budget' : 'ok'];
    } catch (e) {
      failed++;
      row = [t.name, '-', t.budget, '-', '-', '-', `FAIL: ${e.message.split('\n')[0]}`];
    }
    await page.screenshot({ path: path.join(out, `${t.name}.png`) });
    if (t.after) await steps(page, t.after, () => {}).catch(() => {});
    rows.push(row);
  }
  await browser.close();
  for (const [name, check] of Object.entries(checks).filter(([name]) => !rest.length || rest.includes(name))) {
    const began = Date.now();
    const said = await check().then(() => 'ok', (e) => { failed++; return `FAIL: ${e.message.split('\n')[0]}`; });
    rows.push([name, '-', '-', Date.now() - began, '-', '-', said]);
  }
  const width = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length)));
  const table = rows.map((r) => r.map((v, i) => (i ? String(v).padStart(width[i]) : String(v).padEnd(width[i]))).join('  ')).join('\n');
  fs.writeFileSync(path.join(out, 'report.txt'), `${table}\n`);
  console.log(`${table}\nscreenshots and report: ${out}`);
  process.exit(failed ? 1 : 0);
} else if (mode === 'serve') {
  const context = await chromium.launchPersistentContext(path.join(out, 'chrome'), {
    executablePath: env.CHROME, viewport, args: [...args, `--remote-debugging-port=${env.QA_CDP ?? 9333}`],
  });
  await context.addInitScript(init);
  await load(context.pages()[0] ?? await context.newPage());
  console.log(`ready: ${app}\nsteps: node tools/qa/qa.mjs drive STEP...   stop: Ctrl+C`);
  await new Promise(() => {});
} else if (mode === 'drive') {
  const browser = await chromium.connectOverCDP(cdp);
  const page = browser.contexts()[0].pages()[0];
  try { await steps(page, rest); } catch (e) { console.log(e.message); process.exitCode = 1; }
  process.exit(process.exitCode ?? 0);
} else {
  console.error('usage: node qa.mjs run [task...] | serve | drive STEP...');
  process.exit(2);
}
