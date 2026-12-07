"""A route that takes a file, with a limit on the whole request (PLAN-V35 T2-2).

FastAPI reads a form with a file all the way in before the route runs. So a route that takes an
upload is made with `capped(...)`, a route class that stops the read early:

- a request that says it is too long (`Content-Length`) is refused before one byte of it is read;
- a request that doesn't say, or says less than it sends, is counted as it arrives and refused the
  moment it passes the limit. So a huge body is never held in memory or on disk.

The limit is the whole request: the file and the form's other fields. The route still checks the
file itself (its size and its first bytes): `read_capped` reads it in small pieces and stops one
byte past the limit.

    uploads = APIRouter(route_class=capped(FILE_MAX + FORM_ROOM, too_big))

Where sign-in is on, the guard has already refused a request with no session from its headers
alone (`core/api/guard.py`), so nobody uploads without one.

Used by Finance's receipts. Card coding's statement (a CSV, 5 MB) uses it next.
"""

from collections.abc import Callable, Coroutine
from typing import Any, Final

from fastapi import HTTPException, Request, Response, UploadFile
from fastapi.routing import APIRoute
from starlette.types import Message

from core.api.errors import Problem

CHUNK: Final = 64 * 1024  # a file is read this many bytes at a time
FORM_ROOM: Final = 64 * 1024  # room for a form's other fields and the multipart frame


class _BodyTooBig(HTTPException):
    """Raised inside the read of the request, where FastAPI lets only an HTTPException through.
    The route class turns it into the caller's own problem."""

    def __init__(self) -> None:
        super().__init__(status_code=413)


def capped(max_bytes: int, too_big: Callable[[], Problem]) -> type[APIRoute]:
    """A route class whose requests may be `max_bytes` long at most (see the module text).
    `too_big` makes the problem to answer with, in the route's own plain words."""
    if max_bytes <= 0:
        raise ValueError("A limit above 0")

    class Capped(APIRoute):
        def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
            handler = super().get_route_handler()

            async def capped_handler(request: Request) -> Response:
                declared = request.headers.get("content-length")
                if declared is not None:
                    try:
                        if int(declared) > max_bytes:
                            raise too_big()
                    except ValueError:
                        raise too_big() from None  # not a number: nothing to trust
                seen = 0
                receive = request.receive

                async def counted() -> Message:
                    nonlocal seen
                    message = await receive()
                    if message["type"] == "http.request":
                        seen += len(message.get("body", b""))
                        if seen > max_bytes:
                            raise _BodyTooBig
                    return message

                try:
                    return await handler(Request(request.scope, counted))
                except _BodyTooBig:
                    raise too_big() from None

            return capped_handler

    return Capped


async def read_capped(file: UploadFile, max_bytes: int) -> bytes | None:
    """The file's bytes, read `CHUNK` at a time, or None when it is longer than `max_bytes`: the
    read stops one byte past the limit, so no more than that is ever held."""
    parts: list[bytes] = []
    size = 0
    while True:
        part = await file.read(min(CHUNK, max_bytes + 1 - size))
        if not part:
            break
        size += len(part)
        if size > max_bytes:
            return None
        parts.append(part)
    return b"".join(parts)
