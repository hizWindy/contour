"""HubSpot, through the service key: the one door to HubSpot for every project (PLAN-V5).

Projects never call HubSpot themselves. The core's sync (`sync.py`), connection check
(`check.py`) and writer (`writer.py`) use this client, and projects use those. Code depends on
the `HubSpot` protocol, not on `HttpHubSpot`, so tests swap in `FakeHubSpot`
(tests/core/hubspot_fake.py), which costs nothing and touches no real data.

What it does for every caller, so no project needs its own copy:
- **The key** goes in `Authorization: Bearer <key>` and nowhere else. It is never logged
  (core.logs removes it from any line) and never put in an error.
- **Speed:** at most `requests_per_second` requests a second, and `searches_per_second`
  searches (HubSpot allows about 19 and 5 on Contour's plan, TBC; we stay well under).
- **Busy or broken answers:** a 429 or a server error is tried again, at most `MAX_TRIES` times
  in all, after the wait HubSpot asks for (or 1, 2, 4 seconds). A read that times out is tried
  again too. A WRITE that timed out, got a server error, or got a yes we couldn't read is never
  sent again: it may have landed, so it raises `HubSpotWriteUncertain` and the writer checks
  HubSpot first.
- **Clear errors:** `HubSpotUnavailable`, `HubSpotMissingScope` (it names the scopes HubSpot
  asked for), `HubSpotNotFound`, `HubSpotRejected` and `HubSpotWriteUncertain`. Each has a
  `title` and `detail` that are safe to show a person. HubSpot's own answer body is never
  repeated whole: only its category and the scopes.
- **Writes are off** unless the client was made with `writes_allowed=True`, which
  `get_hubspot` does only when `HUBSPOT_WRITE_ENABLED=true` (rule 1 of PLAN-V5). The scope
  probes (`probe_write_scope`) write nothing, so they work while writes are off.
- **Links** (PLAN-V17 T1-3): a new call, task, note or meeting is linked to its company, person
  and deal in the same request that makes it, with HubSpot's own number for each pair
  (`LINK_TYPES`). A pair that isn't in the table is refused before anything is sent. `linked`
  reads the links of many records at once, 100 at a time. A new contact is linked to its company
  the same way, and `add_link` links a record HubSpot has already, like a contact it found by its
  email (PLAN-V34 T5-4).
- **Owners' emails** (PLAN-V17 T1-4): `owners` keeps an owner's id and name, never the email.
  `owner_emails` gives the active owners' emails, only so the sync can match accounts to owners
  in memory (`core.hubspot.owners`). The emails are never saved, logged or shown.
- **Owners' teams** (PLAN-V18 T1-3): `owners` also keeps the HubSpot teams each owner is in,
  as HubSpot's owners list gives them (its id, its name, and whether it is the main one).
- **Field history** (PLAN-V40 T1-1): `field_history` says when each of a few fields last
  changed on many records, from HubSpot's batch read with `propertiesWithHistory`. Only the times
  are kept, never a past value. The request's shape and its batch size are in one place
  (`history_request`, `HISTORY_BATCH_SIZE`), both TBC until one real read at the laptop. A
  record that comes back with no `propertiesWithHistory` at all fails its request
  (`HubSpotNoHistory`, PLAN-V40 T1-5): HubSpot ignored the question, which is not the same as
  "never set", so nothing is read from that answer.

API versions have dates, like 2026-09 (`HUBSPOT_API_VERSION`). "v3" uses HubSpot's older paths,
which still work until a date HubSpot hasn't published.
"""

import asyncio
import logging
import re
import time
from collections.abc import AsyncIterator, Awaitable, Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from types import MappingProxyType
from typing import Any, Literal, Protocol, Self

import httpx2
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from core.config import Settings, get_settings

log = logging.getLogger(__name__)

BASE_URL = "https://api.hubapi.com"
PAGE_SIZE = 100  # the most HubSpot gives in one list page
SEARCH_PAGE_SIZE = 200  # the most HubSpot gives in one search page (a caller asks for it)
SEARCH_RESULTS_CAP = 10_000  # HubSpot's search never pages past this many results
BATCH_SIZE = 100  # the most ids in one batch request
# The most records in one batch read that asks for field history (PLAN-V40 T1-1). HubSpot's docs
# give 50 for a read with `propertiesWithHistory`, half a plain batch (written from memory in a
# cloud session that can't open the docs: TBC at the laptop, S1).
HISTORY_BATCH_SIZE = 50
MAX_TRIES = 3  # a busy answer, a server error or a slow read: tried at most 3 times in all
MAX_WAIT_SECONDS = 10.0
RETRY_STATUSES = frozenset({429, 500, 502, 503, 504})
WRITE_METHODS = frozenset({"POST", "PATCH", "PUT", "DELETE"})
# Failures that happen before a request leaves this computer, so even a write may be sent again.
NOT_SENT = (httpx2.ConnectError, httpx2.ConnectTimeout, httpx2.PoolTimeout)
MAX_DETAIL_CHARS = 300

# contacts and calls: read for the Companies page (PLAN-V10 C1), once the key has the scope.
# calls, tasks, notes and meetings: written and read for call notes and the pre-meeting form
# (PLAN-V17).
ObjectType = Literal["companies", "deals", "notes", "contacts", "calls", "tasks", "meetings"]
# What `probe_write_scope` can try: a record kind (a change to record 0), or a list. deals: filling
# a deal's empty fields (PLAN-V29 T5-4). contacts: saving a person (PLAN-V34 T5-4).
WriteScopeProbe = Literal[
    "companies", "deals", "lists", "calls", "notes", "tasks", "meetings", "contacts"
]
# The kinds of record a new record can be linked to when it is made.
LinkKind = Literal["companies", "contacts", "deals"]
# Searches that are reads: HubSpot uses POST for them, so the method alone can't say.
READ_POSTS = ("/search", "/batch/read")

# The paths of HubSpot's older API ("v3"), for each family of calls. A dated version puts the
# date after the family instead: /crm/objects/2026-09/companies.
LEGACY_PREFIX = {
    "crm/objects": "/crm/v3/objects",
    "crm/owners": "/crm/v3/owners",
    "crm/pipelines": "/crm/v3/pipelines",
    "crm/properties": "/crm/v3/properties",
    "crm/lists": "/crm/v3/lists",
    "crm/associations": "/crm/v4/associations",
    "account-info": "/account-info/v3",
}

