"""The sign-in endpoints: sign in, sign out, who am I, my sessions and the sign-in log. PLAN-V6 B3.

The cookie holds a random token. Only its hash is saved. A session ends after 2 hours idle, after
12 hours at most, or after 14 days with "Keep me signed in" (which has no idle limit). The numbers
are settings (`session_idle_minutes`, `session_max_hours`, `session_remember_days`).

Every route here needs a session except `POST /auth/login` and the Welcome page's two (PLAN-V37
T1-1: `POST /auth/welcome/check` and `POST /auth/welcome`, where a new person sets their own
password with their invite link's code). Where sign-in is off
(`AUTH_REQUIRED=false`, the laptop's default), nothing needs one: `GET /auth/me` then says so, and
the routes that act on "my session" have nothing to do.
"""

import math
import uuid
from datetime import datetime, timedelta
from typing import Annotated, Any, Literal, cast

from fastapi import APIRouter, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy.ext.asyncio import AsyncSession

from core import demo
from core.api.deps import SessionDep
from core.api.errors import Problem, ProblemDetails, ValidationProblem
from core.api.models import (
    OFFSET_MAX,
    OutModel,
    SafeText,
    no_default_in_types,
    optional_in_types,
)
from core.api.signin import (
    AuthSettingsDep,
    HasherDep,
    MaybeAuthDep,
    NowDep,
    PlatformAdminDep,
    UnknownLoginsDep,
    client_ip,
)
from core.auth import audit, clean, cookies, invites, records, service, sessions, users, words
from core.auth.features import Role as Role
from core.auth.features import apps_from_features, can_talk, effective_features
from core.auth.models import AuditEntry, User, UserSession
from core.auth.passwords import PasswordRefused
from core.auth.sessions import Limits
from core.auth.throttle import Rules
from core.config import Settings
from core.hubspot.owners import HUBSPOT_USER_HELP, HubSpotUser, hubspot_user

router = APIRouter(prefix="/auth", tags=["auth"])

# The same lists as the tables' checks. A test keeps them equal.
Event = Literal[
    "sign_in",
    "sign_in_failed",
    "account_locked",
    "sign_out",
    "sign_out_everywhere",
    "password_changed",
    "account_created",
    "account_changed",
    "invite_sent",
    "invite_used",
    "account_deleted",
    "account_restored",
]


class LoginRequest(BaseModel):
    login: Annotated[SafeText, StringConstraints(min_length=1, max_length=254)] = Field(
        description="The email or the username, in any case",
        examples=["name@company.com.au"],
    )
    password: Annotated[SafeText, StringConstraints(min_length=1, max_length=1024)] = Field(
        description="The password as typed. It is never saved or logged.",
        examples=["a few words in a row"],
    )
    keep_signed_in: bool = Field(
        False,
        description=(
            "Keep me signed in: the session has no idle limit and lasts up to 14 days "
            "(`session_remember_days`), and the cookie outlives the browser."
        ),
    )


class ChangePasswordIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current: str = Field(min_length=1, max_length=1024)
    new: str = Field(min_length=1, max_length=1024)


class WelcomeCodeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(
        min_length=1,
        max_length=invites.MAX_CODE_CHARS,
        description=(
            "The code after the # in the invite link. It never goes in an address, so it never "
            "reaches a log. Checking it doesn't use it"
        ),
        examples=["Zm9yIHRoZSB0ZXN0cyBvbmx5LCBub3QgYSByZWFsIGNvZGU"],
    )


class WelcomeIn(WelcomeCodeIn):
    password: str = Field(
        min_length=1,
        max_length=1024,
        description="Their own new password, by today's rules. It is never saved or logged",
        examples=["a few words in a row"],
    )
    keep_signed_in: bool = Field(False, description="As at sign-in: no idle limit, 14 days")


class WelcomeOut(OutModel):
    first_name: str = Field(description='For "Welcome to Contour, Jo."', examples=["Jo"])
    login: str = Field(
        description="What they will sign in with: their username, else their email",
        examples=["jo.sample"],
    )


