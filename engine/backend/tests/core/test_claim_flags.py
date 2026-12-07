"""`core/claim_flags.py` (PLAN-V35 choice 17): a claim's flags, in one place for Finance and the
Claims report."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest

from core.claim_flags import (
    FLAG_WORDS,
    FLAGS,
    WAIT_DAYS,
    days_waited,
    flags_of,
    limit_cents,
    melbourne_day,
    waiting_before,
    words,
)

NOW = datetime(2026, 12, 4, 9, 0, tzinfo=UTC)  # 8 pm on 4 December in Melbourne
LIMIT = limit_cents(Decimal("500"))


def flags(**changes: object) -> tuple[str, ...]:
    values: dict[str, object] = {
        "status": "sent",
        "amount_cents": 2740,
        "has_receipt": True,
        "sent_at": NOW,
        "now": NOW,
        "limit": LIMIT,
        **changes,
    }
    return flags_of(**values)  # type: ignore[arg-type]


def test_a_plain_claim_has_no_flag() -> None:
    assert flags() == ()


def test_no_receipt() -> None:
    assert flags(has_receipt=False) == ("no_receipt",)
    assert flags(has_receipt=False, status="paid") == ("no_receipt",)  # a fact: it stays


def test_over_the_limit_is_more_than_it_never_exactly_it() -> None:
    assert LIMIT == 50000
    assert flags(amount_cents=50000) == ()
    assert flags(amount_cents=50001) == ("over_limit",)
    assert flags(amount_cents=50001, status="paid") == ("over_limit",)
    assert flags(amount_cents=2740, limit=limit_cents(Decimal("27.39"))) == ("over_limit",)


def test_waiting_is_8_melbourne_days_not_8_times_24_hours() -> None:
    assert WAIT_DAYS == 8
    # Sent at 11:30 pm on 26 November in Melbourne: the 8th day is 4 December, from midnight.
    late = datetime(2026, 11, 26, 12, 30, tzinfo=UTC)
    assert melbourne_day(late).isoformat() == "2026-11-26"
    assert days_waited(late, NOW) == 8 and flags(sent_at=late) == ("waiting",)
    # An hour later it is the 27th there: 7 days.
    next_day = late + timedelta(hours=1)
    assert days_waited(next_day, NOW) == 7 and flags(sent_at=next_day) == ()
    # Just after midnight on 4 December in Melbourne, the claim of the 26th already waits 8 days,
    # though fewer than 8 times 24 hours have passed.
    midnight = datetime(2026, 12, 3, 13, 5, tzinfo=UTC)
    assert midnight - late < timedelta(days=8)
    assert flags(sent_at=late, now=midnight) == ("waiting",)


@pytest.mark.parametrize(
    ("status", "waits"),
    [
        ("sent", True),
        ("approved", True),
        ("paid", False),
        ("sent_back", False),
        ("withdrawn", False),
    ],
)
def test_only_a_claim_someone_still_has_to_act_on_waits(status: str, waits: bool) -> None:
    old = NOW - timedelta(days=30)
    assert ("waiting" in flags(status=status, sent_at=old)) is waits


def test_all_three_in_the_one_order_with_their_words() -> None:
    found = flags(has_receipt=False, amount_cents=90000, sent_at=NOW - timedelta(days=30))
    assert found == FLAGS == ("no_receipt", "over_limit", "waiting")
    assert words(found) == ["No receipt", "Over the limit", "Waiting 8 days"]
    assert set(FLAG_WORDS) == set(FLAGS)


@pytest.mark.parametrize("days", [1, 3, 8])
@pytest.mark.parametrize(
    "now",
    [
        NOW,
        datetime(2026, 4, 5, 15, 30, tzinfo=UTC),  # the night the clocks go back in Melbourne
        datetime(2026, 10, 4, 15, 30, tzinfo=UTC),  # and the day they go forward
        datetime(2026, 12, 31, 13, 0, tzinfo=UTC),  # midnight there, at the year's end
    ],
)
def test_the_databases_cut_off_agrees_with_the_day_count(now: datetime, days: int) -> None:
    """`waiting_before` is what the database compares with: a claim sent just before it has
    waited `days` days or more, and one sent at it has waited fewer."""
    cut = waiting_before(now, days)
    assert days_waited(cut - timedelta(seconds=1), now) >= days
    assert days_waited(cut, now) == days - 1
    assert cut.tzinfo is not None and cut.utcoffset() == timedelta(0)


def test_a_claim_sent_in_the_future_has_waited_no_days() -> None:
    assert days_waited(NOW + timedelta(days=2), NOW) == 0