# HubSpot's own association type ids (HUBSPOT_DEFINED) for a link made with a new record, by
# (the new record's kind, the other record's kind). From HubSpot's API reference, version
# 2026-09, read 15 Nov 2026 (PLAN-V17, "HubSpot's API, checked"). The only copy of these numbers:
# the fake HubSpot reads this table too. A pair that isn't here is refused before sending.
LINK_TYPES: Mapping[tuple[ObjectType, LinkKind], int] = MappingProxyType(
    {
        ("calls", "contacts"): 194,
        ("calls", "companies"): 182,
        ("calls", "deals"): 206,
        ("tasks", "contacts"): 204,
        ("tasks", "companies"): 192,
        ("tasks", "deals"): 216,
        ("notes", "contacts"): 202,
        ("notes", "companies"): 190,
        ("notes", "deals"): 214,
        ("meetings", "contacts"): 200,
        ("meetings", "companies"): 188,
        ("meetings", "deals"): 212,
        # A new contact and its company (PLAN-V34 T5-4): HubSpot's unlabelled "contact to
        # company", from HubSpot's list of link numbers (TBC at the laptop, S1). Not the primary
        # label (1): HubSpot makes a contact's first company its primary one by itself (TBC).
        ("contacts", "companies"): 279,
    }
)
PRIMARY_COMPANY_LABEL = "Primary"


# --- Errors ----------------------------------------------------------------------------------


class HubSpotError(Exception):
    """HubSpot couldn't do it. `title` and `detail` are safe to show to a person."""

    def __init__(self, title: str, detail: str) -> None:
        super().__init__(f"{title}: {detail}")
        self.title = title
        self.detail = detail


class HubSpotUnavailable(HubSpotError):
    """No connection, a refused key (401), or HubSpot stayed busy or broken after every try."""


MISSING_SCOPE_TITLE = "The HubSpot key is missing a permission"


class HubSpotMissingScope(HubSpotError):
    """The key lacks a permission (403 MISSING_SCOPES). `scopes` are the ones HubSpot named; any
    one of them would do. A write's step log keeps its title (`MISSING_SCOPE_TITLE`), so a project
    can tell this failure from others (PLAN-V23 T1-4)."""

    def __init__(self, scopes: Sequence[str]) -> None:
        self.scopes = tuple(scopes)
        named = ", ".join(self.scopes) if self.scopes else "a scope HubSpot didn't name"
        super().__init__(
            MISSING_SCOPE_TITLE,
            f"It needs one of: {named}. The admin adds it on the key's page in HubSpot.",
        )


class HubSpotNotFound(HubSpotError):
    """No such record (404)."""


class HubSpotRejected(HubSpotError):
    """HubSpot refused the request itself (400, 409 or 422), like a value a field doesn't take."""


class HubSpotNoHistory(HubSpotError):
    """A read that asked for field history got a record back with no history part at all
    (PLAN-V40 T1-5): HubSpot ignored the question. That is not "never set", so the whole answer
    is refused, and the caller keeps the dates it has."""

    def __init__(self) -> None:
        super().__init__(
            "HubSpot sent no field history",
            "HubSpot answered without the history of the fields asked for, so no date was changed.",
        )


class HubSpotWriteUncertain(HubSpotError):
    """A write timed out or got a server error. It may have landed, so it was not sent again."""


class HubSpotWritesOff(HubSpotError):
    """This client was made with writes off (HUBSPOT_WRITE_ENABLED is not true)."""

    def __init__(self) -> None:
        super().__init__(
            "Waiting for write access",
            "Writing to HubSpot is switched off. An admin needs to give the key write "
            "access and switch writing on.",
        )


# A write HubSpot said yes to, in an answer we couldn't read (not JSON, or not a record): it may
# have landed, so it is `HubSpotWriteUncertain`, never a plain failure a retry would send again.
UNREAD_WRITE_TITLE = "HubSpot may or may not have saved it"
UNREAD_WRITE_DETAIL = (
    "HubSpot answered, but we couldn't read its answer, so the change may or may not be saved. "
    "It was not sent again. Check HubSpot before trying again."
)


# --- What the calls give back ----------------------------------------------------------------


@dataclass(frozen=True)
class Association:
    id: str  # the other record's id
    primary: bool  # HubSpot's "Primary" label (a deal's main company)


@dataclass(frozen=True)
class Link:
    """A link to make with a new record: the other record's kind and its HubSpot id (digits,
    checked when the request is built)."""

    kind: LinkKind
    id: str


@dataclass(frozen=True)
class HubSpotObject:
    """One record. `properties` holds HubSpot's text for each field asked for (None when empty)."""

    id: str
    properties: Mapping[str, str | None]
    updated_at: datetime | None = None
    archived: bool = False
    url: str | None = None  # the record's page in HubSpot
    associations: Mapping[str, tuple[Association, ...]] = field(default_factory=dict)

    def text(self, name: str) -> str | None:
        value = self.properties.get(name)
        if value is None:
            return None
        return value.strip() or None


@dataclass(frozen=True)
class Page:
    results: tuple[HubSpotObject, ...]
    after: str | None  # the cursor for the next page, None on the last one
    total: int | None = None  # searches say how many match; lists don't


@dataclass(frozen=True)
class OwnerTeam:
    """A HubSpot team an owner is in (PLAN-V18 T1-2: HubSpot's owners list gives each owner's
    teams). `primary`: the owner's main team."""

    id: str
    name: str | None
    primary: bool = False


@dataclass(frozen=True)
class Owner:
    """A HubSpot user who can own records. Only the id, the name and the teams are kept, never
    the email."""

    id: str
    name: str | None
    archived: bool
    teams: tuple[OwnerTeam, ...] = ()


@dataclass(frozen=True)
class Stage:
    id: str
    label: str
    closed: bool
    order: int


@dataclass(frozen=True)
class Pipeline:
    id: str
    label: str
    stages: tuple[Stage, ...]


@dataclass(frozen=True)
class Choice:
    label: str
    value: str


@dataclass(frozen=True)
class PropertyInfo:
    """A field's definition: its name, label, type and, for a pick list, its choices."""

    name: str
    label: str
    type: str
    field_type: str | None
    group: str | None
    hubspot_defined: bool
    choices: tuple[Choice, ...] = ()


@dataclass(frozen=True)
class HubSpotList:
    id: str
    name: str
    processing_type: str  # MANUAL lists take members by hand; DYNAMIC ones fill themselves


@dataclass(frozen=True)
class AccountInfo:
    portal_id: int
    time_zone: str | None
    ui_domain: str | None


