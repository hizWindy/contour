"""PLAN-V35 T5-1: what the AI helpers share (core/ai_notes.py).

The number check (choice 32): a sentence with a number that isn't a fact is thrown out, one bad
sentence never takes a good one, and when in doubt the sentence goes. Each edge has its own case
below. The gate (choice 38): a helper that is switched off, at its own cap for the day, or past
the daily limit is refused before any request starts.
"""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any, cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from core import ai_notes, work
from core.ai_notes import (
    DAILY_LIMIT_WORDS,
    HELPERS,
    Facts,
    cents_words,
    check_lines,
    check_text,
    day_words,
    may_ask,
    money_words,
    sentences,
    strip_contacts,
)
from core.claude.daily import JOBS_SHARE_WORDS
from core.config import EDITABLE_KEYS, Settings
from core.runs.estimate import jobs_left
from core.searches.models import SearchLog

FRIDAY = date(2026, 12, 11)
FACTS = Facts.of(
    "12 calls",
    "2 of 4 first meetings booked",
    "0 pre-reads sent",
    "A$1,200,000 open",
    "the deal with Northwind is worth A$27.40 a seat",
    "up 40% on last week",
    "3 deals moved",
    "a call at 9:00 am",
    "the change was -4",
    "1.5 days a deal",
    days=[FRIDAY],
    names=["Studio 54 Pty Ltd", "Northwind"],
)


def kept(text: str, facts: Facts = FACTS) -> bool:
    """Whether this one sentence comes through the check."""
    checked = check_lines([text], facts)
    return checked.lines == (text,) and checked.dropped == 0


# --- What passes ---------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "sentence",
    [
        "You made 12 calls.",
        "You booked 2 of 4 first meetings.",  # "2 of 4": both are facts
        "You booked 3 of 4 first meetings.",  # each is a fact: the check is on numbers, not pairs
        "No pre-reads went out: 0 this week.",  # "0" is a number like any other
        "The open deals come to A$1,200,000.",
        "The open deals come to A$1.2M.",  # one amount, however it is written
        "The open deals come to $1.2 million.",  # a bare "$" passes any currency
        "The open deals come to AUD 1,200,000.",
        "A seat is A$27.40.",  # cents
        "Calls are up 40%.",
        "Calls are up 40 percent.",
        "Calls are up 40 per cent.",
        "Friday 11 December was your busiest day.",  # the day and its weekday
        "Your busiest day was 11 December.",
        "Your busiest day was Dec 11.",
        "Your busiest day was December 11th.",
        "Your busiest day was 11/12.",  # day first, as in Australia
        "Your busiest day was 11/12/2026.",
        "Your busiest day was 2026-12-11.",
        "Your busiest day was Fri 11 Dec 2026.",
        "It was a strong week in December 2026.",  # the month and year of a day we gave
        "It was a strong year, 2026.",  # the year of a day we gave
        "Call Northwind on the 11th.",  # "11th" is the day of a date we gave
        "Call back at 9:00 am.",
        "Call back at 9am.",
        "Three deals moved.",  # a number word up to twelve
        "Twelve calls is a good week.",
        "Between 2 and 4 meetings is the range.",
        "Expect 2 to 4 meetings.",  # a range: both ends are facts
        "Expect 2-4 meetings.",  # a dash between two numbers is a range, not a minus
        "The change was -4.",  # a negative, given as a negative
        "It takes 1.5 days a deal.",  # a decimal
        "Studio 54 Pty Ltd called back.",  # a number inside a company's name
        "Follow up with {company3} first.",  # a hidden name's label
        "Monday is a good day to call.",  # a weekday on its own is not a number
        "Your first meeting with Northwind went well.",  # "first" is a word
        "No one picked up.",  # "one" as a pronoun
        "This one is worth a call.",
        "A one-on-one would help.",
        "Nothing stands out this week.",
    ],
)
def test_a_sentence_whose_numbers_are_all_facts_stays(sentence: str) -> None:
    assert kept(sentence)


# --- What is thrown out --------------------------------------------------------------------------


