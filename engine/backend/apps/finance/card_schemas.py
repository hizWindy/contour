"""What Card coding's routes take and give (PLAN-V35 T3-2 and T3-3). Every answer field is
always sent (`OutModel`), and every model's name starts with `Card`.

Money is an exact decimal in Australian dollars with two places, sent as a string like "27.40":
never a float. **A spend is above zero and a refund below**, whatever the bank's file wrote. The
database keeps whole cents.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Final, Literal

from pydantic import BaseModel, ConfigDict, Field

from apps.finance.schemas import MonthText, PersonRef
from apps.finance.tables import LIMITS
from core.api.models import NO_NUL_PATTERN, OutModel

CardLineStatus = Literal["to_code", "coded", "exported"]
CardExportLayout = Literal["xero", "myob"]
CardSuggestionKind = Literal["sure", "question"]
CardSuggestedBy = Literal["ai", "rule"]
CardSuggestState = Literal["none", "running", "ready", "failed"]
CardSpendSign = Literal["positive", "negative"]
CardColumn = Literal["date", "description", "amount", "card_holder"]
CardAccountsLayout = Literal["xero", "myob", "other"]
CardSuggestionFilter = Literal["sure", "question", "none"]
CardReceiptFilter = Literal["missing", "attached"]
CardSort = Literal["oldest", "newest", "biggest"]
# What I may do with a line now. The website shows a button for each.
CardLineAction = Literal["code", "confirm", "uncode", "receipt"]
# Why a line in a batch was left as it was.
CardSkipReason = Literal[
    "not_found",
    "changed",  # someone else changed it since this copy was read
    "already_coded",
    "exported",
    "not_sure",  # it has no "sure" suggestion to confirm
    "account_off",  # its suggested account was switched off
    "not_coded",
]

CARD_STATUS_WORDS: Final[dict[str, str]] = {
    "to_code": "To code",
    "coded": "Coded",
    "exported": "Exported",
}
CARD_BATCH_MAX: Final = 200  # the most lines one confirm or undo takes
CARD_PAGE_DEFAULT: Final = 50
CARD_PAGE_MAX: Final = 200
CARD_ACCOUNTS_PAGE_MAX: Final = 500

CardMoney = Annotated[Decimal, Field(max_digits=14, decimal_places=2)]


# --- The account list ----------------------------------------------------------------------------


class CardAccountOut(OutModel):
    """One account of the account list."""

    code: str = Field(examples=["6-1200"])
    name: str = Field(examples=["Travel"])
    kind: str | None = Field(
        description="What the file says it is, like Expense", examples=["Expense"]
    )
    active: bool = Field(
        description="It can be picked for a line. A line keeps one that was switched off"
    )


class CardAccountsOut(OutModel):
    """A page of the account list, by code."""

    items: list[CardAccountOut]
    total: int = Field(description="How many accounts match in all")
    active_total: int = Field(description="How many accounts can be picked, whatever the filter")
    limit: int
    offset: int


class CardFileProblem(OutModel):
    """A row of a file that can't be read, and why in plain words."""

    row: int = Field(description="The row's number in the file. The first row is 1")
    reason: str = Field(examples=["The amount '12,5' isn't dollars and cents, like 27.40."])


class CardAccountsPreviewOut(OutModel):
    """What loading this account list would do. Nothing is saved."""

    layout: CardAccountsLayout = Field(
        description="Whose export it looks like: xero, myob, or other (a code and a name column)"
    )
    rows: int = Field(description="How many rows the file has, without its column names")
    new: int = Field(description="Accounts we don't have yet")
    changed: int = Field(description="Accounts whose name, kind or on and off would change")
    unchanged: int
    switched_off: int = Field(
        description=(
            "Accounts that can be picked today and couldn't after: the file no longer has them, "
            "or marks them inactive. Lines that use them keep them"
        )
    )
    problems: list[CardFileProblem] = Field(description="Rows that can't be read (200 at most)")
    problems_total: int
    sample: list[CardAccountOut] = Field(description="The first 20 accounts as they would be")


