"""What the AI helpers share (PLAN-V35 T5-1, choices 31, 32 and 38): who may ask Claude now, and
the number check on what Claude wrote.

An AI helper is a small task whose text is **written ahead**: a job (or one click) asks Claude,
code checks the answer, and the checked text is saved. A page only reads the saved text, so no page
asks Claude when it opens. PLAN-V35's five: the weekly report, who to call today, what changed and
why, ask your numbers, and leads that worked. PLAN-V41's seven (`REP_HELPERS`): the week's summary,
what we promised, the thank-you email, Plan my day, the weekly report that fills itself in, the
team summary, and call tips. All are in `HELPERS`, with Card coding and the Strategy meeting's ten.

**The gate** (`may_ask`): every helper asks it before a request starts, so they all refuse the
same way, in the same words:

1. its switch (Admin, Settings, "AI helpers"; all start off);
2. its own cap for the day, counted from the request log since midnight in Melbourne;
3. the daily limit for all Claude spending (`core/claude/daily.py`), with room for one request:
   the part the work's lane may use, 80% for a job and its estimate, all of it for a person.

A refusal is not an error: the helper saves code's own text and says why in plain words. The
shared client still checks the daily limit when the request is sent.

**The number check** (`check_lines`, choice 32): every number in Claude's text must be one of the
facts it was given. A sentence with any other number is thrown out, and with nothing left the
caller shows code's line. It is pure code: the same text and facts always give the same answer.

- **Facts are said, then read back.** The caller builds `Facts.of(...)` from the same words it
  puts in the request ("12 calls", "A$1.2M", a rep's own note). The check reads the numbers out
  of those words and out of Claude's text with one reader, so both sides are compared as written.
  Money held in cents is said in dollars first (`cents_words`).
- **A number has a kind:** plain (12), money (A$1.2M) or a percentage (40%). A money fact doesn't
  pass a plain number, and the other way round. "A$1.2M", "A$1,200,000" and "$1.2 million" are
  one amount. A bare "$" passes any currency; "US$" never passes for "A$".
- **"2 of 4"** and a range ("3 to 5", "3-5") are two numbers: both must be facts. A dash between
  two numbers is a range, never a minus sign. "-5" on its own is minus five, and must be a fact
  as minus five.
- **Dates:** a day given as a fact passes, however it is written ("12 December", "Dec 12",
  "12/12", "2026-12-12"), with its weekday if the weekday is right. A day that wasn't given, a
  wrong weekday, or a year we didn't give is thrown out. A weekday or a month on its own is not a
  number. The year of a day we gave passes ("in 2026"). Slashes read day first, as in Australia.
- **Times** ("9:00 am") pass when given as a fact in the same words.
- **"1st", "22nd"** pass when the number is a fact or the day of a date we gave. "First",
  "second" and the like are words, not numbers ("first meeting" is Contour's own term).
- **Number words** zero and two to twelve are numbers: "three calls" needs the fact 3. "One" is a
  number too, but not as a pronoun ("no one", "the one", "this one", "one another", "one on
  one").
- **When in doubt the sentence goes:** a larger number in words (thirteen, twenty, a hundred), and
  "half", "twice", "double", "triple" and "dozen", can't be checked, so the sentence is thrown
  out.
- **A size in words is a number too** (the review of Part 5): code gives counts, never a ratio, so
  a sentence that states one is thrown out even when its digits are facts. That is "threefold" and
  "3-fold", "2x" and "x2", "three times as many", "a third", "a quarter", "two thirds" and "three
  quarters", "ten percent" (a percentage with no digit), and the loose counts "a couple", "several"
  and "a handful". "A third meeting", "a third party", "next quarter", "bifold" and "scaffold"
  are not sizes and stay. "A few", "many" and "most" stay as well (TBC): they are too common in
  honest lines.
- **A number inside a name** ("Studio 54 Pty Ltd") isn't a claim: the caller lists the names
  (`Facts.names`), and they are read as names. A hidden name's label, like `{company3}`, is
  skipped the same way.
- **One bad sentence never takes a good one with it:** each line is split into sentences, and
  each is checked on its own.
- **No contact details:** anything that looks like an email address or a phone number is cut out
  of every line before it is checked or kept.
"""

import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal, InvalidOperation
from typing import Final, Literal
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from core import work
from core.claude.client import claude_holder
from core.claude.daily import cap_for, share_words
from core.config import Settings
from core.searches.models import SearchLog
from core.work import Lane

MELBOURNE: Final = ZoneInfo("Australia/Melbourne")

# --- The helpers ---------------------------------------------------------------------------------

