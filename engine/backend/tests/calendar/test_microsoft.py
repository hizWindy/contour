"""The Microsoft client against the fake Microsoft (PLAN-V35 T6-1): the sign-in with PKCE, the
refresh, the calendar calls, and writes that land once. No database."""

import logging
from dataclasses import replace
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
    read_link,
    zone_of,
)
from tests.calendar.microsoft_fake import CLIENT_SECRET, TEAMS, TEAMS_LINK, FakeMicrosoft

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


# --- Microsoft Teams (PLAN-V41 T2-8) -------------------------------------------------------------


async def test_a_teams_meeting_is_asked_for_and_comes_with_its_link() -> None:
    """The fake answers as Outlook does: a link only for an event that asked for Teams, with the
    two fields and nothing else."""
    fake = FakeMicrosoft()
    async with fake.client() as client:
        tokens = await signed_in(fake, client)
        made = await create_once(client, tokens.access, replace(new_event(), teams=True))
        assert (made.online, made.join_url) == (True, f"{TEAMS_LINK}{made.id}")
        plain = await create_once(client, tokens.access, new_event("booking-2"))
        assert (plain.online, plain.join_url) == (False, None)
        # Every read of the calendar has it too, so a booking that is looked for finds its link.
        found = await client.events(tokens.access, START, END)
        assert [event.join_url for event in found] == [made.join_url, None]
        # A move that asks for Teams gives the plain one a link. Asked again, it is the same one.
        for _ in range(2):
            moved = await client.move_event(
                tokens.access, plain.id, START, END, "Microsoft Teams", teams=True
            )
            assert moved.join_url == f"{TEAMS_LINK}{plain.id}"
        # A link that isn't a whole https address is never shown.
        for odd in ("http://teams.microsoft.com/l/1", "javascript:alert(1)", ""):
            fake.events[made.id].join_url = odd
            shown = await client.get_event(tokens.access, made.id)
            assert shown is not None and shown.join_url is None


async def test_a_link_and_an_invites_text_are_never_in_a_repr() -> None:
    fake = FakeMicrosoft()
    async with fake.client() as client:
        tokens = await signed_in(fake, client)
        new = replace(new_event(), teams=True, place="Zoom: https://zoom.us/j/1")
        made = await create_once(client, tokens.access, new)
    assert made.join_url is not None and made.join_url not in repr(made)
    assert "invite text" not in repr(new) and "zoom.us" not in repr(new)


@pytest.mark.parametrize(
    ("providers", "answer"),
    [
        ([TEAMS], True),
        (["skypeForBusiness", TEAMS], True),
        (["skypeForBusiness"], False),
        ([], False),
        (["unknown"], None),
        (None, None),  # Outlook left the list out
    ],
)
async def test_whether_an_account_can_make_teams_meetings(
    providers: list[str] | None, answer: bool | None
) -> None:
    fake = FakeMicrosoft()
    fake.providers = providers
    async with fake.client() as client:
        tokens = await signed_in(fake, client)
        assert await client.makes_teams(tokens.access) is answer
        assert fake.count("GET /v1.0/me/calendar") == 1


async def test_the_second_look_for_a_link_never_raises() -> None:
    """The meeting is made whatever this look does."""
    fake = FakeMicrosoft()
    fake.links = "later"
    async with fake.client() as client:
        tokens = await signed_in(fake, client)
        made = await create_once(client, tokens.access, replace(new_event(), teams=True))
        assert made.join_url is None
        for how in (("timeout",) * 3, ("403",), ("401",), ("500",) * 3):
            fake.fail("get", *how)
            assert await read_link(client, tokens.access, made) == made
            fake.failures.clear()
        assert (await read_link(client, tokens.access, made)).join_url == f"{TEAMS_LINK}{made.id}"
        fake.events[made.id].cancelled = True  # gone from the calendar meanwhile
        assert await read_link(client, tokens.access, made) == made


async def test_a_move_that_may_have_landed_is_done_only_where_it_was_going() -> None:
    """ "Already done" is the times, the place the move sends and the platform it asks for. Else a
    meeting moved online at its own time would be taken for done."""
    fake = FakeMicrosoft()
    async with fake.client() as client:
        tokens = await signed_in(fake, client)
        event = await create_once(client, tokens.access, new_event())
        patch = f"PATCH /v1.0/me/events/{event.id}"

        async def again(place: str | None = None, teams: bool = False) -> int:
            """The same move once more, after one that may have landed. Says how many were sent."""
            before = fake.count(patch)
            await move_once(
                client, tokens.access, event.id, START, END, place, teams=teams, look_first=True
            )
            return fake.count(patch) - before

        assert await again() == 0  # the same times, and no place was asked for
        assert await again("Microsoft Teams", teams=True) == 1
        assert await again("Microsoft Teams", teams=True) == 0
        assert await again("1 Sample Street") == 1  # the same time, another place
        assert await again(" 1  Sample Street ") == 0  # Outlook tidies the spaces
        fake.events[event.id].place = "Microsoft Teams"
        fake.events[event.id].online = False
        assert await again("Microsoft Teams", teams=True) == 1  # the place alone isn't enough


def test_outlook_time_zone_names() -> None:
    assert zone_of("W. Australia Standard Time") == "Australia/Perth"
    assert zone_of("Australia/Brisbane") == "Australia/Brisbane"
    assert zone_of("Not a zone") == "Australia/Melbourne"
    assert zone_of(None) == microsoft.DEFAULT_ZONE
