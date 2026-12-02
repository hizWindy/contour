"""PLAN-V30 T4-3: the Overview. It shows only the modules a person may see (never itself), each by
its headline KPI with its status, trend and one line of why; "Needs you today" takes the top item
from each module; the module to look at first comes first and the answer says so; with the
Overview tick alone there is nothing to show yet; its 5-minute memory is kept for each set of
modules; and a module that fails leaves the others. Fast: no database.

The modules here are stand-ins with fixed answers (`answer_of`), so each test says what it shows;
the last test gathers the real BD and Sales pipelines from their own sample facts.
"""

from decimal import Decimal as D
from typing import Any

import pytest

from apps.dashboards import bd, overview, sales, service
from apps.dashboards.cache import DashboardCache
from apps.dashboards.facts import team_who, whole_team
from apps.dashboards.modules import OVERVIEW, BuildContext, ModuleSpec
from apps.dashboards.schemas import (
    ActionOut,
    AnswerOut,
    CompanyRef,
    DashboardOut,
    KpiOut,
    ModuleKey,
    RowOut,
    Status,
)
from tests.dashboards.samples import NOW, settings
from tests.dashboards.test_bd import PIPELINE
from tests.dashboards.test_sales import SALES

AMBER = {"behind", "needs_you"}


def kpi(key: str, status: Status | None, *, headline: bool = False) -> KpiOut:
    return KpiOut(
        key=key,
        name=key.replace("_", " ").title(),
        meaning="A made-up KPI",
        period="Last 30 days",
        unit="count",
        value=D(3),
        value_text="3",
        target=D(4),
        target_line="Target 4",
        pace=None,
        pace_line=None,
        change=D(1),
        change_line="Up 1 on the 30 days before",
        trend=[],
        status=status,
        status_word=status.replace("_", " ").title() if status else None,
        amber=status in AMBER,
        note=None,
        headline=headline,
    )


def row(key: str, company: str) -> RowOut:
    return RowOut(
        key=key,
        kind="follow_up",
        company=CompanyRef(hubspot_id=key, name=company, hubspot_url=None),
        owner_id=None,
        owner=None,
        line="Called 9 days ago. No meeting since.",
        at=NOW,
        meeting_id=None,
        contact_id=None,
        deal_id=None,
        form_id=None,
        actions=[ActionOut(action="draft_follow_up", label="Draft a follow-up", reminder=None)],
    )


def answer_for(
    key: ModuleKey,
    status: Status | None,
    *,
    others: tuple[Status | None, ...] = (),
    verdict: str | None = None,
    line: str = "",
    rows: tuple[str, ...] = (),
) -> DashboardOut:
    """A module's answer: its headline KPI with this status, other KPIs, and Do next rows."""
    cards = [kpi(f"{key}_headline", status, headline=True)]
    cards += [kpi(f"{key}_{n}", other) for n, other in enumerate(others)]
    titles = {"bd": "BD pipeline", "sales": "Sales pipeline", "overview": "Overview"}
    return DashboardOut(
        key=key,
        title=titles[key],
        question="A question?",
        scope="team",
        scopes=["team", "me"],
        answer=AnswerOut(verdict=verdict, line=line),
        status=status,
        status_word=status.replace("_", " ").title() if status else None,
        amber=sum(1 for card in cards if card.amber),
        kpis=cards,
        charts=[],
        do_next=[row(f"{key}-{name}", f"Sample {name}") for name in rows],
        notices=[],
        counted_at=NOW,
    )


BD_BEHIND = answer_for(
    "bd",
    "behind",
    verdict="Not yet",
    line="Not yet. 1 of 8 first meetings booked. Leads stall before the pre-read.",
    rows=("Builders", "Dental"),
)
SALES_PROBABLY = answer_for(
    "sales",
    "watch",
    others=("on_track", "needs_you"),
    verdict="Probably",
    line="Probably. A$900K won of A$1.5M this quarter. Forecast A$2.29M by 31 Dec.",
    rows=("Freight",),
)


def stand_in(key: ModuleKey, made: DashboardOut | None, counts: list[str]) -> ModuleSpec:
    """A module whose answer is `made` (None: it fails), counting each build in `counts`."""

    async def build(context: BuildContext) -> DashboardOut:
        counts.append(key)
        if made is None:
            raise RuntimeError("the made-up module fails")
        return made

    return ModuleSpec(
        key=key,
        title=made.title if made else key,
        question="A question?",
        feature=f"dashboards.{key}",  # type: ignore[arg-type]
        scopes=("team", "me"),
        settings_used=("bd_target_calls",) if key == "bd" else ("sales_target_win_rate_pct",),
        build=build,
    )


