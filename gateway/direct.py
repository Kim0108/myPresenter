"""The short path between an operator's browser and the booth (core/src/direct.rs, ui/lib/api/direct.dart).

This server stands in one country, and the relay through it costs a browser in another one two long trips for each
press. So browser and booth also open a WebRTC data channel. The gateway hands on the offer and the answer, for the
relay that this browser holds at that moment. The channel ends with the relay, so revoking a session or handing over
control works as it does without one. No TURN server helps here: it would stand where the relay stands.
"""
import asyncio
import ipaddress
import secrets

from aiohttp import web

ANSWER_SECONDS = 5
MAX_SDP = 12 * 1024
# Offers of one booth's browsers in 10 minutes: one for each connection of the page.
OFFERS = 120
NO_STORE = {"Cache-Control": "no-store"}


def same_place(one, other):
    """Two public addresses of one network. A provider gives a household or a church one IPv6 /64."""
    try:
        one, other = ipaddress.ip_address(one), ipaddress.ip_address(other)
    except ValueError:
        return False
    if one.version == 6 and other.version == 6:
        return int(one) >> 64 == int(other) >> 64
    return one == other


class Direct:
    def __init__(self, gateway):
        self.gateway = gateway
        self.waiting = {}  # offer id -> (booth, answer future)

    def routes(self, app):
        app.router.add_get("/access/direct", self.servers)
        app.router.add_post("/access/direct", self.offer)

    def urls(self):
        return [url for _, urls in self.gateway.laptop.servers for url in urls]

    def target(self, request):
        """The browser's own open relay, and its booth's control connection."""
        gateway = self.gateway
        grant = gateway.browser_grant(request)
        if not grant:
            raise web.HTTPUnauthorized()
        control = gateway.controls.get(grant.booth)
        # Older booths drop their control connection on an unknown event.
        if not grant.target or not control or "direct" not in gateway.plan_features.get(grant.booth, ()):
            raise web.HTTPNotFound()
        return grant, control

    async def servers(self, request):
        """Where the browser asks for its own public address. A booth without this feature answers 404. A page's own
        GET names no Origin, and it changes nothing here."""
        self.target(request)
        stun = ["stun:" + url.removeprefix("turn:").split("?")[0] for url in self.urls()
                if url.startswith("turn:") and url.endswith("transport=udp")]
        return web.json_response({"ice": [{"urls": stun}] if stun else []}, headers=NO_STORE)

    async def offer(self, request):
        gateway = self.gateway
        gateway.check_origin(request)
        grant, control = self.target(request)
        gateway.spend("direct:" + grant.booth, OFFERS, 600)
        try:
            sdp = (await request.json())["sdp"]
        except (ValueError, TypeError, KeyError):
            raise web.HTTPBadRequest() from None
        if not isinstance(sdp, str) or not sdp.startswith("v=0") or not sdp.isascii() or len(sdp) > MAX_SDP:
            raise web.HTTPBadRequest()
        ident = secrets.token_urlsafe(16)
        answer = asyncio.get_running_loop().create_future()
        self.waiting[ident] = grant.booth, answer
        urls = self.urls()
        try:
            await control.send_json({"event": "direct_offer", "id": ident, "session": grant.tunnel, "sdp": sdp,
                                     "near": same_place(gateway.client(request)[1], grant.booth_ip),
                                     **({"turn": {"urls": urls}} if urls else {})})
            reply = await asyncio.wait_for(answer, ANSWER_SECONDS)
        except ConnectionError:
            raise web.HTTPServiceUnavailable() from None
        except TimeoutError:
            raise web.HTTPGatewayTimeout() from None
        finally:
            del self.waiting[ident]
        if not isinstance(reply.get("sdp"), str):
            raise web.HTTPBadRequest() if reply.get("error") == "bad" else web.HTTPServiceUnavailable()
        return web.json_response({"sdp": reply["sdp"]}, headers=NO_STORE)

    def answer(self, booth, data):
        ident = data.get("id")
        waiter = self.waiting.get(ident) if isinstance(ident, str) else None
        # Another booth's answer must not complete this request.
        if waiter and waiter[0] == booth and not waiter[1].done():
            waiter[1].set_result(data)
