"""The account list: Contour's chart of accounts, loaded from a file (PLAN-V35 T3-2, choice 22).

- **The file** is the CSV that Xero or MYOB exports: 1 MB and 2,000 rows at most. Both header
  layouts are read. Xero's names its columns `*Code`, `*Name` and `*Type`; MYOB's `Account
  Number`, `Account Name` and `Account Type`. Any other file with a column for the code and one
  for the name is read too. Which one it looks like is said back (`layout`). The exact columns
  are **TBC** until a real export is seen (A3).
- **A preview first** (`preview`), then the load (`load`). Both read the file the same way, and
  the preview saves nothing.
- **Loaded again, it updates:** an account with a new code is added; one whose name, kind or on
  and off changed is updated; one the file no longer has, or marks archived or inactive, is
  switched off. **None is deleted**, because card lines point at it: a line keeps an account
  that was switched off, and it can't be picked for a new line.
- **A row that can't be read** is listed with its row number and why, and the rest load: no code,
  no name, a code or a name that is too long, the same code twice. A MYOB heading row (`Header`
  is H) is not an account and is left out without a word.
- **A file with no account in it** changes nothing: it would switch every account off.

Words in the file are data. Nothing here asks Claude or HubSpot.
"""

import asyncio
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance import account_store
from apps.finance.card_csv import ACCOUNTS_ROWS_MAX, CsvError, Sheet, mask_cards, read_sheet
from apps.finance.card_schemas import (
    CardAccountOut,
    CardAccountsLayout,
    CardAccountsLoadOut,
    CardAccountsOut,
    CardAccountsPreviewOut,
    CardFileProblem,
)
from apps.finance.tables import LIMITS, CardAccount
from core.api.errors import Problem

PROBLEMS_SHOWN: Final = 200
SAMPLE_ROWS: Final = 20

# The column names each field is read from, in lower case without a leading "*".
CODE_NAMES: Final = ("code", "account code", "account number", "account no", "account #", "number")
NAME_NAMES: Final = ("name", "account name", "account")
KIND_NAMES: Final = ("type", "account type", "class")
STATUS_NAMES: Final = ("status", "inactive account", "inactive", "active")
HEADING_NAMES: Final = ("header",)  # MYOB: H is a heading, D is an account
MYOB_MARKS: Final = ("account number", "account name")
OFF_WORDS: Final = {
    "status": ("archived", "inactive", "deleted"),
    "inactive account": ("y", "yes", "true", "1", "inactive"),
    "inactive": ("y", "yes", "true", "1", "inactive"),
    "active": ("n", "no", "false", "0"),
}
HEADING_WORDS: Final = ("h", "header")

BAD_FILE_TITLE: Final = "This file can't be read"
NOT_ACCOUNTS: Final = (
    "This doesn't look like an account list. It needs a column for the account's code and one "
    "for its name. Export the chart of accounts from Xero or MYOB as a CSV file."
)
NO_ACCOUNTS: Final = "The file has no account we can read, so nothing was changed."
TOO_BIG_TITLE: Final = "The file is too large"
TOO_BIG_DETAIL: Final = "An account list can be up to 1 MB. Is it the right file?"


@dataclass(frozen=True)
class ParsedAccount:
    row: int
    code: str
    name: str
    kind: str | None
    active: bool


@dataclass(frozen=True)
class ParsedList:
    layout: CardAccountsLayout
    rows: int
    accounts: tuple[ParsedAccount, ...]
    problems: tuple[CardFileProblem, ...]


@dataclass
class Diff:
    """What a load would do, by account code."""

    new: list[str] = field(default_factory=list)
    changed: list[str] = field(default_factory=list)
    unchanged: list[str] = field(default_factory=list)
    switched_off: list[str] = field(default_factory=list)
    gone: list[str] = field(default_factory=list)  # can be picked today, and not in the file


def bad_file(words: str) -> Problem:
    return Problem(422, BAD_FILE_TITLE, words, code="csv_unreadable")


def too_big() -> Problem:
    return Problem(413, TOO_BIG_TITLE, TOO_BIG_DETAIL, code="csv_too_large")


def _column(header: Sequence[str], names: Sequence[str]) -> int | None:
    """Where the first of these column names is, the likeliest name first."""
    cleaned = [name.lower().lstrip("*").strip().rstrip(".") for name in header]
    for wanted in names:
        if wanted in cleaned:
            return cleaned.index(wanted)
    return None


