"""PLAN-V35 T3-2: reading the files and writing the export, with no database.

- a card number is cut to its last 4 digits wherever it sits; other numbers are left alone;
- days are read day first, amounts as dollars and cents, and anything unclear is refused rather
  than guessed ("27,40" is never read as 2,740 dollars);
- an empty file, a spreadsheet or a PDF named .csv, and a file with too many rows are refused in
  plain words; a bank file with no row of column names keeps its first line;
- Xero's and MYOB's account lists are both read;
- the export: a description that starts like a formula is made safe, and an amount below zero
  is still a number.

Every shop and account is made up.
"""

import csv
import io
from datetime import date
from decimal import Decimal

import pytest

from apps.finance import accounts, card_export, statements
from apps.finance.card_csv import (
    STATEMENT_ROWS_MAX,
    CsvError,
    Sheet,
    mask_cards,
    merchant_key,
    parse_cents,
    parse_day,
    read_sheet,
)
from apps.finance.export_store import FileLine
from tests.finance.card_helpers import (
    MYOB_ACCOUNTS,
    ODD_CARDS,
    ODD_STATEMENT,
    STATEMENT,
    XERO_ACCOUNTS,
    odd_left,
)

TODAY = date(2026, 12, 4)


def sheet_of(text: str | bytes, **more: bool) -> Sheet:
    data = text if isinstance(text, bytes) else text.encode()
    return read_sheet(data, rows_max=STATEMENT_ROWS_MAX, **more)


# --- Card numbers --------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "written",
    [
        "4111 1111 1111 1234",
        "4111-1111-1111-1234",
        "4111111111111234",
        "XXXX XXXX XXXX 1234",
        "411111******1234",
        "4111 11XX XXXX 1234",
    ],
)
def test_a_card_number_keeps_only_its_last_4_digits(written: str) -> None:
    assert mask_cards(written) == "**** 1234"
    assert mask_cards(f"CARD {written} SAMPLE SHOP") == "CARD **** 1234 SAMPLE SHOP"


@pytest.mark.parametrize(("written", "last"), ODD_CARDS)
def test_a_card_number_with_odd_marks_between_its_digits_is_cut_too(
    written: str, last: str
) -> None:
    assert mask_cards(written) == f"**** {last}"
    assert mask_cards(f"CARD {written} SAMPLE SHOP") == f"CARD **** {last} SAMPLE SHOP"


@pytest.mark.parametrize(
    ("written", "shown"),
    [
        ("4111 1111 1111 1234 5678 9012 3456", "**** 3456"),  # no upper limit
        ("4111,1111,1111,1234", "**** 1234"),
        ("4111:1111:1111:1234", "**** 1234"),
        ("4111+1111+1111+1234", "**** 1234"),
        ("4111\N{EN DASH}1111\N{EN DASH}1111\N{EN DASH}1234", "**** 1234"),
        ("4111 --1111 --1111 --1234", "**** 1234"),  # 3 marks between two digits: still one
        ("4 1 1 1 1 1 1 1 1 1 1 1 1 2 3 4", "**** 1234"),
        ("4111.11XX.XXXX.1234", "**** 1234"),
        ("4111*1111*1111*1234", "**** 1234"),
        ("xxxx_xxxx_xxxx_1234", "**** 1234"),
        ("\N{FULLWIDTH DIGIT FOUR}111 1111 1111 1234", "**** 1234"),
        # Two numbers side by side are one run: the first one's last 4 digits go too.
        ("4111 1111 1111 1234 4111 1111 1111 5678", "**** 5678"),
        # It hides when in doubt: a long reference number, a day written with spaces.
        ("REF 2026110300012345", "REF **** 2345"),
        ("12 11 2026 45.00 1234", "**** 1234"),
        # A day joined to more digits by the same marks isn't a day.
        ("12/11/2026/1234/5678", "**** 5678"),
        ("41-11-11-11-11-11-12-34", "**** 1234"),
    ],
)
def test_the_mask_hides_when_in_doubt(written: str, shown: str) -> None:
    assert mask_cards(written) == shown


