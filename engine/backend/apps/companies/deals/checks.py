"""The deal checks and the rating (PLAN-V29 T5-2, choice 31). Free and pure code: no AI, no
database and no HubSpot call, so the same deal always gets the same answer.

- **The rules** are data, in `rules.yaml` (every number and sentence TBC with Levi, L8). The
  backend checks the file when it starts (`load_rules`, through the project's `check_rules`), and
  won't start if a check is missing, a sentence uses a blank code doesn't fill, or a field isn't
  one of Contour's own deal fields in the HubSpot field map.
- **The facts** (`DealFacts`) are what our copy holds about one deal, built by `deal_facts` from
  the deal, its company and the contacts on it. No name of a deal, a company or a person. The
  next step's text isn't in them, only whether there is one: it may hold an email address or a
  phone number, and nothing here passes it on.
- **The checks** (`check_deal`), most important first, as `rules.yaml` lists them: the close date
  has passed; no next step and no next activity date; no contact for `today_quiet_days` (14, the
  setting Today uses, counted the way Today counts it); in one stage for 45 days or more; a senior
  contact not contacted for 90 days; no decision maker tagged; a strong incumbent or a competitor
  named; one contact or none.
- **A check that can't say yet** never guesses and never counts toward the rating: with no
  contacts copied yet it says "Needs HubSpot contacts", and with no time in stage yet it says it
  isn't known yet.
- **The rating** counts the flags: red from 2, amber from 1, green with none (TBC). A deal's top
  flag is its first, for the Deals list and Today.
- **Three engagement checks** (PLAN-V40 choices 6 and 7) come last: no held meeting in 90 days,
  only one person reached in 90 days, and a close date after the lease ends. They read the
  engagement facts (`EngagementFacts`, from `engagement_facts`) and the company's lease ends.
  Each has `counts: false` in `rules.yaml`: it shows and has its action, but never counts toward
  the rating, so it is a deal's top flag only when nothing else flags. While our copy holds no
  calls and no meetings at all, the first two can't say yet.
- **Calls and meetings are judged each on their own** (PLAN-V40 T1-5). Meetings have their own
  HubSpot permission, so our copy can hold calls and no meetings (`meetings_known` False), or
  the other way round. "No meeting" then can't say, instead of flagging every deal. "Only one
  person" can't say either, unless what is copied already shows two people: the part we can't
  see may hold the second one.
- **How far back they look** (`within_meetings_copy`): our copy of HubSpot's meetings keeps the
  last 90 days (`core.hubspot.meetings.DAYS_BACK`). A check that reads meetings, or the
  Engagement score's look-back in `scores.yaml`, can't look further: the backend won't start
  with a larger number of days, because an older meeting would count as none.

The checks are for active deals: a stage HubSpot doesn't mark closed (`core.hubspot.deals`).
"""

import re
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from functools import lru_cache
from itertools import pairwise
from pathlib import Path
from string import Formatter
from typing import Final, Literal, Self, get_args
from zoneinfo import ZoneInfo

import yaml
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from core.hubspot.mapping import FieldMap, load_field_map, read_field_ages
from core.hubspot.meetings import DAYS_BACK
from core.hubspot.models import HubSpotCompany, HubSpotContact, HubSpotDeal

RULES_FILE: Final = Path(__file__).with_name("rules.yaml")
MELBOURNE: Final = ZoneInfo("Australia/Melbourne")

CheckId = Literal[
    "close_date_passed",
    "no_next_step",
    "no_contact",
    "stuck_in_stage",
    "senior_not_contacted",
    "no_decision_maker",
    "incumbent_or_competitor",
    "few_contacts",
    "no_meeting",
    "one_person",
    "close_after_lease",
]
CHECK_IDS: Final[tuple[CheckId, ...]] = get_args(CheckId)
# flag: it counts toward the rating. clear: nothing to say. needs_contacts: our copy has no
# contacts yet. not_known: our copy lacks the fact (a time in stage before the next full sync).
CheckState = Literal["flag", "clear", "needs_contacts", "not_known"]
Rating = Literal["green", "amber", "red"]
LOOK_BACK_WORDS: Final = 3  # a competitor word with a "no" this many words before it doesn't count
# The checks that read held meetings: their `days` can't be more than our copy of meetings keeps.
READS_MEETINGS: Final[frozenset[CheckId]] = frozenset({"no_meeting", "one_person"})
MEETINGS_KEPT_DAYS: Final = DAYS_BACK  # how far back our copy of HubSpot's meetings reaches

