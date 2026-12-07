"""Card coding's routes, under /api/v1/finance/card (PLAN-V35 T3-2 and T3-3, choices 20 to 25).

**Everything needs the "Code the card statement" tick** (`need("finance.card_coding")`): nobody
else ever sees a card line. The routes that change something also refuse a Viewer.

- `GET /card/form`: what the page needs before it opens.
- The account list: `GET /card/accounts`, `POST /card/accounts/preview`, `POST /card/accounts/load`.
- Statements: `GET /card/months`, `GET /card/statements`, `GET /card/statements/{id}`,
  `POST /card/statements/preview`, `POST /card/statements/load`, `DELETE /card/statements/{id}`,
  `POST /card/statements/{id}/suggest`.
- Lines: `GET /card/lines`, `GET /card/lines/{id}`, `PATCH /card/lines/{id}`,
  `POST /card/lines/confirm`, `POST /card/lines/uncode`, and a line's receipt
  (`PUT`, `DELETE` and `GET /card/lines/{id}/receipt`).
- Exports: `POST /card/exports`, `GET /card/exports`, `GET /card/exports/{id}/file`,
  `POST /card/exports/{id}/undo`.

A route checks the request and calls a service (`accounts.py`, `statements.py`, `card_lines.py`,
`card_export.py`, `coding.py`), which holds the rules. The routes that take a file are made with
`capped(...)`: a request over the limit is refused before it is read in. Only
`POST /card/statements/load` and `/suggest` can ask Claude, in the background and behind the AI
helpers' gate (`coding.py`). No route here asks HubSpot.
"""

import uuid
from typing import Annotated, Final

from fastapi import APIRouter, Depends, File, Form, Path, Query, Request, Response, UploadFile

from apps.finance import accounts, card_export, card_lines, coding, files, statements
from apps.finance.card_csv import ACCOUNTS_MAX_BYTES, STATEMENT_MAX_BYTES
from apps.finance.card_schemas import (
    CARD_ACCOUNTS_PAGE_MAX,
    CARD_BATCH_MAX,
    CARD_PAGE_DEFAULT,
    CARD_PAGE_MAX,
    CardAccountsLoadOut,
    CardAccountsOut,
    CardAccountsPreviewOut,
    CardBatchOut,
    CardExportIn,
    CardExportOut,
    CardExportsOut,
    CardFormOut,
    CardLineOut,
    CardLinePatch,
    CardLinesIn,
    CardLinesOut,
    CardLineStatus,
    CardLoadOut,
    CardMonthsOut,
    CardReceiptFilter,
    CardSort,
    CardSpendSign,
    CardStatementOut,
    CardStatementPreviewOut,
    CardStatementsOut,
    CardSuggestionFilter,
    CardUndoOut,
)
from apps.finance.line_store import Filters
from apps.finance.schemas import MonthText
from apps.finance.statements import Actor, Stuck
from apps.finance.tables import LIMITS
from core.api.access import SignedInDep, need
from core.api.deps import SessionDep, SettingsDep
from core.api.errors import Problem
from core.api.models import NO_NUL_PATTERN, OFFSET_MAX
from core.api.signin import NowDep
from core.api.uploads import FORM_ROOM, capped, read_capped
from core.auth.features import is_viewer

CARD: Final = "finance.card_coding"
LOOK: Final = [Depends(need(CARD))]  # the tick; a Viewer with it may look
CODE: Final = [Depends(need(CARD, write=True))]  # the tick, and may change things

router = APIRouter(prefix="/card")
# The routes that take a file: the whole request is capped before it is read in.
account_uploads = APIRouter(route_class=capped(ACCOUNTS_MAX_BYTES + FORM_ROOM, accounts.too_big))
statement_uploads = APIRouter(
    route_class=capped(STATEMENT_MAX_BYTES + FORM_ROOM, statements.too_big)
)
receipt_uploads = APIRouter(route_class=capped(files.REQUEST_MAX_BYTES, files.too_big))


def card_actor(auth: SignedInDep) -> Actor:
    """Who asks. With sign-in off nobody is recorded, and everything is open, as everywhere."""
    if auth is None:
        return Actor(user_id=None)
    return Actor(user_id=auth.user.id, can_code=not is_viewer(auth.user.role))


