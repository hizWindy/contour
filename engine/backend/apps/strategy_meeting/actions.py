"""The Actions page (PLAN-V38 T5-1, choice 29): who does what, by when, from the actions agreed in
the strategy meeting. Actions come only from meetings, so there is no "Add action" here.

- **Mine or Everyone,** each with its open count, then three tabs: To do now (late, then due this
  week), Later and Done (since the older of the last two meetings).
- **Four tiles** for the view: Late (with "Close both" over the late ones a newer action
  replaces), Due this week, Looks done (with "Mark 2 done") and Done on time ("26 of 32" since
  the first meeting, and "5 of 7" from the last one).
- **Each row:** the action, where it's from ("Northwind · from the 9 Dec meeting"), its owner,
  the date mark, its HubSpot task in words when it has none yet or it was deleted, "Looks done"
  with its proof, the newer action that replaces it, and AI task 9's head start (Part 6,
  `head_start_view.py`), which the Due this week tile counts ("AI has a head start on 4.").
- **A search** (PLAN-V40 T6-4, choice 44): the tab's rows where each word is in the action's
  words, its project, its company or its owner, on every page. The tiles, Mine and Everyone and
  the tabs' counts keep counting every action; `total`, `tab_total` and each tab's `found` are
  for "Showing 3 of 24 actions."

The rules are code (`action_rules.py`). It reads Contour HQ's own tables and its copy of HubSpot:
no AI and no HubSpot request when the page opens. A person may change their own actions, or
anyone's with the Run tick, and never as a Viewer.
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Final, cast

from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import action_store, head_start_view, team_store
from apps.strategy_meeting.action_rules import (
    Group,
    Status,
    Tab,
    Tally,
    close_button,
    done_since,
    done_tab_words,
    from_words,
    group_of,
    last_meeting_on,
    late_words,
    later_tab_words,
    looks_count_words,
    looks_words,
    mark_button,
    mark_of,
    now_tab_words,
    on_time,
    on_time_words,
    replaced_words,
    replacements,
    tally,
    week_words,
)
from apps.strategy_meeting.action_store import Fact, Row
from apps.strategy_meeting.cycle import MELBOURNE, today_of
from apps.strategy_meeting.head_start_view import HeadStartLook
from apps.strategy_meeting.schemas import (
    StrategyActionMarkOut,
    StrategyActionOut,
    StrategyActionsOut,
    StrategyActionTabOut,
    StrategyActionTilesOut,
    StrategyActionView,
    StrategyHeadStartOut,
    StrategyLateTileOut,
    StrategyLooksDoneOut,
    StrategyLooksDoneTileOut,
    StrategyOnTimeOut,
    StrategyOnTimeTileOut,
    StrategyPersonOut,
    StrategyReplacedByOut,
    StrategyTaskState,
    StrategyWeekTileOut,
)

PAGE_WORDS: Final = (
    "Everything agreed in strategy meetings. Each one is a HubSpot task, so ticking it here also "
    "ticks it on Tasks."
)
NO_TASK_OPEN: Final = (
    "Its HubSpot task is made when the minutes are sent. Until then, a tick stays in Contour HQ."
)
# Done before its minutes went: the send makes its task, then ticks it done (PLAN-V38 FB item 7).
NO_TASK_DONE: Final = "When the minutes are sent, its HubSpot task is made and ticked done."
# Its minutes went, but couldn't make its task (its person has no HubSpot user, or no deal).
NOT_MADE_OPEN: Final = (
    "It has no HubSpot task: the minutes couldn't make one. A tick stays in Contour HQ."
)
NOT_MADE_DONE: Final = "Done in Contour HQ only: the minutes couldn't make its HubSpot task."
GONE_OPEN: Final = (
    "Its HubSpot task isn't there any more: it may have been deleted in HubSpot. A tick stays "
    "in Contour HQ."
)
GONE_DONE: Final = "Done in Contour HQ only: its HubSpot task was deleted in HubSpot."
GONE_CLOSED: Final = "Closed in Contour HQ only: its HubSpot task was deleted in HubSpot."
EARLIEST: Final = datetime.min.replace(tzinfo=UTC)


@dataclass(frozen=True)
class Viewer:
    """Who is looking, and what they may change. Sign-in off: nobody, and anything."""

    user_id: uuid.UUID | None
    runs: bool  # the Run tick, and not a Viewer: anyone's actions
    may_own: bool  # a Strategy meeting tick, and not a Viewer: their own actions
    head_starts: HeadStartLook | None = None  # None: rows show no head start (Part 6)

    def may_change(self, owner_id: uuid.UUID | None) -> bool:
        if self.runs:
            return True
        return self.may_own and self.user_id is not None and owner_id == self.user_id


def task_state(row: Row) -> StrategyTaskState:
    if row.action.hubspot_task_id is None:
        return "none"
    return "gone" if row.action.task_gone_at is not None else "sent"


def task_words(state: StrategyTaskState, *, status: str, minutes_sent: bool) -> str | None:
    """What happens to its task, in plain words, when it isn't plain sent. A closed action with
    no task needs none: the minutes never make one for it."""
    if state == "none":
        if status == "closed":
            return None
        if minutes_sent:
            return NOT_MADE_OPEN if status == "open" else NOT_MADE_DONE
        return NO_TASK_OPEN if status == "open" else NO_TASK_DONE
    if state == "gone":
        if status == "open":
            return GONE_OPEN
        return GONE_CLOSED if status == "closed" else GONE_DONE
    return None


def _person(person_id: uuid.UUID | None, name: str | None) -> StrategyPersonOut | None:
    if person_id is None or not name:
        return None
    return StrategyPersonOut(id=person_id, name=name)


def _proof(row: Row) -> StrategyLooksDoneOut | None:
    """Its "Looks done", while it shows: open, found, and Not yet wasn't pressed since."""
    action = row.action
    if action.status != "open" or action.looks_done is None or action.looks_done_at is None:
        return None
    dismissed = action.looks_done_dismissed_at
    if dismissed is not None and dismissed >= action.looks_done_at:
        return None
    return StrategyLooksDoneOut(proof=action.looks_done, found_at=action.looks_done_at)


