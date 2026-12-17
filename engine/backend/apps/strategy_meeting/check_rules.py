"""The monthly check's rules that are code (PLAN-V38 T6-3, AI task 7, "Keep the list right"). Pure:
no database, no AI.

**The sheet's five rules for a key project** (TBC with Levi): A$2M or more, a Contour-style project
we can win, good timing, a good connection, and a growing business.

- **Code judges two** (`CODE_RULES`): the value (the deal's amount against the setting,
  `strategy_meeting_min_value_aud`) and the timing (the date that places it, choice 11: met from
  today to the end of next quarter; not met when it passed or is after next quarter; not known
  with no date, or for a Focus follow-up project, which sits on the list whatever its date).
- **AI judges three** (`AI_RULES`): a Contour-style project we can win, a good connection and a
  growing business, from the deal's facts and the setting's words for them. With AI off, or when
  AI fails, they aren't known, and code's own words show.

**What is suggested:**

- **To add:** an open deal that isn't on the list and meets both of code's rules. A deal a person
  took off in the last 90 days isn't suggested again (TBC). When AI judged it, a deal that misses
  2 or more of AI's rules is left out: it would meet 3 of 5 at most.
- **To drop:** a project on the list with a fact code can see (`DropFact`): its deal is closed in
  HubSpot, its deal isn't in the copy any more, its value is under the rule's, or its date passed
  more than 3 months ago (TBC). When AI judged it, a project that misses 2 or more of AI's rules
  is suggested too.
- **At most 10 of each** (TBC): adds by value, the biggest first; drops by how sure the reason is
  (closed, gone, value, an old date, then AI's), then by value.

**Nothing joins or leaves the list here.** A person clicks each add or drop (`list_check.py`).

**The month** (`month_done`): the job comes due every week, and a start on time skips a month
whose check is done for good: saved, with AI's part, or without it while AI can't add it now.
"""

import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Final, Literal

from pydantic import BaseModel, Field, ValidationError

from apps.strategy_meeting.rules import (
    DateKind,
    GroupKey,
    Quarters,
    SectionKey,
    short_day,
)

RuleKey = Literal["value", "fit", "timing", "connection", "growth"]
Verdict = Literal["met", "not_met", "unknown"]
SuggestKind = Literal["add", "drop"]
DropFact = Literal["closed", "gone", "value", "stale", "ai"]
RuleBy = Literal["code", "ai"]
# AI's part for one deal: switched off, judged, or on but not asked about this deal (its limit
# for the day, a failure, or past the most it is asked about).
AiPart = Literal["off", "judged", "missed"]

KIND: Final = "list_check"  # its row in written_ahead, one a month

# The sheet's order.
RULES: Final[tuple[RuleKey, ...]] = ("value", "fit", "timing", "connection", "growth")
CODE_RULES: Final[tuple[RuleKey, ...]] = ("value", "timing")
AI_RULES: Final[tuple[RuleKey, ...]] = ("fit", "connection", "growth")
# How sure a drop's reason is: the order drops are listed in.
DROP_ORDER: Final[tuple[DropFact, ...]] = ("closed", "gone", "value", "stale", "ai")

QUIET_DAYS: Final = 90  # a deal a person took off isn't suggested again for this long (TBC)
STALE_DAYS: Final = 91  # a date that passed more than 3 months ago (TBC)
ADD_MOST: Final = 10  # suggestions of each kind (TBC)
DROP_MOST: Final = 10
AI_MISSES_MOST: Final = 1  # an add may miss one of AI's rules (it meets 4 of 5); 2 or more: no

# The words of AI's three rules (the website and AI's request say them).
AI_RULE_NAMES: Final[Mapping[RuleKey, str]] = {
    "fit": "a Contour-style project we can win",
    "connection": "a good connection",
    "growth": "a growing business",
}
TIMING_NAME: Final = "good timing"
# Code's words for one of AI's rules that isn't met, when AI's own don't pass the checks.
AI_MISS_WORDS: Final[Mapping[RuleKey, str]] = {
    "fit": "not clearly a Contour-style project",
    "connection": "no good connection yet",
    "growth": "no sign of growth yet",
}
# A date in a sentence: "the contract date passed on 5 Dec".
DATE_WORDS: Final[Mapping[DateKind, str]] = {
    "strategy": "the strategy date",
    "close": "the contract date",
}


