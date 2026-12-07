"""The Platform admin's People tab (PLAN-V9 E1, PLAN-V19 T1-3 to T1-5).

All routes here require `PlatformAdminDep` (`403 platform_admin_only` for any other role).

PLAN-V23 T3-1: each person's HubSpot user (`hubspot`: linked, none or not_set). Add person needs
one choice, their HubSpot user or "No HubSpot user" (422 `hubspot_choice_missing` for neither); a
new "No HubSpot user" person starts with the Call logs tick only, unless ticks are sent. The link
change also takes "No HubSpot user".

PLAN-V26 Part 2: a reset may keep the person signed in, the username can be changed, a locked
person can be unlocked, and every change here records the admin, their address and their device
(`audit.made_by`).

PLAN-V28 T1-1: each person's live voice switch (`live_voice`, off), changed in Edit person.

7 Dec 2026 (Al-khair's ask): an account may last a number of days (`days`, then `expires_at`: it
can't sign in from then, as if switched off); the name can be changed here; the Platform admin may
type the new password or let one be made; the password the Platform admin made or typed is kept
encrypted (`core.auth.shown`) so Show password can give it back, and each look is in the log; and
`GET /people/hubspot-email` reads a HubSpot user's email from HubSpot, to fill in Add person. That
email is never saved or logged: only the account made with it keeps it, as its own email.
"""

import uuid
from datetime import datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Path, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from core.api.deps import SessionDep
from core.api.errors import Problem
from core.api.models import OutModel, SafeText, no_default_in_types, optional_in_types
from core.api.signin import AuthSettingsDep, HasherDep, NowDep, PlatformAdminDep, client_ip
from core.auth import audit, clean, sessions, shown, users
from core.auth.admin import BY_COMMAND, clean_name, create_person, reset_password
from core.auth.features import (
    APPS_ORDER,
    FEATURES,
    AssignableRole,
    Feature,
    Role,
    apps_from_features,
    default_features,
    effective_features,
    is_admin,
    is_platform_admin,
    normalize_features,
)
from core.auth.models import User
from core.auth.passphrase import generate_password
from core.auth.passwords import MAX_LENGTH as PASSWORD_MAX
from core.auth.passwords import PasswordRefused, require_good_password
from core.auth.sessions import AuthContext
from core.auth.users import LoginTaken
from core.config import Settings
from core.hubspot import owners
from core.hubspot.client import HubSpotError, email_key
from core.hubspot.connection import open_hubspot
from core.hubspot.owners import HUBSPOT_USER_HELP, HubSpotOwnerLink, HubSpotUser

router = APIRouter(prefix="/people", tags=["people"])

BY_ADMIN = "admin"  # what the sign-in log says made an account from the People tab
# A new person with "No HubSpot user" starts with this tick only (PLAN-V23 choice 13): Meetings
# can be added, for someone who writes pre-reads.
NO_HUBSPOT_USER_TICKS: tuple[Feature, ...] = ("companies.call_logs",)
BOTH_CHOICES = "Pick one: their HubSpot user, or No HubSpot user."
DAYS_MAX = 3650  # the longest an account can be given: ten years
DAYS_HELP = (
    "How many days the account lasts, from now. From then it can't sign in, as if switched off. "
    "null: no end"
)


class LockOut(OutModel):
    until: datetime = Field(description="When the lock ends by itself")
    wrong_tries: int = Field(description="The wrong passwords in a row that locked it")


