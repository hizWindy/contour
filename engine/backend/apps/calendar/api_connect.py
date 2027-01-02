"""Connect Outlook calendar: the routes, under /api/v1/calendar (PLAN-V35 T6-2, choice 40).

For a person with the "Book meetings in Outlook" tick:

- `GET /connection`: my connection (off, not connected, connected, reconnect), and whether my
  account can make Teams meetings. Never a token. Once a day, Outlook is asked that again in the
  background (PLAN-V41 T2-8): the answer here never waits for it.
- `POST /connect/start`: begins the sign-in and answers Microsoft's address to send the browser
  to. It also gives the browser a short-lived cookie, so the sign-in can only be finished in the
  browser that started it.
- `DELETE /connection`: Disconnect. Deletes the saved tokens for good.

For an Admin, on People:

- `GET /connections/{user_id}` and `DELETE /connections/{user_id}`: anyone's connection, and
  Disconnect for anyone.

And one route with no session (`public_router`):

- `GET /connect/return`: where Microsoft sends the browser back. The session cookie doesn't come
  with it (it is `SameSite=Strict`), so the single-use state finds the person, and the browser's
  own short-lived cookie proves it is the browser that started. It always answers a redirect to
  the Calendar tab with a plain result word, and never a token, a code or a state in the address.

The logic is in `connect.py` (`Outlook`); the database code in `connection_store.py`.
"""

import logging
import uuid
from typing import Annotated, Final

from fastapi import APIRouter, Depends, Path, Request, Response
from starlette.requests import cookie_parser
from starlette.responses import RedirectResponse

from apps.calendar import connect
from apps.calendar.connect import CalendarOff, SignInCancelled, StateRefused, Status
from apps.calendar.deps import OutlookDep, calendar_off, needs_sign_in, outlook_of
from apps.calendar.links import Result, page_address
from apps.calendar.microsoft import MicrosoftError
from apps.calendar.schemas import ConnectionOut, ConnectStartOut
from core.api.access import need
from core.api.deps import SessionDep, SettingsDep
from core.api.errors import Problem
from core.api.signin import AdminDep, AuthSettingsDep, MaybeAuthDep, NowDep, client_ip
from core.auth import audit, cookies, sessions
from core.auth.models import User
from core.auth.sessions import AuthContext, Limits
from core.db.engine import get_sessionmaker

log = logging.getLogger(__name__)

router = APIRouter()
public_router = APIRouter()

BOOK: Final = connect.BOOK_TICK
# The browser's own cookie for one sign-in. `SameSite=Lax`, so it comes back with the browser
# when Microsoft sends it here (the session cookie is Strict and doesn't).
BROWSER_COOKIE: Final = "contour_outlook"
HOST_BROWSER_COOKIE: Final = f"__Host-{BROWSER_COOKIE}"
MAX_CODE: Final = 8192  # Microsoft's codes are long; anything longer isn't one
MAX_STATE: Final = 200


def _cookie_name(secure: bool) -> str:
    return HOST_BROWSER_COOKIE if secure else BROWSER_COOKIE


def _cookie_attributes(secure: bool) -> str:
    return "Path=/; HttpOnly; SameSite=Lax" + ("; Secure" if secure else "")


def browser_cookie(value: str, *, secure: bool) -> str:
    life = connect.STATE_MINUTES * 60
    return f"{_cookie_name(secure)}={value}; {_cookie_attributes(secure)}; Max-Age={life}"


def clear_browser_cookie(*, secure: bool) -> str:
    return (
        f"{_cookie_name(secure)}=; {_cookie_attributes(secure)}; Max-Age=0; "
        f"Expires={cookies.EXPIRED}"
    )


def _out(status: Status) -> ConnectionOut:
    return ConnectionOut(
        state=status.state,
        email=status.email,
        connected_at=status.connected_at,
        time_zone=status.time_zone,
        error=status.error,
        saved=status.saved,
        teams_ok=status.teams_ok,
    )


def _me(auth: AuthContext | None) -> User:
    """The signed-in person. Where sign-in is off there is nobody to connect a calendar to."""
    if auth is None:
        raise needs_sign_in()
    return auth.user


