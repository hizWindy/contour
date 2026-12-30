"""Export to Excel (PLAN-V40 T6-6, choices 47 to 49): the key projects list as a real Excel file
with two sheets. It replaces PLAN-V38's CSV (T2-5), which couldn't hold colours, widths or bold.

- **"Key projects",** to read and to print: the title, the next meeting's day, when the HubSpot
  copy was made, who exported it and "Has client names: keep it inside Contour"; four totals;
  then each group under a Navy band, and each section under a tinted heading with its count and
  total, its rows and a Total row. A section with no projects says "No projects here yet." It
  has 13 columns: the sheet's 14 less Section, which the headings show.
- **"Data",** one plain table for filters and pivot tables: the 14 columns of the old CSV, a
  header row and one row a project, with no totals.
- **Cells are real values.** Money is a number in dollars, shown like 4,930,000. A day is a
  date, shown like 9 Dec 2026. A Total is a number code wrote, the same sum the page shows: it
  is never a formula, so the file can't disagree with the page. A row with no value has an empty
  cell and adds nothing.
- **Flags are words,** in a short line of their own under the row, so the row's cells stay real
  values: "Talk first" under the company, "Date passed" under the date that passed and "Late"
  under a late action's day. They are Terracotta, and still read in a black-and-white print.
- **It prints well:** A4, on its side, one page wide, with the header row on each page. The
  rows above the list stay in view when you scroll. Long text wraps, and each column has a set
  width. The colours are DESIGN.md's.
- **Every cell of words goes through `core/xlsx_safe.py`:** text that starts with `=`, `+`, `-`
  or `@` is written as text on both sheets, never as a formula (PLAN-V35's rule).
- **It carries client names,** so only a person with a tick may make it, it downloads, and it is
  never kept by a browser or emailed. It is the whole list: the page's filters are the website's.

Building the file is work for a thread (`content`): the route never does it on the event loop.
"""

import io
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Final

from openpyxl import Workbook
from openpyxl.cell.cell import Cell
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.properties import PageSetupProperties
from openpyxl.worksheet.worksheet import Worksheet

from apps.strategy_meeting.cycle import MELBOURNE
from apps.strategy_meeting.meeting_words import clock_words, day_words
from apps.strategy_meeting.schemas import (
    StrategyProjectOut,
    StrategyProjectsOut,
    StrategySectionOut,
)
from core.xlsx_safe import put_text

MEDIA_TYPE: Final = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
TITLE: Final = "Contour Key Project Strategy Meetings"
SHEET: Final = "Key projects"
DATA_SHEET: Final = "Data"
KEEP_INSIDE: Final = "Has client names: keep it inside Contour"
NO_COPY: Final = "From HubSpot: no copy yet"
NO_PROJECTS: Final = "No projects here yet."
TOTAL: Final = "Total"
TALK_FIRST: Final = "Talk first"
DATE_PASSED: Final = "Date passed"
LATE: Final = "Late"

# The first sheet's 13 columns, each with its width in Excel's units (about one character).
COLUMNS: Final[tuple[tuple[str, int], ...]] = (
    ("Company", 20),
    ("Project", 24),
    ("Location", 13),
    ("Value (A$)", 14),
    ("Strategy by", 13),
    ("Contract by", 13),
    ("Rating", 8),
    ("Status update", 40),
    ("Next action", 28),
    ("Action due", 13),
    ("Action owner", 14),
    ("BD rep", 14),
    ("CR rep", 14),
)
WIDTH: Final = len(COLUMNS)
# The Data sheet's 14 columns: Section, then the same 13.
HEADER: Final[tuple[str, ...]] = ("Section", *(name for name, _ in COLUMNS))
SECTION_WIDTH: Final = 34
# Where a row's values sit on the first sheet (1 is column A).
COMPANY, VALUE, STRATEGY, CONTRACT, RATING, ACTION_DUE = 1, 4, 5, 6, 7, 10

MONEY: Final = "#,##0"  # 4,930,000
MONEY_SIGN: Final = '"A$"#,##0'  # A$4,930,000
DAY: Final = "d mmm yyyy"  # 9 Dec 2026

