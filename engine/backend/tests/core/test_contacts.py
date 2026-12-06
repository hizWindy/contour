"""Get email and Get phone's core pieces (PLAN-V34 T5-3, choice 37), fast, with fakes only.

- Core Signal's Contact Enrichment: what is sent (the person's id, else the name and the website),
  what is read (the email and its confidence, nothing else), what it costs (10 credits an answer,
  nothing for a 404), and the call log keeps no email;
- Signal Hire's Person API: sent once and never again, with our callback address; what a refusal
  and a timeout mean for the credits;
- the callback: its secret (off while contacts are off, constant time), and its reader (each
  person's first phone, nothing else);
- the inbox: a lookup is the asker's only, and gone after 10 minutes, with its phone;
- the settings: off by default, the exact text `true` only, the caps at 0, the secret redacted.

Made-up people only: Jo Sample, jo.sample@example.com, +61 400 000 000.
"""

import asyncio
import json
import logging
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import httpx2
import pytest
from pydantic import ValidationError

from core.config import Settings
from core.contacts.inbox import LIFE_SECONDS, MAX_WAITING, PhoneInbox, on_the_loop
from core.contacts.shapes import is_email, is_phone
from core.coresignal.client import BASE_URL as CORESIGNAL_URL
from core.coresignal.client import REQUESTS_PER_SECOND, Heard, HttpCoreSignal, Pace
from core.coresignal.contacts import (
    CONTACT_CREDITS,
    CONTACT_KEYS,
    CONTACT_PATH,
    WorkEmail,
    contact_body,
    read_work_email,
)
from core.coresignal.errors import CoreSignalError
from core.coresignal.ledger import MemoryLedger
from core.logs import REDACTED, JsonFormatter
from core.signalhire.client import (
    BASE_URL,
    HttpSignalHire,
    SignalHireError,
    SignalHireMaybeCharged,
    SignalHireOutOfQuota,
)
from core.signalhire.person import (
    CALLBACK_ROUTE,
    PERSON_PATH,
    CallbackUnreadable,
    callback_address,
    read_callback,
    secret_matches,
    usable_secret,
)
from tests.core.coresignal_fake import KEY, FakeCoreSignalServer, Ticks

EMAIL = "jo.sample@example.com"
PHONE = "+61 400 000 000"
SECRET = "sample-callback-secret-0123456789-abcdefghijklm"  # made up, 47 characters
PUBLIC = "https://hq.example.com"
NOW = datetime(2026, 12, 3, 9, 0, tzinfo=UTC)


def contacts_settings(**values: Any) -> Settings:
    base: dict[str, Any] = {
        "contacts_on_click_ok": True,
        "signalhire_callback_secret": SECRET,
        "public_origin": PUBLIC,
    }
    return Settings(_env_file=None, **(base | values))


# --- Core Signal's Contact Enrichment (Get email) -------------------------------------------------


def test_get_email_sends_the_persons_id_else_the_name_and_the_website() -> None:
    assert contact_body(name="Jo Sample", website="northwind.example", person_id=77) == {
        CONTACT_KEYS["person"]: "77"
    }
    assert contact_body(name="Jo Sample", website="northwind.example", person_id=None) == {
        CONTACT_KEYS["name"]: "Jo Sample",
        CONTACT_KEYS["website"]: "northwind.example",
    }
    assert contact_body(name="Jo Sample", website=None, person_id=None) == {
        CONTACT_KEYS["name"]: "Jo Sample"
    }


@pytest.mark.parametrize(
    ("answer", "found"),
    [
        ({"work_email": EMAIL, "confidence": 0.95}, (EMAIL, "95%")),
        (
            {"professional_email": " Jo.Sample@Example.com ", "status": "verified"},
            (EMAIL, "verified"),
        ),
        ([{"email": [{"email": EMAIL}], "score": 88}], (EMAIL, "88%")),
        ({"work_email": "not an email", "email": EMAIL}, (EMAIL, None)),
        ({"work_email": None}, None),
        ({"work_email": "jo@" + "x" * 300 + ".example"}, None),  # too long to be one
        # Over 64 characters before the @: Save to HubSpot wouldn't take it, so it isn't shown
        ({"work_email": "j" * 65 + "@example.com"}, None),
        ("jo.sample@example.com", None),  # not an object
    ],
)
def test_get_email_reads_the_email_and_its_confidence_only(answer: Any, found: Any) -> None:
    email = read_work_email(answer)
    assert (None if email is None else (email.email, email.confidence)) == found


def test_an_email_is_never_written_out_by_its_repr() -> None:
    assert EMAIL not in repr(WorkEmail(EMAIL, "95%"))


