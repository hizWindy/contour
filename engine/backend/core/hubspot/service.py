"""Saves HubSpot rows into our copy, from an export file or from the sync. Safe to run again: it
updates, never duplicates.

The export and the sync share the same savers (`upsert_companies`, `replace_offices`,
`upsert_deals`), so a row means the same thing whichever way it came in. Rows go in chunks:
Postgres takes at most 65,535 values in one statement, and Contour has about 14,000 companies.
"""

from collections.abc import Collection, Iterable, Mapping, Sequence
from datetime import UTC, datetime
from typing import Any, cast

from pydantic import BaseModel, ConfigDict
from sqlalchemy import CursorResult, bindparam, delete, func, literal, select, update
from sqlalchemy.dialects.postgresql import JSONB, insert
from sqlalchemy.ext.asyncio import AsyncSession

from core.hubspot.deals import same_stage
from core.hubspot.importer import CompanyRow, DealRow, HubSpotExport, OfficeRow
from core.hubspot.mapping import AGES_OWED, DealContactRow, DealStageRow
from core.hubspot.models import (
    HubSpotCompany,
    HubSpotDeal,
    HubSpotDealContact,
    HubSpotDealStage,
    HubSpotOffice,
    HubSpotOwner,
    HubSpotOwnerTeam,
)

CHUNK = 500  # rows in one statement: 500 rows x about 30 columns stays far under the limit
ID_CHUNK = 5000  # ids in one IN list


