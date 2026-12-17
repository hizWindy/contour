"""The Strategy meeting's items on Today (PLAN-V38 choices 15 and 21), through core's hook
(`core/today_items.py`). At most four, so never more than Today's 5 a project:

- **"Update your key projects for tomorrow's strategy meeting"** (Next up, "Update now"): the day
  before, to anyone who owns a project that isn't ready, unless "Remind everyone the day before"
  is off (choice 6). Due when the meeting starts.
- **"Strategy meeting today, 9:00 am"** (Next up): on a meeting day until its meeting ends, and
  while a meeting is open, with how many projects are ready. "Start meeting" for the Run tick.
  Not while the list has no key projects (a team that hasn't picked them yet), unless a meeting
  is open.
- **"Minutes ready to send"** (Next up, "Send"): for the Run tick, once the last meeting ended and
  until its minutes are sent.
- **"2 late actions"** (Next up): the person's own open actions due before today. Due on the oldest
  one's day, at 5 pm in Melbourne (TBC), so Today shows it as late.

Nobody signed in, someone with neither tick, and a Viewer (who can't act on any of them) get none.
Fixed rules: the project's own tables, the settings and the copy of HubSpot. No Claude, no HubSpot
request. It never writes.
"""

from collections.abc import Sequence
from datetime import datetime, time
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import action_store
from apps.strategy_meeting.cycle import MELBOURNE
from apps.strategy_meeting.now import JOIN, RUN, read_standing, read_week
from core.prefs.service import effective_settings
from core.today_items import TodayAsk, TodayItem

PAGE: Final = "/strategy-meeting"
UPDATES_PAGE: Final = "/strategy-meeting/updates"
MINUTES_PAGE: Final = "/strategy-meeting/minutes"
ACTIONS_PAGE: Final = "/strategy-meeting/actions"
LATE_AT: Final = time(17, 0)  # an action is due by the end of its day (TBC)
REMINDER_WEIGHT: Final = 70
MEETING_WEIGHT: Final = 80
MINUTES_WEIGHT: Final = 75
LATE_WEIGHT: Final = 60
WAITING_ONE: Final = "of your projects isn't"
WAITING_MANY: Final = "of your projects aren't"


def clock_words(moment: datetime) -> str:
    """A time as the tile says it, in Melbourne: "9:00 am", "2:30 pm"."""
    local = moment.astimezone(MELBOURNE)
    hour = local.hour % 12 or 12
    return f"{hour}:{local.minute:02d} {'am' if local.hour < 12 else 'pm'}"


def count_words(count: int, one: str, many: str) -> str:
    return f"{count} {one if count == 1 else many}"


async def today_items(session: AsyncSession, ask: TodayAsk) -> Sequence[TodayItem]:
    """See the module text."""
    user_id = ask.user_id
    runs = ask.may(RUN)
    if user_id is None or ask.viewer or not (runs or ask.may(JOIN)):
        return []
    settings = await effective_settings(session)
    week = await read_week(session, settings, ask.now)
    phase = week.phase(runs=runs)
    items: list[TodayItem] = []
    remind = phase == "day_before" and settings.strategy_meeting_remind
    standing = await read_standing(session, settings, week) if remind or phase == "day" else []
    waiting = [item for item in standing if user_id in item.owners and not item.ready]
    if remind and waiting:
        items.append(
            TodayItem(
                key=f"update_reminder:{week.meeting_on.isoformat()}",
                kind="strategy_updates",
                title="Update your key projects for tomorrow's strategy meeting",
                link=UPDATES_PAGE,
                place="next_up",
                line=f"{count_words(len(waiting), WAITING_ONE, WAITING_MANY)} ready yet.",
                due_at=week.meeting_at,
                weight=REMINDER_WEIGHT,
                # No count: the title is a verb, so Today would read "2 Update your…". The line
                # already says how many aren't ready.
                button="Update now",
                needs=(JOIN, RUN),
            )
        )
    if phase == "day" and (standing or week.open is not None):  # no list yet: no meeting item
        ready = sum(1 for item in standing if item.ready)
        items.append(
            TodayItem(
                key=f"meeting:{week.meeting_on.isoformat()}",
                kind="strategy_meeting",
                title=(
                    "Strategy meeting now"
                    if week.open is not None
                    else f"Strategy meeting today, {clock_words(week.meeting_at)}"
                ),
                link=PAGE,
                place="next_up",
                line=f"{ready} of {count_words(len(standing), 'project', 'projects')} ready.",
                due_at=week.meeting_at,
                weight=MEETING_WEIGHT,
                button="Start meeting" if runs and week.open is None else None,
                needs=(JOIN, RUN),
            )
        )
    if runs and week.facts.minutes_waiting and week.last is not None:
        items.append(
            TodayItem(
                key=f"minutes:{week.last.id}",
                kind="strategy_minutes",
                title="Minutes ready to send",
                link=MINUTES_PAGE,
                place="next_up",
                line=f"From the meeting on {week.last.meeting_on:%a} "
                f"{week.last.meeting_on.day} {week.last.meeting_on:%b}.",
                weight=MINUTES_WEIGHT,
                button="Send",
                needs=(RUN,),
            )
        )
    late = await action_store.late(session, user_id, week.today)
    if late.count and late.oldest_due is not None:
        oldest = late.oldest_due
        items.append(
            TodayItem(
                key="late_actions",
                kind="strategy_late_actions",
                title=count_words(late.count, "late action", "late actions"),
                link=ACTIONS_PAGE,
                place="next_up",
                line=(
                    f"Was due {oldest:%a} {oldest.day} {oldest:%b}."
                    if late.count == 1
                    else f"The oldest was due {oldest:%a} {oldest.day} {oldest:%b}."
                ),
                due_at=datetime.combine(oldest, LATE_AT, tzinfo=MELBOURNE),
                weight=LATE_WEIGHT,
                count=late.count,
                needs=(JOIN, RUN),
            )
        )
    return items