class UserOut(OutModel):
    # `hubspot` came in PLAN-V23 T3-1: the API always sends it, and the website's types leave it
    # optional, so older test data still type-checks.
    model_config = ConfigDict(json_schema_extra=optional_in_types("hubspot"))

    id: uuid.UUID
    email: str
    username: str | None = Field(description="The second way to sign in, if the account has one")
    name: str = Field(description="What the top bar shows")
    position: str | None = Field(None, description="Optional job title, like Sales Director")
    role: Role = Field(description="platform_admin, admin, staff or viewer")
    apps: list[str] = Field(
        default_factory=list,
        description="The projects this person may use, filled from features",
    )
    features: list[str] = Field(
        default_factory=list,
        description="The ticks this account may use across Lead Finder and Relationships",
    )
    hubspot: HubSpotUser = Field(
        description="Where my work lands in HubSpot (PLAN-V23 T3-1). " + HUBSPOT_USER_HELP
    )


class SessionOut(OutModel):
    """One signed-in browser."""

    id: uuid.UUID
    current: bool = Field(description="This is the session that asked")
    device: str = Field(description='A short name for the browser, like "Chrome on Windows"')
    user_agent: str | None = Field(description="The browser's full name as it sent it, cut to 300")
    ip: str | None
    created_at: datetime
    last_seen_at: datetime = Field(description="Updated at most once a minute")
    expires_at: datetime = Field(description="The latest this session can last until")
    keep_signed_in: bool
    idle_timeout_seconds: int | None = Field(
        description="Signed out after this long without a request. Null: no idle limit"
    )


OPEN_APPS_HELP = (
    "PLAN-V35 choice 4: the projects that have a page with no tick, like Finance's My claims, by "
    "name, of the projects this backend runs. Everyone signed in sees their tab, a Viewer too. "
    "It doesn't depend on the person. Empty: no project has one"
)
DEMO_HELP = (
    "PLAN-V39 choice 16: true on the demo site (made-up data, and nothing reaches HubSpot, email "
    "or Claude), so the one website build shows its Demo band. False on live. Always sent"
)
HIDDEN_PROJECTS_HELP = (
    "PLAN-V39 choice 11: the projects the demo site hides now, for everyone, the Platform admin "
    "too, in the menu's order: `dashboards` (Reporting), `companies` (with Research and Deals), "
    "`assistant`, `strategy_meeting`, `calendar`, `lead_finder`, `ops` and `finance`. Their "
    "routes answer 404, as a project this backend doesn't run. Always empty on live"
)
SIGN_IN_EXTRAS = ("live_voice", "open_apps", "demo", "hidden_projects")


class LoginOut(OutModel):
    # `live_voice` came in PLAN-V28 (as in `MeOut`), so the website knows it at once after an
    # in-app sign-in, `open_apps` in PLAN-V35 T1-3, and `demo` and `hidden_projects` in PLAN-V39
    # T3-1. The API always sends them, and the website's types leave them optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types(*SIGN_IN_EXTRAS))

    user: UserOut
    session: SessionOut
    platform_admin_name: str | None = Field(
        None, description="The Platform admin's name, for access messages"
    )
    first_sign_in: bool = Field(
        False, description="True on a person's first sign-in before changing their password"
    )
    live_voice: bool = Field(
        False,
        description="PLAN-V28: as `live_voice` in `GET /auth/me`, for the person just signed in",
        json_schema_extra=no_default_in_types,
    )
    open_apps: list[str] = Field(
        default_factory=list,
        description=OPEN_APPS_HELP,
        examples=[["finance"]],
        json_schema_extra=no_default_in_types,
    )
    demo: bool = Field(False, description=DEMO_HELP, json_schema_extra=no_default_in_types)
    hidden_projects: list[str] = Field(
        default_factory=list,
        description=HIDDEN_PROJECTS_HELP,
        examples=[["ops"]],
        json_schema_extra=no_default_in_types,
    )


