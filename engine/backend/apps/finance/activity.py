"""Finance's part of a person's Activity page (PLAN-V35 T2-2 and T3-2; PLAN-V26 Part 3).

Under "Sent": the claims the person sent, the claims they approved, and the claims they marked
paid. Each row is the claim's "what for" with its amount, and for an approver's rows whose claim
it was. A withdrawn claim isn't listed.

And for Card coding: the card statements the person loaded, and the exports they made, each with
how many lines. Never a card line's words. An export that was undone isn't listed. Card coding's
Claude spending shows under "Card coding" (`AppSpec.spend_kinds`).
"""

import uuid
from typing import Final

from sqlalchemy import ColumnElement, Text, case, cast, func, literal, select
from sqlalchemy.orm import InstrumentedAttribute, aliased

from apps.finance.tables import CardExport, CardStatement, Claim
from core.activity import ActivityPart, Rows
from core.auth.models import User

STATES: Final = {
    "claim_sent": "Claim sent",
    "claim_approved": "Claim approved",
    "claim_paid": "Claim marked paid",
    "card_statement_loaded": "Card statement loaded",
    "card_export_made": "Card lines exported",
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


def _lines(count: InstrumentedAttribute[int]) -> ColumnElement[str]:
    """How many lines, like "38 lines"."""
    return case(
        (count == 1, "1 line"), else_=func.concat(func.to_char(count, "FM999,990"), " lines")
    )


def card_statements_loaded(user_id: uuid.UUID) -> Rows:
    return select(
        cast(CardStatement.id, Text).label("id"),
        CardStatement.loaded_at.label("at"),
        CardStatement.label.label("what"),
        _lines(CardStatement.line_count).label("detail"),
        literal("card_statement_loaded").label("state"),
    ).where(CardStatement.loaded_by == user_id)


def card_exports_made(user_id: uuid.UUID) -> Rows:
    return select(
        cast(CardExport.id, Text).label("id"),
        CardExport.made_at.label("at"),
        func.concat(func.to_char(CardExport.month, "FMMonth YYYY"), " card lines").label("what"),
        _lines(CardExport.line_count).label("detail"),
        literal("card_export_made").label("state"),
    ).where(CardExport.made_by == user_id)


ACTIVITY: Final = (
    ActivityPart("sent", claims_sent, STATES),
    ActivityPart("sent", claims_approved, STATES),
    ActivityPart("sent", claims_paid, STATES),
    ActivityPart("sent", card_statements_loaded, STATES),
    ActivityPart("sent", card_exports_made, STATES),
)
