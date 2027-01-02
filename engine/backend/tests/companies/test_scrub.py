"""No contact details are stored or sent to Claude (AGENTS.md, Safety): `scrub` blanks every email
address and phone number. A date written with dashes, dots or slashes has 8 digits too, and is
kept (PLAN-V17 T2-5), so a lease date typed in a call note isn't lost. An email said out loud, or
typed half way, is blanked too (T2-9), and so is one written with "[dot]" or "(dot)" (PLAN-V29
T5-7). A link to join a meeting is blanked as well, but for words that people read again
(PLAN-V41 T3-9). No database, no network.
"""

import time
from collections.abc import Callable

import pytest

from apps.companies import meeting_form, note_store, script_notes
from apps.companies.facts import EMAIL_GONE, LINK_GONE, PHONE_GONE, scrub


@pytest.mark.parametrize(
    "date",
    [
        "31-03-2028",
        "31.03.2028",
        "2028-03-31",
        "1-3-2028",
        "2028.3.1",
        "31/03/2028",
        "2028/03/31",
        "1/3/2028",
    ],
)
def test_a_date_with_dashes_dots_or_slashes_is_kept(date: str) -> None:
    assert scrub(date) == date


@pytest.mark.parametrize(
    "number",
    [
        "0412 345 678",
        "+61 8 9000 0000",
        "(08) 9000-0000",
        "0412-345-678",
        "0412345678",
        "0412/345/678",
        "08/9000/0000",
        "13-31-2028",  # no month 31: not a date
        "31-03-1899",  # a year out of range: not a date
        "31-03.2028",  # two kinds of mark: not a date
        "31/03-2028",
        "13/31/2028",  # no month 31 either way round
    ],
)
def test_a_phone_number_is_still_blanked(number: str) -> None:
    assert scrub(number) == PHONE_GONE


def test_a_note_keeps_its_date_and_loses_its_number_and_email() -> None:
    note = "Lease ends 31-03-2028. Ring Jo on 0412 345 678 or email jo.sample@sample.example."
    assert scrub(note) == (f"Lease ends 31-03-2028. Ring Jo on {PHONE_GONE} or email {EMAIL_GONE}.")


def test_a_slashed_date_stays_and_a_slashed_number_goes() -> None:
    note = "Lease ends 31/03/2028 (or 2028/03/31 on their form). Ring 0412/345/678."
    assert scrub(note) == f"Lease ends 31/03/2028 (or 2028/03/31 on their form). Ring {PHONE_GONE}."


@pytest.mark.parametrize(
    ("said", "left"),
    [
        ("Email jo at sample dot com dot au.", f"Email {EMAIL_GONE}."),
        ("Email jo at sample.com.au today.", f"Email {EMAIL_GONE} today."),
        ("Write to jo dot sample at sample dot com", f"Write to {EMAIL_GONE}"),
        ("Jo AT Sample DOT com", EMAIL_GONE),
        ("jo (at) sample dot com", EMAIL_GONE),
        ("jo [at] sample.com", EMAIL_GONE),
        ("jo @ sample.com.au", EMAIL_GONE),
        ("jo@sample dot com", EMAIL_GONE),
        ("o'brien at sample.net.au", EMAIL_GONE),
    ],
)
def test_an_email_said_out_loud_or_half_typed_is_blanked(said: str, left: str) -> None:
    assert scrub(said) == left


@pytest.mark.parametrize(
    ("written", "left"),
    [
        ("jo [at] northwind [dot] com", EMAIL_GONE),
        ("jo (at) northwind (dot) com", EMAIL_GONE),
        ("Jo [AT] Northwind [DOT] Com", EMAIL_GONE),
        ("jo[at]northwind[dot]com", EMAIL_GONE),
        ("jo (at) northwind [dot] com.au", EMAIL_GONE),
        (
            "Reply to jo [dot] sample [at] northwind [dot] com [dot] au today.",
            f"Reply to {EMAIL_GONE} today.",
        ),
    ],
)
def test_an_email_written_with_bracketed_dots_is_blanked(written: str, left: str) -> None:
    """A written "[dot]" or "(dot)" counts like " dot ", as "[at]" and "(at)" count like " at "."""
    assert scrub(written) == left


@pytest.mark.parametrize(
    "words",
    [
        "Meeting at 10.30 on Tuesday.",
        "They are at level 3 of 120 Collins St.",
        "Call back at 9.30am, or at 4.30 pm.",
        "Spoke to Jo at Sample Logistics. She was at home.",
        "A lift at No.5 and a lease at 2.5 floors.",
        "The fitout was A$12,500,000 in 2019.",  # money: a comma is never a separator
        "Two options at 1,250 and 2,400 square metres.",
        # Brackets, and the word dot alone (PLAN-V29 T5-7)
        "Use dot points (not a wall of text) at the meeting.",
        "Ask [at] the front desk for the plans.",
        "We met at the office (dot points to follow).",
        "Sample Logistics (Perth) [draft] at level 3.",
        "A polka dot logo at 2.5 m wide, (dot) or [dot] on its own.",
    ],
)
def test_ordinary_words_with_at_dots_or_money_stay(words: str) -> None:
    assert scrub(words) == words


