"""What Finance's API tests share: people, signed-in browsers, made-up files and one way to send
a claim. Every name, shop and file is made up."""

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from itertools import count
from typing import Any

import httpx
from sqlalchemy import select, update

from apps.finance.tables import Claim, Receipt
from core.auth import admin
from core.auth.models import User
from tests.core.auth_world import FAST, GOOD, World, sign_in

API = "/api/v1/finance"
APPROVE = ["finance.approve"]
# 8 pm on Friday 4 December 2026 in Melbourne.
NOW = datetime(2026, 12, 4, 9, 0, tzinfo=UTC)
TODAY = "2026-12-04"

# Made-up files: the first bytes of each kind, then filler. Never a real receipt.
JPEG = b"\xff\xd8\xff\xe0" + b"made-up photo " * 8
PNG = b"\x89PNG\r\n\x1a\n" + b"made-up picture " * 8
PDF = b"%PDF-1.7\n" + b"made-up page " * 8
PAGE = b"<!doctype html><script>alert(1)</script>"  # a web page, whatever its name says


ADMIN = "alkhair"  # the Platform admin the sign-in harness makes


def username(login: str) -> str:
    """ "jo" signs in as jo.sample: a username is 3 letters or more."""
    return login if login == ADMIN else f"{login}.sample"


async def person(
    world: World, login: str, features: list[str] | None = None, *, role: str = "staff"
) -> User:
    """An account like "jo" (Jo Sample), with these ticks."""
    async with world.factory() as db:
        return await admin.create_person(
            db,
            email=f"{login}@example.test",
            username=username(login),
            name=f"{login.title()} Sample",
            role=role,
            features=features or [],
            password=GOOD,
            now=world.clock.now,
            hasher=FAST,
        )


@asynccontextmanager
async def as_person(world: World, login: str) -> AsyncIterator[httpx.AsyncClient]:
    async with world.browser() as browser:
        assert (await sign_in(browser, login=username(login))).status_code == 200
        yield browser


def fields(**changes: Any) -> dict[str, str]:
    """A claim's form fields: a A$27.40 taxi today."""
    values = {
        "spent_on": TODAY,
        "what_for": "Taxi to site",
        "category": "travel",
        "amount": "27.40",
        **changes,
    }
    return {key: str(value) for key, value in values.items() if value is not None}


async def send(
    browser: httpx.AsyncClient,
    *,
    file: bytes | None = JPEG,
    name: str = "receipt.jpg",
    **changes: Any,
) -> httpx.Response:
    """Sends a claim as the website does: a form, with the file beside it."""
    files = {"file": (name, file, "application/octet-stream")} if file is not None else None
    if files is None:  # still a multipart form, as the website sends it
        return await browser.post(f"{API}/claims", data=fields(**changes), files={"_": (None, "")})
    return await browser.post(f"{API}/claims", data=fields(**changes), files=files)


_photos = count(1)


async def sent(browser: httpx.AsyncClient, **changes: Any) -> dict[str, Any]:
    """A claim that was sent, as the API gave it back. Its receipt is a photo of its own unless
    a file is named: the same send twice is one claim (`claims.send`), and a test that sets a
    scene with a few claims wants each one."""
    if "file" not in changes:
        changes["file"] = JPEG + f"photo {next(_photos)}".encode()
    answer = await send(browser, **changes)
    assert answer.status_code == 201, answer.text
    made: dict[str, Any] = answer.json()
    return made


async def mark_of(browser: httpx.AsyncClient, claim_id: str) -> str:
    """The claim's change mark (`updated_at`) as this person reads it now. For a claim they
    can't read, or one that isn't there: a made-up mark."""
    answer = await browser.get(f"{API}/claims/{claim_id}")
    if answer.status_code != 200:
        return NOW.isoformat()
    mark: str = answer.json()["updated_at"]
    return mark


async def as_read(browser: httpx.AsyncClient, *ids: str) -> list[dict[str, str]]:
    """These claims as an approver's request names them: each with the mark read just now."""
    return [{"id": claim_id, "updated_at": await mark_of(browser, claim_id)} for claim_id in ids]


async def decide(browser: httpx.AsyncClient, what: str, *ids: str, **more: Any) -> httpx.Response:
    """Approve, undo-approve or pay these claims, as the website does: each claim is read first,
    and goes with its change mark."""
    body = {"claims": await as_read(browser, *ids), **more}
    return await browser.post(f"{API}/approver/claims/{what}", json=body)


async def send_back(
    browser: httpx.AsyncClient, claim_id: str, note: str = "Fix it"
) -> httpx.Response:
    """Sends a claim back, as the website does: with the change mark read just now."""
    body = {"note": note, "updated_at": await mark_of(browser, claim_id)}
    return await browser.post(f"{API}/approver/claims/{claim_id}/send-back", json=body)


async def claim_row(world: World, claim_id: str) -> Claim:
    async with world.factory() as db:
        found = await db.get(Claim, uuid.UUID(claim_id))
        assert found is not None
        return found


async def receipt_rows(world: World) -> list[Receipt]:
    async with world.factory() as db:
        return list(await db.scalars(select(Receipt)))


async def set_claim(world: World, claim_id: str, **values: Any) -> None:
    """Changes a claim's row directly, like its sent time, to set a scene."""
    async with world.factory() as db:
        await db.execute(update(Claim).where(Claim.id == uuid.UUID(claim_id)).values(**values))
        await db.commit()
