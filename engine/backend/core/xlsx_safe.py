"""Excel files that are safe to open (PLAN-V40 T6-6, choice 49): PLAN-V35's rule for CSV files
(`csv_safe.py`), for a real Excel file.

In an Excel file each cell has a kind, and words run as a formula only in a cell whose kind is
"formula". `openpyxl` picks that kind by itself for any text that starts with `=`, so a company
name typed as `=HYPERLINK(...)` would become a live formula. So every cell of words the engine
writes into an Excel file goes through `put_text`:

- **The cell's kind is always text,** whatever its first character.
- **Text a spreadsheet could read as a formula** (`csv_safe.is_risky`: it starts with `=`, `+`,
  `-`, `@`, a tab or a return, after any spaces or characters nobody sees) is also marked "keep
  as text" (Excel's quote prefix), so it stays text when someone edits the cell. The words
  aren't changed: no `'` is added, as a CSV needs.
- **Characters an Excel file can't hold** are left out, and the text is cut at a cell's limit, so
  a strange character in a note can't stop an export: control characters, half of a pair that
  lost its other half (a lone surrogate), and U+FFFE and U+FFFF, which no XML file may hold
  (PLAN-V40 T6-7: with one of them the file was made, and nobody could open it).

A number or a day the code made is written by the caller as it is: it can't hold a formula.
"""

import re
from typing import Final

from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE, Cell

from core.csv_safe import is_risky

TEXT_MAX: Final = 32_767  # the most characters one Excel cell holds
TEXT_KIND: Final = "s"  # openpyxl's name for a cell of text
# What XML can't hold and openpyxl's own list misses: a lone surrogate, U+FFFE and U+FFFF.
NOT_XML: Final = re.compile(r"[\ud800-\udfff\ufffe\uffff]")


def clean(text: str) -> str:
    """Words as a cell can hold them: no character Excel can't keep, and no longer than a cell."""
    return NOT_XML.sub("", str(ILLEGAL_CHARACTERS_RE.sub("", text)))[:TEXT_MAX]


def put_text(cell: Cell, text: str | None) -> None:
    """Writes words into a cell as text, never as a formula (see the module text). None or
    nothing leaves the cell empty."""
    words = clean(text) if text else ""
    if not words:
        cell.value = None
        return
    cell.value = words
    cell.data_type = TEXT_KIND  # after the value: openpyxl made "=..." a formula just above
    if is_risky(words):
        cell.quotePrefix = True