HelperKey = Literal[
    "weekly_report",
    "first_calls",
    "what_changed",
    "ask_numbers",
    "leads_worked",
    "card_coding",  # PLAN-V35 T3-3: not one of Part 5's five, but behind the same gate
    # PLAN-V38 choice 43: the Strategy meeting's ten AI tasks, each behind the same gate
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
    # PLAN-V41 choice 29: the seven of a rep's own week, each behind the same gate
    "week_summary",
    "promises",
    "thank_you",
    "day_plan",
    "weekly_fill",
    "team_summary",
    "call_tips",
]


@dataclass(frozen=True)
class Helper:
    """One AI helper: its switch, its day cap, and where its requests are in the request log."""

    key: HelperKey
    name: str  # in words, as a sentence starts: "The weekly report"
    switch: str  # the setting that turns it on
    cap: str  # the setting that holds its cap for one day, in US$
    app: str  # the project that sends its requests, in the request log
    steps: tuple[str, ...]  # its steps in the request log: the day cap adds these up


# The Strategy meeting's ten AI tasks (PLAN-V38 choice 43): (key, name, steps). Each has its own
# switch, all off, and its own cap for one day. Its steps in the request log are its key; task 3
# has three: a spoken note, the minutes' summary and a transcript.
STRATEGY_HELPERS: Final[tuple[tuple[HelperKey, str, tuple[str, ...]], ...]] = (
    ("strategy_drafts", "Status update drafts", ("strategy_drafts",)),
    ("strategy_question", "The question to ask", ("strategy_question",)),
    (
        "strategy_notes",
        "Meeting notes",
        ("strategy_notes", "strategy_minutes", "strategy_transcript"),
    ),
    ("strategy_win_plan", "The win plan", ("strategy_win_plan",)),
    ("strategy_honest", "Keep Actions honest", ("strategy_honest",)),
    ("strategy_news", "News that matters", ("strategy_news",)),
    ("strategy_list_check", "Keep the list right", ("strategy_list_check",)),
    ("strategy_handover", "The handover note", ("strategy_handover",)),
    ("strategy_head_start", "A head start", ("strategy_head_start",)),
    ("strategy_total", "The realistic total", ("strategy_total",)),
)

# The seven helpers of a rep's own week (PLAN-V41 choice 29): (key, name). All are Companies'.
# Each has its own switch, off to start, and its own cap for one day, and its one step in the
# request log is its key.
REP_HELPERS: Final[tuple[tuple[HelperKey, str], ...]] = (
    ("week_summary", "The week's summary"),  # on Calendar
    ("promises", "What we promised"),
    ("thank_you", "The thank-you email"),
    ("day_plan", "Plan my day"),
    ("weekly_fill", "The weekly report's daily fill"),  # Fills itself in
    ("team_summary", "The team summary"),
    ("call_tips", "Call tips"),
)

HELPERS: Final[Mapping[HelperKey, Helper]] = {
    "weekly_report": Helper(
        "weekly_report",
        "The weekly report",
        "ai_weekly_report_enabled",
        "ai_weekly_report_cap_usd",
        "companies",
        ("weekly_report",),
    ),
    "first_calls": Helper(
        "first_calls",
        "First calls",
        "ai_first_calls_enabled",
        "ai_first_calls_cap_usd",
        "companies",
        ("first_calls",),
    ),
    "what_changed": Helper(
        "what_changed",
        "What changed",
        "ai_what_changed_enabled",
        "ai_what_changed_cap_usd",
        "dashboards",
        ("what_changed",),
    ),
    "ask_numbers": Helper(
        "ask_numbers",
        "Ask your numbers",
        "ai_ask_numbers_enabled",
        "ai_ask_numbers_cap_usd",
        "dashboards",
        ("ask_numbers",),
    ),
    "leads_worked": Helper(
        "leads_worked",
        "Leads that worked",
        "ai_leads_worked_enabled",
        "ai_leads_worked_cap_usd",
        "dashboards",
        ("leads_worked",),
    ),
    # Finance's card code suggestions (PLAN-V35 choice 23). They aren't written ahead for a page
    # like the five above, but they ask this gate before every batch, so they refuse the same way.
    "card_coding": Helper(
        "card_coding",
        "Card coding",
        "ai_card_coding_enabled",
        "ai_card_coding_cap_usd",
        "finance",
        ("card_coding",),
    ),
    # The Strategy meeting's ten (PLAN-V38 choice 43), each with its own switch and cap.
    **{
        key: Helper(key, name, f"ai_{key}_enabled", f"ai_{key}_cap_usd", "strategy_meeting", steps)
        for key, name, steps in STRATEGY_HELPERS
    },
    # PLAN-V41's seven, each with its own switch and cap.
    **{
        key: Helper(key, name, f"ai_{key}_enabled", f"ai_{key}_cap_usd", "companies", (key,))
        for key, name in REP_HELPERS
    },
}

