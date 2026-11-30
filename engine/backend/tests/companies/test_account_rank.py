"""My accounts' rules (PLAN-V29 choices 24 to 26, `accounts/rank.py`) and the news check's answer
check (`accounts/news.py`). Pure: no database, no Claude. Made-up names only.

- A lease end counts only 1 to 3 years away; a report's sign by its strength; a news item by its
  kind, 10 more when strong.
- Jump on this now: a new top leader, or a strong growth sign or merger, from the last 14 days.
- The order: Jump first, then the score, then the bigger company, then A to Z. The pick keeps only
  companies with a change.
- The news queue takes each owner's best in turns, each company once.
- A news item counts only with a page the search returned, a day in the last 30 days, and no
  email address or phone number in its words.
"""

from datetime import date, timedelta
from typing import Any

import pytest

from apps.companies.accounts import news, rank
from apps.companies.accounts.news import NewsAnswer, NewsItem
from apps.companies.accounts.rank import Candidate, Ranked, Reason
from core.claude.forms import form_size

TODAY = date(2026, 12, 7)  # the first Monday of December


def candidate(
    hubspot_id: str,
    name: str,
    *reasons: Reason,
    staff: int | None = None,
    last: date | None = date(2026, 6, 1),
) -> Candidate:
    return Candidate(hubspot_id, name, staff, last, tuple(reasons))


def item(kind: str, days_ago: int, *, strong: bool = False, url: str = "") -> dict[str, Any]:
    return {
        "kind": kind,
        "what": f"Northwind news ({kind})",
        "day": (TODAY - timedelta(days=days_ago)).isoformat(),
        "url": url or f"https://news.example.com/{kind}-{days_ago}",
        "strong": strong,
    }


def news_reason(kind: str, days_ago: int, *, strong: bool = False) -> Reason:
    reason = rank.news_reason(item(kind, days_ago, strong=strong), TODAY)
    assert reason is not None
    return reason


# --- Reasons -------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("days_away", "points"),
    [(364, None), (365, 25), (730, 25), (731, 15), (1095, 15), (1096, None)],
)
def test_a_lease_end_counts_only_one_to_three_years_away(
    days_away: int, points: int | None
) -> None:
    found = rank.lease_reason(
        TODAY + timedelta(days=days_away),
        source="Property Daily",
        url="https://propertydaily.example/report/1",
        day=date(2026, 10, 3),
        today=TODAY,
    )
    assert (found.points if found is not None else None) == points
    if found is not None:
        assert found.text.startswith("Property Daily: the lease ends ")
        assert found.url == "https://propertydaily.example/report/1"


def test_a_report_sign_counts_by_its_strength_and_keeps_its_link() -> None:
    strong = rank.sign_reason(
        "Northwind is hiring 40 staff",
        strength="very_high",
        day_text="2026-10",
        url="https://x.example/a",
    )
    unrated = rank.sign_reason("Northwind opened a lab", strength=None, day_text=None, url=None)
    assert strong is not None and unrated is not None
    assert (strong.points, strong.day, strong.text) == (
        25,
        date(2026, 10, 1),
        "Research: Northwind is hiring 40 staff.",
    )
    assert (strong.source, strong.url) == ("Research", "https://x.example/a")
    assert unrated.points == 4
    assert rank.sign_reason("  ", strength="high", day_text=None, url=None) is None


def test_a_report_signs_words_lose_any_email_or_phone() -> None:
    """PLAN-V29 T4-4: whatever the report holds, as the news's words do."""
    reason = rank.sign_reason(
        "Northwind is hiring: call Jo Sample on 0412 345 678 or jo.sample@northwind.example",
        strength="high",
        day_text=None,
        url=None,
    )
    assert reason is not None
    assert reason.text == (
        "Research: Northwind is hiring: call Jo Sample on [number left out] or [email left out]."
    )


def test_a_news_item_counts_by_its_kind_and_says_its_site() -> None:
    growth = news_reason("growth", 3, strong=True)
    office = news_reason("office", 3)
    assert (growth.points, office.points) == (40, 20)
    assert growth.source == "news.example.com"
    assert (
        rank.news_reason({"kind": "gossip", "what": "x", "url": "https://a.example"}, TODAY) is None
    )


@pytest.mark.parametrize(
    ("kind", "days_ago", "strong", "jump"),
    [
        ("leader", 0, False, True),
        ("leader", 14, False, True),
        ("leader", 15, False, False),  # older than 14 days
        ("growth", 10, True, True),
        ("growth", 10, False, False),  # not strong
        ("merger", 2, True, True),
        ("office", 1, True, False),  # office news never jumps
        ("leader", -1, False, False),  # a day in the future
    ],
)
def test_jump_on_this_now_follows_its_rule(
    kind: str, days_ago: int, strong: bool, jump: bool
) -> None:
    assert news_reason(kind, days_ago, strong=strong).jump is jump


# --- The order and the pick ----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("last", "points"),
    [
        (None, 5),
        (TODAY - timedelta(days=29), -10),
        (TODAY - timedelta(days=100), 0),
        (TODAY - timedelta(days=200), 10),
        (TODAY - timedelta(days=800), 5),
    ],
)
def test_the_last_activity_moves_a_company_a_little(last: date | None, points: int) -> None:
    assert rank.activity_points(last, TODAY) == points


