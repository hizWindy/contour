"""A card's sealed check (PLAN-V40 T6-7, `card_check.py`), without the database: it comes back as
it was sealed, and is refused once changed, sealed with another key or too old. The largest one
fits what the save takes. Made-up values only."""

import uuid
from datetime import UTC, date, datetime, timedelta

from pydantic import SecretStr

from apps.strategy_meeting import card_check
from apps.strategy_meeting.card_check import CardCheck
from apps.strategy_meeting.schemas import CARD_CHECK_MAX
from core.config import Settings

NOW = datetime(2026, 12, 14, 1, 0, tzinfo=UTC)
NO_SECRET = Settings(_env_file=None)
A_SECRET = Settings(_env_file=None, postgres_password=SecretStr("sample-secret-one"))


def a_check(**changes: object) -> CardCheck:
    values: dict[str, object] = {
        "project_id": uuid.uuid4(),
        "field": "close_date",
        "meeting_on": date(2026, 12, 15),
        "version": 3,
        "by": uuid.uuid4(),
        "on": date(2027, 6, 30),
        "before": card_check.digest("2027-03-31"),
        "write_id": uuid.uuid4(),
    }
    values.update(changes)
    return CardCheck.model_validate(values)


def test_a_check_comes_back_as_it_was_sealed() -> None:
    for settings in (NO_SECRET, A_SECRET):
        check = a_check()
        sealed = card_check.seal(check, settings, NOW)
        assert card_check.unseal(sealed, settings, NOW + timedelta(minutes=9)) == check
        assert str(check.project_id) not in sealed  # the website can't read it


def test_a_changed_foreign_or_old_check_is_refused() -> None:
    sealed = card_check.seal(a_check(), A_SECRET, NOW)
    changed = sealed[:40] + ("A" if sealed[40] != "A" else "B") + sealed[41:]
    other = Settings(_env_file=None, postgres_password=SecretStr("sample-secret-two"))
    assert card_check.unseal(changed, A_SECRET, NOW) is None
    assert card_check.unseal(sealed, other, NOW) is None  # another server's key
    assert card_check.unseal(sealed, NO_SECRET, NOW) is None
    assert (
        card_check.unseal(sealed, A_SECRET, NOW + card_check.LIVES + timedelta(seconds=1)) is None
    )
    for junk in ("", "not a check", "é" * 20):
        assert card_check.unseal(junk, A_SECRET, NOW) is None


def test_the_largest_check_fits_what_the_save_takes() -> None:
    largest = a_check(
        field="next_action",
        version=2**31 - 1,
        on=None,
        what="\N{GRINNING FACE}" * 500,  # the next action's longest, 4 bytes a character
        due_on=date(2026, 12, 18),
        owner_id=uuid.uuid4(),
    )
    sealed = card_check.seal(largest, A_SECRET, NOW)
    assert len(sealed) <= CARD_CHECK_MAX
    assert card_check.unseal(sealed, A_SECRET, NOW) == largest


def test_a_digest_tells_no_value_from_an_empty_one() -> None:
    assert card_check.digest(None) != card_check.digest("")
    assert card_check.digest("2027-03-31") == card_check.digest("2027-03-31")
    assert len(card_check.digest("x" * 5_000)) == 32
