"""The gaps in HubSpot on one deal, and the task that hands them to its owner (PLAN-V40 choices
17 and 18). Free and pure: no AI, no database and no HubSpot call. `send.py` sends the task.

- **Three kinds of gap,** in this order: **Missing** (a must-have of the deal's stage that is
  empty, from the playbook), **Not updated for a while** (a filled field that last changed in
  HubSpot longer ago than its limit, from the field ages) and **Doesn't match** (a field the
  deal's ready review says a call or the research disagrees with).
- **Each field once.** An empty field is only missing. A field that is both not updated and
  doesn't match is listed under Doesn't match, which says more.
- **A doesn't-match line can go out of date,** because a review is kept for 7 days. It is left
  out once the field is empty, or once HubSpot changed the field after the review began (it
  read the deal then), to the second (T2-5, finding 10), for the four fields whose age we read.
  A field we don't age (like the risks) keeps its line until the next review (TBC: the review
  doesn't keep the value it saw yet, so a change to such a field can't be told).
- **The one line** (`sentence`): "HubSpot needs 4 fixes: amount, next step, overview, close
  date." With no gap: "HubSpot is up to date."
- **The task** (`task_body`): "Fix 4 things on {deal} in HubSpot", one line a gap, due in 2
  working days (TBC, A6). Its words are made here, never by AI. A doesn't-match line is the
  only AI sentence that may go into HubSpot (T2-5, finding 3): only when it rests on calls and
  HubSpot's own facts, with every web address taken out ("[link left out]"). A line that cites
  the research report gets code's words: "Our research disagrees. See the deal in Contour HQ."
  So no research words, and no link AI wrote, reach a HubSpot task. The page's rows keep the
  review's own sentence: each person sees what their ticks allow.

Nothing here writes to a log.
"""

import re
from collections.abc import Mapping, Sequence
from datetime import date, datetime, timedelta
from typing import Final, Literal

from pydantic import Field

from apps.companies.deals.playbook import MissingField
from apps.companies.deals.review import LETTERS, ReviewBody
from apps.companies.deals.scores import FieldAge
from apps.companies.deals.verdict import short_day
from apps.companies.facts import LINK_GONE
from core.api.models import OutModel

GapKind = Literal["missing", "not_updated", "doesnt_match"]
# The groups' names on screen and in the task, in the order they show.
GROUPS: Final[dict[GapKind, str]] = {
    "missing": "Missing",
    "not_updated": "Not updated for a while",
    "doesnt_match": "Doesn't match",
}
MISSING_WORDS: Final = "Empty. Needed at this stage."
UP_TO_DATE: Final = "HubSpot is up to date."
DUE_WORKING_DAYS: Final = 2  # TBC, A6
SUBJECT_MAX_CHARS: Final = 200  # the task route's limit
BODY_MAX_CHARS: Final = 2_000  # the task route's limit
LINE_MAX_CHARS: Final = 300  # one gap's words in the task
DAYS_UNTIL_MONTHS: Final = 90  # "70 days ago", then "4 months ago"
# A doesn't-match line in the task (T2-5, finding 3). A fact from the research report has an id
# like R1. A line that cites one never carries its words into HubSpot.
RESEARCH_SOURCE: Final = re.compile(rf"{LETTERS['report']}\d+")
RESEARCH_WORDS: Final = "Our research disagrees. See the deal in Contour HQ."
CALL_WORDS: Final = "A call disagrees. See the deal in Contour HQ."  # nothing left but links
# A web address, wherever AI wrote one: with a scheme (https://, or any other), with www., a
# host and a path (northwind.example/fix), or a host alone on a common web ending (northwind.com.au,
# evil.example). Every repeat has an upper limit, so a long line can't hold up the backend.
WEB_ADDRESS: Final = re.compile(
    r"(?:\b[a-z][a-z0-9+.-]{0,20}://|\bwww\.)\S{0,2000}"
    r"|\b(?:[a-z0-9-]{1,63}\.){1,10}[a-z]{2,24}/\S{0,2000}"
    r"|\b(?:[a-z0-9-]{1,63}\.){1,10}"
    r"(?:com|net|org|edu|gov|io|co|au|nz|uk|info|biz|app|dev|ai|me|site|online|example)\b",
    re.IGNORECASE,
)


