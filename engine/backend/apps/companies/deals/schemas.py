"""What the Deals tab's routes take and give (PLAN-V29 T5-5, choice 36). Every answer field is
always sent (`OutModel`), so the website reads each answer as complete.

PLAN-V31 T5-1 only added: a row's created date, its next-step button, its flags and the day it
entered its stage (`DealRow`), and each rating group's count and open value (`DealPage.groups`).
They are always sent, and the website's types leave them optional (`optional_in_types`), so its
test data written before still type-checks.

PLAN-V32 T2-3 added, the same way: each contact's last call and how it went (`DealPerson`), and
the company's news since the deal's last contact (`DealOut.since_last_contact`).

PLAN-V40 T1-4 added, the same way: both scores on every row (`DealRow.scores`), the scores with
their lost points and the four field ages on a deal's page (`DealOut.scores` and `stale`),
whether a check counts toward the rating (`counts`), and two more orders for the list, lowest
Admin score first and lowest Engagement score first (`DealSort`)."""

import uuid
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from apps.companies.deals.checks import CheckId, CheckState, Rating
from apps.companies.deals.gaps import DealGap, DealGaps, GapsTask
from apps.companies.deals.review import DealReviewOut
from apps.companies.deals.scores import Band, LostKind
from apps.companies.deals.update import DealFillOut
from apps.companies.deals.verdict import ChecksVerdict
from core.api.models import OutModel, no_default_in_types, optional_in_types
from core.company_leads import ReportSource
from core.hubspot.mapping import DealAge
from core.hubspot.writer import WriteOut

# The list's owner: "me" (the person's own deals), "everyone", or one owner's HubSpot id.
OwnerKey = Annotated[str, StringConstraints(pattern=r"^(?:me|everyone|[A-Za-z0-9_-]{1,32})$")]
Search = Annotated[str, StringConstraints(max_length=100, pattern=r"^[^\x00]*$")]
# A flag to filter by (PLAN-V31 T4-2). Any short text here: the service checks it against the
# rules' flags, so an unknown one gets plain words, not a list of codes.
FlagKey = Annotated[str, StringConstraints(max_length=40)]
PAGE_SIZE = 50
PAGE_MAX = 200

# The list's order (PLAN-V31 choice 32). newest: HubSpot's created date, newest first (the
# default). rating: red, then amber, then green, newest first inside each. PLAN-V40 choice 19:
# admin, the lowest Admin score first, and engagement, the lowest Engagement score first (a deal
# whose engagement isn't known yet last), newest first inside each score.
DealSort = Literal["newest", "rating", "admin", "engagement"]
# The button each row offers, from its top flag (PLAN-V31 choice 35). The website maps each to a
# flow it has: call_now opens call prep, set_next_step the fill for an empty next step,
# fix_close_date the deal (until a close date can be changed, A7), add_contact the deal in
# HubSpot (A8), and open the deal.
NextStep = Literal["call_now", "set_next_step", "fix_close_date", "add_contact", "open"]


COUNTS_HELP = (
    "false: its flag never counts toward the rating (PLAN-V40: the engagement checks no_meeting, "
    "one_person and close_after_lease, TBC). It still shows, with its action"
)


class DealFlag(OutModel):
    """A check that flags the deal: its words, and its one suggested next step."""

    # Added in PLAN-V40 T1-4: the API always sends it, and the website's types leave it optional.
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("counts"),
    )

    id: CheckId
    words: str = Field(description="What a person reads, like 'No contact for 3 months'")
    action: str | None = Field(
        description="The one suggested next step, like 'Call the main contact this week'"
    )
    counts: bool = Field(description=COUNTS_HELP)


