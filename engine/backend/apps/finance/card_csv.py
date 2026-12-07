"""Reading a CSV file for card coding (PLAN-V35 T3-2, choices 20 to 22). Pure code: no database,
no clock, no Claude. It runs in a thread.

- **The file** is text with commas, semicolons or tabs, in UTF-8 or Windows' own encoding (as
  Excel saves it). A spreadsheet, a PDF or anything else that isn't text is refused in plain
  words (`CsvError`). So is an empty file, one with too many rows or columns.
- **The first row** holds the column names. Some banks' files have none: when the first row holds
  a date or an amount it is a line, not names, and the columns are called "Column 1", "Column 2"
  and so on (`has_header` false), so the first line is never lost.
- **Card numbers are never kept** (choice 21, `mask_cards`): anything that looks like a card
  number becomes `**** 1234`, its last 4 digits. That is 13 digits or more in a row, however
  they are separated: spaces, dashes, dots, slashes, underscores, up to 3 marks between two
  digits ("4000 - 1111 - 2222 - 3333"), and no upper limit. A letter ends the run. A number
  the bank already hid ("4564 12XX XXXX 1234") keeps its last 4 digits too, and loses the
  first 6. Every cell kept or shown goes through it.
  - **It hides when in doubt.** A long reference number ("REF 2026110300012345") is hidden
    too, and so are two numbers side by side that add up to 13 digits.
  - **A day stays.** A real day written with slashes, dots or dashes ("12/11/2026",
    "2026-11-12") is never part of a card number, so "12/11/2026 45.00 1234" is left as it
    is. A day joined to more digits by the same marks ("12/11/2026/1234") is not read as a
    day. The edges (3 marks, days kept) are **TBC**.
- **Days are day first** (`parse_day`), as Australia writes them: 03/11/2026, 3-Nov-26,
  2026-11-03, with or without a time after.
- **Money** (`parse_cents`) is dollars and cents, kept as whole cents with its sign: "-27.40",
  "(27.40)", "$1,234.50", "27.40-". Never a float. A number that isn't dollars and cents, like
  "27,40" or "27.405", is not read at all: a guess could be wrong by a hundred times. Nor is
  one with two signs, like "--27.40" or "(27.40)-".
"""

import csv
import hashlib
import io
import re
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Final

STATEMENT_MAX_BYTES: Final = 5 * 1024 * 1024  # choice 20
ACCOUNTS_MAX_BYTES: Final = 1024 * 1024
STATEMENT_ROWS_MAX: Final = 5_000
ACCOUNTS_ROWS_MAX: Final = 2_000
COLUMNS_MAX: Final = 40
CELL_MAX: Final = 500  # a cell is cut to this many characters before anything reads it

EMPTY: Final = "The file is empty."
NOT_CSV: Final = "This isn't a CSV file. Save it as CSV (comma separated), then load that."
TOO_MANY_COLUMNS: Final = f"The file has more than {COLUMNS_MAX} columns. Is it the right file?"

MASK: Final = "****"
# What may sit between two digits of a card number: up to 3 marks that are neither a letter nor
# a digit (" - ", "/", "_"). The marks a bank hides digits with are not in it.
_HIDING: Final = frozenset("Xx*•#")
_BETWEEN: Final = r"(?:(?![*•#])[\W_]){0,3}"
# 13 digits or more, with those marks between them.
_CARD_DIGITS: Final = re.compile(rf"\d(?:{_BETWEEN}\d){{12,}}")
# The same with some digits already hidden by the bank: X, x, *, • or #.
_CARD_HIDDEN: Final = re.compile(
    rf"(?<![0-9A-Za-z])[0-9Xx*•#](?:{_BETWEEN}[0-9Xx*•#]){{12,}}(?![0-9A-Za-z])"
)
# A real day, which is never part of a card number: 12/11/2026, 12.11.26, 2026-11-12. Not when
# the same marks join it to more digits ("12/11/2026/1234", "41-11-11-11").
_DAY_MARK: Final = r"[/.\-]"
_KEPT_DAY: Final = re.compile(
    rf"(?<!\d)(?<!\d{_DAY_MARK})"
    r"(?:"
    rf"(?:0?[1-9]|[12]\d|3[01])(?P<a>{_DAY_MARK})(?:0?[1-9]|1[0-2])(?P=a)(?:(?:19|20)\d\d|\d\d)"
    rf"|(?:19|20)\d\d(?P<b>{_DAY_MARK})(?:0[1-9]|1[0-2])(?P=b)(?:0[1-9]|[12]\d|3[01])"
    r")"
    rf"(?!{_DAY_MARK}?\d)"
)

