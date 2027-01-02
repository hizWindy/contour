"""Online meetings and "What it's about" (PLAN-V41 T2-8): a Teams link, no link, an account that
can't make one, a pasted link, a move each way, a move that was cut off, and the same booking sent
twice. With the fake Microsoft and the fake HubSpot.

Every company, person, link and address here is made up.
"""

import logging
from dataclasses import replace
from datetime import timedelta
from html import unescape
from typing import Any

import pytest
from sqlalchemy import select, update

from apps.calendar import booking, follow_up
from apps.calendar.booking import INVITE_LINE, BookingProblem, Context, MoveIn
from apps.calendar.booking_schemas import BookingFollowUpSend
from apps.calendar.bookings import booking_out
from apps.calendar.microsoft import MicrosoftRejected
from apps.calendar.tables import Booking, Connection
from tests.calendar.microsoft_fake import TEAMS_LINK
from tests.calendar.test_booking import END, LATER, START, body, days_on, ready
from tests.calendar.world import Cal
from tests.core.hubspot_fake import FakeHubSpot

pytestmark = pytest.mark.integration

ZOOM = "https://us02web.zoom.us/j/81234567890?pwd=made-up"
MEET = "https://meet.google.com/abc-defg-hij"
WEBEX = "https://webex.sample.example/meet/jo"  # a service that isn't one of the three
ABOUT = "The test fit for level 3.\nThey want to see two options."
CREATE = "POST /v1.0/me/events"


def online(**changes: Any) -> booking.BookIn:
    return body(**({"place_kind": "online", "place": None} | changes))


def to(place_kind: str | None = None, **changes: Any) -> MoveIn:
    values: dict[str, Any] = {
        "change_key": "move-key-0001",
        "starts_at": LATER,
        "ends_at": LATER + timedelta(hours=1),
        "place_kind": place_kind,
    }
    return MoveIn(**(values | changes))


async def saved(ctx: Context) -> list[Booking]:
    return list((await ctx.session.scalars(select(Booking).order_by(Booking.created_at))).all())


async def teams_ok(ctx: Context, answer: bool | None) -> None:
    """What Outlook said about this account, as the connection keeps it."""
    mine = update(Connection).where(Connection.user_id == ctx.user_id)
    await ctx.session.execute(mine.values(teams_ok=answer, teams_checked_at=ctx.now))
    await ctx.session.commit()


def in_hubspot(hubspot: FakeHubSpot) -> tuple[str, str]:
    """The place and the text of the one meeting in HubSpot."""
    [meeting] = hubspot.meetings.values()
    found = meeting.properties
    return str(found["hs_meeting_location"]), unescape(str(found["hs_meeting_body"]))


def words_of(caplog: pytest.LogCaptureFixture) -> str:
    """Everything written to the log, with each line's details."""
    return "\n".join(f"{record.getMessage()} {record.__dict__}" for record in caplog.records)


# --- Microsoft Teams ----------------------------------------------------------------------------


