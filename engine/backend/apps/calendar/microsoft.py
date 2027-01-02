"""Microsoft's sign-in and one person's Outlook calendar (PLAN-V35 T6-1, choices 39 and 44).

A small client on the HTTP library the engine already has. Two services:

- **The sign-in** (the Microsoft identity platform, v2.0): the address a person is sent to, with
  PKCE (S256) and a `state`; the code exchange; and the refresh.
- **The calendar** (Microsoft Graph, v1.0), always the signed-in person's own (`/me`): who am I,
  the events in a window (`calendarView`), free and busy (`getSchedule`, which also names the
  person's time zone), create an event with a guest, move it, cancel it.

The app asks for three delegated permissions only: `Calendars.ReadWrite`, `User.Read` and
`offline_access`. Reading the mailbox's settings needs a fourth, so the time zone comes from
`getSchedule`'s `workingHours.timeZone` instead (`zone_of`), else Melbourne.

**Microsoft Teams** (PLAN-V41 T2-8) needs no other permission. An event made or moved with
`isOnlineMeeting` and `onlineMeetingProvider` comes back with its link, `onlineMeeting.joinUrl`.
Outlook can't take a link off again, so a meeting that is online already is never asked to be.
Which platforms an account may use is the calendar's own `allowedOnlineMeetingProviders`.

The rules:

- **Every call has a time limit** (15 seconds, 5 to connect).
- **A read is asked again** after a 429 or a server error, up to 3 times, waiting as Microsoft
  says (`Retry-After`, 5 seconds at most). So is the refresh: Microsoft keeps the old refresh
  token valid, so a repeat can't lose it.
- **A write is never sent again blind.** One that may have reached Microsoft (a timeout, a
  broken connection, a server error) raises `MicrosoftUncertain`. `create_once`, `move_once` and
  `cancel_once` then look first, and send again only where a repeat can't double anything: a
  new event carries a client-made id (`transactionId`), so Microsoft makes it once.
- **Tokens stay out of sight.** No token, code or secret is ever in a log line, an error's text
  or a `repr`. Errors carry fixed plain words, and never Microsoft's own text. A page link from
  Microsoft is followed only on Graph's own host, so a token never goes anywhere else.

The addresses and field names are Microsoft's, read from its docs' source on 7 Dec 2026, and the
ones for Teams from its pages on online meetings on 2 Jan 2027 (PLAN-V41's sources). They are
**TBC until one real sign-in and booking at the laptop** (PLAN-V35 M1); the list is in the plan's
Log. Tests use the fake Microsoft (`tests/calendar/microsoft_fake.py`), which answers this client
over the HTTP library's test transport, so the wire format is tested too.
"""

import asyncio
import base64
import hashlib
import logging
import re
import secrets
from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, Final, Protocol, Self
from urllib.parse import quote, urlencode
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx2

from apps.calendar.links import https_link
from core.config import Settings

log = logging.getLogger(__name__)

# --- Microsoft's addresses (TBC at the laptop) -------------------------------------------------
AUTHORITY: Final = "https://login.microsoftonline.com"
GRAPH: Final = "https://graph.microsoft.com/v1.0"
AUTHORIZE_PATH: Final = "/oauth2/v2.0/authorize"
TOKEN_PATH: Final = "/oauth2/v2.0/token"
# The only permissions the app asks for (choice 39).
SCOPES: Final = ("offline_access", "User.Read", "Calendars.ReadWrite")

CONNECT_SECONDS: Final = 5.0
TIMEOUT_SECONDS: Final = 15.0
MAX_TRIES: Final = 3  # a read: asked at most 3 times in all
MAX_WAIT_SECONDS: Final = 5.0
RETRY_STATUSES: Final = frozenset({429, 500, 502, 503, 504})
# Failures before a request leaves this computer: nothing reached Microsoft.
NOT_SENT: Final = (httpx2.ConnectError, httpx2.ConnectTimeout, httpx2.PoolTimeout)
PAGE_SIZE: Final = 100
MAX_PAGES: Final = 5  # 500 events is more than any week holds
# A longer window than a week, with its day either side (`times.py`) and the hour the clocks can
# add, is a month on the screen: up to 1,000 events (PLAN-V41 T2-1, TBC).
WEEK_READ: Final = timedelta(days=9, hours=1)
MAX_PAGES_LONG: Final = 10
DEFAULT_ZONE: Final = "Australia/Melbourne"
EVENT_FIELDS: Final = (
    "id,subject,start,end,location,showAs,isAllDay,isCancelled,isOnlineMeeting,onlineMeeting,"
    "type,transactionId,webLink"
)
REPEATS: Final = frozenset({"occurrence", "exception", "seriesMaster"})  # an event's `type`
TEAMS: Final = "teamsForBusiness"  # Microsoft's name for Teams at work
# What makes an event a Teams meeting, in a create or a move.
ON_TEAMS: Final[Mapping[str, Any]] = {"isOnlineMeeting": True, "onlineMeetingProvider": TEAMS}
# Refusals of a refresh that only the person can fix, by signing in again.
SIGN_IN_AGAIN: Final = frozenset({"invalid_grant", "interaction_required", "consent_required"})
ERROR_CODE: Final = re.compile(r"[A-Za-z_]{1,60}")

