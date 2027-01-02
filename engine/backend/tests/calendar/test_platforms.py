"""Where a meeting is and the platform it is online on (PLAN-V41 T2-8): the pure rules behind the
card, a booking and a move. No database and no network.

Every link, name and address here is made up.
"""

from typing import Any

import pytest

from apps.calendar.links import https_link
from apps.calendar.platforms import (
    PLACE_MAX,
    OnlineWith,
    PlaceKind,
    Where,
    about_text,
    as_typed,
    is_its_own,
    kind_said,
    place_text,
    tidy,
    warnings_for,
    where_for,
    where_it_is,
    where_text,
)
from apps.calendar.tables import ABOUT_MAX_CHARS, Booking

ZOOM = "https://us02web.zoom.us/j/81234567890?pwd=made-up"
MEET = "https://meet.google.com/abc-defg-hij"
TEAMS = "https://teams.microsoft.com/l/meetup-join/made-up-1"
WEBEX = "https://webex.sample.example/meet/jo"  # a service that isn't one of the three


def was(place_kind: str, **values: Any) -> Booking:
    """A booking as it is before it moves."""
    return Booking(place_kind=place_kind, **values)


# --- A link -----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("typed", "kept"),
    [
        (ZOOM, ZOOM),
        (f"  {MEET}\n", MEET),
        ("HTTPS://zoom.us/j/1", "https://zoom.us/j/1"),
        ("https://zoom.us:443/j/1", "https://zoom.us:443/j/1"),
        ("https://rooms.samplehealth.example/7#chat", "https://rooms.samplehealth.example/7#chat"),
    ],
)
def test_a_whole_https_link_is_kept(typed: str, kept: str) -> None:
    assert https_link(typed) == kept


@pytest.mark.parametrize(
    "typed",
    [
        None,
        "",
        "   ",
        "zoom.us/j/81234567890",  # no https://
        "http://zoom.us/j/81234567890",
        "ftp://zoom.us/j/1",
        "javascript:alert(1)",
        "data:text/html,hello",
        "https://",
        "https:///j/1",  # no site
        "https:zoom.us/j/1",
        "https://zoom.us/j/1 and the code is 1234",
        "https://zoom.us/j/1\nhttps://zoom.us/j/2",
        "https://zoom.us\t/j/1",
        "https://zoom.us@another.example/j/1",  # it opens another.example
        "https://jo:secret@zoom.us/j/1",
        "https://zoom.us\\@another.example/j/1",
        "https://zoom.us:port/j/1",
        "https://zoom.us:0/j/1",
        "https://zoom.us:99999/j/1",
        "https://[zoom.us/j/1",
        f"https://zoom.us/j/{'1' * 2_000}",
        "Meeting ID: 812 3456 7890",
    ],
)
def test_anything_else_is_no_link(typed: str | None) -> None:
    assert https_link(typed) is None


@pytest.mark.parametrize(
    ("platform", "link", "own"),
    [
        ("zoom", ZOOM, True),
        ("zoom", "https://zoom.us/j/1", True),
        ("zoom", "https://ZOOM.US/j/1", True),
        ("zoom", "https://sample.zoomgov.com/j/1", True),
        ("meet", MEET, True),
        ("zoom", MEET, False),
        ("meet", ZOOM, False),
        ("zoom", "https://zoom.us.another.example/j/1", False),
        ("zoom", "https://notzoom.us/j/1", False),
        ("zoom", "https://another.example/zoom.us/j/1", False),
        ("meet", "https://google.com/meet", False),
        ("zoom", "https://z\u043e\u043em.us/j/1", False),  # two letters from another alphabet
    ],
)
def test_whether_a_link_is_on_the_platforms_own_site(platform: str, link: str, own: bool) -> None:
    assert is_its_own(platform, link) is own


# --- Where it is --------------------------------------------------------------------------------