class DealCheck(OutModel):
    """One check on the deal, flagged or not."""

    # Added in PLAN-V40 T1-4: the API always sends it, and the website's types leave it optional.
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("counts"),
    )

    id: CheckId
    state: CheckState = Field(
        description=(
            "flag: it flags the deal, and counts toward the rating when `counts` is true. clear: "
            "nothing to say. needs_contacts: our copy has no HubSpot contacts yet. not_known: "
            "our copy lacks the fact yet (for an engagement check: no calls or no meetings "
            "copied, and `words` says which). Only a flag counts"
        )
    )
    words: str | None = Field(
        description="A flag's words, or why it can't say yet ('Needs HubSpot contacts')"
    )
    action: str | None = Field(description="A flag's one suggested next step")
    counts: bool = Field(description=COUNTS_HELP)


class ScoreMark(OutModel):
    """A score as a list row shows it (PLAN-V40 choice 19): its number and its word."""

    value: int | None = Field(
        description=(
            "From 0 to 100. null: it can't be judged yet (the Engagement score, while our copy "
            "has no calls and no meetings)"
        ),
        examples=[70],
    )
    band: Band | None = Field(
        description="strong from 75, fair from 50, weak below (TBC). null with no value",
        examples=["fair"],
    )


class DealRowScores(OutModel):
    """Both scores of a deal, for its row."""

    admin: ScoreMark = Field(description="How much of the deal's HubSpot checklist is done")
    engagement: ScoreMark = Field(description="How much the client is talking to us")


class LostPoint(OutModel):
    """One thing a score is missing (PLAN-V40 choice 16). Never a name or the deal's own text."""

    kind: LostKind = Field(
        description=(
            "What it is about. The Admin score's: missing (a must-have field is empty), "
            "close_date_passed, nothing_booked (no next activity date today or later) and "
            "not_updated (a field with a limit last changed too long ago). The Engagement "
            "score's: last_contact, meetings, people and senior"
        )
    )
    field: str | None = Field(
        description="Our name for the deal field it is about, like amount or next_step, if one"
    )
    label: str = Field(description="A few words for what it is", examples=["Meetings, 90 days"])
    detail: str = Field(description="What we found, in a few words", examples=["none"])
    words: str = Field(description="All of it in one line", examples=["No meeting in 90 days"])
    got: int = Field(description="The points it got. An Admin item is worth 1", examples=[0])
    of: int = Field(description="The points it could get", examples=[25])


class DealScore(OutModel):
    """One score of a deal, with what it lost."""

    value: int | None = Field(
        description=(
            "From 0 to 100: `got` as a share of `of`. null: it can't be judged yet, and `note` "
            "says why"
        ),
        examples=[30],
    )
    band: Band | None = Field(
        description="strong from 75, fair from 50, weak below (TBC). null with no value",
        examples=["weak"],
    )
    got: int = Field(
        description="Admin: the checklist items done. Engagement: its points", examples=[30]
    )
    of: int = Field(
        description=(
            "Admin: the checklist items that could be judged (an item we can't judge yet, like "
            "a field with no age, isn't counted). Engagement: the points of the parts that "
            "could be judged: 100, or 75 while our copy holds calls and no meetings (the "
            "meetings part is left out, and `note` says so)"
        ),
        examples=[100],
    )
    lost: list[LostPoint] = Field(
        description="What it is missing, each in words with its points. Empty at 100"
    )
    note: str | None = Field(
        description=(
            "With no value: why, in plain words. With a value: what the score couldn't count, "
            "like 'Our HubSpot copy has no meetings yet, so this score leaves meetings out.' "
            "null when everything was counted"
        )
    )


class DealScores(OutModel):
    """Both scores of a deal, each with its lost points (PLAN-V40 choices 1 to 3)."""

    admin: DealScore = Field(
        description=(
            "The share of the deal's checklist that's done, each item the same weight: each "
            "must-have field for its stage, the close date not passed, something booked ahead, "
            "and the next step and the overview changed within their days"
        )
    )
    engagement: DealScore = Field(
        description=(
            "Out of 100, from the connected calls and the held meetings with the deal's company: "
            "the last real contact (40), meetings held in 90 days (25), client people reached "
            "(20) and a senior person reached (15). Every number TBC"
        )
    )