# Windows' names for the time zones Contour's people are in, as Outlook may give them, with the
# name the rest of the engine uses. Any other name Python knows passes as it is.
WINDOWS_ZONES: Final[Mapping[str, str]] = {
    "AUS Eastern Standard Time": "Australia/Melbourne",
    "E. Australia Standard Time": "Australia/Brisbane",
    "Cen. Australia Standard Time": "Australia/Adelaide",
    "AUS Central Standard Time": "Australia/Darwin",
    "W. Australia Standard Time": "Australia/Perth",
    "Aus Central W. Standard Time": "Australia/Eucla",
    "Tasmania Standard Time": "Australia/Hobart",
    "Lord Howe Standard Time": "Australia/Lord_Howe",
    "New Zealand Standard Time": "Pacific/Auckland",
    "Singapore Standard Time": "Asia/Singapore",
    "UTC": "UTC",
}

Pause = Callable[[float], Awaitable[None]]


# --- Errors: plain words only, never a token or Microsoft's own text ----------------------------


class MicrosoftError(Exception):
    """Microsoft couldn't do what was asked. `title` and `detail` are safe to show."""

    def __init__(self, title: str, detail: str) -> None:
        super().__init__(f"{title}: {detail}")
        self.title = title
        self.detail = detail


class MicrosoftUnavailable(MicrosoftError):
    """Microsoft couldn't be reached, or is busy. Nothing was changed."""

    def __init__(self) -> None:
        super().__init__("Outlook can't be reached", "Try again in a minute.")


class MicrosoftSignInGone(MicrosoftError):
    """Microsoft no longer accepts this person's sign-in: they must connect again."""

    def __init__(self) -> None:
        super().__init__(
            "Outlook needs reconnecting",
            "Microsoft no longer accepts the saved sign-in. Connect your Outlook calendar again.",
        )


class MicrosoftRejected(MicrosoftError):
    """Microsoft refused the request. Nothing was changed."""

    def __init__(self, detail: str = "Outlook didn't accept the request.") -> None:
        super().__init__("Outlook didn't accept it", detail)


class MicrosoftNotAllowed(MicrosoftRejected):
    """Microsoft says the app may not do this (a permission is missing or not approved)."""

    def __init__(self) -> None:
        super().__init__(
            "Microsoft didn't allow this. The Contour HQ app may be waiting for approval in "
            "Microsoft 365. Tell an admin."
        )


class MicrosoftNotFound(MicrosoftError):
    """The event isn't in the person's calendar (it may have been deleted in Outlook)."""

    def __init__(self) -> None:
        super().__init__("Not in Outlook", "This event isn't in the calendar any more.")


class MicrosoftUncertain(MicrosoftError):
    """A write that may or may not have reached Microsoft. Never send it again blind."""

    def __init__(self) -> None:
        super().__init__(
            "Outlook didn't answer", "Outlook didn't answer in time. It may or may not be saved."
        )


class SignInRefused(MicrosoftError):
    """The code exchange failed: the code was wrong, used or too old. Nothing is saved."""

    def __init__(self) -> None:
        super().__init__(
            "Microsoft didn't finish the sign-in",
            "Start again: press Connect Outlook calendar.",
        )


# --- What the client gives back ---------------------------------------------------------------


@dataclass(frozen=True)
class Tokens:
    """What Microsoft's token service answers. Its text form never shows a token."""

    access: str = field(repr=False)
    refresh: str | None = field(repr=False)
    lasts_seconds: int  # how long the access token works from now

    def __repr__(self) -> str:  # a log line or a traceback can never hold one
        return f"Tokens(lasts_seconds={self.lasts_seconds})"


