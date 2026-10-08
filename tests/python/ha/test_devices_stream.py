"""The relay a device plays through: /api/casaui/device/stream/<token>.

A page served over https cannot fetch a local http address, and an <audio>
element cannot send Home Assistant's token. So Home Assistant fetches what a
device's media player was asked to play and hands it on, to anyone who has the
random token that stands for that one address.

The source is answered by `aioclient_mock`, and in two tests by a small server
on this machine; nothing here opens a connection to anywhere else.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncGenerator, Awaitable, Callable
import contextlib
import gzip
from typing import TYPE_CHECKING, Any

import aiohttp
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
import pytest
from pytest_homeassistant_custom_component.test_util.aiohttp import (
    AiohttpClientMocker,
    AiohttpClientMockResponse,
)
from pytest_homeassistant_custom_component.typing import ClientSessionGenerator
from yarl import URL

from custom_components.casaui.devices import STREAM_LIFETIME_SECONDS, STREAM_URL_PREFIX, DevicesController

if TYPE_CHECKING:
    # For the annotations only. At run time `conftest` may be another folder's.
    from conftest import FakeTime

DEVICE_ID = "0123456789abcdef0123456789abcdef"
# The one header the relay adds for the source: send it as it is, not packed.
AS_IT_IS = {"Accept-Encoding": "identity"}
# Music Assistant's stream server, somewhere on the local network.
SOURCE = "http://192.0.2.10:8097/flow.mp3"
NEXT_SOURCE = "http://192.0.2.10:8097/next.mp3"

# One page of a real source: what it answers to a request.
Page = Callable[[web.Request], Awaitable[web.StreamResponse]]
# Starts a real source from its pages by path: `source = await start_source({"/song.wav": page})`.
SourceStarter = Callable[[dict[str, Page]], Awaitable[TestServer]]


# In both fixtures `aioclient_mock` comes before `devices`, so whatever session
# Home Assistant makes to fetch with is the mocked one.


@pytest.fixture
def stream_path(aioclient_mock: AiohttpClientMocker, devices: DevicesController, clock: FakeTime) -> str:
    """The path the kitchen tablet was handed for the last thing it was asked to play."""
    devices.async_register(DEVICE_ID, "Kitchen tablet")
    return devices.relay_path(DEVICE_ID, SOURCE)


@pytest.fixture
async def listener(
    aioclient_mock: AiohttpClientMocker, devices: DevicesController, hass_client_no_auth: ClientSessionGenerator
) -> TestClient:
    """A browser that is not signed in to Home Assistant, as an <audio> element is."""
    return await hass_client_no_auth()


@pytest.fixture
async def start_source() -> AsyncGenerator[SourceStarter]:
    """Starts a real source on this machine, for what the mocked one cannot show.

    The mocked source neither packs its answer nor counts its bytes, and it
    never sends the relay elsewhere. A source started here is closed when the
    test ends.
    """
    started: list[TestServer] = []

    async def start(pages: dict[str, Page]) -> TestServer:
        application = web.Application()
        for path, page in pages.items():
            application.router.add_get(path, page)
        source = TestServer(application)
        await source.start_server()
        started.append(source)
        return source

    yield start

    for source in started:
        await source.close()


def asked_of_the_source(aioclient_mock: AiohttpClientMocker) -> list[tuple[str, dict[str, str]]]:
    """Every request the relay made, oldest first: the address and the headers it carried."""
    return [(str(url), dict(headers)) for _method, url, _data, headers in aioclient_mock.mock_calls]


class WatchedSource(AiohttpClientMockResponse):
    """A source that can break or never end, and that says when the relay let go of it.

    The harness's own answer hands its whole body over at once and has a
    release() that does nothing, so it can show neither. Use it with
    `aioclient_mock.get(SOURCE, side_effect=source.answer)`.

    It sends its chunks in order. After the last one it ends, or raises
    `breaks_with`, or with `never_ends` starts over with the first.
    """

    def __init__(
        self,
        *chunks: bytes,
        breaks_with: Exception | None = None,
        never_ends: bool = False,
        status: int = 200,
    ) -> None:
        super().__init__("get", URL(SOURCE), status=status, headers={"Content-Type": "audio/mpeg"})
        self._chunks = chunks
        self._sent = 0
        self._breaks_with = breaks_with
        self._never_ends = never_ends
        # Set once the relay gave the connection back.
        self.released = asyncio.Event()

    async def answer(self, _method: str, _url: URL, _data: Any) -> WatchedSource:
        """What aioclient_mock calls to get the answer to a request."""
        return self

    # The relay reads `answer.content.iter_chunked(size)`; all three are this object.
    @property
    def content(self) -> WatchedSource:
        return self

    def iter_chunked(self, _size: int) -> WatchedSource:
        return self

    def __aiter__(self) -> WatchedSource:
        return self

    async def __anext__(self) -> bytes:
        # Lets the server and the listener run between two chunks.
        await asyncio.sleep(0)
        if self._sent == len(self._chunks):
            if self._breaks_with is not None:
                raise self._breaks_with
            if not self._never_ends:
                raise StopAsyncIteration
            self._sent = 0
        chunk = self._chunks[self._sent]
        self._sent += 1
        return chunk

    def release(self) -> None:
        self.released.set()


# ── Who is answered ──────────────────────────────────────────────────────────
#
# What makes and ends a token (how long it is, a device forgotten or gone quiet)
# is pinned on the controller itself, in test_devices_controller.py. Here: what
# someone who asks with a token is answered.


async def test_a_live_token_plays_what_the_device_was_asked_to_play_without_a_sign_in(
    listener: TestClient, stream_path: str, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(SOURCE, content=b"an mp3, in bytes", headers={"Content-Type": "audio/mpeg"})

    answer = await listener.get(stream_path)

    assert answer.status == 200
    assert await answer.read() == b"an mp3, in bytes"
    assert asked_of_the_source(aioclient_mock) == [(SOURCE, AS_IT_IS)]


async def test_a_token_nobody_was_given_is_not_found_and_nothing_is_fetched(
    listener: TestClient, stream_path: str, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(SOURCE, content=b"an mp3, in bytes")

    answer = await listener.get(f"{STREAM_URL_PREFIX}/a-token-nobody-was-given")

    assert answer.status == 404
    assert asked_of_the_source(aioclient_mock) == []


async def test_a_token_works_for_twelve_hours_and_not_a_second_longer(
    listener: TestClient, stream_path: str, clock: FakeTime, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(SOURCE, content=b"an mp3, in bytes")

    clock.advance(STREAM_LIFETIME_SECONDS)
    on_the_hour = await listener.get(stream_path)
    clock.advance(1)
    a_second_later = await listener.get(stream_path)

    assert STREAM_LIFETIME_SECONDS == 12 * 60 * 60
    assert (on_the_hour.status, a_second_later.status) == (200, 404)
    assert len(asked_of_the_source(aioclient_mock)) == 1


async def test_a_token_is_good_for_every_request_until_it_is_replaced(
    listener: TestClient, stream_path: str, aioclient_mock: AiohttpClientMocker
) -> None:
    # A player asks again to seek, and again after a pause: the token is not used up.
    aioclient_mock.get(SOURCE, content=b"an mp3, in bytes")

    first = await listener.get(stream_path)
    again = await listener.get(stream_path)

    assert (first.status, again.status) == (200, 200)
    assert asked_of_the_source(aioclient_mock) == [(SOURCE, AS_IT_IS), (SOURCE, AS_IT_IS)]


async def test_the_next_thing_played_takes_the_place_of_the_token_before_it(
    listener: TestClient, devices: DevicesController, stream_path: str, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(SOURCE, content=b"the first song")
    aioclient_mock.get(NEXT_SOURCE, content=b"the next song")

    next_path = devices.relay_path(DEVICE_ID, NEXT_SOURCE)
    before = await listener.get(stream_path)
    after = await listener.get(next_path)

    assert before.status == 404
    assert (after.status, await after.read()) == (200, b"the next song")


# ── What passes through ──────────────────────────────────────────────────────


async def test_the_headers_a_player_needs_pass_and_the_source_s_other_headers_do_not(
    listener: TestClient, stream_path: str, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(
        SOURCE,
        content=b"hello world",
        headers={
            "Content-Type": "audio/mpeg",
            "Content-Length": "11",
            "Accept-Ranges": "bytes",
            "Cache-Control": "public, max-age=3600",
            "Set-Cookie": "session=sample",
            "ETag": '"sample"',
            "X-Powered-By": "Sample",
        },
    )

    answer = await listener.get(stream_path)

    assert answer.headers["Content-Type"] == "audio/mpeg"
    assert answer.headers["Content-Length"] == "11"
    assert answer.headers["Accept-Ranges"] == "bytes"
    # Never kept by the browser, whatever the source says: the token is replaced with the next thing played.
    assert answer.headers.getall("Cache-Control") == ["no-store"]
    assert [name for name in ("Set-Cookie", "ETag", "X-Powered-By") if name in answer.headers] == []
    assert await answer.read() == b"hello world"


async def test_a_range_is_asked_of_the_source_and_its_partial_answer_kept(
    listener: TestClient, stream_path: str, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(
        SOURCE,
        status=206,
        content=b"world",
        headers={
            "Content-Type": "audio/mpeg",
            "Content-Length": "5",
            "Content-Range": "bytes 6-10/11",
            "Accept-Ranges": "bytes",
        },
    )

    answer = await listener.get(stream_path, headers={"Range": "bytes=6-"})

    assert asked_of_the_source(aioclient_mock) == [(SOURCE, {**AS_IT_IS, "Range": "bytes=6-"})]
    assert answer.status == 206
    assert answer.headers["Content-Range"] == "bytes 6-10/11"
    assert answer.headers["Content-Length"] == "5"
    assert await answer.read() == b"world"


async def test_nothing_else_the_listener_sends_reaches_the_source(
    listener: TestClient, stream_path: str, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(SOURCE, content=b"an mp3, in bytes")

    await listener.get(
        stream_path,
        headers={"Authorization": "Bearer sample-token", "Cookie": "session=sample", "Referer": "https://ha.example/"},
    )

    assert asked_of_the_source(aioclient_mock) == [(SOURCE, AS_IT_IS)]


async def test_a_stream_with_no_length_arrives_whole_however_many_chunks_it_takes(
    listener: TestClient, stream_path: str, aioclient_mock: AiohttpClientMocker
) -> None:
    # 150 KiB: the relay reads 64 KiB at a time.
    radio = bytes(range(256)) * 600
    aioclient_mock.get(SOURCE, content=radio, headers={"Content-Type": "audio/aac"})

    answer = await listener.get(stream_path)

    assert answer.status == 200
    assert "Content-Length" not in answer.headers
    assert await answer.read() == radio


@pytest.mark.parametrize(
    "content_type",
    [
        "text/html; charset=utf-8",
        "application/xhtml+xml",
        "image/svg+xml",
        "text/javascript",
        "application/json",
        "text/plain",
    ],
)
async def test_a_source_that_answers_with_anything_but_sound_or_video_is_not_relayed(
    listener: TestClient, stream_path: str, aioclient_mock: AiohttpClientMocker, content_type: str
) -> None:
    # The relay answers from Home Assistant's own address without a sign-in. A
    # web page or a script handed on from a source would be one of Home
    # Assistant's own for a browser, with the reach of whoever is signed in.
    web_page = b"<!doctype html><script>/* would run as Home Assistant's own */</script>"
    aioclient_mock.get(SOURCE, content=web_page, headers={"Content-Type": content_type})

    answer = await listener.get(stream_path)

    assert answer.status == 502
    assert web_page not in await answer.read()


@pytest.mark.parametrize(
    "content_type",
    ["audio/mpeg", "AUDIO/AAC; codecs=mp4a.40.2", "video/mp4", "application/ogg", "application/octet-stream", None],
)
async def test_sound_and_video_pass_marked_as_nothing_a_browser_may_run(
    listener: TestClient, stream_path: str, aioclient_mock: AiohttpClientMocker, content_type: str | None
) -> None:
    # A source that names no type at all is an old radio server: it passes too.
    aioclient_mock.get(SOURCE, content=b"an mp3, in bytes", headers={"Content-Type": content_type} if content_type else {})

    answer = await listener.get(stream_path)

    assert answer.status == 200
    assert await answer.read() == b"an mp3, in bytes"
    # Whatever the bytes turn out to be, a browser neither guesses another
    # kind for them nor runs them as a page of Home Assistant.
    assert answer.headers["X-Content-Type-Options"] == "nosniff"
    assert answer.headers["Content-Security-Policy"] == "sandbox; default-src 'none'"


# ── When the source does not play along ──────────────────────────────────────


# 204: only a whole answer (200) or a part of one (206) is handed on, not every answer that is no error.
@pytest.mark.parametrize("status", [204, 404, 416, 500])
async def test_a_source_that_refuses_is_a_bad_gateway_and_its_own_answer_stays_behind(
    listener: TestClient, stream_path: str, aioclient_mock: AiohttpClientMocker, status: int
) -> None:
    aioclient_mock.get(SOURCE, status=status, content=b"the source's own error page")

    answer = await listener.get(stream_path)

    assert answer.status == 502
    assert await answer.read() == b""


@pytest.mark.parametrize(
    "failure",
    [aiohttp.ClientConnectionError("connection refused"), TimeoutError("no answer in time")],
    ids=["refused", "timed out"],
)
async def test_a_source_that_cannot_be_reached_is_a_bad_gateway_with_the_reason_in_the_debug_log(
    listener: TestClient,
    stream_path: str,
    aioclient_mock: AiohttpClientMocker,
    caplog: pytest.LogCaptureFixture,
    failure: Exception,
) -> None:
    aioclient_mock.get(SOURCE, exc=failure)

    answer = await listener.get(stream_path)

    assert answer.status == 502
    assert f"The stream for a Casa UI device could not be opened: {failure}" in caplog.text


async def test_a_source_has_ten_seconds_to_connect_and_a_minute_of_silence_but_no_limit_on_the_whole(
    listener: TestClient, stream_path: str, aioclient_mock: AiohttpClientMocker, monkeypatch: pytest.MonkeyPatch
) -> None:
    # A radio plays for hours: a limit on the whole answer would cut it off, and
    # the session's own default is such a limit, of five minutes.
    aioclient_mock.get(SOURCE, content=b"an mp3, in bytes")
    patience: list[aiohttp.ClientTimeout | None] = []
    answer_as_mocked = aioclient_mock.match_request

    async def noting_the_patience(method: str, url: URL, **how: Any) -> AiohttpClientMockResponse:
        """The mocked session's request, which keeps no note of the timeout by itself."""
        patience.append(how.get("timeout"))
        return await answer_as_mocked(method, url, **how)

    # Set before the first request: Home Assistant makes its session at that
    # request, around the mock's request function as it is at that moment.
    monkeypatch.setattr(aioclient_mock, "match_request", noting_the_patience)

    await listener.get(stream_path)

    assert patience == [aiohttp.ClientTimeout(total=None, connect=10, sock_connect=10, sock_read=60)]