GateCode = Literal["ok", "off", "cap", "daily_limit"]


@dataclass(frozen=True)
class Gate:
    """Whether a helper may make a request now. `words` is for a person, and holds no setting's
    name. `left_usd` is what is left of the helper's own cap today: the most its request may
    cost."""

    ok: bool
    code: GateCode
    words: str | None
    left_usd: Decimal


def off_words(helper: Helper) -> str:
    return (
        f"{helper.name} isn't written by AI yet: it is switched off. An admin can switch it on "
        "in Admin, Settings."
    )


def cap_words(helper: Helper) -> str:
    return (
        f"{helper.name} has reached its AI limit for today. It starts again tomorrow. An admin "
        "can raise the limit in Admin, Settings."
    )


DAILY_LIMIT_WORDS: Final = (
    "Claude has reached today's limit for all of Contour. It starts again tomorrow. An admin can "
    "raise the limit."
)


def melbourne_day(moment: datetime) -> date:
    """The day it is in Melbourne then. A call at 8:50 am on 31 Dec is still 30 Dec in UTC."""
    return moment.astimezone(MELBOURNE).date()


def melbourne_midnight(now: datetime) -> datetime:
    local = now.astimezone(MELBOURNE)
    return local.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)


async def spent_today(session: AsyncSession, helper: Helper, now: datetime) -> Decimal:
    """What the helper's requests have cost since midnight in Melbourne, from the request log."""
    total = await session.scalar(
        select(func.coalesce(func.sum(SearchLog.cost_usd), 0)).where(
            SearchLog.app == helper.app,
            SearchLog.step.in_(helper.steps),
            SearchLog.created_at >= melbourne_midnight(now),
        )
    )
    return Decimal(total or 0)


async def daily_left(
    session: AsyncSession, settings: Settings, *, lane: Lane | None = None
) -> Decimal:
    """What is left of the daily limit for all Claude spending: the part of the cap the lane may
    use (80% for a job, all of it for a person's own ask, PLAN-V36 choice 4), less the last 24
    hours (the request log and what this backend hasn't logged yet) and the money held for
    requests running now. `lane`: None is the lane of the work that asks (`core.work`)."""
    daily = claude_holder.daily
    spent = await daily.spent_usd(session=session, fresh=True)
    chosen = lane or work.current().lane
    return cap_for(settings.daily_cap_usd, chosen) - spent - daily.held_usd


async def may_ask(
    session: AsyncSession,
    settings: Settings,
    key: HelperKey,
    *,
    now: datetime | None = None,
    lane: Lane | None = None,
) -> Gate:
    """May this helper make a Claude request now? Its switch, then its own cap for the day, then
    the lane's part of the daily limit (see the module text; `lane` as in `daily_left`). It asks
    Claude nothing and writes nothing."""
    helper = HELPERS[key]
    moment = now or datetime.now(UTC)
    zero = Decimal(0)
    if not getattr(settings, helper.switch):
        return Gate(False, "off", off_words(helper), zero)
    cap = Decimal(getattr(settings, helper.cap))
    left = cap - await spent_today(session, helper, moment)
    if left <= 0:
        return Gate(False, "cap", cap_words(helper), zero)
    chosen = lane or work.current().lane
    reserve = settings.request_reserve_usd
    if await daily_left(session, settings, lane=chosen) < reserve:
        # Between a job's 80% line and the whole limit, it says jobs have used their part.
        whole = chosen == "people" or await daily_left(session, settings, lane="people") < reserve
        return Gate(False, "daily_limit", DAILY_LIMIT_WORDS if whole else share_words(chosen), left)
    return Gate(True, "ok", None, left)


# --- Saying a fact -------------------------------------------------------------------------------


def money_words(amount: Decimal | int, currency: str = "A$") -> str:
    """Money as it is said to Claude: "A$1,200,000", or "A$27.40" with cents."""
    value = Decimal(amount)
    whole = value == value.to_integral_value()
    return f"{currency}{value:,.0f}" if whole else f"{currency}{value:,.2f}"


def cents_words(cents: int, currency: str = "A$") -> str:
    """Money kept in cents, said in dollars: 2740 is "A$27.40"."""
    return money_words(Decimal(cents) / 100, currency)


def day_words(day: date) -> str:
    """A day as it is said to Claude: "Friday 11 December 2026"."""
    return (
        f"{WEEKDAYS[day.weekday()].capitalize()} {day.day} {MONTH_NAMES[day.month - 1]} {day.year}"
    )


# --- Reading the numbers out of words ------------------------------------------------------------

NumberKind = Literal["plain", "money", "pct"]
ANY_CURRENCY: Final = "any"