def test_an_online_meeting_that_names_no_platform_gets_teams() -> None:
    assert where_for("online", None, None, None) == Where("online", None, "teams")
    assert where_for("online", "  ", "teams", None) == Where("online", None, "teams")
    # Outlook makes the Teams link: one that was sent is never read.
    assert where_for("online", None, "teams", ZOOM) == Where("online", None, "teams")
    # A typed place says how to join it, so it stays as it was typed.
    assert where_for("online", "On our own call line", None, None) == Where(
        "online", "On our own call line"
    )


def test_an_office_reads_no_platform_and_no_link() -> None:
    for kind in ("their_office", "our_office", "other"):
        found = where_for(kind, " 1 Sample Street ", "zoom", "not a link")
        assert found == Where(kind, "1 Sample Street")
        assert found.problem is None and not found.wants_teams_link


def test_zoom_and_google_meet_need_their_link() -> None:
    assert where_for("online", None, "zoom", f" {ZOOM} ") == Where("online", None, "zoom", ZOOM)
    assert where_for("online", "Code 1234", "meet", MEET) == Where(
        "online", "Code 1234", "meet", MEET
    )
    missing = where_for("online", None, "zoom", "  ").problem
    assert missing is not None and missing.code == "link_missing"
    assert missing.words == "Paste the Zoom link, or pick Microsoft Teams."
    unreadable = where_for("online", None, "meet", "http://meet.google.com/abc").problem
    assert unreadable is not None and unreadable.code == "link_unreadable"
    assert "https://" in unreadable.words and "Google Meet" in unreadable.words


def test_a_call_on_another_service_is_online_with_its_own_link() -> None:
    """T2-11: one https link typed as the place, and nothing else. It names no platform, so Outlook
    is asked for no Teams link."""
    call = Where("online", None, None, WEBEX)
    assert where_for("other", f" {WEBEX} ", None, None) == call and not call.wants_teams_link
    assert where_for("other", "HTTPS://webex.sample.example/meet/jo", None, None) == call
    assert where_for("other", WEBEX, "zoom", ZOOM) == call  # no platform is read for "other"
    assert where_for("online", WEBEX, None, None) == call  # said as what it is held on
    # The card shows it as it was typed, and sends it back.
    assert as_typed(call) == Where("other", WEBEX)
    for other in (Where("online", None, "zoom", ZOOM), Where("online", "Webex"), Where("other")):
        assert as_typed(other) == other


@pytest.mark.parametrize(("link", "platform"), [(ZOOM, "zoom"), (MEET, "meet"), (TEAMS, None)])
def test_a_link_typed_as_the_place_is_on_its_own_platform(link: str, platform: Any) -> None:
    """As if Zoom or Google Meet was picked. Not Microsoft Teams: this one is the client's own, and
    Outlook would put its own in the invite."""
    assert where_for("other", link, None, None) == Where("online", None, platform, link)
    long = f"{ZOOM}{'1' * PLACE_MAX}"  # too long for Zoom's words beside it in Outlook's place
    assert where_for("other", long, None, None) == Where("online", None, None, long)


def test_a_move_takes_no_link_that_the_client_would_never_get() -> None:
    """A move sends the place, and never the invite's text, which has a new meeting's whole link."""
    long = f"{WEBEX}?token={'1' * PLACE_MAX}"
    assert where_for("other", long, None, None).problem is None
    refused = where_for("other", long, None, None, was=was("their_office"))
    assert refused.problem is not None and refused.problem.code == "link_too_long"
    assert "too long to send with a move" in refused.problem.words
    # Its invite has this one already.
    for now in (was("online", join_url=long), was("our_office", join_url=long)):
        assert where_for("other", long, None, None, was=now).problem is None