async def test_the_connection_to_a_source_that_refused_is_given_back(
    listener: TestClient, stream_path: str, aioclient_mock: AiohttpClientMocker
) -> None:
    source = WatchedSource(b"not here", status=404)
    aioclient_mock.get(SOURCE, side_effect=source.answer)

    answer = await listener.get(stream_path)

    assert answer.status == 502
    assert source.released.is_set()


async def test_a_source_that_breaks_mid_stream_ends_the_answer_and_its_connection_is_given_back(
    listener: TestClient, stream_path: str, aioclient_mock: AiohttpClientMocker
) -> None:
    source = WatchedSource(b"the first seconds", breaks_with=aiohttp.ClientPayloadError("the source went away"))
    aioclient_mock.get(SOURCE, side_effect=source.answer)

    answer = await listener.get(stream_path)
    # The answer had begun as a good one; the listener sees it cut short, not
    # ended as if it were whole. That is today's way, and it comes from the
    # error leaving the view (the known defect of the next test): a fix that
    # ends the answer quietly changes what a player sees, and fails here.
    with pytest.raises(aiohttp.ClientPayloadError):
        await answer.read()

    assert answer.status == 200
    assert source.released.is_set()


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason=(
        "Known defect: only opening the source is guarded (devices.py, DeviceStreamView.get). A source that fails "
        "after its first bytes raises out of the view, so every broken stream is an 'Error handling request' with "
        "a traceback in Home Assistant's log"
    ),
)
async def test_a_source_that_breaks_mid_stream_is_not_an_error_in_the_log(
    listener: TestClient, stream_path: str, aioclient_mock: AiohttpClientMocker, caplog: pytest.LogCaptureFixture
) -> None:
    source = WatchedSource(b"the first seconds", breaks_with=aiohttp.ClientPayloadError("the source went away"))
    aioclient_mock.get(SOURCE, side_effect=source.answer)

    answer = await listener.get(stream_path)
    # Read to the end, however the answer ends; today it is cut short.
    with contextlib.suppress(aiohttp.ClientPayloadError):
        await answer.read()

    assert [record.getMessage() for record in caplog.records if record.levelname == "ERROR"] == []