# The first sheet's rows: the title's four lines, a gap, the four totals, a gap, the header.
TOTALS_ROW: Final = 6
HEADER_ROW: Final = 10
# The four totals' columns: first and last (1 is column A).
BOXES: Final[tuple[tuple[int, int], ...]] = ((1, 3), (4, 7), (8, 8), (9, 13))

# DESIGN.md's colours ("Colour", and the Strategy meeting's three section marks).
NAVY: Final = "233A56"
CARD: Final = "FBFBF8"
STONE: Final = "E5E8DB"
PAGE: Final = "F4F5EF"
INK: Final = "26231B"
QUIET: Final = "5C584E"
TERRACOTTA: Final = "B4412D"
LINE: Final = "E3E5DA"
EDGE: Final = "C9CDBC"
# A section's heading: its tint and its mark, by its quarter (None: Focus follow-up).
SECTION_COLOURS: Final[dict[str | None, tuple[str, str]]] = {
    "this": ("F8ECE8", "B4412D"),
    "next": ("F6EEDF", "A8742A"),
    None: ("E7EEF5", "4F7FAE"),
}

FONT: Final = "Calibri"
WRAP: Final = Alignment(wrap_text=True, vertical="top")
TOP: Final = Alignment(vertical="top")
RIGHT: Final = Alignment(horizontal="right", vertical="top")
MIDDLE: Final = Alignment(vertical="center")
THIN: Final = Side(style="thin", color=LINE)
ROW_LINE: Final = Border(bottom=THIN)
BOX_EDGE: Final = Side(style="thin", color=EDGE)
TOTAL_LINE: Final = Border(top=Side(style="thin", color=INK))

type Value = str | int | Decimal | date | None


def _font(*, size: float = 10, bold: bool = False, colour: str = INK, italic: bool = False) -> Font:
    return Font(name=FONT, size=size, bold=bold, color=colour, italic=italic)


def _fill(colour: str) -> PatternFill:
    return PatternFill(fill_type="solid", start_color=colour, end_color=colour)


# A total's three lines: its name, its number and what is under it.
BOX_FONTS: Final = (
    _font(size=9, colour=QUIET),
    _font(size=14, bold=True),
    _font(size=9, colour=QUIET),
)


def dollars(cents: int | None) -> int | Decimal | None:
    """Whole cents as dollars, exact: a whole number when there are no cents (nearly always),
    like 2100000, else like 2100000.50. Excel shows either as 2,100,000 or 2,100,001."""
    if cents is None:
        return None
    whole, part = divmod(cents, 100)
    return whole if part == 0 else Decimal(cents) / 100


def count_words(count: int) -> str:
    return f"{count} {'project' if count == 1 else 'projects'}"


def moment_words(moment: datetime) -> str:
    """A moment in Melbourne, as the title says it: "Tue 22 Dec 2026, 9:00 am"."""
    local = moment.astimezone(MELBOURNE)
    return f"{day_words(local.date())}, {clock_words(local.time())}"


def file_name(today: date) -> str:
    return f"key-projects-{today.isoformat()}.xlsx"


def headers(today: date) -> dict[str, str]:
    """A download, never kept by a browser or a proxy, and never read as another type."""
    return {
        "Content-Disposition": f'attachment; filename="{file_name(today)}"',
        "Cache-Control": "no-store, private",
        "Pragma": "no-cache",
        "X-Content-Type-Options": "nosniff",
    }


# --- Cells ---------------------------------------------------------------------------------------


def _cell(sheet: Worksheet, row: int, column: int) -> Cell:
    found = sheet.cell(row=row, column=column)
    if not isinstance(found, Cell):  # a merged cell's other half: never written here
        raise TypeError("This cell is part of a merged one")
    return found