WEEKDAYS: Final = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
MONTH_NAMES: Final = (
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
)
# A month as written: the full name, its first three letters, or "Sept". Capitalised only, so the
# verbs "may" and "march" are never read as months.
_MONTHS: Final[dict[str, int]] = {
    **{name: index for index, name in enumerate(MONTH_NAMES, start=1)},
    **{name[:3]: index for index, name in enumerate(MONTH_NAMES, start=1)},
    "Sept": 9,
}
_MONTH: Final = "(?P<month>" + "|".join(sorted(_MONTHS, key=len, reverse=True)) + r")\.?"
_WEEKDAY: Final = (
    r"(?:(?P<weekday>(?i:"
    + "|".join(f"{day}|{day[:3]}" for day in WEEKDAYS)
    + r"|tues|thur|thurs))\.?,?\s+)?"
)
_YEAR: Final = r"(?:,?\s+(?P<year>\d{4})(?!\d))?"
_ORDINAL_END: Final = r"(?:st|nd|rd|th)?"

_DAY_MONTH: Final = re.compile(
    rf"(?<![\w$.,]){_WEEKDAY}(?:the\s+)?(?P<day>\d{{1,2}}){_ORDINAL_END}(?:\s+of)?\s+{_MONTH}"
    rf"(?![a-z]){_YEAR}"
)
_MONTH_DAY: Final = re.compile(
    rf"(?<![\w$.,]){_WEEKDAY}{_MONTH}\s+(?:the\s+)?(?P<day>\d{{1,2}}){_ORDINAL_END}(?![\w.,]?\d)"
    rf"{_YEAR}"
)
_MONTH_YEAR: Final = re.compile(rf"(?<![\w$.,]){_MONTH}\s+(?P<year>\d{{4}})(?!\d)")
_ISO_DAY: Final = re.compile(
    rf"(?<![\w$.,/-]){_WEEKDAY}(?P<year>\d{{4}})-(?P<month>\d{{2}})-(?P<day>\d{{2}})(?![\w/-])"
)
_SLASH_DAY: Final = re.compile(
    rf"(?<![\w$.,/-]){_WEEKDAY}(?P<day>\d{{1,2}})/(?P<month>\d{{1,2}})"
    r"(?:/(?P<year>\d{4}|\d{2}))?(?![\w/])"
)
_TIME: Final = re.compile(
    r"(?<![\w$.,:])(?:(?P<hour>\d{1,2}):(?P<minute>\d{2})(?:\s?(?P<half>[ap])\.?m\.?)?"
    r"|(?P<hour_only>\d{1,2})\s?(?P<half_only>[ap])\.?m\.?)(?![\w:])",
    re.IGNORECASE,
)
_DIGIT_ORDINAL: Final = re.compile(
    r"(?<![\w$.,])(?P<n>\d{1,4})(?:st|nd|rd|th)(?!\w)", re.IGNORECASE
)
_NUMBER: Final = re.compile(
    r"(?P<minus>(?<![\w.,)\]}%$])[-\u2212])?"
    r"(?P<currency>AU\$|A\$|US\$|NZ\$|\$|(?<![A-Za-z])(?:AUD|USD|NZD)\s?)?"
    r"(?P<digits>\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)"
    r"(?P<size>\s?(?:million|thousand|billion|bn|mn)(?![A-Za-z])|[kKmMbB](?![\w²]))?"
    r"(?P<pct>\s?(?:%|percent(?![a-z])|per\s+cent(?![a-z])))?"
    r"(?P<dollars>\s?dollars?(?![a-z]))?",
    re.IGNORECASE,
)
_CURRENCIES: Final = {
    "A$": "aud",
    "AU$": "aud",
    "AUD": "aud",
    "US$": "usd",
    "USD": "usd",
    "NZ$": "nzd",
    "NZD": "nzd",
}
_SIZES: Final = {
    "k": 1_000,
    "thousand": 1_000,
    "m": 1_000_000,
    "mn": 1_000_000,
    "million": 1_000_000,
    "b": 1_000_000_000,
    "bn": 1_000_000_000,
    "billion": 1_000_000_000,
}
_WORD_NUMBERS: Final = {
    "zero": 0,
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
    "eleven": 11,
    "twelve": 12,
}
_NUMBER_WORD: Final = re.compile(
    r"(?<![\w'\u2019])(?P<word>" + "|".join(_WORD_NUMBERS) + r")(?![\w'\u2019])", re.IGNORECASE
)
# "One" as a pronoun, never a count: "no one", "the one", "this one", "one another", "one on one",
# "one by one".
_ONE_BEFORE: Final = re.compile(
    r"(?:\b(?:no|the|this|that|each|every|any|which|another|some)[\s-]+"
    r"|\bone[\s-]+(?:on|by)[\s-]+)$",
    re.IGNORECASE,
)
_ONE_AFTER: Final = re.compile(r"^(?:\s+another\b|[\s-]+(?:on|by)[\s-]+one\b)", re.IGNORECASE)
# Words that claim a number the check can't read: the sentence goes.
# "Percent" here is one no digit took ("ten percent"): `_NUMBER` has read "40 percent" already.
_DOUBT: Final = re.compile(
    r"(?<![\w'\u2019])(?:thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty"
    r"|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundreds?|thousands?|millions?|billions?"
    r"|dozens?|half|halves|halved|halving|twice|thrice|doubl(?:e|es|ed|ing)|tripl(?:e|es|ed|ing)"
    r"|trebl(?:e|es|ed|ing)|quadrupl(?:e|es|ed|ing)|quintupl(?:e|es|ed|ing)"
    r"|percent|per\s+cent)(?![\w'\u2019])",
    re.IGNORECASE,
)
# A size in words (the review of Part 5): a ratio or a loose count that code never gives, so the
# sentence goes even when its digits are facts ("Calls were up 2x" with the fact "2 meetings").
# Read before the digits are taken out, so "3-fold", "2x" and "3 quarters" are seen whole.
_COUNT: Final = r"(?:\d+(?:\.\d+)?|" + "|".join(_WORD_NUMBERS) + r")"
_PART: Final = "third|fourth|fifth|sixth|seventh|eighth|ninth|tenth"
# What "a third" may come before and still be an ordinal, like "first": "a third meeting".
_NTH_THING: Final = (
    r"(?:meetings?|calls?|deals?|party|parties|times?|leads?|visits?|options?|sites?|floors?"
    r"|person|people|contacts?|company|companies|quotes?|tasks?|rounds?|attempts?|follow-ups?"
    r"|tries|try|weeks?|days?|months?|years?|pre-reads?|tenders?|fit-outs?|fitouts?|offices?"
    r"|locations?|buildings?|stages?|steps?|things?|reasons?|signs?|notes?|emails?|messages?)"
)
_SIZE_WORDS: Final = re.compile(
    r"(?<![\w'\u2019])(?:"
    # "threefold", "3-fold", "manyfold". Not "scaffold", "bifold" or "unfold".
    r"(?:" + _COUNT + r"|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty"
    r"|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|many|several"
    r"|multi)[\s-]?fold"
    # "2x", "3 x", "x2"
    r"|\d+(?:\.\d+)?\s?[x\u00d7](?![A-Za-z])|[x\u00d7]\s?\d"
    # "three times as many", "2 times more"
    r"|(?:" + _COUNT + r"|many|several)\s+times\s+(?:as|more|higher|greater|bigger|larger"
    r"|faster|better|the|what|that|those)"
    # "two thirds", "three-fifths", "3 quarters", "quarters of"
    r"|(?:thirds|fourths|fifths|sixths|sevenths|eighths|ninths|tenths)"
    r"|" + _COUNT + r"[\s-]+quarters|quarters\s+of"
    # "a third", "one fifth", "by a quarter", "the top third": not "a third meeting"
    r"|(?:a|one|another)[\s-]+(?:" + _PART + r")(?![\w'\u2019])"
    r"(?![\s-]+" + _NTH_THING + r"(?!\w))"
    r"|(?:a|one|another)[\s-]+quarter"
    r"|(?:top|bottom)\s+(?:quarter|" + _PART + r")"
    # a loose count
    r"|couple|several|handful"
    r")(?![\w'\u2019])",
    re.IGNORECASE,
)
_LABEL: Final = re.compile(r"\{[A-Za-z_]+\d*\}")  # a hidden name's mark, like {company3}
_BLANK: Final = "\x00"

