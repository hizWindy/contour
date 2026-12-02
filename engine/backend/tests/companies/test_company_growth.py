"""The Growth part of the company page and call prep (PLAN-V30 T1-1, choice 10): the company's
newest saved Core Signal numbers, read free.

What it proves (the plan's "Done when"): a company with growth numbers, one without, and one whose
read failed are told apart, on the company page and in call prep, and Core Signal is never asked.
Signed in, as on the live site. Made-up names only (Northwind, Sample Logistics Pty Ltd).
"""

from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest

from apps.lead_finder.coresignal_company import HUBSPOT_WAITING
from core.coresignal import client as coresignal_client
from core.coresignal.growth import save_snapshot
from core.coresignal.record import read_record
from tests.companies.helpers import API, add, company, signed_in_as
from tests.core.auth_world import World
from tests.core.coresignal_fake import (
    NORTHWIND,
    NORTHWIND_ANSWER,
    SAMPLE_HIRING,
    SAMPLE_HIRING_ANSWER,
    SAMPLE_LOGISTICS,
    SAMPLE_LOGISTICS_ANSWER,
)
from tests.lead_finder.factories import make_card, make_lead

pytestmark = pytest.mark.integration

READ = datetime.now(UTC) - timedelta(days=3)
MELBOURNE = ZoneInfo("Australia/Melbourne")
COMPANIES = ["companies"]
WITH_LEADS = ["companies", "lead_finder"]
TIMEOUT_LINE = "Core Signal growth numbers: Core Signal took too long. It didn't answer in time."


@pytest.fixture(autouse=True)
def no_core_signal(monkeypatch: pytest.MonkeyPatch) -> None:
    """Reading the Growth part never makes a Core Signal client: it reads saved numbers only."""

    def refuse(*args: object, **kwargs: object) -> None:
        raise AssertionError("a Core Signal client was made")

    monkeypatch.setattr(coresignal_client.HttpCoreSignal, "__init__", refuse)


async def snapshot(
    world: World,
    domain: str,
    answer: dict[str, Any],
    *,
    hubspot_id: str | None = None,
    purpose: Any = "research",
) -> None:
    async with world.factory() as db:
        await save_snapshot(
            db,
            domain=domain,
            record=read_record(answer),
            purpose=purpose,
            read_at=READ,
            hubspot_company_id=hubspot_id,
        )
        await db.commit()


def failed_card(name: str) -> dict[str, Any]:
    """A lead card whose Core Signal read timed out: no numbers, and its line in the problems."""
    card = make_card(make_lead(name).id, name)
    card["problems"] = [TIMEOUT_LINE]
    return card


async def three_companies(world: World) -> None:
    """Northwind (Core Signal's numbers saved by its website), Sample Logistics (none saved)
    and Sample Freight (none saved, and the Lead Finder's research of it timed out)."""
    await add(
        world,
        company("301", "Northwind Logistics", domain=NORTHWIND, city="Melbourne"),
        company("302", "Sample Logistics Pty Ltd", domain=SAMPLE_LOGISTICS, city="Perth"),
        company("303", "Sample Freight Pty Ltd", domain="samplefreight.example.com"),
        make_lead(
            "Sample Freight Pty Ltd",
            hubspot_id="303",
            domain="samplefreight.example.com",
            card=failed_card("Sample Freight Pty Ltd"),
        ),
    )
    await snapshot(world, NORTHWIND, NORTHWIND_ANSWER)


async def test_the_company_page_tells_numbers_none_and_a_failed_read_apart(world: World) -> None:
    await three_companies(world)
    async with signed_in_as(world, "lena", WITH_LEADS) as client:
        with_numbers = (await client.get(f"{API}/301")).json()["growth"]
        without = (await client.get(f"{API}/302")).json()["growth"]
        failed = (await client.get(f"{API}/303")).json()["growth"]

    assert (with_numbers["state"], with_numbers["problem"]) == ("numbers", None)
    numbers = with_numbers["numbers"]
    assert (numbers["source"], numbers["source_name"]) == ("core_signal", "Core Signal")
    assert (numbers["headcount_now"], numbers["headcount_12m_ago"]) == (310, 250)
    assert numbers["headcount_change_12m"] == 24.0
    assert (numbers["headcount_au"], numbers["au_scope"]) == (280, "australia")
    assert len(numbers["headcount_line"]) == 13
    assert (numbers["open_jobs"], numbers["open_jobs_trend"]) == (14, "up")
    assert numbers["read_on"] == READ.astimezone(MELBOURNE).date().isoformat()
    assert numbers["words"].startswith("310 staff, up 24% in 12 months (Core Signal, ")
    assert "Jo Sample" not in str(numbers)

    assert without == {"state": "none", "numbers": None, "problem": None}
    assert failed == {
        "state": "failed",
        "numbers": None,
        "problem": "Core Signal took too long. It didn't answer in time.",
    }


