"""The demo's HubSpot sync and meetings read: they change nothing (PLAN-V39 Part 2).

On live, a sync makes our copy the same as HubSpot. What HubSpot no longer has is removed: a
full sync deletes companies and deals, replaces every deal stage and team, and reads the people
and calls afresh. A full read of the meetings removes the ones HubSpot doesn't hold.

The demo's copy is its samples. Its stand-in for HubSpot holds the made-up companies, but not
every sample: Reporting's deals, the Strategy meeting's projects and the Ops jobs' deals are
written straight into the copy. A real sync from the stand-in would delete them.

So the demo's app gets these two in place of the real ones (`wire`, called by `demo/app.py`):

- `QuietSyncs`: "Sync now" and the daily sync job write one finished row that says, in plain
  words, that nothing was read or changed. Nothing in the copy is touched.
- `QuietMeetings`: opening Meetings starts no read, and its Sync button answers that the copy is
  fresh. The samples wrote the one read that says the meetings are in.

Both are the real classes with no HubSpot to ask, so anything they don't replace finds no client
and stops there, as on a site with no HubSpot key. Reads and writes that a person starts (a
task, a call note, a deal change) still go to the stand-in.
"""

from datetime import UTC, datetime
from typing import Any, Final, cast

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.config import get_settings
from core.hubspot.meetings import MeetingsRefresher, MeetingsStatus, SyncAnswer
from core.hubspot.meetings import status as meetings_status
from core.hubspot.models import HubSpotSync
from core.hubspot.sync import ModeChoice, SyncOut, SyncRunner, Trigger

NOTHING_TO_COPY: Final = (
    "This is the demo site. Its HubSpot is a stand-in that holds made-up companies, so this "
    "sync read nothing and changed nothing."
)


def _no_hubspot() -> None:
    """No client: what these two don't replace finds nothing to read."""
    return None


def _session() -> AsyncSession:
    """A session from the app's own pool, looked up when it is needed: building the app opens
    nothing."""
    from core.db.engine import get_sessionmaker

    return get_sessionmaker()()


# Used as the real classes use a session maker: called, to open one session.
SESSIONS: Final = cast("async_sessionmaker[AsyncSession]", _session)


class QuietSyncs(SyncRunner):
    """The demo's sync runner: every sync ends at once, having changed nothing."""

    def __init__(self) -> None:
        from core.memory.embedder import get_embedder

        super().__init__(
            sessions=SESSIONS, hubspot=_no_hubspot, embedder=get_embedder, settings=get_settings
        )

    async def start(self, *, trigger: Trigger, mode: ModeChoice = "auto") -> SyncOut:
        """One finished row, with the reason as its warning. The copy is not read or written."""
        now = datetime.now(UTC)
        async with self._sessions() as session:
            row = HubSpotSync(
                mode="full" if mode == "full" else "changes",
                trigger=trigger,
                status="done",
                warnings=[NOTHING_TO_COPY],
                started_at=now,
                finished_at=now,
            )
            session.add(row)
            await session.commit()
            await session.refresh(row)
            return SyncOut.model_validate(row)

    async def start_if_due(self) -> SyncOut | None:
        """No sync at a start: the samples are the copy."""
        return None


class QuietMeetings(MeetingsRefresher):
    """The demo's meetings refresher: it never reads, and says the copy is fresh."""

    def __init__(self) -> None:
        super().__init__(sessions=SESSIONS, hubspot=_no_hubspot)

    def soon(self) -> bool:
        return False

    async def sync_now(self) -> SyncAnswer:
        async with self._sessions() as session:
            found: MeetingsStatus = await meetings_status(session)
        return SyncAnswer("fresh", found.checked_at)


def wire(app: Any) -> None:
    """Puts the two on the app, where the core looks for its sync runner and its meetings
    refresher (`core.hubspot.connection`). Calling it again gives the app new ones."""
    app.state.hubspot_syncs = QuietSyncs()
    app.state.meetings_refresher = QuietMeetings()
