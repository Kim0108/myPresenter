import asyncio
import secrets
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from aiohttp.test_utils import TestClient, TestServer

import direct
from access import COOKIE, Gateway

OFFER = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n"
BOOTH = "SAMPLEACCESS123"


class DirectTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        (Path(directory.name) / "index.html").write_text("fixture for myPresenter Web")
        self.gateway = Gateway(":memory:", secrets.token_urlsafe(33), secrets.token_urlsafe(33), "https://access.mypresenter.app")
        self.client = TestClient(TestServer(self.gateway.app(directory.name)))
        await self.client.start_server()
        self.agent = secrets.token_urlsafe(33)
        self.control = await self.client.ws_connect(f"/agent/control/{BOOTH}", headers={
            "Authorization": f"Bearer {self.agent}", "X-Booth-Enrollment": self.gateway.enrollment})
        await self.profile(["direct"])

    async def asyncTearDown(self):
        await self.client.close()
        self.gateway.db.close()

    async def profile(self, features, **profile):
        await self.control.send_json({"name": "Main Hall", "passcode": "05315320", "enabled": True, "planFeatures": features,
                                      "browserControl": True, "controlEpoch": 7, **profile})
        self.assertEqual((await self.control.receive_json(timeout=2))["event"], "state")

    async def session(self):
        async with self.client.post("/access/session", headers={"Origin": self.gateway.origin},
                                    json={"accessId": BOOTH, "passcode": "05315320", "control": True}) as reply:
            self.assertEqual(reply.status, 204)
            # The address of the operator app hands on only the paths it knows.
            return {"Host": "access.mypresenter.app", "Origin": self.gateway.origin, "Cookie": f"{COOKIE}={reply.cookies[COOKIE].value}"}

    async def event(self, name):
        while True:
            event = await self.control.receive_json(timeout=2)
            if event["event"] == name:
                return event

    async def relay(self, headers):
        """A browser that has joined its booth over the relay."""
        opening = asyncio.create_task(self.client.ws_connect("/access/core", headers=headers))
        opened = await self.event("open")
        booth = await self.client.ws_connect("/agent/core", headers={"Authorization": f"Bearer {self.agent}", "X-Booth-Session": opened["session"]})
        browser = await opening
        await self.event("state")
        return browser, booth, opened["session"]

    def offer(self, headers, body=None):
        return asyncio.create_task(self.client.post("/access/direct", headers=headers, json={"sdp": OFFER} if body is None else body))

    async def status(self, headers, method="get"):
        async with getattr(self.client, method)("/access/direct", headers=headers, **({"json": {"sdp": OFFER}} if method == "post" else {})) as reply:
            return reply.status

    async def test_the_offer_names_the_relay_of_this_browser_and_the_answer_comes_back(self):
        self.gateway.laptop.servers = [(b"x", ["turn:192.0.2.7:3478?transport=udp", "turn:192.0.2.7:3478?transport=tcp"]),
                                       (b"y", ["turns:turn.example.org:443?transport=tcp"])]
        headers = await self.session()
        _, _, session = await self.relay(headers)
        async with self.client.get("/access/direct", headers=headers) as reply:
            self.assertEqual(reply.headers["Cache-Control"], "no-store")
            self.assertEqual(await reply.json(), {"ice": [{"urls": ["stun:192.0.2.7:3478"]}]})
        for answer, status in (({"sdp": "v=0\r\nanswer"}, 200), ({"error": "off"}, 503), ({"error": "bad"}, 400), ({"sdp": 5}, 503)):
            pending = self.offer(headers)
            asked = await self.event("direct_offer")
            self.assertEqual((asked["session"], asked["sdp"], asked["near"]), (session, OFFER, True))
            self.assertEqual(asked["turn"]["urls"][0], "turn:192.0.2.7:3478?transport=udp")
            await self.control.send_json({"event": "direct_answer", "id": "another", "sdp": "v=0"})
            await self.control.send_json({"event": "direct_answer", "id": asked["id"], **answer})
            async with await pending as reply:
                self.assertEqual(reply.status, status)
                if status == 200:
                    self.assertEqual(await reply.json(), answer)
        self.assertFalse(self.gateway.direct.waiting)

    async def test_only_a_browser_with_an_open_relay_and_a_booth_that_knows_it_may_ask(self):
        headers = await self.session()
        for method in ("get", "post"):
            self.assertEqual(await self.status(headers, method), 404, "no relay yet")
        browser, _, _ = await self.relay(headers)
        for method in ("get", "post"):
            self.assertEqual(await self.status({k: v for k, v in headers.items() if k != "Cookie"}, method), 401)
        page = {k: v for k, v in headers.items() if k != "Origin"}  # a browser names the origin only with a POST
        self.assertEqual(await self.status(page), 200)
        for other in (page, headers | {"Origin": "https://example.org"}):
            self.assertEqual(await self.status(other, "post"), 403)
        for body in ({}, [], {"sdp": 1}, {"sdp": "hello"}, {"sdp": "v=0" + "x" * direct.MAX_SDP}):
            async with await self.offer(headers, body) as reply:
                self.assertEqual(reply.status, 400)
        # An older booth drops its control connection on an unknown event.
        await self.profile(["laptop"])
        for method in ("get", "post"):
            self.assertEqual(await self.status(headers, method), 404)
        await self.profile(["direct"])
        self.assertEqual(await self.status(headers), 200)
        await browser.close()
        for _ in range(100):
            if await self.status(headers) == 404:
                break
            await asyncio.sleep(0.01)
        self.assertEqual(await self.status(headers, "post"), 404)

    async def test_a_booth_that_does_not_answer_and_too_many_offers(self):
        headers = await self.session()
        await self.relay(headers)
        with mock.patch.object(direct, "ANSWER_SECONDS", 0.05):
            self.assertEqual(await self.status(headers, "post"), 504)
        with mock.patch.object(direct, "OFFERS", 1):
            self.assertEqual(await self.status(headers, "post"), 429)

    def test_one_network(self):
        for one, other, same in (("192.0.2.7", "192.0.2.7", True), ("192.0.2.7", "192.0.2.8", False),
                                 ("2001:db8:1:2::5", "2001:db8:1:2:9::1", True), ("2001:db8:1:2::5", "2001:db8:1:3::5", False),
                                 ("2001:db8::1", "192.0.2.7", False), ("", "", False)):
            self.assertEqual(direct.same_place(one, other), same, (one, other))


if __name__ == "__main__":
    unittest.main()
