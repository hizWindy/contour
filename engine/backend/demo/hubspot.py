"""The demo's HubSpot: the copy is the samples, and the stand-in holds all of it (PLAN-V39).

On live, a sync makes our copy the same as HubSpot. What HubSpot no longer has is removed: a
full sync deletes companies and deals, replaces every deal stage and team, and reads the people
and calls afresh. A full read of the meetings removes the ones HubSpot doesn't hold.

The demo's copy is its samples. Some are made from the stand-in for HubSpot (the made-up
companies). Others are written straight into the copy: Reporting's leads, clients and deals,
the Strategy meeting's projects and the Ops jobs' deals. A real sync from the stand-in would
delete those.

**The copy goes into the stand-in** (`hold_the_copy`, PLAN-V39 T4-3). A person can open any
record of the copy and write to it: log a call, make a task, change a deal. Each write asks the
stand-in for the record first, and one it didn't hold answered "Not in HubSpot". So as the app
starts, and again after each reset, every company (with its offices), person, deal (with the
people on it), meeting, owner and deal stage of the copy that the stand-in doesn't hold is
added to it, as HubSpot would hold it. What the stand-in holds already is left as it is.

**The copy looks synced** (`looks_synced`). A reset empties the list of syncs, and the pages
then said nothing had been copied yet, above a full list. So the same moments write the one
finished row a quiet sync writes, when the list has none.

The demo's app gets these two in place of the real ones (`wire`, called by `demo/app.py`):

- `QuietSyncs`: "Sync now" and the daily sync job write one finished row that says, in plain
  words, that nothing was read or changed. Nothing in the copy is touched.
- `QuietMeetings`: opening Meetings starts no read, and its Sync button answers that the copy is
  fresh. The samples wrote the one read that says the meetings are in.

Both are the real classes with no HubSpot to ask, so anything they don't replace finds no client
and stops there, as on a site with no HubSpot key. Reads and writes that a person starts (a
task, a call note, a deal change) still go to the stand-in.
"""

import contextlib
import logging
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any, Final, cast

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.config import get_settings
from core.hubspot.client import Owner, Pipeline, Stage
from core.hubspot.mapping import LABELLED, load_field_map
from core.hubspot.meetings import MeetingsRefresher, MeetingsStatus, SyncAnswer
from core.hubspot.meetings import status as meetings_status
from core.hubspot.models import (
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealContact,
    HubSpotDealStage,
    HubSpotMeeting,
    HubSpotOffice,
    HubSpotOwner,
    HubSpotSync,
)
from core.hubspot.sync import Mode, ModeChoice, SyncOut, SyncRunner, Trigger

