"""The one-time load of the old tool's jobs from a CSV file (PLAN-V35 T4-2, choice 26).

- **The file:** a CSV of at most 2 MB and 5,000 rows, in UTF-8 (or Windows' own encoding, as Excel
  saves it), with its column names in the first row. Commas, semicolons or tabs.
- **Which column is which** (`columns`): the first time a header is seen, the person says which
  column is the client, the site, the stage, the dates, the budget and so on. Only the client is
  needed. The choice is kept by the header (`ops.csv_layouts`), so the same header loads in one
  step next time. With no choice yet, the column names are guessed, and the preview shows the
  guess to confirm.
- **A preview first** (`preview`), then the load (`load`): both read the file the same way.
- **A row that can't be read** is listed with its row number and the reason in plain words, and
  the rest load: no client, a stage we don't know, a date or an amount that can't be read, a
  share outside 0 to 100, or a handover before the start.
- **The same job isn't loaded twice:** a row whose client and site (in lower case) match a job
  that is there, deleted or not, or an earlier row of the file, is left out and counted.
- **Dates are day first** (31/03/2027), as Australia writes them; 2027-03-31 and 31 Mar 2027 are
  read too. **Money** is dollars, with or without "$" and commas, kept as whole cents. **% done**
  is 60 or 60%; 0.6 (how a spreadsheet saves 60%) is read as 60.
- **A project manager** is matched by name to the people who can be one. A name that matches
  nobody leaves the job with nobody: it still loads.
- **A job loaded as Done** is 100% done, whatever its cell says, and takes its handover date
  (expected, else agreed) as the day it was handed over, never after today. With no date it
  keeps none: an old job wasn't handed over on the day its file was loaded.

Parsing is pure code, run in a thread. Nothing here asks Claude or HubSpot, and the file itself
is never kept: only its jobs.
"""

import asyncio
import csv
import hashlib
import io
import re
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Final, get_args

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.ops import change_store, job_store, layout_store
from apps.ops.jobs import Actor, handed_over_for, managers, percent_for
from apps.ops.rules import FIRST_STAGE, STAGE_LABELS, Stage, stage_label, today_of
from apps.ops.schemas import (
    CsvField,
    JobCsvLoadOut,
    JobCsvPreviewOut,
    JobCsvProblem,
    JobCsvRow,
    JobPersonOut,
)
from apps.ops.tables import CENTS_MAX, NAME_MAX, NOTE_MAX, SITE_MAX, Job
from core.api.errors import Problem

MAX_BYTES: Final = 2 * 1024 * 1024
ROWS_MAX: Final = 5_000
COLUMNS_MAX: Final = 60
PROBLEMS_SHOWN: Final = 200
SAMPLE_ROWS: Final = 20
FIELDS: Final[tuple[CsvField, ...]] = get_args(CsvField)

TOO_BIG_TITLE: Final = "The file is too large"
TOO_BIG_DETAIL: Final = "The limit is 2 MB. Save the jobs as a smaller CSV file and try again."
BAD_FILE_TITLE: Final = "This file can't be read"
NOT_CSV: Final = "Save the jobs as a CSV file (comma separated), then load that."
NO_HEADER: Final = "The file is empty. Its first row must hold the column names."
TOO_MANY_ROWS: Final = "The file has more than 5,000 rows. Split it and load each part."
TOO_MANY_COLUMNS: Final = "The file has more than 60 columns. Keep only the columns for jobs."
COLUMNS_TITLE: Final = "Say which column is which"
NEEDS_CLIENT: Final = "Pick the column that holds the client's name."

