"""A fake ABN Lookup (PLAN-V34 T6-2): saved answers, no network, and a record of every call.

Every name and number here is made up. Each ABN passes the ABR's checksum (`make_abn`), so the
rule treats it as a real one, but nothing here is ever sent anywhere.
"""

import asyncio
from dataclasses import dataclass, field
from datetime import date

from core.abn.client import AbnLookupError, AbnRecord, NameHit
from core.abn.numbers import valid_abn


def make_abn(body: str) -> str:
    """An ABN with these 9 digits after its check digits: the first two digits that pass the
    checksum. Made up for tests."""
    assert len(body) == 9 and body.isdigit()
    for check in range(10, 100):
        digits = f"{check}{body}"
        if valid_abn(digits):
            return digits
    raise AssertionError(f"no check digits fit {body}")  # every 9 digits have some


NORTHWIND_ABN = make_abn("824753550")
OTHER_ABN = make_abn("111222333")
OLD_ABN = make_abn("444555666")
TWIN_ABN = make_abn("777888999")

NORTHWIND_RECORD = AbnRecord(
    abn=NORTHWIND_ABN,
    name="NORTHWIND PARTNERS PTY LTD",
    status="active",
    status_since=date(2009, 11, 2),
    entity_type="Australian Private Company",
    state="VIC",
)


@dataclass
class FakeAbnLookup:
    """Answers from `records` (by ABN) and `names` (every name on the fake register: a search
    gives each one whose words are all in the name asked, like the ABR's own fuzzy search).
    `error` makes every call raise it; `delay_seconds` makes each call wait first. `calls` holds
    each call, like ("record", "51824753550") or ("names", "Northwind Partners")."""

    records: dict[str, AbnRecord] = field(default_factory=dict)
    names: list[NameHit] = field(default_factory=list)
    error: AbnLookupError | None = None
    delay_seconds: float = 0
    calls: list[tuple[str, str]] = field(default_factory=list)
    closed: bool = False

    async def abn_record(self, abn: str) -> AbnRecord | None:
        self.calls.append(("record", abn))
        await self._wait()
        return self.records.get(abn)

    async def search_names(self, name: str) -> list[NameHit]:
        self.calls.append(("names", name))
        await self._wait()
        asked = set(name.casefold().split())
        return [hit for hit in self.names if set(hit.name.casefold().split()) & asked]

    async def aclose(self) -> None:
        self.closed = True

    async def _wait(self) -> None:
        if self.delay_seconds:
            await asyncio.sleep(self.delay_seconds)
        if self.error is not None:
            raise self.error


def northwind_register() -> FakeAbnLookup:
    """A register with Northwind Partners Pty Ltd in Victoria, active since 2 Nov 2009, and a
    company of another name in Victoria."""
    return FakeAbnLookup(
        records={
            NORTHWIND_ABN: NORTHWIND_RECORD,
            OTHER_ABN: AbnRecord(
                abn=OTHER_ABN,
                name="NORTHWIND LOGISTICS PTY LTD",
                status="active",
                status_since=date(2015, 3, 1),
                entity_type="Australian Private Company",
                state="VIC",
            ),
        },
        names=[
            NameHit(NORTHWIND_ABN, "NORTHWIND PARTNERS PTY LTD", "VIC", True),
            NameHit(OTHER_ABN, "NORTHWIND LOGISTICS PTY LTD", "VIC", True),
        ],
    )