@dataclass(frozen=True)
class Filter:
    """One search filter, like hs_lastmodifieddate GTE <milliseconds>. CONTAINS_TOKEN (PLAN-V23
    T1-3): a word of the field is the value, where * stands for any letters (sample* finds
    Sample Logistics); how HubSpot splits a field into words is TBC. NOT_HAS_PROPERTY (PLAN-V33
    T3-1): the field is empty, like a task with no due date."""

    property: str
    operator: Literal[
        "EQ",
        "NEQ",
        "GT",
        "GTE",
        "LT",
        "LTE",
        "HAS_PROPERTY",
        "NOT_HAS_PROPERTY",
        "IN",
        "CONTAINS_TOKEN",
    ]
    value: str | None = None
    values: tuple[str, ...] = ()


class HubSpot(Protocol):
    """What the core uses. Every read is free; writes need the write scopes and writes on."""

    async def account(self) -> AccountInfo: ...

    async def list_objects(
        self,
        object_type: ObjectType,
        *,
        properties: Sequence[str],
        after: str | None = None,
        associations: Sequence[str] = (),
        limit: int = PAGE_SIZE,
    ) -> Page: ...

    async def search_objects(
        self,
        object_type: ObjectType,
        *,
        filters: Sequence[Filter],
        properties: Sequence[str],
        sort_by: str | None = None,
        descending: bool = False,
        after: str | None = None,
        limit: int = PAGE_SIZE,
    ) -> Page:
        """Records that match every filter, a page at a time, sorted by `sort_by` (newest or
        largest first with `descending`, PLAN-V22 T1-3)."""
        ...

    async def get_object(
        self, object_type: ObjectType, object_id: str, *, properties: Sequence[str]
    ) -> HubSpotObject | None:
        """The record, or None when HubSpot has no record with this id."""
        ...

    async def linked(
        self, from_kind: ObjectType, to_kind: ObjectType, ids: Sequence[str]
    ) -> dict[str, tuple[Association, ...]]:
        """record id -> the `to_kind` records it is linked to, each once. A record with no such
        links is left out. A link is primary when HubSpot labels it "Primary"."""
        ...

    async def primary_companies(self, deal_ids: Sequence[str]) -> dict[str, str]:
        """deal id -> its primary company's id, for deals that have one."""
        ...

    async def field_history(
        self, object_type: ObjectType, ids: Sequence[str], fields: Sequence[str]
    ) -> dict[str, dict[str, datetime]]:
        """record id -> field -> when HubSpot last changed it (PLAN-V40 T1-1), from the field's
        history. A record HubSpot doesn't have is left out. A record it has is always there, and
        a field with no history (never set) isn't listed. Times only: never a past value. Raises
        `HubSpotNoHistory` when a record's answer has no history part at all."""
        ...

    async def owners(self, *, archived: bool = False) -> list[Owner]: ...

    async def owner_emails(self) -> dict[str, str]:
        """The ACTIVE owners' emails, only for matching accounts to owners (PLAN-V17 T1-4):
        `email_key(email)` -> owner id, built by `owner_email_index`. Never save, log or show
        them."""
        ...

    async def pipelines(self, object_type: ObjectType = "deals") -> list[Pipeline]: ...

    async def properties(self, object_type: ObjectType) -> list[PropertyInfo]: ...

    async def get_property(self, object_type: ObjectType, name: str) -> PropertyInfo | None:
        """One field's definition, or None when HubSpot has no field with this name."""
        ...

    async def find_lists(self, name: str) -> list[HubSpotList]:
        """Lists whose name contains `name` (HubSpot's search), any case."""
        ...

    async def create_object(
        self,
        object_type: ObjectType,
        properties: Mapping[str, str],
        *,
        links: Sequence[Link] = (),
    ) -> HubSpotObject:
        """Makes a record, linked to each of `links` in the same request. Raises `ValueError`
        for a link `LINK_TYPES` has no number for, before anything is sent."""
        ...

    async def update_object(
        self, object_type: ObjectType, object_id: str, properties: Mapping[str, str]
    ) -> HubSpotObject: ...

    async def add_to_list(self, list_id: str, record_ids: Sequence[str]) -> None: ...

    async def add_link(self, object_type: ObjectType, object_id: str, link: Link) -> None:
        """Links a record HubSpot has to another, with HubSpot's default link for the pair, like
        a contact to a company (PLAN-V34 T5-4). Linking twice changes nothing. Raises
        `ValueError` for a pair `LINK_TYPES` doesn't list, before anything is sent."""
        ...

    async def probe_write_scope(self, what: WriteScopeProbe) -> bool | None:
        """Whether the key may write `what`: True, False, or None when HubSpot's answer says
        neither. It changes nothing: it aims at record 0 (or list 0), which can't exist."""
        ...

    async def aclose(self) -> None: ...


# --- Reading HubSpot's answers leniently -----------------------------------------------------


class _Reply(BaseModel):
    model_config = ConfigDict(extra="ignore", populate_by_name=True)


class _AssocLink(_Reply):
    id: str
    type: str | None = None

    @field_validator("id", mode="before")
    @classmethod
    def _text_id(cls, value: Any) -> Any:
        return str(value) if isinstance(value, int) else value


class _AssocGroup(_Reply):
    results: list[_AssocLink] = Field(default_factory=list)


class _Object(_Reply):
    id: str
    properties: dict[str, str | None] = Field(default_factory=dict)
    updated_at: datetime | None = Field(None, alias="updatedAt")
    archived: bool = False
    url: str | None = None
    associations: dict[str, _AssocGroup] = Field(default_factory=dict)

    @field_validator("properties", mode="before")
    @classmethod
    def _texts(cls, value: Any) -> dict[str, str | None]:
        if not isinstance(value, dict):
            return {}
        return {str(name): (None if item is None else str(item)) for name, item in value.items()}

    def as_object(self) -> HubSpotObject:
        return HubSpotObject(
            id=self.id,
            properties=self.properties,
            updated_at=self.updated_at,
            archived=self.archived,
            url=self.url,
            associations={kind: _links(group.results) for kind, group in self.associations.items()},
        )


def _links(found: Iterable[_AssocLink]) -> tuple[Association, ...]:
    """One entry per linked record. HubSpot lists a link once for each of its types ("x_to_y"
    and "x_to_y_unlabeled"); a link is primary when any of its types is the plain one."""
    primary: dict[str, bool] = {}
    for link in found:
        kind = (link.type or "").lower()
        is_primary = bool(kind) and not kind.endswith("_unlabeled")
        primary[link.id] = primary.get(link.id, False) or is_primary
    return tuple(Association(id=key, primary=value) for key, value in primary.items())