class PersonOut(OutModel):
    # `hubspot` (PLAN-V23 T3-1), `lock` (PLAN-V26 T2-4) and `live_voice` (PLAN-V28 T1-1): the API
    # always sends them, and the website's types leave them optional, so older test data still
    # type-checks.
    model_config = ConfigDict(
        json_schema_extra=optional_in_types(
            "hubspot", "lock", "live_voice", "expires_at", "password_shown", "weekly_report"
        )
    )

    id: uuid.UUID
    name: str
    email: str
    username: str | None
    position: str | None = Field(None, description="Optional job title, like Sales Director")
    role: Role
    apps: list[str] = Field(description="The projects this person may use, filled from features")
    features: list[str] = Field(description="The feature ticks enabled on this account")
    active: bool = Field(description="false: this account can't sign in")
    created_at: datetime
    last_signed_in_at: datetime | None
    hubspot_owner: HubSpotOwnerLink | None = Field(
        description=(
            "Who this person is in HubSpot: the calls they log land under this owner. null: no "
            "link, so HubSpot shows their calls as unassigned"
        )
    )
    hubspot: HubSpotUser = Field(description="Their HubSpot user (PLAN-V23). " + HUBSPOT_USER_HELP)
    lock: LockOut | None = Field(
        None,
        description=(
            "Too many wrong passwords in a row locked this account (PLAN-V26). null: not locked"
        ),
        json_schema_extra=no_default_in_types,
    )
    live_voice: bool = Field(
        False,
        description=(
            "Live voice (paid by the minute) is on for this person (PLAN-V28). Off for everyone "
            "to start. It works only while the server has live voice on, and with V's tick"
        ),
        json_schema_extra=no_default_in_types,
    )
    weekly_report: bool = Field(
        True,
        description=(
            "'Gets a weekly report' (PLAN-V35 T5-2): on for everyone to start. A weekly report "
            "is made only for a person who also has a HubSpot user and the Call logs tick, so "
            "the switch alone doesn't give one"
        ),
        json_schema_extra=no_default_in_types,
    )
    expires_at: datetime | None = Field(
        None,
        description=(
            "When the account's days end (7 Dec 2026): from then it can't sign in. null: no end"
        ),
        json_schema_extra=no_default_in_types,
    )
    password_shown: bool = Field(
        False,
        description=(
            "Show password has a copy: the password the Platform admin made or typed last. false: "
            "the person chose their own, or it was set before this was kept"
        ),
        json_schema_extra=no_default_in_types,
    )


class PersonCreatedOut(PersonOut):
    starting_password: str = Field(
        description=(
            "The starting password, typed or made. Show password gives it again later, from an "
            "encrypted copy"
        )
    )


class ResetPasswordOut(OutModel):
    starting_password: str = Field(
        description=(
            "The new password, typed or made. Show password gives it again later, from an "
            "encrypted copy"
        )
    )


class ShownPasswordOut(OutModel):
    login: str = Field(description="What they sign in with: their username, or their email")
    password: str = Field(description="The password the Platform admin made or typed last")


class HubSpotEmailOut(OutModel):
    email: str | None = Field(
        description=(
            "The HubSpot user's email, read from HubSpot now and never saved here. null: HubSpot "
            "has none for this user"
        )
    )


class ResetPasswordIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sign_out: bool = Field(
        True,
        description=(
            "Sign them out everywhere. false: the new password works at once, and their open "
            "browsers stay signed in"
        ),
    )
    password: str | None = Field(
        None,
        min_length=1,
        max_length=PASSWORD_MAX,
        json_schema_extra=no_default_in_types,
        description=(
            "The new password, typed by the Platform admin. Left out or null: one is made. It "
            "must meet the password rules (422 with each problem)"
        ),
    )


# The most ticks one request may list: twice the twenty there are (PLAN-V35 choice 2), so a list
# with repeats still fits, and a huge one is refused before it is read.
FEATURES_MAX = 40


def _dedupe_features(value: list[Feature]) -> list[Feature]:
    return [f for f in FEATURES if f in value]


class PersonIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: SafeText = Field(min_length=1, max_length=120, examples=["Marcus Lee"])
    email: SafeText = Field(max_length=254, examples=["marcus@contourinteriors.com.au"])
    username: SafeText | None = Field(None, max_length=64)
    position: SafeText | None = Field(None, max_length=clean.POSITION_MAX)
    role: AssignableRole = "staff"
    features: list[Feature] | None = Field(
        None,
        max_length=FEATURES_MAX,
        description=(
            "Ticks for this account. Left out: the role's starting ticks, or the Call logs tick "
            "only for No HubSpot user."
        ),
    )
    hubspot_owner_id: SafeText | None = Field(
        None,
        max_length=32,
        description=(
            "Their HubSpot user: an active owner's id from GET /hubspot/owners. A new person "
            "needs this or `no_hubspot_user` (422 `hubspot_choice_missing` for neither)"
        ),
        examples=["301"],
    )
    no_hubspot_user: bool = Field(
        False,
        description=(
            "true: this person has no HubSpot login, like a designer (PLAN-V23 T3-1). Their calls "
            "go to HubSpot with no owner, and they get no HubSpot tasks"
        ),
    )
    days: int | None = Field(
        None, ge=1, le=DAYS_MAX, description=DAYS_HELP, json_schema_extra=no_default_in_types
    )
    password: str | None = Field(
        None,
        min_length=1,
        max_length=PASSWORD_MAX,
        json_schema_extra=no_default_in_types,
        description=(
            "The starting password, typed by the Platform admin. Left out or null: one is made. "
            "It must meet the password rules (422 with each problem)"
        ),
    )

    @field_validator("features")
    @classmethod
    def _clean_features(cls, value: list[Feature] | None) -> list[Feature] | None:
        return None if value is None else _dedupe_features(value)

    @field_validator("hubspot_owner_id")
    @classmethod
    def _owner_trimmed(cls, value: str | None) -> str | None:
        return (value or "").strip() or None


