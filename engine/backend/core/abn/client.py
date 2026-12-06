"""The ABR's free web services, ABN Lookup (PLAN-V34 T6-2, choice 41).

Two calls, both free:
- `abn_record(abn)`: one ABN's record: the official (entity) name, active or cancelled and since
  when, the entity type, and the state of the main business location.
- `search_names(name)`: the names on the register like `name`, each with its ABN and state.

The JSON services at abr.business.gov.au/json answer in JSONP: the JSON comes inside
`callback(...)`. The field names read below are the ABR's as we know them, not checked against a
live answer: **TBC at the laptop**, with the GUID (`ABN_LOOKUP_GUID`). Every field is read
leniently: an odd value is left out, not an error.

The ABR wants the GUID in each request's address. So nothing here logs an address or repeats an
error's own text, our errors drop the library's (`from None`), and core/logs.py removes the GUID
from any line. Each request has a short time limit. A read is safe to repeat, so a 429 or a
server error is asked once more; a slow answer is not, since the research waits for it. Projects
depend on the `AbnLookup` protocol, so tests swap in a fake (tests/core/abn_fake.py).
"""

import asyncio
import json
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import date
from typing import Any, Final, Literal, Protocol, Self

import httpx2
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from core.abn.numbers import CODES, abn_digits, valid_abn
from core.config import Settings, get_settings

log = logging.getLogger(__name__)

BASE_URL: Final = "https://abr.business.gov.au/json"
RECORD_PATH: Final = "/AbnDetails.aspx"  # TBC at the laptop
NAMES_PATH: Final = "/MatchingNames.aspx"  # TBC at the laptop
CALLBACK: Final = "callback"  # the name the JSONP answer is wrapped in
TIMEOUT_SECONDS: Final = 5.0  # one request: a short limit, so a slow ABR never holds a research
MAX_TRIES: Final = 2  # a 429 or a server error is asked once more
RETRY_STATUSES: Final = frozenset({429, 500, 502, 503, 504})
RETRY_WAIT_SECONDS: Final = 0.5
MAX_NAMES: Final = 20  # the most names one search asks for
NAME_MAX_CHARS: Final = 200  # a name sent, and a name or an entity type kept
# Words in the ABR's message for a refused GUID, like "The GUID entered is not recognised as a
# Registered Party" (TBC at the laptop)
REFUSED_WORDS: Final = ("guid", "registered party", "authentication")
EARLIEST_DAY: Final = date(1900, 1, 1)  # an older day is the ABR's empty one, like 0001-01-01

AbnStatus = Literal["active", "cancelled"]
STATUSES: Final[dict[str, AbnStatus]] = {"active": "active", "cancelled": "cancelled"}


class AbnLookupError(Exception):
    """ABN Lookup couldn't answer. `title` and `detail` are plain words, safe to show. They never
    hold the GUID, an address or the service's own text."""

    def __init__(self, title: str, detail: str) -> None:
        super().__init__(f"{title}: {detail}")
        self.title = title
        self.detail = detail


class AbnLookupRefused(AbnLookupError):
    """The ABR doesn't know the GUID. Asking again won't help until an admin checks it."""


@dataclass(frozen=True)
class AbnRecord:
    """One ABN's record, as the ABR has it."""

    abn: str  # 11 digits, like 51824753556
    name: str  # the official (entity) name, as the ABR writes it
    status: AbnStatus
    status_since: date | None  # when the status began: for an active ABN, when it became active
    entity_type: str | None  # like "Australian Private Company"
    state: str | None  # the main business location's state, like VIC


@dataclass(frozen=True)
class NameHit:
    """One name the register's search found: a company's entity name, or a business name."""

    abn: str
    name: str
    state: str | None
    current: bool  # the name is current for that ABN


class AbnLookup(Protocol):
    async def abn_record(self, abn: str) -> AbnRecord | None:
        """The record of this ABN (11 digits), or None when the ABR has none. Free."""
        ...

    async def search_names(self, name: str) -> list[NameHit]:
        """The names on the register like `name`, best first. Free."""
        ...

    async def aclose(self) -> None: ...


