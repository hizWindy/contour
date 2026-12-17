"""The Strategy meeting's code rules of Part 1 (PLAN-V38 choices 3 and 19): when a project is
ready, and who owns its update. Pure: no database. Made-up people only."""

import uuid
from datetime import UTC, datetime

import pytest

from apps.strategy_meeting.rules import READY_WORDS, is_ready, owners

LAST_MEETING = datetime(2026, 12, 8, 23, 0, tzinfo=UTC)  # the last meeting ended
BEFORE = datetime(2026, 12, 7, 1, 0, tzinfo=UTC)
AFTER = datetime(2026, 12, 14, 1, 0, tzinfo=UTC)
LATER = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)


@pytest.mark.parametrize(
    ("saved_at", "last_meeting_at", "new_at", "ready"),
    [
        (None, LAST_MEETING, None, False),  # never updated
        (None, None, None, False),
        (BEFORE, None, LATER, True),  # no meeting yet: any saved update
        (AFTER, LAST_MEETING, LATER, True),  # updated since the last meeting
        (LAST_MEETING, LAST_MEETING, LATER, True),
        (BEFORE, LAST_MEETING, None, True),  # nothing new known since its last update
        (BEFORE, LAST_MEETING, BEFORE, True),
        (BEFORE, LAST_MEETING, datetime(2026, 12, 6, tzinfo=UTC), True),
        (BEFORE, LAST_MEETING, AFTER, False),  # something new since its last update
    ],
)
def test_ready_means_updated_or_nothing_new_since_the_last_update(
    saved_at: datetime | None,
    last_meeting_at: datetime | None,
    new_at: datetime | None,
    ready: bool,
) -> None:
    assert is_ready(saved_at=saved_at, last_meeting_at=last_meeting_at, new_at=new_at) is ready
    assert READY_WORDS == "Ready means updated, or nothing new since the last update."


def test_a_projects_update_belongs_to_its_bd_rep_and_its_client_relations_rep() -> None:
    jo, sam, kim, ash = (uuid.uuid4() for _ in range(4))
    linked = {"301": [jo], "302": [sam, kim]}  # Sam and Kim share one HubSpot user
    assert owners("301", None, None, linked) == {jo}
    assert owners("302", None, None, linked) == {sam, kim}
    assert owners("999", None, None, linked) == frozenset()  # an owner with no account
    assert owners(None, None, None, linked) == frozenset()
    # The Client relations rep from HubSpot (the field map reads it) ...
    assert owners("301", "302", None, linked) == {jo, sam, kim}
    # ... or kept in Contour HQ: an account, which owns only with a HubSpot user.
    assert owners("301", None, sam, linked, [jo, sam, kim]) == {jo, sam}
    assert owners("301", None, ash, linked, [jo, sam, kim]) == {jo}
