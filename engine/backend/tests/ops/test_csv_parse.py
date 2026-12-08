"""PLAN-V35 T4-2: reading the old tool's CSV file, without the database. Made-up names only."""

from datetime import date

import pytest

from apps.ops.csv_load import (
    CsvError,
    RowError,
    check_columns,
    guess_columns,
    parse_rows,
    read_cents,
    read_day,
    read_percent,
    read_sheet,
    read_stage,
)

FILE = (
    "Client,Site address,Status,Project Manager,Start,Agreed handover,Expected handover,"
    "Budget,Spent to date,% complete,Notes\r\n"
    'Northwind,"Level 3, 1 Sample Street, Melbourne",On site,Jo Sample,01/09/2026,18/12/2026,'
    '23/12/2026,"$1,200,000.00",650000,60%,Second floor first\r\n'
    "Sample Logistics Pty Ltd,2 Sample Road,Complete,,2026-05-01,2026-08-31,,480000,471000.5,1,\r\n"
    "\r\n"
    ",No client here,On site,,,,,,,,\r\n"
    "Sample Freight,3 Sample Lane,Painting,,,,,,,,\r\n"
    "Sample Legal,4 Sample Way,,,,31/02/2027,,,,,\r\n"
    "Sample Dental,5 Sample Court,,,,,,lots,,,\r\n"
    "Sample Vets,6 Sample Close,,,01/03/2027,01/02/2027,,,,,\r\n"
    "Sample Bakery,7 Sample Row,,,,,,,,140,\r\n"
)


def test_the_file_is_read_with_its_header_and_row_numbers() -> None:
    sheet = read_sheet(FILE.encode())
    assert sheet.header[:3] == ("Client", "Site address", "Status")
    assert len(sheet.rows) == 8  # the empty line isn't a row
    assert [number for number, _ in sheet.rows] == [2, 3, 5, 6, 7, 8, 9, 10]
    assert len(sheet.header_hash) == 64
    # The same header in another case and spacing is the same header.
    again = read_sheet(FILE.replace("Client,Site address", "CLIENT ,  site   Address").encode())
    assert again.header_hash == sheet.header_hash


def test_the_columns_are_guessed_from_their_names() -> None:
    sheet = read_sheet(FILE.encode())
    assert guess_columns(sheet.header) == {
        "client": "Client",
        "site": "Site address",
        "stage": "Status",
        "manager": "Project Manager",
        "start_on": "Start",
        "agreed_handover": "Agreed handover",
        "expected_handover": "Expected handover",
        "budget": "Budget",
        "spent": "Spent to date",
        "percent_done": "% complete",
        "note": "Notes",
    }
    assert guess_columns(("Who", "Where")) == {}


def test_each_row_is_a_job_or_a_reason() -> None:
    sheet = read_sheet(FILE.encode())
    jobs, problems = parse_rows(sheet, guess_columns(sheet.header))
    assert [job.client_name for job in jobs] == ["Northwind", "Sample Logistics Pty Ltd"]
    first, second = jobs
    assert first.row == 2
    assert first.site_address == "Level 3, 1 Sample Street, Melbourne"
    assert first.stage == "on_site"
    assert first.manager_name == "Jo Sample"
    assert first.start_on == date(2026, 9, 1)
    assert first.agreed_handover == date(2026, 12, 18)
    assert first.expected_handover == date(2026, 12, 23)
    assert first.budget_cents == 120_000_000
    assert first.spent_cents == 65_000_000
    assert first.percent_done == 60
    assert first.note == "Second floor first"
    assert second.stage == "done"
    assert second.manager_name is None
    assert second.expected_handover is None
    assert second.spent_cents == 47_100_050
    assert second.percent_done == 100  # a Done row is fully done, whatever its cell says
    assert [(problem.row, problem.reason) for problem in problems] == [
        (5, "The row has no client."),
        (
            6,
            "The stage 'Painting' isn't one we know. Use one of: Design and approvals, "
            "Ordering, On site, Handover, Done.",
        ),
        (7, "The agreed handover '31/02/2027' isn't a date. Write it like 31/03/2027."),
        (8, "The budget 'lots' isn't an amount. Write it like 120000."),
        (9, "The agreed handover is before the start date."),
        (10, "The % done '140' isn't a number from 0 to 100."),
    ]