class DealGap(OutModel):
    """One thing to fix on the deal in HubSpot."""

    kind: GapKind = Field(
        description="missing (empty, and the stage needs it), not_updated (filled, and last "
        "changed longer ago than its limit) or doesnt_match (a call or the research disagrees)"
    )
    field: str = Field(description="Our name for the field, like amount", examples=["amount"])
    label: str = Field(description="The field in words", examples=["Amount"])
    words: str = Field(
        description="The row's words: 'Empty. Needed at this stage.', 'Last changed 12 Oct, 70 "
        "days ago.', or the review's own sentence for a doesnt_match",
        examples=["Last changed 12 Oct, 70 days ago."],
    )
    changed_on: date | None = Field(
        description="not_updated: the day HubSpot last changed it (Melbourne day). null otherwise"
    )
    days: int | None = Field(description="not_updated: days since it changed. null otherwise")
    sources: list[str] = Field(
        description="doesnt_match: the fact ids the review cites, as in the review's `sources`. "
        "Empty otherwise"
    )
    fill: bool = Field(
        description="true: the deal's ready review has a fill for this field, so the row's "
        "button is Fill in HubSpot. false: Open in HubSpot"
    )


class GapsTask(OutModel):
    """The task Send to {owner} makes, in words made by code, so it can be shown and copied."""

    owner_id: str = Field(description="The deal's owner in HubSpot: who the task is for")
    owner: str = Field(description="The owner's name", examples=["Mia Sample"])
    subject: str = Field(examples=["Fix 4 things on Northwind - Fitout in HubSpot"])
    body: str = Field(description="One line a gap, under its group. Plain text, with new lines")
    due: date = Field(description="In 2 working days (TBC), Melbourne time")
    can_write: bool = Field(
        description="true: Send to {owner} can be pressed. false: HubSpot can't take the task "
        "now, as far as the backend knows, so offer Copy (the subject and the body) instead"
    )
    waiting_for: str | None = Field(
        description="Why it can't be sent, in plain words. null when it can"
    )


class DealGaps(OutModel):
    """What HubSpot needs fixed on the deal, and the task that hands it to the owner."""

    items: list[DealGap] = Field(
        description="Missing first, then Not updated for a while, then Doesn't match. Each "
        "field once. Empty: nothing to fix"
    )
    sentence: str = Field(
        description="The one line: 'HubSpot needs 4 fixes: amount, next step, overview, close "
        "date.' or 'HubSpot is up to date.'"
    )
    task: GapsTask | None = Field(
        description="Send to {owner}'s task. null: hide the button (nothing to fix, the deal "
        "has no owner in HubSpot, a Viewer, or an account marked No HubSpot user)"
    )


def _capital(words: str) -> str:
    return words[:1].upper() + words[1:]


def last_changed(changed_on: date, days: int, today: date) -> str:
    """'Last changed 12 Oct, 70 days ago.' or 'Last changed 4 Aug, 4 months ago.' A day in
    another year has its year."""
    day = short_day(changed_on) + ("" if changed_on.year == today.year else f" {changed_on.year}")
    if days < DAYS_UNTIL_MONTHS:
        ago = "today" if days <= 0 else f"{days} day{'' if days == 1 else 's'} ago"
    else:
        ago = f"{days // 30} months ago"
    return f"Last changed {day}, {ago}."


def deal_gaps(
    *,
    missing: Sequence[MissingField],
    ages: Sequence[FieldAge],
    review: ReviewBody | None,
    review_made: datetime | None,
    today: date,
    changed_at: Mapping[str, datetime] | None = None,
) -> list[DealGap]:
    """The deal's gaps, in the groups' order, each field once. `review`: the deal's ready
    review as this person may see it, or None. `review_made`: when that review began (it read
    the deal then). `changed_at`: when each aged field last changed in HubSpot, to the second,
    by our name (`mapping.read_field_ages`). None: not known, so no line is left out for it."""
    fills = {fill.field for fill in review.fills} if review is not None else set()
    empty = {field.id for field in missing}
    changed = changed_at or {}

    mismatches: list[DealGap] = []
    for line in review.doesnt_match if review is not None else ():
        if line.field in empty or any(gap.field == line.field for gap in mismatches):
            continue
        since = changed.get(line.field)
        if review_made is not None and since is not None and since > review_made:
            continue  # HubSpot changed the field after the review read it: it may be answered
        mismatches.append(
            DealGap(
                kind="doesnt_match",
                field=line.field,
                label=_capital(line.label),
                words=line.text,
                changed_on=None,
                days=None,
                sources=list(line.sources),
                fill=False,  # the field has a value, and Contour never changes a filled field
            )
        )
    named = {gap.field for gap in mismatches}

    found = [
        DealGap(
            kind="missing",
            field=field.id,
            label=_capital(field.label),
            words=MISSING_WORDS,
            changed_on=None,
            days=None,
            sources=[],
            fill=field.id in fills,
        )
        for field in missing
    ]
    found += [
        DealGap(
            kind="not_updated",
            field=age.id,
            label=_capital(age.label),
            words=last_changed(age.changed_on, age.days, today),
            changed_on=age.changed_on,
            days=age.days,
            sources=[],
            fill=False,
        )
        for age in ages
        if age.stale
        and age.changed_on is not None
        and age.days is not None
        and age.id not in empty
        and age.id not in named
    ]
    return found + mismatches