def card_stuck(request: Request, now: NowDep) -> Stuck:
    """Says which statements' suggestions a restart left marked as running."""
    runner = coding.runner_of(request.app)
    return lambda statement: coding.is_stuck(statement, runner, now)


ActorDep = Annotated[Actor, Depends(card_actor)]
StuckDep = Annotated[Stuck, Depends(card_stuck)]
StatementId = Annotated[uuid.UUID, Path(description="The statement's id")]
LineId = Annotated[uuid.UUID, Path(description="The card line's id")]
ExportId = Annotated[uuid.UUID, Path(description="The export's id")]
LimitQuery = Annotated[int, Query(ge=1, le=CARD_PAGE_MAX, description="How many a page")]
OffsetQuery = Annotated[int, Query(ge=0, le=OFFSET_MAX, description="How many to skip")]
MonthQuery = Annotated[
    MonthText | None, Query(description="Only this statement month", examples=["2026-11"])
]
CsvFile = Annotated[UploadFile, File(description="The CSV file")]
ColumnsForm = Annotated[
    str | None,
    Form(
        max_length=4000,
        description=(
            "Which column is which, as JSON: `date`, `description`, `amount` and, if the file "
            "has one, `card_holder`, each with a column name from `header`"
        ),
        examples=['{"date": "Date", "description": "Narrative", "amount": "Amount"}'],
    ),
]
SpendsForm = Annotated[
    CardSpendSign | None,
    Form(description="How this file writes a spend: positive (above zero) or negative"),
]
MonthForm = Annotated[
    MonthText | None,
    Form(description="The statement's month. Left out: the month most of its lines are in"),
]

WHO: Final = " 403 `feature_not_allowed` without the Code the card statement tick."
WHO_CHANGES: Final = WHO + " 403 `viewer_read_only` for a Viewer."
ACCOUNT_FILE: Final = (
    "The file is the account list as Xero or MYOB exports it, as CSV (`multipart/form-data`, "
    "field `file`): a code column and a name column at least, 1 MB and 2,000 rows at most. 413 "
    "`csv_too_large` for a bigger one (refused before it is read in). 422 `csv_unreadable` "
    "with why in plain words for an empty file, one that isn't a CSV, or one with no code and "
    "name columns."
)
STATEMENT_FILE: Final = (
    "The file is the bank's CSV (`multipart/form-data`, field `file`), 5 MB and 5,000 rows at "
    "most, with `columns` (JSON: which column is which), `spends_are` and `month` beside it if "
    "they are picked. With no `columns`, the choice remembered for this header is used, else a "
    "guess. A card number in any cell is cut to its last 4 digits before anything is kept or "
    "shown. 413 `csv_too_large` for a bigger file (refused before it is read in). 422 "
    "`csv_unreadable` with why in plain words for an empty file or one that isn't a CSV. 422 "
    "`csv_columns` for a column that isn't in the file, or one used twice. 422 "
    "`month_not_started` for a `month` after this month in Melbourne."
)
VERSION: Final = (
    "Send the line's `version` as it was read. 409 `line_changed` when someone changed the "
    "line since: nothing changes, so read it again. 409 `line_exported` once an export took it."
)
BATCH: Final = (
    f"Up to {CARD_BATCH_MAX} lines, each with the `version` that was read. A line changes only "
    "if it is still as it was read, checked in the same statement, so a second click or a "
    "second person changes nothing. `done` has the lines that changed; `skipped` has the rest, "
    "each with why in plain words (`not_found`, `changed`, `already_coded`, `exported`, "
    "`not_sure`, `account_off`, `not_coded`)."
)
RECEIPT_RULES: Final = (
    "The file is a JPEG, a PNG or a PDF, by its first bytes, of 2 MB at most: 413 "
    "`receipt_too_big` for a bigger one (refused before it is read in), 422 `receipt_type` for "
    "any other kind, 422 `receipt_empty` for an empty one."
)


async def _csv(file: UploadFile, max_bytes: int, too_big: Problem) -> bytes:
    """The uploaded file's bytes, read in small pieces, or 413 one byte past the limit."""
    try:
        content = await read_capped(file, max_bytes)
    finally:
        await file.close()
    if content is None:
        raise too_big
    return content


