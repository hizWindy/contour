"""HubSpot labels for saved leads after a sync (PLAN-V5 D2)."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.relabel import describe, relabel
from core.hubspot.importer import CompanyRow, DealRow, HubSpotExport
from core.hubspot.service import save_export
from core.prefs.models import Setting
from tests.lead_finder.factories import add_all, make_lead

pytestmark = pytest.mark.integration


async def test_relabel_finds_what_the_copy_says_now_and_saves_only_when_asked(
    session: AsyncSession,
) -> None:
    open_deal = make_lead("Acme Logistics", domain="acme.com.au")
    dissolved = make_lead("Beta Law", domain="betalaw.com.au")
    unknown = make_lead("Gamma Soft", domain="gamma.io")
    sent = make_lead("Delta Group", domain="delta.com.au", status="sent")
    await add_all(session, open_deal, dissolved, unknown, sent)
    await save_export(
        session,
        HubSpotExport(
            companies=[
                CompanyRow(
                    hubspot_id="1", name="Acme Logistics", domain="acme.com.au", owner="Pat"
                ),
                CompanyRow(
                    hubspot_id="2",
                    name="Beta Law",
                    domain="betalaw.com.au",
                    last_activity=datetime.now(UTC) - timedelta(days=30),  # worked: not quiet
                ),
                CompanyRow(hubspot_id="4", name="Delta Group", domain="delta.com.au"),
            ],
            offices=[],
            deals=[
                DealRow(
                    hubspot_deal_id="10",
                    hubspot_company_id="1",
                    name="Acme fitout",
                    stage="Qualified Deal",
                ),
                DealRow(
                    hubspot_deal_id="20",
                    hubspot_company_id="2",
                    name="Beta move",
                    stage="Dissolved",
                ),
            ],
            skipped_sheets=[],
            skipped_rows=0,
        ),
        source="api",
    )

    dry = await relabel(session, write=False)
    assert (dry.total, dry.changed) == (3, 2)  # the sent lead is left alone
    assert dry.moves == {("new", "open_deal"): 1, ("new", "dissolved_deal"): 1, ("new", "new"): 1}
    await session.refresh(open_deal)
    assert open_deal.hubspot_status == "new"  # a dry run saves nothing
    assert "Add --yes" in describe(dry, written=False)

    done = await relabel(session, write=True)
    assert done.changed == 2
    await session.refresh(open_deal)
    await session.refresh(dissolved)
    await session.refresh(sent)
    assert (open_deal.hubspot_status, open_deal.hubspot_id) == ("open_deal", "1")
    assert open_deal.card["hubspot"]["open_deals"] == ["Acme fitout"]
    assert open_deal.card["hubspot"]["owner"] == "Pat"
    assert open_deal.result == "pass"  # the research result stays
    assert dissolved.hubspot_status == "dissolved_deal"
    assert sent.hubspot_status == "new" and sent.status == "sent"
    assert (await relabel(session, write=True)).changed == 0  # nothing left to change


async def test_relabel_marks_a_hubspot_company_nobody_has_worked_as_quiet(
    session: AsyncSession,
) -> None:
    """PLAN-V27 choice 3: as when it is researched, a company with no activity for 12 months (or
    none at all) is `quiet`, with the day on the card. Only while `hubspot_quiet_months` is above
    0: 0 is the default since PLAN-V36 (choice 5)."""
    worked = make_lead("Northwind Freight", domain="northwind.example")
    old = make_lead("Sample Logistics", domain="samplelogistics.example")
    await add_all(session, worked, old, Setting(key="hubspot_quiet_months", value=12))
    await save_export(
        session,
        HubSpotExport(
            companies=[
                CompanyRow(
                    hubspot_id="7",
                    name="Northwind Freight",
                    domain="northwind.example",
                    last_activity=datetime.now(UTC) - timedelta(days=60),
                ),
                CompanyRow(
                    hubspot_id="8",
                    name="Sample Logistics",
                    domain="samplelogistics.example",
                    last_activity=datetime(2024, 3, 5, tzinfo=UTC),
                ),
            ],
            offices=[],
            deals=[],
            skipped_sheets=[],
            skipped_rows=0,
        ),
        source="api",
    )
    await relabel(session, write=True)
    await session.refresh(worked)
    await session.refresh(old)
    assert worked.hubspot_status == "in_hubspot"
    assert old.hubspot_status == "quiet"
    assert old.card["hubspot"]["last_activity"] == "2024-03-05"


async def test_with_the_default_a_quiet_lead_becomes_in_hubspot(session: AsyncSession) -> None:
    """PLAN-V36 choice 5: `hubspot_quiet_months` is 0, so a lead saved as quiet is labelled
    In HubSpot the next time it is judged, and Results' default view hides it."""
    lead = make_lead("Sample Logistics", domain="samplelogistics.example")
    lead.hubspot_status = "quiet"
    await add_all(session, lead)
    await save_export(
        session,
        HubSpotExport(
            companies=[
                CompanyRow(
                    hubspot_id="8",
                    name="Sample Logistics",
                    domain="samplelogistics.example",
                    last_activity=datetime(2024, 3, 5, tzinfo=UTC),
                ),
            ],
            offices=[],
            deals=[],
            skipped_sheets=[],
            skipped_rows=0,
        ),
        source="api",
    )
    result = await relabel(session, write=True)
    await session.refresh(lead)
    assert lead.hubspot_status == "in_hubspot"
    assert result.moves == {("quiet", "in_hubspot"): 1}
