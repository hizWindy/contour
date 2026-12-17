"""The meeting's own settings (PLAN-V38 choice 6): what Meeting settings shows and saves.

A person with the Run tick changes these, and nothing else: the day, the time (Melbourne's), how
often, "Remind everyone the day before", and who also gets the minutes. They are saved in the
same store as every setting (`core.prefs`), so Admin → Settings and this pop-up always agree.
The field map, the rules' numbers, the AI switches and "Project names in emails" stay with the
Platform admin, and the pop-up only says where the status update is saved.

- **Who also gets the minutes** is picked by name, from every active account with a Contour
  address (`people`). The settings keep their addresses (`strategy_meeting_minutes_to`), so a
  person must be an active account with a Contour address (`internal_email_domains`): the minutes
  never go outside (choice 22).
- **Every two weeks** counts from the next meeting's week (`strategy_meeting_count_from`), or the
  day picked as the next meeting. Weekly clears it. Saved again, still every two weeks on the same
  day with no day picked, it keeps the day it counts from, so changing only the reminder never
  moves the fortnight.
"""

import logging
from datetime import date, datetime, time
from typing import Any, Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import fields, team_store
from apps.strategy_meeting.cycle import (
    MeetingFacts,
    Schedule,
    first_on_or_after,
    next_meeting,
    schedule_of,
    starts_at,
    today_of,
)
from apps.strategy_meeting.schemas import (
    StrategyMeetingSettingsIn,
    StrategyMeetingSettingsOut,
    StrategyMinutesPeopleOut,
    StrategyMinutesPersonOut,
    StrategyPersonOut,
)
from core.api.errors import Problem
from core.config import MEETING_SETTINGS, Settings, clock_minutes
from core.email.internal import only_internal
from core.prefs.service import effective_settings, patch_settings

log = logging.getLogger(__name__)

TIME_ZONE: Final = "Australia/Melbourne"
ACCOUNTS_MOST: Final = 2000  # active accounts read to pick from: far above Contour's team
NOT_SAVED_TITLE: Final = "The meeting's settings weren't saved"
CHECK_WORDS: Final = "Check the day, the time and who gets the minutes, then save again."


def _invalid(detail: str, field: str) -> Problem:
    return Problem(
        422,
        NOT_SAVED_TITLE,
        detail,
        code="meeting_settings_invalid",
        errors=[{"field": f"body.{field}", "message": detail}],
    )


async def read(
    session: AsyncSession, settings: Settings, now: datetime, *, can_change: bool
) -> StrategyMeetingSettingsOut:
    """The pop-up as it stands. The next meeting is by the settings alone: a meeting that is
    open, or ended today, doesn't move it."""
    schedule = schedule_of(settings)
    meeting_on = next_meeting(schedule, today_of(now), MeetingFacts())
    picked = await team_store.by_emails(session, settings.strategy_meeting_minutes_to)
    return StrategyMeetingSettingsOut(
        day=settings.strategy_meeting_day,
        time=settings.strategy_meeting_time,
        every=settings.strategy_meeting_every,
        time_zone=TIME_ZONE,
        next_meeting_on=meeting_on,
        next_meeting_at=starts_at(schedule, meeting_on),
        remind=settings.strategy_meeting_remind,
        minutes_to=[StrategyPersonOut(id=account.id, name=account.name) for account in picked],
        saved_to=fields.saved_to(settings, "status"),
        can_change=can_change,
    )


async def people(session: AsyncSession, settings: Settings) -> StrategyMinutesPeopleOut:
    """Who can get the minutes: every active account with a Contour address, by name, with that
    address and nothing else about them. The same rule `save` checks."""
    accounts = await team_store.active(session, most=ACCOUNTS_MOST)
    ours = set(
        only_internal(
            [account.email for account in accounts], settings.internal_email_domains
        ).allowed
    )
    return StrategyMinutesPeopleOut(
        people=[
            StrategyMinutesPersonOut(id=account.id, name=account.name, email=account.email)
            for account in accounts
            if account.email in ours
        ]
    )


async def save(
    session: AsyncSession, settings: Settings, body: StrategyMeetingSettingsIn, now: datetime
) -> StrategyMeetingSettingsOut:
    """Saves the meeting's own settings, all or none, and nothing else. Raises Problem 422
    `meeting_settings_invalid` in plain words: a person who isn't an active account, an address
    that isn't Contour's, or a first meeting that isn't on the day or is in the past."""
    picked = await team_store.by_ids(session, body.minutes_to)
    if len(picked) != len(set(body.minutes_to)):
        raise _invalid("Someone picked isn't on the team any more. Pick again.", "minutes_to")
    refused = set(only_internal([a.email for a in picked], settings.internal_email_domains).refused)
    outside = [account.name for account in picked if account.email in refused]
    if outside:
        raise _invalid(
            f"{outside[0]} has no Contour address, so they can't get the minutes.", "minutes_to"
        )
    values: dict[str, Any] = {
        "strategy_meeting_day": body.day,
        "strategy_meeting_time": body.time,
        "strategy_meeting_every": body.every,
        "strategy_meeting_count_from": _count_from(body, settings, today_of(now)),
        "strategy_meeting_remind": body.remind,
        "strategy_meeting_minutes_to": [account.email for account in picked],
    }
    if set(values) != set(MEETING_SETTINGS):  # never anything but the meeting's own
        raise RuntimeError("the meeting's settings changed without this route")
    await session.commit()  # it only read: patch_settings takes its own lock
    try:
        await patch_settings(session, values)
    except Problem as problem:
        if problem.status != 422:
            raise
        found: list[dict[str, Any]] = problem.extra.get("errors") or []
        log.warning(
            "strategy_meeting_settings_refused",
            extra={"fields": sorted(str(error.get("field")) for error in found)},
        )
        raise _invalid(CHECK_WORDS, "day") from None
    log.info("strategy_meeting_settings_saved", extra={"every": body.every, "day": body.day})
    saved = await effective_settings(session)
    await session.commit()
    return await read(session, saved, now, can_change=True)


def _count_from(body: StrategyMeetingSettingsIn, settings: Settings, today: date) -> str | None:
    """The day two-weekly meetings count from. Weekly has none. Still every two weeks on the same
    day, with no first meeting picked: the day it counts from now, so the fortnight never moves.
    Else the first meeting picked, or the next one on the calendar."""
    if body.every == "weekly":
        return None
    kept = settings.strategy_meeting_count_from
    if (
        body.first_meeting_on is None
        and kept is not None
        and settings.strategy_meeting_every == "every_two_weeks"
        and settings.strategy_meeting_day == body.day
    ):
        return kept
    minutes = clock_minutes(body.time)
    weekly = Schedule(day=body.day, at=time(minutes // 60, minutes % 60), every="weekly")
    first = body.first_meeting_on or first_on_or_after(weekly, today)
    if first.weekday() != weekly.weekday:
        raise _invalid(f"Pick a {body.day.capitalize()} for the first meeting.", "first_meeting_on")
    if first < today:
        raise _invalid("Pick today or a later day for the first meeting.", "first_meeting_on")
    return first.isoformat()