class StaleField(OutModel):
    """When one of the deal's fields last changed in HubSpot, and its limit (PLAN-V40 choices 4
    and 5), for "Not updated for a while"."""

    id: DealAge = Field(description="Our name for the field")
    label: str = Field(examples=["Next step"])
    changed_on: date | None = Field(
        description=(
            "The day HubSpot last changed it (Melbourne day), from its field history. null: our "
            "copy has no age for it yet (the next HubSpot sync that reads the deal fills it)"
        ),
        examples=["2026-10-12"],
    )
    days: int | None = Field(description="Days since it changed. null with no day", examples=[70])
    limit_days: int | None = Field(
        description=(
            "It is not updated for a while after this many days: 30 for the next step, 90 for "
            "the overview (TBC). null: no limit yet (the amount and the close date)"
        ),
        examples=[30],
    )
    stale: bool = Field(
        description=(
            "true: the field has a value and last changed more than its limit ago. An empty "
            "field is never stale: it is missing"
        )
    )


class DealRow(OutModel):
    """One active deal on the list, as the checks rate it."""

    # Added in PLAN-V31 T5-1: the API always sends them, and the website's types leave them
    # optional.
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        # `scores` came in PLAN-V40 T1-4, the same way.
        json_schema_extra=optional_in_types(
            "created_in_hubspot", "next_step", "flag_ids", "stage_entered", "scores"
        ),
    )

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
    rating: Rating = Field(
        description=(
            "red from 2 flags that count, amber from 1, green with none (TBC). A check with "
            "`counts` false never moves it"
        )
    )
    flags: int = Field(description="How many checks flag the deal, counting or not")
    top_flag: DealFlag | None = Field(description="The most important flag, if any")
    owner_id: str | None
    owner: str | None = Field(description="The owner's name, from our copy of HubSpot")
    hubspot_url: str | None
    created_in_hubspot: date | None = Field(
        description=(
            "The day HubSpot created the deal (its createdate), for 'Created 3 days ago' and the "
            "newest-first order. null: our copy doesn't know it (an export's row)"
        ),
        examples=["2026-11-30"],
    )
    next_step: NextStep = Field(
        description=(
            "The row's next-step button, from its top flag (PLAN-V31 choice 35): call_now for "
            "no_contact and stuck_in_stage; set_next_step for no_next_step; fix_close_date for "
            "close_date_passed; add_contact for few_contacts, no_decision_maker and "
            "senior_not_contacted; open for incumbent_or_competitor and a deal with no flag. "
            "PLAN-V40: call_now for no_meeting and one_person, fix_close_date for "
            "close_after_lease. Not the deal's own next step text (that is the deal page's "
            "`next_step`)"
        ),
    )
    flag_ids: list[CheckId] = Field(
        description=(
            "Every check that flags the deal, most important first (the first is `top_flag`). "
            "stuck_in_stage among them: in this stage for the rule's days (45, TBC) or more, the "
            "stale badge. close_date_passed: the close date has passed"
        ),
    )
    stage_entered: date | None = Field(
        description=(
            "The day it entered its stage (Melbourne day), the exact date behind "
            "`days_in_stage`. null: our copy doesn't know it yet"
        ),
    )
    scores: DealRowScores = Field(
        description=(
            "PLAN-V40: the Admin and the Engagement score, each with its number and its word, "
            "for 'Off track · Admin 70 · Engagement 30'. The deal's page has their lost points"
        ),
    )


class RatingCounts(OutModel):
    red: int
    amber: int
    green: int


class GroupTotal(OutModel):
    """A group of deals on the list: how many, and their open value."""

    count: int
    value_aud: Decimal = Field(
        description="The sum of their amounts, A$. A deal with no amount adds nothing",
        examples=["1250000.00"],
    )


class RatingGroups(OutModel):
    """The whole list's deals by rating, for the rating switch's counts and the groups' heads."""

    all: GroupTotal
    red: GroupTotal
    amber: GroupTotal
    green: GroupTotal


