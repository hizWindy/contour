"""A receipt's file: what may be sent, and how it is served (PLAN-V35 choices 8 and 18).

**What may be sent.** A JPEG, a PNG or a PDF of 2 MB at most. The type is read from the file's
first bytes, never from its name or from what the browser says it is, so a page named
`receipt.jpg` is refused. The browser shrinks a photo before it sends it (choice 8); the server
checks all the same. Nothing opens the file here: no image package and no PDF reader.

**How it is served** (`headers`). With the type that was stored, `X-Content-Type-Options: nosniff`
(the browser may not guess another type), no caching anywhere (`Cache-Control: no-store`: a
receipt is private), a `Content-Disposition` with a name the server made (a photo shows in the
page, a PDF downloads) and a content policy that lets nothing in it run. So a file can never run
as a page of this site.
"""

import hashlib
from dataclasses import dataclass
from datetime import date
from typing import Final

from fastapi import UploadFile

from apps.finance.tables import RECEIPT_MAX_BYTES, RECEIPT_TYPES
from core.api.errors import Problem
from core.api.uploads import FORM_ROOM, read_capped

MAX_BYTES: Final = RECEIPT_MAX_BYTES
# The whole request: the file, and the claim's other fields beside it.
REQUEST_MAX_BYTES: Final = MAX_BYTES + FORM_ROOM

# The first bytes that say what a file is.
SIGNATURES: Final[tuple[tuple[bytes, str], ...]] = (
    (b"\xff\xd8\xff", "image/jpeg"),
    (b"\x89PNG\r\n\x1a\n", "image/png"),
    (b"%PDF-", "application/pdf"),
)
EXTENSIONS: Final = {"image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf"}
assert {kind for _, kind in SIGNATURES} == set(RECEIPT_TYPES) == set(EXTENSIONS)

TOO_BIG_TITLE: Final = "That file is too big"
TOO_BIG_DETAIL: Final = "A receipt can be up to 2 MB. Take a smaller photo, or send a smaller file."
WRONG_TYPE_TITLE: Final = "That file can't be used as a receipt"
WRONG_TYPE_DETAIL: Final = "Send a photo (JPEG or PNG) or a PDF."
EMPTY_TITLE: Final = "That file is empty"
EMPTY_DETAIL: Final = "Pick the photo or the file again."


@dataclass(frozen=True)
class Upload:
    """A receipt that passed the checks, ready to store."""

    content: bytes
    content_type: str
    sha256: str

    @property
    def size(self) -> int:
        return len(self.content)


def too_big() -> Problem:
    return Problem(413, TOO_BIG_TITLE, TOO_BIG_DETAIL, code="receipt_too_big")


def wrong_type() -> Problem:
    return Problem(
        422,
        WRONG_TYPE_TITLE,
        WRONG_TYPE_DETAIL,
        code="receipt_type",
        errors=[{"field": "body.file", "message": WRONG_TYPE_DETAIL}],
    )


def empty() -> Problem:
    return Problem(
        422,
        EMPTY_TITLE,
        EMPTY_DETAIL,
        code="receipt_empty",
        errors=[{"field": "body.file", "message": EMPTY_DETAIL}],
    )


def type_of(content: bytes) -> str | None:
    """What the file is by its first bytes: one of the three types, or None."""
    return next((kind for start, kind in SIGNATURES if content.startswith(start)), None)


def checked(content: bytes) -> Upload:
    """The bytes as a receipt, or the plain refusal: empty, too big, or not one of the types."""
    if not content:
        raise empty()
    if len(content) > MAX_BYTES:
        raise too_big()
    kind = type_of(content)
    if kind is None:
        raise wrong_type()
    return Upload(content=content, content_type=kind, sha256=hashlib.sha256(content).hexdigest())


async def read_upload(file: UploadFile | None) -> Upload | None:
    """The file sent with a form, checked, or None when the form had none. It is read in small
    pieces and the read stops one byte past 2 MB."""
    if file is None:
        return None
    if not file.filename and not file.size:
        return None  # a plain web form sends an empty part when no file was picked
    try:
        content = await read_capped(file, MAX_BYTES)
    finally:
        await file.close()
    if content is None:
        raise too_big()
    return checked(content)


def file_name(content_type: str, spent_on: date) -> str:
    """A name the server makes, like `receipt-2026-12-01.jpg`: never the name that was sent,
    which could hold anything."""
    return f"receipt-{spent_on.isoformat()}.{EXTENSIONS[content_type]}"


def headers(content_type: str, spent_on: date) -> dict[str, str]:
    """The headers a receipt is served with (see the module text)."""
    shown = "inline" if content_type.startswith("image/") else "attachment"
    return {
        "Content-Disposition": f'{shown}; filename="{file_name(content_type, spent_on)}"',
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store, private",
        "Pragma": "no-cache",
        # Nothing in the file may run, load or post, even if a browser did read it as a page.
        "Content-Security-Policy": "default-src 'none'; img-src 'self'; sandbox",
    }