# An email address, typed. Every repeat has an upper limit, so a long text can't hold up the
# backend.
_EMAIL: Final = re.compile(r"[\w.+'-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,10}")
_SAID_EMAIL: Final = re.compile(
    r"[\w.+'-]{1,64}\s+(?:at|\[at\]|\(at\))\s+[\w-]{1,63}(?:\s+dot\s+[\w-]{1,63}){1,5}",
    re.IGNORECASE,
)
# A run of 8 or more digits with a phone's separators: "0412 345 678", "+61 8 9000 0000",
# "(08) 9000-0000". A comma is not a separator, so A$12,500,000 stays.
_PHONE: Final = re.compile(r"(?<![\w$.,])\+?\(?\d[\d\s()./-]{6,}\d(?![\w])")
_DATE_SHAPED: Final = re.compile(r"\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}/(?:\d{4}|\d{2})")
_LIST_MARK: Final = re.compile(r"^\s*(?:[-*•\u2013—]+|\(?\d{1,2}[.)])\s+")
# Where a sentence ends: after . ! or ? (and a closing quote or bracket), before a new sentence's
# capital, digit, quote, bracket, dollar sign or label. Not after a short form like "approx." or
# "Pty.", or an initial like "J.", whose next word isn't a new sentence.
_SENTENCE_END: Final = re.compile(
    r"(?<=[.!?])(?<!\bapprox\.)(?<!\be\.g\.)(?<!\bi\.e\.)(?<!\bvs\.)(?<!\bPty\.)(?<!\bLtd\.)"
    r"(?<!\bInc\.)(?<!\bCo\.)(?<!\bSt\.)(?<!\bMr\.)(?<!\bMs\.)(?<!\bMrs\.)(?<!\bDr\.)"
    r"(?<!\bNo\.)(?<!\bno\.)(?<!\b[A-Z]\.)"
    r"(?P<close>[\"'\u2019”)]*)\s+(?=[A-Z0-9{\"'\u2018“($])"
)
EM_DASH: Final = "—"
EN_DASH: Final = "\u2013"
LINE_MAX: Final = 400  # a kept line is cut to this many characters


