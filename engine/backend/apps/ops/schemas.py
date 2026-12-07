"""What Ops' routes take and give (PLAN-V35 Part 4). Every answer field is always sent
(`OutModel`). Money is whole cents, as integers: never a float. Days are Melbourne dates, and
moments are UTC with their zone."""

import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from apps.ops.rules import Source, Stage, VariationStatus
from apps.ops.tables import CENTS_MAX, DESCRIPTION_MAX, NAME_MAX, NOTE_MAX, SITE_MAX
from core.api.models import NO_NUL_PATTERN, OutModel

Cents = Annotated[int, Field(ge=0, le=CENTS_MAX)]
SignedCents = Annotated[int, Field(ge=-CENTS_MAX, le=CENTS_MAX)]
Percent = Annotated[int, Field(ge=0, le=100)]
# Text from a person: tidied at the edges, with no NUL (the database can't keep one).
Name = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=NAME_MAX, pattern=NO_NUL_PATTERN
    ),
]
Site = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=SITE_MAX, pattern=NO_NUL_PATTERN)
]
Note = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=NOTE_MAX, pattern=NO_NUL_PATTERN)
]
Description = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=DESCRIPTION_MAX, pattern=NO_NUL_PATTERN
    ),
]
HubSpotId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,32}$")]
Version = Annotated[
    int,
    Field(
        ge=1,
        le=2_147_483_647,
        description=(
            "The job's `version` as I read it. A change made from an older copy is refused "
            "(409 `job_changed`), so it never undoes someone else's"
        ),
    ),
]


class JobStageOut(OutModel):
    """One stage a job moves through."""

    key: Stage
    label: str = Field(description="The words on screen", examples=["Design and approvals"])
    open: bool = Field(description="A job at this stage is still open. False for Done only")


class JobStagesOut(OutModel):
    stages: list[JobStageOut] = Field(description="In the order a job moves through them")


class JobPersonOut(OutModel):
    """An account, by name: never an email address."""

    id: uuid.UUID
    name: str = Field(examples=["Jo Sample"])


class JobPeopleOut(OutModel):
    people: list[JobPersonOut] = Field(
        description="Who can be a project manager: everyone with the Ops tick who isn't a Viewer"
    )


class JobClientOut(OutModel):
    """A HubSpot company from our copy, to pick as a job's client."""

    hubspot_company_id: str = Field(examples=["301"])
    name: str = Field(examples=["Northwind"])
    city: str | None = Field(examples=["Melbourne"])


class JobClientsOut(OutModel):
    clients: list[JobClientOut] = Field(description="At most 20, names that start with it first")


class JobRow(OutModel):
    """A job as the Jobs list shows it."""

    id: uuid.UUID
    client_name: str = Field(examples=["Northwind"])
    hubspot_company_id: str | None = Field(
        description="The client's id in our HubSpot copy. Empty: the client was typed"
    )
    hubspot_deal_id: str | None = Field(description="The won deal it came from. Empty: none")
    deal_name: str | None = Field(examples=["Northwind - Fitout"])
    site_address: str = Field(examples=["Level 3, 1 Sample Street, Melbourne"])
    manager: JobPersonOut | None = Field(description="The project manager. Empty: nobody yet")
    stage: Stage
    stage_label: str = Field(examples=["On site"])
    start_on: date | None
    agreed_handover: date | None = Field(description="The handover date agreed with the client")
    expected_handover: date | None = Field(description="When we now expect to hand over")
    handed_over_on: date | None = Field(description="The day it moved to Done. Done jobs only")
    handover_day: date | None = Field(
        description=(
            "The handover day that counts: the day it was handed over, else the expected one, "
            "else the agreed one. Empty: the job has no date yet"
        )
    )
    budget_cents: int | None = Field(description="The budget, in cents. Empty: not known yet")
    approved_variations_cents: int = Field(
        description="The approved variations added up, in cents (a credit lowers it)"
    )
    budget_with_variations_cents: int | None = Field(
        description="The budget with the approved variations: what `spent_cents` is held against"
    )
    spent_cents: int = Field(description="Spent so far, in cents")
    percent_done: int = Field(description="How much of the work is done, 0 to 100")
    variations_waiting: int = Field(description="How many variations wait for the client")
    variations_waiting_cents: int = Field(description="Their amounts added up, in cents")
    oldest_variation_sent_on: date | None = Field(
        description="The day the oldest waiting variation was sent. Empty: none waits"
    )
    on_time: bool = Field(
        description=(
            "On time: Done, or with no agreed date, or expected on or before the agreed date "
            "while that date hasn't passed. The opposite of `late`"
        )
    )
    late: bool = Field(
        description=(
            "Late: an open job whose expected handover is after the agreed one, or whose agreed "
            "date has passed"
        )
    )
    days_late: int = Field(description="How many days late. 0 when on time")
    status_label: str = Field(description="On time or Late, as on screen", examples=["On time"])
    over_budget: bool = Field(
        description="Spent is more than the budget with the approved variations"
    )
    source: Source = Field(description="deal: a won deal. hand: added by hand. csv: the old tool")
    version: int = Field(description="Goes up by one at every change. Send it back with a change")
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = Field(description="Empty unless an admin asked for deleted jobs")


