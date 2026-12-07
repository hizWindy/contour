"""Loading a card statement (PLAN-V35 T3-2, choices 20, 21 and 25). No Claude here.

- **The file** is the bank's CSV: 5 MB and 5,000 rows at most (`card_csv.py`). It is read, its
  lines are kept, and the file itself is thrown away (choice 21).
- **Which column is which** (`columns`): the date, the description, the amount and, if there is
  one, the card holder. The first time a bank's header is seen the person picks them; the column
  names are guessed to start with, and a file with no names is guessed from what its columns
  hold. The choice is remembered by the header (`finance.column_maps`), so next month's file loads
  in one step.
- **Spends above or below zero** (`spends_are`): banks differ. It is guessed from what most rows
  are (a card statement is mostly spends), shown in the preview, and remembered with the columns.
  A line is kept with **a spend above zero and a refund below**, whatever the file wrote.
- **Card numbers are never kept**: every cell that is kept or shown goes through `mask_cards`,
  so a card number is its last 4 digits. The card holder is those 4 digits, or a name.
- **A preview first** (`preview_of`), then the load (`load`). Both read the file the same way.
- **The same line never loads twice.** A line's key is its day, amount and description, and
  which one it is among its twins in the file: two A$5.00 coffees at the same shop on the same
  day are two lines, and both load once. Loading the same file again loads nothing and says so.
- **A row that can't be read** is listed with its number and why, and the rest load: no date or
  one that isn't a date, a day after today (Melbourne), a day before the year 2000, a day more
  than 2 years (24 months) from the statement's month (a wrong year; the edge is **TBC**), no
  description, an amount that isn't dollars and cents, an amount of zero, or one past A$1
  million.
- **The month** is the one the person gives, else the month most of the new lines are in. A
  statement's lines may spill into the next month: they stay with their statement. A month
  that hasn't started in Melbourne is refused (422 `month_not_started`): Reporting follows
  the newest month, so "January 2031" would take it over.
- **The due day** is the 5th working day of the month after (a setting; `core/working_days.py`).

Every function that changes something commits its own work.
"""

import asyncio
import hashlib
import json
import uuid
from collections import Counter
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Final, get_args

from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance import account_store, claim_store, line_store, statement_store
from apps.finance.card_csv import (
    ACCOUNTS_MAX_BYTES,
    STATEMENT_MAX_BYTES,
    STATEMENT_ROWS_MAX,
    CsvError,
    Sheet,
    mask_cards,
    merchant_key,
    parse_cents,
    parse_day,
    read_sheet,
)
from apps.finance.card_schemas import (
    CardColumn,
    CardCountsOut,
    CardFileProblem,
    CardFormOut,
    CardLoadOut,
    CardMonthOut,
    CardMonthsOut,
    CardPreviewLine,
    CardSpendSign,
    CardStatementOut,
    CardStatementPreviewOut,
    CardStatementsOut,
    CardSuggestOut,
)
from apps.finance.schemas import PersonRef, to_dollars
from apps.finance.statement_store import Stats
from apps.finance.tables import (
    CARD_CENTS_MAX,
    LIMITS,
    RECEIPT_MAX_BYTES,
    RECEIPT_TYPES,
    CardStatement,
)
from core.api.errors import Problem
from core.claim_flags import melbourne_day
from core.config import Settings
from core.working_days import month_start, statement_due, statement_opens

FIELDS: Final[tuple[CardColumn, ...]] = get_args(CardColumn)
NEEDED: Final[tuple[CardColumn, ...]] = ("date", "description", "amount")
PROBLEMS_SHOWN: Final = 200
SAMPLE_ROWS: Final = 20
RAW_ROWS: Final = 5
GUESS_ROWS: Final = 30  # how many rows a guess looks at
MONTHS_SHOWN: Final = 24
MONTH_NAMES: Final = (
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
)
GONE: Final = "Someone who has left"

