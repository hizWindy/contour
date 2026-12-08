"""New leads only (PLAN-V36 Part 2). Made-up companies only, the fake Claude, a fake HubSpot and
an embedder that needs no model.

- T2-1: `hubspot_quiet_months` is 0, so a HubSpot company nobody has worked for years is left out
  before research, and the feed counts it.
"""

from datetime import UTC, date, datetime
from typing import Any, Final

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder.rules import load_rules
from apps.lead_finder.steps.choose import IN_HUBSPOT_REASON
from core.hubspot.models import HubSpotCompany
from tests.core.runs_fakes import run_row, stored_json, wait_until_idle
from tests.lead_finder.conftest import APP, MakeLeadFinderManager, lf_settings
from tests.lead_finder.factories import FakeEmbedder
from tests.lead_finder.samples import FakeClaude, candidate
from tests.lead_finder.test_quiet import choose as choose_with
from tests.lead_finder.test_quiet import company, in_hubspot

RULES = load_rules()
db = pytest.mark.integration
OLD: Final = "Northwind Logistics"  # in our HubSpot copy, nobody has worked it since 2022
NEW: Final = "Sample Robotics"  # not in HubSpot


async def in_our_copy(
    session: AsyncSession, name: str, domain: str, *, last_activity: datetime | None, id_: str
) -> None:
    session.add(
        HubSpotCompany(
            hubspot_id=id_,
            name=f"{name} Pty Ltd",
            domain=domain,
            source="export",
            last_activity=last_activity,
        )
    )
    await session.commit()


def found(name: str, city: str = "Perth") -> Any:
    slug = name.lower().replace(" ", "")
    return candidate(name, "fast_growth", website=f"{slug}.example", city=city)


async def run(
    manager: Any,
    factory: async_sessionmaker[AsyncSession],
    *,
    city: str = "Perth",
    target: int = 5,
) -> Any:
    params = {
        "cities": [city],
        "triggers": ["fast_growth"],
        "since_days": 30,
        "sources": ["web"],
        "target_companies": target,
    }
    started = await manager.start(APP, "discovery", params)
    await wait_until_idle(manager, timeout=90)
    return await run_row(factory, started.id)


def of_type(events: list[dict[str, Any]], kind: str) -> list[dict[str, Any]]:
    return [event["data"] for event in events if event["type"] == kind]


# --- T2-1: every HubSpot company is left out -----------------------------------------------------


def test_the_default_leaves_out_a_hubspot_company_nobody_has_worked_for_years() -> None:
    assert lf_settings().hubspot_quiet_months == 0
    years_ago, fresh = company("Years Ago Co"), company("Fresh Co")
    never = company("Never Worked Co")
    matches = {years_ago.key: in_hubspot("1"), never.key: in_hubspot("2")}
    activity = {"1": date(2021, 5, 1), "2": None}
    decision = choose_with(
        [years_ago, never, fresh],
        matches,
        activity,
        months=lf_settings().hubspot_quiet_months,
    )
    assert [c.name for c in decision.chosen] == ["Fresh Co"]
    assert sorted(decision.left_out_hubspot) == ["Never Worked Co", "Years Ago Co"]


@db
async def test_a_run_leaves_out_a_hubspot_company_nobody_has_worked_for_years(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
) -> None:
    await in_our_copy(
        session,
        OLD,
        "northwindlogistics.example",
        last_activity=datetime(2022, 3, 1, tzinfo=UTC),
        id_="701",
    )
    claude = FakeClaude(scenario={("fast_growth", "Perth"): [found(OLD), found(NEW)]})
    manager = make_lf_manager(claude, settings=lf_settings(), embedder=FakeEmbedder())
    row = await run(manager, session_factory)

    assert (row.status, row.error) == ("done", None)
    assert claude.requests_for(OLD) == []  # never researched
    assert claude.requests_for(NEW) != []
    events = await stored_json(session_factory, row.id)
    skipped = of_type(events, "company_skipped")
    assert {"name": "1 company", "reason": IN_HUBSPOT_REASON, "count": 1} in skipped
    done = of_type(events, "company_done")
    assert [(d["name"], d["hubspot_status"]) for d in done] == [(NEW, "new")]