class CardAccountsLoadOut(OutModel):
    """What loading the account list did."""

    layout: CardAccountsLayout
    new: int
    changed: int
    unchanged: int
    switched_off: int
    problems: list[CardFileProblem]
    problems_total: int
    active_total: int = Field(description="How many accounts can be picked now")


# --- Statements ----------------------------------------------------------------------------------


class CardPreviewLine(OutModel):
    """One row of a statement file as the line it would load as."""

    row: int
    spent_on: date
    description: str = Field(examples=["SAMPLE TAXI MELBOURNE"])
    amount: CardMoney = Field(description="A spend above zero, a refund below", examples=["27.40"])
    card_holder: str | None = Field(
        description="A card's last 4 digits, or a name. Never a whole card number",
        examples=["**** 1234"],
    )
    already_loaded: bool = Field(description="This line is loaded already, so it would be skipped")


class CardStatementPreviewOut(OutModel):
    """What loading this card statement would do. Nothing is saved."""

    header: list[str] = Field(description="The file's column names, to pick from")
    has_header: bool = Field(
        description=(
            "False: the file has no row of column names, so they are Column 1, Column 2 and so on"
        )
    )
    columns: dict[CardColumn, str] = Field(
        description=(
            "Which column is which, as used for this preview: the ones sent, else the ones "
            "remembered for this header, else a guess"
        ),
        examples=[{"date": "Date", "description": "Narrative", "amount": "Amount"}],
    )
    remembered: bool = Field(
        description="The columns were remembered from an earlier load of the same header"
    )
    needs_columns: bool = Field(
        description=(
            "True while the date, the description or the amount has no column: ask which column "
            "is which, then preview again. Nothing can load until then"
        )
    )
    spends_are: CardSpendSign = Field(
        description=(
            "How this file writes a spend: above zero (positive) or below (negative). The one "
            "sent, else the one remembered, else a guess from what most rows are"
        )
    )
    rows: int = Field(description="How many rows the file has, without its column names")
    ready: int = Field(description="Lines that would load")
    already_loaded: int = Field(description="Lines that are loaded already and would be skipped")
    problems: list[CardFileProblem] = Field(description="Rows that can't be read (200 at most)")
    problems_total: int
    sample: list[CardPreviewLine] = Field(description="The first 20 rows as lines")
    sample_raw: list[list[str]] = Field(
        description=(
            "The first 5 rows as the file has them, to help pick the columns. Any card number "
            "shows its last 4 digits only"
        )
    )
    month: date | None = Field(
        description=(
            "The statement's month as its first day: the one sent, else the month most of the "
            "new lines are in. Empty while nothing would load"
        )
    )
    month_label: str | None = Field(examples=["November 2026"])
    first_day: date | None = Field(description="The earliest day among the lines that would load")
    last_day: date | None
    total: CardMoney = Field(description="Spends less refunds of the lines that would load, in A$")


class CardCountsOut(OutModel):
    """How many lines are at each step."""

    to_code: int
    coded: int = Field(description="Coded and not exported yet: ready to export")
    exported: int


class CardSuggestOut(OutModel):
    """Where the code suggestions for a statement stand."""

    status: CardSuggestState = Field(
        description=(
            "none: Claude was never asked. running: it is being asked now. ready: done. failed: "
            "it stopped; the lines stay To code and can be coded by hand"
        )
    )
    note: str | None = Field(
        description="One plain line: why Claude wasn't asked, or why it stopped",
        examples=["AI suggestions are switched off. An admin can switch them on in Admin."],
    )
    started_at: datetime | None
    finished_at: datetime | None


class CardStatementOut(OutModel):
    """One loaded card statement."""

    id: uuid.UUID
    month: date = Field(description="The statement's month, as its first day")
    month_label: str = Field(examples=["November 2026"])
    label: str = Field(examples=["November 2026 card statement"])
    line_count: int = Field(description="How many lines it brought")
    counts: CardCountsOut
    missing_receipts: int = Field(description="Spends with no receipt attached")
    total: CardMoney = Field(description="Spends less refunds, in A$")
    loaded_by: PersonRef | None
    loaded_at: datetime
    exported_at: datetime | None = Field(description="The last export that took its lines")
    export_layout: CardExportLayout | None
    due_on: date = Field(description="When its month is due: a working day of the next month")
    overdue: bool = Field(description="It is past its due day and still has lines not exported")
    done: bool = Field(description="Every line is exported")
    suggest: CardSuggestOut
    can_delete: bool = Field(
        description="It can be deleted: none of its lines is exported, and I may change things"
    )