class MeOut(OutModel):
    """Who is signed in. `user` is null only where sign-in is off (`auth_required` false)."""

    # `live_voice` came in PLAN-V28 T1-1, `open_apps` in PLAN-V35 T1-3, and `demo` and
    # `hidden_projects` in PLAN-V39 T3-1: the API always sends them, and the website's types
    # leave them optional, so older test data still type-checks.
    model_config = ConfigDict(json_schema_extra=optional_in_types(*SIGN_IN_EXTRAS))

    auth_required: bool = Field(
        description="False: sign-in is off on this backend and nothing needs a session"
    )
    user: UserOut | None
    session: SessionOut | None
    platform_admin_name: str | None = Field(
        None, description="The Platform admin's name, for Ask <name> access messages"
    )
    first_sign_in: bool = Field(
        False, description="True on a person's first sign-in before changing their password"
    )
    live_voice: bool = Field(
        False,
        description=(
            "PLAN-V28: true when live voice (Gemini talks back, paid by the minute) may start for "
            "me now: my own switch is on (set by the Platform admin), I may use V (the Call logs "
            "or the Meetings tick, not a Viewer), and the server has it on with its key. With "
            "sign-in off it follows the server alone. False: the free mic, as before"
        ),
        json_schema_extra=no_default_in_types,
    )
    open_apps: list[str] = Field(
        default_factory=list,
        description=OPEN_APPS_HELP,
        examples=[["finance"]],
        json_schema_extra=no_default_in_types,
    )
    demo: bool = Field(False, description=DEMO_HELP, json_schema_extra=no_default_in_types)
    hidden_projects: list[str] = Field(
        default_factory=list,
        description=HIDDEN_PROJECTS_HELP,
        examples=[["ops"]],
        json_schema_extra=no_default_in_types,
    )


class SessionPage(OutModel):
    total: int
    items: list[SessionOut]


class SignedOut(OutModel):
    sessions_ended: int = Field(description="How many of your sessions were still live")


class LogEntryOut(OutModel):
    id: int
    created_at: datetime
    event: Event
    user: UserOut | None = Field(description="Null for a login that matched no account")
    ip: str | None
    device: str
    details: dict[str, Any] = Field(description="Facts only. Never a password or a token")


class LogPage(OutModel):
    total: int
    items: list[LogEntryOut]


# --- Shapes ---------------------------------------------------------------------------------


def user_out(user: User) -> UserOut:
    resolved_features = effective_features(user.role, user.features)
    resolved_apps = apps_from_features(resolved_features) or list(user.apps or [])
    return UserOut(
        id=user.id,
        email=user.email,
        username=user.username,
        name=user.name,
        position=user.position,
        role=cast(Role, user.role),
        apps=resolved_apps,
        features=resolved_features,
        hubspot=hubspot_user(user),
    )


def session_out(session: UserSession, *, current: bool, limits: Limits) -> SessionOut:
    idle = None if session.remember else int(limits.idle.total_seconds())
    return SessionOut(
        id=session.id,
        current=current,
        device=clean.device(session.user_agent),
        user_agent=session.user_agent,
        ip=session.ip,
        created_at=session.created_at,
        last_seen_at=session.last_seen_at,
        expires_at=session.expires_at,
        keep_signed_in=session.remember,
        idle_timeout_seconds=idle,
    )


def _seconds(wait: timedelta) -> int:
    """A wait in whole seconds, rounded up: never tell someone to try again too early."""
    return max(1, math.ceil(wait.total_seconds()))


def _agent(request: Request) -> str | None:
    return request.headers.get("user-agent")


def _cookie_life(session: UserSession, now: datetime) -> int | None:
    """A "Keep me signed in" cookie lives as long as its session. Any other goes with the
    browser."""
    if not session.remember:
        return None
    return max(0, int((session.expires_at - now).total_seconds()))


