"""What changed at a company we follow, in `core.coresignal_changes` (PLAN-V30 T2-3 and T2-5): the
one place every "Jump on this now" comes from.

A row is one change at one company: a Core Signal change alert as it came (`alerts`, T2-5), or the
monthly tracking's comparison of a new read with the company's last snapshot that found a big
move (`tracking`, T2-3). Both work out their big moves with the same rules (core/coresignal/
moves.py) and keep them in `moves`, so My accounts, Today and the Overview read one list.

**Saving** (`save_change`): the company, the fields that changed, the numbers kept and the big
moves. A move the company already has (the same leader's title, office or round in the last
`SAME_MOVE_DAYS`, or any headcount jump in the last `MOVE_DAYS`) isn't saved again, so an alert
and the next month's tracking never make "Jump on this now" twice for one move. A tracking
comparison left with no new move saves nothing; an alert is always saved, as the event it was.

**Reading** is free and asks Core Signal nothing:
- `recent_moves(session, since)`: the newest big moves of every company (one query, newest
  first), with no check of who may see them. Each says the company's HubSpot id, or the project
  whose tick opens it.
- `moves_for_person(...)`: Today's and the Overview's "Needs you today" (`apps/dashboards`): the
  big moves of my HubSpot companies (I own the company, or an active deal on it; with
  `everyone`, every HubSpot company's, for the Overview's whole team and while sign-in is off)
  and, with a project's tick, that project's companies.
- `moves_for_companies(...)`: My accounts': each HubSpot company's moves, by its id or its
  website's domain.

A move stays "Jump on this now" for `MOVE_DAYS` (31, TBC with Levi, L5): long enough for a monthly
read and the monthly My accounts scan to meet. Company numbers and job titles only: never a
person's name, an email address or a phone number.
"""

from collections.abc import Collection, Iterable, Sequence
from datetime import datetime, timedelta
from typing import Any, Final, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import ColumnElement, Select, literal_column, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.elements import ColumnClause

from core.coresignal.models import CoreSignalChange
from core.coresignal.moves import MOVE_DAYS, Move, MoveKind
from core.hubspot.deals import active_deals
from core.hubspot.models import HubSpotCompany, HubSpotDeal

ChangeSource = Literal["alerts", "tracking"]

SAME_MOVE_DAYS: Final = 365  # the same leader, office or round within this is one move
NOTE_CHARS: Final = 300
NAME_CHARS: Final = 200
LINK_CHARS: Final = 200
MOST_ROWS: Final = 500  # the most rows one read gives
BATCH: Final = 500  # the most ids or domains one query asks for
# A row with a big move, written as the partial index's own condition so the index is used.
_NO_MOVES: Final[ColumnClause[Any]] = literal_column("'[]'::jsonb")

# The Core Signal field each kind of move is about, for `changed` on a tracking row, so a tracking
# row and an alert say what changed in the same words.
FIELD_OF: Final[dict[MoveKind, str]] = {
    "headcount_jump": "employees_count",
    "new_leader": "key_executive_arrivals",
    "new_office": "company_locations_full",
    "capital_raise": "funding_rounds",
}


class ChangeCompany(BaseModel):
    """The company a change is about: its website's domain, its HubSpot id when it is a HubSpot
    company, else the project whose tick opens it (with its name and page)."""

    model_config = ConfigDict(frozen=True)

    domain: str | None
    hubspot_id: str | None = None
    app: str | None = None
    name: str | None = None
    link: str | None = None


class MovesFound(BaseModel):
    """One saved change with its big moves, as the screens read it."""

    model_config = ConfigDict(frozen=True)

    id: int
    found_at: datetime = Field(description="When the change came or the tracking read it")
    source: ChangeSource
    domain: str | None = Field(description="The company's website, like northwind.com.au")
    hubspot_id: str | None = Field(description="The HubSpot company it is, if it is one")
    app: str | None = Field(
        description="The project whose tick opens it when it isn't a HubSpot company"
    )
    name: str | None = Field(description="The company's name, as its project or our copy has it")
    link: str | None = Field(description="Its page, like /leads/<id>, when it has one")
    moves: list[Move] = Field(description="Its big moves, the most telling first")

    @property
    def headline(self) -> str:
        """The first move's words, like "Jump on this now: a new COO"."""
        return self.moves[0].words if self.moves else ""


# --- Saving ---------------------------------------------------------------------------------------