@pytest.mark.parametrize(
    "sentence",
    [
        "You made 13 calls.",  # not a fact
        "You booked 2 of 5 first meetings.",  # one of the two isn't
        "The open deals come to A$1.3M.",
        "The open deals come to 1,200,000.",  # money given, a plain number written
        "You made A$12 in calls.",  # a plain number given, money written
        "The open deals come to US$1.2M.",  # another currency
        "The open deals come to A$1,200.",  # the separator matters: 1,200 is not 1,200,000
        "A seat is A$27.",  # the cents were cut
        "A seat is A$2,740.",  # cents read as dollars
        "Calls are up 40.",  # a percentage given, a plain number written
        "Calls are up 12%.",  # a plain number given, a percentage written
        "Calls are up 4%.",
        "Saturday 11 December was your busiest day.",  # the wrong weekday
        "Your busiest day was 12 December.",  # a day we didn't give
        "Your busiest day was 12/11.",  # day first: 12 November
        "Your busiest day was 11 December 2025.",  # a year we didn't give
        "It was a strong week in November 2026.",
        "It was a strong year, 2025.",
        "Call Northwind on the 5th.",
        "Call back at 10:00 am.",
        "Call back at 9:30.",
        "Five deals moved.",  # a number word that isn't a fact
        "One deal moved.",  # "one" as a count
        "Thirteen calls is a good week.",  # past twelve: can't be checked
        "Calls doubled.",
        "Half your calls were booked.",
        "You made a dozen calls.",
        "Hundreds of calls went out.",
        "Expect 2 to 5 meetings.",
        "Expect 2-5 meetings.",
        "The change was 4.5.",
        "The change was -12.",  # 12 is a fact, minus 12 isn't
        "It takes 1.6 days a deal.",
        "Studio 55 Pty Ltd called back.",  # not the name we gave
        "The meeting is on 31 February.",  # a date that can't be
    ],
)
def test_a_sentence_with_a_number_that_is_not_a_fact_is_thrown_out(sentence: str) -> None:
    checked = check_lines([sentence], FACTS)
    assert checked.lines == ()
    assert checked.dropped == 1


# --- A size in words (the review of Part 5) ------------------------------------------------------

# 12, 2, 4 and 3 are facts here, so each line below is refused for its size, not for a digit.
SIZES = Facts.of(
    "12 calls",
    "2 of 4 first meetings booked",
    "3 deals moved",
    "up 40% on last week",
    names=["Level 3 Fitouts"],
)


@pytest.mark.parametrize(
    "sentence",
    [
        "Calls went up threefold.",  # the five the review found
        "Calls rose by a third.",
        "A quarter of the leads met us.",
        "Calls were up 2x.",
        "A couple of deals moved.",
        "Calls rose twofold.",
        "Calls rose tenfold.",
        "Calls rose 3-fold.",
        "Calls rose 3 fold.",
        "Calls were up 3 x.",
        "Calls were x2 on last week.",
        "Meetings rose 2\u00d7 this week.",
        "You made three times as many calls.",
        "You made 2 times more calls.",
        "Calls were up a third.",
        "One third of calls were booked.",
        "One-third of calls were booked.",
        "Two thirds of the leads met us.",
        "Two-thirds of calls were booked.",
        "Three quarters of the calls were booked.",
        "3 quarters of the calls were booked.",
        "Calls fell by a quarter.",
        "A fifth of calls were booked.",
        "The top third of leads met us.",
        "Calls were up twelve percent.",  # a percentage with no digit
        "Calls were up twelve per cent.",
        "Calls kept halving.",
        "Calls halved.",
        "Calls were half of last week's.",
        "Calls doubled.",
        "You made twice the calls.",
        "Calls tripled.",
        "Calls trebled.",
        "A dozen calls went out.",
        "Several deals moved.",
        "A handful of deals moved.",
        "Twenty calls went out.",  # a number word past twelve
        "Five deals moved.",  # a number word that isn't a fact
    ],
)
def test_a_size_that_code_did_not_give_is_thrown_out_in_words_too(sentence: str) -> None:
    checked = check_lines([sentence], SIZES)
    assert checked.lines == ()
    assert checked.dropped == 1
    # ... and the helper then shows code's own line
    assert checked.or_code(["12 calls this week."]) == (("12 calls this week.",), True)


@pytest.mark.parametrize(
    "sentence",
    [
        "You made 12 calls and booked 2 first meetings.",
        "Three deals moved.",  # a number word that is a fact
        "You called 3 times.",  # a count, and 3 is a fact
        "One thing to do: call Level 3 Fitouts back.",  # 1 isn't a fact, but see below
        "Your first meeting went well.",
        "Call them a second time.",
        "You booked a third meeting with Level 3 Fitouts.",  # an ordinal, like "first"
        "It was the third call this week.",
        "A third party runs their tender.",
        "Level 3 Fitouts called back.",  # a number inside a name
        "Next quarter looks busy.",
        "This quarter is ahead of the last quarter.",
        "The scaffold goes up on Monday.",  # not "-fold" as a size
        "Bifold doors are in the quote.",
        "The story will unfold next week.",
        "Calls are up 40 percent.",  # the digit is a fact
        "Calls are up 40 per cent.",
        "A few follow-ups are due.",  # too common in honest lines to refuse (TBC)
        "Most calls went to voicemail.",
        "Many calls went to voicemail.",
    ],
)
def test_an_honest_line_still_passes_the_size_check(sentence: str) -> None:
    facts = SIZES.plus(Facts.of("1 thing to do")) if sentence.startswith("One thing") else SIZES
    assert kept(sentence, facts)


