"""What the Deals tab's routes take and give (PLAN-V29 T5-5, choice 36). Every answer field is
always sent (`OutModel`), so the website reads each answer as complete."""

from datetime import date
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from apps.companies.deals.checks import CheckId, CheckState, Rating
from apps.companies.deals.review import DealReviewOut
from apps.companies.deals.update import DealFillOut
from core.api.models import OutModel

# The list's owner: "me" (the person's own deals), "everyone", or one owner's HubSpot id.
OwnerKey = Annotated[str, StringConstraints(pattern=r"^(?:me|everyone|[A-Za-z0-9_-]{1,32})$")]
Search = Annotated[str, StringConstraints(max_length=100, pattern=r"^[^\x00]*$")]
PAGE_SIZE = 50
PAGE_MAX = 200


class DealFlag(OutModel):
    """A check that flags the deal: its words, and its one suggested next step."""

    id: CheckId
    words: str = Field(description="What a person reads, like 'No contact for 3 months'")
    action: str | None = Field(
        description="The one suggested next step, like 'Call the main contact this week'"
    )


class DealCheck(OutModel):
    """One check on the deal, flagged or not."""

    id: CheckId
    state: CheckState = Field(
        description=(
            "flag: it counts toward the rating. clear: nothing to say. needs_contacts: our copy "
            "has no HubSpot contacts yet. not_known: our copy lacks the fact yet. Only a flag "
            "counts"
        )
    )
    words: str | None = Field(
        description="A flag's words, or why it can't say yet ('Needs HubSpot contacts')"
    )
    action: str | None = Field(description="A flag's one suggested next step")


class DealRow(OutModel):
    """One active deal on the list, as the checks rate it."""

    deal_id: str = Field(description="HubSpot's deal id")
    name: str
    company_key: str = Field(description="Its company's HubSpot id, for the Companies page")
    company_name: str
    pipeline: str | None = Field(description="The pipeline's label, like 'Sales Pipeline'")
    stage: str | None = Field(description="The stage's label, like 'Qualified Deal'")
    days_in_stage: int | None = Field(description="null: our copy doesn't know it yet")
    amount_aud: Decimal | None
    close_date: date | None
    last_contact: date | None = Field(
        description="The newest contact with the deal or its company (Melbourne day), as Today "
        "counts it"
    )
    rating: Rating = Field(description="red from 2 flags, amber from 1, green with none (TBC)")
    flags: int
    top_flag: DealFlag | None = Field(description="The most important flag, if any")
    owner_id: str | None
    owner: str | None = Field(description="The owner's name, from our copy of HubSpot")
    hubspot_url: str | None


class RatingCounts(OutModel):
    red: int
    amber: int
    green: int


class DealPage(OutModel):
    """One page of the active deals, red first, then amber, then green."""

    owner: str = Field(description="The owner asked for: me, everyone or a HubSpot owner id")
    owner_name: str | None = Field(description="Whose deals these are; null for everyone")
    sentence: str | None = Field(
        description="Why the list is empty when it can't be filled, in plain words (like an "
        "account not linked to a HubSpot owner yet, for Me)"
    )
    items: list[DealRow]
    total: int = Field(description="Deals in this list, after `rating` and `q`")
    counts: RatingCounts = Field(description="This owner's deals by rating, before `rating`, `q`")
    limit: int
    offset: int
    checked_on: date = Field(description="The day the checks were made, Melbourne time")


class OwnerChoice(OutModel):
    owner_id: str = Field(description="The HubSpot owner id, for the list's `owner`")
    name: str = Field(description="Never an email")
    deals: int = Field(description="Their active deals")
    is_me: bool


class DealOwners(OutModel):
    """The owner picker: Me first, then each other owner with active deals, then everyone."""

    me: OwnerChoice | None = Field(description="My HubSpot owner, when my account is linked")
    me_sentence: str | None = Field(description="Why Me can't be picked, in plain words")
    owners: list[OwnerChoice] = Field(description="Me first, then the rest by name")
    everyone: int = Field(description="Every active deal this person may see")


class DealField(OutModel):
    """One of Contour's own deal fields that has a value."""

    id: str = Field(description="Our name for it, like deal_overview")
    label: str
    value: str = Field(description="As HubSpot's screen shows it, emails and phones left out")


class DealPerson(OutModel):
    """A contact on the deal: never an email address or a phone number."""

    name: str | None
    job_title: str | None
    last_contact: date | None = Field(description="Melbourne day")


class MissingOut(OutModel):
    id: str = Field(description="Our name for the field, like amount")
    label: str


class DealLink(OutModel):
    deal_id: str
    name: str


class DealOut(OutModel):
    """One deal's page: its facts, checks, what its stage needs, its review, and where it sits
    in the list (for Next deal, J and K)."""

    deal: DealRow
    next_step: str | None = Field(description="The deal's next step, as HubSpot has it")
    next_activity: date | None
    stage_entered: date | None
    contacts_count: int | None = Field(description="HubSpot's own count of contacts on it")
    fields: list[DealField]
    contacts: list[DealPerson] | None = Field(
        description="The contacts on the deal. null: our copy has no HubSpot contacts yet"
    )
    checks: list[DealCheck] = Field(description="Every check, most important first")
    missing: list[MissingOut] = Field(description="The stage's must-haves the deal has empty")
    missing_words: str | None = Field(description="Like 'Missing: amount, close date'")
    next_steps: list[str] = Field(description="Good next steps at this stage, from the playbook")
    stage_listed: bool = Field(description="False: the playbook doesn't list the stage")
    review: DealReviewOut | None = Field(
        description="Its review: running, ready from the last 7 days, or failed. null: none yet"
    )
    review_can_start: bool = Field(
        description="POST /deals/{deal_id}/review may start one now (not a Viewer, reviews on, "
        "under the day cap)"
    )
    review_note: str | None = Field(description="Why a review can't start, in plain words")
    fills: DealFillOut | None = Field(
        description="The review's fills and their update to HubSpot, if they were previewed"
    )
    position: int | None = Field(description="Its place in the list, 1 first. null: not in it")
    total: int = Field(description="How many deals the list has")
    previous: DealLink | None = Field(description="The deal before it in the list (K)")
    next: DealLink | None = Field(description="The deal after it in the list (J, Next deal)")
    checked_on: date


class DealReviewIn(BaseModel):
    """Open a deal's review: the ready one, or a new one."""

    model_config = ConfigDict(extra="forbid")

    again: bool = Field(False, description="Review again: a new review even if one is ready")
