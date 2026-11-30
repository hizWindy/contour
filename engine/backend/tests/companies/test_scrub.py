"""No contact details are stored or sent to Claude (AGENTS.md, Safety): `scrub` blanks every email
address and phone number. A date written with dashes, dots or slashes has 8 digits too, and is
kept (PLAN-V17 T2-5), so a lease date typed in a call note isn't lost. An email said out loud, or
typed half way, is blanked too (T2-9), and so is one written with "[dot]" or "(dot)" (PLAN-V29
T5-7). No database, no network.
"""

import time

import pytest

from apps.companies.facts import EMAIL_GONE, PHONE_GONE, scrub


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