# The column names each field is guessed from, the likeliest first: the whole name, in lower
# case, then a name that holds one of these.
GUESSES: Final[dict[CsvField, tuple[str, ...]]] = {
    "client": ("client", "client name", "customer", "company", "account"),
    "site": ("site", "site address", "address", "location"),
    "stage": ("stage", "status", "phase"),
    "manager": ("project manager", "pm", "manager"),
    "start_on": ("start", "start date", "commencement"),
    "agreed_handover": ("agreed handover", "handover", "handover date", "completion", "due"),
    "expected_handover": ("expected handover", "forecast handover", "expected", "forecast"),
    "budget": ("budget", "contract value", "contract sum", "value"),
    "spent": ("spent", "spent to date", "cost to date", "actual"),
    "percent_done": ("% done", "% complete", "percent done", "progress", "complete"),
    "note": ("note", "notes", "comment", "comments"),
}
# Words the old tool may use for a stage, beside our own.
STAGE_WORDS: Final[dict[str, Stage]] = {
    "design": "design_approvals",
    "approvals": "design_approvals",
    "design & approvals": "design_approvals",
    "procurement": "ordering",
    "order": "ordering",
    "onsite": "on_site",
    "on-site": "on_site",
    "construction": "on_site",
    "in progress": "on_site",
    "defects": "handover",
    "complete": "done",
    "completed": "done",
    "closed": "done",
    "finished": "done",
}
MONTHS: Final = {
    name: number
    for number, names in enumerate(
        (
            ("jan", "january"),
            ("feb", "february"),
            ("mar", "march"),
            ("apr", "april"),
            ("may",),
            ("jun", "june"),
            ("jul", "july"),
            ("aug", "august"),
            ("sep", "sept", "september"),
            ("oct", "october"),
            ("nov", "november"),
            ("dec", "december"),
        ),
        start=1,
    )
    for name in names
}
_ISO: Final = re.compile(r"(\d{4})-(\d{1,2})-(\d{1,2})")
_DAY_FIRST: Final = re.compile(r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})")
_WORDS: Final = re.compile(r"(\d{1,2})[ -]([A-Za-z]{3,9})[ -](\d{2}|\d{4})")
_MONEY: Final = re.compile(r"\d+(\.\d+)?")


class CsvError(ValueError):
    """The file can't be read at all. The message is for a person."""


class RowError(ValueError):
    """One row can't be read. The message is for a person."""


@dataclass(frozen=True)
class Sheet:
    """A CSV file read into rows."""

    header: tuple[str, ...]
    rows: tuple[tuple[int, tuple[str, ...]], ...]  # (the row's number in the file, its cells)

    @property
    def header_hash(self) -> str:
        """The same header, however its case or spacing, gives the same hash."""
        names = "\x1f".join(name.lower() for name in self.header)
        return hashlib.sha256(names.encode()).hexdigest()


@dataclass(frozen=True)
class Parsed:
    """A row as a job."""

    row: int
    client_name: str
    site_address: str
    stage: Stage
    manager_name: str | None
    start_on: date | None
    agreed_handover: date | None
    expected_handover: date | None
    budget_cents: int | None
    spent_cents: int
    percent_done: int
    note: str


def _tidy(text: str) -> str:
    return " ".join(text.replace("\x00", "").split())


def read_sheet(data: bytes) -> Sheet:
    """The file's header and rows, or `CsvError` in plain words."""
    if not data.strip():
        raise CsvError(NO_HEADER)
    if b"\x00" in data[:4096]:  # a spreadsheet or another binary file, not text
        raise CsvError(NOT_CSV)
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("cp1252", errors="replace")
    first = text.lstrip("\r\n").split("\n", 1)[0]
    delimiter = max(",;\t", key=first.count) if any(mark in first for mark in ",;\t") else ","
    try:
        lines = [
            (number, [_tidy(cell) for cell in cells])
            for number, cells in enumerate(csv.reader(io.StringIO(text), delimiter=delimiter), 1)
        ]
    except csv.Error as error:
        raise CsvError(NOT_CSV) from error
    lines = [(number, cells) for number, cells in lines if any(cells)]
    if not lines:
        raise CsvError(NO_HEADER)
    _, names = lines[0]
    if len(names) > COLUMNS_MAX:
        raise CsvError(TOO_MANY_COLUMNS)
    if len(lines) - 1 > ROWS_MAX:
        raise CsvError(TOO_MANY_ROWS)
    header: list[str] = []
    for place, name in enumerate(names, 1):
        name = name or f"Column {place}"
        again = sum(1 for kept in header if kept.lower().split(" (")[0] == name.lower())
        header.append(f"{name} ({again + 1})" if again else name)
    return Sheet(
        header=tuple(header),
        rows=tuple((number, tuple(cells)) for number, cells in lines[1:]),
    )