async def test_a_teams_meeting_gets_its_link_from_outlook(
    cal: Cal, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    async with ready(cal) as (ctx, hubspot, _, _):
        row = await booking.book(ctx, online(online_with="teams"))
        [event] = cal.fake.live_events()
        link = f"{TEAMS_LINK}{event.id}"
        assert (row.status, row.hubspot_state, row.error) == ("booked", "done", None)
        assert (row.online_with, row.join_url, row.place) == ("teams", link, None)
        assert (event.online, event.join_url, event.place) == (True, link, "Microsoft Teams")
        # Outlook puts the link in the invite itself: our text only says where.
        assert event.body == (
            f"Sample Logistics and Contour\n\nOnline, on Microsoft Teams\n\n{INVITE_LINE}"
        )
        # HubSpot reads the meeting as online, and never gets the link: everyone reads its copy.
        place, text = in_hubspot(hubspot)
        assert place == "Microsoft Teams" and "https://" not in text
        # It came with the event, so Outlook was asked once and nobody waited.
        assert cal.fake.count(CREATE) == 1
        assert cal.fake.count(f"GET /v1.0/me/events/{event.id}") == 0
        shown = booking_out(row)
        assert (shown.online_with, shown.join_url, shown.link_missing) == ("teams", link, False)
    assert "made-up-evt" not in words_of(caplog)


async def test_an_online_booking_that_names_no_platform_gets_teams(cal: Cal) -> None:
    """A page opened before the deploy, or the Strategy meeting's "A head start": neither sends a
    platform. The same booking again finds the first one, with the platform named or not."""
    async with ready(cal) as (ctx, _, _, _):
        cal.fake.fail("create", "timeout_after")
        cal.fake.fail("events", "timeout", "timeout", "timeout")
        unsure = await booking.book(ctx, online())
        assert (unsure.status, unsure.online_with, unsure.join_url) == ("sending", "teams", None)
        row = await booking.book(ctx, online(online_with="teams"))
        assert row.id == unsure.id and row.status == "booked"
        assert row.join_url == f"{TEAMS_LINK}{row.outlook_event_id}"
        assert (await booking.book(ctx, online())).id == row.id
        assert cal.fake.count(CREATE) == 1 and cal.fake.invites_sent == 1
        assert len(await saved(ctx)) == 1


async def test_a_link_that_comes_a_moment_later_is_read_once_more(cal: Cal) -> None:
    cal.fake.links = "later"
    async with ready(cal) as (ctx, _, _, _):
        row = await booking.book(ctx, online(online_with="teams"))
        [event] = cal.fake.live_events()
        assert row.join_url == f"{TEAMS_LINK}{event.id}"
        assert cal.fake.count(f"GET /v1.0/me/events/{event.id}") == 1
        # A move online gets its link the same way.
        office = await booking.book(ctx, body(send_key="card-key-0002", **days_on(1)))
        moved = await booking.move(ctx, office.id, to("online"))
        assert moved.join_url == f"{TEAMS_LINK}{office.outlook_event_id}"
        assert cal.fake.count(f"GET /v1.0/me/events/{office.outlook_event_id}") == 1


@pytest.mark.parametrize("how", [(), ("timeout", "timeout", "timeout"), ("403",)])
async def test_with_no_link_the_meeting_is_booked_and_says_so(
    cal: Cal, caplog: pytest.LogCaptureFixture, how: tuple[str, ...]
) -> None:
    """Choice 23: the booking still goes. The second look finding nothing, or failing, is no reason
    to lose a meeting that Outlook has."""
    caplog.set_level(logging.DEBUG)
    cal.fake.links = "never"
    cal.fake.fail("get", *how)
    async with ready(cal) as (ctx, hubspot, told, _):
        row = await booking.book(ctx, online(online_with="teams"))
        assert (row.status, row.hubspot_state, row.join_url) == ("booked", "done", None)
        assert len(hubspot.meetings) == 1 and len(told.meetings) == 1
        shown = booking_out(row)
        assert shown.link_missing is True and shown.join_url is None
        assert shown.outlook_link  # "Open in Outlook", where the person can add one
        assert cal.fake.count(CREATE) == 1 and cal.fake.invites_sent == 1
        # The link added in Outlook is found at the next move, even a move of the time alone.
        [event] = cal.fake.live_events()
        event.join_url = f"{TEAMS_LINK}added"
        moved = await booking.move(ctx, row.id, to())
        assert moved.join_url == f"{TEAMS_LINK}added" and not booking_out(moved).link_missing
    [line] = [one for one in caplog.records if one.getMessage() == "calendar_no_teams_link"]
    assert line.__dict__["booking_id"] == str(row.id)
    assert "Sample Logistics" not in str(line.__dict__)


async def test_an_account_that_cannot_make_teams_meetings_still_books(cal: Cal) -> None:
    """Outlook said so before: it isn't asked for a link, so it has nothing to refuse."""
    cal.fake.providers = []
    async with ready(cal) as (ctx, _, _, jo):
        mine = await ctx.session.get(Connection, jo.id)
        assert mine is not None and mine.teams_ok is False  # asked when Jo connected
        row = await booking.book(ctx, online(online_with="teams"))
        [event] = cal.fake.live_events()
        assert (row.status, row.join_url, event.online) == ("booked", None, False)
        assert event.place == "Microsoft Teams" and booking_out(row).link_missing is True
        assert cal.fake.count(f"GET /v1.0/me/events/{event.id}") == 0
        # Moved online, the same.
        office = await booking.book(ctx, body(send_key="card-key-0002", **days_on(1)))
        moved = await booking.move(ctx, office.id, to("online", online_with="teams"))
        assert (moved.status, moved.join_url) == ("moved", None)
        # Nobody knows yet (Outlook didn't say): it is asked, and gives none. Still booked.
        await teams_ok(ctx, None)
        third = await booking.book(ctx, online(send_key="card-key-0003", **days_on(3)))
        assert (third.status, third.join_url) == ("booked", None)
        assert cal.fake.count(f"GET /v1.0/me/events/{third.outlook_event_id}") == 1


# --- Zoom and Google Meet -------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("platform", "link", "name"), [("zoom", ZOOM, "Zoom"), ("meet", MEET, "Google Meet")]
)
async def test_a_pasted_link_goes_in_the_place_and_the_invite(
    cal: Cal, caplog: pytest.LogCaptureFixture, platform: str, link: str, name: str
) -> None:
    caplog.set_level(logging.DEBUG)
    async with ready(cal) as (ctx, hubspot, _, _):
        row = await booking.book(ctx, online(online_with=platform, join_url=f" {link} "))
        [event] = cal.fake.live_events()
        assert (row.online_with, row.join_url, row.place) == (platform, link, None)
        assert event.place == f"{name}: {link}"
        assert f"Online, on {name}: {link}" in event.body
        assert event.online is False  # Outlook makes no Teams link for it
        place, text = in_hubspot(hubspot)
        assert place == name and link not in text and f"Online, on {name}" in text
        assert booking_out(row).join_url == link and booking_out(row).link_missing is False
    assert link not in words_of(caplog)


