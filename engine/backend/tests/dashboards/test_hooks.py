"""PLAN-V30 T3-1: core's hook for the Dashboards (`core/dashboard_facts.py`), as each project gives
it: the Companies project's call logs and pre-reads, and the Lead Finder's leads sent to HubSpot.
Each reads its own tables only, within the window asked, and gives ids and times, never a note's
text. Every name is made up.
"""

import uuid
from datetime import timedelta

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.app import APP as COMPANIES
from apps.companies.dashboard_facts import call_landed, hubspot_company, logged_calls, pre_reads
from apps.companies.tables import CallNote, MeetingForm
from apps.lead_finder.app import APP as LEAD_FINDER
from apps.lead_finder.dashboard_facts import sent_leads
from core.dashboard_facts import LoggedCall
from core.hubspot.models import HubSpotWrite
from tests.dashboards.samples import NOW
from tests.lead_finder.factories import make_lead


def test_each_project_gives_its_own_records_through_the_hook() -> None:
    assert COMPANIES.dashboard_facts is not None
    assert (COMPANIES.dashboard_facts.calls, COMPANIES.dashboard_facts.pre_reads) == (
        logged_calls,
        pre_reads,
    )
    assert COMPANIES.dashboard_facts.sent_leads is None
    assert LEAD_FINDER.dashboard_facts is not None
    assert LEAD_FINDER.dashboard_facts.sent_leads is sent_leads


def test_a_call_logs_hubspot_company_and_the_call_it_became() -> None:
    assert hubspot_company("301") == "301"
    assert hubspot_company("lead:3f2b") is None  # a Lead Finder lead not in HubSpot yet
    assert hubspot_company(None) is None  # a call that waits for its company
    done = {
        "steps": [
            {"step": "task:1", "status": "done"},
            {"step": "call", "status": "done", "hubspot_id": "k7"},
        ]
    }
    assert call_landed(done) == "k7"
    assert call_landed({"steps": [{"step": "call", "status": "uncertain"}]}) is None
    assert call_landed({"steps": [{"step": "call", "status": "done"}]}) is None
    assert call_landed(None) is None
    assert call_landed({}) is None


def note(**values: object) -> CallNote:
    made: dict[str, object] = {
        "company_key": "301",
        "company_name": "Northwind",
        "text": "Spoke to Jo Sample about the lease.",
        "source": "typed",
        "called_at": NOW - timedelta(days=1),
        "status": "to_confirm",
    }
    return CallNote(**(made | values))


@pytest.mark.integration
async def test_the_call_logs_come_with_their_hubspot_call_and_nothing_else(
    session: AsyncSession,
) -> None:
    write = HubSpotWrite(
        id=uuid.uuid4(),
        app="companies",
        subject="call_note:a",
        status="partial",  # the call landed, a task didn't
        plan={},
        result={"steps": [{"step": "call", "status": "done", "hubspot_id": "k1"}]},
    )
    session.add(write)
    await session.flush()
    session.add_all(
        [
            note(status="partial", write_id=write.id, contact_id="p1"),
            note(
                company_key="lead:3f2b",
                company_name="Acme Freight",
                called_at=NOW - timedelta(hours=23),
            ),
            note(
                status="needs_company",
                company_key=None,
                company_name=None,
                company_heard="North Wind",
                called_at=NOW - timedelta(hours=22),
            ),
            note(source="transcript", meeting_id="m1", called_at=NOW - timedelta(days=2)),
            note(called_at=NOW - timedelta(days=40)),  # before the window
            note(called_at=NOW + timedelta(minutes=5)),  # after it
        ]
    )
    await session.commit()
    found = await logged_calls(session, NOW - timedelta(days=30), NOW)
    assert [type(item) for item in found] == [LoggedCall] * 4
    assert [(c.hubspot_company_id, c.hubspot_call_id, c.meeting_notes) for c in found] == [
        ("301", None, True),  # the meeting's notes, the oldest first
        ("301", "k1", False),
        (None, None, False),
        (None, None, False),
    ]
    assert found[1].contact_id == "p1"
    assert all(not hasattr(item, "text") for item in found)  # a note's words never leave


@pytest.mark.integration
async def test_the_pre_reads_come_by_their_meetings_start_with_when_each_was_sent(
    session: AsyncSession,
) -> None:
    def form(meeting: str | None, days: float, status: str, **more: object) -> MeetingForm:
        return MeetingForm(
            meeting_id=meeting,
            company_key=str(more.pop("company_key", "302")),
            company_name="Sample Logistics Pty Ltd",
            title="Intro",
            starts_at=NOW + timedelta(days=days),
            status=status,
            **more,
        )

    session.add_all(
        [
            form("m1", 2, "draft"),
            form("m2", -3, "sent", sent_at=NOW - timedelta(days=4)),
            form(None, 1, "drafting", company_key="lead:9c1d"),  # a meeting typed in
            form("m4", 90, "draft"),  # past the window
        ]
    )
    await session.commit()
    found = await pre_reads(session, NOW - timedelta(days=30), NOW + timedelta(days=60))
    assert [(f.meeting_id, f.hubspot_company_id, f.sent_at) for f in found] == [
        ("m2", "302", NOW - timedelta(days=4)),
        (None, None, None),
        ("m1", "302", None),
    ]