_ISO: Final = re.compile(r"(\d{4})-(\d{1,2})-(\d{1,2})")
_DAY_FIRST: Final = re.compile(r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})")
_WORDS: Final = re.compile(r"(\d{1,2})[ -]?([A-Za-z]{3,9})[ -]?(\d{4}|\d{2})")
_TIME_AFTER: Final = re.compile(
    r"[T ]\s*\d{1,2}:\d{2}(:\d{2})?(\.\d+)?\s*([AaPp][Mm])?(Z|[+-]\d{2}:?\d{2})?$"
)
_NUMBER: Final = re.compile(r"(\d{1,3}(,\d{3})+|\d{1,12})(\.\d{1,2})?|\.\d{1,2}")
_WORD: Final = re.compile(r"[^\W_]+")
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


class CsvError(ValueError):
    """The file can't be read at all. The message is for a person."""


@dataclass(frozen=True)
class Sheet:
    """A CSV file read into rows."""

    header: tuple[str, ...]
    rows: tuple[tuple[int, tuple[str, ...]], ...]  # (the row's number in the file, its cells)
    has_header: bool = True

    @property
    def header_hash(self) -> str:
        """The same header, however its case or spacing, gives the same hash. A file with no
        header row is known by how many columns it has."""
        if not self.has_header:
            names = f"no header:{len(self.header)}"
        else:
            names = "\x1f".join(name.lower() for name in self.header)
        return hashlib.sha256(names.encode()).hexdigest()


def tidy(text: str) -> str:
    """One cell: no NUL, one space between words, and not longer than `CELL_MAX`."""
    return " ".join(text.replace("\x00", "").split())[:CELL_MAX]


def _last_four(found: re.Match[str]) -> str:
    symbols = [char for char in found.group(0) if char.isdigit() or char in _HIDING]
    if sum(char.isdigit() for char in symbols) < 4:
        return found.group(0)  # a row of X's with no number in it
    tail = ""
    for char in reversed(symbols):
        if not char.isdigit():
            break
        tail = char + tail
    return f"{MASK} {tail[-4:]}" if tail else MASK


def _mask(text: str) -> str:
    def hidden(found: re.Match[str]) -> str:
        return _last_four(found) if _HIDING & set(found.group(0)) else found.group(0)

    return _CARD_DIGITS.sub(_last_four, _CARD_HIDDEN.sub(hidden, text))


def mask_cards(text: str) -> str:
    """The text with every card number cut to its last 4 digits (see the module text). A real
    day is kept and ends a run of digits, so each piece between days is looked at on its own."""
    pieces: list[str] = []
    start = 0
    for day in _KEPT_DAY.finditer(text):
        pieces += [_mask(text[start : day.start()]), day.group(0)]
        start = day.end()
    pieces.append(_mask(text[start:]))
    return "".join(pieces)


def _year(text: str) -> int:
    return int(text) + 2000 if len(text) == 2 else int(text)


def parse_day(text: str) -> date | None:
    """A day as Australia writes it (day first), or None when the text isn't one."""
    cleaned = _TIME_AFTER.sub("", text.strip()).strip()
    if not cleaned:
        return None
    try:
        if found := _ISO.fullmatch(cleaned):
            return date(int(found[1]), int(found[2]), int(found[3]))
        if found := _DAY_FIRST.fullmatch(cleaned):
            return date(_year(found[3]), int(found[2]), int(found[1]))
        if (found := _WORDS.fullmatch(cleaned)) and found[2].lower() in MONTHS:
            return date(_year(found[3]), MONTHS[found[2].lower()], int(found[1]))
    except ValueError:
        return None
    return None