class _Paging(_Reply):
    next: dict[str, Any] | None = None


class _Page(_Reply):
    results: list[_Object] = Field(default_factory=list)
    paging: _Paging | None = None
    total: int | None = None

    def as_page(self) -> Page:
        after = self.paging.next.get("after") if self.paging and self.paging.next else None
        return Page(
            results=tuple(item.as_object() for item in self.results),
            after=str(after) if after not in (None, "") else None,
            total=self.total,
        )


class _Team(_Reply):
    id: str
    name: str | None = None
    primary: bool = False

    @field_validator("id", mode="before")
    @classmethod
    def _text_id(cls, value: Any) -> Any:
        return str(value) if isinstance(value, int) else value

    @field_validator("name", mode="before")
    @classmethod
    def _text_or_nothing(cls, value: Any) -> Any:
        return value if isinstance(value, str) else None

    @field_validator("primary", mode="before")
    @classmethod
    def _yes_or_no(cls, value: Any) -> Any:
        return value is True


class _Owner(_Reply):
    id: str
    first_name: str | None = Field(None, alias="firstName")
    last_name: str | None = Field(None, alias="lastName")
    # Read for `owner_emails` only. `Owner` never gets it.
    email: str | None = None
    archived: bool = False
    teams: list[_Team] = Field(default_factory=list)

    @field_validator("email", mode="before")
    @classmethod
    def _text_or_nothing(cls, value: Any) -> Any:
        return value if isinstance(value, str) else None  # an odd value never stops `owners`

    @field_validator("teams", mode="before")
    @classmethod
    def _teams(cls, value: Any) -> list[Any]:
        """Each team with an id, once. An odd entry is left out and never stops `owners`."""
        if not isinstance(value, list):
            return []
        found: dict[str, Any] = {}
        for item in value:
            if not isinstance(item, dict):
                continue
            team_id = item.get("id")
            if isinstance(team_id, int) and not isinstance(team_id, bool):
                team_id = str(team_id)
            if isinstance(team_id, str) and team_id.strip() and len(team_id.strip()) <= 32:
                found.setdefault(team_id.strip(), {**item, "id": team_id.strip()})
        return list(found.values())

    def as_owner(self, *, archived: bool) -> Owner:
        return Owner(
            self.id,
            owner_name(self.first_name, self.last_name),
            self.archived or archived,
            tuple(OwnerTeam(team.id, _team_name(team.name), team.primary) for team in self.teams),
        )


def _team_name(value: str | None) -> str | None:
    name = " ".join((value or "").split())
    return name[:200] or None


class _Owners(_Reply):
    results: list[_Owner] = Field(default_factory=list)
    paging: _Paging | None = None


class _StageMeta(_Reply):
    is_closed: Any = Field(None, alias="isClosed")


class _Stage(_Reply):
    id: str
    label: str
    display_order: int = Field(0, alias="displayOrder")
    metadata: _StageMeta | None = None


class _Pipeline(_Reply):
    id: str
    label: str
    stages: list[_Stage] = Field(default_factory=list)


class _Pipelines(_Reply):
    results: list[_Pipeline] = Field(default_factory=list)


class _Choice(_Reply):
    label: str = ""
    value: str = ""


class _Property(_Reply):
    name: str
    label: str = ""
    type: str = ""
    field_type: str | None = Field(None, alias="fieldType")
    group_name: str | None = Field(None, alias="groupName")
    hubspot_defined: bool = Field(False, alias="hubspotDefined")
    options: list[_Choice] = Field(default_factory=list)

    @field_validator("hubspot_defined", mode="before")
    @classmethod
    def _flag(cls, value: Any) -> bool:
        return value is True


class _Properties(_Reply):
    results: list[_Property] = Field(default_factory=list)


class _List(_Reply):
    list_id: str = Field(alias="listId")
    name: str
    processing_type: str = Field("", alias="processingType")

    @field_validator("list_id", mode="before")
    @classmethod
    def _text_id(cls, value: Any) -> Any:
        return str(value) if isinstance(value, int) else value


class _Lists(_Reply):
    lists: list[_List] = Field(default_factory=list)


class _Account(_Reply):
    portal_id: int = Field(alias="portalId")
    time_zone: str | None = Field(None, alias="timeZone")
    ui_domain: str | None = Field(None, alias="uiDomain")


class _AssocType(_Reply):
    label: str | None = None
    type_id: int | None = Field(None, alias="typeId")


class _AssocTarget(_Reply):
    to_object_id: str = Field(alias="toObjectId")
    association_types: list[_AssocType] = Field(default_factory=list, alias="associationTypes")

    @field_validator("to_object_id", mode="before")
    @classmethod
    def _text_id(cls, value: Any) -> Any:
        return str(value) if isinstance(value, int) else value


class _AssocFrom(_Reply):
    id: str

    @field_validator("id", mode="before")
    @classmethod
    def _text_id(cls, value: Any) -> Any:
        return str(value) if isinstance(value, int) else value


class _AssocResult(_Reply):
    from_: _AssocFrom = Field(alias="from")
    to: list[_AssocTarget] = Field(default_factory=list)


class _AssocBatch(_Reply):
    results: list[_AssocResult] = Field(default_factory=list)


def _moment(value: Any) -> datetime | None:
    """A time HubSpot sent, in UTC: ISO text, or milliseconds since 1970. None for anything
    else, so one odd entry never stops a read."""
    try:
        if isinstance(value, bool):
            return None
        if isinstance(value, int | float):
            return datetime.fromtimestamp(value / 1000, tz=UTC)
        if not isinstance(value, str) or not value.strip():
            return None
        text = value.strip()
        if text.isascii() and text.isdigit():
            return datetime.fromtimestamp(int(text) / 1000, tz=UTC)
        found = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except (ValueError, OverflowError, OSError):
        return None
    return found.replace(tzinfo=UTC) if found.tzinfo is None else found.astimezone(UTC)