@pytest.mark.parametrize(
    "written",
    [
        "SAMPLE HARDWARE 0042",
        "1234.50",
        "03/11/2026",
        "0412345678",
        "ending 1234",
        "",
        # A real day is never part of a card number, so what stands beside it is counted alone.
        "12/11/2026 45.00 1234",
        "SAMPLE SHOP 2026-11-12 123456 7890",
        "12.11.26 45.00 1234",
        "03/11/2026 10:15:30 123456",
        # Fewer than 13 digits.
        "ABN 12 345 678 901",
        "+61 3 9000 0000",
        "INV 123456789012",
        # More than 3 marks between two digits: two numbers, not one.
        "1234567 ---- 7654321",
        # A letter ends the run.
        "1234567 TO 7654321",
        "UBER *TRIP 4821 SYDNEY",
    ],
)
def test_other_numbers_are_left_alone(written: str) -> None:
    assert mask_cards(written) == written


def test_a_day_beside_a_card_number_stays_and_the_card_number_goes() -> None:
    assert mask_cards("12/11/2026 4000 1111 2222 3333") == "12/11/2026 **** 3333"
    assert mask_cards("4000.1111.2222.3333 on 2026-11-12") == "**** 3333 on 2026-11-12"


def test_the_mask_is_quick_on_a_long_cell_of_digits_and_marks() -> None:
    cell = ("1 - " * 125)[:500]  # the longest cell kept
    assert mask_cards(cell).startswith("****")
    assert mask_cards(("x*" * 250) + "a") is not None


# --- Days and amounts ----------------------------------------------------------------------------


@pytest.mark.parametrize(
    "written",
    ["03/11/2026", "3/11/26", "2026-11-03", "3-Nov-26", "03 Nov 2026", "03/11/2026 10:15"],
)
def test_a_day_is_read_day_first(written: str) -> None:
    assert parse_day(written) == date(2026, 11, 3)


@pytest.mark.parametrize("written", ["11/13/2026", "31/02/2026", "soon", ""])
def test_a_day_that_isnt_one_is_refused(written: str) -> None:
    assert parse_day(written) is None


@pytest.mark.parametrize(
    ("written", "cents"),
    [
        ("27.40", 2740),
        ("27", 2700),
        ("A$27.4", 2740),
        ("1,234.50", 123450),
        ("+5.00", 500),
        ("-27.40", -2740),
        ("(27.40)", -2740),
        ("27.40-", -2740),
        ("$-27.40", -2740),
        ("\N{MINUS SIGN}27.40", -2740),
    ],
)
def test_an_amount_is_read_as_whole_cents(written: str, cents: int) -> None:
    assert parse_cents(written) == cents


@pytest.mark.parametrize(
    "written",
    ["--27.40", "-27.40-", "(-27.40)", "(27.40)-", "-$-27.40", "+-27.40", "-+27.40", "$--27.40"],
)
def test_an_amount_with_two_signs_is_refused_never_read_as_above_zero(written: str) -> None:
    """The T3-6 review: "--27.40" was read as +27.40."""
    assert parse_cents(written) is None


@pytest.mark.parametrize("written", ["27,40", "27.405", "abc", "", "27.40 CR", "1e3"])
def test_an_amount_that_isnt_clear_is_refused_never_guessed(written: str) -> None:
    assert parse_cents(written) is None


def test_a_merchant_is_the_same_with_other_numbers_and_spacing() -> None:
    assert merchant_key("SAMPLE HARDWARE 0042") == merchant_key("Sample  Hardware 0077")
    assert merchant_key("SAMPLE HARDWARE 0042") != merchant_key("SAMPLE TAXI MELBOURNE")


