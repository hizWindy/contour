"""How a HubSpot record becomes a row of our copy. Pure code: records in, rows out, no database
and no network, so every rule here is tested on its own (tests/core/test_hubspot_mapping.py).

The field map is in fields.yaml. The rows are the same models the export importer makes
(`CompanyRow`, `OfficeRow`, `DealRow`), so matching, the watchlist and look-alikes read API rows
exactly like export rows:
- pick lists are saved as their label ("Computer Software"), like the export, not HubSpot's code;
- the owner is saved as a name, from HubSpot's owners;
- a deal's stage is its label in its own pipeline ("Dissolved"), never guessed from the id;
- the state is VIC, SA, WA ... and the website a plain domain, as the importer cleans them;
- a text longer than its column is cut to fit, so one odd record can't stop a whole sync.

PLAN-V29 T5-1 adds what the Deals tab's checks read: each deal's time in stage, last and next
activity, HubSpot's count of its contacts, its pipeline's id, and Contour's own deal fields
(`deal_custom` in fields.yaml, saved as text by our name for each). It also turns each pipeline's
stages into rows with HubSpot's closed flag (`stage_rows`), and a deal's links to contacts into
rows of two ids (`deal_contact_rows`).
"""

import re
from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from decimal import Decimal, InvalidOperation
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, Literal, Self, get_args
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import yaml
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import String

from core.hubspot.client import HubSpotObject, Pipeline, PropertyInfo, primary_company
from core.hubspot.importer import (
    CompanyRow,
    DealRow,
    OfficeRow,
    normalize_domain,
    normalize_state,
)
from core.hubspot.meetings import without_contact_details
from core.hubspot.models import (
    HubSpotCompany,
    HubSpotDeal,
    HubSpotDealContact,
    HubSpotDealStage,
    HubSpotOffice,
)
from core.hubspot.people import plain
from core.hubspot.profiles import PLACEHOLDER_NAME

FIELDS_FILE = Path(__file__).with_name("fields.yaml")
DEFAULT_TIME_ZONE = "Australia/Melbourne"  # Contour's HubSpot account (read 4 Nov 2026)
FIELD_NAME = re.compile(r"[a-z0-9_]{1,100}")
# Our name for one of Contour's own deal fields, like decision_maker_tagged.
CUSTOM_NAME = re.compile(r"[a-z][a-z0-9_]{0,63}")
CUSTOM_TEXT_CHARS = 4_000  # a custom field's text is cut to this, like a meeting's notes
# The most of a custom text the email and phone blanking reads, so one huge field can't hold up
# a sync. The cut to CUSTOM_TEXT_CHARS after it drops anything this first cut split.
CUSTOM_READ_CHARS = 4 * CUSTOM_TEXT_CHARS
# A yes/no field HubSpot sent without its choices.
YES_NO: Mapping[str, str] = {"true": "Yes", "false": "No"}

CompanyColumn = Literal[
    "name",
    "website",
    "domain",
    "phone",
    "street",
    "city",
    "state_raw",
    "postal_code",
    "country",
    "industry",
    "employees",
    "linkedin_staff_au",
    "lifecycle_stage",
    "owner_id",
    "created_in_hubspot",
    "last_contacted",
    "last_activity",
    "contacts_count",
    "description",
    "linkedin_url",
    "hubspot_updated_at",
]
OfficeColumn = Literal[
    "city",
    "street",
    "level",
    "postal_code",
    "phone",
    "last_moved",
    "lease_expiry",
    "linkedin_staff",
    "office_m2",
    "size_bracket",
    "quality",
    "staff_count_text",
]
DealColumn = Literal[
    "name",
    "stage_id",
    "pipeline_id",
    "amount_aud",
    "close_date",
    "owner_id",
    "created_in_hubspot",
    "last_contacted",
    "next_step",
    "hubspot_updated_at",
    "stage_entered_at",
    "last_activity",
    "next_activity_at",
    "contacts_count",
]
# Our columns that hold a pick list's label, not HubSpot's stored code.
LABELLED = frozenset({"industry", "lifecycle_stage"})
# The deal fields whose last change our copy keeps (PLAN-V40 T1-1, choice 5), by our name for each:
# the keys of `core.hubspot_deals.field_changed_at`. `deal_overview` is one of Contour's own.
DealAge = Literal["next_step", "deal_overview", "amount", "close_date"]
DEAL_AGES: Final[tuple[DealAge, ...]] = get_args(DealAge)
# Beside the four dates in `field_changed_at`: the sync asked HubSpot when this deal's fields
# last changed and got no answer (PLAN-V40 T1-5). Its value is when that first happened. The next
# sync asks again, whether or not the deal changed since, and a read that answers replaces the
# whole value, so the mark goes with it. It is never read as a date (`read_field_ages`).
AGES_OWED: Final = "owed_since"


