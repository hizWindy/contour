"""CSV files that are safe to open in a spreadsheet (PLAN-V35 "Risks": a spreadsheet that runs
code).

A cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return can run as a formula when
the file opens in Excel or Google Sheets. Words a person typed, like a claim's "what for" or a card
line's description, could start that way on purpose. So every CSV the engine writes goes through
this module: such a cell gets a `'` in front, which a spreadsheet shows as plain text.

- `safe_cell(value)`: one cell as text. Text is checked after its leading spaces and line breaks,
  so " =1+1" is caught too, and after any character nobody sees (a zero-width space, a byte
  order mark, a no-break space, a control character), which some readers drop before they
  look for a formula. The cell keeps its characters; only the `'` is added. A number the code
  made (`int` or `Decimal`) is written as it is: it
  can't hold a formula, and a refund's "-12.50" must stay a number. A `bool` or a `float` is
  refused: money is never a float, and "True" is not a cell anyone meant.
- `csv_text(rows)`: the whole file as text, every cell made safe, with `\\r\\n` line ends.
- `csv_bytes(rows)`: the same as UTF-8 with a byte order mark, so Excel reads names like "Zoë"
  right.

Used by Finance's pay run (PLAN-V35 T2-2). Card coding's exports and Ops use it too.
"""

import csv
import io
import unicodedata
from collections.abc import Iterable, Sequence
from datetime import date
from decimal import Decimal
from typing import Final

type Cell = str | int | Decimal | date | None

# The first characters a spreadsheet may read as the start of a formula.
RISKY_STARTS: Final = ("=", "+", "-", "@", "\t", "\r")
GUARD: Final = "'"
_LEADING: Final = " \n"
# What starts a formula once the characters nobody sees are passed (a tab or a return among
# them is caught as it always was, right after spaces and line breaks).
_FORMULA_STARTS: Final = ("=", "+", "-", "@")
# Unicode's kinds for control, format, unassigned and private characters, marks with no width,
# and every kind of space.
_UNSEEN_KINDS: Final = frozenset({"Cc", "Cf", "Cn", "Co", "Mn", "Me", "Zs", "Zl", "Zp"})


def _unseen(char: str) -> bool:
    """A character nobody sees at the start of a cell: any space, a control or format character
    (a zero-width space, a byte order mark, a soft hyphen), or a mark with no width."""
    return char.isspace() or unicodedata.category(char) in _UNSEEN_KINDS


def is_risky(text: str) -> bool:
    """Whether a spreadsheet could read this text as a formula."""
    if text.lstrip(_LEADING).startswith(RISKY_STARTS):
        return True
    for char in text:
        if not _unseen(char):
            return char in _FORMULA_STARTS
    return False


def safe_cell(value: Cell) -> str:
    """One cell as text (see the module text)."""
    if value is None:
        return ""
    if isinstance(value, bool | float):
        raise TypeError("A CSV cell is text, a whole number, a Decimal or a day")
    if isinstance(value, int | Decimal):
        return str(value)  # a number the code made: never a formula
    if isinstance(value, date):
        return value.isoformat()
    if not isinstance(value, str):
        raise TypeError("A CSV cell is text, a whole number, a Decimal or a day")
    text = value.replace("\x00", "")  # a NUL ends the text in some readers
    return f"{GUARD}{text}" if is_risky(text) else text


def csv_text(rows: Iterable[Sequence[Cell]]) -> str:
    """The rows as one CSV text, every cell made safe."""
    out = io.StringIO(newline="")
    writer = csv.writer(out, quoting=csv.QUOTE_MINIMAL, lineterminator="\r\n")
    for row in rows:
        writer.writerow([safe_cell(cell) for cell in row])
    return out.getvalue()


def csv_bytes(rows: Iterable[Sequence[Cell]]) -> bytes:
    """The rows as a CSV file's bytes: UTF-8 with a byte order mark, for Excel."""
    return csv_text(rows).encode("utf-8-sig")