# --- What the ABR sends ---------------------------------------------------------------------


def _text(value: Any, limit: int = NAME_MAX_CHARS) -> str:
    if not isinstance(value, str):
        return ""
    return " ".join(value.split())[:limit]


def _day(value: Any) -> date | None:
    """A day written 2009-11-02 (or longer, like 2009-11-02T00:00:00). The ABR's empty day,
    0001-01-01, is none."""
    if not isinstance(value, str):
        return None
    try:
        day = date.fromisoformat(value.strip()[:10])
    except ValueError:
        return None
    return day if day >= EARLIEST_DAY else None


def _state(value: Any) -> str | None:
    code = _text(value).upper()
    return code if code in CODES else None


class _Answer(BaseModel):
    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    message: str = Field("", alias="Message")

    @field_validator("message", mode="before")
    @classmethod
    def _plain(cls, value: Any) -> str:
        return _text(value, 500)


class _Record(_Answer):
    abn: str = Field("", alias="Abn")
    status: str = Field("", alias="AbnStatus")
    status_from: date | None = Field(None, alias="AbnStatusEffectiveFrom")
    name: str = Field("", alias="EntityName")
    entity_type: str = Field("", alias="EntityTypeName")
    state: str | None = Field(None, alias="AddressState")

    @field_validator("abn", mode="before")
    @classmethod
    def _number(cls, value: Any) -> str:
        return abn_digits(value) if isinstance(value, str) else ""

    @field_validator("status", "name", "entity_type", mode="before")
    @classmethod
    def _words(cls, value: Any) -> str:
        return _text(value)

    @field_validator("status_from", mode="before")
    @classmethod
    def _since(cls, value: Any) -> date | None:
        return _day(value)

    @field_validator("state", mode="before")
    @classmethod
    def _code(cls, value: Any) -> str | None:
        return _state(value)


class _Name(BaseModel):
    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    abn: str = Field(alias="Abn")
    name: str = Field(alias="Name")
    state: str | None = Field(None, alias="State")
    current: bool = Field(True, alias="IsCurrent")

    @field_validator("abn", mode="before")
    @classmethod
    def _number(cls, value: Any) -> Any:
        return abn_digits(value) if isinstance(value, str) else value

    @field_validator("name", mode="before")
    @classmethod
    def _words(cls, value: Any) -> Any:
        return _text(value) if isinstance(value, str) else value

    @field_validator("state", mode="before")
    @classmethod
    def _code(cls, value: Any) -> str | None:
        return _state(value)

    @field_validator("current", mode="before")
    @classmethod
    def _flag(cls, value: Any) -> bool:
        return value if isinstance(value, bool) else True


def _unreadable(detail: str) -> AbnLookupError:
    return AbnLookupError("ABN Lookup sent an answer we couldn't read", detail)


def _is_refused(message: str) -> bool:
    folded = message.casefold()
    return any(word in folded for word in REFUSED_WORDS)


def _refused() -> AbnLookupRefused:
    return AbnLookupRefused(
        "ABN Lookup refused the key", "An admin needs to check the ABN Lookup key."
    )


def _json_of(text: str) -> dict[str, Any]:
    """The JSON object inside the JSONP wrapper, `callback({...})`, or a plain JSON object."""
    body = text.strip()
    if not body.startswith("{"):
        start, end = body.find("("), body.rfind(")")
        if start < 0 or end <= start:
            raise _unreadable("It wasn't the JSON its documentation describes.")
        body = body[start + 1 : end]
    try:
        data = json.loads(body)
    except ValueError:
        raise _unreadable("It wasn't the JSON its documentation describes.") from None
    if not isinstance(data, dict):
        raise _unreadable("It wasn't a JSON object.")
    return data


def _record_of(data: dict[str, Any], asked: str) -> AbnRecord | None:
    try:
        found = _Record.model_validate(data)
    except ValidationError:
        raise _unreadable("It didn't have the shape its documentation describes.") from None
    if _is_refused(found.message):
        raise _refused()
    if not found.abn:
        return None  # no record for this ABN: the ABR says so in its message
    if found.abn != asked:
        return None  # another ABN's record is not this one's
    status = STATUSES.get(found.status.casefold())
    if status is None or not found.name:
        raise _unreadable("The record had no status or no name.")
    return AbnRecord(
        abn=found.abn,
        name=found.name,
        status=status,
        status_since=found.status_from,
        entity_type=found.entity_type or None,
        state=found.state,
    )