class PersonPatch(BaseModel):
    """A merge patch: a field left out stays as it is."""

    model_config = ConfigDict(extra="forbid")

    features: list[Feature] | None = Field(None, max_length=FEATURES_MAX)
    name: SafeText | None = Field(
        None,
        max_length=120,
        description="The name the top bar and the lists show (7 Dec 2026). It can't be empty",
    )
    days: int | None = Field(
        None,
        ge=1,
        le=DAYS_MAX,
        description=DAYS_HELP + ". Not for your own account or the Platform admin's",
    )
    username: SafeText | None = Field(
        None,
        max_length=64,
        description=(
            "Lower case, no @, not taken (409 `username_taken`). null or empty: no username, so "
            "they sign in with their email"
        ),
    )
    position: SafeText | None = Field(None, max_length=clean.POSITION_MAX)
    role: AssignableRole | None = None
    active: bool | None = None
    live_voice: bool | None = Field(
        None,
        description=(
            "Live voice (paid by the minute) for this person (PLAN-V28 choice 16): true or false. "
            "It works only while the server has live voice on, and with the Call logs or the "
            "Meetings tick. A change applies to their next talk"
        ),
    )
    weekly_report: bool | None = Field(
        None,
        description=(
            "'Gets a weekly report' for this person (PLAN-V35 T5-2): true or false. Off: no "
            "report is drafted for them, no reminder goes, and they aren't in Monday's email. "
            "Reports they already have stay"
        ),
    )

    @field_validator("features")
    @classmethod
    def _clean_features(cls, value: list[Feature] | None) -> list[Feature] | None:
        return None if value is None else _dedupe_features(value)


class HubSpotOwnerIn(BaseModel):
    """Who a person is in HubSpot, chosen by hand. null clears it; null with `no_hubspot_user`
    marks the person "No HubSpot user"."""

    model_config = ConfigDict(extra="forbid")

    owner_id: SafeText | None = Field(
        max_length=32,
        description="An active owner's id from GET /hubspot/owners, or null to clear the link",
        examples=["301"],
    )
    # Nullable with no default value, so a call written before PLAN-V23 (`{"owner_id": ...}`)
    # still fits the website's types: null and false both mean "not marked".
    no_hubspot_user: bool | None = Field(
        None,
        description=(
            "true, with owner_id null: mark the person No HubSpot user (PLAN-V23 T3-1). It clears "
            "any link, and a link clears it. Left out, null or false: the link changes as before"
        ),
    )

    @field_validator("owner_id")
    @classmethod
    def _trimmed(cls, value: str | None) -> str | None:
        return None if value is None else value.strip()


def _lock(user: User, now: datetime, settings: Settings) -> LockOut | None:
    """The lock, while there is one. The short waits before the 10th wrong try aren't locks."""
    until = user.locked_until
    if until is None or until <= now or user.failed_attempts < settings.login_lock_tries:
        return None
    return LockOut(until=until, wrong_tries=user.failed_attempts)


def _out_fields(
    user: User, hubspot_owner: HubSpotOwnerLink | None, lock: LockOut | None
) -> dict[str, object]:
    resolved_features = effective_features(user.role, user.features)
    resolved_apps = apps_from_features(resolved_features) or list(user.apps or [])
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "username": user.username,
        "position": user.position,
        "role": user.role,
        "apps": resolved_apps,
        "features": resolved_features,
        "active": user.active,
        "created_at": user.created_at,
        "last_signed_in_at": user.last_signed_in_at,
        "hubspot_owner": hubspot_owner,
        "hubspot": owners.hubspot_user(user),
        "lock": lock,
        "live_voice": bool(user.live_voice),
        "weekly_report": bool(user.weekly_report),
        "expires_at": user.expires_at,
        "password_shown": user.shown_password is not None,
    }


