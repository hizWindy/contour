"""Export to Excel through the real route (PLAN-V40 T6-6, choices 47 to 49), on the made-up list
of `key_world.py`. Each test opens the file with `openpyxl`, as Excel would:

- two sheets: "Key projects" with each section's rows and a Total equal to the page's sum, and
  "Data" with one row a project;
- money as numbers and days as dates;
- the header that stays in view, and A4 on its side, one page wide;
- "Talk first", "Date passed" and "Late" in words;
- a cell that starts with `=`, `+`, `-` or `@` kept as text on both sheets;
- 403 without a tick, and no caching.

Made-up names only.
"""

import io
import zipfile
from datetime import datetime
from typing import Any

import httpx
import pytest
from openpyxl import load_workbook
from openpyxl.cell.cell import Cell
from openpyxl.workbook import Workbook
from openpyxl.worksheet.worksheet import Worksheet
from sqlalchemy import update

from apps.strategy_meeting import export
from core.hubspot.models import HubSpotCompany, HubSpotDeal
from tests.core.auth_world import World
from tests.strategy_meeting.helpers import API, as_person
from tests.strategy_meeting.key_world import key_list

pytestmark = pytest.mark.integration

EXPORT = f"{API}/projects/export"
PROJECTS = f"{API}/projects"
LINK = '=HYPERLINK("http://example.test")'
PLUS = "+61 3 5550 0000: call back"
MINUS = "-Northwind HQ"
AT = "@Northwind store"
SECTIONS = (
    "To handover/strategy this quarter",
    "To handover/strategy next quarter",
    "Focus follow-up projects",
    "To contract this quarter",
    "To contract next quarter",
)
GROUPS = ("Business development", "Client relations")
FLAGS = (export.TALK_FIRST, export.DATE_PASSED, export.LATE)


async def risky_names(world: World) -> None:
    """Names typed to run as a formula in a spreadsheet, one for each risky start."""
    async with world.factory() as db:
        await db.execute(
            update(HubSpotCompany).where(HubSpotCompany.hubspot_id == "102").values(name=LINK)
        )
        for deal_id, values in (
            ("9", {"next_step": PLUS}),
            ("13", {"name": MINUS}),
            ("11", {"name": AT}),
        ):
            await db.execute(
                update(HubSpotDeal).where(HubSpotDeal.hubspot_deal_id == deal_id).values(**values)
            )
        await db.commit()


def opened(answer: httpx.Response) -> tuple[Worksheet, Worksheet]:
    book: Workbook = load_workbook(io.BytesIO(answer.content))
    assert book.sheetnames == ["Key projects", "Data"]
    first, data = book["Key projects"], book["Data"]
    assert isinstance(first, Worksheet) and isinstance(data, Worksheet)
    return first, data


def values(sheet: Worksheet, row: int) -> list[Any]:
    return [sheet.cell(row=row, column=column).value for column in range(1, sheet.max_column + 1)]


def at(sheet: Worksheet, row: int, column: int) -> Cell:
    """A cell that holds a value of its own (not the rest of a merged one)."""
    cell = sheet.cell(row=row, column=column)
    assert isinstance(cell, Cell)
    return cell


def row_of(sheet: Worksheet, project: str) -> int:
    """The first sheet's row for a project, by its name."""
    return next(
        row
        for row in range(export.HEADER_ROW + 1, sheet.max_row + 1)
        if values(sheet, row)[1] == project
    )