# --- Money, as the check's words say it ----------------------------------------------------------


def short_money(cents: int) -> str:
    """Money as the check's words say it: "A$2M", "A$1.4M", "A$850k" or "A$900"."""
    dollars = (Decimal(cents) / 100).quantize(Decimal(1), rounding=ROUND_HALF_UP)
    thousands = (dollars / 1_000).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if thousands >= 1_000:
        millions = (dollars / 1_000_000).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        return f"A${_plain(millions)}M"
    if dollars >= 1_000:
        return f"A${_plain(thousands)}k"
    return f"A${dollars:,}"


def _plain(value: Decimal) -> str:
    """2.50 is "2.5", and 2.00 is "2"."""
    text = f"{value:f}"
    return text.rstrip("0").rstrip(".") if "." in text else text


def rule_names(min_cents: int) -> dict[RuleKey, str]:
    """Each rule's name, in the sheet's order: "A$2M or more", "a Contour-style project we can
    win", ..."""
    return {
        "value": f"{short_money(min_cents)} or more",
        "fit": AI_RULE_NAMES["fit"],
        "timing": TIMING_NAME,
        "connection": AI_RULE_NAMES["connection"],
        "growth": AI_RULE_NAMES["growth"],
    }


# --- One rule's verdict --------------------------------------------------------------------------


@dataclass(frozen=True)
class Judged:
    """One rule for one deal: met, not met or not known, with why when it isn't met (or why it
    isn't known), and who judged it."""

    rule: RuleKey
    verdict: Verdict
    words: str | None
    by: RuleBy


def value_rule(cents: int | None, min_cents: int) -> Judged:
    """A$2M or more: the deal's value against the rule's."""
    if cents is None:
        return Judged("value", "unknown", "no value in HubSpot", "code")
    if cents >= min_cents:
        return Judged("value", "met", None, "code")
    return Judged("value", "not_met", f"under {short_money(min_cents)}", "code")


@dataclass(frozen=True)
class Dated:
    """The date that places a deal (choice 11), as the timing rule reads it."""

    kind: DateKind
    day: date | None
    focus: bool = False  # a Focus follow-up project: on the list whatever its date


def timing_rule(dated: Dated, quarters: Quarters) -> Judged:
    """Good timing: the date is from today to the end of next quarter (see the module text)."""
    words = DATE_WORDS[dated.kind]
    if dated.focus:
        return Judged("timing", "unknown", "Focus follow-up, whatever its date", "code")
    day = dated.day
    if day is None:
        return Judged("timing", "unknown", f"no {words.removeprefix('the ')} yet", "code")
    if day < quarters.today:
        return Judged(
            "timing", "not_met", f"{words} passed on {short_day(day, quarters.today)}", "code"
        )
    if day > quarters.next_last:
        return Judged("timing", "not_met", f"{words} is after next quarter", "code")
    return Judged("timing", "met", None, "code")


# --- What code sees of a deal --------------------------------------------------------------------


@dataclass(frozen=True)
class Deal:
    """One deal as code checks it: an open deal that isn't on the list, or a project on it."""

    deal_id: str
    project_id: uuid.UUID | None
    on_list: bool
    in_copy: bool  # its deal is in Contour HQ's copy of HubSpot now
    closed: bool | None  # its stage is closed in HubSpot. None: not known (not in the copy)
    taken_off_on: date | None  # the day a person took it off. None: never, or it is on the list
    cents: int | None
    group: GroupKey
    section: SectionKey  # where it sits, or would sit
    dated: Dated


def code_rules(deal: Deal, min_cents: int, quarters: Quarters) -> tuple[Judged, Judged]:
    """Code's two rules for a deal: the value, then the timing."""
    return value_rule(deal.cents, min_cents), timing_rule(deal.dated, quarters)