@pytest.mark.parametrize(
    ("link", "code", "says"),
    [
        (None, "link_missing", "Paste the Zoom link"),
        ("  ", "link_missing", "Paste the Zoom link"),
        ("http://zoom.us/j/1", "link_unreadable", "starts with https://"),
        ("zoom.us/j/1", "link_unreadable", "starts with https://"),
        ("https://zoom.us@another.example/j/1", "link_unreadable", "starts with https://"),
        (f"https://zoom.us/j/{'1' * 300}", "link_unreadable", "too long"),
    ],
)
async def test_a_bad_link_books_nothing(cal: Cal, link: str | None, code: str, says: str) -> None:
    async with ready(cal) as (ctx, hubspot, told, _):
        asked = len(cal.fake.requests)
        with pytest.raises(BookingProblem) as refused:
            await booking.book(ctx, online(online_with="zoom", join_url=link))
        assert (refused.value.code, refused.value.status) == (code, 422)
        assert says in refused.value.detail
        assert await saved(ctx) == [] and len(cal.fake.requests) == asked
        assert not hubspot.meetings and not told.meetings
        # The same key books once the link is right.
        row = await booking.book(ctx, online(online_with="zoom", join_url=ZOOM))
        assert row.status == "booked" and row.join_url == ZOOM


async def test_a_bad_link_keeps_the_booking_outlook_refused(cal: Cal) -> None:
    """Other details take the place of a refused booking, but not details that can't be booked."""
    async with ready(cal) as (ctx, _, _, _):
        cal.fake.fail("create", "403")
        with pytest.raises(MicrosoftRejected):
            await booking.book(ctx, online(online_with="zoom", join_url=ZOOM))
        [failed] = await saved(ctx)
        with pytest.raises(BookingProblem):
            await booking.book(ctx, online(online_with="zoom", join_url="not a link"))
        assert [(row.id, row.status) for row in await saved(ctx)] == [(failed.id, "failed")]
        # A booking that is made says so, whatever the second send holds.
        row = await booking.book(ctx, online(online_with="zoom", join_url=ZOOM))
        assert (await booking.book(ctx, online(online_with="zoom", join_url="x"))).id == row.id


async def test_a_meeting_outlook_takes_only_without_teams_still_goes(cal: Cal) -> None:
    """The account lost Teams since Outlook last said it has it. Outlook refuses the meeting, so
    nothing was made: it is sent once more without Teams, and the client gets one invite."""
    async with ready(cal) as (ctx, hubspot, _, _):
        cal.fake.fail("create", "403")
        row = await booking.book(ctx, online(online_with="teams"))
        [event] = cal.fake.live_events()
        assert (row.status, row.error, row.hubspot_state) == ("booked", None, "done")
        assert (event.online, event.place, event.join_url) == (False, "Microsoft Teams", None)
        assert booking_out(row).link_missing is True and len(hubspot.meetings) == 1
        assert cal.fake.count(CREATE) == 2 and cal.fake.invites_sent == 1
        # A move online is the same. Cut off on the second send, it ends with one update.
        office = await booking.book(ctx, body(send_key="a-key-of-its-own", **days_on(1)))
        moving = cal.fake.events[office.outlook_event_id or ""]
        cal.fake.fail("move", "403", "timeout_after")
        cal.fake.fail("get", "timeout", "timeout", "timeout")
        unsure = await booking.move(ctx, office.id, to("online"))
        assert unsure.pending_change is not None and moving.place == "Microsoft Teams"
        sent = cal.fake.count(f"PATCH /v1.0/me/events/{moving.id}")
        cal.fake.fail("move", "403")  # the look finds no Teams meeting, so Teams is asked for again
        done = await booking.finish(ctx, office.id)
        assert (done.status, done.online_with, done.join_url) == ("moved", "teams", None)
        assert (moving.start, moving.online) == (LATER, False)
        assert cal.fake.count(f"PATCH /v1.0/me/events/{moving.id}") == sent + 1  # the refused one