class DealPage(OutModel):
    """One page of the active deals, newest first, or red, then amber, then green."""

    # Added in PLAN-V31 T5-1: the API always sends it, and the website's types leave it optional.
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("groups"),
    )

    owner: str = Field(description="The owner asked for: me, everyone or a HubSpot owner id")
    owner_name: str | None = Field(description="Whose deals these are; null for everyone")
    sentence: str | None = Field(
        description="Why the list is empty when it can't be filled, in plain words (like an "
        "account not linked to a HubSpot owner yet, for Me)"
    )
    items: list[DealRow]
    total: int = Field(description="Deals in this list, after `rating`, `q` and `flag`")
    counts: RatingCounts = Field(
        description="This owner's deals by rating, before `rating`, `q` and `flag`"
    )
    groups: RatingGroups = Field(
        description=(
            "Each rating group's count and open value, and all of them together, for the whole "
            "list, not just this page: after `q` and `flag`, before `rating`, so the rating "
            "switch can say 'All 12, Red 3, Amber 4, Green 5'"
        ),
    )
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

    # PLAN-V32 T2-3's two are left out of `required` in the website's types, so its data written
    # before them still type-checks. The API always sends them.
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types("last_call", "last_call_outcome"),
    )

    name: str | None
    job_title: str | None
    last_contact: date | None = Field(description="Melbourne day")
    last_call: date | None = Field(
        None,
        description="The day of their newest call logged in HubSpot (Melbourne day), for "
        "'last tried 2 Nov'. None: no call with them is logged",
        json_schema_extra=no_default_in_types,
    )
    last_call_outcome: str | None = Field(
        None,
        description="How that call went, as HubSpot says it, like 'Connected' or 'No answer'. "
        "None: no call, or HubSpot has no outcome for it",
        json_schema_extra=no_default_in_types,
    )


class MissingOut(OutModel):
    id: str = Field(description="Our name for the field, like amount")
    label: str


class DealLink(OutModel):
    deal_id: str
    name: str


class SinceItem(OutModel):
    """One dated sign from the company's research report: news since the last contact."""

    date: str = Field(
        description="When it happened, as the report has it: YYYY-MM-DD, or YYYY-MM for a month "
        "(read as the month's first day)",
        examples=["2026-12-02"],
    )
    label: str = Field(description="The sign, in words", examples=["Hiring"])
    what_happened: str = Field(examples=["Northwind is hiring 40 roles in Sydney."])
    source: ReportSource = Field(
        description="Where it came from: web, hubspot, signalhire, property_daily, arealytics or "
        "core_signal"
    )
    source_url: str | None = Field(description="The page it rests on, if any")


class SinceLastContact(OutModel):
    """The company's news since the deal's last contact (PLAN-V32 choice 17): made by code from
    its fresh research report, with no Claude."""

    last_contact: date | None = Field(
        description="The deal's last contact (the row's `last_contact`, Melbourne day). None: no "
        "contact on record, so every dated sign up to today counts"
    )
    by_call: bool = Field(
        description="A call with the company is logged that day: 'Since your last contact · call "
        "on 2 Nov'. False: some other contact, or none"
    )
    report_id: uuid.UUID = Field(description="The research report, for its link")
    items: list[SinceItem] = Field(
        description="Signs dated after the last contact and up to today, newest first, 3 at "
        "most. Never a lease sign: its date is when the lease ends"
    )


