"""The deal fields a deal review may fill in HubSpot (PLAN-V29 T5-4, choice 34).

The list is `fills.yaml` (TBC with Levi): each field a call note can say, by our name for it, with
the words on screen, the kind of value it takes and how Claude is told to write it. Each name is
one of our deal columns (amount, close_date, next_step) or one of Contour's own deal fields in the
HubSpot field map (`core/hubspot/fields.yaml`, `deal_custom`), which gives HubSpot's name for it,
so no HubSpot field name is typed twice.

- The review (`review.py`) offers Claude only the listed fields that are empty on the deal.
- "Update HubSpot" (`update.py`) writes only listed fields, through core's deal fill writer
  (`core/hubspot/fills.py`).

The backend checks the list when it starts (`check_fills`, through the project's `check_rules`),
and won't start if a field isn't in the map, or names one of our columns with the wrong kind.
"""

from collections.abc import Mapping
from functools import lru_cache
from pathlib import Path
from types import MappingProxyType
from typing import Final, Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field, field_validator

from core.hubspot.mapping import DealColumn, FieldMap, load_field_map

FILLS_FILE: Final = Path(__file__).with_name("fills.yaml")
FillKind = Literal["text", "date", "number", "choice"]
# Our own deal columns a fill may name: our name, the field map's column, and the kind it takes.
COLUMNS: Final[Mapping[str, tuple[DealColumn, FillKind]]] = MappingProxyType(
    {
        "amount": ("amount_aud", "number"),
        "close_date": ("close_date", "date"),
        "next_step": ("next_step", "text"),
    }
)


class _Listed(BaseModel):
    """One field as fills.yaml writes it, before it is checked against the field map."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(pattern=r"^[a-z][a-z0-9_]{0,63}$")
    label: str = Field(min_length=1, max_length=60)
    kind: FillKind
    hint: str = Field(min_length=1, max_length=80)


class _FillsFile(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    fields: list[_Listed] = Field(min_length=1, max_length=20)

    @field_validator("fields")
    @classmethod
    def _each_once(cls, value: list[_Listed]) -> list[_Listed]:
        for part, seen in (
            ("id", [field.id for field in value]),
            ("label", [field.label.casefold() for field in value]),
        ):
            repeated = sorted({item for item in seen if seen.count(item) > 1})
            if repeated:
                raise ValueError(f"Two deal fill fields have the same {part}: {repeated[0]}")
        return value


class FillField(BaseModel):
    """One field a review may fill: our name, the words on screen, the kind of value, Claude's
    hint, and HubSpot's name for the field (from the field map)."""

    model_config = ConfigDict(frozen=True)

    id: str
    label: str
    kind: FillKind
    hint: str
    hubspot: str


def read_fills(path: Path, field_map: FieldMap) -> tuple[FillField, ...]:
    """Reads a list of deal fill fields, and checks each one against the field map.

    Raises ValueError, naming the field, when one isn't in the map, or names one of our columns
    with another kind."""
    listed = _FillsFile.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))
    found: list[FillField] = []
    for field in listed.fields:
        if field.id in COLUMNS:
            column, kind = COLUMNS[field.id]
            hubspot = field_map.deals.get(column)
            if field.kind != kind:
                raise ValueError(
                    f"The deal fill field {field.id!r} takes a {kind}, not a {field.kind}."
                )
        else:
            hubspot = field_map.deal_custom.get(field.id)
        if hubspot is None:
            raise ValueError(
                f"The deal fill field {field.id!r} is neither one of our deal columns nor one of "
                "Contour's own deal fields in the HubSpot field map."
            )
        found.append(FillField(**field.model_dump(), hubspot=hubspot))
    return tuple(found)


@lru_cache
def _fills() -> tuple[FillField, ...]:
    """The list in use, read once. Restart the backend after editing it."""
    return read_fills(FILLS_FILE, load_field_map())


def check_fills() -> None:
    """The start-up check: raises if the list names a field the field map doesn't have."""
    _fills()


def fill_fields() -> list[FillField]:
    """The fields a review may fill, in the list's order."""
    return list(_fills())


def fill_field(field_id: str) -> FillField | None:
    """One field from the list, by our name, or None when it isn't listed."""
    return next((field for field in _fills() if field.id == field_id), None)
