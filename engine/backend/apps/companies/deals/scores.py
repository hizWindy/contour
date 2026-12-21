"""The deal's two scores (PLAN-V40 T1-2, choices 1 to 4). Free and pure code: no AI, no database
and no HubSpot call, so the same deal on the same day always gets the same scores.

- **The numbers and the words** are data, in `scores.yaml` (every one a draft, TBC with Levi,
  S2). The backend checks the file when it starts (`load_scores`, through the project's
  `check_rules`), and won't start if a number is out of order, the Engagement parts don't add up
  to 100, a sentence uses a blank code doesn't fill, or the Engagement look-back is longer than
  our copy of HubSpot's meetings keeps (90 days, `checks.within_meetings_copy`).
- **The Admin score** (`admin_score`): the share of the deal's checklist that's done, each item
  the same weight. The items: each must-have field for its stage (`playbook.yaml`), the close
  date not passed, something booked ahead, and each field with a limit changed within its days.
  An item that can't be judged yet doesn't count either way, as the checks do: a field with no
  age yet, an empty field's age (it is missing, not old), and a close date that isn't set.
- **The Engagement score** (`engagement_score`), out of 100: the last real contact, the meetings
  held, the client people reached and a senior person reached, from `EngagementFacts`. While our
  copy holds no calls and no meetings at all it has no value: it says so and never guesses.
  While it holds calls and no meetings (meetings have their own HubSpot permission), the
  meetings part isn't judged: it leaves both sides of the share, as an Admin item that can't be
  judged does, and the score's note says so. With meetings and no calls, the score counts the
  meetings only, and says so (PLAN-V40 T1-5).
- **The band** (`band_of`): Strong, Fair or Weak.
- **The lost points** say what a score is missing, each in words with its points, like
  "No meeting in 90 days" (0 of 25). An Admin item is worth 1.
- **Field ages** (`field_ages`): when the next step, the overview, the amount and the close date
  last changed (T1-1), each with its limit, and whether it is "not updated for a while".

Nothing here holds a name of a deal, a company or a person, or a deal's own text.
"""

from collections.abc import Mapping
from datetime import date, timedelta
from functools import lru_cache
from itertools import pairwise
from pathlib import Path
from string import Formatter
from typing import Final, Literal, Self

import yaml
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from apps.companies.deals.checks import DealFacts, EngagementFacts, span, within_meetings_copy
from apps.companies.deals.playbook import Playbook, filled, load_playbook
from core.hubspot.mapping import DEAL_AGES, DealAge

SCORES_FILE: Final = Path(__file__).with_name("scores.yaml")

Band = Literal["strong", "fair", "weak"]
# What a lost point is about. The first four are the Admin score's, the rest the Engagement's.
LostKind = Literal[
    "missing",
    "close_date_passed",
    "nothing_booked",
    "not_updated",
    "last_contact",
    "meetings",
    "people",
    "senior",
]
Words = str


# --- The file ----------------------------------------------------------------------------------


def _fits(model: BaseModel, allowed: Mapping[str, frozenset[str]], where: str) -> None:
    """Raises when one of the model's sentences uses a blank code doesn't fill for it. `allowed`
    lists every sentence and its blanks."""
    for name, blanks in allowed.items():
        text = getattr(model, name)
        if not text.strip() or len(text) > 120:
            raise ValueError(f"{where}.{name} is empty or longer than 120 characters")
        used = {blank for _, blank, _, _ in Formatter().parse(text) if blank is not None}
        if not used <= blanks:
            wrong = ", ".join(sorted(used - blanks)) or "{}"
            raise ValueError(f"{where}.{name} can't fill {wrong}")


def _lower(value: tuple[str, ...]) -> tuple[str, ...]:
    """HubSpot's words as code compares them: lower case, single spaces, each once."""
    found = [" ".join(item.casefold().split()) for item in value]
    if any(not item for item in found):
        raise ValueError("an empty word")
    return tuple(dict.fromkeys(found))