def _out(user: User, hubspot_owner: HubSpotOwnerLink | None, lock: LockOut | None) -> PersonOut:
    return PersonOut.model_validate(_out_fields(user, hubspot_owner, lock))


async def _out_with_owner(
    session: AsyncSession, user: User, now: datetime, settings: Settings
) -> PersonOut:
    links = await owners.links_of(session, [user])
    return _out(user, links.get(user.id), _lock(user, now, settings))


def _made_by(admin: AuthContext | None, request: Request) -> dict[str, object]:
    return audit.made_by(
        admin.user if admin else None,
        ip=client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )


def _username_taken() -> Problem:
    return Problem(
        409,
        "That username is taken",
        "Someone else has this username. Pick another.",
        code="username_taken",
        errors=[{"field": "body.username", "message": "This username already has an account."}],
    )


def _invalid(field: str, message: str) -> Problem:
    return Problem(
        422,
        "Some fields need a fix",
        "Look at the fields listed.",
        errors=[{"field": f"body.{field}", "message": message}],
    )


def hubspot_choice_missing() -> Problem:
    """A new person needs their HubSpot user, or "No HubSpot user" (PLAN-V23 T3-1)."""
    return Problem(
        422,
        "Pick their HubSpot user",
        "Pick this person's HubSpot user from the list, or pick No HubSpot user.",
        code="hubspot_choice_missing",
        errors=[
            {
                "field": "body.hubspot_owner_id",
                "message": "Pick their HubSpot user, or No HubSpot user.",
            }
        ],
    )


def _password_refused(field: str, refused: PasswordRefused) -> Problem:
    return Problem(
        422,
        "Pick a stronger password",
        "Look at the password's problems.",
        code="password_refused",
        errors=[{"field": f"body.{field}", "message": problem} for problem in refused.problems],
    )


def _new_password(typed: str | None, *, email: str, username: str | None) -> str:
    """The password the Platform admin typed, checked by the rules, or a made one."""
    if typed is None:
        return generate_password(email=email, username=username)
    try:
        require_good_password(typed, email=email, username=username)
    except PasswordRefused as refused:
        raise _password_refused("password", refused) from None
    return typed


def _ends(now: datetime, days: int | None) -> datetime | None:
    return None if days is None else now + timedelta(days=days)


def owner_not_active() -> Problem:
    return _invalid("owner_id", "This isn't an active HubSpot owner. Pick one from the list.")


@router.get("", response_model=list[PersonOut], summary="Everyone with an account")
async def list_people(
    session: SessionDep, admin: PlatformAdminDep, now: NowDep, settings: AuthSettingsDep
) -> list[PersonOut]:
    people = list(await session.scalars(select(User).order_by(func.lower(User.name), User.email)))
    links = await owners.links_of(session, people)
    return [_out(user, links.get(user.id), _lock(user, now, settings)) for user in people]


@router.post(
    "",
    status_code=201,
    response_model=PersonCreatedOut,
    summary="Add a person",
    description=(
        "A new account with a starting password in this answer: the one typed in `password`, or "
        "a made one. Show password gives it again later. `days`: how long the account lasts. It "
        "needs "
        "one HubSpot choice: `hubspot_owner_id` (their HubSpot user, an active owner from GET "
        "/hubspot/owners) or `no_hubspot_user: true` (PLAN-V23 T3-1). 422 "
        "`hubspot_choice_missing` for neither, and a field error for both or an owner that isn't "
        "active. A No HubSpot user person starts with the Call logs tick only, unless `features` "
        "are sent. Platform admin only."
    ),
)
async def add_person(
    body: PersonIn,
    request: Request,
    response: Response,
    session: SessionDep,
    admin: PlatformAdminDep,
    now: NowDep,
    settings: AuthSettingsDep,
    hasher: HasherDep,
) -> PersonCreatedOut:
    try:
        cleaned_email = clean.email(body.email)
    except ValueError as error:
        raise _invalid("email", str(error)) from None
    try:
        cleaned_username = clean.username(body.username)
    except ValueError as error:
        raise _invalid("username", str(error)) from None
    try:
        cleaned_position = clean.position(body.position)
    except ValueError as error:
        raise _invalid("position", str(error)) from None
    if body.hubspot_owner_id is None and not body.no_hubspot_user:
        raise hubspot_choice_missing()
    if body.hubspot_owner_id is not None and body.no_hubspot_user:
        raise _invalid("no_hubspot_user", BOTH_CHOICES)
    if body.hubspot_owner_id is not None and not await owners.is_active(
        session, body.hubspot_owner_id
    ):
        raise _invalid(
            "hubspot_owner_id", "This isn't an active HubSpot owner. Pick one from the list."
        )

    starting = _new_password(body.password, email=cleaned_email, username=cleaned_username)
    if body.features is not None:
        chosen_features = [str(feature) for feature in body.features]
    elif body.no_hubspot_user:
        chosen_features = list(NO_HUBSPOT_USER_TICKS)
    else:
        chosen_features = default_features(body.role)
    try:
        user = await create_person(
            session,
            email=cleaned_email,
            username=cleaned_username,
            name=body.name,
            position=cleaned_position,
            role=body.role,
            features=chosen_features,
            password=starting,
            now=now,
            hasher=hasher,
            by=BY_ADMIN if admin is not None else BY_COMMAND,
            hubspot_owner_id=body.hubspot_owner_id,
            no_hubspot_user=body.no_hubspot_user,
            made_by=_made_by(admin, request),
            expires_at=_ends(now, body.days),
            shown_password=shown.seal(starting, settings),
        )
    except LoginTaken as taken:
        raise _invalid(taken.field, f"This {taken.field} already has an account.") from None
    response.headers["Cache-Control"] = "no-store"
    created = await _out_with_owner(session, user, now, settings)
    return PersonCreatedOut.model_validate(created.model_dump() | {"starting_password": starting})


