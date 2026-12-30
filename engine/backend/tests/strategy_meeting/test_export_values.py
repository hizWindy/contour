"""The Excel file's small rules (PLAN-V40 T6-6), with no database: money as dollars, the count's
words, the title's moment and the file's name and headers."""

from datetime import UTC, date, datetime
from decimal import Decimal

from apps.strategy_meeting import export


def test_money_is_dollars_and_exact() -> None:
    assert export.dollars(None) is None  # no value: an empty cell, which adds nothing
    assert export.dollars(0) == 0
    whole = export.dollars(210_000_000)
    assert whole == 2_100_000 and isinstance(whole, int)  # a whole number, nearly always
    part = export.dollars(210_000_050)
    assert part == Decimal("2100000.50") and isinstance(part, Decimal)  # never a rounded float
    assert export.dollars(-150) == Decimal("-1.50")


def test_a_count_reads_as_words() -> None:
    assert [export.count_words(count) for count in (0, 1, 2)] == [
        "0 projects",
        "1 project",
        "2 projects",
    ]


def test_a_moment_is_said_in_melbournes_time() -> None:
    # 22:00 UTC on Mon 21 Dec is 9:00 am on Tue 22 Dec in Melbourne (daylight time).
    assert export.moment_words(datetime(2026, 12, 21, 22, 0, tzinfo=UTC)) == (
        "Tue 22 Dec 2026, 9:00 am"
    )


def test_the_file_downloads_under_its_days_name_and_is_never_kept() -> None:
    assert export.file_name(date(2026, 12, 21)) == "key-projects-2026-12-21.xlsx"
    assert export.headers(date(2026, 12, 21)) == {
        "Content-Disposition": 'attachment; filename="key-projects-2026-12-21.xlsx"',
        "Cache-Control": "no-store, private",
        "Pragma": "no-cache",
        "X-Content-Type-Options": "nosniff",
    }
    assert export.MEDIA_TYPE == (
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