class _HistoryObject(_Reply):
    """One record of a batch read with field history. Only each entry's time is read: a past
    value (a next step can hold an email address) is never kept. `changed` is None when the
    answer has no `propertiesWithHistory` for the record (or not an object): HubSpot didn't
    answer the question. An empty object is an answer: none of the fields was ever set."""

    id: str
    changed: dict[str, list[datetime]] | None = Field(None, alias="propertiesWithHistory")

    @field_validator("id", mode="before")
    @classmethod
    def _text_id(cls, value: Any) -> Any:
        return str(value) if isinstance(value, int) else value

    @field_validator("changed", mode="before")
    @classmethod
    def _times(cls, value: Any) -> dict[str, list[datetime]] | None:
        """field -> the times it changed. An entry that isn't a change with a time is left out."""
        if not isinstance(value, dict):
            return None
        found: dict[str, list[datetime]] = {}
        for name, entries in value.items():
            if not isinstance(entries, list):
                continue
            times = [
                moment
                for entry in entries
                if isinstance(entry, dict)
                and (moment := _moment(entry.get("timestamp"))) is not None
            ]
            if times:
                found[str(name)] = times
        return found

    def last_changes(self) -> dict[str, datetime]:
        """field -> its newest change, whatever order HubSpot lists a field's history in."""
        return {name: max(times) for name, times in (self.changed or {}).items()}


class _HistoryBatch(_Reply):
    results: list[_HistoryObject] = Field(default_factory=list)


def _parse[M: _Reply](model: type[M], data: Any) -> M:
    try:
        return model.model_validate(data)
    except ValidationError as error:
        raise HubSpotError(
            "HubSpot sent an answer we couldn't read",
            "It didn't have the shape HubSpot's documentation describes.",
        ) from error


def _written(data: Any) -> HubSpotObject:
    """The record a create or a change answered with. HubSpot said yes, so an answer that isn't
    a record may still mean the write landed: `HubSpotWriteUncertain`, and the writers look for
    it (or read it back) before anything is sent again."""
    try:
        return _Object.model_validate(data).as_object()
    except ValidationError as error:
        raise HubSpotWriteUncertain(UNREAD_WRITE_TITLE, UNREAD_WRITE_DETAIL) from error


def owner_name(first: str | None, last: str | None) -> str | None:
    parts = [part.strip() for part in (first, last) if part and part.strip()]
    return " ".join(parts) or None


def email_key(value: str | None) -> str | None:
    """An email as account matching compares it (PLAN-V17 T1-4): no spaces around it, lower
    case. None for an empty text, or one with no @ after its first character."""
    key = (value or "").strip().lower()
    return key if key.find("@") > 0 else None


def owner_email_index(owners: Iterable[tuple[str, str | None]]) -> dict[str, str]:
    """`email_key(email)` -> owner id, from (owner id, email) pairs. An owner with no email is left
    out. Two owners with one email: the lowest id wins, so the same owner wins every time."""
    found: dict[str, str] = {}
    for owner_id, email in owners:
        key = email_key(email)
        if key is None:
            continue
        held = found.get(key)
        if held is None or _id_order(owner_id) < _id_order(held):
            found[key] = owner_id
    return found


def _id_order(owner_id: str) -> tuple[int, int, str]:
    """HubSpot's ids are digits: by their number, so 999 comes before 1000. Anything else last."""
    if owner_id.isascii() and owner_id.isdigit():
        return (0, int(owner_id), owner_id)
    return (1, 0, owner_id)


def _closed(value: Any) -> bool:
    return value is True or str(value).strip().lower() == "true"


# --- Errors from answers ---------------------------------------------------------------------


def _body(response: httpx2.Response) -> dict[str, Any]:
    try:
        data = response.json()
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def missing_scopes(body: Mapping[str, Any]) -> tuple[str, ...]:
    """The scopes a MISSING_SCOPES answer names, in HubSpot's order, without repeats."""
    found: list[str] = []
    for error in body.get("errors") or []:
        if not isinstance(error, dict):
            continue
        for key, scopes in (error.get("context") or {}).items():
            if "scope" in str(key).lower() and isinstance(scopes, list):
                found.extend(str(scope) for scope in scopes if isinstance(scope, str))
    return tuple(dict.fromkeys(found))


def _problem(response: httpx2.Response, *, write: bool) -> HubSpotError:
    """What a failed answer means, in plain words. Only HubSpot's category is repeated."""
    status = response.status_code
    body = _body(response)
    category = str(body.get("category") or "")
    if status == 401:
        return HubSpotUnavailable(
            "HubSpot refused the key",
            "An admin needs to check the HubSpot key. It may have been deleted, or its "
            "creator removed from HubSpot.",
        )
    if status == 403 and category == "MISSING_SCOPES":
        return HubSpotMissingScope(missing_scopes(body))
    if status == 403:
        return HubSpotUnavailable(
            "HubSpot said no", f"It refused the request (403 {category or 'FORBIDDEN'})."
        )
    if status == 404:
        return HubSpotNotFound("Not in HubSpot", "HubSpot has no record with this id.")
    if status in (400, 409, 422):
        return HubSpotRejected(
            "HubSpot didn't accept the request",
            f"It answered {status} {category or 'with an error'}.".strip(),
        )
    if status == 429:
        return HubSpotUnavailable(
            "HubSpot is busy", "Too many requests (429), even after waiting. Try again soon."
        )
    if write and status >= 500:
        return HubSpotWriteUncertain(
            "HubSpot may or may not have saved it",
            f"It answered with error {status}. It was not sent again, so nothing is doubled. "
            "Check HubSpot before trying again.",
        )
    return HubSpotUnavailable("HubSpot had a problem", f"It answered with error {status}.")


# --- Pacing ----------------------------------------------------------------------------------