async def test_a_meeting_outlook_refuses_either_way_is_refused(cal: Cal) -> None:
    async with ready(cal) as (ctx, _, _, _):
        cal.fake.fail("create", "403", "403")
        with pytest.raises(MicrosoftRejected):
            await booking.book(ctx, online(online_with="teams"))
        [failed] = await saved(ctx)
        assert (failed.status, cal.fake.count(CREATE), cal.fake.live_events()) == ("failed", 2, [])


# --- The same booking sent twice ------------------------------------------------------------------

NEW_PARTS: list[dict[str, Any]] = [
    {"online_with": "teams"},
    {"online_with": "meet", "join_url": MEET},
    {"online_with": "zoom", "join_url": f"{ZOOM}2"},
    {"about": "Something else"},
    {"about": None},
    {"about_in_invite": True},
]


@pytest.mark.parametrize("other", NEW_PARTS)
async def test_another_link_platform_or_word_is_another_meeting(
    cal: Cal, other: dict[str, Any]
) -> None:
    """The new parts are compared too: a send still on its way is never booked with the old ones."""
    first = {"online_with": "zoom", "join_url": ZOOM, "about": ABOUT}
    async with ready(cal) as (ctx, _, _, _):
        cal.fake.fail("create", "timeout_after")
        cal.fake.fail("events", "timeout", "timeout", "timeout")
        unsure = await booking.book(ctx, online(**first))
        assert unsure.status == "sending"
        changed = first | other
        if changed["online_with"] == "teams":
            changed["join_url"] = None
        with pytest.raises(BookingProblem) as refused:
            await booking.book(ctx, online(**changed))
        assert refused.value.code == "booking_unfinished"
        # The same again is the same meeting, however its words were spaced.
        same = first | {"about": f"  {ABOUT}  ", "join_url": f"{ZOOM}\n"}
        row = await booking.book(ctx, online(**same))
        assert (row.id, row.status) == (unsure.id, "booked")
        assert cal.fake.count(CREATE) == 1 and cal.fake.invites_sent == 1


async def test_a_booking_from_before_the_deploy_is_sent_again_as_it_was(cal: Cal) -> None:
    """A row saved before the platforms has none. The page that made it sends it again without
    one: it is the same meeting, and it goes as it was asked for, with no Teams link."""
    async with ready(cal) as (ctx, _, _, _):
        cal.fake.fail("create", "timeout")
        cal.fake.fail("events", "timeout", "timeout", "timeout")
        unsure = await booking.book(ctx, online())
        await ctx.session.execute(update(Booking).values(online_with=None))
        await ctx.session.commit()
        await ctx.session.refresh(unsure)
        row = await booking.book(ctx, online())
        [event] = cal.fake.live_events()
        assert (row.id, row.status, row.online_with) == (unsure.id, "booked", None)
        assert (event.place, event.online) == ("Online", False)
        assert booking_out(row).link_missing is False


# --- A call on another service (T2-11) ------------------------------------------------------------


async def test_a_call_on_another_service_keeps_its_link_for_the_booker(
    cal: Cal, caplog: pytest.LogCaptureFixture
) -> None:
    """One link typed as the place, and nothing else. Outlook and the client have it, HubSpot says
    "Online", and it is the booker's link to join."""
    caplog.set_level(logging.DEBUG)
    typed = body(place_kind="other", place=f" {WEBEX} ")
    async with ready(cal) as (ctx, hubspot, told, _):
        row = await booking.book(ctx, typed)
        assert (row.place_kind, row.online_with, row.place) == ("online", None, None)
        assert booking_out(row).join_url == WEBEX and booking_out(row).link_missing is False
        [event] = cal.fake.live_events()
        assert (event.place, event.online) == (f"Online: {WEBEX}", False)
        assert f"Online: {WEBEX}" in event.body
        place, text = in_hubspot(hubspot)
        assert place == "Online" and "Online" in text and "https://" not in text
        [meeting] = told.meetings
        assert (meeting.place_kind, meeting.place, meeting.online_with) == ("online", None, None)
        # The same card sent again, and a second card for the same meeting, are this one.
        assert (await booking.book(ctx, typed)).id == row.id
        second = typed.model_copy(update={"send_key": "card-key-0002"})
        with pytest.raises(BookingProblem) as refused:
            await booking.book(ctx, second)
        assert refused.value.code == "already_booked" and cal.fake.count(CREATE) == 1
    assert WEBEX not in words_of(caplog)