def test_the_size_check_takes_one_sentence_and_leaves_the_rest() -> None:
    checked = check_lines(["You made 12 calls. That is threefold. 3 deals moved."], SIZES)
    assert checked.lines == ("You made 12 calls. 3 deals moved.",)
    assert checked.dropped == 1


def test_a_size_word_in_what_code_said_is_not_a_doubt_about_code() -> None:
    """Code's own facts may hold such a word (a rep's note): only Claude's lines are refused."""
    facts = Facts.of("Jo said a couple of floors, 12 calls")
    assert kept("You made 12 calls.", facts)
    assert not kept("Jo wants a couple of floors.", facts)


def test_a_date_without_a_year_passes_only_with_the_right_weekday() -> None:
    facts = Facts.of(days=[FRIDAY])
    assert kept("Friday 11 December.", facts)
    assert kept("Fri, 11 Dec.", facts)
    assert not kept("Thursday 11 December.", facts)
    # A day said to Claude in words is the same fact
    said = Facts.of(f"Their last call was on {day_words(FRIDAY)}.")
    assert kept("Friday 11 December 2026 was the last call.", said)
    assert not kept("Thursday 10 December 2026 was the last call.", said)


def test_money_held_in_cents_is_said_in_dollars_first() -> None:
    assert cents_words(2740) == "A$27.40"
    assert cents_words(120_000_000) == "A$1,200,000"
    assert money_words(Decimal("1200000")) == "A$1,200,000"
    facts = Facts.of(cents_words(2740))
    assert kept("The seat costs A$27.40.", facts)
    assert not kept("The seat costs A$2,740.", facts)
    assert not kept("The seat costs 2740.", facts)


def test_a_small_m_after_a_plain_number_is_a_unit_and_not_a_million() -> None:
    facts = Facts.of("5m of glass", "A$5M")
    assert kept("The wall is 5m long.", facts)
    assert kept("The fit-out is A$5M.", facts)
    assert not kept("The fit-out is A$5.", facts)


# --- One bad sentence never takes a good one -----------------------------------------------------


def test_each_sentence_is_checked_on_its_own() -> None:
    checked = check_lines(
        ["You made 12 calls. That is 99 more than last week. Northwind is worth a call."],
        FACTS,
    )
    assert checked.lines == ("You made 12 calls. Northwind is worth a call.",)
    assert checked.dropped == 1


def test_each_line_is_checked_on_its_own_and_an_empty_line_is_gone() -> None:
    checked = check_lines(
        ["You made 12 calls.", "You made 77 calls.", "- 2 of 4 first meetings were booked."],
        FACTS,
    )
    assert checked.lines == ("You made 12 calls.", "2 of 4 first meetings were booked.")
    assert checked.dropped == 1
    assert not checked.empty


def test_with_nothing_left_the_caller_shows_codes_own_lines() -> None:
    checked = check_text("You made 77 calls.\nYou made 78 calls.", FACTS)
    assert checked.empty
    assert checked.dropped == 2
    assert checked.or_code(["12 calls this week."]) == (("12 calls this week.",), True)
    good = check_text("You made 12 calls.", FACTS)
    assert good.or_code(["12 calls this week."]) == (("You made 12 calls.",), False)


def test_a_short_form_or_an_initial_does_not_end_a_sentence() -> None:
    assert sentences("Studio 54 Pty. Ltd. called. Call them back.") == [
        "Studio 54 Pty. Ltd. called.",
        "Call them back.",
    ]
    assert sentences('She said "call me." Then she left.') == [
        'She said "call me."',
        "Then she left.",
    ]
    assert sentences("It is worth A$1.2M. Call now!") == ["It is worth A$1.2M.", "Call now!"]


def test_at_most_so_many_lines_are_kept_and_each_is_cut_to_its_limit() -> None:
    lines = ["You made 12 calls.", "Calls are up 40%.", "3 deals moved."]
    assert check_lines(lines, FACTS, most=2).lines == tuple(lines[:2])
    long = "Northwind is worth a call " + "and " * 200 + "soon."
    assert len(check_lines([long], FACTS).lines[0]) <= ai_notes.LINE_MAX