# --- Files ---------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("data", "words"),
    [
        (b"", "empty"),
        (b"  \n \n", "empty"),
        (b"PK\x03\x04 a spreadsheet named .csv", "isn't a CSV"),
        (b"%PDF-1.7 a statement as a PDF", "isn't a CSV"),
        (b"\xff\xfe\x00\x01\x02", "isn't a CSV"),
        (b"a,b\n" + b"1,2\n" * (STATEMENT_ROWS_MAX + 1), "more than 5,000 rows"),
    ],
)
def test_a_file_that_cant_be_read_is_refused_in_plain_words(data: bytes, words: str) -> None:
    with pytest.raises(CsvError, match=words):
        read_sheet(data, rows_max=STATEMENT_ROWS_MAX)


def test_a_file_with_only_column_names_has_no_lines() -> None:
    with pytest.raises(CsvError, match="no lines"):
        statements.read_file(b"Date,Narrative,Amount\n")


def test_a_bank_file_with_no_column_names_keeps_its_first_line() -> None:
    sheet = sheet_of("03/11/2026,SAMPLE TAXI MELBOURNE,27.40\n04/11/2026,NORTHWIND CAFE,18.00\n")
    assert not sheet.has_header
    assert sheet.header == ("Column 1", "Column 2", "Column 3")
    assert [number for number, _ in sheet.rows] == [1, 2]
    columns = statements.guess_columns(sheet)
    assert columns == {"date": "Column 1", "description": "Column 2", "amount": "Column 3"}
    lines, problems = statements.parse_lines(sheet, columns, "positive", TODAY)
    assert [line.description for line in lines] == ["SAMPLE TAXI MELBOURNE", "NORTHWIND CAFE"]
    assert problems == []


def test_the_same_header_gives_the_same_hash_whatever_the_lines() -> None:
    first = sheet_of(STATEMENT)
    second = sheet_of("Date,Card Number,Narrative,Amount\n01/12/2026,,SAMPLE TAXI,5.00\n")
    other = sheet_of("Date,Narrative,Amount\n01/12/2026,SAMPLE TAXI,5.00\n")
    assert first.header_hash == second.header_hash != other.header_hash


# --- A statement's columns and lines -------------------------------------------------------------


def test_the_columns_are_guessed_from_their_names() -> None:
    assert statements.guess_columns(sheet_of(STATEMENT)) == {
        "date": "Date",
        "description": "Narrative",
        "amount": "Amount",
        "card_holder": "Card Number",
    }


def test_a_new_banks_columns_arent_guessed_wrongly() -> None:
    sheet = sheet_of("When,What,How much\n03/11/2026,SAMPLE TAXI,27.40\n")
    found = statements.guess_columns(sheet)
    assert "description" not in found or found["description"] == "What"


@pytest.mark.parametrize(
    ("columns", "words"),
    [
        ({"date": "Nope"}, "no column called 'Nope'"),
        ({"date": "Date", "amount": "Date"}, "twice"),
    ],
)
def test_columns_that_dont_fit_the_file_are_refused(columns: dict[str, str], words: str) -> None:
    with pytest.raises(CsvError, match=words):
        statements.check_columns(("Date", "Narrative", "Amount"), columns)


def test_a_file_that_writes_spends_below_zero_is_turned_round() -> None:
    sheet = sheet_of(
        "Date,Narrative,Amount\n"
        "03/11/2026,SAMPLE TAXI,-27.40\n"
        "04/11/2026,NORTHWIND CAFE,-18.00\n"
        "05/11/2026,SAMPLE HARDWARE REFUND,40.15\n"
    )
    columns = statements.guess_columns(sheet)
    assert statements.guess_sign(sheet, columns) == "negative"
    lines, _ = statements.parse_lines(sheet, columns, "negative", TODAY)
    # A spend is kept above zero and a refund below, whatever the file wrote.
    assert [line.amount_cents for line in lines] == [2740, 1800, -4015]


