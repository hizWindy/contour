"""What Finance's claims routes take and give (PLAN-V35 T2-2). Every answer field is always sent
(`OutModel`).

Money is an exact decimal in Australian dollars with two places, sent as a string like "84.50":
never a float. The database keeps whole cents (`to_cents`, `to_dollars`).
"""

import uuid
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated, Final, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints

from apps.finance.tables import LIMITS
from core.api.models import NO_NUL_PATTERN, OutModel
from core.claim_flags import Flag

ClaimStatus = Literal["sent", "approved", "paid", "sent_back", "withdrawn"]
JobKind = Literal["ops_job", "hubspot_company", "none"]
# What this person may do with a claim now. The website shows a button for each.
ClaimAction = Literal["edit", "withdraw", "approve", "send_back", "undo_approve", "mark_paid"]
FlagFilter = Literal["no_receipt", "over_limit", "waiting", "any"]
AgeFilter = Literal["0-2", "3-7", "8+"]
ListOrder = Literal["oldest", "newest"]
# Why a claim in a batch was left as it was.
SkipReason = Literal[
    "own_claim",
    "not_found",
    "already_approved",
    "already_paid",
    "already_sent_back",
    "withdrawn",
    "not_approved",
    "pay_date_before_claim",  # the pay date is before the day of the spend
    "pay_date_before_sent",  # the pay date is before the Melbourne day it was last sent
    "changed",  # it isn't as the approver last read it, or someone's step landed first
]

STATUS_WORDS: Final[dict[str, str]] = {
    "sent": "Sent",
    "approved": "Approved",
    "paid": "Paid",
    "sent_back": "Sent back",
    "withdrawn": "Withdrawn",
}
NO_CLIENT: Final = "No client (office cost)"

CENT: Final = Decimal("0.01")
AMOUNT_MAX: Final = Decimal("100000.00")  # the most one claim can be for, in A$ (TBC)
BATCH_MAX: Final = 100  # the most claims one approve, undo or mark paid takes
PAGE_DEFAULT: Final = 25
PAGE_MAX: Final = 100
MONTH_PATTERN: Final = r"^(20\d\d)-(0[1-9]|1[0-2])$"

Money = Annotated[Decimal, Field(max_digits=9, decimal_places=2)]
MonthText = Annotated[str, StringConstraints(pattern=MONTH_PATTERN)]