def _put(
    sheet: Worksheet,
    row: int,
    column: int,
    value: Value,
    *,
    font: Font | None = None,
    fill: PatternFill | None = None,
    align: Alignment = TOP,
    number: str | None = None,
    border: Border | None = None,
) -> None:
    """One cell: words as text (`put_text`), a number or a day as it is, with its look."""
    cell = _cell(sheet, row, column)
    if isinstance(value, str):
        put_text(cell, value)
    else:
        cell.value = value
        if isinstance(value, date):
            cell.number_format = number or DAY
        elif value is not None and number is not None:
            cell.number_format = number
    cell.font = font or _font()
    cell.alignment = align
    if fill is not None:
        cell.fill = fill
    if border is not None:
        cell.border = border


def _band(sheet: Worksheet, row: int, fill: PatternFill, border: Border | None = None) -> None:
    """A row's 13 cells in one colour."""
    for column in range(1, WIDTH + 1):
        cell = _cell(sheet, row, column)
        cell.fill = fill
        if border is not None:
            cell.border = border


def _merge(sheet: Worksheet, row: int, first: int, last: int) -> None:
    if last > first:
        sheet.merge_cells(start_row=row, start_column=first, end_row=row, end_column=last)


# --- The first sheet -----------------------------------------------------------------------------


@dataclass(frozen=True)
class _Box:
    label: str
    value: Value
    under: str


def _title(sheet: Worksheet, page: StrategyProjectsOut, exported_by: str | None) -> None:
    copied = (
        f"From HubSpot, up to date {moment_words(page.copied_at)}" if page.copied_at else NO_COPY
    )
    who = f"Exported by {exported_by.strip()} · {KEEP_INSIDE}" if exported_by else KEEP_INSIDE
    lines: tuple[tuple[str, Font], ...] = (
        (TITLE, _font(size=16, bold=True, colour=NAVY)),
        (f"For the meeting on {moment_words(page.meeting_at)}", _font(colour=QUIET)),
        (copied, _font(colour=QUIET)),
        (who, _font(colour=QUIET)),
    )
    for row, (words, font) in enumerate(lines, start=1):
        _put(sheet, row, 1, words, font=font, align=MIDDLE)
        _merge(sheet, row, 1, WIDTH)
    sheet.row_dimensions[1].height = 24


def _box_edge(column: int, first: int, last: int, line: int) -> Border:
    """A total's outline: each of its cells draws the sides it is on. `line`: 0 is its top."""
    return Border(
        left=BOX_EDGE if column == first else None,
        right=BOX_EDGE if column == last else None,
        top=BOX_EDGE if line == 0 else None,
        bottom=BOX_EDGE if line == len(BOX_FONTS) - 1 else None,
    )


def _boxes(sheet: Worksheet, page: StrategyProjectsOut) -> None:
    """The four totals: this quarter, each group, and the projects to talk about first."""
    # Each company once, in the cards' order: two projects of one company are one name.
    names = ", ".join(dict.fromkeys(card.company_name or card.deal_name for card in page.cards))
    boxes = [
        _Box(
            "This quarter, BD and CR",
            dollars(page.this_quarter.total_cents),
            count_words(page.this_quarter.count),
        ),
        *(
            _Box(group.name, dollars(group.total_cents), count_words(group.count))
            for group in page.groups
        ),
        _Box("Talk about these first", count_words(len(page.cards)), names),
    ]
    fill = _fill(CARD)
    for box, (first, last) in zip(boxes, BOXES, strict=False):
        rows = zip((box.label, box.value, box.under), BOX_FONTS, strict=True)
        for offset, (value, font) in enumerate(rows):
            row = TOTALS_ROW + offset

            for column in range(first + 1, last + 1):
                other = _cell(sheet, row, column)
                other.border, other.fill = _box_edge(column, first, last, offset), fill
            _put(
                sheet,
                row,
                first,
                value,
                font=font,
                fill=fill,
                align=Alignment(horizontal="left", vertical="top", wrap_text=True),
                number=MONEY_SIGN,
                border=_box_edge(first, first, last, offset),
            )
            _merge(sheet, row, first, last)


def _header(sheet: Worksheet) -> None:
    fill = _fill(STONE)
    for column, (name, width) in enumerate(COLUMNS, start=1):
        _put(sheet, HEADER_ROW, column, name, font=_font(bold=True), fill=fill, align=WRAP)
        sheet.column_dimensions[get_column_letter(column)].width = width