def test_rows_that_cant_be_read_are_listed_and_the_rest_load() -> None:
    sheet = sheet_of(
        "Date,Narrative,Amount\n"
        "03/11/2026,SAMPLE TAXI,27.40\n"
        ",NO DATE,5.00\n"
        "soon,BAD DATE,5.00\n"
        "25/12/2026,AFTER TODAY,5.00\n"
        "03/11/2026,,5.00\n"
        '03/11/2026,BAD AMOUNT,"27,40"\n'
        "03/11/2026,ZERO,0.00\n"
        "03/11/2026,TOO MUCH,1000000.01\n"
    )
    lines, problems = statements.parse_lines(
        sheet, statements.guess_columns(sheet), "positive", TODAY
    )
    assert [line.row for line in lines] == [2]
    assert [problem.row for problem in problems] == [3, 4, 5, 6, 7, 8, 9]
    reasons = " ".join(problem.reason for problem in problems)
    for words in ("no date", "isn't a date", "after today", "no description", "27,40", "is 0"):
        assert words in reasons


def test_two_lines_that_look_the_same_are_two_lines() -> None:
    sheet = sheet_of(
        "Date,Narrative,Amount\n03/11/2026,NORTHWIND CAFE,5.00\n03/11/2026,NORTHWIND CAFE,5.00\n"
    )
    lines, _ = statements.parse_lines(sheet, statements.guess_columns(sheet), "positive", TODAY)
    assert len({line.line_key for line in lines}) == 2
    # And the same file read again gives the same two keys: each loads once.
    again, _ = statements.parse_lines(sheet, statements.guess_columns(sheet), "positive", TODAY)
    assert [line.line_key for line in again] == [line.line_key for line in lines]


def test_a_lines_key_ignores_case_and_spacing() -> None:
    day = date(2026, 11, 3)
    assert statements.line_key(day, 500, "Northwind  Cafe", 0) == statements.line_key(
        day, 500, "NORTHWIND CAFE", 0
    )
    assert statements.line_key(day, 500, "NORTHWIND CAFE", 0) != statements.line_key(
        day, -500, "NORTHWIND CAFE", 0
    )


def test_a_card_number_in_any_cell_is_cut_before_a_line_is_made() -> None:
    sheet = sheet_of(
        "Date,Card Number,Narrative,Amount\n"
        "03/11/2026,4111 1111 1111 1234,PAID WITH 4111111111111234 AT SAMPLE SHOP,27.40\n"
    )
    lines, _ = statements.parse_lines(sheet, statements.guess_columns(sheet), "positive", TODAY)
    assert lines[0].card_holder == "**** 1234"
    assert lines[0].description == "PAID WITH **** 1234 AT SAMPLE SHOP"
    assert "4111" not in repr(lines[0])


def test_an_odd_card_number_in_any_cell_is_cut_before_a_line_is_made() -> None:
    sheet = sheet_of(ODD_STATEMENT)
    lines, problems = statements.parse_lines(
        sheet, statements.guess_columns(sheet), "positive", TODAY
    )
    assert not problems
    assert [line.card_holder for line in lines] == [f"**** {last}" for _, last in ODD_CARDS]
    assert [line.description for line in lines] == [
        f"SAMPLE SHOP **** {last} MELBOURNE" for _, last in ODD_CARDS
    ]
    assert odd_left(repr(lines)) == []


@pytest.mark.parametrize(("written", "last"), ODD_CARDS)
def test_an_odd_card_number_in_a_column_name_or_a_problem_is_cut(written: str, last: str) -> None:
    sheet = sheet_of(f"Date,Card {written},Narrative,Amount\n{written},x,SAMPLE SHOP,{written}\n")
    assert sheet.header[1] == f"Card **** {last}"
    columns = {"date": "Date", "description": "Narrative", "amount": "Amount"}
    _, problems = statements.parse_lines(sheet, columns, "positive", TODAY)  # type: ignore[arg-type]
    assert written not in problems[0].reason and f"**** {last}" in problems[0].reason
    sheet = sheet_of(f"Date,Narrative,Amount\n03/11/2026,SAMPLE SHOP,{written}\n")
    _, problems = statements.parse_lines(sheet, columns, "positive", TODAY)  # type: ignore[arg-type]
    assert written not in problems[0].reason and f"**** {last}" in problems[0].reason
    with pytest.raises(CsvError) as refused:
        statements.check_columns(sheet.header, {"date": written})
    assert written not in str(refused.value) and f"**** {last}" in str(refused.value)


