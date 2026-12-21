"""Where the meeting's week stands (PLAN-V38 choices 15, 21 and 41): the Now tile, Home's card and
Today's items all read it from here, so they always agree.

- **The week** (`read_week`): the meeting it is heading to and when it starts, the open meeting,
  the last one that ended, and where today is (`cycle.py`).
- **The list's standing** (`read_standing`): each project on the list, who owns its update, and
  whether it is ready (`rules.py`). Who owns a project taken off the list is read the same way
  (`owners_of`), for its Undo.
- **Now** (`now_for`): the counts for one person, and this quarter's total for Home's card
  (`quarter.py`, PLAN-V38 T7-2).

Fixed rules: Contour HQ's own tables and its copy of HubSpot only. No AI and no HubSpot request,
because Home and Today open often. It never writes.
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import (
    action_store,
    fields,
    meeting_store,
    project_store,
    quarter,
    team_store,
    update_store,
)
from apps.strategy_meeting.cycle import (
    MeetingFacts,
    Phase,
    Schedule,
    next_meeting,
    schedule_of,
    starts_at,
    today_of,
    week_of,
    where_today,
)
from apps.strategy_meeting.project_store import OnList
from apps.strategy_meeting.rules import READY_WORDS, is_ready, owners
from apps.strategy_meeting.schemas import StrategyNowOut
from apps.strategy_meeting.tables import Meeting
from core.config import Settings

JOIN: Final = "strategy_meeting.join"
RUN: Final = "strategy_meeting.run"


@dataclass(frozen=True)
class Week:
    """The meeting's week as it stands now."""

    schedule: Schedule
    today: date  # Melbourne's
    facts: MeetingFacts
    meeting_on: date  # the meeting the week is heading to
    meeting_at: datetime  # when it starts by the settings, in UTC
    open: Meeting | None
    last: Meeting | None  # the meeting that ended last

    def phase(self, *, runs: bool) -> Phase:
        return where_today(self.schedule, self.today, self.facts, runs=runs)


@dataclass(frozen=True)
class Standing:
    """One project on the list: who owns its update, and whether it is ready."""

    project_id: uuid.UUID
    owners: frozenset[uuid.UUID]
    ready: bool


async def read_week(session: AsyncSession, settings: Settings, now: datetime) -> Week:
    schedule = schedule_of(settings)
    today = today_of(now)
    opened = await meeting_store.open_meeting(session)
    last = await meeting_store.last_ended(session)
    facts = MeetingFacts(
        open_on=opened.meeting_on if opened is not None else None,
        last_held_on=last.meeting_on if last is not None else None,
        minutes_waiting=last is not None and last.minutes_sent_at is None,
    )
    meeting_on = next_meeting(schedule, today, facts)
    return Week(
        schedule=schedule,
        today=today,
        facts=facts,
        meeting_on=meeting_on,
        meeting_at=starts_at(schedule, meeting_on),
        open=opened,
        last=last,
    )


def _cr_rep_owner(value: str | None, by_name: Mapping[str, str]) -> str | None:
    """A Client relations rep as the copy has it: HubSpot's owner id, or the owner's name."""
    if not value:
        return None
    text = value.strip()
    if text.isascii() and text.isdigit():
        return text
    return by_name.get(text.lower())


async def owners_of(
    session: AsyncSession, settings: Settings, items: Sequence[OnList]
) -> dict[uuid.UUID, frozenset[uuid.UUID]]:
    """Who owns each project's update (choice 3), on the list or taken off it: the accounts of its
    deal's HubSpot owner and of its Client relations rep."""
    if not items:
        return {}
    linked = await team_store.linked(session)
    with_hubspot = {account for accounts in linked.values() for account in accounts}
    cr_rep = fields.place(settings, "cr_rep")
    by_name = await team_store.owner_ids_by_name(session) if cr_rep.hubspot else {}
    found: dict[uuid.UUID, frozenset[uuid.UUID]] = {}
    for item in items:
        project, deal = item.project, item.deal
        mapped_rep = (
            fields.copy_value(deal, cr_rep.hubspot)
            if cr_rep.hubspot is not None and deal is not None
            else None
        )
        found[project.id] = owners(
            deal.owner_id if deal is not None else None,
            _cr_rep_owner(mapped_rep, by_name),
            project.cr_rep_id if cr_rep.hubspot is None else None,
            linked,
            with_hubspot,
        )
    return found


async def read_standing(session: AsyncSession, settings: Settings, week: Week) -> list[Standing]:
    """Every project on the list, its owners and whether it is ready."""
    listed = await project_store.on_list(session)
    if not listed:
        return []
    owned = await owners_of(session, settings, listed)
    saved = await update_store.last_saved(session, [item.project.id for item in listed])
    last_meeting_at = week.last.ended_at if week.last is not None else None
    return [
        Standing(
            project_id=item.project.id,
            owners=owned[item.project.id],
            ready=is_ready(
                saved_at=saved.get(item.project.id),
                last_meeting_at=last_meeting_at,
                new_at=item.deal.last_activity if item.deal is not None else None,
            ),
        )
        for item in listed
    ]


def people_counts(standing: list[Standing]) -> tuple[int, int]:
    """How many people own a project on the list, and how many of them have every one ready."""
    people: dict[uuid.UUID, bool] = {}
    for item in standing:
        for person in item.owners:
            people[person] = people.get(person, True) and item.ready
    return len(people), sum(1 for ready in people.values() if ready)


async def to_check_of(session: AsyncSession, mine: list[Standing], meeting_on: date) -> int:
    """My updates that wait for me (choice 1, PLAN-V38 T3-2): each of my projects that isn't
    ready, whether its draft is written yet or not, and each one HubSpot didn't take (Try again).
    The Now tile and the side menu's count both read it."""
    waiting = sum(1 for item in mine if not item.ready)
    failed = await update_store.not_saved(
        session, [item.project_id for item in mine if item.ready], meeting_on
    )
    return waiting + len(failed)


async def now_for(
    session: AsyncSession,
    settings: Settings,
    now: datetime,
    *,
    user_id: uuid.UUID | None,
    runs: bool,
) -> StrategyNowOut:
    """The Now tile for one person (`runs`: the Run tick, and not a Viewer). With sign-in off
    there is nobody, so nothing is "mine"."""
    week = await read_week(session, settings, now)
    standing = await read_standing(session, settings, week)
    mine = [item for item in standing if user_id is not None and user_id in item.owners]
    people, people_ready = people_counts(standing)
    to_check = await to_check_of(session, mine, week.meeting_on)
    monday, sunday = week_of(week.today)
    actions = (
        await action_store.due_between(session, user_id, monday, sunday)
        if user_id is not None
        else 0
    )
    return StrategyNowOut(
        phase=week.phase(runs=runs),
        meeting_on=week.meeting_on,
        meeting_at=week.meeting_at,
        meeting_open=week.open is not None,
        projects=len(standing),
        ready=sum(1 for item in standing if item.ready),
        quarter_cents=await quarter.quarter_cents(session, settings, week.today),
        people=people,
        people_ready=people_ready,
        mine=len(mine),
        mine_ready=sum(1 for item in mine if item.ready),
        to_check=to_check,
        minutes_to_send=runs and week.facts.minutes_waiting,
        my_actions_this_week=actions,
        can_run=runs,
        ready_words=READY_WORDS,
    )