@dataclass(frozen=True)
class Number:
    """A number as written: its kind, its currency when it is money, and its exact value."""

    kind: NumberKind
    value: Decimal
    currency: str | None = None  # "aud", "usd", "nzd", or `ANY_CURRENCY` for a bare "$"

    def same_as(self, fact: "Number") -> bool:
        if self.kind != fact.kind or self.value != fact.value:
            return False
        if self.kind != "money":
            return True
        return ANY_CURRENCY in (self.currency, fact.currency) or self.currency == fact.currency


@dataclass(frozen=True)
class Day:
    """A day as written: its month and day, its year and weekday (Monday is 0) when given."""

    month: int
    day: int
    year: int | None = None
    weekday: int | None = None

    def weekday_known(self) -> int | None:
        """Its weekday: the one written, else the calendar's when the year is known."""
        if self.weekday is not None:
            return self.weekday
        if self.year is None:
            return None
        try:
            return date(self.year, self.month, self.day).weekday()
        except ValueError:
            return None


@dataclass(frozen=True)
class Clock:
    """A time of day as written. `hour` is 0 to 23 when am or pm was written (`exact`), else the
    hour as written."""

    hour: int
    minute: int
    exact: bool

    def same_as(self, fact: "Clock") -> bool:
        if self.minute != fact.minute:
            return False
        if self.exact and fact.exact:
            return self.hour == fact.hour
        return self.hour % 12 == fact.hour % 12


@dataclass(frozen=True)
class Reading:
    """What one piece of text holds."""

    numbers: tuple[Number, ...] = ()
    days: tuple[Day, ...] = ()
    months: tuple[tuple[int, int], ...] = ()  # (month, year), like "December 2026"
    clocks: tuple[Clock, ...] = ()
    ordinals: tuple[int, ...] = ()  # "1st", "22nd"
    doubts: int = 0  # words that claim a number the check can't read, and dates that can't be


def _weekday_of(word: str | None) -> int | None:
    if not word:
        return None
    start = word.lower()[:3]
    return next(index for index, day in enumerate(WEEKDAYS) if day.startswith(start))


def _valid_day(month: int, day: int, year: int | None) -> bool:
    if not (1 <= month <= 12 and 1 <= day <= 31):
        return False
    try:
        date(year if year is not None else 2024, month, day)  # 2024: a leap year, so 29 Feb fits
    except ValueError:
        return False
    return True


def without_names(text: str, names: Iterable[str]) -> str:
    """`text` with each name, and each hidden name's label, blanked: whole words, any case, the
    longest name first, so a number inside a name is never read as a number."""
    for name in sorted({name.strip() for name in names if name.strip()}, key=len, reverse=True):
        text = re.sub(rf"(?<!\w){re.escape(name)}(?!\w)", _BLANK, text, flags=re.IGNORECASE)
    return _LABEL.sub(_BLANK, text)


