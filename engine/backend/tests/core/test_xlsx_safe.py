"""Words in an Excel file stay words (PLAN-V40 T6-6, choice 49): a cell that starts with `=`, `+`,
`-` or `@` is text after the file is saved and opened again, never a formula. Made-up text only.
"""

import io
import zipfile

import pytest
from openpyxl import Workbook, load_workbook
from openpyxl.cell.cell import Cell

from core.xlsx_safe import TEXT_MAX, clean, put_text

RISKY = (
    "=1+1",
    '=HYPERLINK("http://example.test","Open")',
    "+61 3 5550 0000",
    "-5 on the plan",
    "@sample",
    "  =2+2",  # after spaces
    "\t=3",  # after a tab
    "\u200b=4",  # after a character nobody sees
)
PLAIN = ("Northwind", "Jo Sample", "3 - 5 floors", "a = b", "info@example.test")


def saved(texts: tuple[str | None, ...]) -> tuple[list[Cell], str]:
    """The texts written down column A, then the file saved and opened again: its cells, and
    the sheet as the file holds it."""
    book = Workbook()
    sheet = book.active
    assert sheet is not None
    for row, text in enumerate(texts, start=1):
        cell = sheet.cell(row=row, column=1)
        assert isinstance(cell, Cell)
        put_text(cell, text)
    out = io.BytesIO()
    book.save(out)
    again = load_workbook(io.BytesIO(out.getvalue())).active
    assert again is not None
    cells = [again.cell(row=row, column=1) for row in range(1, len(texts) + 1)]
    with zipfile.ZipFile(io.BytesIO(out.getvalue())) as parts:
        xml = parts.read("xl/worksheets/sheet1.xml").decode()
    return [cell for cell in cells if isinstance(cell, Cell)], xml


def test_openpyxl_alone_would_make_a_formula() -> None:
    """Why the rule is needed: text that starts with `=` becomes a formula by itself."""
    sheet = Workbook().active
    assert sheet is not None
    cell = sheet.cell(row=1, column=1)
    cell.value = "=1+1"
    assert cell.data_type == "f"


def test_text_that_looks_like_a_formula_is_kept_as_text() -> None:
    cells, xml = saved(RISKY)
    assert [cell.value for cell in cells] == list(RISKY)  # the words aren't changed
    assert {cell.data_type for cell in cells} == {"s"}  # text, never a formula
    assert all(cell.quotePrefix for cell in cells)  # and it stays text when someone edits it
    assert "<f>" not in xml and "<f " not in xml  # the file holds no formula at all


def test_plain_text_is_text_with_no_mark() -> None:
    cells, xml = saved(PLAIN)
    assert [cell.value for cell in cells] == list(PLAIN)
    assert {cell.data_type for cell in cells} == {"s"}
    assert not any(cell.quotePrefix for cell in cells)
    assert "<f>" not in xml


def test_what_a_cell_cant_hold_is_left_out() -> None:
    assert clean("Lay\x00out \x01agreed.\x0b") == "Layout agreed."
    assert clean("Line one\nLine two\tend") == "Line one\nLine two\tend"  # these are kept
    assert len(clean("x" * (TEXT_MAX + 50))) == TEXT_MAX
    cells, _ = saved(("=\x001+1", None, "", "\x01"))
    assert (cells[0].value, cells[0].data_type) == ("=1+1", "s")
    assert [cell.value for cell in cells[1:]] == [None, None, None]


@pytest.mark.parametrize("text", RISKY)
def test_each_risky_start_alone(text: str) -> None:
    (cell,), xml = saved((text,))
    assert (cell.value, cell.data_type, cell.quotePrefix) == (text, "s", True)
    assert "<f>" not in xml