def _project(sheet: Worksheet, row: int, project: StrategyProjectOut) -> int:
    """A project's row, and its flags under it when it has any. The next free row."""
    action = project.next_action
    values: tuple[Value, ...] = (
        project.company_name,
        project.deal_name,
        project.location,
        dollars(project.amount_cents),
        project.strategy_on,
        project.close_on,
        project.rating,
        project.status,
        action.what if action is not None else None,
        action.due_on if action is not None else None,
        action.owner.name if action is not None and action.owner is not None else None,
        project.bd_rep.name if project.bd_rep is not None else None,
        project.cr_rep.name if project.cr_rep is not None else None,
    )
    flags: dict[int, str] = {}
    if project.talk_first:
        flags[COMPANY] = TALK_FIRST
    if project.date_passed:
        flags[STRATEGY if project.date_kind == "strategy" else CONTRACT] = DATE_PASSED
    if action is not None and action.late:
        flags[ACTION_DUE] = LATE
    line = None if flags else ROW_LINE  # the line sits under the flags when there are any
    for column, value in enumerate(values, start=1):
        _put(
            sheet,
            row,
            column,
            value,
            align=RIGHT if column in (VALUE, RATING) else WRAP,
            number=MONEY if column == VALUE else None,
            border=line,
        )
    if not flags:
        return row + 1
    for column in range(1, WIDTH + 1):
        _put(
            sheet,
            row + 1,
            column,
            flags.get(column),
            font=_font(size=8, bold=True, colour=TERRACOTTA),
            border=ROW_LINE,
        )
    return row + 2


def _section(sheet: Worksheet, row: int, section: StrategySectionOut) -> int:
    """A section: its tinted heading with its count and total, its rows and its Total row."""
    tint, mark = SECTION_COLOURS[section.quarter]
    fill = _fill(tint)
    _band(sheet, row, fill)
    _put(sheet, row, 1, section.name, font=_font(bold=True, colour=mark), fill=fill)
    _merge(sheet, row, 1, 3)
    _put(
        sheet,
        row,
        VALUE,
        dollars(section.total_cents),
        font=_font(bold=True),
        fill=fill,
        align=RIGHT,
        number=MONEY_SIGN,
    )
    _put(sheet, row, VALUE + 1, count_words(section.count), font=_font(colour=QUIET), fill=fill)
    _merge(sheet, row, VALUE + 1, VALUE + 2)
    row += 1
    if not section.projects:
        _put(sheet, row, 1, NO_PROJECTS, font=_font(colour=QUIET, italic=True), border=ROW_LINE)
        _merge(sheet, row, 1, WIDTH)
        return row + 1
    for project in section.projects:
        row = _project(sheet, row, project)
    total_fill = _fill(PAGE)
    _band(sheet, row, total_fill, TOTAL_LINE)
    _put(
        sheet,
        row,
        1,
        TOTAL,
        font=_font(bold=True),
        fill=total_fill,
        border=TOTAL_LINE,
    )
    _put(
        sheet,
        row,
        VALUE,
        dollars(section.total_cents),
        font=_font(bold=True),
        fill=total_fill,
        align=RIGHT,
        number=MONEY,
        border=TOTAL_LINE,
    )
    return row + 1


def _list(sheet: Worksheet, page: StrategyProjectsOut) -> None:
    """Each group under its Navy band, section by section, in the page's order."""
    row = HEADER_ROW + 1
    navy = _fill(NAVY)
    for group in page.groups:
        _band(sheet, row, navy)
        _put(sheet, row, 1, group.name, font=_font(size=11, bold=True, colour=CARD), fill=navy)
        _merge(sheet, row, 1, 3)
        _put(
            sheet,
            row,
            VALUE,
            dollars(group.total_cents),
            font=_font(bold=True, colour=CARD),
            fill=navy,
            align=RIGHT,
            number=MONEY_SIGN,
        )
        _put(sheet, row, VALUE + 1, count_words(group.count), font=_font(colour=CARD), fill=navy)
        _merge(sheet, row, VALUE + 1, VALUE + 2)
        row += 1
        for section in group.sections:
            row = _section(sheet, row, section)
        row += 1  # a gap before the next group