def read(text: str, names: Iterable[str] = ()) -> Reading:
    """Every number, day and time in `text`, each read once, names left out."""
    left = without_names(text, names)
    days: list[Day] = []
    months: list[tuple[int, int]] = []
    clocks: list[Clock] = []
    ordinals: list[int] = []
    numbers: list[Number] = []
    doubts = 0

    def blank(found: re.Match[str]) -> str:
        return _BLANK * len(found.group(0))

    def take_day(found: re.Match[str]) -> str:
        nonlocal doubts
        parts = found.groupdict()
        raw_month = parts["month"]
        month = _MONTHS[raw_month] if raw_month in _MONTHS else int(raw_month)
        year = int(parts["year"]) if parts.get("year") else None
        if year is not None and year < 100:
            year += 2000
        day = int(parts["day"])
        if _valid_day(month, day, year):
            days.append(Day(month, day, year, _weekday_of(parts.get("weekday"))))
        else:
            doubts += 1  # a date that can't be: 31 February, 24/7
        return blank(found)

    def take_month(found: re.Match[str]) -> str:
        months.append((_MONTHS[found["month"]], int(found["year"])))
        return blank(found)

    def take_clock(found: re.Match[str]) -> str:
        nonlocal doubts
        hour = int(found["hour"] or found["hour_only"])
        minute = int(found["minute"] or 0)
        half = (found["half"] or found["half_only"] or "").lower()
        if hour > 23 or minute > 59 or (half and not 1 <= hour <= 12):
            doubts += 1
        elif half:
            clocks.append(Clock(hour % 12 + (12 if half == "p" else 0), minute, exact=True))
        else:
            clocks.append(Clock(hour, minute, exact=False))
        return blank(found)

    def take_ordinal(found: re.Match[str]) -> str:
        ordinals.append(int(found["n"]))
        return blank(found)

    def take_number(found: re.Match[str]) -> str:
        nonlocal doubts
        try:
            value = Decimal(found["digits"].replace(",", ""))
        except InvalidOperation:
            doubts += 1
            return blank(found)
        sign = (found["currency"] or "").strip().upper()
        size = (found["size"] or "").strip()
        # A small "m" or "b" straight after a plain number is a unit (5m of glass), not a million.
        if size in ("m", "b") and not sign:
            size = ""
        value *= _SIZES.get(size.lower(), 1)
        if found["minus"]:
            value = -value
        if found["pct"]:
            numbers.append(Number("pct", value))
        elif sign or found["dollars"]:
            numbers.append(Number("money", value, _CURRENCIES.get(sign, ANY_CURRENCY)))
        else:
            numbers.append(Number("plain", value))
        return blank(found)

    def take_word(found: re.Match[str]) -> str:
        word = found["word"].lower()
        if word == "one" and (
            _ONE_BEFORE.search(left[: found.start()]) or _ONE_AFTER.match(left[found.end() :])
        ):
            return found.group(0)
        numbers.append(Number("plain", Decimal(_WORD_NUMBERS[word])))
        return blank(found)

    left = _ISO_DAY.sub(take_day, left)
    left = _DAY_MONTH.sub(take_day, left)
    left = _MONTH_DAY.sub(take_day, left)
    left = _MONTH_YEAR.sub(take_month, left)
    left = _SLASH_DAY.sub(take_day, left)
    left = _TIME.sub(take_clock, left)
    left = _DIGIT_ORDINAL.sub(take_ordinal, left)
    doubts += len(_SIZE_WORDS.findall(left))
    left = _NUMBER.sub(take_number, left)
    # The pronoun check looks at the words around "one", so the text is read as it stands.
    _NUMBER_WORD.sub(take_word, left)
    doubts += len(_DOUBT.findall(left))
    return Reading(
        numbers=tuple(numbers),
        days=tuple(days),
        months=tuple(months),
        clocks=tuple(clocks),
        ordinals=tuple(ordinals),
        doubts=doubts,
    )


# --- The facts -----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Facts:
    """What Claude was given, as the check reads it (see the module text)."""

    numbers: frozenset[Number] = frozenset()
    days: frozenset[Day] = frozenset()
    clocks: frozenset[Clock] = frozenset()
    names: tuple[str, ...] = ()
    months: frozenset[tuple[int, int]] = frozenset()  # (month, year), like "December 2026"

    @classmethod
    def of(
        cls,
        *said: str,
        days: Iterable[date] = (),
        names: Iterable[str] = (),
    ) -> "Facts":
        """The facts in these words: each of `said` is a fact as it was said to Claude ("12
        calls", "A$1.2M", a rep's note), `days` are whole days, and `names` are the company and
        people names in the request, whose own digits are never numbers."""
        kept = tuple(dict.fromkeys(name.strip() for name in names if name.strip()))
        numbers: set[Number] = set()
        found_days: set[Day] = {Day(day.month, day.day, day.year, day.weekday()) for day in days}
        clocks: set[Clock] = set()
        months: set[tuple[int, int]] = set()
        for text in said:
            reading = read(text, kept)
            numbers.update(reading.numbers)
            found_days.update(reading.days)
            clocks.update(reading.clocks)
            months.update(reading.months)
            # "1st" in a fact is the number 1; "December 2026" gives the year.
            numbers.update(Number("plain", Decimal(n)) for n in reading.ordinals)
            numbers.update(Number("plain", Decimal(year)) for _, year in reading.months)
        return cls(
            frozenset(numbers), frozenset(found_days), frozenset(clocks), kept, frozenset(months)
        )

    def plus(self, other: "Facts") -> "Facts":
        return Facts(
            self.numbers | other.numbers,
            self.days | other.days,
            self.clocks | other.clocks,
            tuple(dict.fromkeys((*self.names, *other.names))),
            self.months | other.months,
        )

    # --- Whether one thing Claude wrote is among them ---

    def has_number(self, number: Number) -> bool:
        if any(number.same_as(fact) for fact in self.numbers):
            return True
        # The year of a day we gave: "in 2026".
        return number.kind == "plain" and any(
            day.year is not None and number.value == day.year for day in self.days
        )

    def has_day(self, day: Day) -> bool:
        for fact in self.days:
            if (fact.month, fact.day) != (day.month, day.day):
                continue
            if day.year is not None and day.year != fact.year:
                continue  # a year we didn't give, or another year
            if day.weekday is not None and day.weekday != fact.weekday_known():
                continue  # a weekday we can't confirm, or the wrong one
            return True
        return False

    def has_month(self, month: int, year: int) -> bool:
        return (month, year) in self.months or any(
            fact.month == month and fact.year == year for fact in self.days
        )

    def has_clock(self, clock: Clock) -> bool:
        return any(clock.same_as(fact) for fact in self.clocks)

    def has_ordinal(self, n: int) -> bool:
        return self.has_number(Number("plain", Decimal(n))) or any(
            fact.day == n for fact in self.days
        )