log = logging.getLogger(__name__)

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
        async with self._sessions() as session:
            row = finished_sync(
                datetime.now(UTC), trigger=trigger, mode="full" if mode == "full" else "changes"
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


# --- The copy looks synced -----------------------------------------------------------------------


def finished_sync(now: datetime, *, trigger: Trigger, mode: Mode) -> HubSpotSync:
    """The one row a sync leaves on the demo: finished at once, saying nothing was changed."""
    return HubSpotSync(
        mode=mode,
        trigger=trigger,
        status="done",
        warnings=[NOTHING_TO_COPY],
        started_at=now,
        finished_at=now,
    )


async def looks_synced(session: AsyncSession, now: datetime) -> bool:
    """Writes the finished row when the list of syncs has no finished one, so the pages say when
    the copy was made instead of "nothing copied yet". True when it wrote one. The caller
    commits."""
    done = await session.scalar(
        select(func.count()).select_from(HubSpotSync).where(HubSpotSync.status == "done")
    )
    if done:
        return False
    session.add(finished_sync(now, trigger="startup", mode="full"))
    return True


# --- The copy goes into the stand-in --------------------------------------------------------------


@dataclass(frozen=True)
class Held:
    """What one pass added to the stand-in."""

    companies: int = 0
    people: int = 0
    deals: int = 0
    meetings: int = 0

    @property
    def total(self) -> int:
        return self.companies + self.people + self.deals + self.meetings


def _text(value: object) -> str | None:
    """One of our columns' values as HubSpot would send it: text, with times in UTC."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.astimezone(UTC).isoformat().replace("+00:00", "Z")
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, Decimal):
        return format(value, "f")
    return str(value)


def _properties(row: object, names: dict[str, str]) -> dict[str, str | None]:
    """A row of the copy as HubSpot's properties: `names` is each column's name in HubSpot."""
    return {name: _text(getattr(row, column, None)) for column, name in names.items()}


async def _codes(stand_in: Any) -> dict[str, dict[str, str]]:
    """For each company field HubSpot keeps as a code (industry, lifecycle stage): the code of
    each label, by the stand-in's own list. Our copy keeps the label."""
    return {
        item.name: {choice.label.casefold(): choice.value for choice in item.choices}
        for item in await stand_in.properties("companies")
        if item.choices
    }


async def hold_the_copy(session: AsyncSession, stand_in: Any) -> Held:
    """Adds to the stand-in for HubSpot every record of our copy it doesn't hold: owners, deal
    stages, companies with their offices, people, deals with the people on them, and meetings.
    It only adds: what the stand-in holds already stays as it is, and the copy is only read."""
    fields = load_field_map()
    company_names = {str(column): name for column, name in fields.companies.items()}
    deal_names = {str(column): name for column, name in fields.deals.items()}
    custom_names = {str(key): name for key, name in fields.deal_custom.items()}
    office_names = {
        office.label: {str(column): name for column, name in office.fields.items()}
        for office in fields.offices
    }
    labelled = {company_names[column] for column in LABELLED if column in company_names}
    codes = await _codes(stand_in)

    known = {owner.id for owner in (*stand_in.owners_active, *stand_in.owners_archived)}
    for owner in (await session.scalars(select(HubSpotOwner))).all():
        if owner.owner_id not in known:
            target = stand_in.owners_archived if owner.archived else stand_in.owners_active
            target.append(Owner(owner.owner_id, owner.name, owner.archived))

    stages = (
        await session.scalars(
            select(HubSpotDealStage).order_by(
                HubSpotDealStage.pipeline_id, HubSpotDealStage.display_order
            )
        )
    ).all()
    pipelines = {pipeline.id: pipeline for pipeline in stand_in.pipeline_list}
    for stage in stages:
        pipeline = pipelines.get(stage.pipeline_id) or Pipeline(
            stage.pipeline_id, stage.pipeline, ()
        )
        if all(have.id != stage.stage_id for have in pipeline.stages):
            more = Stage(stage.stage_id, stage.label, stage.closed, stage.display_order)
            ordered = tuple(sorted((*pipeline.stages, more), key=lambda item: item.order))
            pipeline = Pipeline(pipeline.id, pipeline.label, ordered)
        pipelines[pipeline.id] = pipeline
    stand_in.pipeline_list = list(pipelines.values())

    offices: dict[str, list[HubSpotOffice]] = {}
    for office in (await session.scalars(select(HubSpotOffice))).all():
        offices.setdefault(office.hubspot_company_id, []).append(office)
    companies = 0
    for company in (await session.scalars(select(HubSpotCompany))).all():
        if company.hubspot_id in stand_in.companies:
            continue
        properties = _properties(company, company_names)
        for name in labelled:  # HubSpot keeps the code, our copy the label
            label = properties.get(name)
            if label is not None:
                properties[name] = codes.get(name, {}).get(label.casefold(), label)
        for office in offices.get(company.hubspot_id, ()):
            properties.update(_properties(office, office_names.get(office.label, {})))
        stand_in.add_company(company.hubspot_id, **properties)
        companies += 1

    people = 0
    for person in (await session.scalars(select(HubSpotContact))).all():
        if person.hubspot_id in stand_in.contacts:
            continue
        first, _, last = person.name.partition(" ")
        stand_in.add_contact(
            person.hubspot_id,
            firstname=person.first_name or first or None,
            lastname=person.last_name or last or None,
            jobtitle=person.job_title,
            phone=person.phone,
            mobilephone=person.mobile,
            email=person.email,
            associatedcompanyid=person.hubspot_company_id,
        )
        people += 1

    on_deal: dict[str, list[str]] = {}
    for link in (await session.scalars(select(HubSpotDealContact))).all():
        on_deal.setdefault(link.hubspot_deal_id, []).append(link.hubspot_contact_id)
    deals = 0
    for deal in (await session.scalars(select(HubSpotDeal))).all():
        if deal.hubspot_deal_id in stand_in.deals:
            continue
        properties = _properties(deal, deal_names)
        for key, value in (deal.custom_fields or {}).items():
            if key in custom_names:
                properties[custom_names[key]] = value
        stand_in.add_deal(
            deal.hubspot_deal_id,
            deal.hubspot_company_id,
            contacts=on_deal.get(deal.hubspot_deal_id, ()),
            **properties,
        )
        deals += 1

    meetings = 0
    for meeting in (await session.scalars(select(HubSpotMeeting))).all():
        if meeting.hubspot_id in stand_in.meetings:
            continue
        stand_in.add_meeting(
            meeting.hubspot_id,
            companies=[meeting.hubspot_company_id] if meeting.hubspot_company_id else [],
            contacts=list(meeting.contact_ids or ()),
            hs_meeting_title=meeting.title,
            hs_meeting_start_time=_text(meeting.starts_at),
            hs_meeting_end_time=_text(meeting.ends_at),
            hs_meeting_location=meeting.location,
            hs_meeting_outcome=meeting.outcome,
            hs_internal_meeting_notes=meeting.notes,
            hubspot_owner_id=meeting.owner_id,
        )
        meetings += 1
    return Held(companies=companies, people=people, deals=deals, meetings=meetings)


async def settle(app: Any, now: datetime | None = None) -> Held:
    """After a start and after a reset: the stand-in the app holds takes in the copy, and the
    copy looks synced. Says what the stand-in took in."""
    from core.hubspot.connection import hubspot_provider

    stand_in = hubspot_provider(app)()
    async with SESSIONS() as session:
        held = await hold_the_copy(session, stand_in)
        if await looks_synced(session, now or datetime.now(UTC)):
            await session.commit()
    log.info(
        "demo_stand_in_holds_the_copy",
        extra={
            "companies": held.companies,
            "people": held.people,
            "deals": held.deals,
            "meetings": held.meetings,
        },
    )
    return held


def install(app: Any) -> None:
    """The demo's own wiring, on an app that is built and not yet started: `settle` runs as the
    app starts, after its own start and before it takes any request. A reset calls `settle`
    itself, once the new stand-in is on the app (`demo/reset.py`)."""
    inner = app.router.lifespan_context

    @contextlib.asynccontextmanager
    async def lifespan(started: Any) -> AsyncIterator[Any]:
        async with inner(started) as state:
            await settle(app)
            yield state

    app.router.lifespan_context = lifespan