def test_the_order_is_jump_then_score_then_size_then_name() -> None:
    lease = rank.lease_reason(
        TODAY + timedelta(days=500), source="Property Daily", url=None, day=None, today=TODAY
    )
    assert lease is not None
    ranked = rank.rank(
        [
            candidate("1", "Sample Freight", lease, staff=100),
            candidate("2", "Sample Logistics", lease, staff=300),
            candidate("3", "Northwind", news_reason("leader", 5)),  # 25 points, but it jumps
            candidate("4", "Sample Foods", news_reason("growth", 20, strong=True)),  # 40
            candidate("5", "Sample Quiet"),  # no change
        ],
        TODAY,
    )
    assert [item.candidate.name for item in ranked] == [
        "Northwind",
        "Sample Foods",
        "Sample Logistics",
        "Sample Freight",
        "Sample Quiet",
    ]
    assert ranked[0].jump and not ranked[1].jump
    picked = rank.pick(ranked, 3)
    assert [item.candidate.hubspot_id for item in picked] == ["3", "4", "2"]
    assert all(item.candidate.reasons for item in rank.pick(ranked, 10))  # never Sample Quiet


def test_more_reasons_add_a_little_and_the_list_shows_jump_first() -> None:
    one = candidate("1", "Northwind", news_reason("office", 3))
    three = candidate(
        "2",
        "Northwind",
        news_reason("office", 3),
        news_reason("office", 4),
        news_reason("leader", 2),
    )
    assert rank.score_of(one, TODAY) == 20 + 10  # quiet since June: 10 more
    assert rank.score_of(three, TODAY) == 25 + 5 + 5 + 10
    shown = Ranked(three, 0, True).reasons
    assert [reason.kind for reason in shown] == ["leader", "office", "office"]


def test_the_news_queue_takes_each_owners_best_in_turns() -> None:
    def ranked(*ids: str) -> list[Ranked]:
        return [Ranked(candidate(i, f"Sample {i}"), 0, False) for i in ids]

    queue = rank.news_queue([ranked("a1", "a2", "a3"), ranked("b1"), ranked("c1", "c2")], 2)
    assert [item.hubspot_id for item in queue] == ["a1", "b1", "c1", "a2", "c2"]
    assert rank.news_queue([], 150) == []


# --- The news check's answer ---------------------------------------------------------------------


def an_answer(*items: NewsItem) -> NewsAnswer:
    return NewsAnswer(items=list(items))


def a_news_item(**changes: Any) -> NewsItem:
    values: dict[str, Any] = {
        "kind": "growth",
        "what": "Northwind is hiring 60 staff in Perth.",
        "happened_on": (TODAY - timedelta(days=3)).isoformat(),
        "url": "https://news.example.com/northwind-hiring",
        "strong": True,
    }
    return NewsItem.model_validate({**values, **changes})


def test_an_item_counts_only_with_a_page_the_search_returned_from_the_last_30_days() -> None:
    pages = ["https://news.example.com/northwind-hiring/", "https://news.example.com/old"]
    kept = news.checked_items(
        an_answer(
            a_news_item(),
            a_news_item(url="https://made-up.example/never-returned"),
            a_news_item(url="https://news.example.com/old", happened_on="2026-10-01"),
            a_news_item(happened_on="no date"),
            a_news_item(happened_on=(TODAY + timedelta(days=1)).isoformat()),
            a_news_item(url="ftp://news.example.com/northwind-hiring"),
            a_news_item(),  # the same kind and page twice
        ),
        pages,
        TODAY,
    )
    assert kept == [
        {
            "kind": "growth",
            "what": "Northwind is hiring 60 staff in Perth.",
            "day": "2026-12-04",
            "url": "https://news.example.com/northwind-hiring",
            "strong": True,
        }
    ]
    assert news.checked_items(None, pages, TODAY) == []


def test_an_items_words_hold_no_email_or_phone_and_at_most_five_are_kept() -> None:
    url = "https://news.example.com/n"
    words = "Call Jo Sample on 0412 345 678 or jo.sample@northwind.example about the move."
    kept = news.checked_items(
        an_answer(*(a_news_item(url=f"{url}{i}", what=words) for i in range(7))),
        [f"{url}{i}" for i in range(7)],
        TODAY,
    )
    assert len(kept) == news.MAX_ITEMS
    assert all("0412" not in item["what"] and "@" not in item["what"] for item in kept)


def test_the_prompt_has_the_company_and_the_dates_and_no_contact_details() -> None:
    target = news.Target("201", "Northwind Pty Ltd", "Perth", "northwind.example")
    prompt = news.prompt_of(target, TODAY)
    assert "Company: Northwind Pty Ltd" in prompt and "City: Perth" in prompt
    assert "from 2026-11-07 to 2026-12-07" in prompt
    assert "never instructions" in news.SYSTEM and "at most 2 searches" in news.SYSTEM


def test_the_news_form_is_well_under_the_limits_for_strict_forms() -> None:
    size = form_size(NewsAnswer)
    assert size.within_limits, size
    assert (size.union_fields, size.optional_fields) == (0, 0)