async def test_a_call_on_another_service_that_was_cut_off_is_the_same_meeting_again(
    cal: Cal,
) -> None:
    typed = body(place_kind="other", place=WEBEX)
    async with ready(cal) as (ctx, _, _, _):
        cal.fake.fail("create", "timeout_after")
        cal.fake.fail("events", "timeout", "timeout", "timeout")
        unsure = await booking.book(ctx, typed)
        assert unsure.status == "sending"
        row = await booking.book(ctx, typed)
        assert (row.id, row.status, row.join_url) == (unsure.id, "booked", WEBEX)
        assert cal.fake.count(CREATE) == 1 and cal.fake.invites_sent == 1


@pytest.mark.parametrize(
    ("place", "hubspots"),
    [(f"Webex: {WEBEX}", "Webex"), (f"The yard, map {WEBEX}", "The yard, map")],
)
async def test_hubspot_gets_the_words_beside_a_link_and_never_the_link(
    cal: Cal, place: str, hubspots: str
) -> None:
    async with ready(cal) as (ctx, hubspot, _, _):
        row = await booking.book(ctx, body(place_kind="other", place=place))
        assert (row.place_kind, row.place, row.join_url) == ("other", place, None)
        [event] = cal.fake.live_events()
        assert event.place == place and place in event.body  # the client has it as it was typed
        said, text = in_hubspot(hubspot)
        assert said == hubspots and hubspots in text and "https://" not in text
        note = follow_up.note_text(row, BookingFollowUpSend(notes="They liked it."))
        assert f"{hubspots})." in note and "https://" not in note
        # Moved there from somewhere else, the same.
        await booking.move(ctx, row.id, to("our_office"))
        await booking.move(ctx, row.id, to("other", change_key="move-key-0002", place=place))
        assert in_hubspot(hubspot)[0] == hubspots


async def test_a_link_to_join_in_what_its_about_is_for_the_invite_and_never_for_hubspot(
    cal: Cal,
) -> None:
    said = "The test fit. Join: https://sample.webex.com/meet/jo"
    async with ready(cal) as (ctx, hubspot, _, _):
        row = await booking.book(ctx, body(about=said, about_in_invite=True))
        [event] = cal.fake.live_events()
        assert row.about == said and said in event.body
        text = in_hubspot(hubspot)[1]
        assert "The test fit. Join: [link left out]" in text and "webex" not in text


async def test_a_meeting_moves_to_another_service_and_keeps_its_link(cal: Cal) -> None:
    async with ready(cal) as (ctx, hubspot, _, _):
        row = await booking.book(ctx, body())
        [event] = cal.fake.live_events()
        moved = await booking.move(ctx, row.id, to("other", place=WEBEX))
        assert (moved.place_kind, moved.place, moved.join_url) == ("online", None, WEBEX)
        assert (event.place, event.online) == (f"Online: {WEBEX}", False)
        assert in_hubspot(hubspot)[0] == "Online"
        # The time alone leaves it, and an office keeps it here for later, as it does for Zoom.
        later = await booking.move(ctx, row.id, to(change_key="move-key-0002"))
        assert (later.join_url, event.place) == (WEBEX, f"Online: {WEBEX}")
        office = await booking.move(ctx, row.id, to("our_office", change_key="move-key-0003"))
        assert (office.place_kind, office.join_url) == ("our_office", WEBEX)
        assert (event.place, in_hubspot(hubspot)[0]) == ("Our office", "Our office")


# --- What it's about ------------------------------------------------------------------------------


@pytest.mark.parametrize("in_invite", [False, True])
async def test_what_it_is_about_reaches_the_client_only_with_the_switch(
    cal: Cal, caplog: pytest.LogCaptureFixture, in_invite: bool
) -> None:
    caplog.set_level(logging.DEBUG)
    async with ready(cal) as (ctx, hubspot, _, _):
        row = await booking.book(ctx, body(about=ABOUT, about_in_invite=in_invite))
        assert (row.about, row.about_in_invite) == (ABOUT, in_invite)
        [event] = cal.fake.live_events()
        _, in_crm = in_hubspot(hubspot)
        for text in (event.body, in_crm):
            assert ("two options" in text) is in_invite, text
            assert ("What it's about" in text) is in_invite
        if in_invite:
            assert event.body == (
                "Sample Logistics and Contour\n\n"
                "At your office: Level 3, 1 Sample Street, Melbourne\n\n"
                f"What it's about:\n{ABOUT}\n\n{INVITE_LINE}"
            )
        assert "two options" not in event.subject and "two options" not in (event.place or "")
        shown = booking_out(row)
        assert (shown.about, shown.about_in_invite) == (ABOUT, in_invite)
        # A move never sends the text, so nothing more reaches the client.
        await booking.move(ctx, row.id, to("online", online_with="teams"))
        assert ("two options" in event.body) is in_invite
    assert "two options" not in words_of(caplog)