def drop_facts(deal: Deal, min_cents: int, quarters: Quarters) -> tuple[DropFact, ...]:
    """The facts code sees for taking a project off, the surest first. None for a deal that isn't
    on the list."""
    if not deal.on_list:
        return ()
    found: list[DropFact] = []
    if deal.in_copy and deal.closed:
        found.append("closed")
    if not deal.in_copy:
        found.append("gone")
    if deal.cents is not None and deal.cents < min_cents:
        found.append("value")
    day = deal.dated.day
    if not deal.dated.focus and day is not None and (quarters.today - day).days > STALE_DAYS:
        found.append("stale")
    return tuple(found)


def may_add(deal: Deal, min_cents: int, quarters: Quarters) -> bool:
    """Whether code suggests adding the deal (see the module text)."""
    if deal.on_list or not deal.in_copy or deal.closed is not False:
        return False
    if deal.taken_off_on is not None and (quarters.today - deal.taken_off_on).days < QUIET_DAYS:
        return False
    value, timing = code_rules(deal, min_cents, quarters)
    return value.verdict == "met" and timing.verdict == "met"


def misses(ai: Mapping[RuleKey, Judged] | None) -> int:
    """How many of AI's rules AI judged not met. None: AI didn't judge."""
    if ai is None:
        return 0
    return sum(1 for rule in AI_RULES if rule in ai and ai[rule].verdict == "not_met")


def keep_add(ai: Mapping[RuleKey, Judged] | None) -> bool:
    """An add stays unless AI judged 2 or more of its rules not met."""
    return misses(ai) <= AI_MISSES_MOST


def ai_drops(ai: Mapping[RuleKey, Judged] | None) -> bool:
    """A project with no fact for code to drop it is suggested when AI judged 2 or more of its
    rules not met."""
    return misses(ai) > AI_MISSES_MOST


# --- The words -----------------------------------------------------------------------------------


def _and(parts: Sequence[str]) -> str:
    """ "a", "a, and b" (the prototype's words), "a, b, and c"."""
    if len(parts) <= 1:
        return "".join(parts)
    return f"{', '.join(parts[:-1])}, and {parts[-1]}"


def judged_all(code: Iterable[Judged], ai: Mapping[RuleKey, Judged] | None) -> list[Judged]:
    """Every rule's verdict, in the sheet's order: code's, and AI's. A rule nobody judged is not
    known."""
    by_rule: dict[RuleKey, Judged] = {item.rule: item for item in code}
    for rule in AI_RULES:
        found = ai.get(rule) if ai is not None else None
        if found is not None:
            by_rule[rule] = found
    return [
        by_rule.get(rule) or Judged(rule, "unknown", None, "ai" if rule in AI_RULES else "code")
        for rule in RULES
    ]


def rules_words(judged: Sequence[Judged], *, ai: AiPart) -> str:
    """The rules line: "Meets all 5 rules.", "Meets 4 of 5: no good connection yet.", or with
    rules not known, "Meets both rules checked. AI checks the other 3 when it is on." or "Meets 1
    of the 2 rules checked: under A$2M. AI checks the other 3 when it is on." `ai`: AI's part for
    this deal."""
    met = sum(1 for item in judged if item.verdict == "met")
    missed = [item.words for item in judged if item.verdict == "not_met" and item.words]
    unknown = [item for item in judged if item.verdict == "unknown"]
    known = len(judged) - len(unknown)
    if not unknown and met == len(judged):
        line = f"Meets all {met} rules."
    elif not unknown:
        line = f"Meets {met} of {len(judged)}"
        line = f"{line}: {_and(missed)}." if missed else f"{line}."
    elif known == 0:
        line = "None of the rules could be checked."
    elif met == known:
        line = (
            "Meets the one rule checked."
            if known == 1
            else (
                "Meets both rules checked." if known == 2 else f"Meets all {known} rules checked."
            )
        )
    else:
        line = f"Meets {met} of the {known} {'rule' if known == 1 else 'rules'} checked"
        line = f"{line}: {_and(missed)}." if missed else f"{line}."
    ai_unknown = sum(1 for item in unknown if item.rule in AI_RULES)
    code_unknown = [item.words for item in unknown if item.rule in CODE_RULES and item.words]
    tail: list[str] = []
    if code_unknown:
        tail.append(f"Not known: {_and(code_unknown)}.")
    if ai_unknown:
        count = str(ai_unknown) if ai_unknown > 1 else "one"
        tail.append(
            {
                "off": f"AI checks the other {count} when it is on.",
                "judged": f"AI couldn't judge {count} from what we have.",
                "missed": f"AI didn't check the other {count} this time.",
            }[ai]
        )
    return " ".join([line, *tail])