# The column names each field is guessed from, the likeliest first: the whole name, then a name
# that holds one of these.
GUESSES: Final[dict[CardColumn, tuple[str, ...]]] = {
    "date": ("date", "transaction date", "trans date", "posted date", "posting date"),
    "description": (
        "description",
        "narrative",
        "details",
        "transaction details",
        "merchant",
        "particulars",
        "memo",
    ),
    "amount": ("amount", "transaction amount", "value", "debit"),
    "card_holder": ("card holder", "cardholder", "card member", "card number", "card", "employee"),
}
FIELD_WORDS: Final[dict[CardColumn, str]] = {
    "date": "the date",
    "description": "the description",
    "amount": "the amount",
    "card_holder": "the card holder",
}

BAD_FILE_TITLE: Final = "This file can't be read"
TOO_BIG_TITLE: Final = "The file is too large"
TOO_BIG_DETAIL: Final = "A card statement can be up to 5 MB. Split it and load each part."
NO_LINES: Final = "The file has its column names and no lines under them."
COLUMNS_TITLE: Final = "Say which column is which"
NOTHING_NEW_TITLE: Final = "Nothing new to load"
NOTHING_NEW: Final = "Every line of this file is loaded already."
NOTHING_READABLE: Final = "No line of this file can be read. Check which column is which."
NOT_FOUND_TITLE: Final = "Statement not found"
NOT_FOUND: Final = "That card statement isn't there any more."
EXPORTED_TITLE: Final = "This statement can't be deleted"
EXPORTED: Final = "Some of its lines were exported. Undo the export first."
PICK_COLUMNS: Final = "Pick a column of the file for the date, the description and the amount."
MONTH_TITLE: Final = "That month hasn't started"
FIRST_YEAR: Final = 2000  # a statement's month is 20xx (`MONTH_PATTERN`); so are its lines
FAR_MONTHS: Final = 24  # a line this many months from its statement's month still loads (TBC)
STUCK_NOTE: Final = (
    "Contour restarted while AI was suggesting codes. Code the lines by hand, or ask again."
)

# Says whether a statement's suggestions are marked running with nothing behind them
# (`coding.is_stuck`): the page then shows them as stopped, and they can be asked for again.
type Stuck = Callable[[CardStatement], bool]


def never_stuck(statement: CardStatement) -> bool:
    return False


@dataclass(frozen=True)
class Actor:
    """Who is doing it. `user_id` is None while sign-in is off. `can_code`: they may change
    things (the tick, and not a Viewer)."""

    user_id: uuid.UUID | None
    can_code: bool = True


@dataclass(frozen=True)
class ParsedLine:
    """A row as a card line. The amount is a spend above zero, a refund below."""

    row: int
    spent_on: date
    description: str
    amount_cents: int
    card_holder: str | None
    merchant_key: str
    line_key: str


@dataclass(frozen=True)
class Read:
    """A file read against what is loaded already."""

    sheet: Sheet
    columns: dict[CardColumn, str]
    remembered: bool
    spends_are: CardSpendSign
    new: list[ParsedLine]
    already: list[ParsedLine]
    problems: list[CardFileProblem]

    @property
    def needs_columns(self) -> bool:
        return any(field not in self.columns for field in NEEDED)


# --- The plain refusals --------------------------------------------------------------------------


def bad_file(words: str) -> Problem:
    return Problem(422, BAD_FILE_TITLE, words, code="csv_unreadable")


def too_big() -> Problem:
    return Problem(413, TOO_BIG_TITLE, TOO_BIG_DETAIL, code="csv_too_large")


def bad_columns(words: str) -> Problem:
    return Problem(422, COLUMNS_TITLE, words, code="csv_columns")


def not_found() -> Problem:
    return Problem(404, NOT_FOUND_TITLE, NOT_FOUND, code="statement_not_found")


def month_not_started(this_month: date) -> Problem:
    words = (
        f"A statement's month can't be after this month, {month_label(this_month)}. Pick this "
        "month or an earlier one."
    )
    return Problem(
        422,
        MONTH_TITLE,
        words,
        code="month_not_started",
        errors=[{"field": "body.month", "message": words}],
    )


# --- Reading the file (pure) ---------------------------------------------------------------------


def month_label(month: date) -> str:
    """November 2026."""
    return f"{MONTH_NAMES[month.month - 1]} {month.year}"


def month_of(text: str) -> date:
    """ "2026-11" as the month's first day. The route has checked its shape."""
    year, month = text.split("-")
    return date(int(year), int(month), 1)


