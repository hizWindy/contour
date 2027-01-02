"""What starts once a person's words about a call or a meeting are in HubSpot (PLAN-V41 T3-3 and
T3-4): what we promised is read from them, and a held meeting gets its thank-you email.

Two places tell us, each once, and neither waits:

- **The sender of call notes** (`note_batch.NoteSender`, through `note_landed`): a call, or a
  meeting logged with "Log meeting", put something in HubSpot.
- **Calendar** (`meeting_went`, through the core's hook in `core/booked_meetings.py`): "How did it
  go?" was answered, and HubSpot has the answer.

Each thing starts its own work in the background, asks first whether it may (its switch, its cap for
the day), and never raises. So one that is switched off, or that fails, changes nothing for the
send, and nothing for the others.
"""

import uuid

from fastapi import FastAPI

from apps.companies import promises_job
from apps.companies.deals.ahead import deals_changed
from apps.companies.thank_you_writer import writer_of
from core.booked_meetings import MeetingWent


def note_landed(app: FastAPI, company_id: str, note_id: uuid.UUID) -> None:
    """A call note of this HubSpot company is in HubSpot, or a part of it."""
    deals_changed(app, company_id=company_id)  # its deals' reviews (PLAN-V40 choice 28)
    promises_job.note_sent(app, note_id)  # what we promised
    writer_of(app).note_sent(note_id)  # the thank-you email, when it was a meeting


def meeting_went(app: FastAPI, went: MeetingWent) -> None:
    """A booked meeting's "How did it go?" is in HubSpot."""
    promises_job.meeting_went(app, went)  # what we promised
    writer_of(app).meeting_went(went)  # the thank-you email, when it was held