@dataclass(frozen=True)
class Account:
    id: str
    email: str
    name: str | None


@dataclass(frozen=True)
class Event:
    """One event of the person's calendar. Times are UTC. An all-day event's two times are
    midnights that mean days, not moments: `free_times.busy_blocks` reads them in the person's
    own time zone."""

    id: str
    title: str
    start: datetime
    end: datetime
    place: str | None = None
    show_as: str = "busy"  # free, tentative, busy, oof, workingElsewhere or unknown
    all_day: bool = False
    cancelled: bool = False
    online: bool = False
    repeats: bool = False  # one of a series, or the series itself
    transaction_id: str | None = None
    link: str | None = None
    # The link to join it, when it is a Teams meeting. Never logged, and shown only on a booking
    # made here, to the person who booked it.
    join_url: str | None = field(default=None, repr=False)


@dataclass(frozen=True)
class Guest:
    """The contact invited. The address goes to Microsoft only, and is never logged."""

    email: str = field(repr=False)
    name: str | None = None


@dataclass(frozen=True)
class NewEvent:
    """An event to make. `transaction_id` is our own id for it: Microsoft makes one event for
    one id, however often it is sent."""

    transaction_id: str
    title: str
    start: datetime
    end: datetime
    # Plain text, built by code: never private notes. It can hold a link that was pasted.
    body: str = field(repr=False)
    place: str | None = field(default=None, repr=False)
    guests: tuple[Guest, ...] = ()
    teams: bool = False  # ask Outlook to make it a Teams meeting, with its own link


@dataclass(frozen=True)
class Busy:
    start: datetime
    end: datetime
    status: str  # free, tentative, busy, oof, workingElsewhere or unknown


@dataclass(frozen=True)
class Schedule:
    """`getSchedule`'s answer for one person: their busy blocks and their time zone's name as
    Outlook gives it (Windows' name or IANA's), or None."""

    busy: tuple[Busy, ...]
    zone_name: str | None


class Microsoft(Protocol):
    """What Calendar needs from Microsoft. `HttpMicrosoft` is the real one."""

    def sign_in_address(self, *, state: str, challenge: str, redirect: str) -> str: ...

    async def exchange(self, *, code: str, verifier: str, redirect: str) -> Tokens: ...

    async def refresh(self, refresh_token: str) -> Tokens: ...

    async def me(self, access: str) -> Account: ...

    async def events(self, access: str, start: datetime, end: datetime) -> list[Event]: ...

    async def schedule(
        self, access: str, email: str, start: datetime, end: datetime
    ) -> Schedule: ...

    async def get_event(self, access: str, event_id: str) -> Event | None: ...

    async def create_event(self, access: str, new: NewEvent) -> Event: ...

    async def move_event(
        self,
        access: str,
        event_id: str,
        start: datetime,
        end: datetime,
        place: str | None = None,
        *,
        teams: bool = False,
    ) -> Event: ...

    async def cancel_event(self, access: str, event_id: str, comment: str) -> None: ...

    async def makes_teams(self, access: str) -> bool | None: ...

    async def aclose(self) -> None: ...


# --- PKCE and the state -----------------------------------------------------------------------


def new_verifier() -> str:
    """A PKCE code verifier: 86 random characters (the rule allows 43 to 128)."""
    return secrets.token_urlsafe(64)


def challenge_of(verifier: str) -> str:
    """The verifier's S256 challenge: its SHA-256, as URL-safe base64 with no padding."""
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def new_state() -> str:
    """A random value nobody can guess, for one sign-in."""
    return secrets.token_urlsafe(32)


def hash_of(value: str) -> str:
    """What is kept of a state or a browser's cookie: its SHA-256 in hex, never the value."""
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def known_zone(name: str | None) -> str | None:
    """Outlook's name for a time zone as the engine's (IANA), or None when it isn't one we
    know. Outlook gives Windows' names ("W. Australia Standard Time") or IANA's."""
    text = (name or "").strip()
    if not text:
        return None
    known = WINDOWS_ZONES.get(text)
    if known is not None:
        return known
    try:
        ZoneInfo(text)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        return None
    return text


def zone_of(name: str | None) -> str:
    """The person's time zone from Outlook's name for it, else Melbourne (choice 44)."""
    return known_zone(name) or DEFAULT_ZONE