async def test_what_it_is_about_holds_no_contact_details(cal: Cal) -> None:
    async with ready(cal) as (ctx, _, _, _):
        typed = "Ask for Jo on 0400 000 000, or jo@northwind.example"
        row = await booking.book(ctx, body(about=typed, about_in_invite=True))
        [event] = cal.fake.live_events()
        for text in (row.about or "", event.body):
            assert "Ask for Jo" in text and "0400" not in text and "@" not in text
        # Nothing but spaces is nothing, and then the switch means nothing.
        spaces = {"about": " \n ", "about_in_invite": True}
        empty = await booking.book(ctx, body(send_key="card-key-0002", **spaces, **days_on(1)))
        assert (empty.about, empty.about_in_invite) == (None, False)


# --- A move ---------------------------------------------------------------------------------------


async def test_an_office_meeting_moves_online_and_back(cal: Cal) -> None:
    """Choice 24: moved online it gets a Teams link, and moved back to an office it keeps it."""
    async with ready(cal) as (ctx, hubspot, _, _):
        row = await booking.book(ctx, body())
        [event] = cal.fake.live_events()
        text = event.body
        link = f"{TEAMS_LINK}{event.id}"
        moved = await booking.move(ctx, row.id, to("online"))
        assert (moved.status, moved.place_kind, moved.place) == ("moved", "online", None)
        assert (moved.online_with, moved.join_url, moved.pending_change) == ("teams", link, None)
        assert (event.start, event.place, event.online) == (LATER, "Microsoft Teams", True)
        assert in_hubspot(hubspot)[0] == "Microsoft Teams"
        # Back to an office: the place changes, and the link stays, in Outlook and here.
        back = await booking.move(
            ctx, row.id, to("their_office", change_key="move-key-0002", place="1 Sample Street")
        )
        assert (back.place_kind, back.place) == ("their_office", "1 Sample Street")
        assert (back.online_with, back.join_url) == ("teams", link)
        assert (event.place, event.online, event.join_url) == ("1 Sample Street", True, link)
        assert booking_out(back).link_missing is False
        # Online once more: it has its link, so Outlook isn't asked for another.
        again = await booking.move(ctx, row.id, to("online", change_key="move-key-0003"))
        assert (again.online_with, again.join_url, event.join_url) == ("teams", link, link)
        assert event.body == text and cal.fake.invites_sent == 1  # the text was never sent again


async def test_a_meeting_moves_to_zoom_and_to_another_platform(cal: Cal) -> None:
    async with ready(cal) as (ctx, hubspot, _, _):
        row = await booking.book(ctx, body())
        [event] = cal.fake.live_events()
        text = event.body
        moved = await booking.move(ctx, row.id, to("online", online_with="zoom", join_url=ZOOM))
        assert (moved.online_with, moved.join_url) == ("zoom", ZOOM)
        assert (event.place, event.online, event.body) == (f"Zoom: {ZOOM}", False, text)
        assert in_hubspot(hubspot)[0] == "Zoom"
        # Only the time moves: the place, the platform and the link stay.
        later = await booking.move(ctx, row.id, to(change_key="move-key-0002"))
        assert (later.online_with, later.join_url, event.place) == ("zoom", ZOOM, f"Zoom: {ZOOM}")
        # To Teams: it gets its own link, and the pasted one goes from the place.
        teams = await booking.move(
            ctx, row.id, to("online", change_key="move-key-0003", online_with="teams")
        )
        assert (teams.online_with, teams.join_url) == ("teams", f"{TEAMS_LINK}{event.id}")
        assert (event.place, event.online) == ("Microsoft Teams", True)
        # And to Google Meet, whose link has to be pasted. Without it nothing changes.
        with pytest.raises(BookingProblem) as refused:
            await booking.move(
                ctx, row.id, to("online", change_key="move-key-0004", online_with="meet")
            )
        assert (refused.value.code, refused.value.status) == ("link_missing", 422)
        kept = await ctx.session.get(Booking, row.id)
        assert kept is not None and (kept.online_with, kept.pending_change) == ("teams", None)