def test_only_the_client_column_is_needed() -> None:
    sheet = read_sheet(b"Who;Where\nNorthwind;1 Sample Street\n")
    assert sheet.header == ("Who", "Where")
    jobs, problems = parse_rows(sheet, {"client": "Who"})
    assert problems == []
    assert (jobs[0].client_name, jobs[0].site_address, jobs[0].stage) == (
        "Northwind",
        "",
        "design_approvals",
    )
    assert (jobs[0].budget_cents, jobs[0].spent_cents, jobs[0].percent_done) == (None, 0, 0)


def test_a_choice_of_columns_is_checked_against_the_file() -> None:
    header = ("Customer", "Address")
    assert check_columns(header, {"client": "customer", "site": " Address "}) == {
        "client": "Customer",
        "site": "Address",
    }
    assert check_columns(header, {"client": "Customer", "site": ""}) == {"client": "Customer"}
    with pytest.raises(CsvError, match="no column called 'Client'"):
        check_columns(header, {"client": "Client"})
    with pytest.raises(CsvError, match="picked twice"):
        check_columns(header, {"client": "Customer", "site": "Customer"})


@pytest.mark.parametrize(
    ("data", "words"),
    [
        (b"", "The file is empty"),
        (b"  \r\n \n", "The file is empty"),
        (b"PK\x03\x04\x00\x00\x00binary", "Save the jobs as a CSV file"),
        (("a," * 61).encode() + b"\n1\n", "more than 60 columns"),
        (b"Client\n" + b"Northwind\n" * 5001, "more than 5,000 rows"),
    ],
    # Short names: Windows refuses a test name of 5,001 rows in PYTEST_CURRENT_TEST.
    ids=["empty", "blank", "binary", "too_many_columns", "too_many_rows"],
)
def test_a_file_that_cant_be_read_says_why(data: bytes, words: str) -> None:
    with pytest.raises(CsvError, match=words):
        read_sheet(data)


def test_a_windows_file_and_names_used_twice_are_read() -> None:
    sheet = read_sheet("Client,Note,Note,\nCaf\xe9 Sample,a,b,c\n".encode("cp1252"))
    assert sheet.header == ("Client", "Note", "Note (2)", "Column 4")
    assert sheet.rows[0][1][0] == "Caf\xe9 Sample"
    with_mark = read_sheet("﻿Client\nNorthwind\n".encode())
    assert with_mark.header == ("Client",)


def test_days_are_day_first() -> None:
    assert read_day("31/03/2027", "start date") == date(2027, 3, 31)
    assert read_day("1/3/27", "start date") == date(2027, 3, 1)
    assert read_day("2027-03-31", "start date") == date(2027, 3, 31)
    assert read_day("31 Mar 2027", "start date") == date(2027, 3, 31)
    assert read_day("31-March-27", "start date") == date(2027, 3, 31)
    assert read_day("  ", "start date") is None
    for bad in ("soon", "13/13/2027", "31 Foo 2027", "2027-02-30"):
        with pytest.raises(RowError, match="isn't a date"):
            read_day(bad, "start date")


def test_money_is_whole_cents_and_never_below_zero() -> None:
    assert read_cents("$1,200,000", "budget") == 120_000_000
    assert read_cents("A$ 1 200.50", "budget") == 120_050
    assert read_cents("0.005", "budget") == 1
    assert read_cents("", "budget") is None
    for bad in ("-500", "1e9", "12k", "=1+1"):
        with pytest.raises(RowError, match="isn't an amount"):
            read_cents(bad, "budget")
    with pytest.raises(RowError, match="more than a job can hold"):
        read_cents("99999999999999", "budget")


def test_percent_done_reads_a_number_a_sign_or_a_share() -> None:
    assert read_percent("60") == 60
    assert read_percent("60%") == 60
    assert read_percent("0.6") == 60
    assert read_percent("1.0") == 100
    assert read_percent("1") == 1
    assert read_percent("") == 0
    assert read_percent("99.5%") == 100
    for bad in ("101", "-5", "most"):
        with pytest.raises(RowError, match="0 to 100"):
            read_percent(bad)


def test_a_stage_is_read_by_key_words_or_the_old_tools_word() -> None:
    assert read_stage("design_approvals") == "design_approvals"
    assert read_stage("Design and Approvals") == "design_approvals"
    assert read_stage(" ON  SITE ") == "on_site"
    assert read_stage("Procurement") == "ordering"
    assert read_stage("Completed") == "done"
    assert read_stage("") == "design_approvals"
    with pytest.raises(RowError, match="isn't one we know"):
        read_stage("Painting")
