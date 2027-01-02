"""A fake Microsoft for tests (PLAN-V35 T6-1): the sign-in, the token service and one person's
Outlook calendar, answering the real client (`HttpMicrosoft`) over the HTTP library's test
transport. So the tests cover the addresses, the fields and the wire format too.

It keeps what a test asks about: the events, each event's guests, how many invites and
cancellations went out, and every request made. Failures on demand (`fail`): a timeout before
or after the work was done, a refused refresh, a busy answer (429), a server error.

An event made or moved as a Microsoft Teams meeting gets a made-up link (PLAN-V41 T2-8), as Outlook
gives one. `providers` are the platforms the account may use, and `links` says when a link comes.

Every name, address and token here is made up.
"""

import base64
import hashlib
import itertools
import json
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from urllib.parse import parse_qs, urlsplit

import httpx2

from apps.calendar.microsoft import HttpMicrosoft

TENANT = "11111111-2222-3333-4444-555555555555"
CLIENT_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
CLIENT_SECRET = "made-up-client-secret"
TOKEN_KEY = "made-up-key-that-locks-the-saved-tokens-0123456789"
MS_SETTINGS: dict[str, Any] = {
    "ms_tenant_id": TENANT,
    "ms_client_id": CLIENT_ID,
    "ms_client_secret": CLIENT_SECRET,
    "calendar_token_key": TOKEN_KEY,
}
LOGIN = "login.microsoftonline.com"
GRAPH = "graph.microsoft.com"
SCOPES = {"offline_access", "User.Read", "Calendars.ReadWrite"}
TEAMS = "teamsForBusiness"
TEAMS_LINK = "https://teams.microsoft.com/l/meetup-join/made-up-"  # and the event's id
ONLINE = {"isOnlineMeeting", "onlineMeetingProvider"}
CREATES = {"subject", "body", "start", "end", "location", "attendees", "transactionId"} | ONLINE
MOVES = {"start", "end", "location"} | ONLINE
Clock = Callable[[], datetime]


@dataclass
class FakeEvent:
    id: str
    subject: str
    start: datetime
    end: datetime
    place: str | None = None
    show_as: str = "busy"
    all_day: bool = False
    repeats: bool = False  # one of a series
    online: bool = False
    join_url: str | None = None  # a Teams meeting's link
    transaction_id: str | None = None
    guests: list[str] = field(default_factory=list)
    body: str = ""
    cancelled: bool = False

    def as_json(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "subject": self.subject,
            "start": _slot(self.start),
            "end": _slot(self.end),
            "location": {"displayName": self.place or ""},
            "showAs": self.show_as,
            "isAllDay": self.all_day,
            "isCancelled": self.cancelled,
            "type": "occurrence" if self.repeats else "singleInstance",
            "isOnlineMeeting": self.online,
            "onlineMeetingProvider": TEAMS if self.online else "unknown",
            "onlineMeeting": {"joinUrl": self.join_url} if self.join_url else None,
            "transactionId": self.transaction_id,
            "webLink": f"https://outlook.office365.com/owa/?itemid={self.id}",
        }


def _slot(moment: datetime) -> dict[str, str]:
    return {
        "dateTime": moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.0000000"),
        "timeZone": "UTC",
    }


def _moment(value: Any) -> datetime:
    text = str(value["dateTime"])[:19]
    assert value["timeZone"] == "UTC", "the client always sends UTC"
    return datetime.fromisoformat(text).replace(tzinfo=UTC)


def _answer(status: int, data: Any = None, **headers: str) -> httpx2.Response:
    if data is None:
        return httpx2.Response(status, headers=headers)
    return httpx2.Response(status, json=data, headers=headers)


def _graph_error(status: int, code: str) -> httpx2.Response:
    return _answer(status, {"error": {"code": code, "message": "made-up words from Microsoft"}})