class NoSession:
    """The Overview never reads the database itself; a failing module's read is rolled back."""

    def __init__(self) -> None:
        self.rollbacks = 0

    async def rollback(self) -> None:
        self.rollbacks += 1


async def gathered(
    visible: list[str],
    bd_answer: DashboardOut | None = BD_BEHIND,
    sales_answer: DashboardOut | None = SALES_PROBABLY,
    *,
    cache: DashboardCache | None = None,
    counts: list[str] | None = None,
    session: Any = None,
    **values: Any,
) -> DashboardOut:
    counts = counts if counts is not None else []
    modules = (
        OVERVIEW,
        stand_in("bd", bd_answer, counts),
        stand_in("sales", sales_answer, counts),
    )
    found_session: Any = session or NoSession()
    return await service.counted(
        OVERVIEW,
        cache=cache or DashboardCache(),
        session=found_session,
        specs=(),
        settings=settings(**values),
        now=NOW,
        scope="team",
        owner_id=None,
        visible=visible,
        modules=modules,
    )


# --- Only the modules a person may see ----------------------------------------------------------


async def test_the_overview_shows_only_the_modules_a_person_may_see() -> None:
    both = await gathered(["overview", "bd", "sales"])
    assert [card.module for card in both.kpis] == ["bd", "sales"]  # never the Overview itself
    sales_only = await gathered(["overview", "sales"])
    assert [card.module for card in sales_only.kpis] == ["sales"]
    assert [row.module for row in sales_only.do_next] == ["sales"]
    assert "BD pipeline" not in sales_only.answer.line


async def test_with_the_overview_tick_alone_there_is_nothing_to_show_yet() -> None:
    alone = await gathered(["overview"])
    assert (alone.kpis, alone.do_next, alone.charts) == ([], [], [])
    assert (alone.status, alone.amber, alone.answer.verdict) == (None, 0, None)
    assert alone.answer.line == (
        "Nothing to show yet. The Overview gathers the other dashboards you can see, and none is "
        "open to you yet."
    )
    assert alone.notices == [
        "A Platform admin can tick BD pipeline or Sales pipeline for you in People."
    ]


# --- Each module's card, and where to look first --------------------------------------------------


async def test_each_card_is_a_modules_headline_kpi_with_its_why() -> None:
    found = await gathered(["overview", "bd", "sales"])
    first, second = found.kpis
    assert (first.key, first.module, first.status, first.headline) == (
        "bd_headline",
        "bd",
        "behind",
        True,
    )
    assert first.why == "Not yet. 1 of 8 first meetings booked. Leads stall before the pre-read."
    assert (first.value_text, first.change_line) == ("3", "Up 1 on the 30 days before")
    assert (second.key, second.module, second.headline) == ("sales_headline", "sales", False)
    assert second.why == SALES_PROBABLY.answer.line
    assert (found.status, found.status_word, found.amber) == ("behind", "Behind", 1)
    assert (found.key, found.title, found.scopes) == ("overview", "Overview", ["team", "me"])
    assert found.question == "Is the business on track, and where should I look first?"


async def test_the_module_to_look_at_first_comes_first_and_the_answer_says_so() -> None:
    found = await gathered(["overview", "bd", "sales"])
    assert found.answer.verdict == "Not yet"
    assert found.answer.line == (
        "Not yet. Look first at BD pipeline: 1 of 8 first meetings booked. Leads stall before "
        "the pre-read. Sales pipeline: Probably."
    )
    # Sales behind, BD only watching: Sales comes first.
    sales_behind = answer_for("sales", "behind", verdict="Not yet", line="Not yet. Short.")
    bd_watch = answer_for("bd", "watch", verdict="Mostly", line="Mostly. Close.")
    flipped = await gathered(["overview", "bd", "sales"], bd_watch, sales_behind)
    assert [card.module for card in flipped.kpis] == ["sales", "bd"]
    assert flipped.answer.line == (
        "Not yet. Look first at Sales pipeline: Short. BD pipeline: Mostly."
    )


async def test_on_track_everywhere_says_so() -> None:
    bd_ok = answer_for("bd", "on_track", verdict="On track", line="On track. 9 of 8 booked.")
    sales_ok = answer_for("sales", "on_track", verdict="On track", line="On track. A$2M won.")
    found = await gathered(["overview", "bd", "sales"], bd_ok, sales_ok)
    assert found.answer.line == "On track. BD pipeline and Sales pipeline are on track."
    assert (found.status, found.amber, found.do_next) == ("on_track", 0, [])
    amber_inside = answer_for("sales", "on_track", others=("needs_you",), verdict="Mostly")
    mostly = await gathered(["overview", "bd", "sales"], bd_ok, amber_inside)
    assert mostly.answer.verdict == "Mostly"
    assert [card.module for card in mostly.kpis] == ["sales", "bd"]  # more amber: first