@router.patch(
    "/{user_id}",
    response_model=PersonOut,
    summary="Change a person's name, username, ticks, position, role, days or sign-in",
    description=(
        "A merge patch: only the fields sent change. `days` sets how long the account lasts from "
        "now, and null takes the end away (not for your own account or the Platform admin's). "
        "`live_voice` (PLAN-V28) turns the paid live "
        "voice on or off for this person; the sign-in log keeps who changed it. "
        "`weekly_report` (PLAN-V35) switches 'Gets a weekly report' on or off. Platform admin "
        "only (403 `platform_admin_only`)."
    ),
)
async def change_person(
    user_id: Annotated[uuid.UUID, Path()],
    body: PersonPatch,
    request: Request,
    session: SessionDep,
    admin: PlatformAdminDep,
    now: NowDep,
    settings: AuthSettingsDep,
) -> PersonOut:
    user = await session.get(User, user_id, with_for_update=True)
    if user is None:
        raise Problem(404, "No such person", "The account may have been removed.")
    sent = body.model_fields_set
    is_self = admin is not None and admin.user.id == user.id
    if is_self and "role" in sent and body.role != user.role:
        raise _invalid("role", "You can't change your own role.")
    if is_platform_admin(user.role) and "role" in sent and body.role is not None:
        raise _invalid("role", "The Platform admin role changes with a server command.")
    if (is_self or is_platform_admin(user.role)) and "active" in sent and body.active is False:
        raise _invalid("active", "You can't switch your own account off.")
    if (is_self or is_platform_admin(user.role)) and "days" in sent and body.days is not None:
        raise _invalid("days", "Your own account and the Platform admin's can't have an end.")
    if "name" in sent:
        try:
            user.name = clean_name(body.name or "")
        except ValueError as error:
            raise _invalid("name", str(error)) from None
    if "days" in sent:
        user.expires_at = _ends(now, body.days)
        if body.days is not None and users.expired(user, now):
            await sessions.end_for_user(session, user.id, now)
    renamed: dict[str, str | None] = {}
    if "username" in sent:
        try:
            wanted = clean.username(body.username)
        except ValueError as error:
            raise _invalid("username", str(error)) from None
        if wanted != user.username:
            renamed = {"username_from": user.username, "username_to": wanted}
            try:
                await users.change_username(session, user, wanted)  # the old one stops at once
            except LoginTaken:
                raise _username_taken() from None
    if "position" in sent:
        try:
            user.position = clean.position(body.position)
        except ValueError as error:
            raise _invalid("position", str(error)) from None
    was_admin = is_admin(user.role)
    if "role" in sent and body.role is not None:
        user.role = body.role
    if is_admin(user.role):
        user.features = list(FEATURES)
        user.apps = list(APPS_ORDER)
    elif "features" in sent and body.features is not None:
        user.features = normalize_features(body.features)
        user.apps = apps_from_features(user.features)
    elif was_admin:
        # An Admin holds every tick by role. Leaving that role with no ticks sent must not keep
        # them all (the opt-in ones too, like approving claims): the new role's own start.
        user.features = default_features(user.role)
        user.apps = apps_from_features(user.features)
    if "active" in sent and body.active is not None:
        user.active = body.active
        if not user.active:
            await sessions.end_for_user(session, user.id, now)
    if "live_voice" in sent and body.live_voice is not None:
        user.live_voice = body.live_voice  # a paid service: the log keeps who turned it on
    if "weekly_report" in sent and body.weekly_report is not None:
        user.weekly_report = body.weekly_report
    audit.add_entry(
        session,
        "account_changed",
        user_id=user.id,
        details={
            "fields": sorted(sent),
            "role": user.role,
            "features": list(user.features or []),
            "apps": list(user.apps or []),
            "live_voice": bool(user.live_voice),
            "weekly_report": bool(user.weekly_report),
            "expires_at": user.expires_at.isoformat() if user.expires_at else None,
            **renamed,
            **_made_by(admin, request),
        },
        at=now,
    )
    await session.commit()
    await session.refresh(user)
    return await _out_with_owner(session, user, now, settings)