def contact_server(**contacts: dict[str, Any]) -> FakeCoreSignalServer:
    return FakeCoreSignalServer(contacts=dict(contacts))


def real_core(
    server: FakeCoreSignalServer, ledger: MemoryLedger, heard: list[Heard]
) -> HttpCoreSignal:
    async def pause(seconds: float) -> None:
        return None

    return HttpCoreSignal(
        KEY,
        ledger=ledger,
        client=httpx2.AsyncClient(transport=httpx2.MockTransport(server.handler)),
        pause=pause,
        pace=Pace(REQUESTS_PER_SECOND, clock=Ticks()),
        clock=lambda: NOW,
        listen=heard.append,
    )


async def test_the_real_client_books_10_credits_an_answer_and_keeps_no_email(
    caplog: pytest.LogCaptureFixture,
) -> None:
    server = contact_server(**{"77": {"work_email": EMAIL, "confidence": 0.9}, "Jo Sample": {}})
    ledger = MemoryLedger(clock=lambda: NOW)
    heard: list[Heard] = []
    with caplog.at_level(logging.INFO):
        async with real_core(server, ledger, heard) as client:
            found = await client.work_email(name="Jo Sample", website=None, person_id=77)
            empty = await client.work_email(
                name="Jo Sample", website="northwind.example", person_id=None
            )
            unknown = await client.work_email(name="Sam Example", website=None, person_id=None)

    assert found.charged and found.found is not None and found.found.email == EMAIL
    assert empty.charged and empty.found is None  # an answer with no email still costs
    assert not unknown.charged and unknown.found is None  # a 404 is free
    assert [(row.kind, row.purpose, row.credits) for row in ledger.rows] == [
        ("contact", "contacts", CONTACT_CREDITS),
        ("contact", "contacts", CONTACT_CREDITS),
        ("contact", "contacts", 0),
    ]
    assert server.charged == 2 * CONTACT_CREDITS == 20
    # Sent by POST to the Contact Enrichment, the person in the body and never the address
    assert {(request.method, str(request.url)) for request in server.requests} == {
        ("POST", f"{CORESIGNAL_URL}{CONTACT_PATH}")
    }
    assert server.body_of(0) == {CONTACT_KEYS["person"]: "77"}
    assert server.body_of(1) == {
        CONTACT_KEYS["name"]: "Jo Sample",
        "company_website": "northwind.example",
    }
    # The call log keeps the status and the credits, a listener never hears a person's answer,
    # and no line of the log has the email
    assert EMAIL not in str(ledger.rows) and heard == []
    assert EMAIL not in caplog.text + " ".join(str(r.__dict__) for r in caplog.records)


async def test_a_busy_core_signal_is_sent_one_click_once_and_booked_once() -> None:
    """A 503 may have been charged, so it is booked at its full price: asked again by itself, one
    click would be sent twice and booked at 20 credits. The person clicks again if they want."""
    server = contact_server(**{"77": {"work_email": EMAIL}})
    server.fail = [(503, {}), (503, {})]
    ledger = MemoryLedger(clock=lambda: NOW)
    async with real_core(server, ledger, []) as client:
        with pytest.raises(CoreSignalError) as caught:
            await client.work_email(name="Jo Sample", website=None, person_id=77)

    assert caught.value.maybe_charged  # the click log keeps its 10 credits, once
    assert len(server.requests) == 1 and len(server.fail) == 1  # sent once
    assert [(row.kind, row.credits) for row in ledger.rows] == [("contact", CONTACT_CREDITS)]


# --- Signal Hire's Person API (Get phone) ---------------------------------------------------------


def person_api(*statuses: int) -> tuple[HttpSignalHire, list[httpx2.Request]]:
    """The real client on a fake Person API that answers these statuses, one a request."""
    sent: list[httpx2.Request] = []
    left = list(statuses)

    def handler(request: httpx2.Request) -> httpx2.Response:
        sent.append(request)
        status = left.pop(0) if left else 200
        return httpx2.Response(status, json={"requestId": 4242} if status < 300 else {})

    async def pause(seconds: float) -> None:
        return None

    transport = httpx2.MockTransport(handler)
    client = HttpSignalHire(
        "sh-test-key", client=httpx2.AsyncClient(transport=transport), pause=pause
    )
    return client, sent


async def test_get_phone_asks_once_with_our_callback_address() -> None:
    client, sent = person_api(201)
    url = f"{PUBLIC}{CALLBACK_ROUTE}/{SECRET}"
    assert await client.ask_contacts("sh-1", url) == "4242"
    (request,) = sent
    assert (request.method, str(request.url)) == ("POST", f"{BASE_URL}{PERSON_PATH}")
    assert json.loads(request.content) == {"items": ["sh-1"], "callbackUrl": url}