def parse_accounts(sheet: Sheet) -> ParsedList:
    """The file's accounts, and the rows that can't be read. `CsvError` when it isn't an account
    list at all."""
    code_at = _column(sheet.header, CODE_NAMES)
    name_at = _column(sheet.header, NAME_NAMES)
    if code_at is None or name_at is None or code_at == name_at:
        raise CsvError(NOT_ACCOUNTS)
    kind_at = _column(sheet.header, KIND_NAMES)
    status_at = _column(sheet.header, STATUS_NAMES)
    heading_at = _column(sheet.header, HEADING_NAMES)
    lowered = [name.lower().lstrip("*").strip() for name in sheet.header]
    status_name = lowered[status_at] if status_at is not None else ""
    layout: CardAccountsLayout = (
        "myob"
        if any(mark in lowered for mark in MYOB_MARKS)
        else "xero"
        if "code" in lowered and "name" in lowered
        else "other"
    )

    def cell(cells: Sequence[str], place: int | None) -> str:
        return cells[place] if place is not None and place < len(cells) else ""

    accounts: list[ParsedAccount] = []
    problems: list[CardFileProblem] = []
    seen: set[str] = set()
    for number, cells in sheet.rows:
        if cell(cells, heading_at).lower() in HEADING_WORDS:
            continue  # a MYOB heading: nothing is coded to it
        written = cell(cells, code_at)
        code = mask_cards(written)
        name = mask_cards(cell(cells, name_at))
        reason = None
        if not code:
            reason = "The row has no account code."
        elif code != written:  # never an account under a card number's last 4 digits
            reason = "The code looks like a card number (13 digits or more), so it isn't loaded."
        elif len(code) > LIMITS["account.code"]:
            reason = f"The code '{code[:30]}' is longer than {LIMITS['account.code']} characters."
        elif not name:
            reason = f"The account {code} has no name."
        elif len(name) > LIMITS["account.name"]:
            reason = f"The name of {code} is longer than {LIMITS['account.name']} characters."
        elif code.lower() in seen:
            reason = f"The code {code} is in the file twice. The first one is used."
        if reason is not None:
            problems.append(CardFileProblem(row=number, reason=reason))
            continue
        seen.add(code.lower())
        kind = mask_cards(cell(cells, kind_at))[: LIMITS["account.kind"]] or None
        off = cell(cells, status_at).lower() in OFF_WORDS.get(status_name, ())
        accounts.append(ParsedAccount(number, code, name, kind, not off))
    return ParsedList(layout, len(sheet.rows), tuple(accounts), tuple(problems))


def read_file(data: bytes) -> ParsedList:
    """The file's bytes as an account list (pure: run it in a thread). `CsvError` in plain
    words."""
    return parse_accounts(read_sheet(data, rows_max=ACCOUNTS_ROWS_MAX, header_always=True))


async def parsed(data: bytes) -> ParsedList:
    """The uploaded file as an account list, or the plain refusal."""
    try:
        return await asyncio.to_thread(read_file, data)
    except CsvError as error:
        raise bad_file(str(error)) from error


def diff(existing: Mapping[str, CardAccount], found: ParsedList) -> Diff:
    """What loading this list would do to the accounts we have."""
    result = Diff()
    in_file = set()
    for account in found.accounts:
        in_file.add(account.code)
        old = existing.get(account.code)
        if old is None:
            result.new.append(account.code)
            continue
        same = (old.name, old.kind, old.active) == (account.name, account.kind, account.active)
        (result.unchanged if same else result.changed).append(account.code)
        if old.active and not account.active:
            result.switched_off.append(account.code)
    result.gone = [code for code, old in existing.items() if old.active and code not in in_file]
    result.switched_off += result.gone
    return result


def out(account: CardAccount) -> CardAccountOut:
    return CardAccountOut(
        code=account.code, name=account.name, kind=account.kind, active=account.active
    )


async def preview(session: AsyncSession, found: ParsedList) -> CardAccountsPreviewOut:
    """What the file would do. Nothing is saved."""
    changes = diff(await account_store.everything(session), found)
    return CardAccountsPreviewOut(
        layout=found.layout,
        rows=found.rows,
        new=len(changes.new),
        changed=len(changes.changed),
        unchanged=len(changes.unchanged),
        switched_off=len(changes.switched_off),
        problems=list(found.problems[:PROBLEMS_SHOWN]),
        problems_total=len(found.problems),
        sample=[
            CardAccountOut(code=item.code, name=item.name, kind=item.kind, active=item.active)
            for item in found.accounts[:SAMPLE_ROWS]
        ],
    )


async def load(session: AsyncSession, found: ParsedList, now: datetime) -> CardAccountsLoadOut:
    """Loads the list (see the module text). 422 `no_accounts` when the file has none."""
    if not found.accounts:
        raise Problem(422, BAD_FILE_TITLE, NO_ACCOUNTS, code="no_accounts")
    changes = diff(await account_store.everything(session), found)
    await account_store.put(
        session,
        [
            {"code": item.code, "name": item.name, "kind": item.kind, "active": item.active}
            for item in found.accounts
        ],
        now,
    )
    await account_store.switch_off(session, changes.gone, now)
    await session.commit()
    return CardAccountsLoadOut(
        layout=found.layout,
        new=len(changes.new),
        changed=len(changes.changed),
        unchanged=len(changes.unchanged),
        switched_off=len(changes.switched_off),
        problems=list(found.problems[:PROBLEMS_SHOWN]),
        problems_total=len(found.problems),
        active_total=await account_store.count_active(session),
    )


async def listed(
    session: AsyncSession, *, q: str, active: bool | None, limit: int, offset: int
) -> CardAccountsOut:
    items, total = await account_store.page(session, q=q, active=active, limit=limit, offset=offset)
    return CardAccountsOut(
        items=[out(item) for item in items],
        total=total,
        active_total=await account_store.count_active(session),
        limit=limit,
        offset=offset,
    )