class DealOut(OutModel):
    """One deal's page: its facts, checks, what its stage needs, its review, and where it sits
    in the list (for Next deal, J and K)."""

    # PLAN-V32 T2-3's `since_last_contact`, PLAN-V40 T1-4's `scores` and `stale`, T2-2's
    # `checks_verdict` and `mine`, and T2-3's `gaps`, are left out of `required` in the website's
    # types, so its data written before them still type-checks. The API always sends them.
    model_config = ConfigDict(
        json_schema_serialization_defaults_required=True,
        json_schema_extra=optional_in_types(
            "since_last_contact", "scores", "stale", "checks_verdict", "mine", "gaps"
        ),
    )

    deal: DealRow
    next_step: str | None = Field(description="The deal's next step, as HubSpot has it")
    next_activity: date | None
    stage_entered: date | None
    contacts_count: int | None = Field(description="HubSpot's own count of contacts on it")
    fields: list[DealField]
    contacts: list[DealPerson] | None = Field(
        description="The contacts on the deal, each with their last call. null: our copy has no "
        "HubSpot contacts yet"
    )
    since_last_contact: SinceLastContact | None = Field(
        None,
        description="The company's news since the deal's last contact, from its fresh research "
        "report (30 days), by code with no Claude. Only for a person with the Research tick. "
        "null: no tick, no fresh report, or no news since",
        json_schema_extra=no_default_in_types,
    )
    checks: list[DealCheck] = Field(
        description="Every check, most important first. The ones that don't count come last"
    )
    scores: DealScores = Field(
        description=(
            "PLAN-V40: the Admin and the Engagement score, each with its number, its word and "
            "the points it lost. The same for everyone who may see the deal"
        ),
    )
    stale: list[StaleField] = Field(
        description=(
            "PLAN-V40: when the next step, the deal overview, the amount and the close date last "
            "changed in HubSpot, each with its limit, always these four in this order. The ones "
            "with `stale` true are 'Not updated for a while'"
        ),
    )
    checks_verdict: ChecksVerdict = Field(
        description=(
            "PLAN-V40 (choice 13): the verdict from the deal's checks alone, free and never "
            "blank. Show it, as 'From the deal's checks', when `review` is null, isn't ready, or "
            "is ready with no `verdict` of its own (a review saved before PLAN-V40: show its "
            "`where_it_stands` under the word, as before). Its `word` is today's, so prefer it "
            "to a ready review's `verdict.word`, which is the word of the day it was made"
        ),
    )
    mine: bool = Field(
        description=(
            "PLAN-V40 (choice 12): true when the person looking is the deal's owner, by their "
            "HubSpot user. The review's `ask_owner` is for someone else's check-in, so hide it "
            "when true. false with sign-in off, or for an account with no HubSpot user"
        ),
    )
    gaps: DealGaps = Field(
        description=(
            "PLAN-V40 (choices 17 and 18): what HubSpot needs fixed on the deal, in three "
            "groups (missing, not updated for a while, doesn't match), its one line, and the "
            "task Send to {owner} makes. It replaces 'Missing for the {stage} stage' on the "
            "page; `missing` stays for the older parts"
        ),
    )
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


class GapsSendOut(OutModel):
    """Send to {owner}, checked or sent (PLAN-V40 choice 18)."""

    gaps: list[DealGap] = Field(description="Every gap the task lists, as the deal is now")
    task: GapsTask = Field(
        description="The task in words. `can_write` false: HubSpot can't take it now, so "
        "offer Copy, and `waiting_for` says why"
    )
    write: WriteOut | None = Field(
        description="The task's write, as the task route gives it: `previewed` after the check "
        "(nothing was sent), then `done`, `failed` or `uncertain` after the send, with its "
        "step `task:1`. null after a check made while HubSpot can't be written"
    )


class DealReviewIn(BaseModel):
    """Open a deal's review: the ready one, or a new one."""

    model_config = ConfigDict(extra="forbid")

    again: bool = Field(
        False,
        description="Review again: a new review even if one is ready. Since PLAN-V40 (choice "
        "29), when nothing the review reads has changed since the ready one, that one comes back "
        "at once with `unchanged` true, free, and nothing is sent to AI",
    )
    anyway: bool = Field(
        False,
        description="Review anyway (PLAN-V40 choice 29): a new review even when nothing has "
        "changed. It implies `again`. False when left out",
        json_schema_extra=no_default_in_types,
    )