# --- The page ------------------------------------------------------------------------------------


@router.get(
    "/form",
    response_model=CardFormOut,
    dependencies=LOOK,
    summary="What the Card coding page needs",
    description=(
        "Whether I may change things, how many accounts can be picked (0: load the account "
        "list first), the export's layout and due day, the file limits, and whether Claude may "
        "be asked for suggestions now, with why not in one plain line." + WHO
    ),
)
async def card_form(
    session: SessionDep, settings: SettingsDep, actor: ActorDep, now: NowDep
) -> CardFormOut:
    ai_on, ai_note = await coding.may_suggest(session, settings, now)
    return await statements.form(
        session, actor=actor, settings=settings, ai_on=ai_on, ai_note=ai_note
    )


# --- The account list ----------------------------------------------------------------------------


@router.get(
    "/accounts",
    response_model=CardAccountsOut,
    dependencies=LOOK,
    summary="The account list",
    description=(
        "The accounts, by code. `q` matches a code or a name. `active=true` gives only the "
        "ones that can be picked: use it for the account picker." + WHO
    ),
)
async def card_accounts(
    session: SessionDep,
    q: Annotated[
        str, Query(max_length=120, pattern=NO_NUL_PATTERN, description="A code or a name")
    ] = "",
    active: Annotated[bool | None, Query(description="Only on, or only off")] = None,
    limit: Annotated[int, Query(ge=1, le=CARD_ACCOUNTS_PAGE_MAX)] = CARD_ACCOUNTS_PAGE_MAX,
    offset: OffsetQuery = 0,
) -> CardAccountsOut:
    return await accounts.listed(session, q=q, active=active, limit=limit, offset=offset)


@account_uploads.post(
    "/accounts/preview",
    response_model=CardAccountsPreviewOut,
    dependencies=CODE,
    summary="Preview an account list file",
    description=(
        "What loading this file would do: how many accounts are new, changed, the same and "
        "switched off, the rows that can't be read with why, and the first 20 accounts. "
        "Nothing is saved. " + ACCOUNT_FILE + WHO_CHANGES
    ),
)
async def card_accounts_preview(file: CsvFile, session: SessionDep) -> CardAccountsPreviewOut:
    data = await _csv(file, ACCOUNTS_MAX_BYTES, accounts.too_big())
    return await accounts.preview(session, await accounts.parsed(data))


@account_uploads.post(
    "/accounts/load",
    response_model=CardAccountsLoadOut,
    dependencies=CODE,
    summary="Load the account list",
    description=(
        "Loads the file as the account list: new accounts are added, changed ones updated, and "
        "an account the file no longer has is switched off, never deleted, so lines coded to it "
        "keep it. Loading the same file again changes nothing. 422 `no_accounts` for a file "
        "with no account that can be read: nothing changes. " + ACCOUNT_FILE + WHO_CHANGES
    ),
)
async def card_accounts_load(
    file: CsvFile, session: SessionDep, now: NowDep
) -> CardAccountsLoadOut:
    data = await _csv(file, ACCOUNTS_MAX_BYTES, accounts.too_big())
    return await accounts.load(session, await accounts.parsed(data), now)


# --- Statements ----------------------------------------------------------------------------------


@router.get(
    "/months",
    response_model=CardMonthsOut,
    dependencies=LOOK,
    summary="The months that have a card statement",
    description=(
        "The newest 24 months that have a statement, each with its lines counted by step, its "
        "missing receipts, its total, the day it is due and whether it is overdue." + WHO
    ),
)
async def card_months(session: SessionDep, settings: SettingsDep, now: NowDep) -> CardMonthsOut:
    return await statements.months(session, settings=settings, now=now)


@router.get(
    "/statements",
    response_model=CardStatementsOut,
    dependencies=LOOK,
    summary="The loaded card statements",
    description=(
        "The loaded statements, the newest month first, each with its lines counted by step and "
        "where its suggestions stand. A month can have more than one: each loaded file is one."
        + WHO
    ),
)
async def card_statements(
    session: SessionDep,
    settings: SettingsDep,
    actor: ActorDep,
    now: NowDep,
    stuck: StuckDep,
    month: MonthQuery = None,
    limit: LimitQuery = CARD_PAGE_DEFAULT,
    offset: OffsetQuery = 0,
) -> CardStatementsOut:
    return await statements.listed(
        session,
        month=statements.month_of(month) if month else None,
        limit=limit,
        offset=offset,
        actor=actor,
        settings=settings,
        now=now,
        stuck=stuck,
    )