def guess_columns(header: Sequence[str]) -> dict[CsvField, str]:
    """Which column is which, from the column names. Each column is used once."""
    left = list(header)
    found: dict[CsvField, str] = {}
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


def check_columns(header: Sequence[str], columns: Mapping[str, str]) -> dict[CsvField, str]:
    """The person's choice, checked against the file: every column named is in the header, and
    no column is used twice. `CsvError` in plain words otherwise."""
    names = {name.lower(): name for name in header}
    chosen: dict[CsvField, str] = {}
    for field in FIELDS:
        wanted = _tidy(columns.get(field, "") or "")
        if not wanted:
            continue
        real = names.get(wanted.lower())
        if real is None:
            raise CsvError(f"The file has no column called '{wanted}'. Pick one of its columns.")
        if real in chosen.values():
            raise CsvError(f"The column '{real}' is picked twice. Pick each column once.")
        chosen[field] = real
    return chosen


def read_day(text: str, what: str) -> date | None:
    """A date as Australia writes it (day first), or None for an empty cell."""
    text = text.strip()
    if not text:
        return None
    try:
        if found := _ISO.fullmatch(text):
            return date(int(found[1]), int(found[2]), int(found[3]))
        if found := _DAY_FIRST.fullmatch(text):
            return date(_year(found[3]), int(found[2]), int(found[1]))
        if (found := _WORDS.fullmatch(text)) and found[2].lower() in MONTHS:
            return date(_year(found[3]), MONTHS[found[2].lower()], int(found[1]))
    except ValueError:
        pass
    raise RowError(f"The {what} '{text}' isn't a date. Write it like 31/03/2027.")


def _year(text: str) -> int:
    return int(text) + 2000 if len(text) == 2 else int(text)


def read_cents(text: str, what: str) -> int | None:
    """Dollars as whole cents, or None for an empty cell."""
    cleaned = text.strip().replace(",", "").replace(" ", "")
    cleaned = cleaned.removeprefix("AUD").removeprefix("A$").removeprefix("$")
    if not cleaned:
        return None
    if not _MONEY.fullmatch(cleaned):
        raise RowError(f"The {what} '{text.strip()}' isn't an amount. Write it like 120000.")
    try:
        cents = int((Decimal(cleaned) * 100).to_integral_value(rounding=ROUND_HALF_UP))
    except InvalidOperation as error:
        raise RowError(f"The {what} '{text.strip()}' isn't an amount.") from error
    if cents > CENTS_MAX:
        raise RowError(f"The {what} '{text.strip()}' is more than a job can hold.")
    return cents


def read_percent(text: str) -> int:
    """% done: 60, 60% or 0.6 (how a spreadsheet saves 60%). 0 for an empty cell."""
    cleaned = text.strip().replace(" ", "")
    if not cleaned:
        return 0
    marked = cleaned.endswith("%")
    number = cleaned.removesuffix("%")
    if not _MONEY.fullmatch(number):
        raise RowError(f"The % done '{text.strip()}' isn't a number from 0 to 100.")
    value = Decimal(number)
    if not marked and "." in number and value <= 1:
        value *= 100
    if value > 100:
        raise RowError(f"The % done '{text.strip()}' isn't a number from 0 to 100.")
    return int(value.to_integral_value(rounding=ROUND_HALF_UP))


