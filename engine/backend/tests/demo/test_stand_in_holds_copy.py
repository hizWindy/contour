"""On the demo, any record a person can see can be written to (PLAN-V39 T4-3).

What the browser run found: 25 of the 65 sample companies were in our copy and not in the
stand-in for HubSpot, with every deal the rep sees. Logging a call for one answered "Not in
HubSpot. Nothing landed.", and a deal's "Make it a task" answered that the company couldn't be
found.

Now the stand-in takes in the whole copy as the app starts and after each reset
(`demo/hubspot.py`). So here, for every company and every deal of the filled copy, a call note
is sent and a task is previewed, before a reset and after one. The copy also looks synced: the
pages no longer say nothing was copied yet.

Integration: the test database and the memory model.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import func, select

from core.hubspot.connection import hubspot_provider
from core.hubspot.models import (
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotMeeting,
    HubSpotSync,
)
from demo import hubspot
from tests.demo.conftest import ADMIN_EMAIL, API, Site, sign_in

pytestmark = pytest.mark.integration

BATCH = 50  # the most notes one press sends


async def the_copy(site: Site) -> tuple[list[str], list[tuple[str, str]], list[str], list[str]]:
    """The ids in our copy: companies, deals (with their company), people and meetings."""
    async with site.sessions() as db:
        companies = list((await db.scalars(select(HubSpotCompany.hubspot_id))).all())
        deals = [
            (deal, company)
            for deal, company in (
                await db.execute(
                    select(HubSpotDeal.hubspot_deal_id, HubSpotDeal.hubspot_company_id)
                )
            ).all()
        ]
        people = list((await db.scalars(select(HubSpotContact.hubspot_id))).all())
        meetings = list((await db.scalars(select(HubSpotMeeting.hubspot_id))).all())
    return sorted(companies), sorted(deals), sorted(people), sorted(meetings)


async def log_a_call_for_each(site: Site, companies: list[str]) -> None:
    """Logs a call for every company, sends them all, and checks each one landed."""
    called_at = (datetime.now(UTC) - timedelta(minutes=5)).isoformat()
    notes: list[str] = []
    for company in companies:
        note = await site.post(
            "/companies/call-notes",
            json={
                "company_key": company,
                "text": "Rang about their office plans. No answer.",
                "source": "typed",
                "called_at": called_at,
                "outcome": "No answer",
            },
        )
        assert note["status"] == "to_confirm", note
        notes.append(note["id"])
    for start in range(0, len(notes), BATCH):
        part = notes[start : start + BATCH]
        sent = await site.post("/companies/call-notes/confirm", json={"ids": part})
        assert (sent["sending"], sent["skipped"]) == (len(part), []), sent
        await site.app.state.note_sender.wait()
    not_landed = [
        (company, note["status"], note["error"])
        for company, note_id in zip(companies, notes, strict=True)
        if (note := await site.get(f"/companies/call-notes/{note_id}"))["status"] != "logged"
    ]
    assert not_landed == []


async def preview_a_task(site: Site, company: str, deal: str | None = None) -> dict[str, Any]:
    body: dict[str, Any] = {
        "company_key": company,
        "subject": "Send the floor plan",
        "due": (datetime.now(UTC) + timedelta(days=3)).date().isoformat(),
    }
    if deal is not None:
        body["deal_id"] = deal
    answer = await site.browser.post(
        f"{API}/companies/assistant/tasks/preview",
        json=body,
        headers={"Idempotency-Key": str(uuid.uuid4())},
    )
    assert answer.status_code == 200, f"{company} {deal}: {answer.status_code} {answer.text}"
    found: dict[str, Any] = answer.json()
    return found


async def every_record_takes_a_write(site: Site) -> tuple[int, int]:
    companies, deals, people, meetings = await the_copy(site)
    stand_in = hubspot_provider(site.app)()
    # All of the copy is in the stand-in, each kind of record.
    assert set(companies) <= set(stand_in.companies)
    assert {deal for deal, _ in deals} <= set(stand_in.deals)
    assert set(people) <= set(stand_in.contacts)
    assert set(meetings) <= set(stand_in.meetings)

    await log_a_call_for_each(site, companies)
    for company in companies:
        previewed = await preview_a_task(site, company)
        assert previewed["plan"]["company_id"] == company
    for deal, company in deals:
        previewed = await preview_a_task(site, company, deal)
        assert previewed["plan"]["deal_id"] == deal
    return len(companies), len(deals)


async def test_every_company_and_deal_takes_a_call_note_and_a_task(demo_site: Site) -> None:
    await demo_site.ok("PATCH", "/settings", json={"values": {"call_notes_enabled": True}})

    companies, deals = await every_record_takes_a_write(demo_site)
    assert companies >= 65 and deals >= 20  # the samples are all there

    # A reset gives the app a new stand-in, which takes in the new samples the same way.
    done = await demo_site.browser.post(f"{API}/demo/reset")
    assert done.status_code == 200, done.text
    await sign_in(demo_site.browser, ADMIN_EMAIL)
    assert await every_record_takes_a_write(demo_site) == (companies, deals)


async def test_the_copy_looks_synced_after_a_start_and_after_a_reset(demo_site: Site) -> None:
    async def syncs() -> tuple[int, Any]:
        async with demo_site.sessions() as db:
            done = HubSpotSync.status == "done"
            count = await db.scalar(select(func.count()).select_from(HubSpotSync).where(done))
            row = await db.scalar(select(HubSpotSync).where(done))
        return count or 0, row

    count, row = await syncs()
    assert count == 1 and row.warnings == [hubspot.NOTHING_TO_COPY]
    assert (await demo_site.get("/hubspot/status"))["last_good_sync"] is not None
    projects = await demo_site.get("/strategy-meeting/projects")
    assert projects["copied_at"] is not None

    # A second start writes no second row: the list has a finished one.
    assert (await hubspot.settle(demo_site.app)).total == 0
    assert (await syncs())[0] == 1

    done = await demo_site.browser.post(f"{API}/demo/reset")
    assert done.status_code == 200, done.text
    await sign_in(demo_site.browser, ADMIN_EMAIL)
    assert (await syncs())[0] == 1  # the reset emptied the list, and wrote its own row
    assert (await demo_site.get("/strategy-meeting/projects"))["copied_at"] is not None
