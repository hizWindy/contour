"""This quarter's total of the key projects, for Home's card (PLAN-V38 T7-2, choice 41).

Each project is placed as Key projects places its row (`project_list._item`): its group, Focus
follow-up and strategy date by the field map, its value and close date from the copy, then
`rules.place`. So Home's total is the one on Key projects' "This quarter, BD and CR" tile, and a
test holds the two to the same number.

Fixed rules: Contour HQ's own tables and its copy of HubSpot only. No AI and no HubSpot request,
because Home opens often. It never writes.
"""

from collections.abc import Iterable
from datetime import date

from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import fields, project_store
from apps.strategy_meeting.fields import TabField
from apps.strategy_meeting.rules import (
    SECTION_QUARTER,
    GroupKey,
    Quarters,
    SectionKey,
    cents_of,
    day_in,
    flag_in,
    group_in,
    place,
    total_of,
)
from apps.strategy_meeting.tables import Project
from core.config import Settings
from core.hubspot.mapping import FieldMap, load_field_map
from core.hubspot.models import HubSpotDeal


def _mapped(
    settings: Settings, field: TabField, deal: HubSpotDeal | None, field_map: FieldMap
) -> tuple[bool, str | None]:
    """(whether the field is mapped to HubSpot, its value in the copy)."""
    spot = fields.place(settings, field)
    if spot.hubspot is None:
        return False, None
    return True, fields.copy_value(deal, spot.hubspot, field_map) if deal is not None else None


def section_of(
    settings: Settings,
    field_map: FieldMap,
    quarters: Quarters,
    project: Project,
    deal: HubSpotDeal | None,
) -> SectionKey:
    """The section a project's row is in on Key projects today."""
    mapped, text = _mapped(settings, "group", deal, field_map)
    kept: GroupKey = "cr" if project.group_key == "cr" else "bd"
    group = (group_in(text) if mapped else None) or kept
    mapped, text = _mapped(settings, "focus", deal, field_map)
    focus = group == "bd" and bool(flag_in(text) if mapped else project.focus)
    mapped, text = _mapped(settings, "strategy_date", deal, field_map)
    strategy_on = day_in(text) if mapped else project.strategy_on
    close_on = deal.close_date if deal is not None else None
    return place(group, focus, strategy_on, close_on, quarters).section


def this_quarter_cents(rows: Iterable[tuple[SectionKey, int | None]]) -> int:
    """The total of the rows in this quarter's sections, in whole cents. A row with no value adds
    nothing."""
    return total_of(cents for section, cents in rows if SECTION_QUARTER[section] == "this").cents


async def quarter_cents(session: AsyncSession, settings: Settings, today: date) -> int:
    """This quarter's total of the key projects on the list now (see the module text)."""
    quarters = Quarters.of(today)
    field_map = load_field_map()
    return this_quarter_cents(
        (
            section_of(settings, field_map, quarters, item.project, item.deal),
            cents_of(item.deal.amount_aud) if item.deal is not None else None,
        )
        for item in await project_store.on_list(session)
    )