def _drop_cookie(response: Response, settings: Settings) -> None:
    response.headers.append(
        "set-cookie", cookies.clear_cookie(secure=settings.session_cookie_secure)
    )


# --- Routes ---------------------------------------------------------------------------------


@router.post(
    "/login",
    response_model=LoginOut,
    summary="Sign in",
    responses={
        200: {
            "description": "Signed in. The session cookie is set.",
            "headers": {
                "Set-Cookie": {
                    "description": (
                        "The session cookie: `contour_session` over http, or "
                        "`__Host-contour_session` over HTTPS. HttpOnly, SameSite=Strict, and "
                        "Secure over HTTPS. It lives until the browser closes, or for the "
                        "length of the session with `keep_signed_in`."
                    ),
                    "schema": {"type": "string"},
                }
            },
        },
        401: {
            "description": (
                "The login or the password isn't right (code `invalid_credentials`). When this "
                "wrong try makes the next ones wait, `retry_after_seconds` says how long."
            )
        },
        429: {
            "description": (
                "Too many wrong tries, from this address or at this login (code "
                "`too_many_attempts`). Nothing was checked. `retry_after_seconds` and the "
                "`Retry-After` header say how long to wait."
            )
        },
    },
)
async def login(
    body: LoginRequest,
    request: Request,
    response: Response,
    db: SessionDep,
    settings: AuthSettingsDep,
    hasher: HasherDep,
    unknown: UnknownLoginsDep,
    now: NowDep,
) -> LoginOut:
    """Signs in with an email or a username and a password, and sets the session cookie.

    The answer is the same, and takes as long, whether the login is unknown, the account is
    switched off or the password is wrong, so nobody can learn which accounts exist. A new token
    is made at every sign-in. This is the one route that needs no session.

    **Guessing is limited.** The first 2 wrong tries in a row cost nothing. Each one after that
    makes the next wait longer (2 seconds, doubling, up to a minute), and the 10th locks the login
    for 15 minutes. A login that matches no account is slowed and locked the same way, so the lock
    never says which accounts exist. One IP address may make 20 wrong tries in 15 minutes. A try
    made during a wait is answered 429 and isn't checked. A right password ends the count.
    """
    limits = Limits.from_settings(settings)
    try:
        result = await service.login(
            db,
            identifier=body.login,
            password=body.password,
            remember=body.keep_signed_in,
            ip=client_ip(request),
            user_agent=_agent(request),
            now=now,
            limits=limits,
            rules=Rules.from_settings(settings),
            unknown=unknown,
            hasher=hasher,
        )
    except service.TooManyTries as tries:
        seconds = _seconds(tries.retry_after)
        raise Problem(
            429,
            "Too many tries",
            words.too_many_tries(seconds),
            code="too_many_attempts",
            headers={"Retry-After": str(seconds)},
            retry_after_seconds=seconds,
        ) from None
    except service.InvalidLogin as wrong:
        wait = None if wrong.retry_after is None else _seconds(wrong.retry_after)
        raise Problem(
            401,
            "Sign-in failed",
            words.INVALID_LOGIN,
            code="invalid_credentials",
            retry_after_seconds=wait,
        ) from None
    response.headers.append(
        "set-cookie",
        cookies.set_cookie(
            result.token,
            secure=settings.session_cookie_secure,
            max_age=_cookie_life(result.session, now),
        ),
    )
    admin_name = await users.platform_admin_name(db)
    first = await audit.is_first_sign_in(
        db, result.user.id, kept_since=records.kept_since(settings, now)
    )
    return LoginOut(
        user=user_out(result.user),
        session=session_out(result.session, current=True, limits=limits),
        platform_admin_name=admin_name,
        first_sign_in=first,
        live_voice=live_voice_for(settings, result.user),
        open_apps=open_apps_of(request),
        demo=settings.demo_mode,
        hidden_projects=demo.hidden_list(request.app),
    )


