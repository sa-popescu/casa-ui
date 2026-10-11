"""The cover relay of the music library (music_images.py): its two sizes.

A cover is served at the small size unless the request names the large one,
the two are kept apart in the cache, and nothing but those two sizes ever
reaches Music Assistant. The fetch is a fake: no network is touched.
"""

from __future__ import annotations

import pytest

# music_images.py imports aiohttp, which a Windows Python may not have.
pytest.importorskip("aiohttp", exc_type=ImportError)

from casaui_plain.music_images import (  # noqa: E402
    IMAGE_SIZE,
    IMAGE_SIZES,
    LARGE_IMAGE_SIZE,
    MusicImageCache,
    MusicImageSessions,
    MusicImageView,
    async_fetch_from_imageproxy,
    image_size_of,
)

IMAGE_ID = "ab" * 32
OTHER_ID = "cd" * 32
JPEG = b"\xff\xd8\xff" + b"cover"


class FakeFetch:
    """Stands for Music Assistant's imageproxy: remembers what was asked."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, int]] = []

    async def __call__(self, image_id: str, size: int) -> bytes | None:
        self.calls.append((image_id, size))
        # The size is in the bytes, so a test can tell the two covers apart.
        return JPEG + str(size).encode()


async def _active(_user_id: str) -> bool:
    return True


def _view() -> tuple[MusicImageView, FakeFetch, str]:
    fetch = FakeFetch()
    sessions = MusicImageSessions()
    cache = MusicImageCache(fetch)
    cache.remember(IMAGE_ID)
    return MusicImageView(sessions, cache, _active), fetch, sessions.session_for("user-1")


def test_the_sizes_are_the_small_one_and_the_large_one() -> None:
    assert IMAGE_SIZES == (IMAGE_SIZE, LARGE_IMAGE_SIZE)
    assert IMAGE_SIZE < LARGE_IMAGE_SIZE


@pytest.mark.parametrize(
    ("asked", "served"),
    [
        (None, IMAGE_SIZE),
        (str(LARGE_IMAGE_SIZE), LARGE_IMAGE_SIZE),
        # Anything else is not a size: not the small one by another name, not
        # a size of the browser's own choosing.
        (str(IMAGE_SIZE), None),
        ("", None),
        ("large", None),
        ("4096", None),
        ("512px", None),
        ("-1", None),
    ],
)
def test_a_request_asks_for_the_small_cover_or_names_the_large_one(asked: str | None, served: int | None) -> None:
    assert image_size_of(asked) == served


async def test_a_cover_is_served_small_unless_the_large_one_is_asked_for() -> None:
    view, fetch, session = _view()

    small = await view.async_handle(session, IMAGE_ID)
    large = await view.async_handle(session, IMAGE_ID, str(LARGE_IMAGE_SIZE))

    assert small.status == 200 and small.body == JPEG + str(IMAGE_SIZE).encode()
    assert large.status == 200 and large.body == JPEG + str(LARGE_IMAGE_SIZE).encode()
    assert small.content_type == large.content_type == "image/jpeg"
    assert fetch.calls == [(IMAGE_ID, IMAGE_SIZE), (IMAGE_ID, LARGE_IMAGE_SIZE)]


async def test_each_size_is_fetched_once_and_then_kept() -> None:
    view, fetch, session = _view()

    for _ in range(3):
        await view.async_handle(session, IMAGE_ID)
        await view.async_handle(session, IMAGE_ID, str(LARGE_IMAGE_SIZE))

    assert fetch.calls == [(IMAGE_ID, IMAGE_SIZE), (IMAGE_ID, LARGE_IMAGE_SIZE)]


@pytest.mark.parametrize("size", ["4096", "large", "", "1", str(IMAGE_SIZE)])
async def test_a_size_that_is_not_the_large_one_is_not_served_and_not_fetched(size: str) -> None:
    view, fetch, session = _view()

    response = await view.async_handle(session, IMAGE_ID, size)

    assert response.status == 404
    assert fetch.calls == []


async def test_the_large_size_opens_nothing_the_small_one_does_not() -> None:
    view, fetch, session = _view()

    # An id no library answer handed out, and a session nobody was given.
    unknown_id = await view.async_handle(session, OTHER_ID, str(LARGE_IMAGE_SIZE))
    unknown_session = await view.async_handle("x" * 43, IMAGE_ID, str(LARGE_IMAGE_SIZE))

    assert unknown_id.status == 404
    assert unknown_session.status == 404
    assert fetch.calls == []


async def test_a_cover_that_is_missing_at_one_size_is_still_asked_for_at_the_other() -> None:
    calls: list[tuple[str, int]] = []

    async def fetch(image_id: str, size: int) -> bytes | None:
        calls.append((image_id, size))
        return None if size == LARGE_IMAGE_SIZE else JPEG

    cache = MusicImageCache(fetch)
    cache.remember(IMAGE_ID)

    assert await cache.async_get(IMAGE_ID, LARGE_IMAGE_SIZE) is None
    assert await cache.async_get(IMAGE_ID, IMAGE_SIZE) == (JPEG, "image/jpeg")
    # The large one is not asked for again so soon; the small one is kept.
    assert await cache.async_get(IMAGE_ID, LARGE_IMAGE_SIZE) is None
    assert calls == [(IMAGE_ID, LARGE_IMAGE_SIZE), (IMAGE_ID, IMAGE_SIZE)]


@pytest.mark.parametrize("size", [0, 64, 1024, 4096, -512])
async def test_music_assistant_is_never_asked_for_another_size(size: int) -> None:
    class NoSession:
        def get(self, *_args: object, **_kwargs: object) -> object:
            raise AssertionError("nothing may be fetched for a size that is not served")

    assert await async_fetch_from_imageproxy(NoSession(), "http://music.example.test", IMAGE_ID, size) is None  # type: ignore[arg-type]
