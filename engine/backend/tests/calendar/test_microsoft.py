"""The Microsoft client against the fake Microsoft (PLAN-V35 T6-1): the sign-in with PKCE, the
refresh, the calendar calls, and writes that land once. No database."""

import logging
from datetime import UTC, datetime, timedelta

import httpx2
import pytest

from apps.calendar import microsoft
from apps.calendar.microsoft import (
    Guest,
    HttpMicrosoft,
    MicrosoftSignInGone,
    MicrosoftUnavailable,
    MicrosoftUncertain,
    NewEvent,
    SignInRefused,
    Tokens,
    cancel_once,
    challenge_of,
    create_once,
    move_once,
    new_state,
    new_verifier,
    zone_of,
)
from tests.calendar.microsoft_fake import CLIENT_SECRET, FakeMicrosoft

REDIRECT = "https://hq.example.test/api/v1/calendar/connect/return"
START = datetime(2026, 12, 8, 23, 0, tzinfo=UTC)
END = START + timedelta(hours=1)


async def signed_in(fake: FakeMicrosoft, client: HttpMicrosoft) -> Tokens:
    verifier = new_verifier()
    address = client.sign_in_address(
        state=new_state(), challenge=challenge_of(verifier), redirect=REDIRECT
    )
    code, _ = fake.sign_in(address)  # checks PKCE S256, the state and the three permissions
    return await client.exchange(code=code, verifier=verifier, redirect=REDIRECT)


def new_event(key: str = "booking-1") -> NewEvent:
    return NewEvent(
        transaction_id=key,
        title="Northwind and Contour",
        start=START,
        end=END,
        body="Made-up invite text.",
        place="1 Sample Street",
        guests=(Guest("pat.sample@northwind.example", "Pat Sample"),),
    )


async def test_the_sign_in_gives_tokens_and_a_code_works_once() -> None:
    fake = FakeMicrosoft()
    async with fake.client() as client:
        verifier = new_verifier()
        address = client.sign_in_address(
            state=new_state(), challenge=challenge_of(verifier), redirect=REDIRECT
        )
        code, _ = fake.sign_in(address)
        tokens = await client.exchange(code=code, verifier=verifier, redirect=REDIRECT)
        assert tokens.refresh and tokens.lasts_seconds == 3600
        account = await client.me(tokens.access)
        assert account.email == fake.email
        with pytest.raises(SignInRefused):
            await client.exchange(code=code, verifier=verifier, redirect=REDIRECT)


async def test_a_wrong_verifier_is_refused() -> None:
    fake = FakeMicrosoft()
    async with fake.client() as client:
        address = client.sign_in_address(
            state=new_state(), challenge=challenge_of(new_verifier()), redirect=REDIRECT
        )
        code, _ = fake.sign_in(address)
        with pytest.raises(SignInRefused):
            await client.exchange(code=code, verifier=new_verifier(), redirect=REDIRECT)


async def test_a_refresh_gives_new_tokens_and_a_refused_one_says_sign_in_again() -> None:
    fake = FakeMicrosoft()
    async with fake.client() as client:
        tokens = await signed_in(fake, client)
        fake.fail("refresh", "429")  # busy once: asked again
        renewed = await client.refresh(tokens.refresh or "")
        assert renewed.access != tokens.access and renewed.refresh != tokens.refresh
        fake.fail("refresh", "refused")
        with pytest.raises(MicrosoftSignInGone):
            await client.refresh(renewed.refresh or "")


async def test_no_token_or_secret_is_in_an_error_or_a_repr() -> None:
    fake = FakeMicrosoft()
    async with fake.client() as client:
        tokens = await signed_in(fake, client)
        assert tokens.access not in repr(tokens) and (tokens.refresh or "") not in repr(tokens)
        assert CLIENT_SECRET not in repr(client)
        fake.fail("events", "timeout", "timeout", "timeout")
        with pytest.raises(MicrosoftUnavailable) as caught:
            await client.events(tokens.access, START, END)
        words = f"{caught.value} {caught.value!r} {caught.value.__cause__!r}"
        assert tokens.access not in words and "made-up" not in words


async def test_reads_are_asked_again_when_microsoft_is_busy() -> None:
    fake = FakeMicrosoft()
    fake.add_event("Team catch-up", START, END, place="Contour office")
    async with fake.client() as client:
        tokens = await signed_in(fake, client)
        fake.fail("events", "429", "500")
        events = await client.events(tokens.access, START - timedelta(days=1), END)
        assert [event.title for event in events] == ["Team catch-up"]
        assert fake.count("GET /v1.0/me/calendarView") == 3
        schedule = await client.schedule(tokens.access, fake.email, START, END)
        assert zone_of(schedule.zone_name) == "Australia/Melbourne"
        assert [busy.status for busy in schedule.busy] == ["busy"]


async def test_a_next_page_on_another_host_is_never_followed() -> None:
    asked: list[str] = []

    def handle(request: httpx2.Request) -> httpx2.Response:
        asked.append(request.url.host)
        return httpx2.Response(
            200, json={"value": [], "@odata.nextLink": "https://elsewhere.example/steal"}
        )

    client = HttpMicrosoft(
        tenant="t", client_id="c", client_secret="s", transport=httpx2.MockTransport(handle)
    )
    async with client:
        assert await client.events("made-up-access", START, END) == []
    assert asked == ["graph.microsoft.com"]


