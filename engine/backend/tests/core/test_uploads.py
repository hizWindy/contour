"""`core/api/uploads.py` (PLAN-V35 T2-2): a route that takes a file reads no more than its limit.
A small app of its own: no database."""

from collections.abc import AsyncIterator
from typing import Annotated, Any

import httpx
import pytest
from fastapi import APIRouter, FastAPI, File, Form, UploadFile

from core.api.errors import Problem, add_error_handlers
from core.api.uploads import CHUNK, capped, read_capped

LIMIT = 100_000


def too_big() -> Problem:
    return Problem(413, "That file is too big", "Send a smaller file.", code="file_too_big")


def make_app() -> FastAPI:
    app = FastAPI()
    add_error_handlers(app)
    uploads = APIRouter(route_class=capped(LIMIT, too_big))

    @uploads.post("/files")
    async def take(
        file: Annotated[UploadFile, File()], name: Annotated[str, Form()] = ""
    ) -> dict[str, Any]:
        content = await read_capped(file, 50_000)
        return {"name": name, "size": None if content is None else len(content)}

    app.include_router(uploads)

    @app.post("/plain")
    async def plain(file: Annotated[UploadFile, File()]) -> dict[str, int]:
        return {"size": len(await file.read())}

    return app


@pytest.fixture
async def client() -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=make_app(), raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost") as made:
        yield made


async def test_a_request_within_the_limit_is_read(client: httpx.AsyncClient) -> None:
    answer = await client.post(
        "/files", data={"name": "Taxi"}, files={"file": ("a.jpg", b"0" * 40_000)}
    )
    assert answer.status_code == 200 and answer.json() == {"name": "Taxi", "size": 40_000}


async def test_a_request_that_says_it_is_too_long_is_refused_from_its_header(
    client: httpx.AsyncClient,
) -> None:
    answer = await client.post("/files", files={"file": ("a.jpg", b"0" * (LIMIT + 1))})
    assert answer.status_code == 413
    assert answer.headers["content-type"].startswith("application/problem+json")
    assert answer.json()["code"] == "file_too_big"
    assert answer.json()["title"] == "That file is too big"


async def test_a_request_that_hides_its_length_is_cut_off_as_it_passes_the_limit(
    client: httpx.AsyncClient,
) -> None:
    sent = 0

    async def body() -> AsyncIterator[bytes]:
        nonlocal sent
        yield b'--x\r\nContent-Disposition: form-data; name="file"; filename="a.jpg"\r\n\r\n'
        for _ in range(1000):  # 10 MB, if anyone read it all
            sent += 1
            yield b"0" * 10_000

    answer = await client.post(
        "/files", content=body(), headers={"content-type": "multipart/form-data; boundary=x"}
    )
    assert answer.status_code == 413 and answer.json()["code"] == "file_too_big"
    assert sent <= 12  # it stopped just past 100,000 bytes


async def test_a_length_that_isnt_a_number_is_refused(client: httpx.AsyncClient) -> None:
    answer = await client.post(
        "/files",
        content=b"x",
        headers={"content-type": "multipart/form-data; boundary=x", "content-length": "lots"},
    )
    assert answer.status_code in (400, 413)


async def test_the_file_itself_is_read_in_pieces_and_stops_one_byte_past_its_own_limit(
    client: httpx.AsyncClient,
) -> None:
    # Within the request's limit, over the file's own: the route is told with None.
    answer = await client.post("/files", files={"file": ("a.jpg", b"0" * 50_001)})
    assert answer.status_code == 200 and answer.json()["size"] is None
    exact = await client.post("/files", files={"file": ("a.jpg", b"0" * 50_000)})
    assert exact.json()["size"] == 50_000


async def test_read_capped_never_holds_more_than_one_byte_past_the_limit() -> None:
    class Counting:
        def __init__(self, size: int) -> None:
            self.left, self.asked = size, [0]

        async def read(self, size: int = -1) -> bytes:
            self.asked.append(size)
            given = min(size, self.left)
            self.left -= given
            return b"0" * given

    big: Any = Counting(10 * CHUNK)
    assert await read_capped(big, CHUNK + 10) is None
    assert sum(big.asked) <= CHUNK + 11 and max(big.asked) <= CHUNK
    small: Any = Counting(1000)
    assert await read_capped(small, 5000) == b"0" * 1000
    empty: Any = Counting(0)
    assert await read_capped(empty, 5000) == b""


async def test_a_route_without_the_cap_is_not_changed(client: httpx.AsyncClient) -> None:
    answer = await client.post("/plain", files={"file": ("a.jpg", b"0" * (LIMIT + 5000))})
    assert answer.status_code == 200 and answer.json() == {"size": LIMIT + 5000}


def test_a_limit_of_nothing_is_refused() -> None:
    with pytest.raises(ValueError, match="above 0"):
        capped(0, too_big)
