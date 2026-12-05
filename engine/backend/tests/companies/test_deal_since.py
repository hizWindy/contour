"""Since your last contact (PLAN-V32 T2-3, choice 17): which of the research report's signs count
as news since the deal's last contact. Pure code, no database (`since.news_since`). The page's
part, its Research tick and each contact's last call are in test_deals_tab.py.

- only signs dated after the last contact and up to today count, newest first, 3 at most;
- never a lease sign, and never a date after today;
- "YYYY-MM" counts as the month's first day; a sign with no date, or another form, doesn't count;
- with no contact on record, every dated sign up to today counts.

Made-up names only (Northwind).
"""

from datetime import date

from apps.companies.deals.since import LEASE_SIGN, MAX_SINCE, news_since, sign_day
from core.company_leads import ReportSign, ReportSource

TODAY = date(2026, 11, 4)
LAST_CONTACT = date(2026, 11, 1)


def sign(
    kind: str, when: str | None, *, source: ReportSource = "web", url: str | None = None
) -> ReportSign:
    return ReportSign(
        kind=kind,
        label=kind.replace("_", " ").capitalize(),
        what_happened=f"Northwind: {kind} on {when}.",
        date=when,
        points=5,
        source=source,
        source_url=url,
        checked=True,
    )


def kinds(signs: list[ReportSign], last_contact: date | None = LAST_CONTACT) -> list[str]:
    return [item.label for item in news_since(signs, last_contact, TODAY)]


def test_a_signs_day_is_a_full_date_or_a_month() -> None:
    assert sign_day("2026-11-03") == date(2026, 11, 3)
    assert sign_day(" 2026-11-03 ") == date(2026, 11, 3)
    assert sign_day("2026-11") == date(2026, 11, 1)  # the month's first day
    for text in (None, "", "2026", "3 Nov 2026", "2026-13", "2026-02-30", "2026-11-03T10:00"):
        assert sign_day(text) is None, text


def test_only_signs_after_the_last_contact_and_up_to_today_count_newest_first() -> None:
    signs = [
        sign("before", "2026-10-30"),
        sign("same_day", "2026-11-01"),  # not after it
        sign("whole_month", "2026-11"),  # 1 Nov: not after it
        sign("hiring", "2026-11-03", url="https://jobs.example/northwind"),
        sign("today", "2026-11-04"),
        sign("tomorrow", "2026-11-05"),  # never after today
        sign("undated", None),
    ]
    found = news_since(signs, LAST_CONTACT, TODAY)
    assert [item.label for item in found] == ["Today", "Hiring"]
    hiring = found[1]
    assert (hiring.date, hiring.what_happened, hiring.source, hiring.source_url) == (
        "2026-11-03",
        "Northwind: hiring on 2026-11-03.",
        "web",
        "https://jobs.example/northwind",
    )


def test_never_a_lease_sign_its_date_is_when_the_lease_ends() -> None:
    assert LEASE_SIGN == "lease_ending"
    signs = [sign(LEASE_SIGN, "2026-11-03", source="property_daily"), sign("hiring", "2026-11-02")]
    assert kinds(signs) == ["Hiring"]


def test_three_at_most_and_a_tie_keeps_the_reports_order() -> None:
    signs = [
        sign("first_of_the_2nd", "2026-11-02"),
        sign("second_of_the_2nd", "2026-11-02"),
        sign("on_the_3rd", "2026-11-03"),
        sign("on_the_4th", "2026-11-04"),
    ]
    assert MAX_SINCE == 3
    assert kinds(signs) == ["On the 4th", "On the 3rd", "First of the 2nd"]


def test_with_no_contact_on_record_every_dated_sign_up_to_today_counts() -> None:
    signs = [
        sign("old_news", "2024-03"),
        sign("tomorrow", "2026-11-05"),
        sign("undated", None),
        sign("hiring", "2026-10-30"),
    ]
    assert kinds(signs, last_contact=None) == ["Hiring", "Old news"]


def test_no_news_since_is_an_empty_list() -> None:
    assert news_since([sign("before", "2026-10-30")], LAST_CONTACT, TODAY) == []
    assert news_since([], None, TODAY) == []