@router.get(
    "/connection",
    response_model=ConnectionOut,
    summary="My Outlook calendar",
    description=(
        "Whether my own Outlook calendar is connected: `off` (Calendar isn't set up on this "
        "server, or sign-in is off), `not_connected`, `connected` or `reconnect` (Microsoft "
        "refused the saved sign-in). `teams_ok` says whether the account can make Teams meetings, "
        "as Outlook last said. Never a token. 403 without the Book meetings tick."
    ),
    dependencies=[Depends(need(BOOK))],
)
async def my_connection(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: MaybeAuthDep,
    now: NowDep,
) -> ConnectionOut:
    if auth is None:
        return ConnectionOut(
            state="off",
            email=None,
            connected_at=None,
            time_zone=None,
            error=(
                connect.OFF_WORDS if settings.calendar_missing else needs_sign_in().detail or None
            ),
            saved=False,
        )
    status = await connect.status_for(session, settings, auth.user.id)
    outlook = outlook_of(request, settings)
    if outlook is not None:
        factory = getattr(request.app.state, "session_factory", None) or get_sessionmaker()
        outlook.keep_teams_fresh(factory, settings, auth.user.id, status, now)
    return _out(status)


@router.post(
    "/connect/start",
    response_model=ConnectStartOut,
    summary="Start connecting my Outlook calendar",
    description=(
        "Begins the Microsoft sign-in for me and answers the address to send the browser to (a "
        "full page load). The sign-in must be finished within 10 minutes, in the same browser. "
        "The browser comes back to the Calendar tab with `?outlook=connected`, `cancelled`, "
        "`refused`, `failed` or `off`. 409 `calendar_off` while Calendar isn't set up. 409 "
        "`outlook_needs_sign_in` where sign-in is off. 403 without the Book meetings tick, and "
        "for a Viewer."
    ),
    dependencies=[Depends(need(BOOK, write=True))],
)
async def start_connecting(
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
    auth: MaybeAuthDep,
    outlook: OutlookDep,
    now: NowDep,
) -> ConnectStartOut:
    user = _me(auth)
    try:
        started = await outlook.start(session, settings, user.id, now)
    except CalendarOff:
        raise calendar_off() from None
    response.headers["Set-Cookie"] = browser_cookie(
        started.browser, secure=settings.session_cookie_secure
    )
    response.headers["Cache-Control"] = "no-store"
    return ConnectStartOut(address=started.address)


@router.delete(
    "/connection",
    response_model=ConnectionOut,
    summary="Disconnect my Outlook calendar",
    description=(
        "Deletes my saved Microsoft sign-in for good. Contour HQ can't read or book in my "
        "calendar until I connect again. Meetings already booked stay in Outlook. Answers my "
        "connection as it is now. 403 without the Book meetings tick."
    ),
    dependencies=[Depends(need(BOOK, write=True))],
)
async def disconnect_mine(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: MaybeAuthDep,
    now: NowDep,
) -> ConnectionOut:
    user = _me(auth)
    if await _disconnect(request, session, settings, user.id):
        connect.record(
            session,
            user.id,
            "disconnected",
            now,
            ip=client_ip(request),
            user_agent=request.headers.get("user-agent"),
        )
    await session.commit()
    return _out(connect.status_of(None, settings))


async def _disconnect(
    request: Request, session: SessionDep, settings: SettingsDep, user_id: uuid.UUID
) -> bool:
    """Deletes the person's tokens. It works while Calendar is off too: a key taken away must
    never keep someone's tokens in the database."""
    outlook = outlook_of(request, settings)
    if outlook is not None:
        return await outlook.disconnect(session, user_id)
    return await connect.forget(session, user_id)


UserPath = Annotated[uuid.UUID, Path(description="The person's account")]


async def _person(session: SessionDep, user_id: uuid.UUID) -> User:
    user = await session.get(User, user_id)
    if user is None:
        raise Problem(404, "No such person", "The account may have been removed.")
    return user