def _hits_of(data: dict[str, Any]) -> list[NameHit]:
    if _is_refused(_text(data.get("Message"), 500)):
        raise _refused()
    names = data.get("Names")
    hits: list[NameHit] = []
    for item in names if isinstance(names, list) else []:
        if not isinstance(item, dict):
            continue
        try:
            hit = _Name.model_validate(item)
        except ValidationError:
            continue  # one odd name is skipped, not an error
        if valid_abn(hit.abn) and hit.name:
            hits.append(NameHit(hit.abn, hit.name, hit.state, hit.current))
    return hits


# --- The client -------------------------------------------------------------------------------


class HttpAbnLookup:
    """The real ABN Lookup, over HTTPS. `client` and `pause` are for tests."""

    def __init__(
        self,
        guid: str,
        *,
        timeout: float = TIMEOUT_SECONDS,
        client: httpx2.AsyncClient | None = None,
        pause: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self._guid = guid
        self._client = client or httpx2.AsyncClient(timeout=httpx2.Timeout(timeout))
        self._owns_client = client is None
        self._pause = pause

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(self, *exc: object) -> None:
        await self.aclose()

    async def aclose(self) -> None:
        if self._owns_client:
            await self._client.aclose()

    async def abn_record(self, abn: str) -> AbnRecord | None:
        asked = abn_digits(abn)
        if not valid_abn(asked):
            return None  # never asked about: the checksum says it isn't an ABN
        data = await self._get("record", RECORD_PATH, {"abn": asked})
        return _record_of(data, asked)

    async def search_names(self, name: str) -> list[NameHit]:
        words = _text(name)
        if not words:
            return []
        data = await self._get("names", NAMES_PATH, {"name": words, "maxResults": str(MAX_NAMES)})
        return _hits_of(data)

    async def _get(self, call: str, path: str, params: dict[str, str]) -> dict[str, Any]:
        """One request, its answer as a JSON object. A 429 or a server error is asked once more
        (a read: safe to repeat). Its log line says the call, the status and the time, never the
        address, the ABN, the name or the GUID."""
        query = {**params, "callback": CALLBACK, "guid": self._guid}
        for attempt in range(MAX_TRIES):
            started = time.monotonic()
            try:
                response = await self._client.get(f"{BASE_URL}{path}", params=query)
            except httpx2.TimeoutException:
                log.info("abn_lookup_call", extra={"call": call, "status": "timeout"})
                raise AbnLookupError(
                    "ABN Lookup took too long", "It didn't answer in time."
                ) from None
            except httpx2.HTTPError:
                log.info("abn_lookup_call", extra={"call": call, "status": "unreachable"})
                raise AbnLookupError(
                    "ABN Lookup can't be reached", "The connection to the ABR didn't work."
                ) from None
            ms = round((time.monotonic() - started) * 1000)
            log.info(
                "abn_lookup_call", extra={"call": call, "status": response.status_code, "ms": ms}
            )
            if response.status_code in RETRY_STATUSES and attempt < MAX_TRIES - 1:
                await self._pause(RETRY_WAIT_SECONDS)
                continue
            if response.status_code != 200:
                raise AbnLookupError(
                    "ABN Lookup had a problem", f"It answered with error {response.status_code}."
                )
            return _json_of(response.text)
        raise AbnLookupError("ABN Lookup had a problem", "It didn't answer.")  # never reached


def get_abn_lookup(settings: Settings | None = None) -> HttpAbnLookup | None:
    """A client for the GUID in settings, or None when there is none: then nothing is asked. The
    caller closes it (`aclose`)."""
    settings = settings or get_settings()
    secret = settings.abn_lookup_guid
    guid = secret.get_secret_value().strip() if secret is not None else ""
    if not guid:
        return None
    return HttpAbnLookup(guid)