class CardStatementsOut(OutModel):
    """A page of loaded statements, the newest month first."""

    items: list[CardStatementOut]
    total: int
    limit: int
    offset: int


class CardLoadOut(OutModel):
    """What loading a card statement did."""

    statement: CardStatementOut
    loaded: int = Field(description="Lines loaded")
    already_loaded: int = Field(description="Lines skipped: they were loaded before")
    problems: list[CardFileProblem]
    problems_total: int
    suggested_by_rule: int = Field(
        description="Lines that got the code their merchant got last time, as a suggestion"
    )
    ai_started: bool = Field(description="Claude is being asked for the rest, in the background")


class CardMonthOut(OutModel):
    """One month's card statements, added up."""

    month: date
    month_label: str = Field(examples=["November 2026"])
    statements: int = Field(description="How many files were loaded for the month")
    lines: int
    counts: CardCountsOut
    missing_receipts: int
    total: CardMoney
    opens_on: date = Field(description="The 1st working day of the next month")
    due_on: date
    overdue: bool
    done: bool = Field(description="Every line of the month is exported")


class CardMonthsOut(OutModel):
    """The months that have a statement, the newest first."""

    items: list[CardMonthOut]


class CardFormOut(OutModel):
    """What the Card coding page needs before it opens."""

    can_code: bool = Field(
        description="I may load, code and export. False: I can only look (a Viewer)"
    )
    accounts_active: int = Field(
        description="How many accounts can be picked. 0: load the account list first"
    )
    export_layout: CardExportLayout = Field(description="The layout the export starts on")
    export_working_day: int = Field(
        description="A month is due on this working day of the next month", examples=[5]
    )
    statement_max_bytes: int = Field(description="The biggest statement file: 5 MB")
    accounts_max_bytes: int = Field(description="The biggest account list file: 1 MB")
    receipt_max_bytes: int = Field(description="The biggest receipt: 2 MB")
    receipt_types: list[str]
    ai_on: bool = Field(description="Claude may be asked for suggestions now")
    ai_note: str | None = Field(description="Why not, in one plain line. Empty while it may")


# --- Lines ---------------------------------------------------------------------------------------


class CardSuggestionOut(OutModel):
    """A line's suggestion: sure with one account, or one question with two answers."""

    kind: CardSuggestionKind
    by: CardSuggestedBy = Field(
        description="ai: Claude. rule: code's own rule, the code this merchant got last time"
    )
    account: CardAccountOut | None = Field(description="The account, when it is sure")
    question: str | None = Field(
        description="The one question, when it isn't sure", examples=["Was a client there?"]
    )
    answers: list[CardAccountOut] = Field(
        description="The two one-click answers to the question, each an account. Empty when sure"
    )


class CardReceiptOut(OutModel):
    """A card line's receipt: what it is, never the file. The file comes from `url`."""

    content_type: Literal["image/jpeg", "image/png", "application/pdf"]
    size_bytes: int
    added_at: datetime
    url: str = Field(
        examples=["/api/v1/finance/card/lines/3f2b9c1d-0000-4000-8000-000000000000/receipt"]
    )


