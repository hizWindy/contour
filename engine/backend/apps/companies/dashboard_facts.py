"""The Companies project's records for the Dashboards (PLAN-V30 T3-1): `core/dashboard_facts.py`.

- **Calls** (`logged_calls`): every call a rep logged in Contour (`companies.call_notes`), in any
  status: a call made is a call made, sent to HubSpot or not. Each says which HubSpot call it
  became once its write's `call` step is done (from `core.hubspot_writes`), so the Dashboards
  count it once. A meeting's transcript (Log meeting, PLAN-V17 T2-15) is marked `meeting_notes`:
  it is not a call made. A call on a Lead Finder lead not in HubSpot (`lead:<id>`), or one still
  waiting for its company, has no HubSpot company.
- **Pre-reads** (`pre_reads`): each pre-read (`companies.meeting_forms`) by its meeting's start,
  with when it was sent (none while it is drafting, a draft or failed).

Ids, times and states only: never a note's text, a name, an email address or a phone number.
"""

from collections.abc import Mapping, Sequence
from datetime import datetime
from typing import Any, Final

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.tables import CallNote, MeetingForm
from core.dashboard_facts import DashboardFacts, LoggedCall, PreRead
from core.hubspot.models import HubSpotWrite

LEAD_PREFIX: Final = "lead:"  # a Lead Finder lead not in HubSpot yet
TRANSCRIPT: Final = "transcript"


def hubspot_company(company_key: str | None) -> str | None:
    """The HubSpot company a key names, or None for a lead not in HubSpot (or no company yet)."""
    if not company_key or company_key.startswith(LEAD_PREFIX):
        return None
    return company_key


def call_landed(result: Mapping[str, Any] | None) -> str | None:
    """The HubSpot call a write made: its `call` step's id once that step is done."""
    steps = (result or {}).get("steps") or []
    for step in steps:
        if (
            isinstance(step, Mapping)
            and step.get("step") == "call"
            and step.get("status") == "done"
        ):
            found = step.get("hubspot_id")
            return str(found) if found else None
    return None


async def logged_calls(
    session: AsyncSession, since: datetime, until: datetime
) -> Sequence[LoggedCall]:
    """The calls logged in Contour after `since`, up to and including `until`, oldest first (the
    hook's window, `core/dashboard_facts.py`)."""
    rows = await session.execute(
        select(
            CallNote.id,
            CallNote.made_by,
            CallNote.company_key,
            CallNote.called_at,
            CallNote.contact_id,
            CallNote.source,
            CallNote.meeting_id,
            HubSpotWrite.result,
        )
        .outerjoin(HubSpotWrite, HubSpotWrite.id == CallNote.write_id)
        .where(CallNote.called_at > since, CallNote.called_at <= until)
        .order_by(CallNote.called_at, CallNote.id)
    )
    return [
        LoggedCall(
            id=str(note_id),
            made_by=made_by,
            hubspot_company_id=hubspot_company(company_key),
            called_at=called_at,
            contact_id=contact_id,
            hubspot_call_id=call_landed(result),
            meeting_notes=source == TRANSCRIPT or meeting_id is not None,
        )
        for note_id, made_by, company_key, called_at, contact_id, source, meeting_id, result in (
            rows.all()
        )
    ]


async def pre_reads(session: AsyncSession, since: datetime, until: datetime) -> Sequence[PreRead]:
    """The pre-reads for meetings that start after `since`, up to and including `until`, oldest
    first (the hook's window, `core/dashboard_facts.py`)."""
    rows = await session.execute(
        select(
            MeetingForm.id,
            MeetingForm.meeting_id,
            MeetingForm.company_key,
            MeetingForm.starts_at,
            MeetingForm.status,
            MeetingForm.sent_at,
        )
        .where(MeetingForm.starts_at > since, MeetingForm.starts_at <= until)
        .order_by(MeetingForm.starts_at, MeetingForm.id)
    )
    return [
        PreRead(
            id=str(form_id),
            meeting_id=meeting_id,
            hubspot_company_id=hubspot_company(company_key),
            starts_at=starts_at,
            sent_at=sent_at if status == "sent" else None,
        )
        for form_id, meeting_id, company_key, starts_at, status, sent_at in rows.all()
    ]


DASHBOARD_FACTS: Final = DashboardFacts(app="companies", calls=logged_calls, pre_reads=pre_reads)