def to_cents(amount: Decimal) -> int:
    """A$84.50 as 8450."""
    return int((amount * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def to_dollars(cents: int) -> Decimal:
    """8450 as A$84.50, exact."""
    return (Decimal(cents) / 100).quantize(CENT)


def usual_gst(amount: Decimal) -> Decimal:
    """The GST inside an amount at 10%: the amount divided by 11, to the cent (choice 12).
    A$110.00 holds A$10.00."""
    return (amount / 11).quantize(CENT, rounding=ROUND_HALF_UP)


# --- Answers -------------------------------------------------------------------------------------


class PersonRef(OutModel):
    """A person with an account: never an email address."""

    id: uuid.UUID
    name: str = Field(examples=["Jo Sample"])


class CategoryOut(OutModel):
    key: str = Field(examples=["travel"])
    name: str = Field(examples=["Travel and parking"])
    active: bool = Field(
        description="It can be picked for a new claim. A claim keeps one that was switched off"
    )


class ClaimJobOut(OutModel):
    """The client job a claim belongs to (choice 14)."""

    kind: JobKind = Field(
        description="ops_job: an Ops job. hubspot_company: a company in HubSpot. none: no client"
    )
    id: str | None = Field(
        description="The job's or the company's id. Empty for no client", examples=["301"]
    )
    label: str = Field(
        description="Its name as it was when the claim was sent, or 'No client (office cost)'",
        examples=["Northwind"],
    )


class ReceiptOut(OutModel):
    """A claim's receipt: what it is, never the file. The file comes from `url`."""

    content_type: Literal["image/jpeg", "image/png", "application/pdf"]
    size_bytes: int = Field(examples=[284_113])
    added_at: datetime
    url: str = Field(
        description=(
            "The API path that gives the file, for the claimant and the approvers only. A photo "
            "can go straight into an image; a PDF downloads"
        ),
        examples=["/api/v1/finance/claims/3f2b9c1d-0000-4000-8000-000000000000/receipt"],
    )


class ClaimOut(OutModel):
    """One claim, as its person or an approver sees it."""

    id: uuid.UUID
    person: PersonRef = Field(description="Who the claim is for: the person who sent it")
    mine: bool = Field(description="It is my own claim")
    spent_on: date = Field(description="The day of the spend, as on the receipt")
    what_for: str = Field(description="The shop, or what it was for", examples=["Taxi to site"])
    category: CategoryOut
    job: ClaimJobOut
    amount: Money = Field(description="What was paid, in A$, GST included", examples=["84.50"])
    gst: Money = Field(description="The GST inside the amount, in A$", examples=["7.68"])
    note: str | None
    status: ClaimStatus
    status_word: str = Field(
        description="Sent, Approved, Sent back, Paid or Withdrawn", examples=["Sent"]
    )
    sent_at: datetime = Field(
        description="When it was last sent: the first time, or again after it was sent back"
    )
    updated_at: datetime = Field(
        description=(
            "The claim's change mark. It moves with every change to the claim or its receipt. "
            "An approver sends it back with a decision, so they decide what they read: a claim "
            "that changed since is left as it was (`changed`)"
        )
    )
    days_waiting: int | None = Field(
        description=(
            "Whole Melbourne days since it was sent, while it is Sent or Approved. Empty for "
            "any other step"
        )
    )
    decided_by: PersonRef | None = Field(
        description="Who approved it or sent it back. Empty while it is only sent"
    )
    decided_at: datetime | None
    send_back_note: str | None = Field(
        description=(
            "What needs fixing, from the approver. It stays after the claim is sent again, so "
            "show it as the reason only while the claim is Sent back"
        )
    )
    paid_on: date | None = Field(description="The pay date. Empty until it is paid")
    paid_by: PersonRef | None = Field(description="Who marked it paid")
    receipt: ReceiptOut | None = Field(description="Empty: no receipt (it is flagged)")
    flags: list[Flag] = Field(
        description=(
            "no_receipt: it has no receipt. over_limit: its amount is more than the claim limit. "
            "waiting: not paid yet and sent 8 or more Melbourne days ago"
        )
    )
    flag_words: list[str] = Field(
        description="The flags in words, in the same order",
        examples=[["No receipt", "Waiting 8 days"]],
    )
    actions: list[ClaimAction] = Field(
        description=(
            "What I may do with it now. edit and withdraw: my own claim while it is Sent or "
            "Sent back (an edit of a sent-back claim sends it again). approve and send_back: an "
            "approver, on someone else's claim that is Sent. undo_approve and mark_paid: an "
            "approver, on someone else's claim that is Approved. Never my own claim, and none "
            "for a Viewer's approvals"
        )
    )


class ClaimsOut(OutModel):
    """A page of my own claims, the newest first."""

    items: list[ClaimOut]
    total: int = Field(description="How many claims match in all")
    limit: int
    offset: int


class ApproverClaimsOut(OutModel):
    """A page of everyone's claims, for an approver."""

    items: list[ClaimOut]
    total: int = Field(description="How many claims match the filters in all")
    amount_total: Money = Field(
        description="The amounts of every claim that matches, in A$, not only this page's",
        examples=["1240.00"],
    )
    limit: int
    offset: int
    people: list[PersonRef] = Field(
        description="Everyone who has sent a claim, by name, for the person filter (200 at most)"
    )
    claim_limit: Money = Field(
        description="The claim limit in A$: a claim over it is flagged", examples=["500.00"]
    )
    to_approve: int = Field(
        description=(
            "How many claims wait for me to approve: every Sent claim but my own, whatever the "
            "filters. The same number as Today's 'claims to approve', for Home's Finance card"
        ),
        examples=[4],
    )
    can_decide: bool = Field(
        description=(
            "I may approve, send back and mark paid: I have the tick, I am signed in, and I am "
            "not a Viewer. False: I can only look"
        )
    )


class ClaimFormOut(OutModel):
    """What the New claim sheet needs before it opens."""

    categories: list[CategoryOut] = Field(description="The categories that can be picked, in order")
    claim_limit: Money = Field(description="A claim over this, in A$, is flagged for the approver")
    file_max_bytes: int = Field(description="The biggest receipt the server takes: 2 MB")
    file_types: list[str] = Field(
        description="The types a receipt may be, read from the file's first bytes",
        examples=[["image/jpeg", "image/png", "application/pdf"]],
    )
    amount_max: Money = Field(description="The most one claim can be for, in A$")
    can_send: bool = Field(
        description="Someone is signed in, so a claim can be sent. False while sign-in is off"
    )
    can_approve: bool = Field(description="I have the Approve claims tick")


class JobPickOut(OutModel):
    """One client job to pick for a claim."""

    kind: JobKind
    id: str | None = Field(description="Empty for 'No client (office cost)'")
    label: str = Field(examples=["Northwind"])
    detail: str | None = Field(
        description="One more word to tell two apart, like a HubSpot company's city",
        examples=["Melbourne"],
    )


class JobPicksOut(OutModel):
    """The client jobs to pick from, for a search word (choice 14)."""

    picks: list[JobPickOut] = Field(
        description=(
            "Ops jobs first (once Ops is in), then HubSpot companies from our copy, then 'No "
            "client (office cost)', which is always last. At most `limit` of each kind"
        )
    )
    more: bool = Field(
        description="There are more HubSpot companies for this word: ask again with a higher offset"
    )


class SkippedOut(OutModel):
    """A claim a batch left as it was, and why in plain words."""

    id: uuid.UUID
    reason: SkipReason
    detail: str = Field(examples=["It was approved already."])


class BatchOut(OutModel):
    """What a batch did: the claims it changed, and the ones it left with why. Two approvers
    clicking at once never both act: the second finds its claims here under `skipped`."""

    done: list[ClaimOut] = Field(description="The claims that changed, as they are now")
    skipped: list[SkippedOut] = Field(description="The claims left as they were")


# --- Requests ------------------------------------------------------------------------------------


class ClaimPatch(BaseModel):
    """A change to my own claim while it is Sent or Sent back. Only the fields sent change."""

    model_config = ConfigDict(extra="forbid")

    spent_on: date | None = Field(None, description="The day of the spend: today or earlier")
    what_for: str | None = Field(
        None, min_length=1, max_length=LIMITS["claim.what_for"], pattern=NO_NUL_PATTERN
    )
    category: str | None = Field(None, max_length=LIMITS["category.key"], examples=["travel"])
    amount: Money | None = Field(None, gt=0, description="In A$, GST included", examples=["84.50"])
    gst: Money | None = Field(None, ge=0, description="In A$. 0 for no GST", examples=["7.68"])
    job_kind: JobKind | None = Field(
        None, description="With `job_id` for an Ops job or a HubSpot company; `none` for no client"
    )
    job_id: str | None = Field(None, max_length=LIMITS["claim.job_id"])
    note: str | None = Field(
        None,
        max_length=LIMITS["claim.note"],
        pattern=NO_NUL_PATTERN,
        description="An empty note takes the note away",
    )


class ClaimSeenIn(BaseModel):
    """One claim to decide, with the change mark the approver last read for it."""

    model_config = ConfigDict(extra="forbid")

    id: uuid.UUID
    updated_at: AwareDatetime = Field(
        description=(
            "The claim's `updated_at` as I last read it, from the row or the panel I am looking "
            "at. A claim that changed since then is skipped as `changed`"
        ),
        examples=["2026-12-04T09:00:00Z"],
    )


class ClaimsSeenIn(BaseModel):
    """The claims to approve, or to undo the approval of, each as I last read it."""

    model_config = ConfigDict(extra="forbid")

    claims: list[ClaimSeenIn] = Field(min_length=1, max_length=BATCH_MAX)


class PayIn(BaseModel):
    """The claims to mark paid, each as I last read it."""

    model_config = ConfigDict(extra="forbid")

    claims: list[ClaimSeenIn] = Field(min_length=1, max_length=BATCH_MAX)
    paid_on: date | None = Field(
        None,
        description=(
            "The pay date. Left out: today in Melbourne. Never after today, and never before a "
            "claim's own day of the spend or the Melbourne day it was last sent"
        ),
    )


class SendBackIn(BaseModel):
    """What needs fixing, and the claim's change mark as I last read it."""

    model_config = ConfigDict(extra="forbid")

    note: str = Field(
        min_length=1,
        max_length=LIMITS["claim.send_back_note"],
        pattern=NO_NUL_PATTERN,
        examples=["The receipt is cut off. Please add the whole receipt."],
    )
    updated_at: AwareDatetime = Field(
        description=(
            "The claim's `updated_at` as I last read it. A claim that changed since then stays "
            "as it was: 409 `changed`"
        ),
        examples=["2026-12-04T09:00:00Z"],
    )