@statement_uploads.post(
    "/statements/preview",
    response_model=CardStatementPreviewOut,
    dependencies=CODE,
    summary="Preview a card statement file",
    description=(
        "What loading this file would do: which column is which, how many lines would load, how "
        "many are loaded already, the rows that can't be read with why, and the first 20 lines. "
        "`needs_columns` is true while the date, the description or the amount has no column: "
        "ask, then preview again with `columns`. Nothing is saved. " + STATEMENT_FILE + WHO_CHANGES
    ),
)
async def card_statement_preview(
    file: CsvFile,
    session: SessionDep,
    now: NowDep,
    columns: ColumnsForm = None,
    spends_are: SpendsForm = None,
    month: MonthForm = None,
) -> CardStatementPreviewOut:
    picked = statements.statement_month(month, now)
    data = await _csv(file, STATEMENT_MAX_BYTES, statements.too_big())
    chosen = statements.columns_of(columns)
    sheet = await statements.sheet_of(data)
    found = await statements.read(
        session, sheet, columns=chosen, spends_are=spends_are, now=now, month=picked
    )
    return statements.preview_of(found, picked)


@statement_uploads.post(
    "/statements/load",
    response_model=CardLoadOut,
    status_code=201,
    dependencies=CODE,
    summary="Load a card statement",
    description=(
        "Loads the file's lines that can be read and aren't loaded yet, as one statement, and "
        "remembers which column is which for this header. The file itself isn't kept. A line "
        "that is loaded already is skipped, so the same file never loads twice: 409 "
        "`nothing_new` when every line is loaded already. 422 `csv_columns` while the date, the "
        "description or the amount has no column. Each new line then gets, as a suggestion, the "
        "account its merchant got last time; and Claude is asked for the rest in the "
        "background, only while AI suggestions are on and within their limit (`ai_started`). "
        + STATEMENT_FILE
        + WHO_CHANGES
    ),
)
async def card_statement_load(
    request: Request,
    file: CsvFile,
    session: SessionDep,
    settings: SettingsDep,
    actor: ActorDep,
    now: NowDep,
    stuck: StuckDep,
    columns: ColumnsForm = None,
    spends_are: SpendsForm = None,
    month: MonthForm = None,
    label: Annotated[
        str | None,
        Form(
            max_length=LIMITS["statement.label"],
            pattern=NO_NUL_PATTERN,
            description="A name for it. Left out: like 'November 2026 card statement'",
        ),
    ] = None,
) -> CardLoadOut:
    picked = statements.statement_month(month, now)
    data = await _csv(file, STATEMENT_MAX_BYTES, statements.too_big())
    chosen = statements.columns_of(columns)
    sheet = await statements.sheet_of(data)
    found = await statements.read(
        session, sheet, columns=chosen, spends_are=spends_are, now=now, month=picked
    )
    done = await statements.load(
        session,
        found,
        month=picked,
        label=label,
        actor=actor,
        now=now,
    )
    by_rule = await coding.by_rule(session, done.statement_id, now)
    ai_started = await coding.start_after_load(
        request.app, session, done.statement_id, by=actor.user_id, settings=settings, now=now
    )
    return await statements.loaded_out(
        session,
        done,
        by_rule=by_rule,
        ai_started=ai_started,
        actor=actor,
        settings=settings,
        now=now,
        stuck=stuck,
    )


@router.get(
    "/statements/{statement_id}",
    response_model=CardStatementOut,
    dependencies=LOOK,
    summary="One card statement",
    description=(
        "One statement, with its lines counted by step and where its suggestions stand "
        "(`suggest.status`: ask again every few seconds while it is `running`). 404 "
        "`statement_not_found`." + WHO
    ),
)
async def card_statement(
    statement_id: StatementId,
    session: SessionDep,
    settings: SettingsDep,
    actor: ActorDep,
    now: NowDep,
    stuck: StuckDep,
) -> CardStatementOut:
    return await statements.one(
        session, statement_id, actor=actor, settings=settings, now=now, stuck=stuck
    )