def statement_month(text: str | None, now: datetime) -> date | None:
    """The month a person gives a statement they load, or None when they give none. 422
    `month_not_started` for a month after this one in Melbourne."""
    if not text:
        return None
    month = month_of(text)
    this_month = month_start(melbourne_day(now))
    if month > this_month:
        raise month_not_started(this_month)
    return month


def day_words(day: date) -> str:
    """03/11/2026, for any year (a year under 1000 keeps its four digits)."""
    return f"{day.day:02d}/{day.month:02d}/{day.year:04d}"


def months_apart(day: date, month: date) -> int:
    """How many months the day's month is from this month."""
    return abs((day.year - month.year) * 12 + day.month - month.month)


def line_key(spent_on: date, amount_cents: int, description: str, twin: int) -> str:
    """What makes a line the same line: its day, its amount, its description (whatever its case
    or spacing), and which one it is among its twins in a file (0 for the first)."""
    words = " ".join(description.lower().split())
    text = f"{spent_on.isoformat()}|{amount_cents}|{words}|{twin}"
    return hashlib.sha256(text.encode()).hexdigest()


def _column_cells(sheet: Sheet, place: int) -> list[str]:
    cells = [row[place] if place < len(row) else "" for _, row in sheet.rows[:GUESS_ROWS]]
    return [cell for cell in cells if cell]


def _mostly(cells: Sequence[str], reads: bool) -> bool:
    """Most of a column's cells read as a day (or as money): at least 8 in 10."""
    if not cells:
        return False
    hits = sum(1 for cell in cells if (parse_day(cell) if reads else parse_cents(cell)) is not None)
    return hits * 10 >= len(cells) * 8


def _guess_by_content(sheet: Sheet) -> dict[CardColumn, str]:
    """A file with no column names: the first column of days is the date, the column of money
    with the most decimal points is the amount, and the longest text left is the description."""
    columns = {place: _column_cells(sheet, place) for place in range(len(sheet.header))}
    found: dict[CardColumn, str] = {}
    days = next((place for place, cells in columns.items() if _mostly(cells, True)), None)
    if days is not None:
        found["date"] = sheet.header[days]
    money = [place for place, cells in columns.items() if place != days and _mostly(cells, False)]
    amount = max(money, key=lambda place: sum("." in cell for cell in columns[place]), default=None)
    if amount is not None:
        found["amount"] = sheet.header[amount]
    words = [place for place in columns if place not in (days, amount) and columns[place]]
    longest = max(
        words,
        key=lambda place: sum(len(cell) for cell in columns[place]) / len(columns[place]),
        default=None,
    )
    if longest is not None:
        found["description"] = sheet.header[longest]
    return found


def guess_columns(sheet: Sheet) -> dict[CardColumn, str]:
    """Which column is which, from the column names (or from what the columns hold when the
    file has no names). Each column is used once."""
    if not sheet.has_header:
        return _guess_by_content(sheet)
    left = list(sheet.header)
    found: dict[CardColumn, str] = {}
    for exact in (True, False):
        for field in FIELDS:
            if field in found:
                continue
            for words in GUESSES[field]:
                match = next(
                    (
                        name
                        for name in left
                        if (name.lower() == words if exact else words in name.lower())
                    ),
                    None,
                )
                if match is not None:
                    found[field] = match
                    left.remove(match)
                    break
    return found


def check_columns(header: Sequence[str], columns: Mapping[str, str]) -> dict[CardColumn, str]:
    """The person's choice, checked against the file: every column named is in the header, and
    no column is used twice. `CsvError` in plain words otherwise."""
    names = {name.lower(): name for name in header}
    chosen: dict[CardColumn, str] = {}
    for field in FIELDS:
        wanted = " ".join(str(columns.get(field) or "").split())
        if not wanted:
            continue
        real = names.get(wanted.lower())
        if real is None:
            raise CsvError(
                f"The file has no column called '{mask_cards(wanted)[:60]}'. Pick one of its "
                "columns."
            )
        if real in chosen.values():
            raise CsvError(f"The column '{real}' is picked twice. Pick each column once.")
        chosen[field] = real
    return chosen


