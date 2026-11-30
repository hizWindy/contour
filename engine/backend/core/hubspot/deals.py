"""Which deals are active, and the counts the deal check prints (PLAN-V29 T5-1).

- **Active** (choice 30): HubSpot doesn't mark the deal's stage closed. Every sync saves each
  pipeline's stages with HubSpot's own flag (`core.hubspot_deal_stages`), and a deal finds its
  stage by its pipeline's id and its stage's id (`same_stage`). A deal whose stage our copy
  doesn't know isn't active: an export row, or a deal the sync hasn't read since PLAN-V29 (the
  first full sync after the update reads them all). The deal check counts them. The Companies
  page and the matcher keep their own rules in PLAN-V29 (L7 asks Levi which stages count as
  won), and the Deals tab uses only this one.
- **The deal check** (`deal_counts`, `describe`) is for `scripts/deal_check.py`, which Al-khair
  runs on the laptop's copy (PLAN-V29 T5-7). Numbers only: no deal, company, owner or person is
  named, and no text from a deal is shown. It reads our copy, never HubSpot.
"""

from pydantic import BaseModel, Field
from sqlalchemy import ColumnElement, Select, and_, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from core.hubspot.mapping import FieldMap, load_field_map
from core.hubspot.models import HubSpotDeal, HubSpotDealContact, HubSpotDealStage


def same_stage() -> ColumnElement[bool]:
    """A deal and its stage: the same pipeline and the same stage."""
    return and_(
        HubSpotDealStage.pipeline_id == HubSpotDeal.pipeline_id,
        HubSpotDealStage.stage_id == HubSpotDeal.stage_id,
    )


def active_deals() -> Select[HubSpotDeal]:
    """Every active deal: one in a stage HubSpot doesn't mark closed. A caller adds its own
    filters (like one owner's) and order."""
    return (
        select(HubSpotDeal)
        .join(HubSpotDealStage, same_stage())
        .where(HubSpotDealStage.closed.is_(False))
    )


class DealCounts(BaseModel):
    """What our copy of the deals holds, as numbers only."""

    deals: int = Field(description="Every deal in our copy")
    from_sync: int = Field(description="The deals the sync saved; the rest came from an export")
    stages: int = Field(description="The pipeline stages our copy knows")
    closed_stages: int = Field(description="Of those, the ones HubSpot marks closed")
    unknown_stage: int = Field(description="Deals whose stage our copy doesn't know")
    active: int = Field(description="Deals in a stage HubSpot doesn't mark closed")
    # Of the active deals, how many have each of these:
    owner: int
    amount: int
    close_date: int
    next_step: int
    stage_entered: int = Field(description="When it entered its stage: its time in stage")
    last_activity: int
    next_activity: int
    contacts_count: int = Field(description="HubSpot counts at least one contact on it")
    linked_contacts: int = Field(description="Our copy has at least one contact on it")
    custom: dict[str, int] = Field(
        description="Our name for each of Contour's own fields -> the active deals with a value"
    )


async def deal_counts(session: AsyncSession, fields: FieldMap | None = None) -> DealCounts:
    """Counts our copy of the deals. Three small queries, each over the whole table: no rows,
    names or texts leave the database."""
    fields = fields or load_field_map()
    deal = HubSpotDeal
    every, from_sync = (
        await session.execute(
            select(func.count(), func.count().filter(deal.source == "api")).select_from(deal)
        )
    ).one()
    stages, closed_stages = (
        await session.execute(
            select(
                func.count(), func.count().filter(HubSpotDealStage.closed.is_(True))
            ).select_from(HubSpotDealStage)
        )
    ).one()
    unknown = await session.scalar(
        select(func.count()).select_from(deal).where(~exists().where(same_stage()))
    )
    linked = exists().where(HubSpotDealContact.hubspot_deal_id == deal.hubspot_deal_id)
    names = list(fields.deal_custom)
    counted = (
        await session.execute(
            select(
                func.count(),
                func.count().filter(deal.owner_id.is_not(None)),
                func.count().filter(deal.amount_aud.is_not(None)),
                func.count().filter(deal.close_date.is_not(None)),
                func.count().filter(deal.next_step.is_not(None)),
                func.count().filter(deal.stage_entered_at.is_not(None)),
                func.count().filter(deal.last_activity.is_not(None)),
                func.count().filter(deal.next_activity_at.is_not(None)),
                func.count().filter(deal.contacts_count > 0),
                func.count().filter(linked),
                *(func.count().filter(deal.custom_fields.has_key(name)) for name in names),
            )
            .select_from(deal)
            .join(HubSpotDealStage, same_stage())
            .where(HubSpotDealStage.closed.is_(False))
        )
    ).one()
    numbers = [int(value or 0) for value in counted]
    return DealCounts(
        deals=int(every or 0),
        from_sync=int(from_sync or 0),
        stages=int(stages or 0),
        closed_stages=int(closed_stages or 0),
        unknown_stage=int(unknown or 0),
        active=numbers[0],
        owner=numbers[1],
        amount=numbers[2],
        close_date=numbers[3],
        next_step=numbers[4],
        stage_entered=numbers[5],
        last_activity=numbers[6],
        next_activity=numbers[7],
        contacts_count=numbers[8],
        linked_contacts=numbers[9],
        custom=dict(zip(names, numbers[10:], strict=True)),
    )


def _share(part: int, whole: int) -> str:
    return f"{part:>7,}" + (f"  ({round(100 * part / whole)}%)" if whole else "")


def describe(counts: DealCounts) -> list[str]:
    """The deal check's lines: numbers, fixed words and our own field names only."""
    lines = [
        f"Deals in our copy: {counts.deals:,} ({counts.from_sync:,} from the sync, "
        f"{counts.deals - counts.from_sync:,} from an export).",
        f"Pipeline stages our copy knows: {counts.stages:,}, of which {counts.closed_stages:,} "
        "HubSpot marks closed.",
        f"Active deals (in a stage HubSpot doesn't mark closed): {counts.active:,}.",
        f"Deals whose stage our copy doesn't know: {counts.unknown_stage:,}.",
    ]
    if counts.unknown_stage:
        lines.append(
            "  They count as not active. A full sync fills the stage of every deal HubSpot has."
        )
    rows = [
        ("an owner", counts.owner),
        ("an amount", counts.amount),
        ("a close date", counts.close_date),
        ("a next step", counts.next_step),
        ("a time in stage", counts.stage_entered),
        ("a last activity date", counts.last_activity),
        ("a next activity date", counts.next_activity),
        ("contacts, by HubSpot's count", counts.contacts_count),
        ("contacts linked in our copy", counts.linked_contacts),
        *((f"{name} (Contour's own field)", value) for name, value in counts.custom.items()),
    ]
    width = max(len(words) for words, _ in rows)
    lines += ["", f"Of the {counts.active:,} active deals, how many have:"]
    lines += [f"  {words:<{width}} {_share(value, counts.active)}" for words, value in rows]
    return lines