@pytest.mark.parametrize("written", ["03/11/0026", "03/11/1926", "1999-12-31", "3-Nov-1926"])
def test_a_day_before_the_year_2000_is_listed_not_loaded(written: str) -> None:
    """The T3-6 review: the years 0026 and 1926 loaded."""
    sheet = sheet_of(f"Date,Narrative,Amount\n{written},SAMPLE SHOP,5.00\n")
    columns = statements.guess_columns(sheet)
    lines, problems = statements.parse_lines(sheet, columns, "positive", TODAY)
    assert lines == []
    assert "before the year 2000" in problems[0].reason


def test_a_formula_behind_a_character_nobody_sees_cant_run_in_either_export() -> None:
    for layout in ("xero", "myob"):
        rows = cells_of(
            card_export.file_bytes(
                layout,
                [
                    a_line("\u200b=1+1", 2740, note="\ufeff+note", card_holder="\u200b@jo"),
                    a_line("SAMPLE REFUND", -4015),
                ],
            )
        )
        for cell in rows[1]:
            shown = cell.lstrip("\u200b\ufeff ")
            assert not shown.startswith(("=", "+", "@")), (layout, cell)
        assert "'\u200b=1+1" in " ".join(rows[1])
    xero = cells_of(card_export.file_bytes("xero", [a_line("SAMPLE TAXI", 2740)]))
    assert xero[1][1] == "-27.40" and Decimal(xero[1][1]) == Decimal("-27.40")  # still a number


# --- The account list ----------------------------------------------------------------------------


def account_sheet(text: str) -> Sheet:
    return sheet_of(text, header_always=True)


def test_xeros_account_list_is_read() -> None:
    found = accounts.parse_accounts(account_sheet(XERO_ACCOUNTS))
    assert found.layout == "xero"
    assert [(item.code, item.name, item.kind) for item in found.accounts][:2] == [
        ("6-1200", "Travel", "Expense"),
        ("6-1300", "Client meals", "Expense"),
    ]
    assert len(found.accounts) == 5
    assert all(item.active for item in found.accounts)
    assert found.problems == ()


def test_myobs_account_list_is_read_without_its_headings() -> None:
    found = accounts.parse_accounts(account_sheet(MYOB_ACCOUNTS))
    assert found.layout == "myob"
    assert [item.code for item in found.accounts] == ["6-1200", "6-1300", "6-1310", "6-1400"]
    assert [item.active for item in found.accounts] == [True, True, True, False]  # marked inactive


def test_xeros_archived_account_is_switched_off() -> None:
    found = accounts.parse_accounts(
        account_sheet(
            "*Code,*Name,*Type,Status\n6-1200,Travel,Expense,ACTIVE\n6-1300,Old,Expense,ARCHIVED\n"
        )
    )
    assert [item.active for item in found.accounts] == [True, False]


def test_an_account_row_that_cant_be_read_is_listed() -> None:
    found = accounts.parse_accounts(
        account_sheet(
            "Code,Name\n6-1200,Travel\n,No code\n6-1300,\n6-1200,Travel again\n"
            + "9" * 21
            + ",Long\n"
        )
    )
    assert [item.code for item in found.accounts] == ["6-1200"]
    assert [problem.row for problem in found.problems] == [3, 4, 5, 6]
    # A code that looks like a card number is never kept, whole or as its last 4 digits.
    assert "card number" in found.problems[3].reason and "9999" not in found.problems[3].reason
    long = accounts.parse_accounts(account_sheet("Code,Name\n" + "A" * 21 + ",Long\n"))
    assert "longer than" in long.problems[0].reason