def guess_sign(sheet: Sheet, columns: Mapping[CardColumn, str]) -> CardSpendSign:
    """How this file writes a spend: a card statement is mostly spends, so the sign most rows
    have. Above zero when it can't tell."""
    name = columns.get("amount")
    if name is None or name not in sheet.header:
        return "positive"
    place = sheet.header.index(name)
    below = above = 0
    for _, row in sheet.rows:
        cents = parse_cents(row[place]) if place < len(row) else None
        if cents:
            below += cents < 0
            above += cents > 0
    return "negative" if below > above else "positive"


def parse_lines(
    sheet: Sheet, columns: Mapping[CardColumn, str], spends_are: CardSpendSign, today: date
) -> tuple[list[ParsedLine], list[CardFileProblem]]:
    """Every row as a card line, and the rows that can't be read with why."""
    places = {name: place for place, name in enumerate(sheet.header)}
    picked = {field: places[name] for field, name in columns.items() if name in places}
    lines: list[ParsedLine] = []
    problems: list[CardFileProblem] = []
    twins: Counter[tuple[date, int, str]] = Counter()

    def problem(number: int, reason: str) -> None:
        problems.append(CardFileProblem(row=number, reason=reason))

    for number, cells in sheet.rows:

        def cell(field: CardColumn, cells: tuple[str, ...] = cells) -> str:
            place = picked.get(field)
            return cells[place] if place is not None and place < len(cells) else ""

        day_text, amount_text = cell("date"), cell("amount")
        if not day_text:
            problem(number, "The row has no date.")
            continue
        spent_on = parse_day(day_text)
        if spent_on is None:
            problem(
                number, f"The date '{mask_cards(day_text)[:40]}' isn't a date, like 03/11/2026."
            )
            continue
        if spent_on > today:
            problem(number, f"The date {day_words(spent_on)} is after today.")
            continue
        if spent_on.year < FIRST_YEAR:
            problem(
                number,
                f"The date {day_words(spent_on)} is before the year {FIRST_YEAR}. Check its year.",
            )
            continue
        description = mask_cards(cell("description"))[: LIMITS["line.description"]].strip()
        if not description:
            problem(number, "The row has no description.")
            continue
        written = parse_cents(amount_text)
        if written is None:
            shown = mask_cards(amount_text)[:40]
            problem(number, f"The amount '{shown}' isn't dollars and cents, like 27.40.")
            continue
        if written == 0:
            problem(number, "The amount is 0.")
            continue
        if abs(written) > CARD_CENTS_MAX:
            problem(number, "The amount is more than A$1 million.")
            continue
        amount = written if spends_are == "positive" else -written
        holder = mask_cards(cell("card_holder"))[: LIMITS["line.card_holder"]].strip() or None
        same = (spent_on, amount, " ".join(description.lower().split()))
        lines.append(
            ParsedLine(
                row=number,
                spent_on=spent_on,
                description=description,
                amount_cents=amount,
                card_holder=holder,
                merchant_key=merchant_key(description),
                line_key=line_key(spent_on, amount, description, twins[same]),
            )
        )
        twins[same] += 1
    return lines, problems


def read_file(data: bytes) -> Sheet:
    """The file's bytes as a sheet (pure: run it in a thread). `CsvError` in plain words."""
    sheet = read_sheet(data, rows_max=STATEMENT_ROWS_MAX)
    if not sheet.rows:
        raise CsvError(NO_LINES)
    return sheet


async def sheet_of(data: bytes) -> Sheet:
    """The uploaded file as a sheet, or the plain refusal."""
    try:
        return await asyncio.to_thread(read_file, data)
    except CsvError as error:
        raise bad_file(str(error)) from error


# --- With the database ---------------------------------------------------------------------------