def _too_many(tries: service.TooManyTries) -> Problem:
    seconds = _seconds(tries.retry_after)
    return Problem(
        429,
        "Too many tries",
        words.too_many_tries(seconds),
        code="too_many_attempts",
        headers={"Retry-After": str(seconds)},
        retry_after_seconds=seconds,
    )


async def _invite_ended(db: AsyncSession) -> Problem:
    """One answer for a used, ended or unknown link, naming who to ask (choice 5)."""
    name = await users.platform_admin_name(db)
    who = users.first_name(name) if name else "the person who sent it"
    return Problem(
        410,
        "This link doesn't work",
        f"This link has ended or was already used. Ask {who} for a new one.",
        code="invite_ended",
    )


WELCOME_ERRORS: dict[int | str, dict[str, Any]] = {
    410: {
        "model": ProblemDetails,
        "description": (
            "The link was used, has ended, matches nothing, or its account can't sign in (code "
            "`invite_ended`). One answer for all, naming the Platform admin to ask"
        ),
    },
    429: {
        "model": ProblemDetails,
        "description": (
            "Too many wrong tries from this address, as at sign-in (code `too_many_attempts`). "
            "Nothing was checked. `retry_after_seconds` and `Retry-After` say how long"
        ),
    },
}


@router.post(
    "/welcome/check",
    response_model=WelcomeOut,
    summary="Check an invite link",
    responses=WELCOME_ERRORS,
)
async def welcome_check(
    body: WelcomeCodeIn,
    request: Request,
    response: Response,
    db: SessionDep,
    settings: AuthSettingsDep,
    now: NowDep,
) -> WelcomeOut:
    """What the Welcome page greets a new person with (PLAN-V37 choice 5): their first name and
    what they will sign in with. It doesn't use the code, so an email scanner that opens the link
    can't use it up. Needs no session. A code that matches nothing counts as a wrong sign-in from
    this address, so many wrong codes wait as sign-in's wrong tries do."""
    try:
        found = await invites.check(
            db,
            body.code,
            ip=client_ip(request),
            user_agent=_agent(request),
            now=now,
            rules=Rules.from_settings(settings),
        )
    except service.TooManyTries as tries:
        raise _too_many(tries) from None
    except invites.InviteNotValid:
        raise await _invite_ended(db) from None
    response.headers["Cache-Control"] = "no-store"
    return WelcomeOut(first_name=found.first_name, login=found.login)


@router.post(
    "/welcome",
    response_model=LoginOut,
    summary="Set your password with an invite link, and sign in",
    responses={
        **WELCOME_ERRORS,
        200: {"description": "The password is set, the link is used, and the cookie is set."},
        422: {
            "model": ValidationProblem,
            "description": (
                "The password breaks a rule (code `password_refused`, each problem on "
                "`body.password`). The link still works"
            ),
        },
    },
)
async def welcome(
    body: WelcomeIn,
    request: Request,
    response: Response,
    db: SessionDep,
    settings: AuthSettingsDep,
    hasher: HasherDep,
    now: NowDep,
) -> LoginOut:
    """Sets a new person's own password with their invite link's code (PLAN-V37 choice 5), uses
    the code, and signs them in with a session cookie, as `POST /auth/login` does. The password
    the Platform admin may have made for them is no longer kept to show. Needs no session; the
    waits by internet address and the origin check are sign-in's own. The sign-in log gets
    "invite used", the password change and the sign-in."""
    limits = Limits.from_settings(settings)
    try:
        result = await invites.accept(
            db,
            code=body.code,
            password=body.password,
            remember=body.keep_signed_in,
            ip=client_ip(request),
            user_agent=_agent(request),
            now=now,
            limits=limits,
            rules=Rules.from_settings(settings),
            hasher=hasher,
        )
    except service.TooManyTries as tries:
        raise _too_many(tries) from None
    except invites.InviteNotValid:
        raise await _invite_ended(db) from None
    except PasswordRefused as refused:
        raise Problem(
            422,
            "Pick a stronger password",
            "Look at the password's problems.",
            code="password_refused",
            errors=[{"field": "body.password", "message": problem} for problem in refused.problems],
        ) from None
    response.headers.append(
        "set-cookie",
        cookies.set_cookie(
            result.token,
            secure=settings.session_cookie_secure,
            max_age=_cookie_life(result.session, now),
        ),
    )
    response.headers["Cache-Control"] = "no-store"
    return LoginOut(
        user=user_out(result.user),
        session=session_out(result.session, current=True, limits=limits),
        platform_admin_name=await users.platform_admin_name(db),
        first_sign_in=False,  # they chose their own password: no "starting password" note
        live_voice=live_voice_for(settings, result.user),
        open_apps=open_apps_of(request),
        demo=settings.demo_mode,
        hidden_projects=demo.hidden_list(request.app),
    )