def read_stage(text: str) -> Stage:
    """A stage by its key, its words on screen, or a word the old tool may use. An empty cell is
    the first stage."""
    words = " ".join(text.lower().replace("_", " ").split())
    if not words:
        return FIRST_STAGE
    for stage, label in STAGE_LABELS.items():
        if words in (stage.replace("_", " "), label.lower()):
            return stage
    if words in STAGE_WORDS:
        return STAGE_WORDS[words]
    known = ", ".join(STAGE_LABELS.values())
    raise RowError(f"The stage '{text.strip()}' isn't one we know. Use one of: {known}.")


def parse_row(number: int, cells: Mapping[CsvField, str]) -> Parsed:
    """One row as a job, or `RowError` with the reason."""
    client = cells.get("client", "").strip()
    if not client:
        raise RowError("The row has no client.")
    if len(client) > NAME_MAX:
        raise RowError(f"The client's name is longer than {NAME_MAX} characters.")
    site = cells.get("site", "").strip()
    if len(site) > SITE_MAX:
        raise RowError(f"The site is longer than {SITE_MAX} characters.")
    stage = read_stage(cells.get("stage", ""))
    start = read_day(cells.get("start_on", ""), "start date")
    agreed = read_day(cells.get("agreed_handover", ""), "agreed handover")
    expected = read_day(cells.get("expected_handover", ""), "expected handover")
    if start is not None and agreed is not None and agreed < start:
        raise RowError("The agreed handover is before the start date.")
    if start is not None and expected is not None and expected < start:
        raise RowError("The expected handover is before the start date.")
    return Parsed(
        row=number,
        client_name=client,
        site_address=site,
        stage=stage,
        manager_name=cells.get("manager", "").strip() or None,
        start_on=start,
        agreed_handover=agreed,
        expected_handover=expected,
        budget_cents=read_cents(cells.get("budget", ""), "budget"),
        spent_cents=read_cents(cells.get("spent", ""), "spent") or 0,
        # A Done row is 100% done, whatever its cell says: the preview shows it so.
        percent_done=percent_for(stage, read_percent(cells.get("percent_done", ""))),
        note=cells.get("note", "").strip()[:NOTE_MAX],
    )


def parse_rows(
    sheet: Sheet, columns: Mapping[CsvField, str]
) -> tuple[list[Parsed], list[JobCsvProblem]]:
    """Every row as a job, and the rows that can't be read with their reasons."""
    places = {name: place for place, name in enumerate(sheet.header)}
    picked = {field: places[name] for field, name in columns.items() if name in places}
    parsed: list[Parsed] = []
    problems: list[JobCsvProblem] = []
    for number, cells in sheet.rows:
        values = {
            field: cells[place] if place < len(cells) else "" for field, place in picked.items()
        }
        try:
            parsed.append(parse_row(number, values))
        except RowError as error:
            problems.append(JobCsvProblem(row=number, reason=str(error)))
    return parsed, problems


# --- With the database ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Read:
    """A file read against what Ops holds."""

    sheet: Sheet
    columns: dict[CsvField, str]
    remembered: bool
    new: list[Parsed]  # rows that would load
    already: list[Parsed]  # rows whose job is there, or that repeat an earlier row
    problems: list[JobCsvProblem]
    people: dict[str, JobPersonOut]  # who can be a project manager, by lower-case name


def bad_file(words: str) -> Problem:
    return Problem(422, BAD_FILE_TITLE, words, code="csv_unreadable")


def too_big() -> Problem:
    return Problem(413, TOO_BIG_TITLE, TOO_BIG_DETAIL, code="csv_too_large")