@pytest.mark.parametrize(
    "typed",
    [
        f"Webex {WEBEX}",  # words beside it: a place, as it was typed
        f"{WEBEX} and {MEET}",
        "webex.sample.example/meet/jo",
        "http://webex.sample.example/meet/jo",
        "https://jo@webex.sample.example/meet",  # it hides where it goes
    ],
)
def test_anything_more_or_less_than_one_link_stays_a_place(typed: str) -> None:
    assert where_for("other", typed, None, None) == Where("other", typed)


def test_a_link_at_an_office_stays_part_of_its_place() -> None:
    assert where_for("their_office", WEBEX, None, None) == Where("their_office", WEBEX)
    # A platform that was picked keeps its own link, whatever was typed beside it.
    assert where_for("online", WEBEX, "zoom", ZOOM) == Where("online", WEBEX, "zoom", ZOOM)


def test_a_meeting_moves_to_another_service_and_away_from_it() -> None:
    teams = was("online", online_with="teams", join_url=TEAMS)
    call = where_for("other", WEBEX, None, None, was=teams)
    assert call == Where("online", None, None, WEBEX)
    moving = was("online", join_url=WEBEX)
    assert where_it_is(moving) == call
    # At an office it keeps its link, as Zoom does. Online again, with nothing named, is Teams: the
    # card has Teams picked then.
    office = where_for("our_office", None, None, None, was=moving)
    assert office == Where("our_office", None, None, WEBEX) and as_typed(office) == office
    back = where_for("online", None, None, None, was=was("our_office", join_url=WEBEX))
    assert back == Where("online", None, "teams") and back.wants_teams_link


def test_a_link_has_to_fit_outlooks_place() -> None:
    """Outlook cuts a long place, and a link that is cut opens nothing."""
    start = "https://zoom.us/j/"
    fits = start + "1" * (PLACE_MAX - len("Zoom: ") - len(start))
    assert where_for("online", None, "zoom", fits).join_url == fits
    assert len(place_text("online", None, "zoom", fits) or "") == PLACE_MAX
    too_long = where_for("online", None, "zoom", fits + "1").problem
    assert too_long is not None and too_long.code == "link_unreadable"
    assert "too long" in too_long.words


def test_long_words_are_cut_from_the_place_and_never_the_link() -> None:
    """Outlook could refuse a place longer than it holds. The invite's text has the words whole."""
    typed = ("Ask for the meeting room on level 3. " * 12).strip()
    for platform, link in (("zoom", ZOOM), ("teams", None), (None, None)):
        kind = "online" if platform else "other"
        shown = place_text(kind, typed, platform, link) or ""
        assert len(shown) <= PLACE_MAX and shown.endswith("...")
        assert (link or "") in shown and "level 3" in shown
        assert typed in where_text(kind, typed, platform, link)
    assert place_text("their_office", "1 Sample Street") == "1 Sample Street"
    # A link too long for the place isn't cut: the place says "Online", and the invite has it whole.
    long = f"{WEBEX}?token={'1' * PLACE_MAX}"
    assert place_text("online", None, None, long) == "Online"
    assert where_text("online", None, None, long) == f"Online: {long}"


@pytest.mark.parametrize(
    ("kind", "platform", "said"),
    [
        (None, None, None),  # nobody said: a move leaves the meeting where it is
        (None, "zoom", "online"),
        ("online", "zoom", "online"),
        ("their_office", "zoom", "their_office"),
        ("other", None, "other"),
    ],
)
def test_a_platform_with_no_place_means_online(
    kind: PlaceKind | None, platform: OnlineWith | None, said: str | None
) -> None:
    assert kind_said(kind, platform) == said