@router.post("/logout", status_code=204, summary="Sign out of this browser")
async def logout(
    request: Request,
    response: Response,
    db: SessionDep,
    auth: MaybeAuthDep,
    settings: AuthSettingsDep,
    now: NowDep,
) -> None:
    """Ends this browser's session and drops its cookie. Where sign-in is off and no one is signed
    in there is nothing to end, and the answer is the same."""
    if auth is not None:
        await service.logout(db, auth, ip=client_ip(request), user_agent=_agent(request), now=now)
    _drop_cookie(response, settings)


@router.post("/logout-everywhere", response_model=SignedOut, summary="Sign out of every browser")
async def logout_everywhere(
    request: Request,
    response: Response,
    db: SessionDep,
    auth: MaybeAuthDep,
    settings: AuthSettingsDep,
    now: NowDep,
) -> SignedOut:
    """Ends every session of the signed-in user, this one too, and drops this browser's cookie."""
    ended = 0
    if auth is not None:
        ended = await service.logout_everywhere(
            db, auth, ip=client_ip(request), user_agent=_agent(request), now=now
        )
    _drop_cookie(response, settings)
    return SignedOut(sessions_ended=ended)


@router.post(
    "/password",
    status_code=204,
    summary="Change your own password",
    responses={
        422: {
            "model": ValidationProblem,
            "description": (
                "`wrong_password` when current is wrong, or password rule errors on body.new"
            ),
        },
        429: {
            "model": ProblemDetails,
            "description": "`too_many_attempts` after too many wrong current tries",
        },
    },
)
async def change_own_password(
    body: ChangePasswordIn,
    request: Request,
    response: Response,
    db: SessionDep,
    auth: MaybeAuthDep,
    settings: AuthSettingsDep,
    hasher: HasherDep,
    now: NowDep,
) -> Response:
    """Checks current password, checks rules on the new one, and signs out other sessions."""
    if auth is None:
        raise Problem(
            401,
            "Sign in needed",
            "Sign in to an account before changing its password.",
            code="auth_required",
        )
    try:
        await service.change_password(
            db,
            user_id=auth.user.id,
            current_session_id=auth.session.id,
            current_password=body.current,
            new_password=body.new,
            ip=client_ip(request),
            user_agent=_agent(request),
            now=now,
            rules=Rules.from_settings(settings),
            hasher=hasher,
        )
    except service.TooManyTries as tries:
        seconds = _seconds(tries.retry_after)
        raise Problem(
            429,
            "Too many tries",
            words.too_many_tries(seconds),
            code="too_many_attempts",
            headers={"Retry-After": str(seconds)},
            retry_after_seconds=seconds,
        ) from None
    except service.WrongCurrentPassword:
        detail = "That isn't your current password."
        raise Problem(
            422,
            "Wrong password",
            detail,
            code="wrong_password",
            errors=[{"field": "body.current", "message": detail}],
        ) from None
    except PasswordRefused as refused:
        message = " ".join(refused.problems)
        raise Problem(
            422,
            "Choose a stronger password",
            message,
            errors=[{"field": "body.new", "message": message}],
        ) from None
    return Response(status_code=204, headers={"Cache-Control": "no-store"})