async def test_when_the_listener_leaves_an_endless_source_is_let_go(
    listener: TestClient, stream_path: str, aioclient_mock: AiohttpClientMocker
) -> None:
    source = WatchedSource(b"radio " * 4096, never_ends=True)
    aioclient_mock.get(SOURCE, side_effect=source.answer)

    answer = await listener.get(stream_path)
    assert await answer.content.readexactly(6) == b"radio "
    answer.close()

    # Times out if the relay goes on fetching for nobody.
    async with asyncio.timeout(10):
        await source.released.wait()


async def test_a_source_that_compresses_its_answer_arrives_whole(
    devices: DevicesController, start_source: SourceStarter, hass_client_no_auth: ClientSessionGenerator
) -> None:
    song = bytes(range(256)) * 40

    async def song_as_asked(request: web.Request) -> web.Response:
        """Packs the song for whoever says it can unpack it, as a web server does."""
        if "gzip" not in request.headers.get("Accept-Encoding", ""):
            return web.Response(body=song, content_type="audio/wav")
        return web.Response(
            body=gzip.compress(song), headers={"Content-Type": "audio/wav", "Content-Encoding": "gzip"}
        )

    source = await start_source({"/song.wav": song_as_asked})
    devices.async_register(DEVICE_ID, "Kitchen tablet")
    path = devices.relay_path(DEVICE_ID, str(source.make_url("/song.wav")))

    listener = await hass_client_no_auth()
    answer = await listener.get(path)

    assert await answer.read() == song