@router.post(
    "/{user_id}/password",
    response_model=ResetPasswordOut,
    summary="Reset a person's password",
    description=(
        "Sets the password typed in `password`, or makes one, and returns it. It works at once, "
        "and it lifts a lock. Show password gives it again later. `sign_out` (the default, also "
        "with no body) ends all open sessions of that person; false keeps their open browsers "
        "signed in (PLAN-V26). Platform admin only."
    ),
)
async def reset_person_password(
    user_id: Annotated[uuid.UUID, Path()],
    request: Request,
    response: Response,
    session: SessionDep,
    admin: PlatformAdminDep,
    now: NowDep,
    hasher: HasherDep,
    settings: AuthSettingsDep,
    body: ResetPasswordIn | None = None,
) -> ResetPasswordOut:
    user = await session.get(User, user_id, with_for_update=True)
    if user is None:
        raise Problem(404, "No such person", "The account may have been removed.")
    starting = _new_password(
        body.password if body else None, email=user.email, username=user.username
    )
    await reset_password(
        session,
        user,
        starting,
        now=now,
        hasher=hasher,
        by=BY_ADMIN if admin is not None else BY_COMMAND,
        sign_out=body.sign_out if body else True,
        made_by=_made_by(admin, request),
        shown_password=shown.seal(starting, settings),
    )
    response.headers["Cache-Control"] = "no-store"
    return ResetPasswordOut(starting_password=starting)


NO_COPY = Problem(
    404,
    "There's no copy of this password",
    "They chose their own password, or it was set before copies were kept. Make a new one to see "
    "it.",
    code="no_password_copy",
)


@router.post(
    "/{user_id}/password/show",
    response_model=ShownPasswordOut,
    summary="Show a person's password",
    description=(
        "The password the Platform admin made or typed last, from its encrypted copy, with what "
        "they sign in with. Each look is in the sign-in log. 404 `no_password_copy` when there is "
        "none: the person chose their own, it was set before copies were kept (7 Dec 2026), or "
        "the server's key changed. Platform admin only."
    ),
)
async def show_person_password(
    user_id: Annotated[uuid.UUID, Path()],
    request: Request,
    response: Response,
    session: SessionDep,
    admin: PlatformAdminDep,
    now: NowDep,
    settings: AuthSettingsDep,
) -> ShownPasswordOut:
    user = await session.get(User, user_id)
    if user is None:
        raise Problem(404, "No such person", "The account may have been removed.")
    password = shown.unseal(user.shown_password, settings)
    if password is None:
        raise NO_COPY
    # The log's kinds are a fixed list in the database, so a look is an `account_changed` that
    # changed no field. Never the password itself.
    audit.add_entry(
        session,
        "account_changed",
        user_id=user.id,
        details={"fields": [], "looked_at": "sign_in_details", **_made_by(admin, request)},
        at=now,
    )
    await session.commit()
    response.headers["Cache-Control"] = "no-store"
    return ShownPasswordOut(login=user.username or user.email, password=password)