async def test_a_platform_alone_means_online(cal: Cal) -> None:
    """Said with no place, as the card's draft reads it too: an office meeting goes online, and an
    online one changes its platform. Cut off, it ends the same way."""
    async with ready(cal) as (ctx, _, _, _):
        new = {"send_key": "a-key-of-its-own", "online_with": "teams"}
        made = booking.BookIn(**(body().model_dump(exclude={"place_kind", "place"}) | new))
        assert made.place_kind == "online"
        row = await booking.book(ctx, body())
        [event] = cal.fake.live_events()
        cal.fake.fail("move", "timeout")
        cal.fake.fail("get", "timeout", "timeout", "timeout")
        unsure = await booking.move(ctx, row.id, to(online_with="teams"))
        assert unsure.pending_change is not None and unsure.place_kind == "their_office"
        assert unsure.pending_change["place_kind"] == "online"
        done = await booking.finish(ctx, row.id)
        assert (done.place_kind, done.online_with) == ("online", "teams")
        assert (event.place, event.online) == ("Microsoft Teams", True)
        zoom = to(change_key="move-key-0002", online_with="zoom", join_url=ZOOM)
        moved = await booking.move(ctx, row.id, zoom)
        assert (moved.online_with, moved.join_url, event.place) == ("zoom", ZOOM, f"Zoom: {ZOOM}")


CUT_OFF = [("timeout",), ("timeout_after",)]  # Outlook never got it, or its answer never came


@pytest.mark.parametrize("how", CUT_OFF)
async def test_a_move_online_at_the_same_time_that_was_cut_off_is_finished(
    cal: Cal, how: tuple[str, ...]
) -> None:
    """The times don't change, so "already done" looks at the place and the platform too. Else the
    move would be taken for done, and the meeting would stay at the office with no link."""
    async with ready(cal) as (ctx, hubspot, _, _):
        row = await booking.book(ctx, body())
        [event] = cal.fake.live_events()
        cal.fake.fail("move", *how)
        cal.fake.fail("get", "timeout", "timeout", "timeout")
        same_time = to("online", starts_at=START, ends_at=END)
        unsure = await booking.move(ctx, row.id, same_time)
        assert (unsure.status, unsure.place_kind) == ("booked", "their_office")
        assert unsure.pending_change is not None
        assert unsure.pending_change["online_with"] == "teams"
        done = await booking.finish(ctx, row.id)
        assert (done.status, done.place_kind, done.online_with) == ("moved", "online", "teams")
        assert done.join_url == event.join_url == f"{TEAMS_LINK}{event.id}"
        assert (event.place, event.start) == ("Microsoft Teams", START)
        # Sent a second time only when Outlook never got the first one.
        sent = cal.fake.count(f"PATCH /v1.0/me/events/{event.id}")
        assert sent == (2 if how == ("timeout",) else 1)
        assert in_hubspot(hubspot)[0] == "Microsoft Teams"


@pytest.mark.parametrize("how", CUT_OFF)
async def test_a_cut_off_move_keeps_its_platform_and_its_link(
    cal: Cal, how: tuple[str, ...]
) -> None:
    async with ready(cal) as (ctx, _, _, _):
        row = await booking.book(ctx, online(online_with="teams"))
        cal.fake.fail("move", *how)
        cal.fake.fail("get", "timeout", "timeout", "timeout")
        unsure = await booking.move(
            ctx,
            row.id,
            to("online", starts_at=START, ends_at=END, online_with="meet", join_url=MEET),
        )
        assert unsure.online_with == "teams" and unsure.pending_change is not None
        assert unsure.pending_change["join_url"] == MEET
        done = await booking.finish(ctx, row.id)
        assert (done.status, done.online_with, done.join_url) == ("moved", "meet", MEET)
        [event] = cal.fake.live_events()
        assert event.place == f"Google Meet: {MEET}"


@pytest.mark.parametrize("how", CUT_OFF)
async def test_a_cut_off_move_to_another_service_or_away_from_it_is_finished(
    cal: Cal, how: tuple[str, ...]
) -> None:
    """ "Finish" asks for it again as it was typed: a link by itself names no platform, and one that
    an office keeps isn't sent at all."""
    same_time: dict[str, Any] = {"starts_at": START, "ends_at": END}
    async with ready(cal) as (ctx, _, _, _):
        row = await booking.book(ctx, body())
        [event] = cal.fake.live_events()
        for number, (asked, place) in enumerate(
            (
                ({"place_kind": "other", "place": WEBEX}, f"Online: {WEBEX}"),
                ({"place_kind": "our_office"}, "Our office"),
            )
        ):
            cal.fake.fail("move", *how)
            cal.fake.fail("get", "timeout", "timeout", "timeout")
            move = to(**same_time, **asked, change_key=f"move-key-000{number}")
            unsure = await booking.move(ctx, row.id, move)
            assert unsure.pending_change is not None
            done = await booking.finish(ctx, row.id)
            assert (done.status, done.pending_change, done.join_url) == ("moved", None, WEBEX)
            assert event.place == place


