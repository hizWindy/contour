"""The booking routes with the platform, the link and "What it's about" (PLAN-V41 T2-8): what the
card shows before Book it, what a booking answers, a page opened before the deploy, and who may see
a link. With the fake Microsoft and the fake HubSpot.

Every company, person, link and address here is made up.
"""

import logging
from datetime import timedelta
from typing import Any

import httpx
import pytest

from apps.calendar.booking import INVITE_LINE
from tests.calendar.microsoft_fake import TEAMS_LINK
from tests.calendar.test_bookings_api import (
    ADDRESS,
    BOOKINGS,
    DRAFT,
    END,
    PAT,
    START,
    THURSDAY,
    TITLE,
    a_booking,
    booked,
    iso,
    rows,
    seed,
)
from tests.calendar.world import API, BOOK, Cal
from tests.core.test_hubspot_activities import COMPANY

pytestmark = pytest.mark.integration

ZOOM = "https://us02web.zoom.us/j/81234567890?pwd=made-up"
MEET = "https://meet.google.com/abc-defg-hij"
WEBEX = "https://webex.sample.example/meet/jo"  # a service that isn't one of the three
ABOUT = "The test fit for level 3.\nThey want to see two options."
# What a booking's answer and the card's draft say that they didn't before this step.
NEW_IN_A_BOOKING = {"online_with", "join_url", "link_missing", "about", "about_in_invite"}
NEW_IN_A_DRAFT = {"warnings", "teams_ok", "online_with", "join_url", "about", "about_in_invite"}


async def drafted(browser: httpx.AsyncClient, **body: Any) -> dict[str, Any]:
    answer = await browser.post(DRAFT, json={"contact_id": PAT, "starts_at": iso(START), **body})
    assert answer.status_code == 200, answer.text
    card: dict[str, Any] = answer.json()
    return card


def codes(found: list[dict[str, str]]) -> list[str]:
    return [one["code"] for one in found]


# --- The card, before Book it ---------------------------------------------------------------------


async def test_the_card_shows_the_platform_and_what_stops_it(cal: Cal) -> None:
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        asked = len(cal.fake.requests)
        # Online with nothing picked is Teams, and nothing is missing: Outlook makes the link.
        teams = await drafted(browser, place_kind="online")
        assert (teams["ready"], teams["online_with"], teams["join_url"]) == (True, "teams", None)
        assert (teams["teams_ok"], teams["warnings"], teams["problems"]) == (True, [], [])
        assert "Online, on Microsoft Teams" in teams["invite_text"]
        # A platform with no place means online ("on Teams", as somebody says it).
        said = await drafted(browser, online_with="teams")
        assert (said["ready"], said["place_kind"], said["place"]) == (True, "online", None)
        # Zoom and Google Meet need a link.
        none = await drafted(browser, place_kind="online", online_with="zoom")
        assert none["ready"] is False and codes(none["problems"]) == ["link_missing"]
        assert "Paste the Zoom link" in none["problems"][0]["words"]
        bad = await drafted(
            browser, place_kind="online", online_with="meet", join_url="http://meet.google.com/a"
        )
        assert bad["ready"] is False and codes(bad["problems"]) == ["link_unreadable"]
        zoom = await drafted(browser, place_kind="online", online_with="zoom", join_url=f" {ZOOM} ")
        assert (zoom["ready"], zoom["join_url"], zoom["warnings"]) == (True, ZOOM, [])
        assert f"Online, on Zoom: {ZOOM}" in zoom["invite_text"]
        # A link on another site is a quiet line, and it can still be booked.
        other = await drafted(browser, place_kind="online", online_with="zoom", join_url=MEET)
        assert other["ready"] is True and codes(other["warnings"]) == ["link_not_its_own"]
        # An office has no platform, whatever was picked before.
        office = await drafted(browser, place_kind="their_office", online_with="zoom")
        assert (office["ready"], office["online_with"], office["place"]) == (True, None, ADDRESS)
    assert len(cal.fake.requests) == asked  # the card never asks Outlook
    assert await rows(cal) == []


async def test_the_card_says_before_booking_that_teams_gives_no_link(cal: Cal) -> None:
    """Choice 23: the account can't make Teams meetings. The card knows from the connection, and
    the person can still book."""
    cal.fake.providers = []
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        card = await drafted(browser, place_kind="online", online_with="teams")
        assert (card["ready"], card["teams_ok"]) == (True, False)
        assert codes(card["warnings"]) == ["teams_not_allowed"]
        made = await booked(browser, place_kind="online", place=None, online_with="teams")
        assert (made["status"], made["join_url"], made["link_missing"]) == ("booked", None, True)
        # Zoom is no trouble for that account.
        zoom = await drafted(browser, place_kind="online", online_with="zoom", join_url=ZOOM)
        assert zoom["warnings"] == []