class FakeMicrosoft:
    """One tenant with one person signing in at a time (`email`), and their calendar."""

    def __init__(self, clock: Clock | None = None) -> None:
        self.clock: Clock = clock or (lambda: datetime.now(UTC))
        self.email = "jo.sample@contour.example"
        self.name = "Jo Sample"
        self.account_id = "00000000-0000-0000-0000-00000000a001"
        self.zone_name: str | None = "AUS Eastern Standard Time"
        self.token_seconds = 3600
        self.rotate = True  # a refresh gives a new refresh token
        # The demo site's: every sign-in and refresh gives this one pair (access, refresh), so
        # tokens saved before a restart still work on the new fake. None: a new pair each time.
        self.shared_tokens: tuple[str, str] | None = None
        # The platforms this account may use for an online meeting. None: Outlook doesn't say.
        self.providers: list[str] | None = [TEAMS]
        # When a Teams link comes: with the event ("now"), only when it is read again ("later"), or
        # not at all ("never").
        self.links: Literal["now", "later", "never"] = "now"
        self.events: dict[str, FakeEvent] = {}
        self.codes: dict[str, dict[str, str]] = {}
        self.access: dict[str, datetime] = {}  # token -> when it stops working
        self.refreshes: set[str] = set()
        self.requests: list[str] = []  # like "POST /v1.0/me/events"
        self.invites_sent = 0
        self.cancellations_sent = 0
        self.refresh_count = 0
        self.failures: dict[str, list[str]] = {}
        self.seen_secrets: list[str] = []  # every bearer token and form secret that arrived
        self._ids = itertools.count(1)

    # --- What a test sets up ------------------------------------------------------------------

    def client(self) -> HttpMicrosoft:
        """The real client, talking to this fake. It never waits between tries."""

        async def no_wait(seconds: float) -> None:
            return None

        return HttpMicrosoft(
            tenant=TENANT,
            client_id=CLIENT_ID,
            client_secret=CLIENT_SECRET,
            transport=httpx2.MockTransport(self.handle),
            pause=no_wait,
        )

    def fail(self, what: str, *how: str) -> None:
        """Queues failures for the next calls of one kind. `what`: token, refresh, me, teams,
        events, schedule, create, move, cancel or get. `how`: "timeout" (nothing was done),
        "timeout_after" (the work was done, then no answer), "429", "500" (nothing done),
        "500_after", "401", "403", or for a refresh "refused" (invalid_grant)."""
        self.failures.setdefault(what, []).extend(how)

    def add_event(
        self,
        subject: str,
        start: datetime,
        end: datetime,
        id: str | None = None,
        **more: Any,
    ) -> FakeEvent:
        event = FakeEvent(id or f"evt-{next(self._ids)}", subject, start, end, **more)
        self.events[event.id] = event
        return event

    def known_tokens(self, access: str, refresh: str, *, days: int = 365) -> None:
        """Tokens a person already holds (the fake backend's demo person), good for `days`."""
        self.access[access] = self.clock() + timedelta(days=days)
        self.refreshes.add(refresh)

    def sign_in(self, address: str) -> tuple[str, str]:
        """The person signs in at Microsoft's page and says yes: checks the address the app
        sent them to, and gives the `code` and the `state` Microsoft sends back."""
        parts = urlsplit(address)
        assert parts.scheme == "https" and parts.netloc == LOGIN
        assert parts.path == f"/{TENANT}/oauth2/v2.0/authorize"
        query = {key: values[0] for key, values in parse_qs(parts.query).items()}
        assert query["client_id"] == CLIENT_ID
        assert query["response_type"] == "code"
        assert query["code_challenge_method"] == "S256"
        assert set(query["scope"].split()) == SCOPES, "only the three permissions (choice 39)"
        assert len(query["state"]) >= 32
        code = f"code-{next(self._ids)}-made-up"
        self.codes[code] = {
            "challenge": query["code_challenge"],
            "redirect": query["redirect_uri"],
        }
        return code, query["state"]

    def expire_access(self) -> None:
        """Every access token stops working now (Microsoft revoked them)."""
        self.access = dict.fromkeys(self.access, self.clock() - timedelta(seconds=1))

    def count(self, request: str) -> int:
        return self.requests.count(request)

    def live_events(self) -> list[FakeEvent]:
        return [event for event in self.events.values() if not event.cancelled]

    # --- The HTTP side ------------------------------------------------------------------------

    def _failure(self, what: str) -> str | None:
        queued = self.failures.get(what)
        return queued.pop(0) if queued else None

    @staticmethod
    def _before(how: str | None, request: httpx2.Request) -> httpx2.Response | None:
        """A failure where nothing was done."""
        if how == "timeout":
            raise httpx2.ReadTimeout("made-up timeout", request=request)
        if how == "429":
            return _answer(429, {"error": {"code": "TooManyRequests"}}, **{"Retry-After": "0"})
        if how == "500":
            return _graph_error(503, "ServiceUnavailable")
        if how == "401":
            return _graph_error(401, "InvalidAuthenticationToken")
        if how == "403":
            return _graph_error(403, "ErrorAccessDenied")
        return None

    @staticmethod
    def _after(how: str | None, request: httpx2.Request) -> httpx2.Response | None:
        """A failure after the work was done: the answer never arrives."""
        if how == "timeout_after":
            raise httpx2.ReadTimeout("made-up timeout", request=request)
        if how == "500_after":
            return _graph_error(504, "GatewayTimeout")
        return None

    def handle(self, request: httpx2.Request) -> httpx2.Response:
        host, path = request.url.host, request.url.path
        self.requests.append(f"{request.method} {path}")
        if host == LOGIN:
            return self._token(request)
        if host != GRAPH:
            raise AssertionError(f"a request went to {host}")
        return self._graph(request)

    # --- The token service --------------------------------------------------------------------

    def _tokens(self) -> dict[str, Any]:
        number = next(self._ids)
        access, refresh = self.shared_tokens or (
            f"access-{number}-made-up",
            f"refresh-{number}-made-up",
        )
        until = self.clock() + timedelta(seconds=self.token_seconds)
        # A shared token that is good for longer (`known_tokens`) stays good that long.
        self.access[access] = max(until, self.access.get(access, until))
        self.refreshes.add(refresh)
        return {
            "token_type": "Bearer",
            "scope": "Calendars.ReadWrite User.Read",
            "expires_in": self.token_seconds,
            "access_token": access,
            "refresh_token": refresh,
        }

    def _token(self, request: httpx2.Request) -> httpx2.Response:
        assert request.url.path == f"/{TENANT}/oauth2/v2.0/token"
        form = {key: values[0] for key, values in parse_qs(request.content.decode()).items()}
        self.seen_secrets.append(form.get("client_secret", ""))
        if form.get("client_id") != CLIENT_ID or form.get("client_secret") != CLIENT_SECRET:
            return _answer(401, {"error": "invalid_client", "error_description": "made up"})
        if form["grant_type"] == "authorization_code":
            early = self._before(self._failure("token"), request)
            if early is not None:
                return early
            kept = self.codes.pop(form.get("code", ""), None)  # a code works once
            if kept is None or kept["redirect"] != form.get("redirect_uri"):
                return _answer(400, {"error": "invalid_grant", "error_description": "made up"})
            digest = hashlib.sha256(form.get("code_verifier", "").encode()).digest()
            challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode()
            if challenge != kept["challenge"]:
                return _answer(400, {"error": "invalid_grant", "error_description": "made up"})
            return _answer(200, self._tokens())
        assert form["grant_type"] == "refresh_token"
        how = self._failure("refresh")
        early = self._before(how, request)
        if early is not None:
            return early
        old = form.get("refresh_token", "")
        if how == "refused" or old not in self.refreshes:
            return _answer(400, {"error": "invalid_grant", "error_description": "made up"})
        self.refresh_count += 1
        answer = self._tokens()
        if not self.rotate:
            self.refreshes.discard(answer.pop("refresh_token"))
        late = self._after(how, request)
        return late if late is not None else _answer(200, answer)

    # --- The calendar -------------------------------------------------------------------------

    def _graph(self, request: httpx2.Request) -> httpx2.Response:
        token = request.headers.get("authorization", "").removeprefix("Bearer ")
        self.seen_secrets.append(token)
        until = self.access.get(token)
        if until is None or until <= self.clock():
            return _graph_error(401, "InvalidAuthenticationToken")
        assert request.headers.get("prefer") == 'outlook.timezone="UTC"'
        method, path = request.method, request.url.path.removeprefix("/v1.0")
        body = json.loads(request.content) if request.content else None
        if (method, path) == ("GET", "/me"):
            return self._do("me", request, lambda: _answer(200, self._me()))
        if (method, path) == ("GET", "/me/calendar"):
            return self._do("teams", request, lambda: self._calendar(request))
        if (method, path) == ("GET", "/me/calendarView"):
            return self._do("events", request, lambda: self._view(request))
        if (method, path) == ("POST", "/me/calendar/getSchedule"):
            return self._do("schedule", request, lambda: self._schedule(body))
        if (method, path) == ("POST", "/me/events"):
            return self._do("create", request, lambda: self._create(body))
        if path.startswith("/me/events/"):
            rest = path.removeprefix("/me/events/")
            if method == "POST" and rest.endswith("/cancel"):
                event_id = rest.removesuffix("/cancel")
                return self._do("cancel", request, lambda: self._cancel(event_id, body))
            if method == "PATCH":
                return self._do("move", request, lambda: self._move(rest, body))
            if method == "GET":
                return self._do("get", request, lambda: self._get(rest))
        raise AssertionError(f"the fake has no {method} {path}")

    def _do(
        self, what: str, request: httpx2.Request, work: Callable[[], httpx2.Response]
    ) -> httpx2.Response:
        how = self._failure(what)
        early = self._before(how, request)
        if early is not None:
            return early
        answer = work()
        late = self._after(how, request)
        return late if late is not None else answer

    def _me(self) -> dict[str, Any]:
        return {
            "id": self.account_id,
            "mail": self.email,
            "userPrincipalName": self.email,
            "displayName": self.name,
        }

    def _calendar(self, request: httpx2.Request) -> httpx2.Response:
        """The calendar itself: only which platforms it may use is ever asked."""
        assert request.url.params["$select"] == "allowedOnlineMeetingProviders"
        answer: dict[str, Any] = {"id": "calendar-made-up"}
        if self.providers is not None:
            answer["allowedOnlineMeetingProviders"] = self.providers
        return _answer(200, answer)

    def _go_online(self, event: FakeEvent, body: Any) -> None:
        """What Outlook does with a create or a move that asks for Teams: the event gets a link of
        its own, when the account may use Teams. An event that is online stays online, with the
        link it had."""
        if not body.get("isOnlineMeeting"):
            return
        assert body["onlineMeetingProvider"] == TEAMS, "the app only ever asks for Teams"
        if event.online or (self.providers is not None and TEAMS not in self.providers):
            return
        event.online = True
        if self.links != "never":
            event.join_url = f"{TEAMS_LINK}{event.id}"

    def _written(self, status: int, event: FakeEvent) -> httpx2.Response:
        """The answer to a create or a move. With "later", its link isn't there yet."""
        answer = event.as_json()
        if self.links == "later":
            answer["onlineMeeting"] = None
        return _answer(status, answer)

    def _view(self, request: httpx2.Request) -> httpx2.Response:
        params = request.url.params
        start = datetime.fromisoformat(params["startDateTime"].replace("Z", "+00:00"))
        end = datetime.fromisoformat(params["endDateTime"].replace("Z", "+00:00"))
        assert "body" not in params["$select"] and "attendees" not in params["$select"]
        found = [
            event.as_json()
            for event in sorted(self.events.values(), key=lambda item: item.start)
            if not event.cancelled and event.start < end and event.end > start
        ]
        return _answer(200, {"value": found})

    def _schedule(self, body: Any) -> httpx2.Response:
        assert body["schedules"] == [self.email]
        start, end = _moment(body["startTime"]), _moment(body["endTime"])
        items = [
            {"status": event.show_as, "start": _slot(event.start), "end": _slot(event.end)}
            for event in self.events.values()
            if not event.cancelled and event.start < end and event.end > start
        ]
        answer: dict[str, Any] = {"scheduleId": self.email, "scheduleItems": items}
        if self.zone_name is not None:
            answer["workingHours"] = {
                "daysOfWeek": ["monday", "tuesday", "wednesday", "thursday", "friday"],
                "startTime": "08:00:00.0000000",
                "endTime": "17:00:00.0000000",
                "timeZone": {"name": self.zone_name},
            }
        return _answer(200, {"value": [answer]})

    def _create(self, body: Any) -> httpx2.Response:
        assert set(body) <= CREATES, "an event has no other field"
        transaction = body.get("transactionId")
        for event in self.events.values():  # one event for one id, however often it is sent
            if transaction and event.transaction_id == transaction:
                return self._written(201, event)
        guests = [item["emailAddress"]["address"] for item in body.get("attendees", [])]
        event = FakeEvent(
            id=f"evt-{next(self._ids)}",
            subject=body["subject"],
            start=_moment(body["start"]),
            end=_moment(body["end"]),
            place=(body.get("location") or {}).get("displayName"),
            transaction_id=transaction,
            guests=guests,
            body=body["body"]["content"],
        )
        assert body["body"]["contentType"] == "text"
        self._go_online(event, body)
        self.events[event.id] = event
        self.invites_sent += len(guests)
        return self._written(201, event)

    def _move(self, event_id: str, body: Any) -> httpx2.Response:
        event = self.events.get(event_id)
        if event is None or event.cancelled:
            return _graph_error(404, "ErrorItemNotFound")
        assert set(body) <= MOVES, "a move sends the times and the place, never the text"
        event.start, event.end = _moment(body["start"]), _moment(body["end"])
        if "location" in body:
            event.place = body["location"]["displayName"]
        self._go_online(event, body)
        return self._written(200, event)

    def _cancel(self, event_id: str, body: Any) -> httpx2.Response:
        event = self.events.get(event_id)
        if event is None or event.cancelled:
            return _graph_error(404, "ErrorItemNotFound")
        assert isinstance(body["comment"], str)
        event.cancelled = True
        self.cancellations_sent += len(event.guests)
        return _answer(202)

    def _get(self, event_id: str) -> httpx2.Response:
        event = self.events.get(event_id)
        if event is None or event.cancelled:  # a cancelled meeting leaves the calendar
            return _graph_error(404, "ErrorItemNotFound")
        return _answer(200, event.as_json())