async def test_no_module_with_a_target_has_no_verdict() -> None:
    plain = answer_for("bd", None, line="3 first meetings booked in the last 30 days.")
    found = await gathered(["overview", "bd"], plain)
    assert (found.answer.verdict, found.status) == (None, None)
    assert found.answer.line == (
        "Look first at BD pipeline: 3 first meetings booked in the last 30 days."
    )


# --- Needs you today ----------------------------------------------------------------------------


async def test_needs_you_today_takes_the_top_item_from_each_module() -> None:
    found = await gathered(["overview", "bd", "sales"])
    assert [(row.module, row.key, row.company.name) for row in found.do_next] == [
        ("bd", "bd:bd-Builders", "Sample Builders"),  # BD's first, not its second
        ("sales", "sales:sales-Freight", "Sample Freight"),
    ]
    assert [item.action for item in found.do_next[0].actions] == ["draft_follow_up"]


# --- The memory, and a module that fails ----------------------------------------------------------


async def test_the_overview_is_kept_for_each_set_of_modules_and_gathers_through_the_memory() -> (
    None
):
    cache, counts = DashboardCache(), list[str]()
    await gathered(["overview", "bd", "sales"], cache=cache, counts=counts)
    await gathered(["overview", "bd", "sales"], cache=cache, counts=counts)
    assert counts == ["bd", "sales"]  # counted once, the second Overview from the memory
    await gathered(["overview", "sales"], cache=cache, counts=counts)  # another set of modules
    assert counts == ["bd", "sales"]  # Sales came from the memory
    assert cache.builds == 4  # Overview twice, BD once, Sales once
    changed = await gathered(
        ["overview", "bd", "sales"], cache=cache, counts=counts, bd_target_calls=20
    )
    assert counts == ["bd", "sales", "bd"]  # a gathered module's setting changed: counted again
    assert [card.module for card in changed.kpis] == ["bd", "sales"]


async def test_a_module_that_fails_leaves_the_others_and_says_so() -> None:
    session = NoSession()
    found = await gathered(["overview", "bd", "sales"], None, session=session)
    assert [card.module for card in found.kpis] == ["sales"]
    assert found.notices == [
        "BD pipeline couldn't be counted just now. Try again in a few minutes."
    ]
    assert session.rollbacks == 1
    nothing = await gathered(["overview", "bd", "sales"], None, None)
    assert nothing.answer.line == (
        "Nothing to show just now: the dashboards couldn't be counted. Try again in a few minutes."
    )


async def test_another_module_is_only_gathered_when_the_person_may_see_it() -> None:
    context: dict[str, Any] = {}

    async def peek(found: BuildContext) -> DashboardOut:
        context["visible"] = found.visible
        assert found.dashboard is not None
        with pytest.raises(ValueError, match="doesn't gather"):
            await found.dashboard("bd")
        return await overview_build(found)

    overview_build = OVERVIEW.build
    peeking = ModuleSpec(**{**OVERVIEW.__dict__, "build": peek})
    await service.counted(
        peeking,
        cache=DashboardCache(),
        session=NoSession(),  # type: ignore[arg-type]
        specs=(),
        settings=settings(),
        now=NOW,
        scope="team",
        owner_id=None,
        visible=["overview", "sales"],
        modules=(peeking, stand_in("sales", SALES_PROBABLY, [])),
    )
    assert context["visible"] == ("sales",)


# --- The real modules ---------------------------------------------------------------------------


def test_the_overview_gathers_the_real_bd_and_sales_answers() -> None:
    bd_answer = bd.build(PIPELINE, team_who(PIPELINE), "team", settings())
    sales_answer = sales.build(SALES, whole_team(), "team", settings())
    found = overview.build(
        [
            overview.Part("bd", bd.TITLE, bd_answer),
            overview.Part("sales", sales.TITLE, sales_answer),
        ],
        "team",
        NOW,
    )
    assert [(card.module, card.key, card.status) for card in found.kpis] == [
        ("bd", "first_meetings", "behind"),  # 2 of 8: behind comes before Sales' watch
        ("sales", "won_quarter", "watch"),
    ]
    assert found.answer.line == (
        "Not yet. Look first at BD pipeline: 2 of 8 first meetings booked. Leads stall after the "
        "first call. Sales pipeline: Probably."
    )
    assert [(row.module, row.key) for row in found.do_next] == [
        ("bd", "bd:pre_read:n4"),
        ("sales", "sales:late_deal:o6"),
    ]
    assert found.kpis[1].why == sales_answer.answer.line
    assert len(found.kpis[1].trend) == 8