class Pacer:
    """At most `per_second` starts a second, spread out evenly. `clock` and `pause` are for
    tests."""

    def __init__(
        self,
        per_second: float,
        *,
        clock: Callable[[], float] = time.monotonic,
        pause: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        if per_second <= 0:
            raise ValueError("per_second must be more than 0")
        self._gap = 1.0 / per_second
        self._clock = clock
        self._pause = pause
        self._next = 0.0
        self._lock = asyncio.Lock()

    async def wait(self) -> None:
        async with self._lock:
            now = self._clock()
            if self._next > now:
                await self._pause(self._next - now)
                now = self._next
            self._next = now + self._gap


# --- The real HubSpot ------------------------------------------------------------------------


class HttpHubSpot:
    """The real HubSpot, over HTTPS. `client`, `pause` and `clock` are for tests."""

    def __init__(
        self,
        service_key: str,
        *,
        api_version: str = "2026-09",
        writes_allowed: bool = False,
        timeout: float = 30.0,
        requests_per_second: float = 8.0,
        searches_per_second: float = 4.0,
        client: httpx2.AsyncClient | None = None,
        pause: Callable[[float], Awaitable[None]] = asyncio.sleep,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        if not service_key.strip():
            raise ValueError("a HubSpot client needs a key")
        self._key = service_key.strip()
        self._version = api_version
        self.writes_allowed = writes_allowed
        self._client = client or httpx2.AsyncClient(timeout=httpx2.Timeout(timeout))
        self._owns_client = client is None
        self._pause = pause
        self._requests = Pacer(requests_per_second, clock=clock, pause=pause)
        self._searches = Pacer(searches_per_second, clock=clock, pause=pause)

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(self, *exc: object) -> None:
        await self.aclose()

    async def aclose(self) -> None:
        if self._owns_client:
            await self._client.aclose()

    # --- Reads -------------------------------------------------------------------------------

    async def account(self) -> AccountInfo:
        data = await self._call("GET", self._path("account-info", "/details"))
        found = _parse(_Account, data)
        return AccountInfo(found.portal_id, found.time_zone, found.ui_domain)

    async def list_objects(
        self,
        object_type: ObjectType,
        *,
        properties: Sequence[str],
        after: str | None = None,
        associations: Sequence[str] = (),
        limit: int = PAGE_SIZE,
    ) -> Page:
        params: dict[str, str] = {
            "limit": str(max(1, min(limit, PAGE_SIZE))),
            "archived": "false",
        }
        if properties:
            params["properties"] = ",".join(dict.fromkeys(properties))
        if associations:
            params["associations"] = ",".join(associations)
        if after:
            params["after"] = after
        data = await self._call("GET", self._path("crm/objects", f"/{object_type}"), params=params)
        return _parse(_Page, data).as_page()

    async def search_objects(
        self,
        object_type: ObjectType,
        *,
        filters: Sequence[Filter],
        properties: Sequence[str],
        sort_by: str | None = None,
        descending: bool = False,
        after: str | None = None,
        limit: int = PAGE_SIZE,
    ) -> Page:
        body: dict[str, Any] = {
            "limit": max(1, min(limit, SEARCH_PAGE_SIZE)),
            "properties": list(dict.fromkeys(properties)),
        }
        if filters:
            body["filterGroups"] = [{"filters": [_filter(item) for item in filters]}]
        if sort_by:
            direction = "DESCENDING" if descending else "ASCENDING"
            body["sorts"] = [{"propertyName": sort_by, "direction": direction}]
        if after:
            body["after"] = after
        path = self._path("crm/objects", f"/{object_type}/search")
        data = await self._call("POST", path, body=body)
        return _parse(_Page, data).as_page()

    async def get_object(
        self, object_type: ObjectType, object_id: str, *, properties: Sequence[str]
    ) -> HubSpotObject | None:
        params = {"properties": ",".join(dict.fromkeys(properties))} if properties else None
        path = self._path("crm/objects", f"/{object_type}/{_id(object_id)}")
        try:
            data = await self._call("GET", path, params=params)
        except HubSpotNotFound:
            return None
        return _parse(_Object, data).as_object()

    async def linked(
        self, from_kind: ObjectType, to_kind: ObjectType, ids: Sequence[str]
    ) -> dict[str, tuple[Association, ...]]:
        """HubSpot's batch read of links, `BATCH_SIZE` ids a request. HubSpot pages one record's
        links only when it has very many (the page size is TBC); only the first page is read,
        which is far more than a deal's companies or a meeting's people."""
        wanted = list(dict.fromkeys(_id(item) for item in ids))
        path = self._path("crm/associations", f"/{from_kind}/{to_kind}/batch/read")
        targets: dict[str, list[_AssocTarget]] = {}
        for start in range(0, len(wanted), BATCH_SIZE):
            chunk = wanted[start : start + BATCH_SIZE]
            data = await self._call("POST", path, body={"inputs": [{"id": i} for i in chunk]})
            for result in _parse(_AssocBatch, data).results:
                targets.setdefault(result.from_.id, []).extend(result.to)
        return {record: _targets(found) for record, found in targets.items() if found}

    async def primary_companies(self, deal_ids: Sequence[str]) -> dict[str, str]:
        found: dict[str, str] = {}
        for deal_id, links in (await self.linked("deals", "companies", deal_ids)).items():
            company = primary_company({"companies": links})
            if company is not None:
                found[deal_id] = company
        return found

    async def field_history(
        self, object_type: ObjectType, ids: Sequence[str], fields: Sequence[str]
    ) -> dict[str, dict[str, datetime]]:
        """HubSpot's batch read with field history, `HISTORY_BATCH_SIZE` ids a request. It is a
        read, so a busy answer, a server error or a slow answer is tried again like any read. An
        answer that lists some ids as not found (207) keeps the ones it found. An answer with a
        record that has no history part at all raises `HubSpotNoHistory`, and nothing of it is
        kept: if HubSpot ignores `propertiesWithHistory`, every field would read "never set"."""
        wanted = list(dict.fromkeys(_id(item) for item in ids))
        names = list(dict.fromkeys(_field_name(name) for name in fields))
        if not wanted or not names:
            return {}
        path = self._path("crm/objects", f"/{object_type}/batch/read")
        found: dict[str, dict[str, datetime]] = {}
        for start in range(0, len(wanted), HISTORY_BATCH_SIZE):
            chunk = wanted[start : start + HISTORY_BATCH_SIZE]
            data = await self._call("POST", path, body=history_request(chunk, names))
            records = _parse(_HistoryBatch, data).results
            if any(record.changed is None for record in records):
                log.warning("hubspot_field_history_missing", extra={"records": len(records)})
                raise HubSpotNoHistory
            for record in records:
                changes = record.last_changes()
                found[record.id] = {name: changes[name] for name in names if name in changes}
        return found

    async def owners(self, *, archived: bool = False) -> list[Owner]:
        return [o.as_owner(archived=archived) async for o in self._owner_records(archived=archived)]

    async def owner_emails(self) -> dict[str, str]:
        # Active owners only: the list asks for them, and one marked archived is left out too.
        return owner_email_index(
            [(o.id, o.email) async for o in self._owner_records(archived=False) if not o.archived]
        )

    async def _owner_records(self, *, archived: bool) -> AsyncIterator[_Owner]:
        """Every owner HubSpot lists, a page at a time: the active ones, or the archived ones."""
        after: str | None = None
        while True:
            params = {"limit": str(PAGE_SIZE), "archived": "true" if archived else "false"}
            if after:
                params["after"] = after
            data = await self._call("GET", self._path("crm/owners", ""), params=params)
            page = _parse(_Owners, data)
            for owner in page.results:
                yield owner
            nxt = page.paging.next.get("after") if page.paging and page.paging.next else None
            if not nxt:
                return
            after = str(nxt)

    async def pipelines(self, object_type: ObjectType = "deals") -> list[Pipeline]:
        data = await self._call("GET", self._path("crm/pipelines", f"/{object_type}"))
        return [
            Pipeline(
                id=item.id,
                label=item.label.strip(),
                stages=tuple(
                    Stage(
                        id=stage.id,
                        label=stage.label.strip(),
                        closed=_closed(stage.metadata.is_closed if stage.metadata else None),
                        order=stage.display_order,
                    )
                    for stage in sorted(item.stages, key=lambda s: s.display_order)
                ),
            )
            for item in _parse(_Pipelines, data).results
        ]

    async def properties(self, object_type: ObjectType) -> list[PropertyInfo]:
        data = await self._call("GET", self._path("crm/properties", f"/{object_type}"))
        return [_property(item) for item in _parse(_Properties, data).results]

    async def get_property(self, object_type: ObjectType, name: str) -> PropertyInfo | None:
        path = self._path("crm/properties", f"/{object_type}/{_field_name(name)}")
        try:
            data = await self._call("GET", path)
        except HubSpotNotFound:
            return None
        return _property(_parse(_Property, data))

    async def find_lists(self, name: str) -> list[HubSpotList]:
        body = {"query": name, "count": 50}
        data = await self._call("POST", self._path("crm/lists", "/search"), body=body)
        return [
            HubSpotList(item.list_id, item.name, item.processing_type)
            for item in _parse(_Lists, data).lists
        ]

    # --- Writes ------------------------------------------------------------------------------

    async def create_object(
        self,
        object_type: ObjectType,
        properties: Mapping[str, str],
        *,
        links: Sequence[Link] = (),
    ) -> HubSpotObject:
        # The body is checked first, so a link with no number is refused whether writing is on
        # or off, and nothing is sent either way.
        body: dict[str, Any] = {"properties": dict(properties)}
        if links:
            body["associations"] = _associations(object_type, links)
        self._check_writes()
        data = await self._call("POST", self._path("crm/objects", f"/{object_type}"), body=body)
        return _written(data)

    async def update_object(
        self, object_type: ObjectType, object_id: str, properties: Mapping[str, str]
    ) -> HubSpotObject:
        self._check_writes()
        path = self._path("crm/objects", f"/{object_type}/{_id(object_id)}")
        data = await self._call("PATCH", path, body={"properties": dict(properties)})
        return _written(data)

    async def add_to_list(self, list_id: str, record_ids: Sequence[str]) -> None:
        self._check_writes()
        path = self._path("crm/lists", f"/{_id(list_id)}/memberships/add")
        await self._call("PUT", path, body=[_id(record) for record in record_ids])

    async def add_link(self, object_type: ObjectType, object_id: str, link: Link) -> None:
        # HubSpot's batch link with its default type for the pair (TBC at the laptop, S1). The
        # pair and the ids are checked first, so nothing is sent for a bad one, writing on or off.
        if (object_type, link.kind) not in LINK_TYPES:
            raise ValueError(f"no HubSpot link number from {object_type!r} to {link.kind!r}")
        body = {"inputs": [{"from": {"id": _id(object_id)}, "to": {"id": _id(link.id)}}]}
        self._check_writes()
        path = self._path("crm/associations", f"/{object_type}/{link.kind}/batch/associate/default")
        _link_answer(await self._call("POST", path, body=body))

    async def probe_write_scope(self, what: WriteScopeProbe) -> bool | None:
        body: Any
        if what == "lists":
            method, path, body = "PUT", self._path("crm/lists", "/0/memberships/add"), []
        else:
            # A change to record 0 with nothing in it. HubSpot checks the permission before the
            # body (PLAN-V17 T1-2, 15 Nov 2026: 403 without it, 400 or 404 with it).
            method, path, body = (
                "PATCH",
                self._path("crm/objects", f"/{what}/0"),
                {"properties": {}},
            )
        try:
            await self._call(method, path, body=body, probe=True)
        except HubSpotMissingScope:
            return False
        except (HubSpotNotFound, HubSpotRejected):
            return True  # past the scope check: HubSpot looked for record 0
        except HubSpotError:
            return None
        return None  # a success on record 0 says nothing about the scope

    # --- One request -------------------------------------------------------------------------

    def _path(self, family: str, rest: str) -> str:
        if self._version == "v3":
            return f"{LEGACY_PREFIX[family]}{rest}"
        return f"/{family}/{self._version}{rest}"

    def _check_writes(self) -> None:
        if not self.writes_allowed:
            raise HubSpotWritesOff

    async def _call(
        self,
        method: str,
        path: str,
        *,
        params: Mapping[str, str] | None = None,
        body: Any = None,
        probe: bool = False,
    ) -> Any:
        """The answer's JSON. Raises a `HubSpotError` for anything but a success."""
        write = method in WRITE_METHODS and not path.endswith(READ_POSTS) and not probe
        search = path.endswith("/search")
        for attempt in range(MAX_TRIES):
            last = attempt == MAX_TRIES - 1
            try:
                response = await self._send(method, path, params, body, search=search)
            except NOT_SENT as error:
                # No connection was made, so nothing reached HubSpot: safe to try again.
                if last:
                    raise HubSpotUnavailable(
                        "HubSpot can't be reached", "Check the connection, then try again."
                    ) from error
                await self._pause(self._backoff(attempt))
                continue
            except httpx2.HTTPError as error:
                # The request may have reached HubSpot (a slow answer, a broken connection).
                if write:
                    raise HubSpotWriteUncertain(
                        "HubSpot didn't answer",
                        "The connection timed out or broke, so the change may or may not be "
                        "saved. It was not sent again. Check HubSpot before trying again.",
                    ) from error
                if last:
                    raise HubSpotUnavailable(
                        "HubSpot didn't answer", "It timed out or the connection broke. Try again."
                    ) from error
                await self._pause(self._backoff(attempt))
                continue
            status = response.status_code
            # A 429 was refused before anything happened, so even a write may be sent again.
            # A server error on a write may have landed, so a write is never sent again.
            retry = status == 429 or (status in RETRY_STATUSES and not write)
            if retry and not last:
                await self._pause(self._wait(response, attempt))
                continue
            if 200 <= status < 300:
                if status == 204 or not response.content:
                    return {}
                try:
                    return response.json()
                except ValueError as error:
                    if write:  # HubSpot said yes: the write may have landed
                        raise HubSpotWriteUncertain(
                            UNREAD_WRITE_TITLE, UNREAD_WRITE_DETAIL
                        ) from error
                    raise HubSpotError(
                        "HubSpot sent an answer we couldn't read", "It wasn't JSON."
                    ) from error
            raise _problem(response, write=write)
        raise AssertionError("unreachable")  # pragma: no cover

    async def _send(
        self,
        method: str,
        path: str,
        params: Mapping[str, str] | None,
        body: Any,
        *,
        search: bool,
    ) -> httpx2.Response:
        if search:
            await self._searches.wait()
        await self._requests.wait()
        started = time.monotonic()
        response = await self._client.request(
            method,
            f"{BASE_URL}{path}",
            params=dict(params) if params else None,
            json=body,
            headers={"Authorization": f"Bearer {self._key}", "Accept": "application/json"},
        )
        log.info(
            "hubspot_call",
            extra={
                "method": method,
                "endpoint": path,
                "status": response.status_code,
                "ms": round((time.monotonic() - started) * 1000),
            },
        )
        return response

    @staticmethod
    def _backoff(attempt: int) -> float:
        return min(float(1 << attempt), MAX_WAIT_SECONDS)

    @classmethod
    def _wait(cls, response: httpx2.Response, attempt: int) -> float:
        """Seconds to wait before the next try: what HubSpot asks for, or 1, 2, 4 ..."""
        asked = str(response.headers.get("retry-after", "")).strip()
        try:
            seconds = float(asked)
        except ValueError:
            return cls._backoff(attempt)
        return max(0.0, min(seconds, MAX_WAIT_SECONDS))


def _filter(item: Filter) -> dict[str, Any]:
    out: dict[str, Any] = {"propertyName": item.property, "operator": item.operator}
    if item.operator == "IN":
        out["values"] = list(item.values)
    elif item.value is not None:
        out["value"] = item.value
    return out


def _property(item: _Property) -> PropertyInfo:
    return PropertyInfo(
        name=item.name,
        label=item.label,
        type=item.type,
        field_type=item.field_type,
        group=item.group_name,
        hubspot_defined=item.hubspot_defined,
        choices=tuple(Choice(c.label, c.value) for c in item.options),
    )


def history_request(ids: Sequence[str], fields: Sequence[str]) -> dict[str, Any]:
    """The body of a batch read that asks for field history (PLAN-V40 T1-1): the one place that
    says how it is asked. HubSpot's batch read takes `inputs` (each record's id), `properties`
    and `propertiesWithHistory`; its answer lists, for each record, `propertiesWithHistory` as
    field -> the values it has had, each with its `timestamp` (written from HubSpot's docs as
    remembered: TBC at the laptop, S1). The fields are named in `properties` too, because the
    batch read's form lists `properties` as needed."""
    return {
        "inputs": [{"id": record} for record in ids],
        "properties": list(fields),
        "propertiesWithHistory": list(fields),
    }


def _field_name(value: str) -> str:
    """A field's name goes into a path, so only HubSpot's own name shape passes."""
    if not re.fullmatch(r"[a-z0-9_]{1,100}", value):
        raise ValueError(f"not a HubSpot field name: {value[:40]!r}")
    return value


def _id(value: str) -> str:
    """A record id goes into a path, so only digits pass. HubSpot's ids are all digits."""
    text = str(value).strip()
    if not text.isdigit():
        raise ValueError(f"not a HubSpot record id: {text[:40]!r}")
    return text


def _associations(object_type: ObjectType, links: Iterable[Link]) -> list[dict[str, Any]]:
    """A new record's `associations`: one entry per linked record, in the order given, with
    HubSpot's number for the pair. Raises `ValueError` for a pair with no number or an id that
    isn't digits."""
    found: dict[tuple[str, int], dict[str, Any]] = {}
    for link in links:
        type_id = LINK_TYPES.get((object_type, link.kind))
        if type_id is None:
            raise ValueError(f"no HubSpot link number from {object_type!r} to {link.kind!r}")
        record = _id(link.id)
        found.setdefault(
            (record, type_id),
            {
                "to": {"id": record},
                "types": [{"associationCategory": "HUBSPOT_DEFINED", "associationTypeId": type_id}],
            },
        )
    return list(found.values())


def _link_answer(data: Any) -> None:
    """A batch link's answer: an error in it (HubSpot answers 207 for one) means HubSpot didn't
    make the link. Only its category is repeated, never its message."""
    errors = data.get("errors") if isinstance(data, dict) else None
    if not errors:
        return
    first = errors[0] if isinstance(errors, list) else None
    category = str(first.get("category") or "") if isinstance(first, dict) else ""
    raise HubSpotRejected(
        "HubSpot didn't accept the request",
        f"It didn't make the link ({category or 'an error'}).",
    )


def _targets(found: Iterable[_AssocTarget]) -> tuple[Association, ...]:
    """One entry per linked record, in HubSpot's order: a record listed twice is kept once. It
    is primary when any of its types is labelled Primary."""
    primary: dict[str, bool] = {}
    for target in found:
        labelled = any(t.label == PRIMARY_COMPANY_LABEL for t in target.association_types)
        primary[target.to_object_id] = primary.get(target.to_object_id, False) or labelled
    return tuple(Association(id=key, primary=value) for key, value in primary.items())


def primary_company(associations: Mapping[str, Sequence[Association]]) -> str | None:
    """A deal's main company from its links (a list answer, or `linked`): the primary link,
    else the only one. Several and none primary: no answer."""
    links = associations.get("companies", ())
    for link in links:
        if link.primary:
            return link.id
    unique = {link.id for link in links}
    return unique.pop() if len(unique) == 1 else None


def get_hubspot(settings: Settings | None = None) -> HttpHubSpot | None:
    """A client for the key in settings, or None when there is no key. Writes are allowed only
    when HUBSPOT_WRITE_ENABLED is true. The caller closes it (`async with`)."""
    settings = settings or get_settings()
    secret = settings.hubspot_service_key
    key = secret.get_secret_value().strip() if secret is not None else ""
    if not key:
        return None
    return HttpHubSpot(
        key,
        api_version=settings.hubspot_api_version,
        writes_allowed=settings.hubspot_write_enabled,
        timeout=settings.hubspot_timeout_seconds,
        requests_per_second=settings.hubspot_requests_per_second,
        searches_per_second=settings.hubspot_searches_per_second,
    )