@pytest.mark.parametrize(
    ("days", "pages", "cut"),
    [(9, 5, True), (9, 4, False), (10, 10, True), (44, 10, True), (44, 7, False)],
    ids=["a week, full", "a week", "more than a week, full", "a month, full", "a month"],
)
async def test_a_month_reads_more_pages_than_a_week(
    days: int, pages: int, cut: bool, caplog: pytest.LogCaptureFixture
) -> None:
    """A week (with the day either side that `times.py` reads) is 5 pages at most, and a longer
    time 10. Microsoft has `pages` pages, or more than we read."""
    asked: list[httpx2.URL] = []

    def handle(request: httpx2.Request) -> httpx2.Response:
        asked.append(request.url)
        number = len(asked)
        item = {
            "id": f"evt-{number}",
            "subject": "Northwind and Contour",
            "start": {"dateTime": "2026-12-08T10:00:00.0000000", "timeZone": "UTC"},
            "end": {"dateTime": "2026-12-08T11:00:00.0000000", "timeZone": "UTC"},
        }
        answer: dict[str, object] = {"value": [item]}
        if cut or number < pages:
            answer["@odata.nextLink"] = f"https://graph.microsoft.com/v1.0/me/more?page={number}"
        return httpx2.Response(200, json=answer)

    client = HttpMicrosoft(
        tenant="t", client_id="c", client_secret="s", transport=httpx2.MockTransport(handle)
    )
    with caplog.at_level(logging.WARNING, logger="apps.calendar.microsoft"):
        async with client:
            found = await client.events("made-up-access", START, START + timedelta(days=days))
    assert len(found) == len(asked) == pages
    assert asked[0].params["$top"] == "100"
    lines = [record for record in caplog.records if record.message == "outlook_events_cut"]
    assert [getattr(line, "events", None) for line in lines] == ([pages] if cut else [])
    assert "Northwind" not in caplog.text


async def test_a_meeting_is_created_once_after_a_timeout() -> None:
    """Outlook made the event, but its answer never came: the calendar is read first, the event
    is there, and nothing is sent again. One event, one invite."""
    fake = FakeMicrosoft()
    async with fake.client() as client:
        tokens = await signed_in(fake, client)
        fake.fail("create", "timeout_after")
        event = await create_once(client, tokens.access, new_event())
        assert fake.count("POST /v1.0/me/events") == 1
        assert [item.id for item in fake.live_events()] == [event.id]
        assert fake.invites_sent == 1
        assert fake.events[event.id].guests == ["pat.sample@northwind.example"]


async def test_a_create_that_never_arrived_is_sent_again_with_the_same_id() -> None:
    fake = FakeMicrosoft()
    async with fake.client() as client:
        tokens = await signed_in(fake, client)
        fake.fail("create", "timeout")  # nothing was made
        event = await create_once(client, tokens.access, new_event())
        assert fake.count("POST /v1.0/me/events") == 2
        assert len(fake.live_events()) == 1 and fake.invites_sent == 1
        assert fake.events[event.id].transaction_id == "booking-1"


async def test_a_write_is_never_sent_again_blind() -> None:
    fake = FakeMicrosoft()
    async with fake.client() as client:
        tokens = await signed_in(fake, client)
        fake.fail("create", "500_after")
        with pytest.raises(MicrosoftUncertain):
            await client.create_event(tokens.access, new_event())
        assert fake.count("POST /v1.0/me/events") == 1
        # Throttled means nothing was done: that alone is tried again.
        fake.fail("create", "429")
        await client.create_event(tokens.access, new_event("booking-2"))
        assert len(fake.live_events()) == 2


async def test_when_the_look_fails_too_nothing_is_sent() -> None:
    fake = FakeMicrosoft()
    async with fake.client() as client:
        tokens = await signed_in(fake, client)
        fake.fail("create", "timeout_after")
        fake.fail("events", "timeout", "timeout", "timeout")
        with pytest.raises(MicrosoftUncertain):
            await create_once(client, tokens.access, new_event())
        assert fake.count("POST /v1.0/me/events") == 1


async def test_a_move_and_a_cancel_land_once_after_a_timeout() -> None:
    fake = FakeMicrosoft()
    async with fake.client() as client:
        tokens = await signed_in(fake, client)
        event = await create_once(client, tokens.access, new_event())
        later = START + timedelta(days=2)
        fake.fail("move", "timeout_after")
        moved = await move_once(client, tokens.access, event.id, later, later + timedelta(hours=1))
        assert moved.start == later
        assert fake.count(f"PATCH /v1.0/me/events/{event.id}") == 1
        fake.fail("cancel", "timeout_after")
        await cancel_once(client, tokens.access, event.id, "Made-up comment.")
        await cancel_once(client, tokens.access, event.id, "Made-up comment.")  # already gone
        assert fake.cancellations_sent == 1


def test_outlook_time_zone_names() -> None:
    assert zone_of("W. Australia Standard Time") == "Australia/Perth"
    assert zone_of("Australia/Brisbane") == "Australia/Brisbane"
    assert zone_of("Not a zone") == "Australia/Melbourne"
    assert zone_of(None) == microsoft.DEFAULT_ZONE