class _Bands(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    strong_from: int = Field(ge=1, le=100)
    fair_from: int = Field(ge=1, le=100)

    @model_validator(mode="after")
    def _in_order(self) -> Self:
        if self.fair_from >= self.strong_from:
            raise ValueError("fair_from must be less than strong_from")
        return self


NO_BLANK: Final[frozenset[str]] = frozenset()
SPAN: Final = frozenset({"span"})
ADMIN_BLANKS: Final[Mapping[str, frozenset[str]]] = {
    "missing": frozenset({"field"}),
    "missing_detail": NO_BLANK,
    "close_date_passed": SPAN,
    "close_date_passed_detail": SPAN,
    "nothing_booked": NO_BLANK,
    "nothing_booked_label": NO_BLANK,
    "nothing_booked_detail": NO_BLANK,
    "not_updated": frozenset({"field", "span"}),
    "not_updated_detail": SPAN,
}


class _AdminWords(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    missing: Words
    missing_detail: Words
    close_date_passed: Words
    close_date_passed_detail: Words
    nothing_booked: Words
    nothing_booked_label: Words
    nothing_booked_detail: Words
    not_updated: Words
    not_updated_detail: Words

    @model_validator(mode="after")
    def _blanks(self) -> Self:
        _fits(self, ADMIN_BLANKS, "admin.words")
        return self


class _Admin(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    # Our name for the field -> the days after which it is "not updated for a while".
    stale_after_days: dict[DealAge, int]
    words: _AdminWords

    @field_validator("stale_after_days")
    @classmethod
    def _days(cls, value: dict[DealAge, int]) -> dict[DealAge, int]:
        if any(isinstance(days, bool) or not 1 <= days <= 3650 for days in value.values()):
            raise ValueError("a limit must be from 1 to 3650 days")
        return value


class _Within(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    within_days: int = Field(ge=0, le=3650)
    points: int = Field(ge=1, le=100)


class _AtLeast(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    at_least: int = Field(ge=1, le=100)
    points: int = Field(ge=1, le=100)


def _falling(points: list[int], what: str) -> None:
    if any(later >= earlier for earlier, later in pairwise(points)):
        raise ValueError(f"{what}: each step must give fewer points than the one before")


class _LastContact(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    label: Words
    steps: tuple[_Within, ...] = Field(min_length=1)
    detail: Words
    detail_none: Words
    words: Words
    words_none: Words

    @model_validator(mode="after")
    def _in_order(self) -> Self:
        days = [step.within_days for step in self.steps]
        if any(later <= earlier for earlier, later in pairwise(days)):
            raise ValueError("last_contact: each step must allow more days than the one before")
        _falling([step.points for step in self.steps], "last_contact")
        return self

    @property
    def most(self) -> int:
        return self.steps[0].points

    def points(self, days: int | None) -> int:
        """The points for a last real contact this many days ago (None: there is none)."""
        if days is None:
            return 0
        return next((step.points for step in self.steps if days <= step.within_days), 0)


class _Counted(BaseModel):
    """A part that counts something, like the meetings held."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    label: Words
    steps: tuple[_AtLeast, ...] = Field(min_length=1)
    detail_none: Words
    words: Words
    words_none: Words

    @model_validator(mode="after")
    def _in_order(self) -> Self:
        counts = [step.at_least for step in self.steps]
        if any(later >= earlier for earlier, later in pairwise(counts)):
            raise ValueError("each step must need fewer than the one before")
        _falling([step.points for step in self.steps], "a counted part")
        return self

    @property
    def most(self) -> int:
        return self.steps[0].points

    def points(self, count: int) -> int:
        return next((step.points for step in self.steps if count >= step.at_least), 0)


class _Senior(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    label: Words
    points: int = Field(ge=1, le=100)
    detail_none: Words
    words_none: Words


DAYS: Final = frozenset({"days"})
LAST_CONTACT_BLANKS: Final[Mapping[str, frozenset[str]]] = {
    "label": NO_BLANK,
    "detail": SPAN,
    "detail_none": NO_BLANK,
    "words": SPAN,
    "words_none": NO_BLANK,
}
SENIOR_BLANKS: Final[Mapping[str, frozenset[str]]] = {
    "label": DAYS,
    "detail_none": NO_BLANK,
    "words_none": DAYS,
}


def _counted_blanks(count: str) -> Mapping[str, frozenset[str]]:
    return {
        "label": DAYS,
        "detail_none": NO_BLANK,
        "words": frozenset({count, "days"}),
        "words_none": DAYS,
    }


class _Engagement(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    days: int = Field(ge=1, le=730)
    connected_outcomes: tuple[str, ...] = Field(min_length=1)
    not_held_outcomes: tuple[str, ...] = ()
    last_contact: _LastContact
    meetings: _Counted
    people: _Counted
    senior: _Senior
    not_known: Words
    # What the score says while our copy holds only one of the two (T1-5).
    no_meetings: Words
    no_calls: Words

    @field_validator("days")
    @classmethod
    def _in_our_copy(cls, value: int) -> int:
        """No further back than our copy of HubSpot's meetings reaches, as the checks."""
        return within_meetings_copy(value, "the Engagement score (engagement.days)")

    @field_validator("connected_outcomes", "not_held_outcomes")
    @classmethod
    def _compared(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        return _lower(value)

    @model_validator(mode="after")
    def _adds_up(self) -> Self:
        _fits(self.last_contact, LAST_CONTACT_BLANKS, "engagement.last_contact")
        _fits(self.meetings, _counted_blanks("meetings"), "engagement.meetings")
        _fits(self.people, _counted_blanks("people"), "engagement.people")
        _fits(self.senior, SENIOR_BLANKS, "engagement.senior")
        _fits(
            self,
            {"not_known": NO_BLANK, "no_meetings": NO_BLANK, "no_calls": NO_BLANK},
            "engagement",
        )
        if self.most != 100:
            raise ValueError(
                f"the Engagement score's parts add up to {self.most} points, and must add up to 100"
            )
        return self

    @property
    def most(self) -> int:
        return self.last_contact.most + self.meetings.most + self.people.most + self.senior.points


class ScoreRules(BaseModel):
    """scores.yaml, checked."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    bands: _Bands
    admin: _Admin
    engagement: _Engagement


def read_scores(path: Path) -> ScoreRules:
    """Reads and checks a scores file. Raises ValueError (Pydantic's) when it is wrong."""
    return ScoreRules.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))


@lru_cache
def load_scores() -> ScoreRules:
    """The scores' numbers in use, read once and checked. Restart the backend after editing
    them."""
    return read_scores(SCORES_FILE)


# --- What a score says -------------------------------------------------------------------------


class LostPoint(BaseModel):
    """One thing a score is missing, in words, with the points it got of those it could get. An
    Admin item is worth 1. No name, and none of the deal's own text."""

    model_config = ConfigDict(frozen=True)

    kind: LostKind
    field: str | None = Field(None, description="Our name for the deal field it is about, if one")
    label: str = Field(description='A few words for what it is, like "Meetings, 90 days"')
    detail: str = Field(description='What we found, like "none" or "22 days ago"')
    words: str = Field(description='The whole of it in one line, like "No meeting in 90 days"')
    got: int
    of: int


class Score(BaseModel):
    """One score: its value from 0 to 100, its band, and what it lost. `value` and `band` are
    None when it can't be judged yet, and `note` then says why."""

    model_config = ConfigDict(frozen=True)

    value: int | None
    band: Band | None
    got: int = Field(description="Admin: the checklist items done. Engagement: its points")
    of: int = Field(
        description="Admin: the items that could be judged. Engagement: the points of the parts "
        "that could be judged, 100 when all four could"
    )
    lost: tuple[LostPoint, ...] = ()
    note: str | None = Field(
        None,
        description="Why it has no value. With a value: what it couldn't count, like meetings "
        "while our copy holds none",
    )


class FieldAge(BaseModel):
    """When one deal field last changed in HubSpot, and whether that is too long ago."""

    model_config = ConfigDict(frozen=True)

    id: DealAge
    label: str
    changed_on: date | None = Field(None, description="None: our copy has no age for it yet")
    days: int | None = Field(None, description="Days since it changed")
    limit_days: int | None = Field(None, description="None: the field has no limit")
    stale: bool = Field(description="It has a value, and last changed more than its limit ago")


class DealScores(BaseModel):
    """Both scores of one deal, and its four field ages."""

    model_config = ConfigDict(frozen=True)

    admin: Score
    engagement: Score
    stale: tuple[FieldAge, ...]


def band_of(value: int, rules: ScoreRules | None = None) -> Band:
    bands = (rules or load_scores()).bands
    if value >= bands.strong_from:
        return "strong"
    return "fair" if value >= bands.fair_from else "weak"


def share(done: int, of: int) -> int:
    """`done` of `of` as a whole number from 0 to 100, a half rounded up. Nothing to judge: 0."""
    return (done * 200 + of) // (2 * of) if of > 0 else 0


def _label(words: str) -> str:
    """A field's words with a capital first letter: "next step" reads "Next step"."""
    return words[:1].upper() + words[1:]


def _field_words(name: str, playbook: Playbook) -> str:
    return playbook.fields.get(name) or name.replace("_", " ")


def _some(count: int, one: str, many: str) -> str:
    """A count in a sentence: "one person", "3 people". One is a word, as the checks write it
    ("Only one person reached in 90 days"), so a check and a lost point say the same thing."""
    return f"one {one}" if count == 1 else f"{count} {many}"


# --- Field ages --------------------------------------------------------------------------------


def field_ages(
    facts: DealFacts,
    *,
    today: date,
    rules: ScoreRules | None = None,
    playbook: Playbook | None = None,
) -> tuple[FieldAge, ...]:
    """The four fields' ages, in a fixed order. A field is "not updated for a while" (`stale`)
    when it has a value and last changed more than its limit ago. An empty field is never stale:
    it is missing. A field with no limit (the amount, the close date) is never stale either."""
    rules = rules or load_scores()
    playbook = playbook or load_playbook()
    found: list[FieldAge] = []
    for name in DEAL_AGES:
        changed = facts.field_changed.get(name)
        days = max((today - changed).days, 0) if changed is not None else None
        limit = rules.admin.stale_after_days.get(name)
        found.append(
            FieldAge(
                id=name,
                label=_label(_field_words(name, playbook)),
                changed_on=changed,
                days=days,
                limit_days=limit,
                stale=limit is not None
                and days is not None
                and days > limit
                and filled(facts, name),
            )
        )
    return tuple(found)


# --- The Admin score ---------------------------------------------------------------------------


def admin_score(
    facts: DealFacts,
    *,
    today: date,
    rules: ScoreRules | None = None,
    playbook: Playbook | None = None,
) -> Score:
    """The share of the deal's checklist that's done. See the module's words for the items."""
    rules = rules or load_scores()
    playbook = playbook or load_playbook()
    words = rules.admin.words
    done = 0
    lost: list[LostPoint] = []

    def miss(kind: LostKind, name: str | None, label: str, detail: str, line: str) -> None:
        lost.append(
            LostPoint(kind=kind, field=name, label=label, detail=detail, words=line, got=0, of=1)
        )

    # Each must-have for the stage.
    for name in playbook.play(facts.pipeline, facts.stage).must_have:
        field = _field_words(name, playbook)
        if filled(facts, name):
            done += 1
        else:
            miss(
                "missing",
                name,
                _label(field),
                words.missing_detail,
                words.missing.format(field=field),
            )
    # The close date not passed. With no close date there is nothing to judge here.
    if facts.close_date is not None:
        if facts.close_date >= today:
            done += 1
        else:
            late = span((today - facts.close_date).days)
            miss(
                "close_date_passed",
                "close_date",
                _label(_field_words("close_date", playbook)),
                words.close_date_passed_detail.format(span=late),
                words.close_date_passed.format(span=late),
            )
    # Something booked ahead: a next activity date today or later.
    if facts.next_activity is not None and facts.next_activity >= today:
        done += 1
    else:
        miss(
            "nothing_booked",
            "next_activity",
            words.nothing_booked_label,
            words.nothing_booked_detail,
            words.nothing_booked,
        )
    # Each field with a limit, changed within its days. No age, or no value: not judged.
    for age in field_ages(facts, today=today, rules=rules, playbook=playbook):
        if age.limit_days is None or age.days is None or not filled(facts, age.id):
            continue
        if not age.stale:
            done += 1
            continue
        field, since = _field_words(age.id, playbook), span(age.days)
        miss(
            "not_updated",
            age.id,
            age.label,
            words.not_updated_detail.format(span=since),
            words.not_updated.format(field=field, span=since),
        )
    judged = done + len(lost)
    value = share(done, judged)
    return Score(value=value, band=band_of(value, rules), got=done, of=judged, lost=tuple(lost))


# --- The Engagement score ----------------------------------------------------------------------


def engagement_score(
    facts: EngagementFacts | None, *, today: date, rules: ScoreRules | None = None
) -> Score:
    """Out of 100, from the calls and meetings with the deal's company. `facts` None: our copy
    holds no calls and no meetings at all, so there is no value, only why."""
    rules = rules or load_scores()
    part = rules.engagement
    if facts is None:
        return Score(value=None, band=None, got=0, of=part.most, note=part.not_known)
    since = today - timedelta(days=part.days)
    lost: list[LostPoint] = []
    total = 0
    judged = 0

    def add(kind: LostKind, label: str, got: int, of: int, detail: str, line: str) -> None:
        nonlocal total, judged
        total += got
        judged += of
        if got < of:
            lost.append(
                LostPoint(kind=kind, label=label, detail=detail, words=line, got=got, of=of)
            )

    # The last real contact: a connected call or a held meeting.
    last = facts.last_contact
    ago = max((today - last).days, 0) if last is not None else None
    add(
        "last_contact",
        part.last_contact.label,
        part.last_contact.points(ago),
        part.last_contact.most,
        part.last_contact.detail_none
        if ago is None
        else part.last_contact.detail.format(span=span(ago)),
        part.last_contact.words_none
        if ago is None
        else part.last_contact.words.format(span=span(ago)),
    )
    # Meetings held in the look-back. While our copy holds no meetings at all, this part isn't
    # judged: none in the copy is not none held, so it leaves both sides of the share.
    held = facts.meetings_since(since)
    meetings = _some(held, "meeting", "meetings")
    if facts.meetings_known:
        add(
            "meetings",
            part.meetings.label.format(days=part.days),
            part.meetings.points(held),
            part.meetings.most,
            str(held) if held else part.meetings.detail_none,
            part.meetings.words.format(meetings=meetings, days=part.days)
            if held
            else part.meetings.words_none.format(days=part.days),
        )
    # Client people reached in the look-back.
    reached = facts.people_since(since)
    people = _some(len(reached), "person", "people")
    add(
        "people",
        part.people.label.format(days=part.days),
        part.people.points(len(reached)),
        part.people.most,
        str(len(reached)) if reached else part.people.detail_none,
        part.people.words.format(people=people, days=part.days)
        if reached
        else part.people.words_none.format(days=part.days),
    )
    # A senior person among them.
    senior = any(person.senior for person in reached)
    add(
        "senior",
        part.senior.label.format(days=part.days),
        part.senior.points if senior else 0,
        part.senior.points,
        part.senior.detail_none,
        part.senior.words_none.format(days=part.days),
    )
    # The share of the points that could be judged: the points themselves when all four could.
    value = share(total, judged)
    note = None if facts.whole else part.no_meetings if facts.calls_known else part.no_calls
    return Score(
        value=value, band=band_of(value, rules), got=total, of=judged, lost=tuple(lost), note=note
    )


def score_deal(
    facts: DealFacts,
    *,
    today: date,
    rules: ScoreRules | None = None,
    playbook: Playbook | None = None,
) -> DealScores:
    """Both scores and the field ages of one deal. `today` is the Melbourne day."""
    rules = rules or load_scores()
    playbook = playbook or load_playbook()
    return DealScores(
        admin=admin_score(facts, today=today, rules=rules, playbook=playbook),
        engagement=engagement_score(facts.engagement, today=today, rules=rules),
        stale=field_ages(facts, today=today, rules=rules, playbook=playbook),
    )