@router.delete(
    "/statements/{statement_id}",
    status_code=204,
    dependencies=CODE,
    summary="Delete a statement loaded by mistake",
    description=(
        "Deletes the statement with its lines and their receipts, so the right file can be "
        "loaded. Only while none of its lines is exported: 409 `statement_exported` after that "
        "(undo the export first). 404 `statement_not_found`." + WHO_CHANGES
    ),
)
async def card_statement_delete(statement_id: StatementId, session: SessionDep) -> Response:
    await statements.delete(session, statement_id)
    return Response(status_code=204)


@router.post(
    "/statements/{statement_id}/suggest",
    response_model=CardStatementOut,
    dependencies=CODE,
    summary="Suggest codes for a statement's lines",
    description=(
        "Starts the suggestions for the lines that are To code and have none, in the "
        "background: first the account each merchant got last time, then Claude for the rest, "
        "only while AI suggestions are on and within their limit. With AI off, only the first "
        "half runs, and `suggest.note` says so. Claude gets each line's date, description and "
        "amount and the account list: never a card holder or a card number. A second click "
        "while it runs starts nothing. Nothing is coded: a person confirms each suggestion. "
        "404 `statement_not_found`. 409 `accounts_missing` before the account list is loaded."
        + WHO_CHANGES
    ),
)
async def card_statement_suggest(
    statement_id: StatementId,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    actor: ActorDep,
    now: NowDep,
    stuck: StuckDep,
) -> CardStatementOut:
    await coding.start(
        request.app, session, statement_id, by=actor.user_id, settings=settings, now=now
    )
    return await statements.one(
        session, statement_id, actor=actor, settings=settings, now=now, stuck=stuck
    )


# --- Lines ---------------------------------------------------------------------------------------


@router.get(
    "/lines",
    response_model=CardLinesOut,
    dependencies=LOOK,
    summary="Card lines",
    description=(
        "The lines that match, the oldest day first (`sort=newest` turns it round, "
        "`sort=biggest` puts the biggest amount first), each with its suggestion, its account, "
        "its receipt and what I may do with it. The filters add up (all must hold): `month` "
        "(the statement's month, YYYY-MM), `statement`, `status` (may repeat), `account` (the "
        "code it is coded to), `card_holder`, `suggestion` (`sure`, `question` or `none`), "
        "`receipt` (`missing`: a spend with none, or `attached`) and `q` (words in the "
        "description). With `total`, `amount_total` and `confirmable` for everything that "
        "matches, not only this page; `counts` and `card_holders` are for the month or "
        "statement asked, whatever the other filters." + WHO
    ),
)
async def card_lines_list(
    session: SessionDep,
    actor: ActorDep,
    month: MonthQuery = None,
    statement: Annotated[uuid.UUID | None, Query(description="Only this statement")] = None,
    status: Annotated[
        list[CardLineStatus] | None,
        Query(max_length=3, description="Only these steps. It may repeat"),
    ] = None,
    account: Annotated[
        str | None,
        Query(
            min_length=1,
            max_length=LIMITS["account.code"],
            pattern=NO_NUL_PATTERN,
            description="Only lines coded to this account, by code",
        ),
    ] = None,
    card_holder: Annotated[
        str | None,
        Query(
            min_length=1,
            max_length=LIMITS["line.card_holder"],
            pattern=NO_NUL_PATTERN,
            description="Only this card holder, as `card_holders` has it",
        ),
    ] = None,
    suggestion: Annotated[
        CardSuggestionFilter | None, Query(description="Only lines with this kind of suggestion")
    ] = None,
    receipt: Annotated[
        CardReceiptFilter | None, Query(description="missing: a spend with no receipt")
    ] = None,
    q: Annotated[
        str, Query(max_length=120, pattern=NO_NUL_PATTERN, description="Words in the description")
    ] = "",
    sort: Annotated[CardSort, Query(description="oldest, newest or biggest")] = "oldest",
    limit: LimitQuery = CARD_PAGE_DEFAULT,
    offset: OffsetQuery = 0,
) -> CardLinesOut:
    filters = Filters(
        month=statements.month_of(month) if month else None,
        statement_id=statement,
        statuses=tuple(dict.fromkeys(status or ())),
        account=account,
        card_holder=card_holder,
        suggestion=suggestion,
        receipt=receipt,
        q=q,
        sort=sort,
    )
    return await card_lines.listed(session, filters, limit=limit, offset=offset, actor=actor)