def sections_of(sheet: Worksheet) -> dict[str, dict[str, Any]]:
    """The first sheet's list, read back: each section's heading, its rows, their flags and its
    Total, by the section's name."""
    found: dict[str, dict[str, Any]] = {}
    now: dict[str, Any] = {}
    for row in range(export.HEADER_ROW + 1, sheet.max_row + 1):
        cells = values(sheet, row)
        first = cells[0]
        if first in SECTIONS:
            now = {"heading": cells, "rows": [], "flags": {}, "total": None, "empty": False}
            found[str(first)] = now
        elif first in GROUPS or not any(cell is not None for cell in cells):
            continue
        elif first == export.TOTAL:
            now["total"] = cells
        elif first == export.NO_PROJECTS:
            now["empty"] = True
        elif cells[1] is None:  # a line of flags, under the row before it
            assert {cell for cell in cells if cell is not None} <= set(FLAGS)
            now["flags"][now["rows"][-1][1]] = cells
        else:
            now["rows"].append(cells)
    return found


async def test_the_file_has_two_sheets_with_each_sections_rows_and_its_total(
    world: World,
) -> None:
    await key_list(world)
    async with as_person(world, "jo.sample") as browser:
        answer = await browser.get(EXPORT)
        page = (await browser.get(PROJECTS)).json()
    assert answer.status_code == 200, answer.text
    assert answer.headers["content-type"] == export.MEDIA_TYPE
    assert answer.headers["content-disposition"] == (
        'attachment; filename="key-projects-2026-12-17.xlsx"'
    )
    sheet, data = opened(answer)

    # The top: the title, the meeting, the HubSpot copy and who exported it.
    assert [sheet.cell(row=row, column=1).value for row in range(1, 5)] == [
        "Contour Key Project Strategy Meetings",
        "For the meeting on Tue 22 Dec 2026, 9:00 am",
        "From HubSpot, up to date Thu 17 Dec 2026, 6:00 am",
        "Exported by Jo Sample · Has client names: keep it inside Contour",
    ]
    # The four totals: a name, a number and what is under it.
    boxes = {
        column: [sheet.cell(row=row, column=column).value for row in range(6, 9)]
        for column in (1, 4, 8, 9)
    }
    assert boxes == {
        1: ["This quarter, BD and CR", 3_300_000, "3 projects"],
        4: ["Business development", 5_100_000, "3 projects"],
        8: ["Client relations", 2_050_000, "2 projects"],
        9: ["Talk about these first", "4 projects", "Northwind, Northwind Labs"],
    }
    assert sheet.cell(row=7, column=1).number_format == '"A$"#,##0'
    # The header row: 13 columns, the sheet's 14 less Section.
    assert values(sheet, export.HEADER_ROW) == [name for name, _ in export.COLUMNS]
    assert sheet.max_column == 13

    found = sections_of(sheet)
    assert list(found) == list(SECTIONS)  # the page's order, under their groups
    assert {name: [row[1] for row in section["rows"]] for name, section in found.items()} == {
        "To handover/strategy this quarter": ["Northwind level 3", "Northwind fit-out"],
        "To handover/strategy next quarter": [],
        "Focus follow-up projects": ["Northwind HQ"],
        "To contract this quarter": ["Northwind warehouse"],
        "To contract next quarter": ["Northwind store"],
    }
    # Each section's Total is a number, the sum of its rows, and the page's own sum.
    on_page = {
        section["name"]: section for group in page["groups"] for section in group["sections"]
    }
    for name, section in found.items():
        cents, count = on_page[name]["total_cents"], on_page[name]["count"]
        assert section["heading"][3] == cents // 100
        assert section["heading"][4] == f"{count} project" + ("" if count == 1 else "s")
        if not section["rows"]:
            assert (section["empty"], section["total"]) == (True, None)  # "No projects here yet."
            continue
        total = section["total"][3]
        assert isinstance(total, int) and not isinstance(total, bool)
        assert total == cents // 100 == sum(row[3] or 0 for row in section["rows"])
    assert found["To handover/strategy this quarter"]["total"][3] == 2_100_000  # one has no value
    assert found["To handover/strategy next quarter"]["heading"][3] == 0

    # A row: money as a number, days as dates, and the rest as words.
    (level3, fit_out) = found["To handover/strategy this quarter"]["rows"]
    assert fit_out == [
        "Northwind",
        "Northwind fit-out",
        "Melbourne",
        2_100_000,
        datetime(2026, 12, 22),
        datetime(2027, 2, 1),
        3,
        None,
        "Send the test fit",
        None,
        None,
        "Jo Sample",
        None,
    ]
    assert level3[3] is None  # no value: an empty cell
    (warehouse,) = found["To contract this quarter"]["rows"]
    assert warehouse[8:11] == ["Send the handover pack", datetime(2026, 12, 10), "Sam Sample"]
    row = row_of(sheet, "Northwind fit-out")
    money, strategy, contract = (at(sheet, row, column) for column in (4, 5, 6))
    assert (money.data_type, money.number_format) == ("n", "#,##0")  # shown like 2,100,000
    assert (strategy.is_date, strategy.number_format) == (True, "d mmm yyyy")  # 22 Dec 2026
    assert (contract.is_date, contract.number_format) == (True, "d mmm yyyy")

    # Flags are words, under the cell they are about.
    flags = {
        name: flagged for section in found.values() for name, flagged in section["flags"].items()
    }
    assert set(flags) == {
        "Northwind level 3",
        "Northwind warehouse",
        "Northwind HQ",
        "Northwind store",
    }
    assert (flags["Northwind level 3"][0], flags["Northwind level 3"][5]) == (
        "Talk first",
        "Date passed",  # under Contract by: its contract date passed on 5 Dec
    )
    assert flags["Northwind level 3"][4] is None  # and nothing under Strategy by
    assert (flags["Northwind warehouse"][0], flags["Northwind warehouse"][9]) == (
        "Talk first",
        "Late",  # under Action due: its action was due on 10 Dec
    )
    flag_row = row - 1  # level 3's flags sit between its row and the fit-out's
    assert values(sheet, flag_row)[0] == "Talk first"
    assert str(sheet.cell(row=flag_row, column=1).font.color.rgb).endswith("B4412D")  # Terracotta

    # The Data sheet: the sheet's 14 columns, one row a project, and no totals.
    assert values(data, 1) == list(export.HEADER) and len(export.HEADER) == 14
    assert data.max_row == 6
    assert [(values(data, row)[0], values(data, row)[2]) for row in range(2, 7)] == [
        ("To handover/strategy this quarter", "Northwind level 3"),
        ("To handover/strategy this quarter", "Northwind fit-out"),
        ("Focus follow-up projects", "Northwind HQ"),
        ("To contract this quarter", "Northwind warehouse"),
        ("To contract next quarter", "Northwind store"),
    ]
    assert values(data, 3) == ["To handover/strategy this quarter", *fit_out]
    assert (at(data, 3, 5).data_type, at(data, 3, 5).number_format) == ("n", "#,##0")
    assert at(data, 3, 6).is_date and at(data, 3, 7).is_date