def quarter_of(day: date, quarters: Quarters) -> str:
    return "this quarter" if day <= quarters.this_last else "next quarter"


def code_why(
    kind: SuggestKind,
    deal: Deal,
    facts: Sequence[DropFact],
    min_cents: int,
    quarters: Quarters,
    *,
    ai_misses: int = 0,
) -> str:
    """Code's own reason, one sentence: what shows when AI's isn't there."""
    today = quarters.today
    if kind == "add":
        day = deal.dated.day
        worth = f"Worth {short_money(deal.cents)}" if deal.cents is not None else "No value yet"
        if day is None:
            return f"{worth}."
        words = DATE_WORDS[deal.dated.kind]
        return f"{worth}, with {words} on {short_day(day, today)}, {quarter_of(day, quarters)}."
    first = facts[0] if facts else "ai"
    if first == "closed":
        return "The deal is closed in HubSpot."
    if first == "gone":
        return "The deal isn't in Contour HQ's copy of HubSpot any more."
    if first == "value" and deal.cents is not None:
        return f"Worth {short_money(deal.cents)}, under {short_money(min_cents)}."
    if first == "stale" and deal.dated.day is not None:
        words = DATE_WORDS[deal.dated.kind]
        when = short_day(deal.dated.day, today)
        return f"{words[0].upper()}{words[1:]} passed on {when}, more than 3 months ago."
    count = max(ai_misses, AI_MISSES_MOST + 1)
    return f"It misses {count} of the rules AI checks."


# --- Picking what to show ------------------------------------------------------------------------


@dataclass(frozen=True)
class Picked:
    """A suggestion before it is saved: what code and AI said of one deal."""

    kind: SuggestKind
    deal: Deal
    facts: tuple[DropFact, ...]  # code's facts for a drop ("ai" when AI's rules decided it)
    judged: tuple[Judged, ...]  # every rule, in the sheet's order


def _add_order(picked: Picked) -> tuple[int, str]:
    return (-(picked.deal.cents if picked.deal.cents is not None else -1), picked.deal.deal_id)


def _drop_order(picked: Picked) -> tuple[int, int, str]:
    strongest = min(DROP_ORDER.index(fact) for fact in picked.facts or ("ai",))
    return (
        strongest,
        -(picked.deal.cents if picked.deal.cents is not None else -1),
        picked.deal.deal_id,
    )


def pick(
    deals: Iterable[Deal],
    min_cents: int,
    quarters: Quarters,
    ai: Mapping[str, Mapping[RuleKey, Judged]] | None,
    *,
    add_most: int = ADD_MOST,
    drop_most: int = DROP_MOST,
) -> list[Picked]:
    """The suggestions (see the module text): adds, the biggest first, then drops, the surest
    first. `ai`: AI's verdicts by deal id. None: AI didn't judge."""
    adds: list[Picked] = []
    drops: list[Picked] = []
    for deal in deals:
        said = ai.get(deal.deal_id) if ai is not None else None
        code = code_rules(deal, min_cents, quarters)
        judged = tuple(judged_all(code, said))
        if deal.on_list:
            facts = drop_facts(deal, min_cents, quarters)
            if not facts and ai_drops(said):
                facts = ("ai",)
            if facts:
                drops.append(Picked("drop", deal, facts, judged))
        elif may_add(deal, min_cents, quarters) and keep_add(said):
            adds.append(Picked("add", deal, (), judged))
    adds.sort(key=_add_order)
    drops.sort(key=_drop_order)
    return adds[: max(add_most, 0)] + drops[: max(drop_most, 0)]