# --- The field map ---------------------------------------------------------------------------


def _field_names[V: Mapping[Any, str]](value: V) -> V:
    for column, name in value.items():
        if not FIELD_NAME.fullmatch(name):
            raise ValueError(f"{column}: {name!r} is not a HubSpot field name")
    return value


class OfficeMap(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    label: str = Field(min_length=1, max_length=64)
    fields: dict[OfficeColumn, str]

    @field_validator("fields")
    @classmethod
    def _names(cls, value: dict[OfficeColumn, str]) -> dict[OfficeColumn, str]:
        return _field_names(value)


class FieldMap(BaseModel):
    """fields.yaml, checked: every column is one we have, every value a HubSpot field name.
    `deal_custom` is Contour's own deal fields, by our name for each (PLAN-V29 T5-1)."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    companies: dict[CompanyColumn, str]
    offices: list[OfficeMap]
    deals: dict[DealColumn, str]
    deal_custom: dict[str, str] = Field(default_factory=dict)

    @field_validator("companies")
    @classmethod
    def _companies(cls, value: dict[CompanyColumn, str]) -> dict[CompanyColumn, str]:
        if "name" not in value:
            raise ValueError("companies needs a field for name")
        return _field_names(value)

    @field_validator("deals")
    @classmethod
    def _deals(cls, value: dict[DealColumn, str]) -> dict[DealColumn, str]:
        for needed in ("name", "stage_id", "pipeline_id"):
            if needed not in value:
                raise ValueError(f"deals needs a field for {needed}")
        return _field_names(value)

    @field_validator("deal_custom")
    @classmethod
    def _deal_custom(cls, value: dict[str, str]) -> dict[str, str]:
        for name in value:
            if not CUSTOM_NAME.fullmatch(name):
                raise ValueError(
                    f"deal_custom: {name!r} must start with a letter and hold only small "
                    "letters, digits and _"
                )
        return _field_names(value)

    @field_validator("offices")
    @classmethod
    def _labels_differ(cls, value: list[OfficeMap]) -> list[OfficeMap]:
        labels = [office.label for office in value]
        if len(set(labels)) != len(labels):
            raise ValueError("two offices have the same label")
        return value

    @model_validator(mode="after")
    def _read_once(self) -> Self:
        """A HubSpot field fills one thing: a custom field can't be one `deals` reads already."""
        twice = sorted(set(self.deal_custom.values()) & set(self.deals.values()))
        if twice:
            raise ValueError(f"deal_custom repeats a field deals reads: {', '.join(twice)}")
        return self

    def company_properties(self) -> list[str]:
        """Every HubSpot field a company read asks for."""
        names = [*self.companies.values()]
        names += [name for office in self.offices for name in office.fields.values()]
        return list(dict.fromkeys(names))

    def deal_properties(self) -> list[str]:
        """Every HubSpot field a deal read asks for: ours, then Contour's own."""
        return list(dict.fromkeys([*self.deals.values(), *self.deal_custom.values()]))

    def deal_age_properties(self) -> dict[DealAge, str]:
        """The deal fields whose last change the sync keeps (PLAN-V40 T1-1, choice 5), by our
        name for each -> HubSpot's field: the next step, the overview, the amount and the close
        date. One the map doesn't read is left out."""
        found: dict[DealAge, str | None] = {
            "next_step": self.deals.get("next_step"),
            "deal_overview": self.deal_custom.get("deal_overview"),
            "amount": self.deals.get("amount_aud"),
            "close_date": self.deals.get("close_date"),
        }
        return {ours: name for ours, name in found.items() if name}


@lru_cache
def load_field_map(path: Path = FIELDS_FILE) -> FieldMap:
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    return FieldMap.model_validate(data)


# --- What the conversion looks things up in --------------------------------------------------


@dataclass(frozen=True)
class Lookups:
    """The names behind HubSpot's ids and codes, read once per sync."""

    owners: Mapping[str, str | None] = field(default_factory=dict)  # owner id -> name
    pipelines: Mapping[str, str] = field(default_factory=dict)  # pipeline id -> label
    stages: Mapping[tuple[str, str], str] = field(
        default_factory=dict
    )  # (pipeline, stage) -> label
    choices: Mapping[str, Mapping[str, str]] = field(default_factory=dict)  # field -> code -> label
    time_zone: str = DEFAULT_TIME_ZONE
    # Contour's own deal fields, by HubSpot's name: each one's kind and choices (PLAN-V29 T5-1).
    deal_fields: Mapping[str, PropertyInfo] = field(default_factory=dict)

    @classmethod
    def build(
        cls,
        *,
        owners: Iterable[tuple[str, str | None]],
        pipelines: Iterable[Pipeline],
        company_fields: Iterable[PropertyInfo],
        time_zone: str | None,
        deal_fields: Iterable[PropertyInfo] = (),
    ) -> "Lookups":
        pipes = list(pipelines)
        return cls(
            owners=dict(owners),
            pipelines={p.id: p.label for p in pipes},
            stages={(p.id, s.id): s.label for p in pipes for s in p.stages},
            choices={
                item.name: {choice.value: choice.label for choice in item.choices}
                for item in company_fields
                if item.choices
            },
            time_zone=time_zone or DEFAULT_TIME_ZONE,
            deal_fields={item.name: item for item in deal_fields},
        )

    def stage_label(self, pipeline_id: str | None, stage_id: str | None) -> str | None:
        if not stage_id:
            return None
        if pipeline_id and (pipeline_id, stage_id) in self.stages:
            return self.stages[(pipeline_id, stage_id)]
        # The deal's pipeline is unknown: use the label only if one pipeline has this stage id.
        labels = {label for (_, stage), label in self.stages.items() if stage == stage_id}
        return labels.pop() if len(labels) == 1 else None


# What each of `Problems`' counts means, in the sync's warnings ("2 deals have no company, ...").
PROBLEM_WORDS: Final[Mapping[str, str]] = {
    "unknown_owner": "records have an owner id HubSpot's owner list doesn't have",
    "unknown_stage": "deals have a stage their pipeline doesn't list (saved as no stage)",
    "no_company": "deals have no company, so they were left out",
    "cut_to_fit": "texts were longer than our column and were cut",
    "bad_value": "values couldn't be read (an odd number or date) and were left empty",
}


@dataclass
class Problems:
    """What didn't convert cleanly, counted, for the sync's warnings. Never a record's values."""

    unknown_owner: int = 0
    unknown_stage: int = 0
    no_company: int = 0
    cut_to_fit: int = 0
    bad_value: int = 0

    def lines(self) -> list[str]:
        return [f"{count} {PROBLEM_WORDS[name]}" for name, count in vars(self).items() if count]


def counted(warnings: Iterable[str], problem: str) -> int:
    """How many of one problem a sync's warnings name, read back from `Problems.lines`: the
    Strategy meeting's "2 deals aren't shown" (PLAN-V38 choice 10). 0 when none is named."""
    ending = f" {PROBLEM_WORDS[problem]}"
    for line in warnings:
        number = line.removesuffix(ending)
        if number != line and number.isascii() and number.isdigit():
            return int(number)
    return 0


# --- Values ----------------------------------------------------------------------------------


def _limit(model: type[Any], column: str) -> int | None:
    kind = model.__table__.c[column].type
    return kind.length if isinstance(kind, String) else None


class Converter:
    """Turns HubSpot's text values into ours, counting what didn't fit."""

    def __init__(self, lookups: Lookups, problems: Problems) -> None:
        self.lookups = lookups
        self.problems = problems
        try:
            self._zone = ZoneInfo(lookups.time_zone)
        except (ZoneInfoNotFoundError, ValueError):
            self._zone = ZoneInfo(DEFAULT_TIME_ZONE)

    def text(self, value: str | None, model: type[Any], column: str) -> str | None:
        if value is None:
            return None
        text = " ".join(value.split()) if column != "description" else value.strip()
        if not text:
            return None
        limit = _limit(model, column)
        if limit is not None and len(text) > limit:
            self.problems.cut_to_fit += 1
            text = text[:limit].rstrip()
        return text

    def whole(self, value: str | None) -> int | None:
        if value is None or not value.strip():
            return None
        try:
            number = Decimal(value.strip().replace(",", ""))
        except InvalidOperation:
            self.problems.bad_value += 1
            return None
        if not number.is_finite() or number < 0 or number > 2_000_000_000:
            self.problems.bad_value += 1
            return None
        return int(number)

    def decimal(self, value: str | None, places: int, below: int) -> Decimal | None:
        if value is None or not value.strip():
            return None
        try:
            number = Decimal(value.strip().replace(",", "").replace("$", ""))
        except InvalidOperation:
            self.problems.bad_value += 1
            return None
        if not number.is_finite() or abs(number) >= below:
            self.problems.bad_value += 1
            return None
        return number.quantize(Decimal(1).scaleb(-places))

    def moment(self, value: str | None) -> datetime | None:
        """An exact time, in UTC. HubSpot sends ISO text, or milliseconds since 1970."""
        if value is None or not value.strip():
            return None
        text = value.strip()
        try:
            if text.isdigit():
                return datetime.fromtimestamp(int(text) / 1000, tz=UTC)
            found = datetime.fromisoformat(text.replace("Z", "+00:00"))
        except (ValueError, OverflowError, OSError):
            self.problems.bad_value += 1
            return None
        return found.replace(tzinfo=UTC) if found.tzinfo is None else found.astimezone(UTC)

    def day(self, value: str | None) -> date | None:
        """A date. A date field is plain YYYY-MM-DD; a date-and-time field is read as the day it
        was in Contour's own time zone, which is the day HubSpot's screen shows."""
        if value is None or not value.strip():
            return None
        text = value.strip()
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
            try:
                return date.fromisoformat(text)
            except ValueError:
                self.problems.bad_value += 1
                return None
        moment = self.moment(text)
        return moment.astimezone(self._zone).date() if moment else None

    def label(self, field_name: str, value: str | None) -> str | None:
        """A pick list's label for its stored code. Several codes (a checkbox list) are joined."""
        return _labels(self.lookups.choices.get(field_name, {}), value)

    def owner(self, owner_id: str | None) -> str | None:
        if not owner_id:
            return None
        if owner_id not in self.lookups.owners:
            self.problems.unknown_owner += 1
            return None
        return self.lookups.owners[owner_id]

    def custom(self, field_name: str, value: str | None) -> str | None:
        """One of Contour's own deal fields (PLAN-V29 T5-1) as HubSpot's screen shows it, by the
        field's kind in HubSpot: a pick list or a yes/no as its label, a date as YYYY-MM-DD (a
        date and time as its day in Contour's time zone), a number as written, and a text with
        every email and phone number left out, cut to `CUSTOM_TEXT_CHARS`. A field whose kind we
        weren't told is read as text. None when it is empty or can't be read."""
        if value is None or not value.strip():
            return None
        info = self.lookups.deal_fields.get(field_name)
        kind = info.type if info is not None else "string"
        if kind in ("enumeration", "bool"):
            choices = {choice.value: choice.label for choice in info.choices} if info else {}
            if kind == "bool" and not choices:
                choices = dict(YES_NO)
            return self._custom_text(_labels(choices, value))
        if kind in ("date", "datetime"):
            day = self.day(value)
            return day.isoformat() if day else None
        if kind == "number":
            number = self.decimal(value, places=6, below=10**15)
            return None if number is None else format(number.normalize() + 0, "f")
        html = info is not None and info.field_type == "html"
        return self._custom_text(plain(value) if html else value)

    def _custom_text(self, value: str | None) -> str | None:
        """A text as our copy keeps it: emails and phone numbers left out, spaces tidied on each
        line, empty lines dropped, and cut to `CUSTOM_TEXT_CHARS`."""
        if value is None:
            return None
        blanked = without_contact_details(value[:CUSTOM_READ_CHARS])
        lines = (" ".join(line.split()) for line in blanked.splitlines())
        text = "\n".join(line for line in lines if line)
        if len(text) > CUSTOM_TEXT_CHARS:
            self.problems.cut_to_fit += 1
            text = text[:CUSTOM_TEXT_CHARS].rstrip()
        return text or None


def _labels(choices: Mapping[str, str], value: str | None) -> str | None:
    """The labels for a pick list's stored codes, joined. A code with no label stays as it is."""
    if value is None or not value.strip():
        return None
    codes = [code.strip() for code in value.split(";") if code.strip()]
    return ", ".join(choices.get(code, code) for code in codes) or None


# --- Records to rows -------------------------------------------------------------------------


@dataclass(frozen=True)
class CompanyRows:
    company: CompanyRow
    offices: tuple[OfficeRow, ...]


def company_rows(record: HubSpotObject, fields: FieldMap, convert: Converter) -> CompanyRows:
    props = fields.companies

    def raw(column: CompanyColumn) -> str | None:
        name = props.get(column)
        return record.properties.get(name) if name else None

    def text(column: CompanyColumn) -> str | None:
        return convert.text(raw(column), HubSpotCompany, column)

    def label(column: CompanyColumn) -> str | None:
        name = props.get(column)
        value = convert.label(name, raw(column)) if name else None
        return convert.text(value, HubSpotCompany, column)

    owner_id = convert.text(raw("owner_id"), HubSpotCompany, "owner_id")
    offices = tuple(
        office
        for office_map in fields.offices
        if (office := office_row(record, office_map, convert)) is not None
    )
    website = text("website")
    state_raw = text("state_raw")
    company = CompanyRow(
        hubspot_id=record.id,
        name=text("name") or PLACEHOLDER_NAME,
        website=website,
        domain=convert.text(
            normalize_domain(raw("domain")) or normalize_domain(website), HubSpotCompany, "domain"
        ),
        phone=text("phone"),
        street=text("street"),
        city=text("city"),
        state=normalize_state(state_raw),
        state_raw=state_raw,
        postal_code=text("postal_code"),
        country=text("country"),
        industry=label("industry"),
        employees=convert.whole(raw("employees")),
        linkedin_staff_au=convert.whole(raw("linkedin_staff_au")),
        offices_on_record=", ".join(office.label for office in offices) or None,
        lifecycle_stage=label("lifecycle_stage"),
        owner=convert.text(convert.owner(owner_id), HubSpotCompany, "owner"),
        owner_id=owner_id,
        created_in_hubspot=convert.day(raw("created_in_hubspot")),
        last_contacted=convert.day(raw("last_contacted")),
        last_activity=convert.moment(raw("last_activity")),
        contacts_count=convert.whole(raw("contacts_count")),
        description=text("description"),
        linkedin_url=text("linkedin_url"),
        hubspot_url=record.url,
        hubspot_updated_at=convert.moment(raw("hubspot_updated_at")) or record.updated_at,
    )
    return CompanyRows(company, offices)


def office_row(record: HubSpotObject, office: OfficeMap, convert: Converter) -> OfficeRow | None:
    """The office in one city group, or None when the group says nothing about an office.

    A "Staff on LinkedIn" of 0 alone is not an office: HubSpot holds 0 in that field for about
    20,000 city groups that are otherwise empty (seen in the first live sync, 4 Nov 2026), and
    the export never listed such a group. On an office that has other details, the 0 is kept.
    """

    def raw(column: OfficeColumn) -> str | None:
        name = office.fields.get(column)
        return record.properties.get(name) if name else None

    def text(column: OfficeColumn) -> str | None:
        return convert.text(raw(column), HubSpotOffice, column)

    row = OfficeRow(
        hubspot_company_id=record.id,
        label=office.label,
        level=text("level"),
        street=text("street"),
        city=text("city"),
        postal_code=text("postal_code"),
        phone=text("phone"),
        last_moved=convert.day(raw("last_moved")),
        lease_expiry=convert.day(raw("lease_expiry")),
        linkedin_staff=convert.whole(raw("linkedin_staff")),
        office_m2=convert.decimal(raw("office_m2"), places=1, below=10**9),
        size_bracket=text("size_bracket"),
        quality=text("quality"),
        staff_count_text=text("staff_count_text"),
    )
    details = row.model_dump(exclude={"hubspot_company_id", "label", "linkedin_staff"})
    has_details = any(value is not None for value in details.values())
    return row if has_details or (row.linkedin_staff or 0) > 0 else None


def deal_row(
    record: HubSpotObject,
    fields: FieldMap,
    convert: Converter,
    *,
    company_id: str | None = None,
) -> DealRow | None:
    """The deal, or None when it has no company (our copy keeps deals under their company).
    `company_id` comes from a separate association read when the record has no links in it."""
    props = fields.deals

    def raw(column: DealColumn) -> str | None:
        name = props.get(column)
        return record.properties.get(name) if name else None

    company = company_id or primary_company(record.associations)
    if company is None:
        convert.problems.no_company += 1
        return None
    pipeline_id = raw("pipeline_id")
    stage_id = raw("stage_id")
    stage = convert.lookups.stage_label(pipeline_id, stage_id)
    if stage_id and stage is None:
        convert.problems.unknown_stage += 1
    owner_id = convert.text(raw("owner_id"), HubSpotDeal, "owner_id")
    return DealRow(
        hubspot_deal_id=record.id,
        hubspot_company_id=company,
        name=convert.text(raw("name"), HubSpotDeal, "name") or PLACEHOLDER_NAME,
        stage=convert.text(stage, HubSpotDeal, "stage"),
        stage_id=convert.text(stage_id, HubSpotDeal, "stage_id"),
        pipeline=convert.text(
            convert.lookups.pipelines.get(pipeline_id or ""), HubSpotDeal, "pipeline"
        ),
        amount_aud=convert.decimal(raw("amount_aud"), places=2, below=10**12),
        close_date=convert.day(raw("close_date")),
        owner=convert.text(convert.owner(owner_id), HubSpotDeal, "owner"),
        owner_id=owner_id,
        created_in_hubspot=convert.day(raw("created_in_hubspot")),
        last_contacted=convert.day(raw("last_contacted")),
        next_step=convert.text(raw("next_step"), HubSpotDeal, "next_step"),
        hubspot_url=record.url,
        hubspot_updated_at=convert.moment(raw("hubspot_updated_at")) or record.updated_at,
        pipeline_id=convert.text(pipeline_id, HubSpotDeal, "pipeline_id"),
        stage_entered_at=convert.moment(raw("stage_entered_at")),
        last_activity=convert.moment(raw("last_activity")),
        next_activity_at=convert.moment(raw("next_activity_at")),
        contacts_count=convert.whole(raw("contacts_count")),
        custom_fields=custom_fields(record, fields, convert),
    )


def custom_fields(record: HubSpotObject, fields: FieldMap, convert: Converter) -> dict[str, str]:
    """Contour's own fields on a deal, by our name for each, the empty ones left out."""
    found = {
        ours: convert.custom(name, record.properties.get(name))
        for ours, name in fields.deal_custom.items()
    }
    return {ours: value for ours, value in found.items() if value is not None}


def labelled_fields(fields: FieldMap) -> list[str]:
    """The HubSpot company fields whose choices the sync must read, to save labels."""
    return [name for column, name in fields.companies.items() if column in LABELLED]


# --- Field ages (PLAN-V40 T1-1) -------------------------------------------------------------


def field_ages(changed: Mapping[str, datetime], names: Mapping[DealAge, str]) -> dict[str, str]:
    """One deal's `field_changed_at`, from HubSpot's answer (HubSpot's field -> its last change)
    and `names` (our name -> HubSpot's field): our name -> the time in UTC, as ISO text. A field
    HubSpot gave no change for isn't listed."""
    return {
        ours: changed[name].astimezone(UTC).isoformat()
        for ours, name in names.items()
        if name in changed
    }


def stamp_field_ages(
    saved: Mapping[str, Any] | None,
    written: Iterable[str],
    names: Mapping[DealAge, str],
    at: datetime,
) -> dict[str, Any]:
    """A deal's `field_changed_at` after Contour itself wrote some of its fields to HubSpot at
    `at` (PLAN-V40 T1-5): each of the four aged fields among `written` (HubSpot's field names)
    now last changed at `at`, and everything else stays as it was. `names` is our name ->
    HubSpot's field (`FieldMap.deal_age_properties`). Without this, a field filled through
    Contour keeps its old age, and reads "not updated for a while", until the next sync reads
    the deal. Every writer of a deal's fields into our copy goes through here."""
    wrote = set(written)
    found: dict[str, Any] = dict(saved or {})
    for ours, name in names.items():
        if name in wrote:
            found[ours] = at.astimezone(UTC).isoformat()
    return found


def owes_field_ages(saved: Mapping[str, Any] | None) -> bool:
    """Whether the sync still owes this deal a read of its field history (`AGES_OWED`): the
    dates it has may be older than HubSpot's."""
    return AGES_OWED in (saved or {})


def read_field_ages(saved: Mapping[str, Any] | None) -> dict[DealAge, datetime]:
    """A deal's `field_changed_at` as times in UTC, by our name. A key we don't know, or a value
    that isn't a time, is left out: nothing here is ever guessed."""
    found: dict[DealAge, datetime] = {}
    for ours in DEAL_AGES:
        value = (saved or {}).get(ours)
        if not isinstance(value, str):
            continue
        try:
            moment = datetime.fromisoformat(value)
        except ValueError:
            continue
        found[ours] = (
            moment.replace(tzinfo=UTC) if moment.tzinfo is None else moment.astimezone(UTC)
        )
    return found


# --- Stages and a deal's contacts (PLAN-V29 T5-1) -------------------------------------------


class DealStageRow(BaseModel):
    """One stage of a deal pipeline, with HubSpot's closed flag (`core.hubspot_deal_stages`)."""

    pipeline_id: str
    stage_id: str
    pipeline: str
    label: str
    display_order: int = 0
    closed: bool


class DealContactRow(BaseModel):
    """A contact on a deal: two ids (`core.hubspot_deal_contacts`)."""

    hubspot_deal_id: str
    hubspot_contact_id: str


def _fits(value: str, model: type[Any], column: str) -> bool:
    limit = _limit(model, column)
    return bool(value) and (limit is None or len(value) <= limit)


def _cut(value: str, model: type[Any], column: str) -> str:
    limit = _limit(model, column)
    text = " ".join(value.split())
    return text if limit is None else text[:limit].rstrip()


def stage_rows(pipelines: Iterable[Pipeline]) -> list[DealStageRow]:
    """Every stage of every pipeline, once, as HubSpot lists them. A stage with an id too long
    for our column is left out: no deal of ours can name it."""
    rows: dict[tuple[str, str], DealStageRow] = {}
    for pipe in pipelines:
        if not _fits(pipe.id, HubSpotDealStage, "pipeline_id"):
            continue
        for stage in pipe.stages:
            if not _fits(stage.id, HubSpotDealStage, "stage_id"):
                continue
            rows.setdefault(
                (pipe.id, stage.id),
                DealStageRow(
                    pipeline_id=pipe.id,
                    stage_id=stage.id,
                    pipeline=_cut(pipe.label, HubSpotDealStage, "pipeline"),
                    label=_cut(stage.label, HubSpotDealStage, "label"),
                    display_order=stage.order,
                    closed=stage.closed,
                ),
            )
    return list(rows.values())


def deal_contact_rows(
    links: Mapping[str, Sequence[str]], deal_ids: Collection[str]
) -> list[DealContactRow]:
    """The contacts on each of these deals, once each, from `links` (deal id -> contact ids).
    A deal that isn't in `deal_ids` is left out, and so is an id too long for our column."""
    rows: dict[tuple[str, str], DealContactRow] = {}
    for deal_id in dict.fromkeys(deal_ids):
        for contact_id in links.get(deal_id, ()):
            if _fits(contact_id, HubSpotDealContact, "hubspot_contact_id"):
                rows.setdefault(
                    (deal_id, contact_id),
                    DealContactRow(hubspot_deal_id=deal_id, hubspot_contact_id=contact_id),
                )
    return list(rows.values())
