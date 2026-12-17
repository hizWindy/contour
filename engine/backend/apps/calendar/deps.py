"""What Calendar's routes share (PLAN-V35 T6-2): the one `Outlook` service of the backend, and
the plain answers for "not set up", "connect first" and "connect again"."""

from typing import Annotated

from fastapi import Depends, FastAPI, Request

from apps.calendar.connect import (
    CONNECT_FIRST,
    OFF_WORDS,
    RECONNECT_WORDS,
    CalendarOff,
    NeedsReconnect,
    NotConnected,
    Outlook,
)
from apps.calendar.microsoft import MicrosoftError, get_microsoft
from core.api.deps import SettingsDep
from core.api.errors import Problem
from core.config import Settings

SIGN_IN_FIRST = (
    "Sign-in is off on this computer, so Contour can't tell whose calendar it is. "
    "Connect from the live site."
)


def calendar_off() -> Problem:
    return Problem(409, "Calendar isn't set up yet", OFF_WORDS, code="calendar_off")


def needs_sign_in() -> Problem:
    return Problem(409, "Sign in first", SIGN_IN_FIRST, code="outlook_needs_sign_in")


def not_connected() -> Problem:
    return Problem(409, "Connect Outlook calendar", CONNECT_FIRST, code="outlook_not_connected")


def reconnect() -> Problem:
    return Problem(409, "Outlook needs reconnecting", RECONNECT_WORDS, code="outlook_reconnect")


def outlook_problem(error: Exception) -> Problem:
    """The answer for a calendar call that couldn't go ahead. Never Microsoft's own words."""
    if isinstance(error, CalendarOff):
        return calendar_off()
    if isinstance(error, NotConnected):
        return not_connected()
    if isinstance(error, NeedsReconnect):
        return reconnect()
    if isinstance(error, MicrosoftError):
        return Problem(503, error.title, error.detail, code="outlook_unavailable")
    raise error


def outlook_of(request: Request, settings: Settings) -> Outlook | None:
    """The backend's `Outlook`, made at first use, or None while Calendar isn't set up. A test
    puts its own in `app.state.outlook`."""
    return outlook_of_app(request.app, settings)


def outlook_of_app(app: FastAPI, settings: Settings) -> Outlook | None:
    """`outlook_of` for work that has the app but no request, like another project's button
    through core's hook (PLAN-V38 T6-5)."""
    if settings.calendar_missing:
        return None
    found: Outlook | None = getattr(app.state, "outlook", None)
    if found is None:
        client = get_microsoft(settings)
        if client is None:
            return None
        found = app.state.outlook = Outlook(client)
    return found


def outlook_dependency(request: Request, settings: SettingsDep) -> Outlook:
    found = outlook_of(request, settings)
    if found is None:
        raise calendar_off()
    return found


OutlookDep = Annotated[Outlook, Depends(outlook_dependency)]