@pytest.mark.parametrize(
    "parts",
    [
        {"place_kind": "online", "online_with": "teams", "about": ABOUT},
        {"place_kind": "online", "online_with": "teams", "about": ABOUT, "about_in_invite": True},
        {
            "place_kind": "online",
            "online_with": "zoom",
            "join_url": ZOOM,
            "about": "The  test fit",
            "about_in_invite": True,
        },
        {"place_kind": "their_office", "place": ADDRESS, "about": "Call Jo on 0400 000 000"},
    ],
)
async def test_the_card_shows_the_invite_as_the_client_will_see_it(
    cal: Cal, parts: dict[str, Any]
) -> None:
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        card = await drafted(browser, **parts)
        made = await booked(browser, **({"place": None} | parts))
        [event] = cal.fake.live_events()
        assert card["invite_text"] == event.body, "the card and the client read the same words"
        for name in ("online_with", "about", "about_in_invite"):
            assert made[name] == card[name], name
        with_it = parts.get("about_in_invite", False)
        assert ("What it's about:" in event.body) is with_it
        assert card["about"] and ("0400" not in card["about"])
        left_out = ["contact_left_out"] if "0400" in parts["about"] else []
        assert codes(card["warnings"]) == left_out


async def test_the_card_for_a_move_starts_from_the_booking(cal: Cal) -> None:
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        made = await booked(
            browser, place_kind="online", place=None, about=ABOUT, about_in_invite=True
        )
        link = made["join_url"]
        assert link == f"{TEAMS_LINK}{cal.fake.live_events()[0].id}"

        async def card(**body: Any) -> dict[str, Any]:
            answer = await browser.post(DRAFT, json={"booking_id": made["id"], **body})
            assert answer.status_code == 200, answer.text
            shown: dict[str, Any] = answer.json()
            assert shown["ready"] is True, shown["problems"]
            # What it's about is the booking's own, and a move can't change it.
            assert (shown["about"], shown["about_in_invite"]) == (ABOUT, True)
            return shown

        as_it_is = await card(day="12 november")
        assert (as_it_is["place_kind"], as_it_is["online_with"]) == ("online", "teams")
        assert (as_it_is["join_url"], as_it_is["warnings"]) == (link, [])
        # To another platform: the card says that Outlook keeps the old link.
        zoom = await card(online_with="zoom", join_url=ZOOM)
        assert (zoom["place_kind"], zoom["online_with"], zoom["join_url"]) == (
            "online",
            "zoom",
            ZOOM,
        )
        assert codes(zoom["warnings"]) == ["link_kept"]
        # To their office: the card says that the link stays.
        office = await card(place_kind="their_office", about="Something else")
        assert (office["place"], office["online_with"], office["join_url"]) == (
            ADDRESS,
            "teams",
            link,
        )
        assert (
            codes(office["warnings"]) == ["link_kept"] and "Teams" in office["warnings"][0]["words"]
        )
        # A move on the card that named a platform books on it.
        moved = await browser.post(
            f"{BOOKINGS}/{made['id']}/move",
            json={
                "change_key": "move-key-0001",
                "starts_at": iso(THURSDAY),
                "ends_at": iso(THURSDAY + timedelta(hours=1)),
                "place_kind": "online",
                "online_with": "zoom",
                "join_url": ZOOM,
            },
        )
        assert moved.status_code == 200, moved.text
        now = moved.json()
        assert (now["online_with"], now["join_url"], now["about"]) == ("zoom", ZOOM, ABOUT)