class JobsOut(OutModel):
    items: list[JobRow]
    total: int = Field(description="How many jobs match in all")
    limit: int
    offset: int


class VariationOut(OutModel):
    """A change to a job that the client must approve."""

    id: uuid.UUID
    job_id: uuid.UUID
    description: str = Field(examples=["More power points in the boardroom"])
    amount_cents: int = Field(description="In cents. Below zero: a credit")
    sent_on: date
    status: VariationStatus
    status_label: str = Field(examples=["Waiting"])
    decided_on: date | None = Field(description="The day it was approved or declined")
    days_waiting: int | None = Field(
        description="Days since it was sent, while it waits. Empty once decided"
    )
    created_at: datetime
    updated_at: datetime


class JobChangeOut(OutModel):
    """One line of a job's history."""

    id: uuid.UUID
    at: datetime
    by: JobPersonOut | None = Field(
        description="Who changed it. Empty: the daily job, or an account that is gone"
    )
    field: str = Field(
        description=(
            "created, stage, agreed_handover, expected_handover, budget_cents, manager, deleted "
            "or restored"
        )
    )
    from_value: str | None = Field(description="The value before, as saved")
    to_value: str | None = Field(description="The value after, as saved")
    line: str = Field(
        description="The change in plain words, ready to show",
        examples=["Stage: Ordering to On site"],
    )


class JobOut(JobRow):
    """One job, with its note, its variations and its history."""

    note: str
    variations: list[VariationOut] = Field(description="The newest sent first")
    history: list[JobChangeOut] = Field(description="The newest first, at most 200")


class JobIn(BaseModel):
    """A job added by hand."""

    model_config = ConfigDict(extra="forbid")

    client_name: Name | None = Field(
        default=None,
        description=(
            "The client's name, typed. Left out with `hubspot_company_id`: our copy's name is used"
        ),
        examples=["Northwind"],
    )
    hubspot_company_id: HubSpotId | None = Field(
        default=None, description="The client picked from our HubSpot copy (`GET /ops/clients`)"
    )
    site_address: Site = ""
    manager_id: uuid.UUID | None = Field(
        default=None, description="One of `GET /ops/managers`. Empty: nobody yet"
    )
    stage: Stage = "design_approvals"
    start_on: date | None = None
    agreed_handover: date | None = None
    expected_handover: date | None = None
    budget_cents: Cents | None = None
    spent_cents: Cents = 0
    percent_done: Percent = 0
    note: Note = ""

    @model_validator(mode="after")
    def _a_client(self) -> "JobIn":
        if self.client_name is None and self.hubspot_company_id is None:
            raise ValueError("Give the client's name, or pick the client from HubSpot")
        return self


class JobEdit(BaseModel):
    """A change to a job. Only the fields sent change. The stage has its own route."""

    model_config = ConfigDict(extra="forbid")

    version: Version
    client_name: Name | None = None
    hubspot_company_id: HubSpotId | None = Field(
        default=None, description="null (sent) takes the HubSpot company off the job"
    )
    site_address: Site | None = None
    manager_id: uuid.UUID | None = Field(default=None, description="null (sent): nobody")
    start_on: date | None = None
    agreed_handover: date | None = None
    expected_handover: date | None = None
    budget_cents: Cents | None = None
    spent_cents: Cents | None = None
    percent_done: Percent | None = None
    note: Note | None = None


class JobStageIn(BaseModel):
    """A job's move to another stage."""

    model_config = ConfigDict(extra="forbid")

    version: Version
    stage: Stage
    handed_over_on: date | None = Field(
        default=None,
        description=(
            "With `done` only: the day it was handed over. Left out: today, in Melbourne. Never "
            "after today"
        ),
    )


class JobVersionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: Version