def same_move_key(move: Move) -> tuple[str, str] | None:
    """What makes two moves the same move: a leader's title, an office's place, a round's day and
    kind. None for a headcount jump, which is told apart by time only."""
    if move.kind == "new_leader":
        return move.kind, (move.title or move.role or "").casefold()
    if move.kind == "new_office":
        return move.kind, (move.place or "").casefold()
    if move.kind == "capital_raise":
        day = move.on.isoformat() if move.on is not None else ""
        return move.kind, f"{day}|{(move.round_kind or '').casefold()}"
    return None


def _company_filter(company: ChangeCompany) -> Any:
    """The rows about this company: by its website, or by its HubSpot id."""
    parts = []
    if company.domain:
        parts.append(CoreSignalChange.domain == company.domain)
    if company.hubspot_id:
        parts.append(CoreSignalChange.hubspot_company_id == company.hubspot_id)
    return or_(*parts) if parts else None


def _read_moves(saved: object) -> list[Move]:
    """A row's moves as the code reads them. A saved move that no longer fits is skipped."""
    found: list[Move] = []
    for item in saved if isinstance(saved, list) else []:
        try:
            found.append(Move.model_validate(item))
        except ValidationError:
            continue
    return found


async def _known_moves(
    session: AsyncSession, company: ChangeCompany, at: datetime
) -> list[tuple[datetime, Move]]:
    """The company's saved moves from the last SAME_MOVE_DAYS, with when each was found."""
    where = _company_filter(company)
    if where is None:
        return []
    rows = await session.execute(
        select(CoreSignalChange.received_at, CoreSignalChange.moves)
        .where(where, CoreSignalChange.received_at >= at - timedelta(days=SAME_MOVE_DAYS))
        .where(CoreSignalChange.moves != _NO_MOVES)
        .order_by(CoreSignalChange.received_at.desc())
        .limit(MOST_ROWS)
    )
    return [(row.received_at, move) for row in rows for move in _read_moves(row.moves)]


def fresh_moves(
    moves: Sequence[Move], known: Sequence[tuple[datetime, Move]], at: datetime
) -> list[Move]:
    """The moves not saved before for this company (see the module text)."""
    keys = {key for _, move in known if (key := same_move_key(move)) is not None}
    jumped = any(
        move.kind == "headcount_jump" and found >= at - timedelta(days=MOVE_DAYS)
        for found, move in known
    )
    fresh: list[Move] = []
    for move in moves:
        key = same_move_key(move)
        if key is None and jumped:
            continue
        if key is not None and key in keys:
            continue
        fresh.append(move)
    return fresh


def _cut(text: str | None, limit: int) -> str | None:
    if not text:
        return None
    return " ".join(text.split())[:limit] or None


class Saved(BaseModel):
    """A saved change: its row's id and the big moves it kept (those not saved before)."""

    model_config = ConfigDict(frozen=True)

    id: int
    moves: list[Move]


async def save_change(
    session: AsyncSession,
    *,
    source: ChangeSource,
    at: datetime,
    company: ChangeCompany,
    moves: Sequence[Move],
    coresignal_id: int | None = None,
    changed: Iterable[str] = (),
    numbers: dict[str, Any] | None = None,
) -> Saved | None:
    """Saves one change and its new big moves. A tracking comparison whose moves were all saved
    before saves nothing (None). The caller commits."""
    new = fresh_moves(moves, await _known_moves(session, company, at), at) if moves else []
    if source == "tracking" and not new:
        return None
    fields = list(dict.fromkeys([*changed, *(FIELD_OF[move.kind] for move in new)]))
    row = CoreSignalChange(
        received_at=at,
        source=source,
        coresignal_id=coresignal_id,
        domain=company.domain,
        hubspot_company_id=company.hubspot_id,
        app=company.app,
        name=_cut(company.name, NAME_CHARS),
        link=_cut(company.link, LINK_CHARS),
        changed=fields,
        numbers=numbers or {},
        moves=[move.model_dump(mode="json") for move in new],
        note=_cut(new[0].words, NOTE_CHARS) if new else None,
        handled_at=at,
    )
    session.add(row)
    await session.flush()
    return Saved(id=row.id, moves=new)


# --- Reading (free) -------------------------------------------------------------------------------