def row_out(
    row: Row,
    *,
    today: date,
    viewer: Viewer,
    replaced_by: Row | None,
    head_start: StrategyHeadStartOut | None = None,
) -> StrategyActionOut:
    """One action as its row shows it (see the module text)."""
    action = row.action
    status = cast(Status, action.status)  # the table's own check keeps it one of the three
    state = task_state(row)
    done_on = action.done_at.astimezone(MELBOURNE).date() if action.done_at else None
    newer = (
        StrategyReplacedByOut(
            id=replaced_by.action.id,
            what=replaced_by.action.what,
            meeting_on=replaced_by.meeting_on,
            words=replaced_words(replaced_by.meeting_on, replaced_by.action.what, today),
        )
        if replaced_by is not None and status != "done"
        else None
    )
    mark = mark_of(status, action.due_on, today, in_hubspot=state == "sent")
    return StrategyActionOut(
        id=action.id,
        what=action.what,
        company=row.company_name,
        project=row.deal_name,
        project_id=action.project_id,
        hubspot_deal_id=action.hubspot_deal_id,
        meeting_id=action.meeting_id,
        meeting_on=row.meeting_on,
        from_words=from_words(row.company_name or row.deal_name, row.meeting_on, today),
        owner=_person(action.owner_id, row.owner_name),
        mine=viewer.user_id is not None and action.owner_id == viewer.user_id,
        due_on=action.due_on,
        status=status,
        group=group_of(status, action.due_on, today),
        mark=StrategyActionMarkOut(kind=mark.kind, words=mark.words),
        done_at=action.done_at,
        done_by=_person(action.done_by, row.done_by_name),
        on_time=on_time(status, action.due_on, done_on),
        task=state,
        task_words=task_words(state, status=status, minutes_sent=row.minutes_sent),
        looks_done=_proof(row),
        replaced_by=newer,
        can_change=viewer.may_change(action.owner_id),
        head_start=head_start if status == "open" else None,
    )


def _outs(
    ids: Sequence[uuid.UUID],
    found: Mapping[uuid.UUID, Row],
    replaced: Mapping[uuid.UUID, uuid.UUID],
    *,
    today: date,
    viewer: Viewer,
    heads: Mapping[uuid.UUID, StrategyHeadStartOut],
) -> list[StrategyActionOut]:
    return [
        row_out(
            found[action_id],
            today=today,
            viewer=viewer,
            replaced_by=found.get(replaced[action_id]) if action_id in replaced else None,
            head_start=heads.get(action_id),
        )
        for action_id in ids
        if action_id in found
    ]