# --- The check -----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Checked:
    """What is left of Claude's lines, and how many sentences were thrown out."""

    lines: tuple[str, ...]
    dropped: int

    @property
    def empty(self) -> bool:
        return not self.lines

    def or_code(self, code_lines: Sequence[str]) -> tuple[tuple[str, ...], bool]:
        """(the lines to show, whether they are code's): Claude's checked lines, or code's own
        when nothing is left."""
        return (self.lines, False) if self.lines else (tuple(code_lines), True)


def _phone_like(found: re.Match[str]) -> str:
    """Nothing for a phone number. A run with a date in it ("12/12/2026 3") stays as it is: the
    number check reads it, and throws the sentence out if its numbers aren't facts."""
    text = found.group(0)
    digits = sum(character.isdigit() for character in text)
    return "" if digits >= 8 and not _DATE_SHAPED.search(text) else text


def strip_contacts(text: str) -> str:
    """`text` with anything that looks like an email address or a phone number cut out."""
    text = _SAID_EMAIL.sub("", _EMAIL.sub("", text))
    return _PHONE.sub(_phone_like, text)


def tidy(text: str) -> str:
    """One line of plain text: no list mark, no em dash, single spaces, no space before a full
    stop or a comma left by a cut."""
    text = text.replace(EM_DASH, ", ").replace(EN_DASH, "-")
    text = _LIST_MARK.sub("", " ".join(text.split()))
    text = re.sub(r"\s+([.,;:!?])", r"\1", text)
    return re.sub(r"\s{2,}", " ", text).strip()


def sentences(line: str) -> list[str]:
    """The sentences of one line, so each is checked on its own."""
    found: list[str] = []
    start = 0
    for end in _SENTENCE_END.finditer(line):
        found.append(line[start : end.end("close")])
        start = end.end()
    found.append(line[start:])
    return [part.strip() for part in found if part.strip()]


def sentence_ok(sentence: str, facts: Facts) -> bool:
    """Every number, day and time in the sentence is a fact, and nothing in it is in doubt."""
    found = read(sentence, facts.names)
    return (
        found.doubts == 0
        and all(facts.has_number(number) for number in found.numbers)
        and all(facts.has_day(day) for day in found.days)
        and all(facts.has_month(month, year) for month, year in found.months)
        and all(facts.has_clock(clock) for clock in found.clocks)
        and all(facts.has_ordinal(n) for n in found.ordinals)
    )


def check_lines(
    lines: Iterable[str], facts: Facts, *, most: int | None = None, line_max: int = LINE_MAX
) -> Checked:
    """Claude's lines after the number check (see the module text): each line's good sentences,
    with contact details cut out. A line with no sentence left is gone. `most`: keep at most this
    many lines; the rest aren't counted as thrown out."""
    kept: list[str] = []
    dropped = 0
    for raw in lines:
        for line in str(raw).splitlines():
            clean = tidy(strip_contacts(line))
            if not clean:
                continue
            good = []
            for sentence in sentences(clean):
                if sentence_ok(sentence, facts):
                    good.append(sentence)
                else:
                    dropped += 1
            text = " ".join(good)[:line_max].strip()
            if text and (most is None or len(kept) < most):
                kept.append(text)
    return Checked(tuple(kept), dropped)


def check_text(text: str, facts: Facts, *, most: int | None = None) -> Checked:
    """`check_lines` for one piece of text: its lines, then each line's sentences."""
    return check_lines(text.splitlines(), facts, most=most)