def _short(label: str) -> str:
    """A field's name inside the one line: lower case, and "deal overview" reads "overview"."""
    words = label.lower()
    return words.removeprefix("deal ") or words


def sentence(gaps: Sequence[DealGap]) -> str:
    if not gaps:
        return UP_TO_DATE
    names = ", ".join(_short(gap.label) for gap in gaps)
    return f"HubSpot needs {len(gaps)} fix{'' if len(gaps) == 1 else 'es'}: {names}."


def due_day(today: date, working_days: int = DUE_WORKING_DAYS) -> date:
    """`working_days` working days after `today`: Saturdays and Sundays aren't counted. Public
    holidays are (TBC, A6)."""
    day = today
    left = working_days
    while left > 0:
        day += timedelta(days=1)
        if day.weekday() < 5:
            left -= 1
    return day


def _cut(words: str, most: int) -> str:
    words = " ".join(words.split())
    return words if len(words) <= most else words[: most - 1].rstrip() + "…"


def task_subject(deal_name: str, count: int) -> str:
    """'Fix 4 things on {deal} in HubSpot', with a long deal name cut to fit the task."""
    start = f"Fix {count} thing{'' if count == 1 else 's'} on "
    end = " in HubSpot"
    room = SUBJECT_MAX_CHARS - len(start) - len(end)
    return f"{start}{_cut(deal_name, room) or 'this deal'}{end}"


def without_links(words: str) -> str:
    """The words with every web address taken out: each one reads "[link left out]"."""
    return WEB_ADDRESS.sub(LINK_GONE, words)


def task_words(gap: DealGap) -> str:
    """A gap's words as the HubSpot task says them (T2-5, finding 3). Code's own words go as
    they are. A doesn't-match line keeps the review's sentence only when it rests on calls and
    HubSpot's own facts (a meeting is one of those), with every web address taken out; a line
    that cites the research report says "Our research disagrees. See the deal in Contour HQ."
    A sentence that was only web addresses says a call disagrees instead."""
    if gap.kind != "doesnt_match":
        return gap.words
    if any(RESEARCH_SOURCE.fullmatch(source) for source in gap.sources):
        return RESEARCH_WORDS
    words = without_links(gap.words)
    if not any(letter.isalpha() for letter in words.replace(LINK_GONE, "")):
        return CALL_WORDS
    return words


def task_body(gaps: Sequence[DealGap]) -> str:
    """One line a gap, under its group's name, in the groups' order, in the task's own words
    (`task_words`)."""
    parts: list[str] = []
    for kind, title in GROUPS.items():
        lines = [
            f"- {gap.label}. {_cut(task_words(gap), LINE_MAX_CHARS)}"
            for gap in gaps
            if gap.kind == kind
        ]
        if lines:
            parts.append("\n".join([f"{title}:", *lines]))
    return "\n\n".join(parts)[:BODY_MAX_CHARS]


NO_OWNER_ACTIVE: Final = (
    "{owner} isn't an active HubSpot user, so a task can't go to them. Copy the list instead."
)


def gaps_task(
    gaps: Sequence[DealGap],
    *,
    deal_name: str,
    owner_id: str | None,
    owner: str | None,
    owner_active: bool,
    may_send: bool,
    waiting_for: str | None,
    today: date,
) -> GapsTask | None:
    """Send to {owner}'s task, or None when the button is hidden: nothing to fix, no owner on
    the deal, or a person who may not send (`may_send` false: a Viewer, or an account marked No
    HubSpot user). `waiting_for`: why HubSpot can't be written now, or None when it can. An
    owner who isn't active in HubSpot can't be given a task either, so Copy is offered."""
    if not gaps or owner_id is None or not may_send:
        return None
    name = owner or f"HubSpot owner {owner_id}"
    if not owner_active:
        waiting_for = NO_OWNER_ACTIVE.format(owner=name)
    return GapsTask(
        owner_id=owner_id,
        owner=name,
        subject=task_subject(deal_name, len(gaps)),
        body=task_body(gaps),
        due=due_day(today),
        can_write=waiting_for is None,
        waiting_for=waiting_for,
    )