# The blanks each check's words and actions may use (code fills them), and what else its entry in
# rules.yaml must have.
BLANKS: Final[Mapping[CheckId, frozenset[str]]] = {
    "close_date_passed": frozenset({"span"}),
    "no_next_step": frozenset(),
    "no_contact": frozenset({"span"}),
    "stuck_in_stage": frozenset({"span"}),
    "senior_not_contacted": frozenset({"span", "role"}),
    "no_decision_maker": frozenset(),
    "incumbent_or_competitor": frozenset(),
    "few_contacts": frozenset({"contacts"}),
    "no_meeting": frozenset({"days"}),
    "one_person": frozenset({"days"}),
    "close_after_lease": frozenset({"month"}),
}
NEEDS: Final[Mapping[CheckId, frozenset[str]]] = {
    "close_date_passed": frozenset(),
    "no_next_step": frozenset(),
    "no_contact": frozenset({"words_none"}),
    "stuck_in_stage": frozenset({"days"}),
    "senior_not_contacted": frozenset({"days", "words_none", "action_none"}),
    "no_decision_maker": frozenset(),
    "incumbent_or_competitor": frozenset({"words_text"}),
    "few_contacts": frozenset({"most", "words_none"}),
    "no_meeting": frozenset({"days"}),
    "one_person": frozenset({"days", "most"}),
    "close_after_lease": frozenset(),
}
MONTHS: Final = (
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


# --- The rules file ----------------------------------------------------------------------------


def within_meetings_copy(days: int, what: str) -> int:
    """`days` when our copy of HubSpot's meetings reaches that far back. Raises ValueError, in
    words for the person who edited the file, when it doesn't: a meeting held before the copy's
    first day isn't in it, so a longer look-back would read "no meeting" for one that was held.
    `rules.yaml` and `scores.yaml` both go through here, so neither can pass the other's limit."""
    if days > MEETINGS_KEPT_DAYS:
        raise ValueError(
            f"{what} looks back {days} days, but our copy of HubSpot's meetings keeps only the "
            f"last {MEETINGS_KEPT_DAYS} days. Use {MEETINGS_KEPT_DAYS} days or fewer"
        )
    return days


def _words(value: Iterable[str]) -> tuple[str, ...]:
    """A list of words or phrases as code compares them: lower case, single spaces, each once."""
    found = [" ".join(item.casefold().split()) for item in value]
    if any(not item for item in found):
        raise ValueError("an empty word")
    return tuple(dict.fromkeys(found))


class CheckRule(BaseModel):
    """One check as rules.yaml writes it."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: CheckId
    words: str = Field(min_length=1, max_length=120)
    words_none: str | None = Field(None, min_length=1, max_length=120)
    words_text: str | None = Field(None, min_length=1, max_length=120)
    action: str = Field(min_length=1, max_length=120)
    action_none: str | None = Field(None, min_length=1, max_length=120)
    days: int | None = Field(None, ge=1, le=3650)
    most: int | None = Field(None, ge=0, le=20)
    # False: the check shows and has its action, but never counts toward the rating (PLAN-V40).
    counts: bool = True

    @model_validator(mode="after")
    def _complete(self) -> Self:
        lacking = sorted(name for name in NEEDS[self.id] if getattr(self, name) is None)
        if lacking:
            raise ValueError(f"the check {self.id} needs {', '.join(lacking)}")
        if self.id in READS_MEETINGS and self.days is not None:
            within_meetings_copy(self.days, f"the check {self.id}")
        allowed = BLANKS[self.id]
        for name in ("words", "words_none", "words_text", "action", "action_none"):
            text = getattr(self, name)
            if text is None:
                continue
            used = {blank for _, blank, _, _ in Formatter().parse(text) if blank is not None}
            if not used <= allowed:
                wrong = ", ".join(sorted(used - allowed)) or "{}"
                raise ValueError(f"the check {self.id} can't fill {wrong} in its {name}")
        return self


class _Rating(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    red_from: int = Field(ge=1, le=20)
    amber_from: int = Field(ge=1, le=20)

    @model_validator(mode="after")
    def _in_order(self) -> Self:
        if self.amber_from > self.red_from:
            raise ValueError("amber_from can't be more than red_from")
        return self


class _Waiting(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    needs_contacts: str = Field(min_length=1, max_length=120)
    not_known: str = Field(min_length=1, max_length=120)
    # What an engagement check says while our copy holds no calls and no meetings (PLAN-V40).
    no_calls: str = Field(min_length=1, max_length=120)
    # And while it holds one of the two only (T1-5): the other one isn't judged.
    no_meetings: str = Field(min_length=1, max_length=120)
    calls_missing: str = Field(min_length=1, max_length=120)


class _Fields(BaseModel):
    """Contour's own deal fields the checks read, by our names in the HubSpot field map."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    decision_maker: str
    incumbent: str
    risks: tuple[str, ...] = ()


class _Answers(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    yes_words: tuple[str, ...] = Field(min_length=1)
    no_words: tuple[str, ...] = Field(min_length=1)

    @field_validator("yes_words", "no_words")
    @classmethod
    def _lower(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        return _words(value)

    @model_validator(mode="after")
    def _apart(self) -> Self:
        both = sorted(set(self.yes_words) & set(self.no_words))
        if both:
            raise ValueError(f"{both[0]!r} is both a yes and a no")
        return self


class _Competitors(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    words: tuple[str, ...] = Field(min_length=1)
    not_after: tuple[str, ...] = ()  # single words, like "no"

    @field_validator("words", "not_after")
    @classmethod
    def _lower(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        return _words(value)

    @field_validator("not_after")
    @classmethod
    def _single(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        if any(" " in word for word in value):
            raise ValueError("not_after takes single words, like 'no'")
        return value


class _Role(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    role: str = Field(min_length=1, max_length=40)
    words: tuple[str, ...] = Field(min_length=1)

    @field_validator("words")
    @classmethod
    def _lower(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        return _words(value)


class _SeniorTitles(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    roles: tuple[_Role, ...] = Field(min_length=1)
    not_senior: tuple[str, ...] = ()

    @field_validator("not_senior")
    @classmethod
    def _lower(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        return _words(value)


class DealRules(BaseModel):
    """rules.yaml, checked: every check once, each with what it needs."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    rating: _Rating
    waiting: _Waiting
    checks: tuple[CheckRule, ...]
    fields: _Fields
    answers: _Answers
    competitors: _Competitors
    senior_titles: _SeniorTitles

    @field_validator("checks")
    @classmethod
    def _every_check_once(cls, value: tuple[CheckRule, ...]) -> tuple[CheckRule, ...]:
        ids = [rule.id for rule in value]
        twice = sorted({item for item in ids if ids.count(item) > 1})
        if twice:
            raise ValueError(f"the check {twice[0]} is listed twice")
        lacking = [item for item in CHECK_IDS if item not in ids]
        if lacking:
            raise ValueError(f"the check {lacking[0]} isn't listed")
        # A check that doesn't count sits after every check that does, so a deal's top flag is
        # one that counts whenever it has one.
        for before, rule in pairwise(value):
            if rule.counts and not before.counts:
                raise ValueError(
                    f"the check {rule.id} counts toward the rating, so it must come before the "
                    "checks with `counts: false`"
                )
        return value

    def rule(self, check_id: CheckId) -> CheckRule:
        return next(rule for rule in self.checks if rule.id == check_id)


def read_rules(path: Path, field_map: FieldMap) -> DealRules:
    """Reads and checks a rules file. Raises ValueError (Pydantic's, or naming the field) when it
    is wrong, or names a field that isn't one of Contour's own deal fields in the map."""
    rules = DealRules.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))
    ours = set(field_map.deal_custom)
    named = [rules.fields.decision_maker, rules.fields.incumbent, *rules.fields.risks]
    for name in named:
        if name not in ours:
            raise ValueError(
                f"The deal checks read the field {name!r}, which isn't one of Contour's own deal "
                "fields in the HubSpot field map (deal_custom)."
            )
    return rules


@lru_cache
def load_rules() -> DealRules:
    """The rules in use, read once and checked. Restart the backend after editing them."""
    return read_rules(RULES_FILE, load_field_map())


# --- The facts ---------------------------------------------------------------------------------


class DealContact(BaseModel):
    """One contact on a deal, as the checks read it: the job title and the day of the last
    contact. Never a name, an email address or a phone number."""

    model_config = ConfigDict(frozen=True)

    title: str | None = None
    last_contact: date | None = None


class Reached(BaseModel):
    """One client person a connected call or a held meeting reached: the day of the newest one,
    and their senior role by `senior_titles`, like "the CFO". Never a name or an id."""

    model_config = ConfigDict(frozen=True)

    last: date
    senior: str | None = None


class EngagementFacts(BaseModel):
    """How much the client is talking to us (PLAN-V40 choices 2 and 7), from our copy of
    HubSpot's calls and meetings with the deal's company. Only a connected call counts, and only
    a held meeting: one in the past that wasn't cancelled, a no-show or moved. Emails don't
    count: our copy doesn't hold them."""

    model_config = ConfigDict(frozen=True)

    last_call: date | None = Field(None, description="The newest connected call")
    meetings: tuple[date, ...] = Field((), description="Each held meeting's day, newest first")
    people: tuple[Reached, ...] = Field(
        (), description="Each client person on those calls and meetings, the newest reached first"
    )
    calls_known: bool = Field(
        True, description="False: our copy holds no calls at all yet, so none is no finding"
    )
    meetings_known: bool = Field(
        True,
        description="False: our copy holds no meetings at all yet (they have their own HubSpot "
        "permission), so none is no finding",
    )

    @property
    def whole(self) -> bool:
        """Our copy holds calls and meetings both, so a count of people is the whole count."""
        return self.calls_known and self.meetings_known

    @property
    def last_contact(self) -> date | None:
        """The last real contact: the newest connected call or held meeting."""
        return last_contact_day(self.last_call, self.meetings[0] if self.meetings else None)

    def meetings_since(self, day: date) -> int:
        return sum(held >= day for held in self.meetings)

    def people_since(self, day: date) -> tuple[Reached, ...]:
        return tuple(person for person in self.people if person.last >= day)


class DealFacts(BaseModel):
    """What the checks, the playbook and the scores read about one deal, from our copy of
    HubSpot. Days are Melbourne days. Not for the website as it is: `custom` holds the deal's
    own texts."""

    model_config = ConfigDict(frozen=True)

    pipeline: str | None = None  # labels, like "Sales Pipeline" and "Qualified Deal"
    stage: str | None = None
    owner_id: str | None = None
    amount: Decimal | None = None
    close_date: date | None = None
    stage_entered: date | None = None
    last_contact: date | None = Field(
        None, description="The newest of the deal's and its company's last contact, as Today has it"
    )
    has_next_step: bool = False  # never the next step's text
    next_activity: date | None = None
    contacts_count: int | None = Field(None, description="HubSpot's own count of contacts")
    contacts: tuple[DealContact, ...] | None = Field(
        None, description="The contacts on the deal. None: our copy has no contacts yet"
    )
    custom: Mapping[str, str] = Field(default_factory=dict)  # Contour's own fields, by our name
    field_changed: Mapping[str, date] = Field(
        default_factory=dict,
        description=(
            "The day HubSpot last changed the next step, the overview, the amount and the close "
            "date, by our names (PLAN-V40 T1-1). A field with no age yet isn't in it"
        ),
    )
    engagement: EngagementFacts | None = Field(
        None, description="None: our copy holds no calls and no meetings yet, so nothing is judged"
    )
    lease_ends: tuple[date, ...] = Field(
        (), description="The lease end of each of the company's offices that has one"
    )


def melbourne_day(moment: datetime | None) -> date | None:
    return moment.astimezone(MELBOURNE).date() if moment is not None else None


def last_contact_day(*days: date | None) -> date | None:
    """The newest of these days, or None when none is known (like Postgres's GREATEST)."""
    known = [day for day in days if day is not None]
    return max(known) if known else None


@dataclass(frozen=True)
class Touch:
    """One connected call or one held meeting with a company, as our copy has it, with one
    person on it. A meeting with three people is three of these, and one with nobody is one with
    no contact. The contact's id only counts a person once: it never reaches the facts."""

    at: datetime
    meeting: str | None = None  # the meeting's HubSpot id; None for a call
    contact: str | None = None  # HubSpot's contact id
    title: str | None = None  # their job title, for `senior_titles`


def engagement_facts(
    touches: Iterable[Touch] | None,
    rules: "DealRules | None" = None,
    *,
    calls_known: bool = True,
    meetings_known: bool = True,
) -> EngagementFacts | None:
    """The engagement facts of one company from its connected calls and held meetings
    (`store.company_touches`). None stays None: our copy holds no calls and no meetings at all,
    so nothing is judged. A person on a call and in a meeting is one person, with the newer day.
    `calls_known` and `meetings_known` say which of the two our copy holds at all: the one it
    doesn't hold is not judged (PLAN-V40 T1-5)."""
    if touches is None or not (calls_known or meetings_known):
        return None
    rules = rules or load_rules()
    last_call: date | None = None
    meetings: dict[str, date] = {}
    people: dict[str, tuple[date, str | None]] = {}
    for touch in touches:
        day = touch.at.astimezone(MELBOURNE).date()
        if touch.meeting is None:
            last_call = last_contact_day(last_call, day)
        else:
            meetings[touch.meeting] = day
        if touch.contact:
            before = people.get(touch.contact)
            if before is None or day > before[0]:
                role = senior_role(touch.title, rules)
                people[touch.contact] = (day, role[0] if role is not None else None)
    # The newest reached first, and a senior person first on the same day.
    reached = sorted(
        people.values(),
        key=lambda person: (-person[0].toordinal(), person[1] is None, person[1] or ""),
    )
    return EngagementFacts(
        last_call=last_call,
        meetings=tuple(sorted(meetings.values(), reverse=True)),
        people=tuple(Reached(last=day, senior=role) for day, role in reached),
        calls_known=calls_known,
        meetings_known=meetings_known,
    )


def deal_facts(
    deal: HubSpotDeal,
    *,
    company: HubSpotCompany | None,
    contacts: Sequence[HubSpotContact] | None,
    engagement: EngagementFacts | None = None,
    lease_ends: Sequence[date] = (),
) -> DealFacts:
    """The facts of one deal from our copy. `contacts` are the contacts on the deal, or None when
    our copy holds no contacts at all yet (the key can't read them): the checks that need them
    then wait instead of guessing. The last contact is counted as Today counts it
    (`store.deals_to_nudge`): the newest of the deal's last contacted, and its company's last
    contacted and last activity. `engagement` and `lease_ends` are the company's (PLAN-V40
    T1-3): left out, the three engagement checks can't say, or have nothing to say."""
    return DealFacts(
        pipeline=deal.pipeline,
        stage=deal.stage,
        owner_id=deal.owner_id,
        amount=deal.amount_aud,
        close_date=deal.close_date,
        stage_entered=melbourne_day(deal.stage_entered_at),
        last_contact=last_contact_day(
            deal.last_contacted,
            company.last_contacted if company is not None else None,
            melbourne_day(company.last_activity) if company is not None else None,
        ),
        has_next_step=bool((deal.next_step or "").strip()),
        next_activity=melbourne_day(deal.next_activity_at),
        contacts_count=deal.contacts_count,
        contacts=None
        if contacts is None
        else tuple(
            DealContact(title=contact.job_title, last_contact=melbourne_day(contact.last_activity))
            for contact in contacts
        ),
        custom=dict(deal.custom_fields or {}),
        field_changed={
            name: moment.astimezone(MELBOURNE).date()
            for name, moment in read_field_ages(deal.field_changed_at).items()
        },
        engagement=engagement,
        lease_ends=tuple(sorted(set(lease_ends))),
    )


# --- The checks --------------------------------------------------------------------------------


class CheckResult(BaseModel):
    """One check on one deal. `words` is what a person reads: a flag's, or why it can't say yet.
    `action` is a flag's one suggested next step. Neither holds a name or the deal's own text."""

    model_config = ConfigDict(frozen=True)

    id: CheckId
    state: CheckState
    words: str | None = None
    action: str | None = None
    counts: bool = Field(True, description="False: its flag never counts toward the rating")


class DealChecks(BaseModel):
    """Every check on one deal, most important first, and the rating they make. The rating
    counts only the flags of checks that count (`counts`). `flags` and `top` are of them all."""

    model_config = ConfigDict(frozen=True)

    rating: Rating
    flags: int = Field(
        description="How many checks flag the deal, counting toward the rating or not"
    )
    top: CheckResult | None = Field(None, description="The first flag: the most important one")
    results: tuple[CheckResult, ...]


def span(days: int) -> str:
    """How long, in plain words: "1 day", "14 days", then months from 60 days ("3 months")."""
    if days >= 60:
        return f"{days // 30} months"
    return "1 day" if days == 1 else f"{days} days"


def _contacts(count: int) -> str:
    return "one contact" if count == 1 else f"{count} contacts"


def _clean(value: str | None) -> str:
    return " ".join((value or "").casefold().split())


def _flag(rule: CheckRule, *, none: bool = False, text: bool = False, **blanks: str) -> CheckResult:
    words = rule.words_text if text else rule.words_none if none else rule.words
    action = rule.action_none if none and rule.action_none else rule.action
    return CheckResult(
        id=rule.id,
        state="flag",
        words=(words or rule.words).format(**blanks),
        action=action.format(**blanks),
        counts=rule.counts,
    )


def _clear(rule: CheckRule) -> CheckResult:
    return CheckResult(id=rule.id, state="clear", counts=rule.counts)


def _waiting(rule: CheckRule, rules: DealRules, state: CheckState) -> CheckResult:
    words = rules.waiting.needs_contacts if state == "needs_contacts" else rules.waiting.not_known
    return CheckResult(id=rule.id, state=state, words=words, counts=rule.counts)


def _no_calls_yet(
    rule: CheckRule, rules: DealRules, known: EngagementFacts | None = None
) -> CheckResult:
    """An engagement check that can't say: our copy holds no calls and no meetings at all
    (`known` None), or only one of the two, and the words say which is missing."""
    waiting = rules.waiting
    if known is None or not (known.calls_known or known.meetings_known):
        words = waiting.no_calls
    else:
        words = waiting.calls_missing if known.meetings_known else waiting.no_meetings
    return CheckResult(id=rule.id, state="not_known", words=words, counts=rule.counts)


def _has(text: str, phrase: str) -> bool:
    """Whether `phrase` is in `text` as whole words (both already lower case)."""
    return re.search(rf"(?<![a-z0-9]){re.escape(phrase)}(?![a-z0-9])", text) is not None


def senior_role(title: str | None, rules: DealRules) -> tuple[str, int] | None:
    """The role a job title names, like ("the CFO", 1), with its place in the rules (0 is the
    most senior), or None when the title isn't senior."""
    text = _clean(title)
    if not text or any(_has(text, word) for word in rules.senior_titles.not_senior):
        return None
    for rank, role in enumerate(rules.senior_titles.roles):
        if any(_has(text, word) for word in role.words):
            return role.role, rank
    return None


def names_competitor(text: str | None, rules: DealRules) -> bool:
    """Whether a text names a competitor: one of the words, without "no" or the like in the
    `LOOK_BACK_WORDS` words before it ("no strong competitor" doesn't count)."""
    clean = _clean(text)
    for word in rules.competitors.words:
        for found in re.finditer(rf"(?<![a-z0-9]){re.escape(word)}(?![a-z0-9])", clean):
            before = re.findall(r"[a-z0-9']+", clean[: found.start()])[-LOOK_BACK_WORDS:]
            if not set(before) & set(rules.competitors.not_after):
                return True
    return False


Check = Callable[[DealFacts, date, DealRules, CheckRule, int], CheckResult]


def _close_date_passed(
    facts: DealFacts, today: date, rules: DealRules, rule: CheckRule, quiet_days: int
) -> CheckResult:
    if facts.close_date is None or facts.close_date >= today:
        return _clear(rule)
    return _flag(rule, span=span((today - facts.close_date).days))


def _no_next_step(
    facts: DealFacts, today: date, rules: DealRules, rule: CheckRule, quiet_days: int
) -> CheckResult:
    if facts.has_next_step or facts.next_activity is not None:
        return _clear(rule)
    return _flag(rule)


def _no_contact(
    facts: DealFacts, today: date, rules: DealRules, rule: CheckRule, quiet_days: int
) -> CheckResult:
    """As Today: no contact for `quiet_days` days or more, or ever."""
    if facts.last_contact is None:
        return _flag(rule, none=True)
    days = (today - facts.last_contact).days
    return _flag(rule, span=span(days)) if days >= quiet_days else _clear(rule)


def _stuck_in_stage(
    facts: DealFacts, today: date, rules: DealRules, rule: CheckRule, quiet_days: int
) -> CheckResult:
    if facts.stage_entered is None:
        return _waiting(rule, rules, "not_known")
    days = (today - facts.stage_entered).days
    return _flag(rule, span=span(days)) if days >= (rule.days or 0) else _clear(rule)


def _senior_not_contacted(
    facts: DealFacts, today: date, rules: DealRules, rule: CheckRule, quiet_days: int
) -> CheckResult:
    """The senior contact quiet the longest (never first), the most senior on a tie."""
    if facts.contacts is None:
        return _waiting(rule, rules, "needs_contacts")
    quiet: list[tuple[int, int, int, str]] = []
    for contact in facts.contacts:
        found = senior_role(contact.title, rules)
        if found is None:
            continue
        role, rank = found
        if contact.last_contact is None:
            quiet.append((0, 0, rank, role))
            continue
        days = (today - contact.last_contact).days
        if days >= (rule.days or 0):
            quiet.append((1, -days, rank, role))
    if not quiet:
        return _clear(rule)
    never, minus_days, _, role = min(quiet)
    if never == 0:
        return _flag(rule, none=True, role=role)
    return _flag(rule, role=role, span=span(-minus_days))


def _no_decision_maker(
    facts: DealFacts, today: date, rules: DealRules, rule: CheckRule, quiet_days: int
) -> CheckResult:
    """Tagged when the field holds a yes, or any other answer than a no (it may name them)."""
    value = _clean(facts.custom.get(rules.fields.decision_maker))
    if value and value not in rules.answers.no_words:
        return _clear(rule)
    return _flag(rule)


def _incumbent_or_competitor(
    facts: DealFacts, today: date, rules: DealRules, rule: CheckRule, quiet_days: int
) -> CheckResult:
    if _clean(facts.custom.get(rules.fields.incumbent)) in rules.answers.yes_words:
        return _flag(rule)
    if any(names_competitor(facts.custom.get(name), rules) for name in rules.fields.risks):
        return _flag(rule, text=True)
    return _clear(rule)


def _few_contacts(
    facts: DealFacts, today: date, rules: DealRules, rule: CheckRule, quiet_days: int
) -> CheckResult:
    """HubSpot's own count, else the contacts our copy has on the deal."""
    count = facts.contacts_count
    if count is None and facts.contacts is not None:
        count = len(facts.contacts)
    if count is None:
        return _waiting(rule, rules, "needs_contacts")
    if count > (rule.most or 0):
        return _clear(rule)
    return _flag(rule, none=True) if count == 0 else _flag(rule, contacts=_contacts(count))


def _no_meeting(
    facts: DealFacts, today: date, rules: DealRules, rule: CheckRule, quiet_days: int
) -> CheckResult:
    """No held meeting with the company in the last `days` days. While our copy holds no
    meetings at all, it can't say: none in the copy is not none held."""
    if facts.engagement is None or not facts.engagement.meetings_known:
        return _no_calls_yet(rule, rules, facts.engagement)
    days = rule.days or 0
    if facts.engagement.meetings_since(today - timedelta(days=days)):
        return _clear(rule)
    return _flag(rule, days=str(days))


def _one_person(
    facts: DealFacts, today: date, rules: DealRules, rule: CheckRule, quiet_days: int
) -> CheckResult:
    """The connected calls and held meetings of the last `days` days reached `most` people or
    fewer (one), and at least one: with nobody reached, there is no second person to ask for,
    and the other checks say the client is quiet. While our copy holds calls or meetings but not
    both, it can't say unless what it holds already shows more than `most` people: the part we
    can't see may hold the second person."""
    if facts.engagement is None:
        return _no_calls_yet(rule, rules)
    days = rule.days or 0
    reached = len(facts.engagement.people_since(today - timedelta(days=days)))
    if reached > (rule.most or 0):
        return _clear(rule)
    if not facts.engagement.whole:
        return _no_calls_yet(rule, rules, facts.engagement)
    if reached == 0:
        return _clear(rule)
    return _flag(rule, days=str(days))


def lease_end_ahead(facts: DealFacts, today: date) -> date | None:
    """The earliest lease end still ahead among the company's offices (TBC: which office)."""
    ahead = [day for day in facts.lease_ends if day >= today]
    return min(ahead) if ahead else None


def _close_after_lease(
    facts: DealFacts, today: date, rules: DealRules, rule: CheckRule, quiet_days: int
) -> CheckResult:
    """The close date is after the earliest lease end still ahead. With no close date, or no
    lease end ahead, there is nothing to compare."""
    lease = lease_end_ahead(facts, today)
    if facts.close_date is None or lease is None or facts.close_date <= lease:
        return _clear(rule)
    return _flag(rule, month=f"{MONTHS[lease.month - 1]} {lease.year}")


CHECKS: Final[Mapping[CheckId, Check]] = {
    "close_date_passed": _close_date_passed,
    "no_next_step": _no_next_step,
    "no_contact": _no_contact,
    "stuck_in_stage": _stuck_in_stage,
    "senior_not_contacted": _senior_not_contacted,
    "no_decision_maker": _no_decision_maker,
    "incumbent_or_competitor": _incumbent_or_competitor,
    "few_contacts": _few_contacts,
    "no_meeting": _no_meeting,
    "one_person": _one_person,
    "close_after_lease": _close_after_lease,
}


def rating_of(flags: int, rules: DealRules) -> Rating:
    if flags >= rules.rating.red_from:
        return "red"
    return "amber" if flags >= rules.rating.amber_from else "green"


def check_deal(
    facts: DealFacts, *, today: date, quiet_days: int, rules: DealRules | None = None
) -> DealChecks:
    """Every check on one deal, in the rules' order, and its rating. `today` is the Melbourne
    day; `quiet_days` is the setting `today_quiet_days`, the one Today uses."""
    rules = rules or load_rules()
    results = tuple(CHECKS[rule.id](facts, today, rules, rule, quiet_days) for rule in rules.checks)
    flags = [result for result in results if result.state == "flag"]
    return DealChecks(
        rating=rating_of(sum(result.counts for result in flags), rules),
        flags=len(flags),
        top=flags[0] if flags else None,
        results=results,
    )