def test_a_moved_meeting_keeps_its_platform_and_its_link() -> None:
    """Choice 24: Outlook can't take a link off a meeting, so it is still there."""
    teams = was("online", online_with="teams", join_url=TEAMS)
    office = where_for("their_office", "1 Sample Street", None, None, was=teams)
    assert office == Where("their_office", "1 Sample Street", "teams", TEAMS)
    assert not office.wants_teams_link
    # Back online, with the link it has: Outlook isn't asked for another.
    moved = was("their_office", place="1 Sample Street", online_with="teams", join_url=TEAMS)
    back = where_for("online", None, None, None, was=moved)
    assert back == Where("online", None, "teams", TEAMS) and not back.wants_teams_link
    # The same for a pasted one, with nothing pasted again. A new link takes its place.
    zoom = was("online", online_with="zoom", join_url=ZOOM)
    for platform in ("zoom", None):
        kept = where_for("online", None, platform, None, was=zoom)
        assert kept == Where("online", None, "zoom", ZOOM)
    # Words typed beside it don't take the platform away, on a page that names none.
    beside = where_for("online", "Code 1234", None, None, was=zoom)
    assert beside == Where("online", "Code 1234", "zoom", ZOOM)
    newer = "https://zoom.us/j/999"
    assert where_for("online", None, "zoom", newer, was=zoom).join_url == newer
    # Another platform starts with no link of its own.
    assert where_for("online", None, "teams", None, was=zoom).wants_teams_link
    changed = where_for("online", None, "meet", None, was=zoom).problem
    assert changed is not None and changed.code == "link_missing"


def test_an_office_meeting_moved_online_asks_for_a_teams_link() -> None:
    office = was("our_office")
    assert where_for("online", None, None, None, was=office).wants_teams_link
    assert where_it_is(office) == Where("our_office")
    # Booked online before the platforms: it has none, and only a move gives it one.
    old = was("online")
    assert not where_it_is(old).wants_teams_link
    assert where_for("online", None, None, None, was=old).wants_teams_link


# --- The words ------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("where", "place", "invite", "hubspot"),
    [
        (Where("online", None, "teams"), "Microsoft Teams", "Online, on Microsoft Teams", None),
        # Outlook puts a Teams link in the invite itself.
        (
            Where("online", None, "teams", TEAMS),
            "Microsoft Teams",
            "Online, on Microsoft Teams",
            None,
        ),
        (
            Where("online", None, "zoom", ZOOM),
            f"Zoom: {ZOOM}",
            f"Online, on Zoom: {ZOOM}",
            "Zoom",
        ),
        (
            Where("online", "Code 1234", "meet", MEET),
            f"Google Meet: {MEET}, Code 1234",
            f"Online, on Google Meet: {MEET}\nCode 1234",
            "Google Meet, Code 1234",
        ),
        (Where("online"), "Online", "Online", None),  # booked before the platforms
        (Where("online", None, None, WEBEX), f"Online: {WEBEX}", f"Online: {WEBEX}", "Online"),
        (
            Where("online", "On our own call line"),
            "On our own call line",
            "Online, On our own call line",
            None,
        ),
        (Where("online", "by phone"), "by phone", "Online, by phone", None),
        (
            Where("their_office", "1 Sample Street", "teams", TEAMS),  # moved there
            "1 Sample Street",
            "At your office: 1 Sample Street",
            None,
        ),
        (Where("our_office"), "Our office", "At our office", None),
        (Where("other"), None, "", None),
        (Where("other", "The cafe"), "The cafe", "The cafe", None),
    ],
)
def test_the_place_and_the_invites_line(
    where: Where, place: str | None, invite: str, hubspot: str | None
) -> None:
    """Outlook's place and the invite have a pasted link. HubSpot's copy, which everyone reads,
    never does."""
    link = where.join_url
    assert place_text(where.kind, where.place, where.online_with, link) == place
    assert where_text(where.kind, where.place, where.online_with, link) == invite
    shown = place_text(where.kind, where.place, where.online_with)
    assert shown == (hubspot or place) and "https://" not in (shown or "")
    assert "https://" not in where_text(where.kind, where.place, where.online_with)


# --- What it's about ------------------------------------------------------------------------------