class VariationIn(BaseModel):
    """A new variation. It starts as waiting."""

    model_config = ConfigDict(extra="forbid")

    description: Description
    amount_cents: SignedCents = Field(description="In cents. Below zero: a credit")
    sent_on: date | None = Field(default=None, description="Left out: today, in Melbourne")


class VariationEdit(BaseModel):
    """A change to a variation's words, amount or sent day. Only the fields sent change."""

    model_config = ConfigDict(extra="forbid")

    description: Description | None = None
    amount_cents: SignedCents | None = None
    sent_on: date | None = None


class VariationDecisionIn(BaseModel):
    """What the client said about a variation."""

    model_config = ConfigDict(extra="forbid")

    status: VariationStatus = Field(
        description="approved or declined. waiting takes a decision back"
    )
    decided_on: date | None = Field(
        default=None,
        description="The day it was decided. Left out: today, in Melbourne. Not for waiting",
    )


class WeekJob(OutModel):
    """A job on the "This week" box."""

    id: uuid.UUID
    client_name: str
    site_address: str
    manager: JobPersonOut | None
    stage: Stage
    stage_label: str
    handover_day: date | None
    days_late: int
    line: str = Field(examples=["Handover Thu 10 Dec"])


class WeekVariation(OutModel):
    """A waiting variation on the "This week" box."""

    id: uuid.UUID
    job_id: uuid.UUID
    client_name: str
    description: str
    amount_cents: int
    sent_on: date
    days_waiting: int
    line: str = Field(examples=["Waiting 21 days"])


class ThisWeekOut(OutModel):
    """The "This week" box: at most 5 rows a list, each with the full count."""

    from_day: date = Field(description="Today, in Melbourne")
    to_day: date = Field(description="6 days on: 7 days in all")
    handovers: list[WeekJob] = Field(description="Open jobs whose handover day is in the 7 days")
    handovers_total: int
    late: list[WeekJob] = Field(description="Late jobs, the most days late first")
    late_total: int
    variations: list[WeekVariation] = Field(description="Waiting variations, the oldest first")
    variations_total: int


class FromDealOut(OutModel):
    """A deal's job, found or made."""

    job: JobOut
    made: bool = Field(description="True: the job was made just now. False: it was there")


# --- The one-time load of the old tool's jobs ---------------------------------------------------

CsvField = Literal[
    "client",
    "site",
    "stage",
    "manager",
    "start_on",
    "agreed_handover",
    "expected_handover",
    "budget",
    "spent",
    "percent_done",
    "note",
]


class JobCsvProblem(OutModel):
    """A row of the file that can't be loaded, and why."""

    row: int = Field(description="The row's number in the file: the header is row 1")
    reason: str = Field(examples=["The agreed handover '31/02/2027' isn't a date."])


class JobCsvRow(OutModel):
    """A row of the file as it would load."""

    row: int
    client_name: str
    site_address: str
    stage: Stage
    stage_label: str
    manager: JobPersonOut | None
    start_on: date | None
    agreed_handover: date | None
    expected_handover: date | None
    budget_cents: int | None
    spent_cents: int
    percent_done: int
    already_loaded: bool = Field(
        description="A job with the same client and site is there already: it won't load again"
    )


class JobCsvPreviewOut(OutModel):
    """What the file would load, before anything is saved."""

    header: list[str] = Field(description="The file's column names, in order")
    columns: dict[str, str] = Field(
        description=(
            "Which column is which, as it would be used: my choice, else the one remembered for "
            "this header, else a guess from the column names. Keys: client, site, stage, "
            "manager, start_on, agreed_handover, expected_handover, budget, spent, "
            "percent_done, note"
        )
    )
    remembered: bool = Field(description="The choice was kept from an earlier load of this header")
    needs_columns: bool = Field(
        description="No column is picked for the client yet: ask which column is which"
    )
    rows: int = Field(description="Rows in the file, the header not counted")
    ready: int = Field(description="Rows that would load as new jobs")
    already_loaded: int = Field(description="Rows whose job is there already")
    problems: list[JobCsvProblem] = Field(description="Rows that can't be read, at most 200")
    problems_total: int
    sample: list[JobCsvRow] = Field(description="The first 20 rows that can be read")


class JobCsvLoadOut(OutModel):
    """What the load did. The rows that could be read are loaded; the others are listed."""

    loaded: int = Field(description="New jobs made")
    already_loaded: int = Field(description="Rows left out: their job was there already")
    problems: list[JobCsvProblem] = Field(description="Rows that couldn't be read, at most 200")
    problems_total: int