async def _heads(
    session: AsyncSession, viewer: Viewer, ids: Sequence[uuid.UUID], now: datetime
) -> dict[uuid.UUID, StrategyHeadStartOut]:
    """The head starts these actions show now (Part 6): read from the table, never asked of AI."""
    return await head_start_view.read(
        session, viewer.head_starts, ids, now=now, viewer_id=viewer.user_id
    )


async def outs(
    session: AsyncSession, ids: Sequence[uuid.UUID], *, now: datetime, viewer: Viewer
) -> dict[uuid.UUID, StrategyActionOut]:
    """These actions as their rows show them now, by id. One that isn't there is left out."""
    today = today_of(now)
    replaced = replacements([fact.rules() for fact in await action_store.facts(session)], today)
    wanted = list(dict.fromkeys(ids))
    newer = [replaced[action_id] for action_id in wanted if action_id in replaced]
    found = await action_store.rows(session, [*wanted, *newer])
    heads = await _heads(session, viewer, wanted, now)
    return {
        out.id: out
        for out in _outs(wanted, found, replaced, today=today, viewer=viewer, heads=heads)
    }


async def replacer_of(
    session: AsyncSession, action_id: uuid.UUID, now: datetime
) -> uuid.UUID | None:
    """The newer action that replaces this one now, by the rules. None: nothing replaces it."""
    every = await action_store.facts(session)
    return replacements([fact.rules() for fact in every], today_of(now)).get(action_id)


# --- The page ------------------------------------------------------------------------------------


def _order(tab: Tab, facts: list[Fact]) -> list[Fact]:
    """To do now and Later: the soonest due first (so the late ones lead). Done: newest first."""
    if tab == "done":
        return sorted(facts, key=lambda fact: (fact.done_at or EARLIEST, fact.id.hex), reverse=True)
    return sorted(facts, key=lambda fact: (fact.due_on, fact.meeting_on, fact.made_at, fact.id.hex))


def _in_done_tab(fact: Fact, since: date | None) -> bool:
    return since is not None and fact.done_on is not None and fact.done_on >= since


async def _names(session: AsyncSession, ids: Sequence[uuid.UUID | None]) -> dict[uuid.UUID, str]:
    accounts = await team_store.by_ids(session, [person for person in ids if person is not None])
    return {account.id: account.name for account in accounts}


