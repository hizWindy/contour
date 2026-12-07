"""Finance's part of a person's Activity page (PLAN-V35 T2-2; PLAN-V26 Part 3).

Under "Sent": the claims the person sent, the claims they approved, and the claims they marked
paid. Each row is the claim's "what for" with its amount, and for an approver's rows whose claim
it was. A withdrawn claim isn't listed. No Claude here, so no spending.
"""

import uuid
from typing import Final

from sqlalchemy import Text, cast, func, literal, select
from sqlalchemy.orm import aliased

from apps.finance.tables import Claim
from core.activity import ActivityPart, Rows
from core.auth.models import User

STATES: Final = {
    "claim_sent": "Claim sent",
    "claim_approved": "Claim approved",
    "claim_paid": "Claim marked paid",
}
NOT_DELETED: Final = Claim.deleted_at.is_(None)
# A$84.50, from whole cents, by the database.
AMOUNT: Final = func.concat(
    "A$", func.to_char(Claim.amount_cents / literal(100.0), "FM999,999,990.00")
)


def claims_sent(user_id: uuid.UUID) -> Rows:
    return select(
        cast(Claim.id, Text).label("id"),
        Claim.sent_at.label("at"),
        Claim.what_for.label("what"),
        AMOUNT.label("detail"),
        literal("claim_sent").label("state"),
    ).where(Claim.person_id == user_id, Claim.status != "withdrawn", NOT_DELETED)


def claims_approved(user_id: uuid.UUID) -> Rows:
    person = aliased(User)
    return (
        select(
            cast(Claim.id, Text).label("id"),
            Claim.decided_at.label("at"),
            Claim.what_for.label("what"),
            func.concat(AMOUNT, ", ", person.name).label("detail"),
            literal("claim_approved").label("state"),
        )
        .join(person, person.id == Claim.person_id)
        .where(
            Claim.decided_by == user_id,
            Claim.status.in_(("approved", "paid")),
            NOT_DELETED,
        )
    )


def claims_paid(user_id: uuid.UUID) -> Rows:
    person = aliased(User)
    return (
        select(
            cast(Claim.id, Text).label("id"),
            Claim.paid_at.label("at"),
            Claim.what_for.label("what"),
            func.concat(AMOUNT, ", ", person.name).label("detail"),
            literal("claim_paid").label("state"),
        )
        .join(person, person.id == Claim.person_id)
        .where(Claim.paid_by == user_id, Claim.status == "paid", NOT_DELETED)
    )


ACTIVITY: Final = (
    ActivityPart("sent", claims_sent, STATES),
    ActivityPart("sent", claims_approved, STATES),
    ActivityPart("sent", claims_paid, STATES),
)
