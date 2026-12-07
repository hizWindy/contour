"""`core/csv_safe.py` (PLAN-V35 "Risks"): a CSV the engine writes never runs code when it opens in
a spreadsheet. Every name is made up."""

import csv
import io
from datetime import date
from decimal import Decimal

import pytest

from core.csv_safe import RISKY_STARTS, Cell, csv_bytes, csv_text, is_risky, safe_cell


@pytest.mark.parametrize(
    "text",
    [
        "=1+1",
        '=HYPERLINK("http://example.test","Click")',
        "+61 400 000 000",
        "-2+3",
        "@SUM(A1:A9)",
        "\t=1+1",
        "\r=1+1",
        "  =1+1",  # after spaces
        "\n=cmd|' /C calc'!A0",  # after a line break
        "=",
    ],
)
def test_a_cell_that_could_run_as_a_formula_gets_a_quote_in_front(text: str) -> None:
    assert is_risky(text)
    assert safe_cell(text) == f"'{text}"
    assert not safe_cell(text).startswith(RISKY_STARTS)


@pytest.mark.parametrize(
    "start",
    [
        "\u200b",  # a zero-width space
        "\ufeff",  # a byte order mark
        "\u00a0",  # a no-break space
        "\u200e",  # a left-to-right mark
        "\u2060",  # a word joiner
        "\u00ad",  # a soft hyphen
        "\u3000",  # a wide space
        "\u200b \ufeff\n",  # several, with a space and a line break between
        "\x0b",
        "\x1f",
    ],
)
@pytest.mark.parametrize("formula", ["=1+1", "+61 400 000 000", "-2+3", "@SUM(A1:A9)"])
def test_a_formula_behind_a_character_nobody_sees_gets_a_quote_in_front_too(
    start: str, formula: str
) -> None:
    """The T3-6 review: a zero-width space before the `=` got past the guard."""
    text = start + formula
    assert is_risky(text)
    assert safe_cell(text) == f"'{text}"


@pytest.mark.parametrize("text", ["\u200bTaxi to site", "\ufeffNorthwind", "\u00a0a+b", "\u200b"])
def test_plain_words_behind_a_character_nobody_sees_stay_as_they_are(text: str) -> None:
    assert not is_risky(text)
    assert safe_cell(text) == text


@pytest.mark.parametrize(
    "text", ["Taxi to site", "Northwind", "3 = three", "a+b", "Jo Sample", "", "'quoted", "1-2"]
)
def test_plain_words_stay_as_they_are(text: str) -> None:
    assert not is_risky(text)
    assert safe_cell(text) == text


def test_the_six_starts_are_the_ones_the_plan_names() -> None:
    assert set(RISKY_STARTS) == {"=", "+", "-", "@", "\t", "\r"}


def test_numbers_and_days_the_code_made_are_written_as_they_are() -> None:
    assert safe_cell(Decimal("84.50")) == "84.50"
    assert safe_cell(Decimal("-12.50")) == "-12.50"  # a refund stays a number
    assert safe_cell(-3) == "-3"
    assert safe_cell(date(2026, 12, 1)) == "2026-12-01"
    assert safe_cell(None) == ""
    # But the same thing as text somebody typed is made safe.
    assert safe_cell("-12.50") == "'-12.50"


@pytest.mark.parametrize("value", [1.5, True, False, b"bytes", ["a"], {"a": 1}])
def test_a_float_a_bool_or_anything_else_is_refused(value: object) -> None:
    with pytest.raises(TypeError):
        safe_cell(value)  # type: ignore[arg-type]


def test_a_nul_is_taken_out_before_the_check() -> None:
    assert safe_cell("\x00=1+1") == "'=1+1"
    assert safe_cell("Taxi\x00") == "Taxi"


def test_the_file_makes_every_cell_safe_and_reads_back_whole() -> None:
    rows: list[tuple[Cell, ...]] = [
        ("Person", "Amount", "Client job"),
        ("@Jo Sample", Decimal("27.40"), '=HYPERLINK("http://example.test","Northwind")'),
        ("Pat, Sample", Decimal("110.00"), 'Sample "Logistics" Pty Ltd\nLevel 4'),
    ]
    text = csv_text(rows)
    assert text.endswith("\r\n") and text.count("\r\n") >= 3
    back = list(csv.reader(io.StringIO(text)))
    assert back == [
        ["Person", "Amount", "Client job"],
        ["'@Jo Sample", "27.40", '\'=HYPERLINK("http://example.test","Northwind")'],
        ["Pat, Sample", "110.00", 'Sample "Logistics" Pty Ltd\nLevel 4'],  # commas, quotes, breaks
    ]
    for line in back:
        for cell in line:
            assert not cell.startswith(RISKY_STARTS)


def test_the_bytes_start_with_a_byte_order_mark_for_excel() -> None:
    made = csv_bytes([("Zoë Sample", Decimal("1.00"))])
    assert made.startswith(b"\xef\xbb\xbf")
    assert made.decode("utf-8-sig") == "Zoë Sample,1.00\r\n"
