"""The public demo booth, https://mypresenter.app/try/: each visitor gets a myPresenter of their own.
The page and every file of it are the ones that access.mypresenter.app serves. Its commit names the core that a booth starts
(releases/<commit>, made by release.sh), so the demo is always the released app. This service hands out the booths
(mypresenter-demo-box@.service, box.sh), carries the connection of the browser to them and ends them."""
import asyncio, ipaddress, json, os, re, secrets, time
from pathlib import Path
from aiohttp import ClientSession, ClientTimeout, UnixConnector, WSMsgType, web

WEB, HOME, RUN = Path(os.environ['WEB']), Path(os.environ['DEMO']), Path(os.environ['RUN'])
ORIGIN = os.environ['ORIGIN']
IDLE = int(os.environ.get('IDLE', 5 * 60))  # seconds without activity
LEFT, PER_ADDRESS = 90, 3  # seconds after the page closed, booths for one address
booths, visits, ended, refused = {}, {}, {}, {}
now = time.monotonic

class Booth:
    def __init__(self, folder, pipe, address):
        self.folder, self.pipe, self.address = folder, pipe, address
        self.start = self.used = self.left = now()
        self.browsers = set()
        self.http = ClientSession(connector=UnixConnector(str(folder / 'web.sock')), timeout=ClientTimeout(total=5))
        self.ready = asyncio.create_task(self.wait())
    async def wait(self):
        while now() - self.start < 30:
            try:
                async with self.http.get('http://booth/ready') as r:
                    if r.status == 200: return True
            except OSError: pass
            except Exception as e: print('booth', type(e).__name__, flush=True)
            await asyncio.sleep(0.05)
        return False

def build(): return json.loads((WEB / 'build-info.json').read_text())
def network(r):
    ip = ipaddress.ip_address(r.headers.get('X-Real-IP', '127.0.0.1'))
    return str(ip if ip.version == 4 else ipaddress.ip_network((ip, 64), strict=False))
def own(r):
    if r.headers.get('Origin') != ORIGIN: raise web.HTTPForbidden()
    return r.cookies.get('booth', '')

def free():
    taken = {b.folder for b in booths.values()}
    for pipe in sorted(RUN.glob('[0-9]*/go')):
        if pipe.parent in taken: continue
        try: yield pipe.parent, os.open(pipe, os.O_WRONLY | os.O_NONBLOCK)  # refused while no booth waits there
        except OSError: continue

async def end(token, reason):
    b = booths.pop(token, None)
    if not b: return
    ended[token] = reason; b.ready.cancel(); os.close(b.pipe)  # the booth ends with its pipe
    print('end', reason, f'{now() - b.start:.0f} s', f'{len(booths)} left', flush=True)
    for ws in list(b.browsers): asyncio.create_task(ws.close(code=1008))
    await b.http.close()

async def page(r):
    token = r.cookies.get('booth', '')
    if token not in booths:
        token = secrets.token_urlsafe(24); visits[token] = now()
        while len(visits) > 5000: visits.pop(next(iter(visits)))
    html = (WEB / 'index.html').read_text()
    for old, new in [('<base href="/">', '<base href="/try/">'), ('href="/favicon.ico"', 'href="favicon.ico"'),
                     ('<title>myPresenter</title>', '<title>Try myPresenter in your browser</title><link rel="canonical" href="https://mypresenter.app/try/">'),
                     ('content="Connect to the booth to preview slides and control live outputs in myPresenter."',
                      'content="The real myPresenter with a sample service. Show songs, Bible verses and slides on three screens. No account and nothing to install."'),
                     ('<script src="flutter_bootstrap.js"', '<script src="demo.js"></script>\n  <script src="flutter_bootstrap.js"')]:
        if html.count(old) != 1: raise RuntimeError(f'index.html of the Web app changed: {old}')
        html = html.replace(old, new)
    resp = web.Response(text=html, content_type='text/html', headers={'Cache-Control': 'no-store',
        'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp',
        'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
            "font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"})
    resp.set_cookie('booth', token, path='/', httponly=True, secure=ORIGIN.startswith('https'), samesite='Lax')
    return resp

async def script(r): return web.FileResponse(Path(__file__).with_name('demo.js'), headers={'Cache-Control': 'no-cache'})