@router.get(
    "/connections/{user_id}",
    response_model=ConnectionOut,
    summary="A person's Outlook calendar, for an Admin",
    description=(
        "Whether this person's Outlook calendar is connected, for People. Never a token. 403 "
        "`admin_only` for anyone but an Admin. 404 for an account that isn't there."
    ),
)
async def their_connection(
    user_id: UserPath, session: SessionDep, settings: SettingsDep, admin: AdminDep
) -> ConnectionOut:
    user = await _person(session, user_id)
    return _out(await connect.status_for(session, settings, user.id))


@router.delete(
    "/connections/{user_id}",
    response_model=ConnectionOut,
    summary="Disconnect a person's Outlook calendar, for an Admin",
    description=(
        "Deletes this person's saved Microsoft sign-in for good, like their own Disconnect. "
        "Their Activity page shows who did it. Answers their connection as it is now. 403 "
        "`admin_only` for anyone but an Admin. 404 for an account that isn't there."
    ),
)
async def disconnect_theirs(
    user_id: UserPath,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    admin: AdminDep,
    now: NowDep,
) -> ConnectionOut:
    user = await _person(session, user_id)
    if await _disconnect(request, session, settings, user.id):
        by = audit.made_by(
            admin.user if admin else None,
            ip=client_ip(request),
            user_agent=request.headers.get("user-agent"),
        )
        connect.record(session, user.id, "disconnected", now, by=by)
    await session.commit()
    return _out(connect.status_of(None, settings))


# --- Back from Microsoft: no session ------------------------------------------------------------


def _short(value: str | None, limit: int) -> str | None:
    return value if value and len(value) <= limit else None


async def _signed_in_as(
    request: Request, session: SessionDep, settings: AuthSettingsDep, now: NowDep
) -> uuid.UUID | None:
    """The session's person when the session cookie did come (it usually doesn't here)."""
    token = cookies.read_token(request.headers.get("cookie"), secure=settings.session_cookie_secure)
    if not token:
        return None
    found = await sessions.resolve(session, token, now=now, limits=Limits.from_settings(settings))
    await session.commit()
    return found.user.id if isinstance(found, AuthContext) else None


@public_router.get(
    "/connect/return",
    status_code=303,
    response_class=RedirectResponse,
    summary="Back from Microsoft's sign-in",
    description=(
        "Where Microsoft sends the browser after a person connects their Outlook calendar. No "
        "session is needed: the single-use `state` finds the person, and it must come back "
        "within 10 minutes in the browser that started. The code is exchanged, the tokens are "
        "saved locked, and the browser is sent to the Calendar tab with `?outlook=connected`, "
        "`cancelled`, `refused` (a wrong, used or too-old state: nothing is saved), `failed` "
        "(Microsoft didn't finish) or `off`. Never a token, a code or a state in that address."
    ),
    responses={303: {"description": "To the Calendar tab, with the plain result"}},
)
async def back_from_microsoft(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth_settings: AuthSettingsDep,
    now: NowDep,
) -> RedirectResponse:
    query = request.query_params
    secure = auth_settings.session_cookie_secure
    browser = cookie_parser(request.headers.get("cookie") or "").get(_cookie_name(secure))
    result: Result
    outlook = outlook_of(request, settings)
    if outlook is None:
        result = "off"
    else:
        try:
            user_id = await outlook.finish(
                session,
                settings,
                state=_short(query.get("state"), MAX_STATE),
                browser=_short(browser, MAX_STATE),
                # Microsoft sends `error` in place of a code when the person said no.
                code=None if query.get("error") else _short(query.get("code"), MAX_CODE),
                signed_in_as=await _signed_in_as(request, session, auth_settings, now),
                now=now,
            )
        except StateRefused as refused:
            await session.rollback()
            log.warning("outlook_state_refused", extra={"why": refused.why})
            result = "refused"
        except SignInCancelled:
            result = "cancelled"
        except CalendarOff:
            result = "off"
        except MicrosoftError:
            result = "failed"
        else:
            connect.record(
                session,
                user_id,
                "connected",
                now,
                ip=client_ip(request),
                user_agent=request.headers.get("user-agent"),
            )
            await session.commit()
            result = "connected"
    response = RedirectResponse(page_address(settings, result), status_code=303)
    response.headers["Set-Cookie"] = clear_browser_cookie(secure=secure)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response