async def test_the_header_stays_in_view_and_it_prints_on_a4_on_its_side(world: World) -> None:
    await key_list(world)
    async with as_person(world, "jo.sample") as browser:
        sheet, data = opened(await browser.get(EXPORT))
    # The header row stays in view when you scroll, and repeats on each printed page.
    assert sheet.freeze_panes == "A11" and export.HEADER_ROW == 10
    assert sheet.print_title_rows == "$10:$10"
    assert (data.freeze_panes, data.print_title_rows) == ("A2", "$1:$1")
    assert data.auto_filter.ref == "A1:N6"  # filters on the plain table
    for page in (sheet, data):  # A4, on its side, one page wide and as long as it needs
        assert page.page_setup.orientation == "landscape"
        assert str(page.page_setup.paperSize) == "9"  # A4
        assert (page.page_setup.fitToWidth, page.page_setup.fitToHeight) == (1, 0)
        assert page.sheet_properties.pageSetUpPr is not None
        assert page.sheet_properties.pageSetUpPr.fitToPage is True
    # Each column has a set width, and long text wraps.
    widths = [sheet.column_dimensions[letter].width for letter in "ABCDEFGHIJKLM"]
    assert widths == [width for _, width in export.COLUMNS]
    row = row_of(sheet, "Northwind fit-out")
    assert sheet.cell(row=row, column=9).alignment.wrap_text is True
    # DESIGN.md's colours: a Stone header row, a Navy band for a group, a section's tint.
    assert str(sheet.cell(row=10, column=1).fill.start_color.rgb).endswith("E5E8DB")
    assert sheet.cell(row=10, column=1).font.bold is True
    assert (values(sheet, 11)[0], str(sheet.cell(row=11, column=1).fill.start_color.rgb)[-6:]) == (
        "Business development",
        "233A56",
    )
    assert (values(sheet, 12)[0], str(sheet.cell(row=12, column=1).fill.start_color.rgb)[-6:]) == (
        "To handover/strategy this quarter",
        "F8ECE8",
    )