async def read(
    session: AsyncSession,
    sheet: Sheet,
    *,
    columns: Mapping[str, str] | None,
    spends_are: CardSpendSign | None,
    now: datetime,
    month: date | None = None,
) -> Read:
    """The file's rows sorted into new, loaded already and unreadable (see the module text).
    `month`: the month the person gave the statement, if they gave one."""
    remembered = False
    kept = await statement_store.column_map(session, sheet.header_hash)
    chosen: dict[CardColumn, str] = {}
    if columns is not None:
        try:
            chosen = check_columns(sheet.header, columns)
        except CsvError as error:
            raise bad_columns(str(error)) from error
    elif kept is not None:
        try:
            chosen = check_columns(sheet.header, kept.columns)
            remembered = all(field in chosen for field in NEEDED)
        except CsvError:  # a kept choice that no longer fits is dropped for a guess
            chosen = {}
    if not chosen:
        chosen = guess_columns(sheet)
    if spends_are is not None:
        sign: CardSpendSign = spends_are
    elif kept is not None and remembered:
        sign = "negative" if kept.spend_sign == "negative" else "positive"
    else:
        sign = guess_sign(sheet, chosen)
    found = Read(sheet, chosen, remembered, sign, [], [], [])
    if found.needs_columns:
        return found
    lines, problems = await asyncio.to_thread(parse_lines, sheet, chosen, sign, melbourne_day(now))
    known = await line_store.known_keys(session, [line.line_key for line in lines])
    for line in lines:
        (found.already if line.line_key in known else found.new).append(line)
    found.problems.extend(problems)
    # A new line dated years from the statement's month has a wrong year: listed, not loaded.
    picked = month or _month(found.new)
    far = [
        line for line in found.new if picked and months_apart(line.spent_on, picked) > FAR_MONTHS
    ]
    if far and picked:
        found.new[:] = [line for line in found.new if line not in far]
        found.problems.extend(
            CardFileProblem(
                row=line.row,
                reason=(
                    f"The date {day_words(line.spent_on)} is more than 2 years from "
                    f"{month_label(picked)}. Check its year."
                ),
            )
            for line in far
        )
        found.problems.sort(key=lambda problem: problem.row)
    return found


def _month(lines: Sequence[ParsedLine]) -> date | None:
    """The month most of these lines are in; the later one on a tie."""
    months = Counter(month_start(line.spent_on) for line in lines)
    if not months:
        return None
    return max(months, key=lambda month: (months[month], month))


def preview_of(found: Read, month: date | None) -> CardStatementPreviewOut:
    """What the file would load. Nothing is saved."""
    rows = sorted(
        [(line, False) for line in found.new] + [(line, True) for line in found.already],
        key=lambda pair: pair[0].row,
    )
    picked = month or _month(found.new)
    days = [line.spent_on for line in found.new]
    return CardStatementPreviewOut(
        header=list(found.sheet.header),
        has_header=found.sheet.has_header,
        columns=dict(found.columns),
        remembered=found.remembered,
        needs_columns=found.needs_columns,
        spends_are=found.spends_are,
        rows=len(found.sheet.rows),
        ready=len(found.new),
        already_loaded=len(found.already),
        problems=found.problems[:PROBLEMS_SHOWN],
        problems_total=len(found.problems),
        sample=[
            CardPreviewLine(
                row=line.row,
                spent_on=line.spent_on,
                description=line.description,
                amount=to_dollars(line.amount_cents),
                card_holder=line.card_holder,
                already_loaded=already,
            )
            for line, already in rows[:SAMPLE_ROWS]
        ],
        sample_raw=[
            [mask_cards(cell) for cell in cells] for _, cells in found.sheet.rows[:RAW_ROWS]
        ],
        month=picked,
        month_label=month_label(picked) if picked else None,
        first_day=min(days, default=None),
        last_day=max(days, default=None),
        total=to_dollars(sum(line.amount_cents for line in found.new)),
    )


def _suggest(statement: CardStatement, stuck: Stuck) -> CardSuggestOut:
    left_behind = stuck(statement)
    return CardSuggestOut(
        status="failed" if left_behind else statement.suggest_status or "none",
        note=STUCK_NOTE if left_behind else statement.suggest_note,
        started_at=statement.suggest_started_at,
        finished_at=statement.suggest_finished_at,
    )


def counts_of(stats: Stats) -> CardCountsOut:
    return CardCountsOut(to_code=stats.to_code, coded=stats.coded, exported=stats.exported)


def is_overdue(stats: Stats, due_on: date, today: date) -> bool:
    """Past its due day with lines still not exported."""
    return today > due_on and stats.lines > stats.exported