def test_what_it_is_about_is_kept_tidy_and_with_no_contact_details() -> None:
    assert about_text(None) is None and about_text(" \n \n") is None
    assert about_text("  The   test fit \n\n  and the\tlease  ") == "The test fit\nand the lease"
    kept = about_text("Call Jo on 0400 000 000 or jo@northwind.example about the test fit")
    assert kept is not None and "0400" not in kept and "@" not in kept
    assert "about the test fit" in kept
    # A link to join stays: Webex isn't one of the platforms, so this is where its link goes.
    webex = "Join: https://sample.webex.com/join/91234567890"
    assert about_text(webex) == webex
    # What is left out is replaced by a word, which can make the text longer: it still fits.
    full = about_text(f"{'a@b.example ' * 200}".strip()[:ABOUT_MAX_CHARS])
    assert full is not None and len(full) <= ABOUT_MAX_CHARS
    assert tidy("  ") is None and tidy(" x ") == "x"


# --- What the card says ---------------------------------------------------------------------------


def codes(where: Where, **given: Any) -> list[str]:
    return [one.code for one in warnings_for(where, **({"teams_ok": True} | given))]


def test_the_card_says_when_an_account_cannot_make_a_teams_meeting() -> None:
    teams = Where("online", None, "teams")
    assert codes(teams, teams_ok=False) == ["teams_not_allowed"]
    assert codes(teams) == codes(teams, teams_ok=None) == []  # yes, or not known
    for other in (Where("online", None, "zoom", ZOOM), Where("their_office")):
        assert codes(other, teams_ok=False) == []
    # It has its link already, from before.
    assert codes(Where("online", None, "teams", TEAMS), teams_ok=False) == []


def test_the_card_says_when_a_link_is_on_another_site() -> None:
    [one] = warnings_for(Where("online", None, "zoom", MEET), teams_ok=True)
    assert one.code == "link_not_its_own" and "Zoom" in one.words and "still book" in one.words
    assert codes(Where("online", None, "zoom", ZOOM)) == []


def test_the_card_says_when_a_link_is_left_behind() -> None:
    teams = was("online", online_with="teams", join_url=TEAMS)
    zoom = was("online", online_with="zoom", join_url=ZOOM)
    office = where_for("their_office", None, None, None, was=teams)
    [kept] = warnings_for(office, teams_ok=True, was=teams)
    assert kept.code == "link_kept" and "Teams" in kept.words
    [text] = warnings_for(
        where_for("online", None, "teams", None, was=zoom), teams_ok=True, was=zoom
    )
    assert text.code == "link_kept" and "Zoom" in text.words
    call = was("online", join_url=WEBEX)
    [text] = warnings_for(
        where_for("our_office", None, None, None, was=call), teams_ok=True, was=call
    )
    assert text.words == "The invite's text still has the old meeting link."
    assert codes(where_for("other", WEBEX, None, None, was=call), was=call) == []  # the same one
    # The same link at another time says nothing. Nor does a meeting that had none.
    assert codes(where_it_is(teams), was=teams) == []
    none = was("online", online_with="teams")
    assert codes(where_for("our_office", None, None, None, was=none), was=none) == []


def test_the_card_says_when_contact_details_are_left_out() -> None:
    office = Where("their_office")
    assert codes(office, about="Ask Jo on 0400 000 000") == ["contact_left_out"]
    assert codes(office, about="Join: https://sample.webex.com/join/91234567890") == []
    assert codes(office, about="The test fit for 120 people") == codes(office, about=None) == []


def test_no_word_on_the_card_shows_a_setting_or_a_dash() -> None:
    every = [
        *warnings_for(Where("online", None, "teams"), teams_ok=False),
        *warnings_for(Where("online", None, "zoom", MEET), teams_ok=True, about="jo@a.example"),
    ]
    assert len(every) == 3
    for one in every:
        assert "_" not in one.words and "\u2014" not in one.words


def test_a_link_is_never_in_a_repr() -> None:
    """An error that prints what it holds never prints a link."""
    assert ZOOM not in repr(Where("online", None, "zoom", ZOOM))