def parse_cents(text: str) -> int | None:
    """Dollars and cents as whole cents, with the sign as written. None when the text isn't an
    amount (see the module text)."""
    cleaned = text.strip().replace(" ", "").replace("\N{MINUS SIGN}", "-")
    if not cleaned:
        return None
    negative = False
    signs = 0  # one sign at most: "--27.40" is not an amount, and never +27.40
    if cleaned.startswith("(") and cleaned.endswith(")"):
        negative, signs, cleaned = True, signs + 1, cleaned[1:-1]
    if cleaned.endswith("-"):
        negative, signs, cleaned = True, signs + 1, cleaned[:-1]
    if cleaned.startswith(("-", "+")):
        negative, signs, cleaned = negative or cleaned[0] == "-", signs + 1, cleaned[1:]
    for mark in ("AUD", "A$", "$"):
        cleaned = cleaned.removeprefix(mark)
    if cleaned.startswith("-"):  # "$-27.40"
        negative, signs, cleaned = True, signs + 1, cleaned[1:]
    if signs > 1 or not _NUMBER.fullmatch(cleaned):
        return None
    cents = int((Decimal(cleaned.replace(",", "")) * 100).to_integral_value())
    return -cents if negative else cents


def merchant_key(description: str) -> str:
    """The description's words in lower case, without any word that holds a digit: "UBER *TRIP
    4821 SYDNEY" and "UBER *TRIP 9930 SYDNEY" are both "uber trip sydney". Code's own rule
    matches lines by it. A description with no such word is its own key."""
    words = [word for word in _WORD.findall(description.lower()) if not any(map(str.isdigit, word))]
    return (" ".join(words) or " ".join(description.lower().split()))[:120]


def _is_line(cells: list[str]) -> bool:
    """A row that holds a date or an amount is a line, not column names."""
    return any(parse_day(cell) is not None or parse_cents(cell) is not None for cell in cells)


def read_sheet(data: bytes, *, rows_max: int, header_always: bool = False) -> Sheet:
    """The file's header and rows, or `CsvError` in plain words. `header_always`: the first row
    is the column names whatever it holds (the account list)."""
    if not data.strip():
        raise CsvError(EMPTY)
    if b"\x00" in data[:4096] or data.startswith((b"PK\x03\x04", b"%PDF-", b"\xd0\xcf\x11\xe0")):
        raise CsvError(NOT_CSV)  # a spreadsheet, a PDF or another binary file
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("cp1252", errors="replace")
    first = text.lstrip("\r\n").split("\n", 1)[0]
    delimiter = max(",;\t", key=first.count) if any(mark in first for mark in ",;\t") else ","
    try:
        lines = [
            (number, [tidy(cell) for cell in cells])
            for number, cells in enumerate(csv.reader(io.StringIO(text), delimiter=delimiter), 1)
        ]
    except csv.Error as error:
        raise CsvError(NOT_CSV) from error
    lines = [(number, cells) for number, cells in lines if any(cells)]
    if not lines:
        raise CsvError(EMPTY)
    width = max(len(cells) for _, cells in lines)
    if width > COLUMNS_MAX:
        raise CsvError(TOO_MANY_COLUMNS)
    has_header = header_always or not _is_line(lines[0][1])
    body = lines[1:] if has_header else lines
    if len(body) > rows_max:
        raise CsvError(f"The file has more than {rows_max:,} rows. Split it and load each part.")
    header: list[str] = []
    names = lines[0][1] if has_header else []
    for place in range(1, (len(names) if has_header else width) + 1):
        name = (names[place - 1] if has_header else "") or f"Column {place}"
        name = mask_cards(name)
        again = sum(1 for kept in header if kept.lower().split(" (")[0] == name.lower())
        header.append(f"{name} ({again + 1})" if again else name)
    return Sheet(
        header=tuple(header),
        rows=tuple((number, tuple(cells)) for number, cells in body),
        has_header=has_header,
    )