def _printing(sheet: Worksheet, *, header_row: int) -> None:
    """A4, on its side, one page wide, as many pages long as it needs, with the header row on
    each page and the page's number at the foot."""
    sheet.page_setup.orientation = "landscape"
    sheet.page_setup.paperSize = sheet.PAPERSIZE_A4
    sheet.page_setup.fitToWidth = 1
    sheet.page_setup.fitToHeight = 0
    sheet.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
    sheet.print_title_rows = f"{header_row}:{header_row}"
    sheet.page_margins.left = sheet.page_margins.right = 0.4
    sheet.page_margins.top = sheet.page_margins.bottom = 0.5
    if sheet.oddFooter is not None:
        sheet.oddFooter.center.text = "Page &P of &N"


def _first_sheet(sheet: Worksheet, page: StrategyProjectsOut, exported_by: str | None) -> None:
    sheet.title = SHEET
    sheet.sheet_view.showGridLines = False
    _title(sheet, page, exported_by)
    _boxes(sheet, page)
    _header(sheet)
    _list(sheet, page)
    sheet.freeze_panes = f"A{HEADER_ROW + 1}"  # the header and what is above it stay in view
    _printing(sheet, header_row=HEADER_ROW)


# --- The Data sheet ------------------------------------------------------------------------------


def data_rows(page: StrategyProjectsOut) -> list[Sequence[Value]]:
    """One row a project, in the page's order: the section's name, then the 13 columns."""
    found: list[Sequence[Value]] = []
    for group in page.groups:
        for section in group.sections:
            for project in section.projects:
                action = project.next_action
                found.append(
                    (
                        section.name,
                        project.company_name,
                        project.deal_name,
                        project.location,
                        dollars(project.amount_cents),
                        project.strategy_on,
                        project.close_on,
                        project.rating,
                        project.status,
                        action.what if action is not None else None,
                        action.due_on if action is not None else None,
                        action.owner.name
                        if action is not None and action.owner is not None
                        else None,
                        project.bd_rep.name if project.bd_rep is not None else None,
                        project.cr_rep.name if project.cr_rep is not None else None,
                    )
                )
    return found


def _data_sheet(sheet: Worksheet, page: StrategyProjectsOut) -> None:
    """One plain table: a header row and one row a project, with no totals."""
    fill = _fill(STONE)
    widths = (SECTION_WIDTH, *(width for _, width in COLUMNS))
    for column, (name, width) in enumerate(zip(HEADER, widths, strict=True), start=1):
        _put(sheet, 1, column, name, font=_font(bold=True), fill=fill)
        sheet.column_dimensions[get_column_letter(column)].width = width
    rows = data_rows(page)
    for row, values in enumerate(rows, start=2):
        for column, value in enumerate(values, start=1):
            _put(sheet, row, column, value, number=MONEY if column == VALUE + 1 else None)
    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = f"A1:{get_column_letter(len(HEADER))}{len(rows) + 1}"
    _printing(sheet, header_row=1)


# --- The file ------------------------------------------------------------------------------------


def workbook(page: StrategyProjectsOut, *, exported_by: str | None = None) -> Workbook:
    """The Excel file for the list as the page has it (see the module text). `exported_by`: the
    signed-in person's name. None (sign-in is off): the line leaves it out."""
    book = Workbook()
    first = book.active
    if not isinstance(first, Worksheet):  # a new workbook always starts with one sheet
        raise TypeError("The workbook has no first sheet")
    _first_sheet(first, page, exported_by)
    _data_sheet(book.create_sheet(DATA_SHEET), page)
    book.properties.title = TITLE
    book.properties.creator = "Contour HQ"
    return book


def content(page: StrategyProjectsOut, *, exported_by: str | None = None) -> bytes:
    """The file's bytes. It takes a moment, so the route runs it in a thread."""
    out = io.BytesIO()
    workbook(page, exported_by=exported_by).save(out)
    return out.getvalue()