class CardLineOut(OutModel):
    """One card line."""

    id: uuid.UUID
    version: int = Field(
        description="Send it back with a change. It goes up every time the line changes"
    )
    statement_id: uuid.UUID
    month: date = Field(description="Its statement's month, as its first day")
    row: int = Field(description="Its row in the file")
    spent_on: date
    description: str = Field(examples=["SAMPLE TAXI MELBOURNE"])
    amount: CardMoney = Field(description="A spend above zero, a refund below", examples=["27.40"])
    refund: bool = Field(description="Money that came back: the amount is below zero")
    card_holder: str | None = Field(
        description="A card's last 4 digits, or a name", examples=["**** 1234"]
    )
    status: CardLineStatus
    status_word: str = Field(examples=["To code"])
    suggestion: CardSuggestionOut | None
    account: CardAccountOut | None = Field(description="The account it is coded to")
    coded_by: PersonRef | None
    coded_at: datetime | None
    note: str | None
    receipt: CardReceiptOut | None
    missing_receipt: bool = Field(description="A spend with no receipt. A refund needs none")
    export_id: uuid.UUID | None = Field(description="The export it went out in")
    actions: list[CardLineAction] = Field(
        description=(
            "What I may do now. code: pick or change its account, or its note. confirm: take "
            "its sure suggestion. uncode: back to To code. receipt: add, swap or remove its "
            "receipt. None for a Viewer; an exported line takes a receipt only"
        )
    )


class CardLinesOut(OutModel):
    """A page of card lines."""

    items: list[CardLineOut]
    total: int = Field(description="How many lines match the filters in all")
    amount_total: CardMoney = Field(description="Spends less refunds of every line that matches")
    confirmable: int = Field(
        description=(
            "How many lines that match are To code with a sure suggestion whose account can "
            "still be picked: what 'Confirm 42 codes' would take"
        )
    )
    counts: CardCountsOut = Field(
        description="Lines at each step for the month or statement asked, whatever the filters"
    )
    card_holders: list[str] = Field(
        description="The card holders in the month or statement asked, for the filter (50 at most)"
    )
    limit: int
    offset: int
    can_code: bool


class CardSkippedOut(OutModel):
    """A line a batch left as it was, and why in plain words."""

    id: uuid.UUID
    reason: CardSkipReason
    detail: str = Field(examples=["Someone changed it just now. Open it again."])


class CardBatchOut(OutModel):
    """What a batch did: the lines it changed, and the ones it left with why. Two people
    clicking at once never both act: the second finds its lines under `skipped`."""

    done: list[CardLineOut] = Field(description="The lines that changed, as they are now")
    skipped: list[CardSkippedOut]


class CardExportOut(OutModel):
    """One export of a month's coded lines."""

    id: uuid.UUID
    month: date
    month_label: str
    layout: CardExportLayout
    line_count: int
    total: CardMoney = Field(description="Spends less refunds of its lines, in A$")
    made_by: PersonRef | None
    made_at: datetime
    file_name: str = Field(examples=["card-coding-2026-11-xero-3f2b9c1d.csv"])
    url: str = Field(
        description="The API path that gives the file. The same export always gives the same file"
    )


class CardExportsOut(OutModel):
    """A page of exports, the newest first."""

    items: list[CardExportOut]
    total: int
    limit: int
    offset: int


class CardUndoOut(OutModel):
    """What undoing an export did."""

    month: date
    lines: int = Field(description="How many lines are Coded again and can change")


# --- Requests ------------------------------------------------------------------------------------


class CardLinePatch(BaseModel):
    """A change to one line. Only the fields sent change."""

    model_config = ConfigDict(extra="forbid")

    version: int = Field(ge=1, description="The line's version as I read it")
    account_code: str | None = Field(
        None,
        max_length=LIMITS["account.code"],
        pattern=NO_NUL_PATTERN,
        description="An account that can be picked. Sent empty: the line goes back to To code",
        examples=["6-1200"],
    )
    note: str | None = Field(
        None,
        max_length=LIMITS["line.note"],
        pattern=NO_NUL_PATTERN,
        description="An empty note takes the note away",
    )


class CardLineRef(BaseModel):
    """A line and the version I read."""

    model_config = ConfigDict(extra="forbid")

    id: uuid.UUID
    version: int = Field(ge=1)


class CardLinesIn(BaseModel):
    """The lines to confirm, or to take back to To code."""

    model_config = ConfigDict(extra="forbid")

    lines: list[CardLineRef] = Field(min_length=1, max_length=CARD_BATCH_MAX)


class CardExportIn(BaseModel):
    """Which month to export, and in which layout."""

    model_config = ConfigDict(extra="forbid")

    month: MonthText = Field(examples=["2026-11"])
    layout: CardExportLayout | None = Field(
        None, description="Left out: the layout set in Admin's settings"
    )