async def test_a_source_that_packs_its_answer_unasked_still_arrives_whole(
    devices: DevicesController, start_source: SourceStarter, hass_client_no_auth: ClientSessionGenerator
) -> None:
    song = bytes(range(256)) * 40

    async def song_always_packed(request: web.Request) -> web.Response:
        return web.Response(
            body=gzip.compress(song), headers={"Content-Type": "audio/wav", "Content-Encoding": "gzip"}
        )

    source = await start_source({"/song.wav": song_always_packed})
    devices.async_register(DEVICE_ID, "Kitchen tablet")
    path = devices.relay_path(DEVICE_ID, str(source.make_url("/song.wav")))

    listener = await hass_client_no_auth()
    answer = await listener.get(path)

    # The length the source named is that of the packed bytes: it is left out.
    assert "Content-Length" not in answer.headers
    assert await answer.read() == song


async def test_a_source_that_sends_the_relay_elsewhere_is_followed_there(
    devices: DevicesController, start_source: SourceStarter, hass_client_no_auth: ClientSessionGenerator
) -> None:
    # Posture, for the permissions work: the relay goes wherever the source
    # sends it. A rule about which addresses Home Assistant may fetch would
    # have to hold at every hop, not only for the address the player was given.
    async def moved(request: web.Request) -> web.Response:
        raise web.HTTPFound("/elsewhere.mp3")

    async def song(request: web.Request) -> web.Response:
        return web.Response(body=b"an mp3, in bytes", content_type="audio/mpeg")

    source = await start_source({"/flow.mp3": moved, "/elsewhere.mp3": song})
    devices.async_register(DEVICE_ID, "Kitchen tablet")
    path = devices.relay_path(DEVICE_ID, str(source.make_url("/flow.mp3")))

    listener = await hass_client_no_auth()
    answer = await listener.get(path)

    assert (answer.status, await answer.read()) == (200, b"an mp3, in bytes")