def test_a_list_mark_and_an_em_dash_are_tidied_away() -> None:
    checked = check_lines(["1. You made 12 calls — a good week.", "• 3 deals moved."], FACTS)
    assert checked.lines == ("You made 12 calls, a good week.", "3 deals moved.")


# --- No contact details --------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("line", "gone"),
    [
        ("Email jo.sample@northwind.example about the lease.", "jo.sample@northwind.example"),
        ("Email jo at northwind dot example about the lease.", "jo at northwind dot example"),
        ("Ring 0412 345 678 about the lease.", "0412 345 678"),
        ("Ring +61 3 9000 0000 about the lease.", "9000 0000"),
        ("Ring (03) 9000-0000 about the lease.", "9000-0000"),
    ],
)
def test_an_email_address_or_a_phone_number_is_cut_out_of_a_line(line: str, gone: str) -> None:
    assert gone not in strip_contacts(line)
    checked = check_lines([line], FACTS)
    assert checked.lines
    assert gone not in checked.lines[0]
    assert "@" not in checked.lines[0]
    assert "about the lease." in checked.lines[0]


def test_money_with_separators_and_a_date_are_not_taken_for_a_phone_number() -> None:
    assert strip_contacts("It is worth A$12,500,000 now.") == "It is worth A$12,500,000 now."
    assert strip_contacts("Meet on 11/12/2026 at 9:00.") == "Meet on 11/12/2026 at 9:00."


# --- Names ---------------------------------------------------------------------------------------


def test_a_number_in_a_name_is_never_a_fact_for_another_sentence() -> None:
    """ "Studio 54" doesn't make 54 a number Claude may claim."""
    assert kept("Studio 54 Pty Ltd is worth a call.")
    assert not kept("You made 54 calls.")


def test_the_same_text_and_facts_always_give_the_same_answer() -> None:
    lines = ["You made 12 calls. You made 13 calls.", "Calls are up 40%."]
    assert check_lines(lines, FACTS) == check_lines(lines, FACTS)


def test_facts_add_up() -> None:
    both = Facts.of("12 calls").plus(Facts.of("7 meetings", names=["Northwind"]))
    assert kept("12 calls and 7 meetings.", both)
    assert both.names == ("Northwind",)


# --- The settings --------------------------------------------------------------------------------


def plain(**values: Any) -> Settings:
    return Settings(_env_file=None, **values)


def test_every_helper_starts_off_with_a_cap_an_admin_can_change() -> None:
    settings = plain()
    assert set(HELPERS) == {
        "weekly_report",
        "first_calls",
        "what_changed",
        "ask_numbers",
        "leads_worked",
        "card_coding",  # PLAN-V35 T3-3: Finance's card code suggestions use the same gate
        # PLAN-V38 choice 43: the Strategy meeting's 10 AI tasks, each with its own switch and cap
        "strategy_drafts",
        "strategy_question",
        "strategy_notes",
        "strategy_win_plan",
        "strategy_honest",
        "strategy_news",
        "strategy_list_check",
        "strategy_handover",
        "strategy_head_start",
        "strategy_total",
        # PLAN-V41 choice 29: the seven of a rep's own week
        "week_summary",
        "promises",
        "thank_you",
        "day_plan",
        "weekly_fill",
        "team_summary",
        "call_tips",
    }
    for helper in HELPERS.values():
        assert getattr(settings, helper.switch) is False
        assert Decimal(0) < getattr(settings, helper.cap) <= settings.daily_cap_usd
        assert helper.switch in EDITABLE_KEYS
        assert helper.cap in EDITABLE_KEYS
        assert helper.steps


# --- The gate ------------------------------------------------------------------------------------

NOW = datetime(2026, 12, 7, 2, 0, tzinfo=UTC)  # 1 pm on Monday in Melbourne


class NoDatabase:
    """A session that fails the test if anything reads it."""

    def __getattr__(self, name: str) -> Any:
        raise AssertionError(f"the gate read the database ({name}) for a helper that is off")


async def test_a_helper_that_is_switched_off_is_refused_before_anything_is_read() -> None:
    for key, helper in HELPERS.items():
        gate = await may_ask(cast(AsyncSession, NoDatabase()), plain(), key, now=NOW)
        assert (gate.ok, gate.code, gate.left_usd) == (False, "off", Decimal(0))
        assert gate.words is not None
        assert "switched off" in gate.words
        assert helper.switch not in gate.words  # never a setting's name on screen
        assert "_" not in gate.words