def test_a_number_beside_a_said_email_is_blanked_whole() -> None:
    # Numbers go before said emails, so no part of the number is left behind.
    assert scrub("Ring 0412 345 678 at sample.com") == f"Ring {PHONE_GONE} at sample.com"


def test_a_long_run_of_letters_is_quick() -> None:
    """Every repeat has an upper limit, so a note of 60,000 letters with no "@" or "at" takes a
    moment, not minutes, and can't hold up the backend. It took about 100 s before (T2-16)."""
    letters = "a" * 60_000
    started = time.perf_counter()
    assert scrub(letters) == letters
    assert scrub("jo." * 20_000) == "jo." * 20_000
    assert time.perf_counter() - started < 5


# --- Links to join a meeting (PLAN-V41 T3-9) ------------------------------------------------------

JOIN = "https://us02web.zoom.us/j/81234567890?pwd=abc"
# A mail program's own address around one, with who got the mail in it.
WRAPPED = (
    "https://mail.sample.example/?url=https%3A%2F%2Fteams.microsoft.com%2Fl%2Fmeetup-join%2F19"
    "&data=jo%40sample.example"
)


@pytest.mark.parametrize(
    ("typed", "left"),
    [
        (f"Join: {JOIN}. Then the plan.", f"Join: {LINK_GONE}. Then the plan."),
        ("https://teams.microsoft.com/l/meetup-join/19%3ameeting_A%40thread.v2/0?x=%7b", LINK_GONE),
        ("now<https://teams.live.com/meet/9412345678901?p=x> Level 3", f"now<{LINK_GONE}> Level 3"),
        ("(meet.google.com/abc-defg-hij)", f"({LINK_GONE})"),  # as people type it
        ("HTTPS://SAMPLE.WEBEX.COM/MEET/JO.SAMPLE!", f"{LINK_GONE}!"),
        (f"{JOIN}\nor {JOIN}", f"{LINK_GONE}\nor {LINK_GONE}"),
        ("Let's meet at zoom.us/j/1 then", f"Let's meet at {LINK_GONE} then"),  # not an email
        (f"Open {WRAPPED} today", f"Open {LINK_GONE} today"),
        ("https://teams.microsoft.com/l/chat?users=jo@sample.example&x=1", LINK_GONE),
    ],
)
def test_a_link_to_join_a_meeting_is_blanked(typed: str, left: str) -> None:
    assert scrub(typed) == left
    assert scrub(left) == left


@pytest.mark.parametrize(
    "words",
    [
        "See https://www.northwind.example/plans?floor=3.",
        "https://zoom.us.sample.example/j/1",  # another site, named like one
        "https://notzoom.us/j/1",
        "https://sample.example/zoom.us/j/1",
        "We use zoom.us, or https://zoom.us/ on a laptop.",  # no meeting in it
    ],
)
def test_any_other_web_address_stays(words: str) -> None:
    assert scrub(words) == scrub(words, keep_links=True) == words


def test_words_that_people_read_again_keep_the_whole_link() -> None:
    """Its digits too: a meeting's number isn't a phone number. Never an email address in it."""
    note = f"Join: {JOIN}. Ring 0412 345 678 or jo@sample.example."
    kept = scrub(note, keep_links=True)
    assert kept == f"Join: {JOIN}. Ring {PHONE_GONE} or {EMAIL_GONE}."
    assert scrub(kept, keep_links=True) == kept
    assert scrub(kept) == f"Join: {LINK_GONE}. Ring {PHONE_GONE} or {EMAIL_GONE}."
    chat = "https://teams.microsoft.com/l/chat?users=jo@sample.example"
    assert scrub(chat, keep_links=True) == f"https://teams.microsoft.com/l/chat?users={EMAIL_GONE}"


@pytest.mark.parametrize(
    "save", [note_store._card_text, meeting_form._rep_text, script_notes.clean]
)
def test_what_a_rep_types_on_a_card_a_pre_read_or_a_script_keeps_it(
    save: Callable[[str], str],
) -> None:
    """A style note goes to Claude with the next script, scrubbed again on its way."""
    assert save(f"Join:  {JOIN} at 10") == f"Join: {JOIN} at 10"


def test_a_page_of_links_is_quick() -> None:
    started = time.perf_counter()
    for piece in ("https://", "zoom.us/", "x.yz//", "x.yz/%2F%2Fzoom.", f"{JOIN} ", "//a."):
        scrub(piece * 10_000)
    assert time.perf_counter() - started < 5
