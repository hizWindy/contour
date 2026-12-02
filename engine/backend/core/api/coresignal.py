"""Core Signal's routes (PLAN-V30).

- `GET /coresignal/usage` (T1-2, choice 12, Platform admin only, like the Health tab beside it):
  this month's credits against the month's budget (with its level: ok, amber from 80%, stopped
  once a company read no longer fits), Core Signal's own balance from its newest answer, this
  month's newest error, and each month's calls and credits by purpose, this month first. Read
  from the call log only: it asks Core Signal nothing and costs nothing.
- `POST /coresignal/changes/{secret}` (T2-5, choice 17): Core Signal's change alerts, built but
  off. No session: the long random secret in the address is the check (core/api/guard.py lets
  this one address through). While the alerts are off, with no usable secret, or with a wrong
  one, it answers 404 as an address that doesn't exist does, reads no body and saves nothing.
  With the right one it reads at most 256 KB, keeps company numbers only, and saves each
  company's alert and its big moves (core/coresignal/alerts.py). The path holds the secret, so
  it never reaches a log: the request line logs the route as written in the code.
"""

import logging
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from pydantic import Field
from starlette.exceptions import HTTPException as StarletteHTTPException

from core.api.deps import SessionDep, SettingsDep
from core.api.errors import Problem
from core.api.models import OutModel
from core.api.signin import NowDep, PlatformAdminDep
from core.config import Settings, get_settings
from core.coresignal.alerts import (
    MAX_BODY_BYTES,
    AlertsUnreadable,
    read_alerts,
    save_alerts,
    secret_matches,
)
from core.coresignal.usage import CoreSignalUsage, usage_of

log = logging.getLogger(__name__)

router = APIRouter(prefix="/coresignal", tags=["coresignal"])


def alert_settings_dependency() -> Settings:
    """The alerts' switch and secret: env-only, read without the database, so a wrong or a
    switched-off call is turned away before anything else. Tests override it."""
    return get_settings()


AlertSettingsDep = Annotated[Settings, Depends(alert_settings_dependency)]


class AlertsReceived(OutModel):
    saved: int = Field(description="How many companies' alerts were saved")


def _too_big() -> Problem:
    return Problem(
        413,
        "Too much data",
        f"An alert can be at most {MAX_BODY_BYTES // 1024} KB.",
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


@router.get(
    "/usage",
    response_model=CoreSignalUsage,
    summary="Core Signal's credits this month and the months before, for Admin",
    description=(
        "This month's credits against the month's budget, Core Signal's own balance from its "
        "newest answer, this month's newest error, and each month's calls and credits by "
        "purpose (research, trigger, tracking, check, alerts), this month first. Months are "
        "Melbourne months. Read from the call log only, so it is free and asks Core Signal "
        "nothing. For the Platform admin."
    ),
)
async def coresignal_usage(
    session: SessionDep,
    settings: SettingsDep,
    now: NowDep,
    admin: PlatformAdminDep,
    months: Annotated[
        int, Query(ge=1, le=12, description="How many months, this one included")
    ] = 3,
) -> CoreSignalUsage:
    return await usage_of(
        session, budget=settings.coresignal_monthly_credits, now=now, months=months
    )


@router.post(
    "/changes/{secret}",
    response_model=AlertsReceived,
    summary="Core Signal's change alerts (built but off)",
    description=(
        "Where Core Signal posts the day's changes at the companies we subscribed to (PLAN-V30 "
        "T2-5). No session: the long random secret in the address is the check. While the "
        "alerts are off (the default), with no secret set, or with a wrong one, every call "
        "answers 404 and saves nothing. The body is at most 256 KB of JSON: one company's "
        "change, or a list of them. Only company numbers are kept. A big change makes Jump on "
        "this now."
    ),
)
async def coresignal_changes(
    secret: str,
    request: Request,
    session: SessionDep,
    settings: AlertSettingsDep,
    now: NowDep,
) -> AlertsReceived:
    if not secret_matches(secret, settings):
        raise StarletteHTTPException(404)  # as an address that doesn't exist: nothing is learned
    raw = await _body(request)
    try:
        alerts = read_alerts(raw)
    except AlertsUnreadable as error:
        raise Problem(
            400,
            "The alert couldn't be read",
            "It must be JSON: one company's change, or a list of them.",
            code="alert_unreadable",
        ) from error
    done = await save_alerts(session, alerts, now)
    await session.commit()
    log.info(
        "coresignal_alerts_saved",
        extra={"companies": len(alerts), "saved": done.saved, "moves": done.moves},
    )
    return AlertsReceived(saved=done.saved)
