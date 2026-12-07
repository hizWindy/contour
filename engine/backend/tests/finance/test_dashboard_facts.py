"""PLAN-V35 T2-5: what Finance tells Reporting about its claims, through core's hook: which
claims, and never a word a person typed. Every name is made up."""

import uuid
from dataclasses import fields
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest

from apps.finance import dashboard_facts
from apps.finance.app import APP
from apps.finance.tables import Claim, Receipt
from core.auth.models import User
from core.dashboard_facts import ClaimFact
from tests.core.auth_world import World, make_platform_admin
from tests.finance.helpers import person

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 2, 10, 0, tzinfo=UTC)  # 9 pm on 2 December in Melbourne
SINCE = NOW - timedelta(days=130)  # 25 July
PRIVATE = "Dinner, a private note"


@pytest.fixture
async def boss(world: World) -> User:
    world.clock.now = NOW
    return await make_platform_admin(world, name="Al Sample")


def claim(person_id: uuid.UUID, by: uuid.UUID, what: str, status: str, **values: Any) -> Claim:
    sent_at = values.pop("sent_at", NOW - timedelta(days=3))
    decided = status in ("approved", "paid", "sent_back")
    paid_on = values.pop("paid_on", None)
    return Claim(
        id=uuid.uuid4(),
        person_id=person_id,
        spent_on=values.pop("spent_on", date(2026, 11, 20)),
        what_for=what,
        category=values.pop("category", "travel"),
        amount_cents=values.pop("amount_cents", 1000),
        gst_cents=0,
        note=PRIVATE,
        status=status,
        sent_at=sent_at,
        decided_by=by if decided else None,
        decided_at=sent_at if decided else None,
        send_back_note=PRIVATE if status == "sent_back" else None,
        paid_on=paid_on,
        paid_by=by if paid_on else None,
        paid_at=sent_at if paid_on else None,
        **values,
    )


async def test_reporting_gets_every_unpaid_claim_and_the_others_of_the_window(
    world: World, boss: User
) -> None:
    jo = await person(world, "jo")
    long_ago = datetime(2025, 6, 1, tzinfo=UTC)
    rows = [
        claim(
            jo.id, boss.id, "Old and unpaid", "sent", sent_at=long_ago, spent_on=date(2025, 5, 30)
        ),
        claim(
            jo.id,
            boss.id,
            "Old and approved",
            "approved",
            sent_at=long_ago + timedelta(days=1),
            spent_on=date(2025, 5, 30),
        ),
        claim(jo.id, boss.id, "Paid lately", "paid", paid_on=date(2026, 11, 28)),
        claim(
            jo.id,
            boss.id,
            "Paid long ago",
            "paid",
            sent_at=long_ago,
            spent_on=date(2025, 5, 30),
            paid_on=date(2025, 6, 9),
        ),
        claim(jo.id, boss.id, "Sent back", "sent_back", sent_at=NOW - timedelta(days=2)),
        claim(jo.id, boss.id, "Withdrawn", "withdrawn"),
        claim(jo.id, boss.id, "Deleted", "sent", deleted_at=NOW),
    ]
    async with world.factory() as db:
        db.add_all(rows)
        await db.flush()
        photo = b"\xff\xd8\xff" + b"made up"
        db.add(
            Receipt(
                claim_id=rows[2].id,
                content=photo,
                content_type="image/jpeg",
                size_bytes=len(photo),
                sha256="b" * 64,
            )
        )
        await db.commit()
    names = {str(row.id): row.what_for for row in rows}
    async with world.factory() as db:
        found = await dashboard_facts.claims(db, SINCE, NOW)
    assert [names[fact.id] for fact in found] == [
        "Old and unpaid",  # money that waits counts however old it is
        "Old and approved",
        "Paid lately",
        "Sent back",
    ]  # the oldest sent first; never the withdrawn, the deleted, or one paid before the window
    lately = next(fact for fact in found if names[fact.id] == "Paid lately")
    assert (lately.status, lately.paid_on, lately.has_receipt) == ("paid", date(2026, 11, 28), True)
    assert (lately.category, lately.category_name) == ("travel", "Travel and parking")
    assert (lately.amount_cents, lately.person_id) == (1000, jo.id)
    assert [fact.has_receipt for fact in found] == [False, False, True, False]
    # Nothing a person typed is in a record.
    assert PRIVATE not in repr(found) and "Old and unpaid" not in repr(found)


def test_a_record_has_no_field_for_words_a_name_or_a_file() -> None:
    assert [field.name for field in fields(ClaimFact)] == [
        "id",
        "person_id",
        "status",
        "spent_on",
        "category",
        "category_name",
        "amount_cents",
        "sent_at",
        "paid_on",
        "has_receipt",
    ]
    assert APP.dashboard_facts is dashboard_facts.FACTS
    assert dashboard_facts.FACTS.app == "finance"
    assert (dashboard_facts.FACTS.calls, dashboard_facts.FACTS.pre_reads) == (None, None)
