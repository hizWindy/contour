"""The Overview (PLAN-V30 T4-3, choice 26): "Is the business on track, and where should I look
first?" For Levi, every morning.

- **One card per module the person may see** (their ticks), never the Overview itself: the
  module's headline KPI card as the module shows it, with the module to open (`module`) and its
  answer line as its one line of why (`why`). The module to look at first comes first: Behind or
  Needs you, then Watch, then On track, then no status; on a tie, the one with more KPIs amber,
  then the menu's order. Its card is the headline. One card is lit afresh among these, the
  furthest behind (`metrics.light`), whichever was lit on its own module's page.
- **Needs you today** (`do_next`): the most urgent row of each module (the first of its Do next),
  in the cards' order, each with its `module`; then the newest big move Core Signal saw in the
  last 31 days at a company the person may see (choice 15, `big_move`, read in `gather.py`):
  "Jump on this now: a new COO. Found by Core Signal on 27 Nov." Call now opens call prep for a
  HubSpot company; a lead not in HubSpot yet opens its own page (`CompanyRef.link`). It changes
  no status and no answer: it is a thing to do, not a number.
- **The answer**: On track when every module with a status is On track and none has a KPI
  amber; Not yet when one is Behind or Needs you; else Mostly. Then "Look first at BD pipeline:"
  with that module's own sentences, and each other module's verdict.
- **Its status** is the first card's; its amber count is the cards' that are amber.
- **Nothing to show yet**: with the Overview tick alone, it says so in plain words.
- A module that can't be counted just now has no card, and a notice says so; so do big moves
  that can't be read.
- **When it was counted** (`counted_at`): the oldest of the modules it gathers, not its own time:
  each may have been kept for 5 minutes already, so its numbers can be up to 10 minutes old.

Pure code over the other modules' answers, which come through the 5-minute memory
(`BuildContext.dashboard`, in `modules.py`), and the big move `modules.py` read for it.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Final

from apps.dashboards.actions import action
from apps.dashboards.facts import BigMove
from apps.dashboards.metrics import AMBER, STATUS_WORDS, answer_of, light
from apps.dashboards.schemas import (
    AnswerOut,
    CompanyRef,
    DashboardOut,
    KpiOut,
    ModuleKey,
    RowOut,
    Scope,
    Status,
)
from apps.dashboards.words import melbourne_day, short_day

TITLE: Final = "Overview"
QUESTION: Final = "Is the business on track, and where should I look first?"
SCOPES: Final[tuple[Scope, ...]] = ("team", "me")

NOTHING_LINE: Final = (
    "Nothing to show yet. The Overview gathers the other reports you can see, and none is "
    "open to you yet."
)
NOTHING_NOTICE: Final = (
    "A Platform admin can tick BD pipeline, Sales pipeline or Claims for you in People."
)
NONE_COUNTED_LINE: Final = (
    "Nothing to show just now: the reports couldn't be counted. Try again in a few minutes."
)
MOVES_FAILED: Final = (
    "Core Signal's big moves couldn't be read just now. Try again in a few minutes."
)
SEVERITY: Final[dict[Status | None, int]] = {
    "behind": 0,
    "needs_you": 0,
    "watch": 1,
    "on_track": 2,
    None: 3,
}


@dataclass(frozen=True)
class Part:
    """One module the person may see, and its answer (None: it couldn't be counted just now)."""

    key: ModuleKey
    title: str
    dashboard: DashboardOut | None


def failed_notice(title: str) -> str:
    return f"{title} couldn't be counted just now. Try again in a few minutes."


def look_first(parts: Sequence[Part]) -> list[DashboardOut]:
    """The modules counted, the one to look at first first (see the module text). `parts` come in
    the menu's order."""
    counted = [
        (place, part.dashboard) for place, part in enumerate(parts) if part.dashboard is not None
    ]
    counted.sort(key=lambda pair: (SEVERITY[pair[1].status], -pair[1].amber, pair[0]))
    return [dashboard for _, dashboard in counted]


def headline_of(dashboard: DashboardOut) -> KpiOut | None:
    """A module's headline KPI card: the one its answer rests on."""
    return next((card for card in dashboard.kpis if card.headline), None) or next(
        iter(dashboard.kpis), None
    )


def card_of(dashboard: DashboardOut, *, first: bool) -> KpiOut | None:
    """A module's card on the Overview: its headline KPI, with the module and its why."""
    card = headline_of(dashboard)
    if card is None:
        return None
    return card.model_copy(
        update={"module": dashboard.key, "why": dashboard.answer.line, "headline": first}
    )


def needs_you(dashboards: Sequence[DashboardOut]) -> list[RowOut]:
    """Needs you today: the first row of each module's Do next, with the module."""
    return [
        dashboard.do_next[0].model_copy(
            update={"module": dashboard.key, "key": f"{dashboard.key}:{dashboard.do_next[0].key}"}
        )
        for dashboard in dashboards
        if dashboard.do_next
    ]


def move_row(move: BigMove) -> RowOut:
    """Needs you today's big move (see the module text)."""
    in_hubspot = move.hubspot_id is not None
    return RowOut(
        key=f"big_move:{move.id}",
        kind="big_move",
        company=CompanyRef(
            hubspot_id=move.hubspot_id or "",
            name=move.name,
            hubspot_url=move.hubspot_url,
            link=None if in_hubspot else move.link,
        ),
        owner_id=move.owner_id,
        owner=move.owner,
        line=f"{move.words}. Found by Core Signal on {short_day(melbourne_day(move.found_at))}.",
        at=move.found_at,
        meeting_id=None,
        contact_id=None,
        deal_id=None,
        form_id=None,
        actions=[action("call_now")] if in_hubspot else [],
    )


def counted_at(parts: Sequence[Part], now: datetime) -> datetime:
    """The oldest of the gathered modules' counts: the Overview's numbers are as old as that."""
    return min([now, *(part.dashboard.counted_at for part in parts if part.dashboard)])


def _titles(titles: Sequence[str]) -> str:
    """ "A", "A and B" or "A, B and C"."""
    if len(titles) <= 1:
        return "".join(titles)
    return f"{', '.join(titles[:-1])} and {titles[-1]}"


def _facts_of(answer: AnswerOut) -> str:
    """A module's answer line without its verdict."""
    if answer.verdict:
        return answer.line.removeprefix(f"{answer.verdict}.").strip()
    return answer.line


def answer(ordered: Sequence[DashboardOut], *, any_open: bool = True) -> AnswerOut:
    """The verdict over the modules, then where to look first (see the module text). `any_open`:
    the person may see another module, counted or not."""
    if not ordered:
        return AnswerOut(verdict=None, line=NONE_COUNTED_LINE if any_open else NOTHING_LINE)
    known = [dashboard.status for dashboard in ordered if dashboard.status is not None]
    verdict: str | None
    if not known:
        verdict = None
    elif any(status in AMBER for status in known):
        verdict = "Not yet"
    elif all(status == "on_track" for status in known) and not any(
        dashboard.amber for dashboard in ordered
    ):
        verdict = "On track"
    else:
        verdict = "Mostly"
    if verdict == "On track":
        titles = [dashboard.title for dashboard in ordered]
        are = "is" if len(titles) == 1 else "are"
        return answer_of(verdict, [f"{_titles(titles)} {are} on track."])
    first, others = ordered[0], ordered[1:]
    said = [f"Look first at {first.title}: {_facts_of(first.answer)}"]
    said += [
        f"{dashboard.title}: {dashboard.answer.verdict}."
        for dashboard in others
        if dashboard.answer.verdict
    ]
    return answer_of(verdict, said)


def build(
    parts: Sequence[Part],
    scope: Scope,
    now: datetime,
    *,
    move: BigMove | None = None,
    moves_failed: bool = False,
) -> DashboardOut:
    """The Overview from the other modules' answers and the newest big move (see the module
    text). Pure."""
    ordered = look_first(parts)
    cards = light(
        [
            card
            for number, dashboard in enumerate(ordered)
            if (card := card_of(dashboard, first=number == 0)) is not None
        ]
    )
    notices = [failed_notice(part.title) for part in parts if part.dashboard is None]
    if moves_failed:
        notices.append(MOVES_FAILED)
    if not parts:
        notices.append(NOTHING_NOTICE)
    status = ordered[0].status if ordered else None
    return DashboardOut(
        key="overview",
        title=TITLE,
        question=QUESTION,
        scope=scope,
        scopes=list(SCOPES),
        answer=answer(ordered, any_open=bool(parts)),
        status=status,
        status_word=STATUS_WORDS[status] if status is not None else None,
        amber=sum(1 for card in cards if card.amber),
        kpis=cards,
        charts=[],
        do_next=[*needs_you(ordered), *([move_row(move)] if move is not None else [])],
        notices=notices,
        counted_at=counted_at(parts, now),
    )