@pytest.mark.parametrize(
    ("status", "error"),
    [(503, SignalHireMaybeCharged), (500, SignalHireMaybeCharged), (402, SignalHireOutOfQuota)],
)
async def test_get_phone_is_never_asked_again(status: int, error: type[SignalHireError]) -> None:
    """A repeat could be charged twice: a 5xx is not tried again, unlike a search's."""
    client, sent = person_api(status, 200, 200)
    with pytest.raises(error):
        await client.ask_contacts("sh-1", f"{PUBLIC}{CALLBACK_ROUTE}/{SECRET}")
    assert len(sent) == 1


async def test_a_timeout_may_have_been_charged() -> None:
    def handler(request: httpx2.Request) -> httpx2.Response:
        raise httpx2.ReadTimeout("slow", request=request)

    transport = httpx2.MockTransport(handler)
    client = HttpSignalHire("sh-test-key", client=httpx2.AsyncClient(transport=transport))
    with pytest.raises(SignalHireMaybeCharged, match="took too long"):
        await client.ask_contacts("sh-1", f"{PUBLIC}{CALLBACK_ROUTE}/{SECRET}")


# --- The callback: its secret and its reader ----------------------------------------------------


def test_the_callback_opens_only_with_contacts_on_and_its_own_long_secret() -> None:
    assert not Settings(_env_file=None).contacts_on_click_ok  # off by default
    assert secret_matches(SECRET, contacts_settings())
    assert not secret_matches(SECRET + "x", contacts_settings())
    assert not secret_matches(SECRET, contacts_settings(contacts_on_click_ok=False))
    for weak in ("short", "x" * 31, "has a space" + "x" * 30, "slash/" + "x" * 30, "x" * 201):
        settings = contacts_settings(signalhire_callback_secret=weak)
        assert usable_secret(settings) is None and not secret_matches(weak, settings)
        assert callback_address(settings) is None
    assert callback_address(contacts_settings()) == f"{PUBLIC}{CALLBACK_ROUTE}/{SECRET}"
    assert callback_address(contacts_settings(public_origin=None)) is None  # a laptop: not set up


def callback_item(
    person: str, *contacts: dict[str, str], status: str = "success"
) -> dict[str, Any]:
    return {
        "item": person,
        "status": status,
        "candidate": {"fullName": "Jo Sample", "contacts": list(contacts)},
    }


def test_the_callback_reads_each_persons_first_phone_and_nothing_else() -> None:
    answers = read_callback(
        [
            callback_item(
                "sh-1",
                {"type": "email", "value": EMAIL},
                {"type": "phone", "value": "not a phone"},
                {"type": "phone", "value": PHONE},
                {"type": "phone", "value": "+61 400 000 001"},
            ),
            callback_item("sh-2", {"type": "email", "value": EMAIL}),
            callback_item("sh-3", {"type": "phone", "value": PHONE}, status="failed"),
            {"no": "item"},
        ]
    )
    assert [(a.person_id, a.found, a.phone) for a in answers] == [
        ("sh-1", True, PHONE),
        ("sh-2", False, None),
        ("sh-3", False, None),
    ]
    assert EMAIL not in repr(answers) and PHONE not in repr(answers)
    assert read_callback(callback_item("sh-4"))[0].person_id == "sh-4"  # one, not a list
    for unreadable in ("text", 42, None):
        with pytest.raises(CallbackUnreadable):
            read_callback(unreadable)


@pytest.mark.parametrize(
    ("written", "kept"),
    [
        ("(03) 9000 0000", "(03) 9000 0000"),  # kept as Signal Hire wrote it
        ("+61 (0)4 0000 0000", "+61 (0)4 0000 0000"),
        (" 0400 000 000 ", "0400 000 000"),
        ("1300 000 000", "1300 000 000"),
        ("12345", None),  # too few digits to be a phone
        ("+61 400 000 000 000 000", None),  # too many
        (") 9000 0000", None),
        ("0400 000 000 ext. 12", None),
    ],
)
def test_get_phone_keeps_a_phone_as_written_when_save_to_hubspot_takes_it(
    written: str, kept: str | None
) -> None:
    [answer] = read_callback(callback_item("sh-1", {"type": "phone", "value": written}))
    assert answer.phone == kept
    assert kept is None or is_phone(kept)  # the shape Save to HubSpot checks