async def test_the_card_has_a_call_on_another_service_as_it_was_typed(cal: Cal) -> None:
    """T2-11: "Other" with its link, for a new meeting and for a move. The page sends back what the
    card says, so that is how it is read again."""
    await cal.person()
    await seed(cal)
    typed = {"place_kind": "other", "place": WEBEX}
    parts = ("place_kind", "place", "online_with", "join_url")
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        card = await drafted(browser, **typed)
        assert card["ready"] is True, card["problems"]
        assert [card[part] for part in parts] == ["other", WEBEX, None, None]
        assert f"Online: {WEBEX}" in card["invite_text"]
        made = await booked(browser, **typed)
        assert [made[part] for part in parts] == ["online", None, None, WEBEX]

        async def move_card(**body: Any) -> dict[str, Any]:
            answer = await browser.post(DRAFT, json={"booking_id": made["id"], **body})
            assert answer.status_code == 200, answer.text
            shown: dict[str, Any] = answer.json()
            assert shown["ready"] is True, shown["problems"]
            return shown

        for shown in (await move_card(day="12 november"), await move_card(**typed)):
            assert [shown[part] for part in parts] == ["other", WEBEX, None, None]
            assert shown["warnings"] == []
        # Only the words in its box change, as the page asks it: a place of their own, not online.
        cafe = await move_card(place="The cafe at 2 Sample Lane")
        assert (cafe["place_kind"], cafe["place"]) == ("other", "The cafe at 2 Sample Lane")
        # A link that a move can't carry stops it, on the card and after it. Nothing changes.
        long = {"place_kind": "other", "place": f"{WEBEX}?token={'1' * 300}"}
        answer = await browser.post(DRAFT, json={"booking_id": made["id"], **long})
        assert codes(answer.json()["problems"]) == ["link_too_long"]
        times = {"starts_at": iso(THURSDAY), "ends_at": iso(THURSDAY + timedelta(hours=1))}
        refused = await browser.post(
            f"{BOOKINGS}/{made['id']}/move", json={"change_key": "move-key-0001", **times, **long}
        )
        assert (refused.status_code, refused.json()["code"]) == (422, "link_too_long")
        assert "https://" not in refused.text
        # Online is picked instead: Teams, and the card says what stays behind.
        teams = await move_card(place_kind="online")
        assert [teams[part] for part in parts] == ["online", None, "teams", None]
        assert [one["words"] for one in teams["warnings"]] == [
            "The invite's text still has the old meeting link."
        ]


# --- A page opened before the deploy --------------------------------------------------------------


async def test_a_page_opened_before_the_deploy_can_still_book_and_move(cal: Cal) -> None:
    """It sends none of the new parts and reads none of them. Online, it gets Teams."""
    await cal.person()
    await seed(cal)
    old = a_booking()
    assert not set(old) & (NEW_IN_A_BOOKING | {"online_with", "join_url"})
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        card = await drafted(browser, place_kind="their_office")
        assert set(card) >= NEW_IN_A_DRAFT and card["ready"] is True
        office = await booked(browser)
        assert (office["status"], office["place"], office["online_with"]) == (
            "booked",
            ADDRESS,
            None,
        )
        assert (office["about"], office["about_in_invite"]) == (None, False)
        assert set(office) >= NEW_IN_A_BOOKING
        again = await browser.post(BOOKINGS, json=old)  # a second click
        assert again.status_code in (200, 201) and again.json()["id"] == office["id"]
        next_day = {
            "starts_at": iso(START + timedelta(days=1)),
            "ends_at": iso(START + timedelta(days=1, hours=1)),
        }
        online = await booked(
            browser, send_key="card-key-0002", place_kind="online", place=None, **next_day
        )
        assert online["online_with"] == "teams" and online["join_url"]
        # Its move card sends the time alone, or the place the draft answered.
        for number, place in enumerate(({}, {"place_kind": "online", "place": None})):
            moved = await browser.post(
                f"{BOOKINGS}/{online['id']}/move",
                json={
                    "change_key": f"move-key-000{number}",
                    "starts_at": iso(THURSDAY),
                    "ends_at": iso(THURSDAY + timedelta(hours=1)),
                    **place,
                },
            )
            assert moved.status_code == 200, moved.text
            assert moved.json()["join_url"] == online["join_url"]
    assert cal.fake.invites_sent == 2


# --- What is refused, and how ---------------------------------------------------------------------