# --- What is saved, and what the tile counts -----------------------------------------------------


class SavedRule(BaseModel):
    """One rule's verdict, as the check saved it."""

    rule: RuleKey
    verdict: Verdict
    words: str | None = None
    by: RuleBy


class SavedSuggestion(BaseModel):
    """One suggestion, as the check saved it: ids, numbers and words, never a contact's detail.
    Names are read again from the list and the copy when the pop-up opens."""

    deal_id: str
    project_id: uuid.UUID | None = None
    kind: SuggestKind
    group: GroupKey
    section: SectionKey
    cents: int | None = None
    facts: list[DropFact] = Field(default_factory=list)
    rules: list[SavedRule]
    ai_part: AiPart = "off"
    code_why: str
    ai_why: str | None = None  # AI's reason, after the checks, when it is the one to show


class SavedJudgement(BaseModel):
    """AI's verdicts for one deal, after the checks, kept so a second check this month with the
    same facts asks again for nothing."""

    rules: list[SavedRule]
    why: str | None = None


class SavedCheck(BaseModel):
    """A month's check, as `written_ahead.extra` keeps it (kind `list_check`)."""

    checked_on: date
    month: str  # "2026-12"
    ai: bool  # AI judged every deal it was to judge
    ai_note: str | None = None  # why AI's part isn't all there, in plain words (AI was on)
    min_cents: int
    deals_checked: int  # open deals and projects code looked at
    suggestions: list[SavedSuggestion]
    judged: dict[str, SavedJudgement] = Field(default_factory=dict)  # AI's, by deal id


def saved_of(extra: Mapping[str, object] | None) -> SavedCheck | None:
    """A row's saved check, or None when it holds none (a check that failed, or an old shape)."""
    if not extra:
        return None
    try:
        return SavedCheck.model_validate(extra)
    except ValidationError:
        return None


def month_key(day: date) -> str:
    """A month as the check's row names it: "2026-12"."""
    return f"{day.year:04d}-{day.month:02d}"


def next_month(day: date) -> date:
    """The first day of the month after `day`'s."""
    return (day.replace(day=1) + timedelta(days=32)).replace(day=1)


def is_done(kind: SuggestKind, on_list: bool) -> bool:
    """A suggestion is done once the list says so: an add's deal is on it, a drop's isn't."""
    return on_list if kind == "add" else not on_list


@dataclass(frozen=True)
class Counts:
    to_add: int
    to_drop: int

    @property
    def words(self) -> str:
        """The tile's line: "2 to add, 1 to drop", "1 to add", or "All done"."""
        parts = []
        if self.to_add:
            parts.append(f"{self.to_add} to add")
        if self.to_drop:
            parts.append(f"{self.to_drop} to drop")
        return ", ".join(parts) if parts else "All done"


def counts(saved: SavedCheck, on_list: Iterable[str]) -> Counts:
    """What is still to do: the suggestions the list doesn't show done yet. `on_list`: the deal
    ids on the list now."""
    listed = set(on_list)
    to_add = to_drop = 0
    for item in saved.suggestions:
        if is_done(item.kind, item.deal_id in listed):
            continue
        if item.kind == "add":
            to_add += 1
        else:
            to_drop += 1
    return Counts(to_add, to_drop)


def month_done(
    *, month: str, saved_month: str | None, status: str | None, ai_written: bool, ai_open: bool
) -> bool:
    """Whether a start on time skips this month: its check is saved, with AI's part, or without
    it while AI can't add it now (`ai_open`: AI's gate is open). A check that failed, or one left
    half-way by a restart, is done again."""
    if saved_month != month or status != "ready":
        return False
    return ai_written or not ai_open