@router.get(
    "/hubspot-email",
    response_model=HubSpotEmailOut,
    summary="A HubSpot user's email, to fill in Add person",
    description=(
        "Reads the active HubSpot users' emails from HubSpot now and gives back this one's. It is "
        "never saved, logged or put in an error: only an account made with it keeps it, as its "
        "own email. 503 `hubspot_not_set_up` without a key, 502 `hubspot_failed` when HubSpot "
        "doesn't answer. Platform admin only."
    ),
)
async def hubspot_email(
    request: Request,
    response: Response,
    session: SessionDep,
    admin: PlatformAdminDep,
    owner_id: Annotated[SafeText, Query(min_length=1, max_length=32, examples=["301"])],
) -> HubSpotEmailOut:
    wanted = owner_id.strip()
    if not await owners.is_active(session, wanted):
        raise owner_not_active()
    async with open_hubspot(request.app) as client:
        if client is None:
            raise Problem(
                503,
                "HubSpot isn't set up",
                "Type their email instead.",
                code="hubspot_not_set_up",
            )
        try:
            by_email = await client.owner_emails()
        except HubSpotError as error:
            raise Problem(
                502,
                "HubSpot didn't answer",
                "Type their email, or try again in a minute.",
                code="hubspot_failed",
            ) from error
    found = next((email for email, owner in by_email.items() if owner == wanted), None)
    response.headers["Cache-Control"] = "no-store"
    return HubSpotEmailOut(email=email_key(found))


@router.post(
    "/{user_id}/unlock",
    response_model=PersonOut,
    summary="Unlock a person",
    description=(
        "Lifts the lock that too many wrong passwords set and clears the count, so the right "
        "password works at once. A person who isn't locked is returned as they are. Platform "
        "admin only."
    ),
)
async def unlock_person(
    user_id: Annotated[uuid.UUID, Path()],
    request: Request,
    session: SessionDep,
    admin: PlatformAdminDep,
    now: NowDep,
    settings: AuthSettingsDep,
) -> PersonOut:
    user = await session.get(User, user_id, with_for_update=True)
    if user is None:
        raise Problem(404, "No such person", "The account may have been removed.")
    if user.failed_attempts or user.locked_until is not None:
        # The log's kinds are a fixed list in the database, so an unlock is an `account_changed`.
        was = {
            "fields": ["lock"],
            "unlocked": True,
            "wrong_tries": user.failed_attempts,
            "locked_until": user.locked_until.isoformat() if user.locked_until else None,
        }
        users.unlock(user)
        audit.add_entry(
            session,
            "account_changed",
            user_id=user.id,
            details=was | _made_by(admin, request),
            at=now,
        )
        await session.commit()
        await session.refresh(user)
    return await _out_with_owner(session, user, now, settings)


@router.put(
    "/{user_id}/hubspot-owner",
    response_model=PersonOut,
    summary="Set or clear who a person is in HubSpot",
    description=(
        "Links the account to a HubSpot owner by hand, so the calls, tasks and notes this person "
        "logs land under that owner in HubSpot. `owner_id` is an active owner from GET "
        "/hubspot/owners. The HubSpot sync never changes a link set by hand. "
        '`{"owner_id": null}` clears the link (and the mark: `hubspot` not_set), and the next '
        "sync may then match the person by email again. "
        '`{"owner_id": null, "no_hubspot_user": true}` marks the person No HubSpot user '
        "(PLAN-V23 T3-1): it clears any link, the sync never links them, and a link set later "
        "clears the mark. Both an owner and the mark is a field error. Platform admin only."
    ),
)
async def set_hubspot_owner(
    user_id: Annotated[uuid.UUID, Path()],
    body: HubSpotOwnerIn,
    request: Request,
    session: SessionDep,
    admin: PlatformAdminDep,
    now: NowDep,
    settings: AuthSettingsDep,
) -> PersonOut:
    mark = body.no_hubspot_user is True
    if body.owner_id is not None and mark:
        raise _invalid("no_hubspot_user", BOTH_CHOICES)
    try:
        user = await owners.set_by_hand(session, user_id, body.owner_id, no_hubspot_user=mark)
    except owners.OwnerNotActive:
        raise owner_not_active() from None
    if user is None:
        raise Problem(404, "No such person", "The account may have been removed.")
    audit.add_entry(
        session,
        "account_changed",
        user_id=user.id,
        details={
            "fields": ["hubspot_owner"],
            "hubspot_owner_id": user.hubspot_owner_id,
            "hubspot": owners.hubspot_user(user),
            **_made_by(admin, request),
        },
        at=now,
    )
    await session.commit()
    await session.refresh(user)
    return await _out_with_owner(session, user, now, settings)