async def test_a_refused_link_is_told_in_plain_words_and_never_logged(
    cal: Cal, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    await cal.person()
    await seed(cal)
    online = {"place_kind": "online", "place": None}
    secret = "https://zoom.us/j/1?pwd=made-up-secret"
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        none = await browser.post(BOOKINGS, json=a_booking(**online, online_with="zoom"))
        assert (none.status_code, none.json()["code"]) == (422, "link_missing")
        assert none.headers["content-type"].startswith("application/problem+json")
        assert none.json()["detail"] == "Paste the Zoom link, or pick Microsoft Teams."
        bad = await browser.post(
            BOOKINGS, json=a_booking(**online, online_with="meet", join_url=f"{secret} x")
        )
        assert (bad.status_code, bad.json()["code"]) == (422, "link_unreadable")
        assert "made-up-secret" not in bad.text
        # A link with no platform, one far too long, or a platform we don't know: the form's fault.
        for parts in (
            {"join_url": secret},
            {"online_with": "zoom", "join_url": f"{secret}{'1' * 2_000}"},
            {"online_with": "webex"},
            {"about": "x" * 1_001},
        ):
            answer = await browser.post(BOOKINGS, json=a_booking(**online, **parts))
            assert answer.status_code == 422, parts
            assert "made-up-secret" not in answer.text
            assert (await browser.post(DRAFT, json=parts)).status_code == 422, parts
        assert await rows(cal) == [] and cal.fake.invites_sent == 0
        # One that is booked isn't logged either, nor is what it's about.
        made = await booked(
            browser, **online, online_with="zoom", join_url=secret, about="Two options"
        )
        await browser.get(f"{BOOKINGS}/{made['id']}/brief")
        await browser.post(f"{BOOKINGS}/{made['id']}/cancel", json={"change_key": "cancel-key-01"})
    said = "\n".join(f"{record.getMessage()} {record.__dict__}" for record in caplog.records)
    assert "made-up-secret" not in said and "Two options" not in said


# --- Who may see the link, and where it shows -----------------------------------------------------


async def test_a_link_is_only_for_the_person_who_booked(cal: Cal) -> None:
    await cal.person()
    await cal.person("kim", role="admin")
    await cal.person("sam", features=(BOOK,))
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        made = await booked(
            browser, place_kind="online", place=None, online_with="zoom", join_url=ZOOM
        )
        mine = (await browser.get(f"{BOOKINGS}/{made['id']}")).json()
        listed = (await browser.get(BOOKINGS)).json()["items"]
        assert mine["join_url"] == listed[0]["join_url"] == ZOOM
    for other in ("kim", "sam"):  # an Admin too
        async with cal.signed_in(other) as browser:
            found = await browser.get(f"{BOOKINGS}/{made['id']}")
            assert found.status_code == 404 and ZOOM not in found.text
            assert ZOOM not in (await browser.get(BOOKINGS)).text


async def test_the_brief_has_what_it_is_about_the_platform_and_the_link(cal: Cal) -> None:
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        made = await booked(
            browser,
            place_kind="online",
            place=None,
            online_with="meet",
            join_url=MEET,
            about=ABOUT,
        )
        found = (await browser.get(f"{BOOKINGS}/{made['id']}/brief")).json()
        meeting = found["booking"]
        assert (meeting["about"], meeting["online_with"], meeting["join_url"]) == (
            ABOUT,
            "meet",
            MEET,
        )
        # The one line, on Today's tile too: who, then what it's about.
        assert found["line"].startswith(
            "With Pat Sample. About: The test fit for level 3. They want to see two options."
        )
        assert MEET not in found["line"]
        # Nothing written: the line goes on as before.
        plain = await booked(
            browser,
            send_key="card-key-0002",
            starts_at=iso(THURSDAY),
            ends_at=iso(THURSDAY + timedelta(hours=1)),
        )
        other = (await browser.get(f"{BOOKINGS}/{plain['id']}/brief")).json()
        assert other["booking"]["about"] is None and "About:" not in other["line"]


async def test_the_week_names_the_platform_and_never_shows_a_pasted_link(cal: Cal) -> None:
    await cal.person()
    await seed(cal)
    cal.fake.add_event("Made in Outlook", START, END, place=f"Zoom: {ZOOM}")
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        for number, parts in enumerate(
            (
                {"online_with": "zoom", "join_url": ZOOM},
                {"online_with": "meet", "join_url": MEET, "place": "Code 1234"},
                {"online_with": "teams"},
                {"place_kind": "other", "place": WEBEX},
            )
        ):
            start = START + timedelta(hours=2 * number + 2)
            await booked(
                browser,
                send_key=f"card-key-00{number}0",
                starts_at=iso(start),
                ends_at=iso(start + timedelta(hours=1)),
                **({"place_kind": "online", "place": None} | parts),
            )
        week = (await browser.get(f"{API}/week", params={"start": "2026-11-09"})).json()
    places = {event["title"]: event["place"] for event in week["events"] if not event["booking_id"]}
    assert places == {"Made in Outlook": f"Zoom: {ZOOM}"}  # a person's own event is theirs
    assert [event["place"] for event in week["events"] if event["booking_id"]] == [
        "Zoom",
        "Google Meet, Code 1234",
        "Microsoft Teams",
        "Online",
    ]


async def test_the_old_invite_is_the_same_word_for_word(cal: Cal) -> None:
    """A booking at an office with none of the new parts reads exactly as it did."""
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        await booked(browser, company_id=COMPANY)
    [event] = cal.fake.live_events()
    assert event.body == f"{TITLE}\n\nAt your office: {ADDRESS}\n\n{INVITE_LINE}"
    assert (event.place, event.online) == (ADDRESS, False)
