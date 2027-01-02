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

PLAN-V37 T1-2 (choices 1, 3, 4, 6 and 8): Add person may send an invite (`invite: true`): the
account gets a random password nobody sees, and an email with a link to set their own
(`core.auth.invites`). The answer has the link, when it ends, and whether the email went: a failed
email never stops the account. `POST /people/{id}/invite` sends it again (the same link while it
works and a copy is kept, else a new one, and the old one stops), and `GET /people/{id}/invite`
gives the link to copy. Each person says where their invite stands (`invite`). A non-Contour
address is allowed, and flagged (`outside`, and `GET /people/email-domains` for the warning under
the email box).

14 Dec 2026 (Al-khair's ask): the Platform admin can send an invite any number of times, to anyone
who can sign in, even once they have joined (no more 409 `already_joined`). Their link then sets a
new password. An invite counts only if it went after the person's last sign-in
(`invites.sent_since_sign_in`), so the row, Copy invite link and the Welcome page agree.

PLAN-V37 T2-1 (choices 9 to 14 and 16): `DELETE /people/{id}` deletes a person and keeps the
record (`core.auth.deletion`): they're signed out and can't sign in, their HubSpot user is free,
their invite stops and their Outlook keys go. `POST /people/{id}/restore` brings them back. The
list gives each person's `deleted_at` and who deleted them. A deleted person's email and username
stay theirs: Add person with one gets 409 `restore_instead`, naming them. A deleted person can't be
changed until they are restored (409 `person_deleted`).

1 Jan 2027 (Al-khair's ask): each person's `department` (`core.auth.departments`). Picking one gives
a Staff user or a Viewer that department's ticks, unless `features` are sent with it. An Admin has
every tick, so for them it is only a label. Clearing it, or sending the one they have, changes no
tick, and nobody has one until it is picked.
"""

import uuid
from collections.abc import Mapping
from datetime import datetime, timedelta
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Path, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from core.api.deps import SessionDep
from core.api.errors import Problem
from core.api.models import OutModel, SafeText, no_default_in_types, optional_in_types
from core.api.signin import AuthSettingsDep, HasherDep, NowDep, PlatformAdminDep, client_ip
from core.auth import audit, clean, deletion, invites, sessions, shown, users
from core.auth.admin import BY_COMMAND, clean_name, create_person, reset_password
from core.auth.departments import Department, known_department, starting_features
from core.auth.features import (
    APPS_ORDER,
    FEATURES,
    AssignableRole,
    Feature,
    Role,
    apps_from_features,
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
from core.hubspot.mapping import DEFAULT_TIME_ZONE
from core.hubspot.owners import HUBSPOT_USER_HELP, HubSpotOwnerLink, HubSpotUser

router = APIRouter(prefix="/people", tags=["people"])

BY_ADMIN = "admin"  # what the sign-in log says made an account from the People tab
# A new person with "No HubSpot user" starts with this tick only (PLAN-V23 choice 13): Meetings
# can be added, for someone who writes pre-reads.
NO_HUBSPOT_USER_TICKS: tuple[Feature, ...] = ("companies.call_logs",)
BOTH_CHOICES = "Pick one: their HubSpot user, or No HubSpot user."
DEPARTMENT_HELP = (
    "Where they work at Contour (1 Jan 2027). It gives no access by itself: picking one sets their "
    "ticks"
)
DAYS_MAX = 3650  # the longest an account can be given: ten years
DAYS_HELP = (
    "How many days the account lasts, from now. From then it can't sign in, as if switched off. "
    "null: no end"
)


class InviteStateOut(OutModel):
    sent_at: datetime = Field(description="When the invite went last")
    ends_at: datetime = Field(description="When its link stops working: 7 days after it went")
    ended: bool = Field(description="true: the link has ended. Send again makes a new one")
    email_failed: bool = Field(
        description="true: its email didn't go. Copy invite link and send it by hand"
    )
    can_copy: bool = Field(
        description=(
            "true: Copy invite link can give the link (GET /people/{id}/invite). false: it ended, "
            "or no encrypted copy is kept, so Send again makes a new one"
        )
    )


class InviteSentOut(OutModel):
    to: str = Field(description="The address the invite went to: the account's own email")
    link: str = Field(
        description=(
            "The link to copy: it works once, until ends_at. A key to the account: never logged"
        )
    )
    ends_at: datetime
    emailed: bool = Field(
        description="false: the email didn't go. The account and the link are there all the same"
    )
    email_error: str | None = Field(
        description="The email's own plain words when it didn't go, like Email isn't set up"
    )
    outside: bool = Field(description="true: not a Contour address (choice 4): check it")
    new_link: bool = Field(
        description=(
            "true: a new link was made, and any old one stopped. false: the same link went again, "
            "and works 7 days from now"
        )
    )


class InviteLinkOut(OutModel):
    link: str = Field(description="The invite link, from its encrypted copy")
    ends_at: datetime = Field(description="When it stops working")


class EmailDomainsOut(OutModel):
    domains: list[str] = Field(
        description="Contour's own email domains: an address with another one gets a warning",
        examples=[["contourinteriors.com.au"]],
    )


class LockOut(OutModel):
    until: datetime = Field(description="When the lock ends by itself")
    wrong_tries: int = Field(description="The wrong passwords in a row that locked it")


# `hubspot` (PLAN-V23 T3-1), `lock` (PLAN-V26 T2-4), `live_voice` (PLAN-V28 T1-1) and later ones:
# the API always sends them, and the website's types leave them optional, so older test data
# still type-checks.
PERSON_OPTIONAL = (
    "department",
    "hubspot",
    "lock",
    "live_voice",
    "expires_at",
    "password_shown",
    "weekly_report",
    "invite",
    "deleted_at",
    "deleted_by_name",
)


class PersonOut(OutModel):
    model_config = ConfigDict(json_schema_extra=optional_in_types(*PERSON_OPTIONAL))

    id: uuid.UUID
    name: str
    email: str
    username: str | None
    position: str | None = Field(None, description="Optional job title, like Sales Director")
    department: Department | None = Field(
        None,
        description=DEPARTMENT_HELP + ". null: none picked",
        json_schema_extra=no_default_in_types,
    )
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
    invite: InviteStateOut | None = Field(
        None,
        description=(
            "Where their invite stands (PLAN-V37 choice 6): when it went, when it ends, and "
            "whether its email failed. null: no invite waiting (it was used, or they have signed "
            "in since it went)"
        ),
        json_schema_extra=no_default_in_types,
    )
    deleted_at: datetime | None = Field(
        None,
        description=(
            "When they were deleted (PLAN-V37 choice 13): hidden, can't sign in, record kept. "
            "Restore brings them back. null: not deleted"
        ),
        json_schema_extra=no_default_in_types,
    )
    deleted_by_name: str | None = Field(
        None,
        description=(
            "The name of who deleted them, for 'Deleted 9 Dec by Al-khair'. null: not deleted, "
            "or that account is gone"
        ),
        json_schema_extra=no_default_in_types,
    )


class PersonCreatedOut(PersonOut):
    model_config = ConfigDict(json_schema_extra=optional_in_types(*PERSON_OPTIONAL, "invite_sent"))

    starting_password: str | None = Field(
        description=(
            "The starting password, typed or made. Show password gives it again later, from an "
            "encrypted copy. null with an invite: no password is shown"
        )
    )
    invite_sent: InviteSentOut | None = Field(
        None,
        description=(
            "With `invite: true` (PLAN-V37): the link, when it ends, and whether the email went. "
            "null: no invite"
        ),
        json_schema_extra=no_default_in_types,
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
    department: Department | None = Field(
        None,
        description=DEPARTMENT_HELP + ", when `features` are left out",
        json_schema_extra=no_default_in_types,
        examples=["finance"],
    )
    role: AssignableRole = "staff"
    features: list[Feature] | None = Field(
        None,
        max_length=FEATURES_MAX,
        description=(
            "Ticks for this account. Left out: the department's ticks. With no department: the "
            "role's starting ticks, or the Call logs tick only for No HubSpot user."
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
            "It must meet the password rules (422 with each problem). Not with `invite`"
        ),
    )
    invite: bool = Field(
        False,
        description=(
            "true: send an invite (PLAN-V37 choice 1). The account gets a random password nobody "
            "sees, and an email with a link to set their own. The answer has the link and whether "
            "the email went. Left out or false: the starting password, as before"
        ),
        json_schema_extra=no_default_in_types,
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
    department: Department | None = Field(
        None,
        description=(
            DEPARTMENT_HELP + " to the department's own, unless `features` are sent too. null "
            "takes it away. That, and sending the one they have, changes no tick"
        ),
    )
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


def _invite(user: User, now: datetime, settings: Settings) -> InviteStateOut | None:
    """Where the person's invite stands (PLAN-V37 choice 6): one sent since their last sign-in,
    or before they have joined."""
    ends_at = user.invite_ends_at
    if not invites.waiting(user) or ends_at is None:
        return None
    return InviteStateOut(
        sent_at=user.invite_sent_at or ends_at - invites.LIFETIME,
        ends_at=ends_at,
        ended=invites.has_ended(user, now),
        email_failed=bool(user.invite_send_failed),
        can_copy=invites.kept_code(user, settings, now) is not None,
    )


def _out_fields(
    user: User,
    hubspot_owner: HubSpotOwnerLink | None,
    lock: LockOut | None,
    invite: InviteStateOut | None,
    names: Mapping[uuid.UUID, str],
) -> dict[str, object]:
    resolved_features = effective_features(user.role, user.features)
    resolved_apps = apps_from_features(resolved_features) or list(user.apps or [])
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "username": user.username,
        "position": user.position,
        "department": known_department(user.department),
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
        "invite": invite,
        "deleted_at": user.deleted_at,
        "deleted_by_name": names.get(user.deleted_by) if user.deleted_by else None,
    }


def _out(
    user: User,
    hubspot_owner: HubSpotOwnerLink | None,
    now: datetime,
    settings: Settings,
    names: Mapping[uuid.UUID, str],
) -> PersonOut:
    return PersonOut.model_validate(
        _out_fields(
            user,
            hubspot_owner,
            _lock(user, now, settings),
            _invite(user, now, settings),
            names,
        )
    )


async def _out_with_owner(
    session: AsyncSession, user: User, now: datetime, settings: Settings
) -> PersonOut:
    links = await owners.links_of(session, [user])
    names = await users.names_of(session, [user.deleted_by] if user.deleted_by else [])
    return _out(user, links.get(user.id), now, settings, names)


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


INVITE_WITH_PASSWORD = "Leave the password out when you send an invite."
CANNOT_SIGN_IN = Problem(
    409,
    "This account can't sign in",
    "Switch it on, or give it more days, then send the invite.",
    code="cannot_sign_in",
)
NO_INVITE_LINK = Problem(
    404,
    "There's no link to copy",
    "It was used or has ended, or no copy of it was kept. Send again makes a new one.",
    code="no_invite_link",
)
CANNOT_DELETE = Problem(
    409,
    "This account can't be deleted",
    "Nobody can delete their own account or the Platform admin's.",
    code="cannot_delete",
)
PERSON_DELETED = Problem(
    409,
    "This person is deleted",
    "Restore them first, from Deleted.",
    code="person_deleted",
)
NO_PERSON = "The account may have been removed."


def _not_deleted(user: User) -> None:
    """A deleted person can't be changed until they are restored (PLAN-V37 choice 13)."""
    if users.is_deleted(user):
        raise PERSON_DELETED


def _day(moment: datetime) -> str:
    """ "9 Dec", in Contour's own time zone."""
    local = moment.astimezone(ZoneInfo(DEFAULT_TIME_ZONE))
    return f"{local.day} {local:%b}"


def restore_instead(person: User, field: str) -> Problem:
    """Add person with a deleted person's email or username (PLAN-V37 choice 14): their login
    stays theirs, so one person never gets two accounts. It names them, so the page can offer
    Restore (`person_id`)."""
    deleted_at = person.deleted_at or datetime.now(ZoneInfo(DEFAULT_TIME_ZONE))
    words = f"{person.name} had this {field}, and was deleted on {_day(deleted_at)}."
    return Problem(
        409,
        "This person was deleted",
        words,
        code="restore_instead",
        errors=[{"field": f"body.{field}", "message": words}],
        person_id=str(person.id),
    )


async def _send_invite(
    session: AsyncSession,
    user: User,
    *,
    admin: AuthContext | None,
    request: Request,
    settings: Settings,
    now: datetime,
) -> InviteSentOut:
    """Gives the person a link and emails it (PLAN-V37 choices 2, 3 and 6): the same link while
    it works and a copy is kept (for 7 more days), else a new one, and the old one stops.

    The link is committed before the email goes, so it works whatever the email does, and no row
    is locked while the email waits. A failed email is said in the answer, and the link is there.
    """
    again = invites.waiting(user)
    code = invites.kept_code(user, settings, now)
    new_link = code is None
    if code is None:
        code = invites.give(user, settings, now)
    else:
        invites.renew(user, now)
    ends_at = user.invite_ends_at or now + invites.LIFETIME
    platform_admin = await users.platform_admin(session)
    made_by = _made_by(admin, request)
    await session.commit()
    emailed = await invites.send_email(
        user,
        code,
        added_by=admin.user.name if admin else None,
        reply_to=platform_admin.email if platform_admin else None,
        ends_at=ends_at,
        settings=settings,
    )
    await invites.record_sent(
        session,
        user,
        code,
        emailed=emailed,
        again=again,
        new_link=new_link,
        made_by=made_by,
        now=now,
    )
    return InviteSentOut(
        to=user.email,
        link=invites.link(settings, code),
        ends_at=ends_at,
        emailed=emailed.sent,
        email_error=emailed.error,
        outside=invites.is_outside(user.email, settings),
        new_link=new_link,
    )


@router.get(
    "",
    response_model=list[PersonOut],
    summary="Everyone with an account",
    description=(
        "Every account, by name, deleted ones too (PLAN-V37): a deleted person has `deleted_at` "
        "and `deleted_by_name`, and the page lists them under Deleted. Platform admin only."
    ),
)
async def list_people(
    session: SessionDep, admin: PlatformAdminDep, now: NowDep, settings: AuthSettingsDep
) -> list[PersonOut]:
    people = list(await session.scalars(select(User).order_by(func.lower(User.name), User.email)))
    links = await owners.links_of(session, people)
    names = {user.id: user.name for user in people}
    return [_out(user, links.get(user.id), now, settings, names) for user in people]


@router.post(
    "",
    status_code=201,
    response_model=PersonCreatedOut,
    summary="Add a person",
    description=(
        "A new account with a starting password in this answer: the one typed in `password`, or "
        "a made one. Show password gives it again later. With `invite: true` (PLAN-V37) no "
        "password is shown: the account gets a random one nobody sees, an email goes to its "
        "address with a link to set their own, and `invite_sent` has the link, when it ends and "
        "whether the email went (a failed email never stops the account). `invite` with "
        "`password` is a field error. `days`: how long the account lasts. It "
        "needs "
        "one HubSpot choice: `hubspot_owner_id` (their HubSpot user, an active owner from GET "
        "/hubspot/owners) or `no_hubspot_user: true` (PLAN-V23 T3-1). 422 "
        "`hubspot_choice_missing` for neither, and a field error for both or an owner that isn't "
        "active. A person with a `department` starts with its ticks. With none, a No HubSpot user "
        "person starts with the Call logs tick only. `features`, when sent, are kept as they are. "
        "Platform admin only."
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
    was_deleted = await users.deleted_with_login(
        session, email=cleaned_email, username=cleaned_username
    )
    if was_deleted is not None:
        raise restore_instead(*was_deleted)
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

    if body.invite and body.password is not None:
        raise _invalid("password", INVITE_WITH_PASSWORD)
    if body.invite:
        starting = invites.unused_password()  # nobody sees it, and no copy is kept
        kept = None
    else:
        starting = _new_password(body.password, email=cleaned_email, username=cleaned_username)
        kept = shown.seal(starting, settings)
    if body.features is not None:
        chosen_features = [str(feature) for feature in body.features]
    elif body.no_hubspot_user and body.department is None:
        chosen_features = list(NO_HUBSPOT_USER_TICKS)
    else:
        chosen_features = starting_features(body.role, body.department)
    try:
        user = await create_person(
            session,
            email=cleaned_email,
            username=cleaned_username,
            name=body.name,
            position=cleaned_position,
            department=body.department,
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
            shown_password=kept,
        )
    except LoginTaken as taken:
        raise _invalid(taken.field, f"This {taken.field} already has an account.") from None
    response.headers["Cache-Control"] = "no-store"
    sent = None
    if body.invite:
        sent = await _send_invite(
            session, user, admin=admin, request=request, settings=settings, now=now
        )
        await session.refresh(user)
    created = await _out_with_owner(session, user, now, settings)
    return PersonCreatedOut.model_validate(
        created.model_dump()
        | {"starting_password": None if body.invite else starting, "invite_sent": sent}
    )


@router.post(
    "/{user_id}/invite",
    response_model=InviteSentOut,
    summary="Send an invite, or send it again",
    description=(
        "Emails the person a link to set their own password (PLAN-V37 T1-2): the same link while "
        "it works and a copy is kept (it then works 7 days from now), else a new one, and the old "
        "one stops. Any number of times, for anyone who can sign in, even once they have joined "
        "(14 Dec 2026): their link then sets a new password, and a sign-in with their own "
        "password stops it. The answer has the link, so a failed email (`emailed` false, with its "
        "words) can be sent by hand. 409 `cannot_sign_in` for an account that is switched off or "
        "whose days are up, and `person_deleted` for a deleted one. Each send is in the sign-in "
        "log. Platform admin only."
    ),
)
async def send_invite(
    user_id: Annotated[uuid.UUID, Path()],
    request: Request,
    response: Response,
    session: SessionDep,
    admin: PlatformAdminDep,
    now: NowDep,
    settings: AuthSettingsDep,
) -> InviteSentOut:
    user = await session.get(User, user_id, with_for_update=True)
    if user is None:
        raise Problem(404, "No such person", NO_PERSON)
    _not_deleted(user)
    if not invites.can_sign_in(user, now):
        raise CANNOT_SIGN_IN
    response.headers["Cache-Control"] = "no-store"
    return await _send_invite(
        session, user, admin=admin, request=request, settings=settings, now=now
    )


@router.get(
    "/{user_id}/invite",
    response_model=InviteLinkOut,
    summary="The invite link to copy",
    description=(
        "The person's invite link, from its encrypted copy, while it works (PLAN-V37 choice 6). "
        "Each look is in the sign-in log. 404 `no_invite_link` when there is none to give: it was "
        "used or has ended, the person has signed in since it went or can't sign in, or no copy "
        "was kept (no key on the server). Send again then makes a new one. Platform admin only."
    ),
)
async def invite_link(
    user_id: Annotated[uuid.UUID, Path()],
    request: Request,
    response: Response,
    session: SessionDep,
    admin: PlatformAdminDep,
    now: NowDep,
    settings: AuthSettingsDep,
) -> InviteLinkOut:
    user = await session.get(User, user_id)
    if user is None:
        raise Problem(404, "No such person", NO_PERSON)
    code = invites.kept_code(user, settings, now) if invites.can_sign_in(user, now) else None
    if code is None or user.invite_ends_at is None:
        raise NO_INVITE_LINK
    # A look is an `account_changed` that changed no field, as Show password's is. Never the link.
    audit.add_entry(
        session,
        "account_changed",
        user_id=user.id,
        details={"fields": [], "looked_at": "invite_link", **_made_by(admin, request)},
        at=now,
    )
    ends_at = user.invite_ends_at
    await session.commit()
    response.headers["Cache-Control"] = "no-store"
    return InviteLinkOut(link=invites.link(settings, code), ends_at=ends_at)


@router.get(
    "/email-domains",
    response_model=EmailDomainsOut,
    summary="Contour's own email domains",
    description=(
        "The domains a Contour address has (PLAN-V37 choice 4), so Add person can warn under the "
        "email box before an invite goes to another one. Platform admin only."
    ),
)
async def email_domains(admin: PlatformAdminDep, settings: AuthSettingsDep) -> EmailDomainsOut:
    return EmailDomainsOut(domains=list(settings.internal_email_domains))


@router.patch(
    "/{user_id}",
    response_model=PersonOut,
    summary="Change a person's name, username, ticks, position, department, role, days or sign-in",
    description=(
        "A merge patch: only the fields sent change. `days` sets how long the account lasts from "
        "now, and null takes the end away (not for your own account or the Platform admin's). "
        "A new `department` gives a Staff user or a Viewer its ticks, unless `features` are sent. "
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
        raise Problem(404, "No such person", NO_PERSON)
    _not_deleted(user)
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
    # Only a new department brings its ticks: the one they have, or none, changes no tick.
    new_department = "department" in sent and body.department not in (None, user.department)
    if "department" in sent:
        user.department = body.department
    was_admin = is_admin(user.role)
    if "role" in sent and body.role is not None:
        user.role = body.role
    if is_admin(user.role):
        user.features = list(FEATURES)
        user.apps = list(APPS_ORDER)
    elif "features" in sent and body.features is not None:
        user.features = normalize_features(body.features)
        user.apps = apps_from_features(user.features)
    elif was_admin or new_department:
        # An Admin holds every tick by role. Leaving that role with no ticks sent must not keep
        # them all (the opt-in ones too, like approving claims): the department's or the new
        # role's own start.
        user.features = starting_features(user.role, user.department)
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
            "department": user.department,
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


@router.delete(
    "/{user_id}",
    response_model=PersonOut,
    summary="Delete a person",
    description=(
        "Deletes a person and keeps the record (PLAN-V37 choices 9 to 11), in one step: they are "
        "signed out everywhere and can't sign in (`active` false), their HubSpot user is cleared "
        "so it's free for someone else, their invite link stops, and their Outlook calendar is "
        "disconnected (its keys deleted). What AI wrote for them alone goes too: their day plans, "
        "call tips and week summaries. Their calls, notes, claims and runs stay, with their "
        "name. Nothing is written to HubSpot. The sign-in log gets 'account deleted' with what it "
        "changed. Answers the person, with `deleted_at`. A person already deleted is answered as "
        "they are. 409 `cannot_delete` for your own account or the Platform admin's. Platform "
        "admin only."
    ),
)
async def delete_person(
    user_id: Annotated[uuid.UUID, Path()],
    request: Request,
    session: SessionDep,
    admin: PlatformAdminDep,
    now: NowDep,
    settings: AuthSettingsDep,
) -> PersonOut:
    user = await session.get(User, user_id, with_for_update=True)
    if user is None:
        raise Problem(404, "No such person", NO_PERSON)
    by_id = admin.user.id if admin is not None else None
    if not deletion.may_delete(user, by_id):
        raise CANNOT_DELETE
    if not users.is_deleted(user):
        await deletion.delete(
            session,
            user,
            app=request.app,
            specs=request.app.state.apps,
            by_id=by_id,
            made_by=_made_by(admin, request),
            now=now,
        )
        await session.commit()
        await session.refresh(user)
    return await _out_with_owner(session, user, now, settings)


@router.post(
    "/{user_id}/restore",
    response_model=PersonOut,
    summary="Restore a deleted person",
    description=(
        "Brings a deleted person back as they were, signed out (PLAN-V37 choice 13): sign-in as "
        "it was before the Delete, and their HubSpot user only while no other account has it "
        "and it is still active in HubSpot. "
        "Their Outlook calendar needs connecting again. The sign-in log gets 'account restored'. "
        "A person who isn't deleted is answered as they are. Platform admin only."
    ),
)
async def restore_person(
    user_id: Annotated[uuid.UUID, Path()],
    request: Request,
    session: SessionDep,
    admin: PlatformAdminDep,
    now: NowDep,
    settings: AuthSettingsDep,
) -> PersonOut:
    user = await session.get(User, user_id, with_for_update=True)
    if user is None:
        raise Problem(404, "No such person", NO_PERSON)
    if users.is_deleted(user):
        await deletion.restore(session, user, made_by=_made_by(admin, request), now=now)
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
        raise Problem(404, "No such person", NO_PERSON)
    _not_deleted(user)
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
        raise Problem(404, "No such person", NO_PERSON)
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
        raise Problem(404, "No such person", NO_PERSON)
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
    found = await session.get(User, user_id, with_for_update=True)
    if found is not None:
        _not_deleted(found)  # a deleted person's HubSpot user stays free
    try:
        user = await owners.set_by_hand(session, user_id, body.owner_id, no_hubspot_user=mark)
    except owners.OwnerNotActive:
        raise owner_not_active() from None
    if user is None:
        raise Problem(404, "No such person", NO_PERSON)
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