@router.post(
    "/lines/confirm",
    response_model=CardBatchOut,
    dependencies=CODE,
    summary="Confirm suggested codes",
    description=(
        "Codes each of these lines to its own sure suggestion: 'Confirm 42 codes'. The account "
        "is the one the line holds, never one the browser sent. A line with a question, with no "
        "suggestion, or whose suggested account was switched off is skipped. " + BATCH + WHO_CHANGES
    ),
)
async def card_lines_confirm(
    body: CardLinesIn, session: SessionDep, actor: ActorDep, now: NowDep
) -> CardBatchOut:
    return await card_lines.confirm(session, body.lines, actor=actor, now=now)


@router.post(
    "/lines/uncode",
    response_model=CardBatchOut,
    dependencies=CODE,
    summary="Take lines back to To code",
    description=(
        "Takes the lines among these that are Coded back to To code: the Undo of a confirm. "
        "Each keeps its suggestion. " + BATCH + WHO_CHANGES
    ),
)
async def card_lines_uncode(
    body: CardLinesIn, session: SessionDep, actor: ActorDep, now: NowDep
) -> CardBatchOut:
    return await card_lines.uncode(session, body.lines, actor=actor, now=now)


@router.get(
    "/lines/{line_id}",
    response_model=CardLineOut,
    dependencies=LOOK,
    summary="One card line",
    description="One line as it is now. 404 `card_line_not_found`." + WHO,
)
async def card_line(line_id: LineId, session: SessionDep, actor: ActorDep) -> CardLineOut:
    return await card_lines.read(session, line_id, actor)


@router.patch(
    "/lines/{line_id}",
    response_model=CardLineOut,
    dependencies=CODE,
    summary="Code a line, or change its note",
    description=(
        "Only the fields sent change. `account_code`: the line is Coded to that account (a "
        "pick by hand, or one of its question's two answers); sent empty, the line goes back to "
        "To code. `note`: sent empty, the note goes; an email address or a phone number in it is "
        "hidden. 422 `account_not_found` for a code that isn't on the account list, 422 "
        "`account_off` for one that was switched off. "
        + VERSION
        + " 404 `card_line_not_found`."
        + WHO_CHANGES
    ),
)
async def card_line_change(
    line_id: LineId, body: CardLinePatch, session: SessionDep, actor: ActorDep, now: NowDep
) -> CardLineOut:
    return await card_lines.change(session, line_id, body, actor=actor, now=now)


@receipt_uploads.put(
    "/lines/{line_id}/receipt",
    response_model=CardLineOut,
    dependencies=CODE,
    summary="Add or swap a line's receipt",
    description=(
        "Keeps this file as the line's receipt, in place of the one it had. An Exported line "
        "takes one too. " + RECEIPT_RULES + " 404 `card_line_not_found`." + WHO_CHANGES
    ),
)
async def card_line_receipt_put(
    line_id: LineId,
    file: Annotated[
        UploadFile, File(description="The receipt: a JPEG, a PNG or a PDF of 2 MB at most")
    ],
    session: SessionDep,
    actor: ActorDep,
    now: NowDep,
) -> CardLineOut:
    upload = await files.read_upload(file)
    if upload is None:
        raise files.empty()
    return await card_lines.put_receipt(session, line_id, upload, actor=actor, now=now)


@router.delete(
    "/lines/{line_id}/receipt",
    response_model=CardLineOut,
    dependencies=CODE,
    summary="Take a line's receipt away",
    description=(
        "Removes the line's receipt; a spend is then Missing receipt. A line with none stays as "
        "it is. 404 `card_line_not_found`." + WHO_CHANGES
    ),
)
async def card_line_receipt_remove(
    line_id: LineId, session: SessionDep, actor: ActorDep
) -> CardLineOut:
    return await card_lines.remove_receipt(session, line_id, actor=actor)