def test_a_file_that_isnt_an_account_list_is_refused() -> None:
    with pytest.raises(CsvError, match="account list"):
        accounts.parse_accounts(account_sheet(STATEMENT))


# --- The export ----------------------------------------------------------------------------------


def a_line(description: str, cents: int, **more: str | None) -> FileLine:
    values: dict[str, str | None] = {
        "account_code": "6-1200",
        "card_holder": "**** 1234",
        "note": None,
    }
    values.update(more)
    return FileLine(
        spent_on=date(2026, 11, 3),
        description=description,
        amount_cents=cents,
        account_code=str(values["account_code"]),
        card_holder=values["card_holder"],
        note=values["note"],
    )


def cells_of(content: bytes) -> list[list[str]]:
    return list(csv.reader(io.StringIO(content.decode("utf-8-sig"))))


FORMULAS = ["=HYPERLINK(1)", "+61 SAMPLE", "-SAMPLE", "@SAMPLE", "\tSAMPLE", "\rSAMPLE"]


@pytest.mark.parametrize("layout", ["xero", "myob"])
@pytest.mark.parametrize("merchant", FORMULAS)
def test_a_merchant_that_looks_like_a_formula_cant_run_as_one(layout: str, merchant: str) -> None:
    rows = cells_of(
        card_export.file_bytes(layout, [a_line(merchant, 2740, note="=1+1", card_holder="@jo")])
    )
    for cell in rows[1]:
        assert not cell.startswith(("=", "+", "@", "\t", "\r")), cell
        # Only a number the code made may start with a minus.
        assert not cell.startswith("-") or Decimal(cell) == Decimal("-27.40")
    assert "'" + merchant in " ".join(rows[1])


@pytest.mark.parametrize("layout", ["xero", "myob"])
def test_no_card_number_leaves_in_an_export_even_from_a_line_saved_whole(layout: str) -> None:
    """A line saved before the mask knew these forms: the file cuts them again."""
    lines = [
        a_line(f"SAMPLE SHOP {card}", 2740, note=card, card_holder=card) for card, _ in ODD_CARDS
    ]
    text = card_export.file_bytes(layout, lines).decode("utf-8-sig")
    assert odd_left(text) == []
    for _, last in ODD_CARDS:
        assert f"SAMPLE SHOP **** {last}" in text


def test_xero_writes_a_spend_below_zero_and_it_is_still_a_number() -> None:
    rows = cells_of(
        card_export.file_bytes(
            "xero", [a_line("SAMPLE TAXI", 2740), a_line("SAMPLE REFUND", -4015)]
        )
    )
    assert rows[0] == ["Date", "Amount", "Payee", "Description", "Reference", "Account Code"]
    assert rows[1] == ["03/11/2026", "-27.40", "SAMPLE TAXI", "", "**** 1234", "6-1200"]
    assert rows[2][1] == "40.15"  # a refund is money in
    assert Decimal(rows[1][1]) == Decimal("-27.40")  # no ' in front: a spreadsheet adds it up


def test_myob_writes_a_spend_as_a_debit_and_a_refund_as_a_credit() -> None:
    rows = cells_of(
        card_export.file_bytes(
            "myob", [a_line("SAMPLE TAXI", 2740, note="Site visit"), a_line("SAMPLE REFUND", -4015)]
        )
    )
    assert rows[0] == ["Date", "Memo", "Account Number", "Debit Amount", "Credit Amount"]
    assert rows[1] == ["03/11/2026", "SAMPLE TAXI (Site visit)", "6-1200", "27.40", ""]
    assert rows[2] == ["03/11/2026", "SAMPLE REFUND", "6-1200", "", "40.15"]


def test_the_same_lines_give_the_same_file() -> None:
    lines = [a_line("SAMPLE TAXI", 2740), a_line("NORTHWIND CAFE", 1800)]
    assert card_export.file_bytes("xero", lines) == card_export.file_bytes("xero", list(lines))