# --- The real client --------------------------------------------------------------------------


def _utc_text(moment: datetime) -> str:
    """A time as Graph's `dateTime` takes it, in UTC: 2026-12-08T23:00:00."""
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S")


def _moment(value: Any) -> datetime | None:
    """A `dateTimeTimeZone` from Graph as a UTC time. We always ask for UTC; a zone we know is
    still read right, and anything else is taken as UTC."""
    if not isinstance(value, dict):
        return None
    text = value.get("dateTime")
    if not isinstance(text, str):
        return None
    try:
        naive = datetime.fromisoformat(text.strip()[:19])
    except ValueError:
        return None
    name = value.get("timeZone")
    zone = known_zone(name) if isinstance(name, str) else None
    return naive.replace(tzinfo=ZoneInfo(zone or "UTC")).astimezone(UTC)


def _text(value: Any, limit: int = 300) -> str:
    return " ".join(value.split())[:limit] if isinstance(value, str) else ""


def _event(data: Any) -> Event | None:
    """One event from Graph's JSON, or None when it has no id or no times."""
    if not isinstance(data, dict):
        return None
    start, end = _moment(data.get("start")), _moment(data.get("end"))
    event_id = data.get("id")
    if not isinstance(event_id, str) or not event_id or start is None or end is None:
        return None
    location = data.get("location")
    place = _text(location.get("displayName")) if isinstance(location, dict) else ""
    transaction = data.get("transactionId")
    link = data.get("webLink")
    meeting = data.get("onlineMeeting")
    join = meeting.get("joinUrl") if isinstance(meeting, dict) else None
    return Event(
        id=event_id,
        title=_text(data.get("subject")),
        start=start,
        end=end,
        place=place or None,
        show_as=_text(data.get("showAs"), 32) or "busy",
        all_day=data.get("isAllDay") is True,
        cancelled=data.get("isCancelled") is True,
        online=data.get("isOnlineMeeting") is True,
        repeats=data.get("type") in REPEATS,
        transaction_id=transaction if isinstance(transaction, str) and transaction else None,
        link=link if isinstance(link, str) and link.startswith("https://") else None,
        join_url=https_link(join) if isinstance(join, str) else None,
    )


def _time_slot(moment: datetime) -> dict[str, str]:
    return {"dateTime": _utc_text(moment), "timeZone": "UTC"}