def spent(step: str, cost: str, *, app: str = "companies", at: datetime = NOW) -> SearchLog:
    return SearchLog(
        app=app, step=step, model="claude-sonnet-5-5", cost_usd=Decimal(cost), answer_ok=True,
        created_at=at,
    )  # fmt: skip


@pytest.fixture
def fresh_daily_limit() -> Any:
    """The shared daily limit, made new for this test, so no other test's spend is remembered."""
    from core.claude.client import claude_holder

    claude_holder._daily = None
    yield claude_holder
    claude_holder._daily = None


@pytest.mark.integration
async def test_the_gate_opens_with_what_is_left_of_the_helpers_own_cap(
    session: AsyncSession, fresh_daily_limit: Any
) -> None:
    settings = plain(ai_weekly_report_enabled=True, ai_weekly_report_cap_usd="1")
    session.add_all(
        [
            spent("weekly_report", "0.30"),
            spent("first_calls", "0.40"),  # another helper's spend
            spent("weekly_report", "0.25", app="dashboards"),  # another project's step
            spent("weekly_report", "0.50", at=NOW - timedelta(hours=14)),  # before midnight
        ]
    )
    await session.flush()
    gate = await may_ask(session, settings, "weekly_report", now=NOW)
    assert (gate.ok, gate.code, gate.words) == (True, "ok", None)
    assert gate.left_usd == Decimal("0.70")


@pytest.mark.integration
async def test_a_helper_at_its_own_cap_for_the_day_is_refused(
    session: AsyncSession, fresh_daily_limit: Any
) -> None:
    settings = plain(
        ai_weekly_report_enabled=True,
        ai_weekly_report_cap_usd="0.50",
        ai_first_calls_enabled=True,
    )
    session.add_all([spent("weekly_report", "0.30"), spent("weekly_report", "0.20")])
    await session.flush()
    gate = await may_ask(session, settings, "weekly_report", now=NOW)
    assert (gate.ok, gate.code, gate.left_usd) == (False, "cap", Decimal(0))
    assert gate.words is not None
    assert "limit for today" in gate.words
    # Each helper has its own cap: another helper still goes
    assert (await may_ask(session, settings, "first_calls", now=NOW)).ok


@pytest.mark.integration
async def test_past_the_daily_limit_every_helper_is_refused(
    session: AsyncSession, fresh_daily_limit: Any
) -> None:
    settings = plain(ai_first_calls_enabled=True, daily_cap_usd="5", request_reserve_usd="0.80")
    # The daily limit counts the last 24 hours of every project's spend, by the database's clock
    session.add(spent("research", "4.50", app="lead_finder", at=datetime.now(UTC)))
    await session.flush()
    gate = await may_ask(session, settings, "first_calls", now=NOW)
    assert (gate.ok, gate.code, gate.words) == (False, "daily_limit", DAILY_LIMIT_WORDS)
    # With room for one request it opens. A helper with nobody waiting is a job: it may use 80%
    # of the limit (PLAN-V36 choice 4), US$5.60 of US$7, so US$1.10 is left.
    roomy = settings.model_copy(update={"daily_cap_usd": Decimal("7")})
    assert (await may_ask(session, roomy, "first_calls", now=NOW)).ok


@pytest.mark.integration
async def test_between_the_80_percent_line_and_the_limit_a_job_says_jobs_used_their_part(
    session: AsyncSession, fresh_daily_limit: Any
) -> None:
    """PLAN-V36 T1-5: US$4.20 of US$5 spent. A job may use US$4 and is refused, in words that say
    it is jobs' part; a person's own ask still has US$0.80."""
    settings = plain(ai_first_calls_enabled=True, daily_cap_usd="5", request_reserve_usd="0.80")
    session.add(spent("research", "4.20", app="lead_finder", at=datetime.now(UTC)))
    await session.flush()
    job = await may_ask(session, settings, "first_calls", now=NOW, lane="jobs")
    assert (job.ok, job.code, job.words) == (False, "daily_limit", JOBS_SHARE_WORDS)
    assert (await may_ask(session, settings, "first_calls", now=NOW, lane="people")).ok
    with work.doing(work.Work("jobs")):  # no lane given: the work's own
        assert (await may_ask(session, settings, "first_calls", now=NOW)).words == JOBS_SHARE_WORDS
    # The four morning jobs' estimates read the same part (`jobs_left`)
    room = await jobs_left(session, settings)
    assert (room.usd, room.words("used up")) == (Decimal(0), JOBS_SHARE_WORDS)