async def test_a_cell_that_starts_like_a_formula_is_text_on_both_sheets(world: World) -> None:
    await key_list(world)
    await risky_names(world)
    async with as_person(world, "jo.sample") as browser:
        answer = await browser.get(EXPORT)
    assert answer.status_code == 200, answer.text
    sheet, data = opened(answer)
    for page in (sheet, data):
        cells = [cell for row in page.iter_rows() for cell in row if cell.value is not None]
        assert not [cell.coordinate for cell in cells if cell.data_type == "f"]  # no formula
        by_text = {cell.value: cell for cell in cells if isinstance(cell.value, str)}
        for words in (LINK, PLUS, MINUS, AT):  # as they were typed: nothing added, nothing run
            cell = by_text[words]
            assert (cell.data_type, cell.quotePrefix) == ("s", True), (page.title, words)
        assert by_text["Northwind"].quotePrefix is False  # plain words have no mark
    # The first sheet's totals name the company too, and stay text.
    assert sheet.cell(row=8, column=9).value == f"Northwind, {LINK}"
    # The file itself holds no formula anywhere: a Total is a number code wrote.
    with zipfile.ZipFile(io.BytesIO(answer.content)) as parts:
        for name in parts.namelist():
            if name.startswith("xl/worksheets/"):
                xml = parts.read(name).decode()
                assert "<f>" not in xml and "<f " not in xml, name


async def test_either_tick_may_export_and_nobody_else_and_it_is_never_cached(
    world: World,
) -> None:
    await key_list(world)
    async with as_person(world, "nina") as browser:  # no Strategy meeting tick
        answer = await browser.get(EXPORT)
    assert (answer.status_code, answer.json()["code"]) == (403, "feature_not_allowed")
    assert answer.headers["content-type"].startswith("application/problem+json")
    async with world.browser() as browser:  # not signed in
        assert (await browser.get(EXPORT)).status_code == 401
    for login, name in (("chair", "Chair Sample"), ("vera", "Vera Sample")):
        async with as_person(world, login) as browser:  # the Run tick, and a Viewer reading
            answer = await browser.get(EXPORT)
        assert answer.status_code == 200
        # Never kept by a browser or a proxy, and never read as another kind of file.
        assert answer.headers.get_list("cache-control") == ["no-store"]
        assert answer.headers["pragma"] == "no-cache"
        assert answer.headers["content-disposition"].endswith('.xlsx"')
        assert answer.headers["x-content-type-options"] == "nosniff"
        sheet, _ = opened(answer)
        assert sheet.cell(row=4, column=1).value == (
            f"Exported by {name} · Has client names: keep it inside Contour"
        )


async def test_with_sign_in_off_the_file_names_nobody(world: World) -> None:
    await key_list(world)
    world.settings(auth_required=False)
    async with world.browser() as browser:
        answer = await browser.get(EXPORT)
    assert answer.status_code == 200, answer.text
    sheet, _ = opened(answer)
    assert sheet.cell(row=4, column=1).value == "Has client names: keep it inside Contour"