class HttpMicrosoft:
    """Microsoft over HTTPS. One for the whole backend; the caller closes it."""

    def __init__(
        self,
        *,
        tenant: str,
        client_id: str,
        client_secret: str,
        transport: httpx2.AsyncBaseTransport | None = None,
        pause: Pause = asyncio.sleep,
    ) -> None:
        self._tenant = tenant
        self._client_id = client_id
        self._client_secret = client_secret
        self._pause = pause
        self._http = httpx2.AsyncClient(
            timeout=httpx2.Timeout(TIMEOUT_SECONDS, connect=CONNECT_SECONDS),
            transport=transport,
            follow_redirects=False,
        )

    def __repr__(self) -> str:  # never the secret
        return "HttpMicrosoft()"

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(self, *exc: object) -> None:
        await self.aclose()

    async def aclose(self) -> None:
        await self._http.aclose()

    # --- The sign-in ---------------------------------------------------------------------------

    def sign_in_address(self, *, state: str, challenge: str, redirect: str) -> str:
        query = urlencode(
            {
                "client_id": self._client_id,
                "response_type": "code",
                "redirect_uri": redirect,
                "response_mode": "query",
                "scope": " ".join(SCOPES),
                "state": state,
                "code_challenge": challenge,
                "code_challenge_method": "S256",
                "prompt": "select_account",  # the person picks which account, every time
            }
        )
        return f"{AUTHORITY}/{quote(self._tenant, safe='.-')}{AUTHORIZE_PATH}?{query}"

    async def exchange(self, *, code: str, verifier: str, redirect: str) -> Tokens:
        """The code for the person's two tokens. A code works once, so this is sent once."""
        form = {
            "client_id": self._client_id,
            "client_secret": self._client_secret,
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": redirect,
            "code_verifier": verifier,
            "scope": " ".join(SCOPES),
        }
        status, data = await self._token_call(form, tries=1)
        if status != 200:
            log.warning("outlook_code_refused", extra={"reason": _error_code(data)})
            raise SignInRefused
        tokens = self._tokens(data)
        if tokens is None or tokens.refresh is None:
            log.warning("outlook_code_answer_incomplete")
            raise SignInRefused
        return tokens

    async def refresh(self, refresh_token: str) -> Tokens:
        """New tokens from the refresh token. Microsoft may give a new refresh token too: the
        caller keeps it in place of the old one. Raises `MicrosoftSignInGone` when Microsoft
        refuses for good: the person must connect again."""
        form = {
            "client_id": self._client_id,
            "client_secret": self._client_secret,
            "grant_type": "refresh_token",
            "refresh_token": refresh_token,
            "scope": " ".join(SCOPES),
        }
        status, data = await self._token_call(form, tries=MAX_TRIES)
        if status == 200:
            tokens = self._tokens(data)
            if tokens is not None:
                return tokens
            raise MicrosoftUnavailable
        reason = _error_code(data)
        log.warning("outlook_refresh_refused", extra={"reason": reason, "status": status})
        if status in (400, 401) and reason in SIGN_IN_AGAIN:
            raise MicrosoftSignInGone
        raise MicrosoftUnavailable  # the app's own keys, or Microsoft's trouble: not the person's

    async def _token_call(self, form: Mapping[str, str], *, tries: int) -> tuple[int, Any]:
        url = f"{AUTHORITY}/{quote(self._tenant, safe='.-')}{TOKEN_PATH}"
        for attempt in range(tries):
            last = attempt == tries - 1
            try:
                response = await self._http.post(url, data=dict(form))
            except httpx2.HTTPError:
                if last:
                    raise MicrosoftUnavailable from None  # never the library's text
                await self._pause(_backoff(attempt))
                continue
            if response.status_code in RETRY_STATUSES and not last:
                await self._pause(_wait(response, attempt))
                continue
            if response.status_code in RETRY_STATUSES:
                raise MicrosoftUnavailable
            return response.status_code, _json(response)
        raise MicrosoftUnavailable  # pragma: no cover - the loop always answers

    @staticmethod
    def _tokens(data: Any) -> Tokens | None:
        if not isinstance(data, dict):
            return None
        access, refresh, lasts = (
            data.get("access_token"),
            data.get("refresh_token"),
            data.get("expires_in"),
        )
        if not isinstance(access, str) or not access:
            return None
        seconds = 0  # a number, or digits as text
        if isinstance(lasts, int | float) or (isinstance(lasts, str) and lasts.isdigit()):
            seconds = max(0, int(lasts))
        return Tokens(
            access=access,
            refresh=refresh if isinstance(refresh, str) and refresh else None,
            lasts_seconds=seconds,
        )

    # --- The calendar: reads -------------------------------------------------------------------

    async def me(self, access: str) -> Account:
        data = await self._read(
            access,
            "GET",
            f"{GRAPH}/me",
            params={"$select": "id,mail,userPrincipalName,displayName"},
        )
        if not isinstance(data, dict):
            raise MicrosoftUnavailable
        email = _text(data.get("mail"), 254) or _text(data.get("userPrincipalName"), 254)
        account_id = _text(data.get("id"), 64)
        if not email or not account_id:
            raise MicrosoftUnavailable
        return Account(id=account_id, email=email, name=_text(data.get("displayName")) or None)

    async def events(self, access: str, start: datetime, end: datetime) -> list[Event]:
        """The person's events that touch the window, the earliest first. Never an event's
        body: only the fields a week view and free times need are asked for."""
        url: str | None = f"{GRAPH}/me/calendarView"
        params: dict[str, str] | None = {
            "startDateTime": _utc_text(start) + "Z",
            "endDateTime": _utc_text(end) + "Z",
            "$select": EVENT_FIELDS,
            "$orderby": "start/dateTime",
            "$top": str(PAGE_SIZE),
        }
        found: list[Event] = []
        for _ in range(MAX_PAGES if end - start <= WEEK_READ else MAX_PAGES_LONG):
            if url is None:
                break
            data = await self._read(access, "GET", url, params=params)
            values = data.get("value") if isinstance(data, dict) else None
            for item in values if isinstance(values, list) else ():
                event = _event(item)
                if event is not None:
                    found.append(event)
            more = data.get("@odata.nextLink") if isinstance(data, dict) else None
            # Only Graph's own host ever gets the token.
            url = more if isinstance(more, str) and more.startswith(f"{GRAPH}/") else None
            params = None  # the next page's address carries its own
        if url is not None:  # more than the pages hold: the days past the last one look free
            log.warning("outlook_events_cut", extra={"events": len(found)})
        return sorted(found, key=lambda event: (event.start, event.id))

    async def schedule(self, access: str, email: str, start: datetime, end: datetime) -> Schedule:
        """Free and busy for the person's own address, and their time zone's name."""
        body = {
            "schedules": [email],
            "startTime": _time_slot(start),
            "endTime": _time_slot(end),
            "availabilityViewInterval": 30,
        }
        data = await self._read(access, "POST", f"{GRAPH}/me/calendar/getSchedule", body=body)
        values = data.get("value") if isinstance(data, dict) else None
        first = values[0] if isinstance(values, list) and values else None
        if not isinstance(first, dict):
            return Schedule((), None)
        busy: list[Busy] = []
        items = first.get("scheduleItems")
        for item in items if isinstance(items, list) else ():
            if not isinstance(item, dict):
                continue
            begins, ends = _moment(item.get("start")), _moment(item.get("end"))
            if begins is not None and ends is not None:
                busy.append(Busy(begins, ends, _text(item.get("status"), 32) or "busy"))
        hours = first.get("workingHours")
        zone = hours.get("timeZone") if isinstance(hours, dict) else None
        name = zone.get("name") if isinstance(zone, dict) else None
        return Schedule(tuple(busy), name if isinstance(name, str) and name.strip() else None)

    async def get_event(self, access: str, event_id: str) -> Event | None:
        try:
            data = await self._read(
                access,
                "GET",
                f"{GRAPH}/me/events/{quote(event_id, safe='')}",
                params={"$select": EVENT_FIELDS},
            )
        except MicrosoftNotFound:
            return None
        return _event(data)

    async def makes_teams(self, access: str) -> bool | None:
        """Whether this account can make Teams meetings: its calendar's own list of the platforms
        it may use. None when Outlook doesn't say."""
        data = await self._read(
            access,
            "GET",
            f"{GRAPH}/me/calendar",
            params={"$select": "allowedOnlineMeetingProviders"},
        )
        allowed = data.get("allowedOnlineMeetingProviders") if isinstance(data, dict) else None
        if not isinstance(allowed, list):
            return None
        if TEAMS in allowed:
            return True
        return None if "unknown" in allowed else False

    # --- The calendar: writes, each sent once ----------------------------------------------------

    async def create_event(self, access: str, new: NewEvent) -> Event:
        body: dict[str, Any] = {
            "subject": new.title,
            "body": {"contentType": "text", "content": new.body},
            "start": _time_slot(new.start),
            "end": _time_slot(new.end),
            "transactionId": new.transaction_id,
            "attendees": [
                {
                    "emailAddress": {"address": guest.email, "name": guest.name or guest.email},
                    "type": "required",
                }
                for guest in new.guests
            ],
        }
        if new.place:
            body["location"] = {"displayName": new.place}
        if new.teams:
            body |= ON_TEAMS
        data = await self._write(access, "POST", f"{GRAPH}/me/events", body)
        event = _event(data)
        if event is None:
            raise MicrosoftUncertain  # it answered, but not with the event: look before resending
        return event

    async def move_event(
        self,
        access: str,
        event_id: str,
        start: datetime,
        end: datetime,
        place: str | None = None,
        *,
        teams: bool = False,
    ) -> Event:
        """The new times, and the place when it changes. Never the invite's text: Outlook keeps the
        link to join in it, and sending the text again would take it out."""
        body: dict[str, Any] = {"start": _time_slot(start), "end": _time_slot(end)}
        if place is not None:
            body["location"] = {"displayName": place}
        if teams:
            body |= ON_TEAMS
        data = await self._write(
            access, "PATCH", f"{GRAPH}/me/events/{quote(event_id, safe='')}", body
        )
        event = _event(data)
        if event is None:
            raise MicrosoftUncertain
        return event

    async def cancel_event(self, access: str, event_id: str, comment: str) -> None:
        """Cancels the meeting: Outlook tells the guest, with `comment`."""
        await self._write(
            access,
            "POST",
            f"{GRAPH}/me/events/{quote(event_id, safe='')}/cancel",
            {"comment": comment},
        )

    # --- One request ---------------------------------------------------------------------------

    @staticmethod
    def _headers(access: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {access}", "Prefer": 'outlook.timezone="UTC"'}

    async def _read(
        self,
        access: str,
        method: str,
        url: str,
        *,
        params: Mapping[str, str] | None = None,
        body: Any = None,
    ) -> Any:
        """A read: safe to ask again after a busy answer, a server error or a slow answer."""
        for attempt in range(MAX_TRIES):
            last = attempt == MAX_TRIES - 1
            try:
                response = await self._http.request(
                    method, url, params=params, json=body, headers=self._headers(access)
                )
            except httpx2.HTTPError:
                if last:
                    raise MicrosoftUnavailable from None
                await self._pause(_backoff(attempt))
                continue
            if response.status_code in RETRY_STATUSES:
                if last:
                    raise MicrosoftUnavailable
                await self._pause(_wait(response, attempt))
                continue
            return _answer(response)
        raise MicrosoftUnavailable  # pragma: no cover - the loop always answers

    async def _write(self, access: str, method: str, url: str, body: Any) -> Any:
        """A write, sent once. Only a failure before it left (no connection) or Microsoft's
        "too busy, nothing done" (429) is tried again. Anything that may have landed raises
        `MicrosoftUncertain`."""
        for attempt in range(MAX_TRIES):
            last = attempt == MAX_TRIES - 1
            try:
                response = await self._http.request(
                    method, url, json=body, headers=self._headers(access)
                )
            except NOT_SENT:
                if last:
                    raise MicrosoftUnavailable from None
                await self._pause(_backoff(attempt))
                continue
            except httpx2.HTTPError:
                raise MicrosoftUncertain from None  # it may have reached Microsoft
            if response.status_code == 429:  # throttled: Microsoft did nothing with it
                if last:
                    raise MicrosoftUnavailable
                await self._pause(_wait(response, attempt))
                continue
            if response.status_code >= 500:
                raise MicrosoftUncertain  # a server error says nothing about what was saved
            return _answer(response)
        raise MicrosoftUnavailable  # pragma: no cover - the loop always answers


def _json(response: httpx2.Response) -> Any:
    try:
        return response.json()
    except ValueError:
        return None


def _answer(response: httpx2.Response) -> Any:
    """A Graph answer's JSON, or the error it means. Microsoft's own words are never repeated."""
    status = response.status_code
    if status in (200, 201):
        return _json(response)
    if status in (202, 204):
        return None
    data = _json(response)
    error = data.get("error") if isinstance(data, dict) else None
    code = error.get("code") if isinstance(error, dict) else None
    reason = code if isinstance(code, str) and ERROR_CODE.fullmatch(code) else "other"
    log.warning("outlook_call_refused", extra={"status": status, "reason": reason})
    if status == 401:
        raise MicrosoftSignInGone
    if status == 403:
        raise MicrosoftNotAllowed
    if status == 404:
        raise MicrosoftNotFound
    raise MicrosoftRejected


def _error_code(data: Any) -> str:
    """The token service's error code, like invalid_grant: one word, from its fixed list."""
    code = data.get("error") if isinstance(data, dict) else None
    return code if isinstance(code, str) and ERROR_CODE.fullmatch(code) else "other"


def _backoff(attempt: int) -> float:
    return float(min(MAX_WAIT_SECONDS, 0.5 * 2**attempt))


def _wait(response: httpx2.Response, attempt: int) -> float:
    """How long Microsoft says to wait (`Retry-After`, in seconds), 5 seconds at most."""
    try:
        asked = float(response.headers.get("retry-after", ""))
    except ValueError:
        return _backoff(attempt)
    return max(0.0, min(MAX_WAIT_SECONDS, asked))


def get_microsoft(
    settings: Settings, *, transport: httpx2.AsyncBaseTransport | None = None
) -> HttpMicrosoft | None:
    """A client for the Microsoft app in settings, or None while a key is missing."""
    secret = settings.ms_client_secret
    if settings.calendar_missing or secret is None:
        return None
    if settings.ms_tenant_id is None or settings.ms_client_id is None:
        return None
    return HttpMicrosoft(
        tenant=settings.ms_tenant_id,
        client_id=settings.ms_client_id,
        client_secret=secret.get_secret_value().strip(),
        transport=transport,
    )


# --- Writes that land once ----------------------------------------------------------------------


def _moved_already(
    event: Event, start: datetime, end: datetime, place: str | None, teams: bool
) -> bool:
    """Whether the event is where a move would put it: at the same times, at the same place when
    the move sends one, and online when it asks for Teams (PLAN-V41 T2-8). So a meeting that moves
    online at its own time isn't taken for one that has moved."""
    return (
        event.start == start.astimezone(UTC)
        and event.end == end.astimezone(UTC)
        and (place is None or _text(event.place) == _text(place))
        and (not teams or event.online)
    )


async def find_created(
    client: Microsoft, access: str, new: NewEvent, *, among: Sequence[Event] | None = None
) -> Event | None:
    """The event a create made, found by our own id for it in the hours around its start."""
    events = (
        among
        if among is not None
        else await client.events(
            access, new.start - timedelta(hours=1), new.end + timedelta(hours=1)
        )
    )
    for event in events:
        if event.transaction_id == new.transaction_id and not event.cancelled:
            return event
    return None


@dataclass
class Attempt:
    """What one `create_once` did, for its caller to read when it raises. `unsure`: a create
    was sent and Outlook never said how it ended, so the event may be in the calendar."""

    unsure: bool = False


async def create_once(
    client: Microsoft,
    access: str,
    new: NewEvent,
    *,
    look_first: bool = False,
    attempt: Attempt | None = None,
) -> Event:
    """Makes the event, once. When Outlook doesn't answer, the calendar is read first: the
    event there (by our id) is the answer. Only when it isn't there is the same request sent
    once more, with the same id, so Microsoft can't make a second one. Still no answer:
    `MicrosoftUncertain`, and the caller keeps the booking as "sending".

    `look_first`: a create that may have landed before (a booking sent again) is looked for
    before anything is sent, as `move_once` does: found, nothing is posted. The id
    (`transactionId`) stays the second guard."""
    if look_first:
        try:
            found = await find_created(client, access, new)
        except MicrosoftUnavailable:
            raise MicrosoftUncertain from None  # we couldn't look, so we don't send
        if found is not None:
            return found
    try:
        return await client.create_event(access, new)
    except MicrosoftUncertain:
        if attempt is not None:
            attempt.unsure = True
    try:
        found = await find_created(client, access, new)
    except MicrosoftUnavailable:
        raise MicrosoftUncertain from None  # we couldn't look, so we don't send
    if found is not None:
        return found
    return await client.create_event(access, new)


async def read_link(client: Microsoft, access: str, event: Event) -> Event:
    """The event, read once more for the Teams link that didn't come with it. It never raises: the
    meeting is made, so an Outlook that doesn't answer now leaves it as it was, with no link."""
    try:
        again = await client.get_event(access, event.id)
    except MicrosoftError:
        return event
    return again if again is not None and again.join_url is not None else event


async def move_once(
    client: Microsoft,
    access: str,
    event_id: str,
    start: datetime,
    end: datetime,
    place: str | None = None,
    *,
    teams: bool = False,
    look_first: bool = False,
) -> Event:
    """Moves the event. When Outlook doesn't answer, the event is read: already where the move
    puts it (`_moved_already`), it is done. Otherwise the same change is sent once more (it sets
    the times, the place and the platform; it adds nothing). `look_first`: a move that may have
    landed before (its answer never came) is read before anything is sent, so the guest never gets
    a second update."""
    if not look_first:
        try:
            return await client.move_event(access, event_id, start, end, place, teams=teams)
        except MicrosoftUncertain:
            pass
    try:
        now = await client.get_event(access, event_id)
    except MicrosoftUnavailable:
        raise MicrosoftUncertain from None
    if now is None:
        raise MicrosoftNotFound
    if _moved_already(now, start, end, place, teams):
        return now
    return await client.move_event(access, event_id, start, end, place, teams=teams)


async def cancel_once(client: Microsoft, access: str, event_id: str, comment: str) -> None:
    """Cancels the meeting. An event that is already gone or cancelled is done: nothing is sent
    again, so the guest gets one cancellation."""
    try:
        await client.cancel_event(access, event_id, comment)
        return
    except MicrosoftNotFound:
        return  # already cancelled or deleted in Outlook
    except MicrosoftUncertain:
        pass
    try:
        now = await client.get_event(access, event_id)
    except MicrosoftUnavailable:
        raise MicrosoftUncertain from None
    if now is None or now.cancelled:
        return
    try:
        await client.cancel_event(access, event_id, comment)
    except MicrosoftNotFound:
        return