def test_one_shape_for_an_email_and_a_phone() -> None:
    assert is_email(EMAIL) and not is_email("jo at home") and not is_email("j" * 65 + "@x.example")
    assert is_phone(PHONE) and is_phone("(03) 9000 0000") and not is_phone("0400")
    assert not is_phone("+" + "1" * 16)  # an international number has 15 digits at most


# --- The inbox: the asker's only, and gone after 10 minutes --------------------------------------


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def test_a_lookup_is_the_askers_only_and_gone_after_10_minutes() -> None:
    clock = Clock()
    inbox = PhoneInbox(clock=clock)
    jo, sam = uuid.uuid4(), uuid.uuid4()
    waiting = inbox.add(user_id=jo, person_id="sh-1", click_id=1)
    assert inbox.get(waiting.request_id, sam) is None  # someone else's
    assert inbox.answer("sh-1", PHONE) == [waiting]
    found = inbox.get(waiting.request_id, jo)
    assert found is not None and (found.state, found.phone) == ("found", PHONE)
    assert PHONE not in repr(found)

    clock.now += LIFE_SECONDS - 1
    assert inbox.get(waiting.request_id, jo) is not None
    clock.now += 1  # 10 minutes from the click: gone, and its phone with it
    assert inbox.get(waiting.request_id, jo) is None and len(inbox) == 0
    assert inbox.answer("sh-1", PHONE) == []  # a late answer finds no one


def test_a_lookup_and_its_phone_go_when_its_10_minutes_are_up_even_if_nobody_asks() -> None:
    """The sweep on each use isn't enough: with no use, a found phone would stay in memory. Each
    lookup has a timer of its own."""
    timers: list[tuple[float, Callable[[], None]]] = []

    def schedule(delay: float, callback: Callable[[], None]) -> None:
        timers.append((delay, callback))

    inbox = PhoneInbox(clock=Clock(), schedule=schedule)
    waiting = inbox.add(user_id=None, person_id="sh-1", click_id=1)
    other = inbox.add(user_id=None, person_id="sh-2", click_id=2)
    inbox.answer("sh-1", PHONE)
    assert [delay for delay, _ in timers] == [LIFE_SECONDS, LIFE_SECONDS]

    timers[0][1]()  # the first one's 10 minutes are up: nothing else touched the inbox
    assert waiting.phone is None and inbox.get(waiting.request_id, None) is None
    assert inbox.get(other.request_id, None) is other and len(inbox) == 1
    timers[0][1]()  # a timer for a lookup already gone does nothing


async def test_the_inbox_timer_runs_on_the_running_loop() -> None:
    ran: list[str] = []
    assert on_the_loop(0, lambda: ran.append("gone")) is not None
    for _ in range(5):
        await asyncio.sleep(0)
    assert ran == ["gone"]


def test_without_a_running_loop_there_is_no_timer() -> None:
    """A script or a plain test: the sweep on each use keeps the 10 minutes."""
    assert on_the_loop(LIFE_SECONDS, lambda: None) is None


def test_an_answer_with_no_phone_is_none_and_the_oldest_lookup_goes_first() -> None:
    inbox = PhoneInbox(clock=Clock())
    first = inbox.add(user_id=None, person_id="sh-1", click_id=None)
    inbox.answer("sh-1", None)
    assert first.state == "none"
    for number in range(MAX_WAITING):
        inbox.add(user_id=None, person_id=f"sh-{number + 2}", click_id=None)
    assert len(inbox) == MAX_WAITING and inbox.get(first.request_id, None) is None


# --- The settings ---------------------------------------------------------------------------------


def test_contacts_are_off_with_caps_of_0_and_turn_on_only_with_the_exact_text_true(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    default = Settings(_env_file=None)
    assert not default.contacts_on_click_ok
    assert default.contact_email_month_credits == default.contact_phone_month_credits == 0
    assert default.signalhire_callback_secret is None
    monkeypatch.setenv("CONTACTS_ON_CLICK_OK", "true")
    assert Settings(_env_file=None).contacts_on_click_ok is True
    for stray in ("1", "yes", "on"):
        monkeypatch.setenv("CONTACTS_ON_CLICK_OK", stray)
        with pytest.raises(ValidationError):
            Settings(_env_file=None)


def test_the_callback_secret_is_redacted_from_any_log_line(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("core.logs.get_settings", lambda: contacts_settings())
    line = logging.LogRecord(
        "x", logging.INFO, "", 0, f"posted to {CALLBACK_ROUTE}/{SECRET}", None, None
    )
    written = JsonFormatter().format(line)
    assert SECRET not in written and REDACTED in written