async def test_call_prep_has_the_same_growth_part(world: World) -> None:
    await three_companies(world)
    async with signed_in_as(world, "lena", WITH_LEADS) as client:
        parts = {
            key: (await client.get(f"{API}/{key}/facts")).json() for key in ("301", "302", "303")
        }
        page = (await client.get(f"{API}/301")).json()["growth"]

    assert parts["301"]["growth"] == page
    assert parts["302"]["growth"]["state"] == "none"
    assert parts["303"]["growth"]["state"] == "failed"
    # Shown only: the numbers aren't one of the facts Claude gets
    texts = " ".join(fact["text"] for fact in parts["301"]["facts"])
    assert "Core Signal" not in texts and "310" not in texts


async def test_a_failed_read_is_the_lead_finders_and_only_its_tick_sees_it(world: World) -> None:
    await three_companies(world)
    async with signed_in_as(world, "mia", COMPANIES) as client:
        page = (await client.get(f"{API}/303")).json()["growth"]
        prep = (await client.get(f"{API}/303/facts")).json()["growth"]
        numbers = (await client.get(f"{API}/301")).json()["growth"]
    assert page["state"] == prep["state"] == "none"
    assert numbers["state"] == "numbers"  # Core Signal's numbers are the company's, for everyone


async def test_a_hubspot_company_that_waits_for_levis_ok_is_none_with_calm_words(
    world: World,
) -> None:
    """The Lead Finder's card held Sample Freight back from Core Signal (it is in HubSpot, and
    HubSpot companies go only after Levi's OK): nothing was read and nothing failed, so the part
    is none, with the card's words. Only the Lead Finder tick sees them, as for a failed read."""
    card = make_card(make_lead("Sample Freight Pty Ltd").id, "Sample Freight Pty Ltd")
    card["problems"] = [HUBSPOT_WAITING]
    await add(
        world,
        company("303", "Sample Freight Pty Ltd", domain="samplefreight.example.com"),
        make_lead(
            "Sample Freight Pty Ltd",
            hubspot_id="303",
            domain="samplefreight.example.com",
            card=card,
        ),
    )
    async with signed_in_as(world, "lena", WITH_LEADS) as client:
        page = (await client.get(f"{API}/303")).json()["growth"]
        prep = (await client.get(f"{API}/303/facts")).json()["growth"]
    async with signed_in_as(world, "mia", COMPANIES) as client:
        without_tick = (await client.get(f"{API}/303")).json()["growth"]

    assert (
        page
        == prep
        == {
            "state": "none",
            "numbers": None,
            "problem": "The company is in HubSpot, so its numbers were not read. HubSpot companies "
            "go to Core Signal only after Levi's OK.",
        }
    )
    assert without_tick == {"state": "none", "numbers": None, "problem": None}


async def test_a_lead_only_company_reads_its_leads_website(world: World) -> None:
    good = make_lead("Northwind Logistics", result="pass", domain=NORTHWIND)
    failed = make_lead(
        "Sample Unread Pty Ltd",
        result="pass",
        domain="sampleunread.example.com",
        card=failed_card("Sample Unread Pty Ltd"),
    )
    plain = make_lead("Sample Steady Pty Ltd", result="pass", domain="samplesteady.example.com")
    await add(world, good, failed, plain)
    await snapshot(world, NORTHWIND, NORTHWIND_ANSWER)
    async with signed_in_as(world, "lena", WITH_LEADS) as client:
        states = {
            lead.company: (await client.get(f"{API}/lead:{lead.id}")).json()["growth"]
            for lead in (good, failed, plain)
        }
        prep = (await client.get(f"{API}/lead:{good.id}/facts")).json()["growth"]
    assert states["Northwind Logistics"]["state"] == "numbers"
    assert states["Northwind Logistics"]["numbers"]["headcount_au"] == 280
    assert states["Sample Unread Pty Ltd"]["state"] == "failed"
    assert states["Sample Steady Pty Ltd"]["state"] == "none"
    assert prep == states["Northwind Logistics"]


async def test_another_companys_record_is_not_shown_and_says_why(world: World) -> None:
    """Sample Hiring's record, saved under the website our copy has for Northwind, isn't
    Northwind's: the part says so, as a research would refuse it."""
    await add(world, company("301", "Northwind Logistics", domain=SAMPLE_HIRING))
    await snapshot(world, SAMPLE_HIRING, SAMPLE_HIRING_ANSWER)
    async with signed_in_as(world, "mia", COMPANIES) as client:
        growth = (await client.get(f"{API}/301")).json()["growth"]
    assert growth["state"] == "failed" and growth["numbers"] is None
    assert growth["problem"] == (
        f"Core Signal's record for {SAMPLE_HIRING} is Sample Hiring, another company, so its "
        "numbers aren't shown."
    )


async def test_a_tracking_read_is_found_by_the_hubspot_id_when_the_website_differs(
    world: World,
) -> None:
    await add(world, company("302", "Sample Logistics Pty Ltd", domain="newsite.example.com"))
    await snapshot(
        world, SAMPLE_LOGISTICS, SAMPLE_LOGISTICS_ANSWER, hubspot_id="302", purpose="tracking"
    )
    async with signed_in_as(world, "mia", COMPANIES) as client:
        growth = (await client.get(f"{API}/302")).json()["growth"]
    assert growth["state"] == "numbers"
    assert (growth["numbers"]["headcount_now"], growth["numbers"]["open_jobs"]) == (210, 3)
