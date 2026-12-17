"""Export to Excel (PLAN-V38 T2-5, choice 17): the sheet's 14 columns, each section's total, a
cell that starts with `=` written as plain text, and 403 without a tick. Made-up names only."""

import csv
import io
from decimal import Decimal

import pytest
from sqlalchemy import update

from apps.strategy_meeting.export import HEADER
from core.hubspot.models import HubSpotCompany
from tests.core.auth_world import World
from tests.strategy_meeting.helpers import API, as_person
from tests.strategy_meeting.key_world import key_list

pytestmark = pytest.mark.integration

EXPORT = f"{API}/projects/export"


async def test_the_file_has_the_sheets_columns_and_each_sections_total(world: World) -> None:
    await key_list(world)
    async with world.factory() as db:  # a name typed to run as a formula in a spreadsheet
        await db.execute(
            update(HubSpotCompany)
            .where(HubSpotCompany.hubspot_id == "102")
            .values(name='=HYPERLINK("http://example.test")')
        )
        await db.commit()
    async with as_person(world, "jo.sample") as browser:
        answer = await browser.get(EXPORT)
    assert answer.status_code == 200, answer.text
    assert answer.headers["content-type"] == "text/csv; charset=utf-8"
    assert answer.headers["content-disposition"] == (
        'attachment; filename="key-projects-2026-12-17.csv"'
    )
    assert "no-store" in answer.headers["cache-control"]  # never kept by a browser
    assert answer.content.startswith(b"\xef\xbb\xbf")  # UTF-8 with its mark, for Excel
    rows = list(csv.reader(io.StringIO(answer.content.decode("utf-8-sig"))))
    assert rows[0] == list(HEADER) and len(HEADER) == 14
    assert all(len(row) == 14 for row in rows)
    assert [(row[0], row[2]) for row in rows[1:]] == [
        ("To handover/strategy this quarter", "Northwind level 3"),
        ("To handover/strategy this quarter", "Northwind fit-out"),
        ("To handover/strategy this quarter: total", ""),
        ("To handover/strategy next quarter: total", ""),
        ("Focus follow-up projects", "Northwind HQ"),
        ("Focus follow-up projects: total", ""),
        ("To contract this quarter", "Northwind warehouse"),
        ("To contract this quarter: total", ""),
        ("To contract next quarter", "Northwind store"),
        ("To contract next quarter: total", ""),
    ]
    totals = {row[0]: row[4] for row in rows if row[0].endswith(": total")}
    assert totals == {
        "To handover/strategy this quarter: total": "2100000.00",  # one row has no value
        "To handover/strategy next quarter: total": "0.00",
        "Focus follow-up projects: total": "3000000.00",
        "To contract this quarter: total": "1200000.00",
        "To contract next quarter: total": "850000.00",
    }
    by_project = {row[2]: row for row in rows[1:] if row[2]}
    # Each section's total is the sum of its rows.
    for section, total in totals.items():
        name = section.removesuffix(": total")
        values = [Decimal(row[4]) for row in rows[1:] if row[0] == name and row[4]]
        assert Decimal(total) == sum(values, Decimal(0))
    nine = by_project["Northwind fit-out"]
    assert nine == [
        "To handover/strategy this quarter",
        "Northwind",
        "Northwind fit-out",
        "Melbourne",
        "2100000.00",
        "2026-12-22",
        "2027-02-01",
        "3",
        "",
        "Send the test fit",
        "",
        "",
        "Jo Sample",
        "",
    ]
    assert by_project["Northwind level 3"][4] == ""  # no value: an empty cell
    warehouse = by_project["Northwind warehouse"]
    assert warehouse[1] == '\'=HYPERLINK("http://example.test")'  # plain text, never a formula
    assert warehouse[9:12] == ["Send the handover pack", "2026-12-10", "Sam Sample"]


async def test_either_tick_may_export_and_nobody_else(world: World) -> None:
    await key_list(world)
    async with as_person(world, "nina") as browser:  # no Strategy meeting tick
        answer = await browser.get(EXPORT)
    assert answer.status_code == 403
    assert answer.headers["content-type"].startswith("application/problem+json")
    for login in ("chair", "vera"):  # the Run tick, and a Viewer reading
        async with as_person(world, login) as browser:
            assert (await browser.get(EXPORT)).status_code == 200