@router.get("/me", response_model=MeOut, summary="Who is signed in")
async def me(
    request: Request, db: SessionDep, auth: MaybeAuthDep, settings: AuthSettingsDep, now: NowDep
) -> MeOut:
    """The signed-in user and this session. The website asks first, to know whether to show the
    sign-in page. With sign-in off on this backend, `auth_required` is false and `user` is null."""
    if auth is None:
        return MeOut(
            auth_required=settings.auth_required,
            user=None,
            session=None,
            live_voice=live_voice_for(settings, None),
            open_apps=open_apps_of(request),
            demo=settings.demo_mode,
            hidden_projects=demo.hidden_list(request.app),
        )
    admin_name = await users.platform_admin_name(db)
    kept_since = records.kept_since(settings, now)
    first = await audit.is_first_sign_in(db, auth.user.id, kept_since=kept_since)
    return MeOut(
        auth_required=settings.auth_required,
        user=user_out(auth.user),
        session=session_out(auth.session, current=True, limits=Limits.from_settings(settings)),
        platform_admin_name=admin_name,
        first_sign_in=first,
        live_voice=live_voice_for(settings, auth.user),
        open_apps=open_apps_of(request),
        demo=settings.demo_mode,
        hidden_projects=demo.hidden_list(request.app),
    )


def open_apps_of(request: Request) -> list[str]:
    """The loaded projects that have a page with no tick (`AppSpec.open_to_all`, PLAN-V35 choice
    4), so the website shows their tab to everyone signed in. One the demo site hides now is
    left out, as one this backend doesn't run is (PLAN-V39 choice 11)."""
    specs = demo.shown_apps(request.app)
    # Read with a default: signing in must never fail over a project that doesn't say.
    return [spec.name for spec in specs if getattr(spec, "open_to_all", False)]


def live_voice_for(settings: Settings, user: User | None) -> bool:
    """May live voice start for this person now (PLAN-V28 T1-1)? The server's switch and the key
    (`live_voice_ready`), then the person's own switch and V's rule (`can_talk`). With sign-in off
    there is no person: the server's switch alone decides, as the Assistant's routes let anyone
    in there."""
    if not settings.live_voice_ready:
        return False
    if user is None:
        return True
    return user.live_voice and can_talk(user.role, user.features)


@router.get("/sessions", response_model=SessionPage, summary="Your signed-in browsers")
async def my_sessions(
    db: SessionDep,
    auth: MaybeAuthDep,
    settings: AuthSettingsDep,
    now: NowDep,
) -> SessionPage:
    """Every session of the signed-in user that can still be used, the most recently used first."""
    if auth is None:
        return SessionPage(total=0, items=[])
    limits = Limits.from_settings(settings)
    live = await sessions.open_for_user(db, auth.user.id, now=now, limits=limits)
    items = [
        session_out(session, current=session.id == auth.session.id, limits=limits)
        for session in live
    ]
    return SessionPage(total=len(items), items=items)


@router.get("/log", response_model=LogPage, summary="The sign-in log, newest first")
async def sign_in_log(
    db: SessionDep,
    admin: PlatformAdminDep,
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
    offset: Annotated[int, Query(ge=0, le=OFFSET_MAX)] = 0,
) -> LogPage:
    """Every sign-in, failure, lock, sign-out and password change, with the time and the IP
    address. Never a password or a token. Admin only."""
    rows = await audit.newest(db, limit=limit, offset=offset)
    total = await audit.count(db)
    return LogPage(total=total, items=[_log_out(entry, user) for entry, user in rows])


def _log_out(entry: AuditEntry, user: User | None) -> LogEntryOut:
    return LogEntryOut(
        id=entry.id,
        created_at=entry.created_at,
        event=cast(Event, entry.event),  # the table's check keeps it on the list
        user=user_out(user) if user else None,
        ip=entry.ip,
        device=clean.device(entry.user_agent),
        details=entry.details,
    )