def statement_out(
    statement: CardStatement,
    stats: Stats,
    *,
    people: Mapping[uuid.UUID, str],
    actor: Actor,
    settings: Settings,
    now: datetime,
    stuck: Stuck = never_stuck,
) -> CardStatementOut:
    due_on = statement_due(statement.month, settings.card_export_working_day)
    loader = statement.loaded_by
    return CardStatementOut(
        id=statement.id,
        month=statement.month,
        month_label=month_label(statement.month),
        label=statement.label,
        line_count=statement.line_count,
        counts=counts_of(stats),
        missing_receipts=stats.missing_receipts,
        total=to_dollars(stats.total_cents),
        loaded_by=None if loader is None else PersonRef(id=loader, name=people.get(loader, GONE)),
        loaded_at=statement.loaded_at,
        exported_at=statement.exported_at,
        export_layout=statement.export_format,
        due_on=due_on,
        overdue=is_overdue(stats, due_on, melbourne_day(now)),
        done=stats.done,
        suggest=_suggest(statement, stuck),
        can_delete=actor.can_code and stats.exported == 0,
    )


async def one(
    session: AsyncSession,
    statement_id: uuid.UUID,
    *,
    actor: Actor,
    settings: Settings,
    now: datetime,
    stuck: Stuck = never_stuck,
) -> CardStatementOut:
    statement = await statement_store.get(session, statement_id)
    if statement is None:
        raise not_found()
    stats = (await statement_store.stats(session, [statement.id])).get(statement.id, Stats())
    people = await claim_store.names(session, [p for p in (statement.loaded_by,) if p])
    return statement_out(
        statement, stats, people=people, actor=actor, settings=settings, now=now, stuck=stuck
    )


async def listed(
    session: AsyncSession,
    *,
    month: date | None,
    limit: int,
    offset: int,
    actor: Actor,
    settings: Settings,
    now: datetime,
    stuck: Stuck = never_stuck,
) -> CardStatementsOut:
    items, total = await statement_store.page(session, month=month, limit=limit, offset=offset)
    stats = await statement_store.stats(session, [item.id for item in items])
    people = await claim_store.names(session, [item.loaded_by for item in items if item.loaded_by])
    return CardStatementsOut(
        items=[
            statement_out(
                item,
                stats.get(item.id, Stats()),
                people=people,
                actor=actor,
                settings=settings,
                now=now,
                stuck=stuck,
            )
            for item in items
        ],
        total=total,
        limit=limit,
        offset=offset,
    )


def month_out(month: date, stats: Stats, *, settings: Settings, now: datetime) -> CardMonthOut:
    due_on = statement_due(month, settings.card_export_working_day)
    return CardMonthOut(
        month=month,
        month_label=month_label(month),
        statements=stats.statements,
        lines=stats.lines,
        counts=counts_of(stats),
        missing_receipts=stats.missing_receipts,
        total=to_dollars(stats.total_cents),
        opens_on=statement_opens(month),
        due_on=due_on,
        overdue=is_overdue(stats, due_on, melbourne_day(now)),
        done=stats.done,
    )


async def months(session: AsyncSession, *, settings: Settings, now: datetime) -> CardMonthsOut:
    """The months that have a statement, the newest first (24 at most)."""
    found = await statement_store.month_stats(session, limit=MONTHS_SHOWN)
    return CardMonthsOut(
        items=[
            month_out(month, stats, settings=settings, now=now) for month, stats in found.items()
        ]
    )


@dataclass(frozen=True)
class Loaded:
    statement_id: uuid.UUID
    loaded: int
    already_loaded: int
    problems: list[CardFileProblem]
    problems_total: int