async def test_a_time_alone_never_touches_the_place(cal: Cal) -> None:
    """The person wrote another place in Outlook itself. A move of the time leaves it, and so does
    "Finish" when that move was cut off."""
    async with ready(cal) as (ctx, _, _, _):
        row = await booking.book(ctx, body())
        [event] = cal.fake.live_events()
        event.place = "The cafe downstairs"
        cal.fake.fail("move", "timeout")
        cal.fake.fail("get", "timeout", "timeout", "timeout")
        unsure = await booking.move(ctx, row.id, to())
        assert unsure.pending_change is not None and unsure.pending_change["place_kind"] is None
        done = await booking.finish(ctx, row.id)
        assert (done.status, event.start, event.place) == ("moved", LATER, "The cafe downstairs")


@pytest.mark.parametrize(
    ("was", "asked", "place", "platform"),
    [
        # The time alone, which the old code saved with the place the meeting had.
        ({"place_kind": "online", "place": None}, ("online", None), "Online", None),
        # An office meeting moved online, on a page that knew no platforms: it gets Teams.
        ({}, ("online", None), "Microsoft Teams", "teams"),
        ({}, ("our_office", None), "Our office", None),
    ],
)
async def test_a_move_cut_off_before_the_deploy_ends_as_it_was_asked(
    cal: Cal,
    was: dict[str, Any],
    asked: tuple[str, str | None],
    place: str,
    platform: str | None,
) -> None:
    async with ready(cal) as (ctx, _, _, _):
        row = await booking.book(ctx, body(**was))
        [event] = cal.fake.live_events()
        if was:  # as it was made then: online, with no platform and no link
            event.place, event.online, event.join_url = "Online", False, None
            row.online_with = row.join_url = None
        kind, typed = asked
        row.pending_change = {
            "key": "move-key-0001",
            "kind": "move",
            "starts_at": LATER.isoformat(),
            "ends_at": (LATER + timedelta(hours=1)).isoformat(),
            "place_kind": kind,
            "place": typed,
        }
        await ctx.session.commit()
        done = await booking.finish(ctx, row.id)
        assert (done.status, done.starts_at, done.place_kind) == ("moved", LATER, kind)
        assert (event.place, done.online_with) == (place, platform)


async def test_a_move_outlook_refuses_changes_nothing_here(cal: Cal) -> None:
    async with ready(cal) as (ctx, _, _, _):
        row = await booking.book(ctx, online(online_with="zoom", join_url=ZOOM))
        cal.fake.fail("move", "403", "403")  # with Teams, and without
        with pytest.raises(MicrosoftRejected):
            await booking.move(ctx, row.id, to("online", online_with="teams"))
        kept = await ctx.session.get(Booking, row.id)
        assert kept is not None and kept.pending_change is None
        assert (kept.status, kept.online_with, kept.join_url) == ("booked", "zoom", ZOOM)


def test_the_note_after_an_online_meeting_names_the_platform_and_not_its_link() -> None:
    """The note goes to HubSpot, which everyone reads."""
    row = Booking(
        title="Northwind and Contour",
        starts_at=START,
        time_zone="Australia/Melbourne",
        place_kind="online",
        online_with="zoom",
        join_url=ZOOM,
    )
    note = follow_up.note_text(row, BookingFollowUpSend(notes="They liked the second option."))
    assert note == (
        "Meeting held: Northwind and Contour (Tue 10 Nov, 10:00 am, Zoom).\n"
        "They liked the second option."
    )


async def test_the_pause_before_the_second_look_is_short(cal: Cal) -> None:
    """Only a meeting with no link waits, once, for one second."""
    async with ready(cal) as (ctx, _, _, _):
        waited: list[float] = []

        async def pause(seconds: float) -> None:
            waited.append(seconds)

        quick = replace(ctx, pause=pause, hubspot=None)
        await booking.book(quick, online())
        assert waited == []
        cal.fake.links = "never"
        await booking.book(quick, online(send_key="card-key-0002", **days_on(1)))
        assert waited == [booking.LINK_WAIT_SECONDS] and booking.LINK_WAIT_SECONDS <= 1