class ImportResult(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    companies: int
    offices: int
    deals: int
    skipped_sheets: list[str]
    skipped_rows: int
    profiles_rebuilt: int = 0  # company profiles built for memory after the import


class SourceCounts(BaseModel):
    export: int = 0
    api: int = 0


class HubSpotSummary(BaseModel):
    companies: int
    offices: int
    deals: int
    owners: int = 0
    last_imported_at: datetime | None
    companies_by_source: SourceCounts = SourceCounts()


def _chunks[T](items: Sequence[T], size: int = CHUNK) -> Iterable[Sequence[T]]:
    for start in range(0, len(items), size):
        yield items[start : start + size]


async def upsert_companies(
    session: AsyncSession, companies: Sequence[CompanyRow], *, source: str
) -> int:
    """Adds or updates each company by `hubspot_id`. Every column is replaced, and `source` and
    `imported_at` say where and when this copy came from. The caller commits."""
    return len(await upsert_company_rows(session, companies, source=source))


async def upsert_company_rows(
    session: AsyncSession,
    companies: Sequence[CompanyRow],
    *,
    source: str,
    saved_before: datetime | None = None,
) -> list[str]:
    """`upsert_companies`, returning the ids it wrote. With `saved_before`, a company our copy
    saved at or after that moment is left as it is: a sync that read HubSpot earlier never
    overwrites it with older values (PLAN-V15 T1-5).

    `last_activity` never moves back (PLAN-V18 T1-3): the newer of ours and the one read is kept.
    So a call our copy noted when it landed stays until HubSpot's own date catches up, and an
    export (which has none) leaves it as it is."""
    rows = [company.model_dump() | {"source": source} for company in companies]
    written: list[str] = []
    for chunk in _chunks(rows):
        statement = insert(HubSpotCompany).values(list(chunk))
        replaced: dict[str, Any] = {
            name: statement.excluded[name] for name in chunk[0] if name != "hubspot_id"
        }
        if "last_activity" in replaced:
            replaced["last_activity"] = func.greatest(
                HubSpotCompany.__table__.c.last_activity, statement.excluded.last_activity
            )
        upsert = statement.on_conflict_do_update(
            index_elements=[HubSpotCompany.hubspot_id],
            set_={**replaced, "imported_at": func.now()},
            where=None if saved_before is None else HubSpotCompany.imported_at < saved_before,
        )
        written += list(await session.scalars(upsert.returning(HubSpotCompany.hubspot_id)))
    return written


async def replace_offices(
    session: AsyncSession, company_ids: Sequence[str], offices: Sequence[OfficeRow]
) -> int:
    """Offices have no id in HubSpot (they are company fields), so the offices of these
    companies are deleted and saved again. The caller commits."""
    for ids in _chunks(list(dict.fromkeys(company_ids)), ID_CHUNK):
        await session.execute(
            delete(HubSpotOffice).where(HubSpotOffice.hubspot_company_id.in_(list(ids)))
        )
    rows = [office.model_dump() for office in offices]
    for chunk in _chunks(rows):
        await session.execute(insert(HubSpotOffice).values(list(chunk)))
    return len(rows)


async def upsert_deals(
    session: AsyncSession,
    deals: Sequence[DealRow],
    *,
    source: str,
    saved_before: datetime | None = None,
) -> int:
    """Adds or updates each deal by `hubspot_deal_id`. Returns how many it wrote. With
    `saved_before`, a deal saved at or after that moment is left as it is (PLAN-V15 T1-5). The
    caller commits."""
    return len(await upsert_deal_rows(session, deals, source=source, saved_before=saved_before))


async def upsert_deal_rows(
    session: AsyncSession,
    deals: Sequence[DealRow],
    *,
    source: str,
    saved_before: datetime | None = None,
) -> list[str]:
    """`upsert_deals`, returning the ids it wrote. Each row it wrote stays locked by the
    caller's transaction until it commits, so nothing else changes it meanwhile."""
    rows = [deal.model_dump() | {"source": source} for deal in deals]
    written: list[str] = []
    for chunk in _chunks(rows):
        statement = insert(HubSpotDeal).values(list(chunk))
        upsert = statement.on_conflict_do_update(
            index_elements=[HubSpotDeal.hubspot_deal_id],
            set_={
                **{
                    name: statement.excluded[name] for name in chunk[0] if name != "hubspot_deal_id"
                },
                "imported_at": func.now(),
            },
            where=None if saved_before is None else HubSpotDeal.imported_at < saved_before,
        )
        written += await session.scalars(upsert.returning(HubSpotDeal.hubspot_deal_id))
    return written


async def upsert_owners(session: AsyncSession, owners: Sequence[dict[str, Any]]) -> int:
    """Adds or updates each owner (`owner_id`, `name`, `archived`). The caller commits."""
    for chunk in _chunks(list(owners)):
        statement = insert(HubSpotOwner).values(list(chunk))
        await session.execute(
            statement.on_conflict_do_update(
                index_elements=[HubSpotOwner.owner_id],
                set_={
                    "name": statement.excluded.name,
                    "archived": statement.excluded.archived,
                    "synced_at": func.now(),
                },
            )
        )
    return len(owners)


async def replace_deal_stages(session: AsyncSession, stages: Sequence[DealStageRow]) -> int:
    """Replaces every pipeline stage with these (PLAN-V29 T5-1): a stage HubSpot removed goes,
    and one it renamed or closed takes its new label and flag. The caller commits, and never
    sends an empty list (an empty answer is more likely a fault). Returns how many rows."""
    rows = [stage.model_dump() for stage in stages]
    await session.execute(delete(HubSpotDealStage))
    for chunk in _chunks(rows):
        await session.execute(insert(HubSpotDealStage).values(list(chunk)))
    return len(rows)


async def replace_deal_contacts(
    session: AsyncSession, deal_ids: Sequence[str], links: Sequence[DealContactRow]
) -> int:
    """Replaces the contacts on these deals with `links` (PLAN-V29 T5-1): a contact taken off a
    deal goes, and a deal with no link left keeps none. Other deals keep theirs. Every deal must
    be in our copy. The caller commits. Returns how many links it saved."""
    for ids in _chunks(list(dict.fromkeys(deal_ids)), ID_CHUNK):
        await session.execute(
            delete(HubSpotDealContact).where(HubSpotDealContact.hubspot_deal_id.in_(list(ids)))
        )
    rows = [link.model_dump() for link in links]
    for chunk in _chunks(rows):
        await session.execute(insert(HubSpotDealContact).values(list(chunk)))
    return len(rows)


async def save_deal_field_ages(
    session: AsyncSession,
    ages: Mapping[str, Mapping[str, str]],
    *,
    saved_before: datetime | None = None,
) -> int:
    """Saves when each deal's fields last changed (PLAN-V40 T1-1): deal id -> our field name ->
    the time, which replaces the deal's `field_changed_at`. A deal that isn't listed keeps what it
    has, and one our copy doesn't hold is passed over. Nothing else on the deal changes, its
    `imported_at` neither. With `saved_before` (the sync's start), a deal saved at or after that
    moment is left as it is, as `upsert_deals` leaves it (PLAN-V40 T2-5, finding 7): a field
    filled through Contour while the sync ran was stamped "now", and the dates the sync read
    before are older. The check is made by the change itself, row by row, so a save that lands
    meanwhile is never undone. The caller commits. Returns how many deals were listed."""
    statement = (
        update(HubSpotDeal)
        .where(HubSpotDeal.hubspot_deal_id == bindparam("deal"))
        .values(field_changed_at=bindparam("ages"))
    )
    if saved_before is not None:
        statement = statement.where(HubSpotDeal.imported_at < bindparam("before"))
    before = {"before": saved_before} if saved_before is not None else {}
    rows = [{"deal": deal_id, "ages": dict(found), **before} for deal_id, found in ages.items()]
    # On the session's own connection: one statement run for a list of deals. Through the session
    # itself, a list of rows means SQLAlchemy's update by primary key, which wants no WHERE.
    connection = await session.connection()
    for chunk in _chunks(rows):
        await connection.execute(statement, list(chunk))
    return len(rows)


async def mark_deal_field_ages_owed(
    session: AsyncSession, deal_ids: Collection[str], at: datetime
) -> int:
    """Marks the deals whose field history HubSpot didn't answer for (PLAN-V40 T1-5): the key
    `AGES_OWED` joins the deal's `field_changed_at`, with `at`. The dates beside it stay as they
    are. The next sync asks again for the active ones (`deals_owed_field_ages`), and a read that
    answers replaces the whole value (`save_deal_field_ages`), so the mark goes. A deal already
    marked keeps its first time, and one our copy doesn't hold is passed over. The caller
    commits. Returns how many deals were newly marked."""
    mark = literal({AGES_OWED: at.astimezone(UTC).isoformat()}, JSONB)
    marked = 0
    for ids in _chunks(list(dict.fromkeys(deal_ids)), ID_CHUNK):
        result = await session.execute(
            update(HubSpotDeal)
            .where(
                HubSpotDeal.hubspot_deal_id.in_(ids),
                ~HubSpotDeal.field_changed_at.has_key(AGES_OWED),
            )
            .values(field_changed_at=HubSpotDeal.field_changed_at.op("||")(mark))
            .execution_options(synchronize_session=False)
        )
        marked += cast("CursorResult[Any]", result).rowcount
    return marked


async def deals_owed_field_ages(session: AsyncSession) -> list[str]:
    """The ids of the active deals the sync still owes a read of their field history
    (`mark_deal_field_ages_owed`), in id order. A deal in a closed stage isn't listed: its dates
    aren't shown, and it is read again if it opens (HubSpot lists it as changed)."""
    rows = await session.scalars(
        select(HubSpotDeal.hubspot_deal_id)
        .join(HubSpotDealStage, same_stage())
        .where(
            HubSpotDealStage.closed.is_(False),
            HubSpotDeal.field_changed_at.has_key(AGES_OWED),
        )
        .order_by(HubSpotDeal.hubspot_deal_id)
    )
    return list(rows)


async def replace_owner_teams(session: AsyncSession, teams: Sequence[dict[str, Any]]) -> int:
    """Replaces every owner's teams with these (`owner_id`, `team_id`, `team_name`, `is_primary`):
    a team an owner left goes, and one HubSpot renamed takes its new name (PLAN-V18 T1-3). An
    owner listed twice in a team is saved once. The caller commits. Returns how many rows."""
    rows = list({(row["owner_id"], row["team_id"]): row for row in teams}.values())
    await session.execute(delete(HubSpotOwnerTeam))
    for chunk in _chunks(rows):
        await session.execute(insert(HubSpotOwnerTeam).values(list(chunk)))
    return len(rows)


async def save_export(
    session: AsyncSession, export: HubSpotExport, source: str = "export"
) -> ImportResult:
    if export.companies:
        await upsert_companies(session, export.companies, source=source)
        await replace_offices(
            session, [company.hubspot_id for company in export.companies], export.offices
        )
        if export.deals:
            await upsert_deals(session, export.deals, source=source)
    await session.commit()
    return ImportResult(
        companies=len(export.companies),
        offices=len(export.offices),
        deals=len(export.deals),
        skipped_sheets=export.skipped_sheets,
        skipped_rows=export.skipped_rows,
    )


async def summary(session: AsyncSession) -> HubSpotSummary:
    async def count(model: type[Any]) -> int:
        return (await session.scalar(select(func.count()).select_from(model))) or 0

    by_source = dict(
        (
            await session.execute(
                select(HubSpotCompany.source, func.count()).group_by(HubSpotCompany.source)
            )
        ).all()
    )
    return HubSpotSummary(
        companies=await count(HubSpotCompany),
        offices=await count(HubSpotOffice),
        deals=await count(HubSpotDeal),
        owners=await count(HubSpotOwner),
        last_imported_at=await session.scalar(select(func.max(HubSpotCompany.imported_at))),
        companies_by_source=SourceCounts(
            export=by_source.get("export", 0), api=by_source.get("api", 0)
        ),
    )
