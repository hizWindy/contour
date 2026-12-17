"""Where each of the tab's fields lives (PLAN-V38 choice 5): the field map.

The Platform admin maps each field in Admin → Settings → Strategy meeting
(`strategy_meeting_field_<field>`, `core.config.STRATEGY_FIELDS`). A mapped field is a HubSpot
deal field: it is read from Contour HQ's copy of HubSpot (`core.hubspot_deals`), and saved to
HubSpot through the core's replace writer (choice 12). A field that isn't mapped is kept in
Contour HQ, in this project's own tables, and the tab works the same.

- **Read from the copy:** one of the copy's columns when `fields.yaml`'s `deals:` reads that
  HubSpot field (like `closedate`), else Contour's own fields in `custom_fields`, by our name for
  it in `fields.yaml`'s `deal_custom:`. A mapped field the copy doesn't read yet shows nothing:
  its line in `deal_custom:` waits for S2 (HubSpot's internal names), and the next full sync
  fills it.
- **Description and location are read only.** They show nothing until they are mapped, and they
  are never written.

Pure: no database, no HubSpot. A caller gives the deal's copy and Contour HQ's own value.
"""

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Final, Literal, get_args

from core.config import STRATEGY_FIELDS, STRATEGY_READ_ONLY, Settings
from core.hubspot.mapping import FieldMap, load_field_map
from core.hubspot.models import HubSpotDeal

TabField = Literal[
    "status",
    "next_action",
    "cr_rep",
    "group",
    "focus",
    "rating",
    "strategy_date",
    "list",
    "description",
    "location",
]
TAB_FIELDS: Final[tuple[TabField, ...]] = get_args(TabField)
# Shown from HubSpot only, and never written (choice 5).
READ_ONLY: Final[frozenset[str]] = STRATEGY_READ_ONLY
# The tab's names for its fields, as a person reads them.
LABELS: Final[dict[TabField, str]] = {
    "status": "status update",
    "next_action": "next action",
    "cr_rep": "Client relations rep",
    "group": "group",
    "focus": "Focus follow-up",
    "rating": "rating",
    "strategy_date": "strategy date",
    "list": "Strategy meeting field",
    "description": "description",
    "location": "location",
}

Where = Literal["hubspot", "contour", "nowhere"]


@dataclass(frozen=True)
class FieldPlace:
    """Where one of the tab's fields lives now."""

    field: TabField
    hubspot: str | None  # HubSpot's internal name for the deal field. None: not mapped
    where: Where  # hubspot; contour (kept in Contour HQ); nowhere (read only and not mapped)

    @property
    def read_only(self) -> bool:
        return self.field in READ_ONLY


def place(settings: Settings, field: TabField) -> FieldPlace:
    """Where `field` lives with these settings."""
    name: str | None = getattr(settings, STRATEGY_FIELDS[field])
    if name:
        return FieldPlace(field, name, "hubspot")
    return FieldPlace(field, None, "nowhere" if field in READ_ONLY else "contour")


def places(settings: Settings) -> dict[TabField, FieldPlace]:
    """Every field's place, in the tab's order."""
    return {field: place(settings, field) for field in TAB_FIELDS}


def writable(settings: Settings) -> dict[TabField, str]:
    """The mapped fields the tab may save to HubSpot (never description or location), by HubSpot's
    name for each."""
    return {
        field: spot.hubspot
        for field, spot in places(settings).items()
        if spot.hubspot is not None and not spot.read_only
    }


def copied(hubspot_name: str, fields: FieldMap | None = None) -> bool:
    """Whether our copy of HubSpot reads this deal field: a column, or one of Contour's own."""
    fields = fields or load_field_map()
    return hubspot_name in fields.deals.values() or hubspot_name in fields.deal_custom.values()


def copy_value(deal: HubSpotDeal, hubspot_name: str, fields: FieldMap | None = None) -> str | None:
    """A HubSpot deal field's value in our copy, as text: a day as YYYY-MM-DD, a time in ISO
    form with its zone, a number as written. None when it is empty, or the copy doesn't read the
    field yet (its line in fields.yaml waits for S2)."""
    fields = fields or load_field_map()
    for column, name in fields.deals.items():
        if name == hubspot_name:
            return _text(getattr(deal, column))
    for ours, name in fields.deal_custom.items():
        if name == hubspot_name:
            return _text((deal.custom_fields or {}).get(ours))
    return None


def value(
    settings: Settings,
    field: TabField,
    deal: HubSpotDeal | None,
    kept: str | None,
    fields: FieldMap | None = None,
) -> str | None:
    """The field's value as the tab shows it: from the copy when it is mapped (nothing while the
    deal isn't in the copy), Contour HQ's own (`kept`) when it isn't, and nothing for a read-only
    field that isn't mapped."""
    spot = place(settings, field)
    if spot.where == "hubspot" and spot.hubspot is not None:
        return copy_value(deal, spot.hubspot, fields) if deal is not None else None
    if spot.where == "nowhere":
        return None
    return kept


def field_words(name: str) -> str:
    """HubSpot's internal name as words, like "sales_meeting_notes" → "Sales Meeting Notes".
    HubSpot's own label is TBC until S2 gives the names."""
    words = [part for part in name.replace("-", "_").split("_") if part]
    return " ".join(part[:1].upper() + part[1:] for part in words) or name


def saved_to(settings: Settings, field: TabField = "status") -> str:
    """Where a field is saved, in words for the meeting's settings: "The status update is saved
    to HubSpot's Sales Meeting Notes." or "The status update is kept in Contour HQ." """
    spot = place(settings, field)
    label = LABELS[field]
    subject = label[:1].upper() + label[1:]
    if spot.hubspot is not None:
        return f"The {label} is saved to HubSpot's {field_words(spot.hubspot)}."
    if spot.where == "nowhere":
        return f"{subject} shows once it is mapped to a HubSpot field."
    return f"The {label} is kept in Contour HQ."


def _text(found: object) -> str | None:
    if found is None:
        return None
    if isinstance(found, datetime):
        return found.isoformat()
    if isinstance(found, date):
        return found.isoformat()
    if isinstance(found, Decimal):  # A$2,500,000.00 as 2500000, A$1.50 as 1.50
        whole = found == found.to_integral()
        return format(found.normalize() if whole else found, "f")
    shown = str(found).strip()
    return shown or None