async def resume(r):
    # The app asks every 3 s until it hears true or false. 503 is only for a fault: waiting for a place is none.
    token = own(r)
    if token not in booths:
        # False ends the asking and opens the sign-in form of the app, so the card of demo.js has to cover it first (status).
        if token not in visits: return web.json_response(None if token in ended else {'authenticated': False})
        commit, address = build()['commit'], network(r)
        zone = r.cookies.get('zone', '').replace('%2F', '/')
        if not re.fullmatch(r'[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+){0,2}', zone): zone = 'UTC'
        if not (HOME / 'releases' / commit / 'mypresenter').is_file(): refused[token] = 'update'
        elif sum(b.address == address for b in booths.values()) >= PER_ADDRESS: refused[token] = 'address'
        elif not (place := next(free(), None)): refused[token] = 'full'
        else:
            os.write(place[1], f'{commit} {zone}\n'.encode())
            booths[token] = Booth(*place, address); visits.pop(token); refused.pop(token, None)
            print('start', place[0].name, f'{len(booths)} in use', flush=True)
        if token in refused: return web.json_response(None, status=503 if refused[token] == 'update' else 200)
    b = booths[token]
    try: ready = await asyncio.wait_for(asyncio.shield(b.ready), 4.5)  # the app asks again after 5 s
    except TimeoutError: return web.json_response(None, status=503)
    if not ready: await end(token, 'fault'); return web.json_response(None, status=503)
    return web.json_response({'authenticated': True, 'transferred': True})

async def core(r):
    token = own(r); b = booths.get(token)
    ws = web.WebSocketResponse(heartbeat=20, max_msg_size=16 * 2**20, compress=False); await ws.prepare(r)
    if not b or len(b.browsers) >= 4: await ws.close(code=1008); return ws
    b.browsers.add(ws)
    try:
        async with b.http.ws_connect('http://booth/access/core', max_msg_size=64 * 2**20, timeout=30) as inner:
            async def pump(a, z):
                async for m in a:
                    if m.type != WSMsgType.BINARY: break
                    await z.send_bytes(m.data)
            both = [asyncio.create_task(pump(ws, inner)), asyncio.create_task(pump(inner, ws))]
            await asyncio.wait(both, return_when=asyncio.FIRST_COMPLETED)
            for t in both: t.cancel()
    except Exception as e: print('connection', type(e).__name__, flush=True)
    finally: b.browsers.discard(ws); b.left = now(); await ws.close(code=1013 if token in booths else 1008)
    return ws

async def used(r):
    if b := booths.get(own(r)): b.used = now()
    return web.Response(status=204)

async def status(r):
    token = r.cookies.get('booth', ''); info = build(); taken = len(booths)
    state = 'running' if token in booths else refused.get(token, 'ready') if token in visits or not token else 'ended'
    return web.json_response({'state': state, 'reason': ended.pop(token, None), 'closes': round(IDLE - (now() - booths[token].used)) if token in booths else None, 'version': info['version'], 'commit': info['commit'],
        'core': (HOME / 'releases' / info['commit'] / 'mypresenter').is_file(), 'used': taken, 'booths': len(list(RUN.glob('[0-9]*/go')))},
        headers={'Cache-Control': 'no-store'})

async def nothing(r): own(r); return web.Response(status=204)
async def handover(r): own(r); return web.json_response({})

async def watch(app):
    async def loop():
        while True:
            await asyncio.sleep(5); t = now()
            for token, b in list(booths.items()):
                if t - b.used > IDLE: await end(token, 'idle')
                elif not b.browsers and t - b.left > LEFT: await end(token, 'left')
            for d in (ended, refused):
                while len(d) > 2000: d.pop(next(iter(d)))
    task = asyncio.create_task(loop()); yield
    task.cancel()
    for token in list(booths): await end(token, 'update')

app = web.Application(client_max_size=2**16); app.cleanup_ctx.append(watch)
app.add_routes([web.get('/try/', page), web.get('/try/demo.js', script), web.get('/try/status', status), web.post('/try/used', used),
    web.post('/access/resume', resume), web.get('/access/core', core), web.post('/access/control', handover),
    web.post('/access/session', nothing), web.delete('/access/session', nothing)])
web.run_app(app, host='127.0.0.1', port=int(os.environ['PORT']), access_log=None, print=None, shutdown_timeout=3)
