"""Ops' items on Today (PLAN-V35 T4-4), through core's hook (`core/today_items.py`). For a job's
project manager, with the Ops tick:

- **"Handover Thu: Northwind"** (Next up): each open job they manage whose handover day (the
  expected one, else the agreed one) is in the 7 days from today, the soonest first. It is due by
  5 pm that day in Melbourne (TBC), so Today sorts it among the day's other work.
- **"Handover was Fri: Northwind"** (Next up): each open job they manage whose handover day has
  passed. It stays until the job is Done or gets a later day, however long ago the day was
  (TBC): "was Fri" for the last 6 days, "was 5 Dec" before that. Its due time is still 5 pm on
  that day, so Today shows it as late. When there are too many, the most recently missed are
  kept first, before the handovers still to come. Today itself then lists the soonest due
  first, so a missed one sits above the ones to come.
- **"Variation waiting 14 days: Northwind"** (Waiting on you): each variation on a job they
  manage that has waited the days set in Admin (`ops_variation_waiting_days`, 14) or more, the
  oldest first. They have no due time, and Today puts the heaviest of those first, so each one
  weighs a point less than the one before it.

Each item opens the job. At most 5 in all, as Today keeps a project's list short: up to 3
handovers (the missed ones first), then the variations, then more handovers if there is room.
Nobody signed in, someone without the tick, and a Viewer (who can't act on a job) get none.

Fixed rules: it reads Ops' own tables and the Admin setting. No Claude, no HubSpot request.
"""

from collections.abc import Sequence
from datetime import date, datetime, time, timedelta
from typing import Final
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from apps.ops import job_store, variation_store
from apps.ops.job_store import JobFilters, JobRecord
from apps.ops.jobs import TICK, days_words, money, short_day, week_day
from apps.ops.lines import job_link
from apps.ops.rules import handover_day, stage_label, today_of
from core.prefs.service import effective_settings
from core.today_items import PER_PROJECT, TITLE_MAX, TodayAsk, TodayItem

MELBOURNE: Final = ZoneInfo("Australia/Melbourne")
WEEK_DAYS: Final = 7  # today and the 6 days after
DUE_AT: Final = time(17, 0)  # a handover is due by the end of its working day (TBC)
HANDOVERS_FIRST: Final = 3  # the handovers that always show, before the variations
HANDOVER_WEIGHT: Final = 70
VARIATION_WEIGHT: Final = 45  # the oldest one's: each later one weighs a point less


def titled(start: str, client: str) -> str:
    """ "Handover Thu: Northwind", cut to fit Today's title."""
    return f"{start}: {client}"[:TITLE_MAX].rstrip()


def missed_day(day: date, today: date) -> str:
    """How a missed handover's day reads: "Fri" within the last 6 days, when a week day names
    one day only, and "5 Dec" before that."""
    return f"{day:%a}" if (today - day).days < WEEK_DAYS else f"{day.day} {day:%b}"


def handover_item(record: JobRecord, today: date) -> TodayItem | None:
    """A job's handover as an item: still to come, or missed (see the module text). None for a
    job with no handover day."""
    job = record.job
    day = handover_day(job.handed_over_on, job.expected_handover, job.agreed_handover)
    if day is None:
        return None
    state = f"{job.percent_done}% done, at {stage_label(job.stage)}."
    if day < today:
        title = titled(f"Handover was {missed_day(day, today)}", job.client_name)
        line = f"Was due {week_day(day)}. {state}"
    else:
        title = titled(f"Handover {day:%a}", job.client_name)
        line = f"{week_day(day)}. {state}"
    return TodayItem(
        key=f"handover:{job.id}",
        kind="job_handover",
        title=title,
        link=job_link(job.id),
        place="next_up",
        line=line,
        due_at=datetime.combine(day, DUE_AT, tzinfo=MELBOURNE),
        weight=HANDOVER_WEIGHT,
        needs=(TICK,),
    )


async def today_items(session: AsyncSession, ask: TodayAsk) -> Sequence[TodayItem]:
    """See the module text."""
    user_id = ask.user_id
    if user_id is None or ask.viewer or not ask.may(TICK):
        return []
    today = today_of(ask.now)
    missed = await job_store.missed_handovers(session, user_id, today, limit=PER_PROJECT)
    due, _ = await job_store.find(
        session,
        JobFilters(
            open=True,
            manager_id=user_id,
            handover_from=today,
            handover_to=today + timedelta(days=WEEK_DAYS - 1),
        ),
        today,
        limit=PER_PROJECT,
        offset=0,
    )
    handovers = [
        item for record in (*missed, *due) if (item := handover_item(record, today)) is not None
    ]
    settings = await effective_settings(session)
    old, _ = await variation_store.oldest_waiting(
        session,
        limit=PER_PROJECT,
        manager_id=user_id,
        sent_by=today - timedelta(days=settings.ops_variation_waiting_days),
    )
    variations = [
        TodayItem(
            key=f"variation:{found.id}",
            kind="variation_waiting",
            title=titled(
                f"Variation waiting {days_words((today - found.sent_on).days)}", found.client_name
            ),
            link=job_link(found.job_id),
            place="waiting",
            line=f"{money(found.amount_cents)}, sent {short_day(found.sent_on)}.",
            weight=VARIATION_WEIGHT - place,
            needs=(TICK,),
        )
        for place, found in enumerate(old)
    ]
    first = handovers[:HANDOVERS_FIRST]
    room = PER_PROJECT - len(first)
    kept = variations[:room]
    return [*first, *kept, *handovers[HANDOVERS_FIRST : HANDOVERS_FIRST + room - len(kept)]]