@router.get(
    "/lines/{line_id}/receipt",
    response_class=Response,
    dependencies=LOOK,
    summary="A line's receipt, the file",
    description=(
        "The receipt itself, only for people with the tick. It comes with the type that was "
        "stored, `X-Content-Type-Options: nosniff`, no caching (`Cache-Control: no-store`), and "
        "a `Content-Disposition` with a name the server made: a photo shows in the page, a PDF "
        "downloads. 404 `card_line_not_found`, or `receipt_not_found` for a line with none." + WHO
    ),
    responses={
        200: {
            "description": "The file",
            "content": {
                "image/jpeg": {"schema": {"type": "string", "format": "binary"}},
                "image/png": {"schema": {"type": "string", "format": "binary"}},
                "application/pdf": {"schema": {"type": "string", "format": "binary"}},
            },
        }
    },
)
async def card_line_receipt(line_id: LineId, session: SessionDep) -> Response:
    found = await card_lines.receipt_file(session, line_id)
    return Response(
        content=found.content,
        media_type=found.content_type,
        headers=files.headers(found.content_type, found.spent_on),
    )


# --- Exports -------------------------------------------------------------------------------------


@router.post(
    "/exports",
    response_model=CardExportOut,
    status_code=201,
    dependencies=CODE,
    summary="Export a month's coded lines",
    description=(
        "Makes an export of every Coded line of the month, for Xero or MYOB (`layout`; left "
        "out: the one in Admin's settings), and marks those lines Exported so they aren't "
        "exported twice. Lines still To code stay behind for a later export. The file comes "
        "from `url`, and the same export always gives the same file. Nothing is sent to the "
        "accounts: Finance imports the file. 409 `nothing_to_export` when no line of the month "
        "is Coded, so a second click makes no second export." + WHO_CHANGES
    ),
)
async def card_export_make(
    body: CardExportIn, session: SessionDep, settings: SettingsDep, actor: ActorDep, now: NowDep
) -> CardExportOut:
    return await card_export.make(
        session,
        statements.month_of(body.month),
        body.layout or settings.card_export_format,
        actor=actor,
        now=now,
    )


@router.get(
    "/exports",
    response_model=CardExportsOut,
    dependencies=LOOK,
    summary="The exports made",
    description="The exports, the newest first, each with its lines, its total and its file." + WHO,
)
async def card_exports(
    session: SessionDep,
    month: MonthQuery = None,
    limit: LimitQuery = CARD_PAGE_DEFAULT,
    offset: OffsetQuery = 0,
) -> CardExportsOut:
    return await card_export.listed(
        session, month=statements.month_of(month) if month else None, limit=limit, offset=offset
    )


@router.get(
    "/exports/{export_id}/file",
    response_class=Response,
    dependencies=LOOK,
    summary="An export's file, as CSV",
    description=(
        "The export's lines in its layout, one line a card line, in a fixed order. Xero: Date, "
        "Amount (a spend below zero), Payee, Description, Reference, Account Code. MYOB: Date, "
        "Memo, Account Number, Debit Amount, Credit Amount. Money is exact, like -27.40. A cell "
        "that a spreadsheet could read as a formula gets a ' in front. It downloads, is never "
        "cached, and is the same file every time. 404 `export_not_found`." + WHO
    ),
    responses={
        200: {
            "description": "The CSV file",
            "content": {"text/csv": {"schema": {"type": "string"}}},
        }
    },
)
async def card_export_file(export_id: ExportId, session: SessionDep) -> Response:
    export, content = await card_export.file(session, export_id)
    return Response(
        content=content, media_type=card_export.MEDIA_TYPE, headers=card_export.headers(export)
    )


@router.post(
    "/exports/{export_id}/undo",
    response_model=CardUndoOut,
    dependencies=CODE,
    summary="Undo an export",
    description=(
        "Takes the export's lines back to Coded, so they can change and be exported again, and "
        "removes the export. For an import that went wrong. 404 `export_not_found` for one that "
        "was undone already, so a second click changes nothing." + WHO_CHANGES
    ),
)
async def card_export_undo(export_id: ExportId, session: SessionDep, now: NowDep) -> CardUndoOut:
    return await card_export.undo(session, export_id, now=now)


router.include_router(account_uploads)
router.include_router(statement_uploads)
router.include_router(receipt_uploads)