async def read(session: AsyncSession, sheet: Sheet, given: Mapping[str, str] | None) -> Read:
    """The file's rows sorted into new, already there and unreadable (see the module text)."""
    remembered = False
    if given is not None:
        try:
            columns = check_columns(sheet.header, given)
        except CsvError as error:
            raise Problem(422, COLUMNS_TITLE, str(error), code="csv_columns") from error
    else:
        kept = await layout_store.get(session, sheet.header_hash)
        try:
            columns = check_columns(sheet.header, kept) if kept is not None else {}
            remembered = bool(columns)
        except CsvError:  # a kept choice that no longer fits is dropped for a guess
            columns = {}
        if not columns:
            columns = guess_columns(sheet.header)
    people = {person.name.lower(): person for person in (await managers(session)).people}
    if "client" not in columns:
        return Read(sheet, columns, remembered, [], [], [], people)
    parsed, problems = await asyncio.to_thread(parse_rows, sheet, columns)
    seen = await job_store.client_sites(session)
    new: list[Parsed] = []
    already: list[Parsed] = []
    for row in parsed:
        key = job_store.tidy_key(row.client_name, row.site_address)
        (already if key in seen else new).append(row)
        seen.add(key)
    return Read(sheet, columns, remembered, new, already, problems, people)


def _row_out(row: Parsed, people: Mapping[str, JobPersonOut], *, already: bool) -> JobCsvRow:
    return JobCsvRow(
        row=row.row,
        client_name=row.client_name,
        site_address=row.site_address,
        stage=row.stage,
        stage_label=stage_label(row.stage),
        manager=people.get((row.manager_name or "").lower()),
        start_on=row.start_on,
        agreed_handover=row.agreed_handover,
        expected_handover=row.expected_handover,
        budget_cents=row.budget_cents,
        spent_cents=row.spent_cents,
        percent_done=row.percent_done,
        already_loaded=already,
    )


def preview_of(found: Read) -> JobCsvPreviewOut:
    """What the file would load. Nothing is saved."""
    rows = sorted(
        [(row, False) for row in found.new] + [(row, True) for row in found.already],
        key=lambda pair: pair[0].row,
    )
    return JobCsvPreviewOut(
        header=list(found.sheet.header),
        columns=dict(found.columns),
        remembered=found.remembered,
        needs_columns="client" not in found.columns,
        rows=len(found.sheet.rows),
        ready=len(found.new),
        already_loaded=len(found.already),
        problems=found.problems[:PROBLEMS_SHOWN],
        problems_total=len(found.problems),
        sample=[
            _row_out(row, found.people, already=already) for row, already in rows[:SAMPLE_ROWS]
        ],
    )


async def load(session: AsyncSession, found: Read, actor: Actor, now: datetime) -> JobCsvLoadOut:
    """Loads the rows that can be read, keeps the choice of columns for this header, and says
    what was left out. 422 while no column is picked for the client."""
    if "client" not in found.columns:
        raise Problem(422, COLUMNS_TITLE, NEEDS_CLIENT, code="csv_columns")
    today = today_of(now)
    loaded = 0
    raced = 0
    for row in found.new:
        person = found.people.get((row.manager_name or "").lower())
        job_id = uuid.uuid4()
        made = await session.scalar(
            insert(Job)
            .values(
                id=job_id,
                client_name=row.client_name,
                site_address=row.site_address,
                manager_id=person.id if person is not None else None,
                stage=row.stage,
                start_on=row.start_on,
                agreed_handover=row.agreed_handover,
                expected_handover=row.expected_handover,
                handed_over_on=handed_over_for(
                    row.stage, (row.expected_handover, row.agreed_handover), today, or_today=False
                ),
                budget_cents=row.budget_cents,
                spent_cents=row.spent_cents,
                percent_done=row.percent_done,
                note=row.note,
                source="csv",
                created_by=actor.user_id,
                created_at=now,
                updated_at=now,
            )
            .on_conflict_do_nothing()  # another load of the same file at the same moment
            .returning(Job.id)
        )
        if made is None:
            raced += 1
            continue
        change_store.add(
            session, job_id, "created", before=None, after=row.stage, by=actor.user_id, at=now
        )
        loaded += 1
    kept = {str(field): column for field, column in found.columns.items()}
    await layout_store.save(session, found.sheet.header_hash, kept, by=actor.user_id, at=now)
    await session.commit()
    return JobCsvLoadOut(
        loaded=loaded,
        already_loaded=len(found.already) + raced,
        problems=found.problems[:PROBLEMS_SHOWN],
        problems_total=len(found.problems),
    )
