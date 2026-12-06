"""Signal Hire's callback for Get phone (PLAN-V34 T5-3, choice 37).

`POST /signalhire/person/{secret}`: where Signal Hire posts a Person API answer. No session: the
long random secret in the address is the check (`signalhire_callback_secret`, compared in
constant time; core/api/guard.py lets this one address through, and nothing else under it). While
contacts are off (`contacts_on_click_ok`), with no usable secret, or with a wrong one, it answers
404 as an address that doesn't exist does, reads no body and keeps nothing.

With the right one it reads at most 64 KB of JSON, takes each person's first phone, hands it to
the lookups waiting for that person in memory (core/contacts/inbox.py, 10 minutes at most) and
settles their clicks in the click log. The phone is never written to the database or a log: the
path holds the secret, so the request line logs the route as written in the code, and this
route's log line holds counts only.
"""

import json
import logging
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from pydantic import Field
from starlette.exceptions import HTTPException as StarletteHTTPException

from core.api.deps import SessionDep
from core.api.errors import Problem
from core.api.models import OutModel
from core.config import Settings, get_settings
from core.contacts.inbox import PhoneInbox, inbox_of
from core.contacts.service import phone_answered
from core.signalhire.person import (
    MAX_BODY_BYTES,
    CallbackUnreadable,
    read_callback,
    secret_matches,
)

log = logging.getLogger(__name__)

router = APIRouter(prefix="/signalhire", tags=["signalhire"])


def callback_settings_dependency() -> Settings:
    """The contacts switch and the callback's secret: env-only, read without the database, so a
    wrong or a switched-off call is turned away first. Tests override it."""
    return get_settings()


CallbackSettingsDep = Annotated[Settings, Depends(callback_settings_dependency)]


def phone_inbox_dependency(request: Request) -> PhoneInbox:
    """Get phone's lookups, waiting in memory: the backend's one inbox. A project's Get phone
    route uses the same, so the callback reaches its lookups."""
    return inbox_of(request.app)


PhoneInboxDep = Annotated[PhoneInbox, Depends(phone_inbox_dependency)]


class PersonAnswersReceived(OutModel):
    people: int = Field(description="How many people the answer had")
    taken: int = Field(description="How many lookups waiting for them took an answer")


def _too_big() -> Problem:
    return Problem(
        413,
        "Too much data",
        f"An answer can be at most {MAX_BODY_BYTES // 1024} KB.",
        code="too_big",
    )


async def _body(request: Request) -> bytes:
    """The body, read up to the cap: a bigger one is refused before the rest is read."""
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > MAX_BODY_BYTES:
        raise _too_big()
    chunks: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_BODY_BYTES:
            raise _too_big()
        chunks.append(chunk)
    return b"".join(chunks)


@router.post(
    "/person/{secret}",
    response_model=PersonAnswersReceived,
    summary="Signal Hire's answer to Get phone (off until Levi's OK)",
    description=(
        "Where Signal Hire posts a Person API answer for Get phone (PLAN-V34 T5-3). No session: "
        "the long random secret in the address is the check. While contacts on a click are off "
        "(the default), with no secret set, or with a wrong one, every call answers 404 and "
        "keeps nothing. The body is at most 64 KB of JSON. Each person's first phone waits in "
        "memory for the person who asked, 10 minutes at most, and is never saved or logged."
    ),
)
async def signalhire_person(
    secret: str,
    request: Request,
    session: SessionDep,
    settings: CallbackSettingsDep,
    inbox: PhoneInboxDep,
) -> PersonAnswersReceived:
    if not secret_matches(secret, settings):
        raise StarletteHTTPException(404)  # as an address that doesn't exist: nothing is learned
    raw = await _body(request)
    try:
        answers = read_callback(json.loads(raw))
    except (ValueError, CallbackUnreadable) as error:
        raise Problem(
            400,
            "The answer couldn't be read",
            "It must be JSON: one person's answer, or a list of them.",
            code="answer_unreadable",
        ) from error
    taken = await phone_answered(session, inbox, answers)
    return PersonAnswersReceived(people=len(answers), taken=taken)