def _found(row: CoreSignalChange) -> MovesFound | None:
    moves = _read_moves(row.moves)
    if not moves:
        return None
    return MovesFound(
        id=row.id,
        found_at=row.received_at,
        source="tracking" if row.source == "tracking" else "alerts",
        domain=row.domain,
        hubspot_id=row.hubspot_company_id,
        app=row.app,
        name=row.name,
        link=row.link,
        moves=moves,
    )


def _with_moves(since: datetime) -> Select[CoreSignalChange]:
    return select(CoreSignalChange).where(
        CoreSignalChange.moves != _NO_MOVES, CoreSignalChange.received_at >= since
    )


async def _listed(session: AsyncSession, query: Select[CoreSignalChange]) -> list[MovesFound]:
    rows = await session.scalars(query)
    return [found for row in rows if (found := _found(row)) is not None]


async def recent_moves(
    session: AsyncSession, since: datetime, *, limit: int = 50
) -> list[MovesFound]:
    """Every company's big moves found since `since`, newest first, at most `limit` (the
    Overview's "Needs you today"). One query on a partial index; free."""
    query = _with_moves(since).order_by(
        CoreSignalChange.received_at.desc(), CoreSignalChange.id.desc()
    )
    return await _listed(session, query.limit(max(1, min(limit, MOST_ROWS))))


async def moves_for_person(
    session: AsyncSession,
    *,
    owner_id: str | None,
    apps: Collection[str],
    since: datetime,
    everyone: bool = False,
    limit: int = 10,
) -> list[MovesFound]:
    """Today's big moves, newest first: of the HubSpot companies `owner_id` owns or has an active
    deal on (`everyone`, with sign-in off: of every HubSpot company), and of the companies of the
    projects in `apps` (those whose ticks the person has) that aren't HubSpot companies."""
    parts: list[ColumnElement[bool]] = []
    if everyone:
        parts.append(CoreSignalChange.hubspot_company_id.is_not(None))
    elif owner_id:
        owned = select(HubSpotCompany.hubspot_id).where(HubSpotCompany.owner_id == owner_id)
        deals = (
            active_deals()
            .where(HubSpotDeal.owner_id == owner_id)
            .with_only_columns(HubSpotDeal.hubspot_company_id)
        )
        parts.append(CoreSignalChange.hubspot_company_id.in_(owned))
        parts.append(CoreSignalChange.hubspot_company_id.in_(deals))
    if apps:
        parts.append(
            CoreSignalChange.hubspot_company_id.is_(None) & CoreSignalChange.app.in_(sorted(apps))
        )
    if not parts:
        return []
    query = (
        _with_moves(since)
        .where(or_(*parts))
        .order_by(CoreSignalChange.received_at.desc(), CoreSignalChange.id.desc())
    )
    return await _listed(session, query.limit(max(1, min(limit, MOST_ROWS))))


async def moves_for_companies(
    session: AsyncSession, companies: Sequence[tuple[str, str | None]], since: datetime
) -> dict[str, list[MovesFound]]:
    """Each HubSpot company's big moves found since `since`, newest first, keyed by its HubSpot
    id. `companies` is (HubSpot id, domain) pairs: a change saved by the company's website before
    it was known to be in HubSpot is found too. A few queries for any number of companies."""
    by_domain: dict[str, list[str]] = {}
    for hubspot_id, domain in companies:
        if domain:
            by_domain.setdefault(domain, []).append(hubspot_id)
    ids = sorted({hubspot_id for hubspot_id, _ in companies})
    domains = sorted(by_domain)
    found: dict[str, dict[int, MovesFound]] = {}

    def keep(hubspot_id: str, item: MovesFound) -> None:
        found.setdefault(hubspot_id, {})[item.id] = item

    for start in range(0, len(ids), BATCH):
        chunk = ids[start : start + BATCH]
        query = _with_moves(since).where(CoreSignalChange.hubspot_company_id.in_(chunk))
        for item in await _listed(session, query):
            if item.hubspot_id is not None:
                keep(item.hubspot_id, item)
    for start in range(0, len(domains), BATCH):
        chunk = domains[start : start + BATCH]
        query = _with_moves(since).where(CoreSignalChange.domain.in_(chunk))
        for item in await _listed(session, query):
            for hubspot_id in by_domain.get(item.domain or "", []):
                if item.hubspot_id in (None, hubspot_id):
                    keep(hubspot_id, item)
    return {
        hubspot_id: sorted(items.values(), key=lambda item: item.found_at, reverse=True)
        for hubspot_id, items in found.items()
    }