@pytest.mark.integration
async def test_the_leads_sent_to_hubspot_come_with_when_their_send_landed(
    session: AsyncSession,
) -> None:
    sent = make_lead("Northwind", status="sent", hubspot_id="301", hubspot_status="in_hubspot")
    twice = make_lead("Acme Freight", status="sent", hubspot_id="303", hubspot_status="in_hubspot")
    test_set = make_lead("Sample Test Co", status="sent", hubspot_id="309", is_test=True)
    failed = make_lead("Bright Fitouts", status="new", hubspot_id=None)
    old = make_lead("Faraway Foods", status="sent", hubspot_id="311", hubspot_status="in_hubspot")
    session.add_all([sent, twice, test_set, failed, old])
    await session.flush()

    def write(lead_id: uuid.UUID, status: str, days: float) -> HubSpotWrite:
        return HubSpotWrite(
            app="lead_finder",
            subject=f"lead:{lead_id}",
            status=status,
            plan={},
            result={},
            finished_at=NOW - timedelta(days=days),
        )

    session.add_all(
        [
            write(sent.id, "done", 4),
            write(twice.id, "failed", 9),  # its first try failed: the send is the later one
            write(twice.id, "partial", 2),
            write(test_set.id, "done", 3),  # the test set never counts
            write(failed.id, "failed", 5),
            write(old.id, "done", 45),  # before the window
        ]
    )
    await session.commit()
    found = await sent_leads(session, NOW - timedelta(days=31), NOW)
    assert [(lead.hubspot_company_id, lead.sent_at) for lead in found] == [
        ("301", NOW - timedelta(days=4)),
        ("303", NOW - timedelta(days=2)),
    ]
    assert found[0].id == str(sent.id)


# --- The window's edges: after `since`, up to and including `until` -------------------------------

SINCE, UNTIL = NOW - timedelta(days=30), NOW


@pytest.mark.integration
async def test_each_reader_keeps_a_record_at_until_and_leaves_one_at_since(
    session: AsyncSession,
) -> None:
    """The hook's window is `(since, until]` (`core/dashboard_facts.py`), the way the Dashboards
    count (`since < at <= until`, like our copy's calls): a call logged at `until` (now) counts,
    one at `since` is in the window before. So two windows that meet never count it twice."""
    session.add_all(
        [
            note(called_at=SINCE, contact_id="at-since"),
            note(called_at=SINCE + timedelta(seconds=1), contact_id="just-after"),
            note(called_at=UNTIL, contact_id="at-until"),
            note(called_at=UNTIL + timedelta(seconds=1), contact_id="just-after-until"),
        ]
    )
    session.add_all(
        [
            MeetingForm(
                meeting_id=meeting_id,
                company_key="302",
                company_name="Sample Logistics Pty Ltd",
                title="Intro",
                starts_at=starts_at,
                status="draft",
            )
            for meeting_id, starts_at in (
                ("m-since", SINCE),
                ("m-after", SINCE + timedelta(seconds=1)),
                ("m-until", UNTIL),
                ("m-later", UNTIL + timedelta(seconds=1)),
            )
        ]
    )
    leads = {
        days: make_lead(f"Sample Edge {days}", status="sent", hubspot_id=f"40{days}")
        for days in (0, 1, 2, 3)
    }
    session.add_all(leads.values())
    await session.flush()
    landed = (SINCE, SINCE + timedelta(seconds=1), UNTIL, UNTIL + timedelta(seconds=1))
    session.add_all(
        [
            HubSpotWrite(
                app="lead_finder",
                subject=f"lead:{lead.id}",
                status="done",
                plan={},
                result={},
                finished_at=at,
            )
            for lead, at in zip(leads.values(), landed, strict=True)
        ]
    )
    await session.commit()

    calls = await logged_calls(session, SINCE, UNTIL)
    assert [call.contact_id for call in calls] == ["just-after", "at-until"]
    forms = await pre_reads(session, SINCE, UNTIL)
    assert [form.meeting_id for form in forms] == ["m-after", "m-until"]
    sent = await sent_leads(session, SINCE, UNTIL)
    assert [lead.hubspot_company_id for lead in sent] == ["401", "402"]
    # The window before ends where this one starts: the edge falls in that one, once.
    before = await logged_calls(session, SINCE - timedelta(days=30), SINCE)
    assert [call.contact_id for call in before] == ["at-since"]
    assert [
        form.meeting_id for form in await pre_reads(session, SINCE - timedelta(days=1), SINCE)
    ] == ["m-since"]
