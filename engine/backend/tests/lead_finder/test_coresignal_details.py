"""PLAN-V34 T5-1 (choices 33 and 34): Core Signal's company details and decision makers, from the
same company read, with the fake Core Signal (tests/core/coresignal_fake.py) and the fake Claude.

- the details are saved with the read (the saved copy, `lead_finder.coresignal_details`) and come
  back on the lead (`lead_store.get_detail`), and a second research reads them from the saved
  copy, free;
- a read still costs 14 credits;
- the main phone and the general email never reach a Claude request: every prompt the fake
  Claude got is read;
- the decision makers come with a name, a job title and since when, and no email or phone.
"""

from datetime import UTC, datetime
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.context import CreditMeter
from apps.lead_finder.coresignal_company import look_up_growth
from apps.lead_finder.lead_store import get_detail
from apps.lead_finder.research import ResearchRequest, research_company
from apps.lead_finder.rules import load_rules
from apps.lead_finder.tables import CoreSignalDetails, Lead
from core.config import Settings, get_settings
from core.coresignal.client import CREDITS_PER_COMPANY
from core.coresignal.growth import save_snapshot
from core.coresignal.record import read_record
from tests.core.coresignal_fake import (
    NORTHWIND,
    NORTHWIND_ANSWER,
    NORTHWIND_EMAIL,
    NORTHWIND_PHONE,
    NOT_KEPT_CONTACTS,
    FakeCoreSignal,
    rules_with_coresignal,
)
from tests.lead_finder.factories import FakeEmbedder
from tests.lead_finder.samples import FakeClaude, fact, make_facts

db = pytest.mark.integration
RULES = rules_with_coresignal(load_rules())  # Core Signal listed in size.growth_sources
READ_ON = datetime(2026, 11, 2, 9, 0, tzinfo=UTC)


def northwind_claude() -> FakeClaude:
    """Claude's facts for Northwind: no website of its own, so the one asked with is used."""
    return FakeClaude(facts=make_facts(name="Northwind Logistics", website=fact(None)))


async def research(session: AsyncSession, claude: FakeClaude, coresignal: FakeCoreSignal) -> Any:
    """One research of Northwind, with the Why now switched on: it is written after the read,
    from the card."""
    request = ResearchRequest(company="Northwind Logistics", city="Melbourne", website=NORTHWIND)
    settings = get_settings().model_copy(update={"why_now_enabled": True})
    return await research_company(
        session, FakeEmbedder(), claude, RULES, settings, request, coresignal=coresignal
    )


@db
async def test_the_details_are_saved_with_the_read_and_come_back_on_the_lead(
    session: AsyncSession,
) -> None:
    fake = FakeCoreSignal(job_ids=[])
    card = await research(session, northwind_claude(), fake)

    assert fake.calls == [NORTHWIND] and fake.credits_used == CREDITS_PER_COMPANY == 14
    details = card.coresignal_company
    assert details is not None
    assert (details.industry, details.founded_year, details.ownership) == (
        "Freight and logistics",
        2009,
        "private",
    )
    assert (details.phone, details.email, details.size_range) == (
        NORTHWIND_PHONE,
        NORTHWIND_EMAIL,
        "201-500 employees",
    )
    assert [office.city for office in details.offices] == ["Melbourne", "Sydney"]
    assert [leader.name for leader in details.leaders] == ["Alex Example", "Jo Sample"]

    # Saved with the read (30 days), in the saved copy: a snapshot keeps company numbers only
    saved = await session.scalar(select(CoreSignalDetails.details))
    assert saved is not None and saved["company"]["phone"] == NORTHWIND_PHONE
    # And on the lead's answer
    lead = await get_detail(session, card.id)
    assert lead is not None and lead.coresignal_company == details
    stored = await session.scalar(select(Lead.card).where(Lead.id == card.id))
    assert stored is not None and stored["coresignal_company"]["email"] == NORTHWIND_EMAIL

    # A second research in the month reads them back from the saved copy, free
    again = FakeCoreSignal(job_ids=[])
    second = await research(session, northwind_claude(), again)
    assert again.calls == [] and again.credits_used == 0
    assert second.coresignal_company == details


@db
async def test_a_fresh_snapshot_gets_its_details_from_the_saved_copy(
    session: AsyncSession,
) -> None:
    """A snapshot (any purpose's read) keeps company numbers only; the details come from the
    research's saved copy of the same read, and nothing is paid for."""
    first = await look_up_growth(
        FakeCoreSignal(),
        session,
        website=NORTHWIND,
        settings=Settings(_env_file=None),
        credits=CreditMeter(280),
        now=READ_ON,
    )
    assert first.credits_used == 14 and first.details is not None
    company = first.details.company
    assert company is not None and company.email == NORTHWIND_EMAIL

    later = READ_ON.replace(day=5)
    record = read_record(NORTHWIND_ANSWER)  # a tracking read's: no details
    await save_snapshot(session, domain=NORTHWIND, record=record, purpose="tracking", read_at=later)
    await session.commit()
    fake = FakeCoreSignal()
    found = await look_up_growth(
        fake,
        session,
        website=NORTHWIND,
        settings=Settings(_env_file=None),
        credits=CreditMeter(280),
        now=later,
    )
    assert fake.calls == [] and found.from_saved and found.record is not None
    assert found.details is not None and found.details.company == company


@db
async def test_the_main_phone_and_general_email_never_reach_claude(session: AsyncSession) -> None:
    claude = northwind_claude()
    card = await research(session, claude, FakeCoreSignal(job_ids=[]))

    assert card.coresignal_company is not None  # the read gave them to the card
    assert card.why_now is not None  # the Why now was written after the read, from the card
    assert any(call.step == "why" for call in claude.requests)
    for call in claude.requests:
        text = f"{call.system}\n{call.prompt}"
        for word in (NORTHWIND_PHONE, NORTHWIND_EMAIL, "5550", *NOT_KEPT_CONTACTS):
            assert word not in text, (call.step, word)


@db
async def test_decision_makers_come_with_no_email_and_no_phone(session: AsyncSession) -> None:
    card = await research(session, northwind_claude(), FakeCoreSignal(job_ids=[]))

    details = card.coresignal_company
    assert details is not None
    leaders = [leader.model_dump(mode="json") for leader in details.leaders]
    assert leaders == [
        {
            "name": "Alex Example",
            "title": "Chief Executive Officer",
            "since": "2019-03-01",
            "coresignal_id": 78,
        },
        {
            "name": "Jo Sample",
            "title": "Chief Operating Officer",
            "since": "2026-09-14",
            "coresignal_id": 77,
        },
    ]
    text = str(leaders)
    assert "@" not in text and "network.example" not in text
    assert not any(word in text for word in NOT_KEPT_CONTACTS)