async def page(
    session: AsyncSession,
    now: datetime,
    *,
    viewer: Viewer,
    view: StrategyActionView,
    tab: Tab,
    limit: int,
    offset: int,
    ai_on: bool,
    q: str | None = None,
) -> StrategyActionsOut:
    """The Actions page for one person (see the module text). `q`: a search, which narrows the
    tab's rows and nothing else."""
    today = today_of(now)
    every = await action_store.facts(session)
    replaced = replacements([fact.rules() for fact in every], today)
    group: dict[uuid.UUID, Group] = {
        fact.id: group_of(fact.status, fact.due_on, today) for fact in every
    }
    mine = [
        fact for fact in every if viewer.user_id is not None and fact.owner_id == viewer.user_id
    ]
    shown = mine if view == "mine" else every
    since_done = done_since(fact.meeting_on for fact in every)

    def of(*groups: Group) -> list[Fact]:
        return [fact for fact in shown if group[fact.id] in groups]

    late, this_week, later = of("late"), of("this_week"), of("later")
    done = [fact for fact in of("done") if _in_done_tab(fact, since_done)]
    by_tab: dict[Tab, list[Fact]] = {"now": late + this_week, "later": later, "done": done}
    in_tab = by_tab[tab]
    # The search (PLAN-V40 T6-4): over every row of the three tabs, so a match on a later page
    # is found too. The tiles and the tabs' own counts below never read it.
    words = action_store.search_words(q)
    hits: set[uuid.UUID] | None = None
    if words:
        every_tab = [fact.id for facts in by_tab.values() for fact in facts]
        hits = await action_store.found_by(session, every_tab, words)

    def found_in(facts: list[Fact]) -> list[Fact]:
        return facts if hits is None else [fact for fact in facts if fact.id in hits]

    listed = found_in(in_tab)
    ordered = _order(tab, listed)
    page_ids = [fact.id for fact in ordered[offset : offset + limit]]
    looks = [fact for fact in shown if fact.shows_proof]
    newer = [replaced[action_id] for action_id in page_ids if action_id in replaced]
    found = await action_store.rows(session, [*page_ids, *newer, *(fact.id for fact in looks)])
    names = await _names(session, [fact.owner_id for fact in late])
    heads = await _heads(session, viewer, [*page_ids, *(fact.id for fact in this_week)], now)
    week_heads = sum(1 for fact in this_week if fact.id in heads)

    late_sorted = sorted(late, key=lambda fact: (fact.due_on, fact.id.hex))
    late_replaced = [fact for fact in late_sorted if fact.id in replaced]
    close_ids = [fact.id for fact in late_replaced if viewer.may_change(fact.owner_id)]
    owners = [names[fact.owner_id] for fact in late_sorted if fact.owner_id in names]
    tomorrow = today + timedelta(days=1)
    due_tomorrow = sum(1 for fact in shown if fact.status == "open" and fact.due_on == tomorrow)
    mark_ids = [fact.id for fact in looks if viewer.may_change(fact.owner_id)]
    companies = [
        found[fact.id].company_name or found[fact.id].deal_name or ""
        for fact in sorted(looks, key=lambda fact: (fact.due_on, fact.id.hex))
        if fact.id in found
    ]
    judged = [fact.judged() for fact in shown]
    first = min((fact.meeting_on for fact in shown), default=None)
    last_on = last_meeting_on((fact.meeting_on for fact in shown), today)
    last = tally([item for item in judged if item.meeting_on == last_on], today)
    tiles = StrategyActionTilesOut(
        late=StrategyLateTileOut(
            count=len(late),
            words=late_words(
                len(late),
                [fact.meeting_on for fact in late],
                owners,
                len(late_replaced),
                mine=view == "mine",
            ),
            replaced=len(late_replaced),
            close_ids=close_ids,
            button=close_button(len(close_ids)),
        ),
        due_this_week=StrategyWeekTileOut(
            count=len(this_week),
            due_tomorrow=due_tomorrow,
            tomorrow_on=tomorrow,
            words=week_words(due_tomorrow, tomorrow, week_heads),
            head_starts=week_heads,
        ),
        looks_done=StrategyLooksDoneTileOut(
            count=len(looks),
            count_words=looks_count_words(len(looks)),
            words=looks_words(companies),
            mark_ids=mark_ids,
            button=mark_button(len(mark_ids)),
            ai_on=ai_on,
        ),
        done_on_time=StrategyOnTimeTileOut(
            since_first=_on_time(tally(judged, today)),
            since=first,
            last_meeting=_on_time(last),
            last_meeting_on=last_on,
            words=on_time_words(first, last, last_on),
        ),
    )

    def found_count(facts: list[Fact]) -> int | None:
        return None if hits is None else len(found_in(facts))

    tabs = [
        StrategyActionTabOut(
            tab="now",
            count=len(late) + len(this_week),
            late=len(late),
            words=now_tab_words(len(late) + len(this_week), len(late)),
            found=found_count(by_tab["now"]),
        ),
        StrategyActionTabOut(
            tab="later",
            count=len(later),
            late=0,
            words=later_tab_words(len(later)),
            found=found_count(later),
        ),
        StrategyActionTabOut(
            tab="done",
            count=len(done),
            late=0,
            words=done_tab_words(len(done), since_done),
            found=found_count(done),
        ),
    ]
    return StrategyActionsOut(
        view=view,
        tab=tab,
        today=today,
        mine=sum(1 for fact in mine if fact.status == "open"),
        everyone=sum(1 for fact in every if fact.status == "open"),
        tiles=tiles,
        tabs=tabs,
        items=_outs(page_ids, found, replaced, today=today, viewer=viewer, heads=heads),
        total=len(listed),
        limit=limit,
        offset=offset,
        done_since=since_done,
        can_run=viewer.runs,
        words=PAGE_WORDS,
        q=" ".join(words) or None,
        tab_total=len(in_tab),
    )


def _on_time(found: Tally) -> StrategyOnTimeOut:
    return StrategyOnTimeOut(on_time=found.on_time, of=found.of)
