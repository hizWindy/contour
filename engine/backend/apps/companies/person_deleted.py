"""What Companies forgets when a person is deleted (PLAN-V41 T1-5), through the core's hook
(`core/person_deleted.py`).

Three AI helpers write for one person only: Plan my day, their call tips (choice 40: nobody else
reads them) and Calendar's summary of their week. Those rows go with the Delete. The next plan,
tips and summary are written from scratch if the person comes back, so Restore loses nothing.

**What stays.** Their past work: notes, pre-reads, weekly reports, thank-you emails and promises,
each with their name. And the people they stopped trying (`call_rests`), so Restore brings that list
back as it was.

A helper that is still writing for this person saves with an UPDATE of its own row, which then
finds nothing: it must never insert the row again.
"""

import uuid
from typing import Any, Final, cast

from fastapi import FastAPI
from sqlalchemy import CursorResult, delete
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.helper_models import CallTips, DayPlan, WeekSummary

# In this order in the sign-in log's "account deleted" (`forgot`).
FORGOTTEN: Final[tuple[tuple[str, type[DayPlan] | type[CallTips] | type[WeekSummary]], ...]] = (
    ("day_plans", DayPlan),
    ("call_tips", CallTips),
    ("week_summaries", WeekSummary),
)


async def person_deleted(app: FastAPI, session: AsyncSession, user_id: uuid.UUID) -> list[str]:
    """Deletes what Companies keeps for this person only, in the Delete's own transaction (the
    caller commits). Gives back the names of what was there."""
    gone: list[str] = []
    for name, table in FORGOTTEN:
        result = await session.execute(delete(table).where(table.user_id == user_id))
        if cast("CursorResult[Any]", result).rowcount:
            gone.append(name)
    return gone