async def load(
    session: AsyncSession,
    found: Read,
    *,
    month: date | None,
    label: str | None,
    actor: Actor,
    now: datetime,
) -> Loaded:
    """Loads the lines that can be read and aren't loaded yet, as one statement, and remembers
    the columns for this header. 422 `csv_columns` while a needed column isn't picked; 409
    `nothing_new` when every line is loaded already; 422 `csv_unreadable` when no row can be
    read. Nothing is saved in any of the three."""
    if found.needs_columns:
        missing = [FIELD_WORDS[field] for field in NEEDED if field not in found.columns]
        raise bad_columns(f"Pick the column that holds {' and '.join(missing)}.")
    if not found.new:
        if found.already:
            raise Problem(409, NOTHING_NEW_TITLE, NOTHING_NEW, code="nothing_new")
        raise bad_file(NOTHING_READABLE)
    picked = month or _month(found.new)
    assert picked is not None  # there are new lines
    words = " ".join((label or "").split())[: LIMITS["statement.label"]]
    statement = await statement_store.add(
        session,
        month=picked,
        label=mask_cards(words) or f"{month_label(picked)} card statement",
        by=actor.user_id,
        now=now,
    )
    added = await line_store.add_all(
        session,
        [
            {
                "id": uuid.uuid4(),
                "statement_id": statement.id,
                "row": line.row,
                "spent_on": line.spent_on,
                "description": line.description,
                "amount_cents": line.amount_cents,
                "card_holder": line.card_holder,
                "merchant_key": line.merchant_key,
                "line_key": line.line_key,
                "created_at": now,
                "updated_at": now,
            }
            for line in found.new
        ],
    )
    if added == 0:  # another load of the same file landed first
        await session.rollback()
        raise Problem(409, NOTHING_NEW_TITLE, NOTHING_NEW, code="nothing_new")
    statement.line_count = added
    await statement_store.save_column_map(
        session,
        found.sheet.header_hash,
        {str(field): name for field, name in found.columns.items()},
        found.spends_are,
        by=actor.user_id,
        now=now,
    )
    statement_id = statement.id
    await session.commit()
    return Loaded(
        statement_id=statement_id,
        loaded=added,
        already_loaded=len(found.already) + len(found.new) - added,
        problems=found.problems[:PROBLEMS_SHOWN],
        problems_total=len(found.problems),
    )


async def loaded_out(
    session: AsyncSession,
    done: Loaded,
    *,
    by_rule: int,
    ai_started: bool,
    actor: Actor,
    settings: Settings,
    now: datetime,
    stuck: Stuck = never_stuck,
) -> CardLoadOut:
    return CardLoadOut(
        statement=await one(
            session, done.statement_id, actor=actor, settings=settings, now=now, stuck=stuck
        ),
        loaded=done.loaded,
        already_loaded=done.already_loaded,
        problems=done.problems,
        problems_total=done.problems_total,
        suggested_by_rule=by_rule,
        ai_started=ai_started,
    )


async def delete(session: AsyncSession, statement_id: uuid.UUID) -> None:
    """Deletes a statement loaded by mistake, with its lines and their receipts, so the right
    file can be loaded. 409 `statement_exported` once any of its lines is exported."""
    if await statement_store.remove(session, statement_id):
        await session.commit()
        return
    await session.rollback()
    if await statement_store.get(session, statement_id) is None:
        raise not_found()
    raise Problem(409, EXPORTED_TITLE, EXPORTED, code="statement_exported")


def columns_of(text: str | None) -> dict[str, str] | None:
    """The form's `columns` (JSON: which column is which), or None when it isn't sent. 422
    `csv_columns` for anything that isn't a small map of our fields to column names."""
    if text is None or not text.strip():
        return None
    try:
        found = json.loads(text)
    except ValueError:
        found = None
    if (
        not isinstance(found, dict)
        or len(found) > len(FIELDS)
        or not all(
            key in FIELDS and isinstance(value, str) and len(value) <= 200
            for key, value in found.items()
        )
    ):
        raise bad_columns(PICK_COLUMNS)
    return {str(key): str(value) for key, value in found.items()}


async def form(
    session: AsyncSession, *, actor: Actor, settings: Settings, ai_on: bool, ai_note: str | None
) -> CardFormOut:
    """What the Card coding page needs before it opens."""
    return CardFormOut(
        can_code=actor.can_code,
        accounts_active=await account_store.count_active(session),
        export_layout=settings.card_export_format,
        export_working_day=settings.card_export_working_day,
        statement_max_bytes=STATEMENT_MAX_BYTES,
        accounts_max_bytes=ACCOUNTS_MAX_BYTES,
        receipt_max_bytes=RECEIPT_MAX_BYTES,
        receipt_types=list(RECEIPT_TYPES),
        ai_on=ai_on,
        ai_note=ai_note,
    )
