"""PLAN-V35 T3-2: Card coding's routes, on the real app and the test database. No Claude here.

- only someone with the "Code the card statement" tick sees a card line; a Viewer with it looks
  and changes nothing;
- the account list: Xero's and MYOB's files both load; loading again updates, and an account
  that is gone is switched off, never deleted;
- a statement: a preview saves nothing; a new bank's file asks which column is which and the
  next file with the same header doesn't; a card number keeps only its last 4 digits; the same
  line never loads twice; an empty file, the wrong columns and a file that is too big are
  refused in plain words; a refund is kept below zero;
- coding: by hand, by confirming a sure suggestion (the code the same merchant got before), and
  back to To code; two people on one line can't undo each other silently;
- the export: Coded lines only, marked Exported, the same file every time, safe cells, and an
  Undo.

Every shop, account and person is made up.
"""

import asyncio
import csv
import io
import json
import logging
import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

import httpx
import pytest
from sqlalchemy import text

from apps.finance import card_export, export_store, statement_store, statements
from apps.finance.card_csv import ACCOUNTS_MAX_BYTES, STATEMENT_MAX_BYTES
from apps.finance.statements import Actor
from core.api.errors import Problem
from core.auth.models import User
from tests.core.auth_world import World, make_platform_admin
from tests.finance.card_helpers import (
    CARD,
    LINES,
    MYOB_ACCOUNTS,
    ODD_CARDS,
    ODD_STATEMENT,
    STATEMENT,
    TICK,
    XERO_ACCOUNTS,
    by_words,
    code,
    csv_file,
    lines,
    load,
    load_accounts,
    loaded,
    odd_left,
    preview,
)
from tests.finance.helpers import JPEG, NOW, PAGE, PDF, as_person, person

pytestmark = pytest.mark.integration

NOTHING = "00000000-0000-4000-8000-000000000000"
NOVEMBER = date(2026, 11, 1)
# A made-up bank whose column names say nothing.
OTHER_BANK = (
    "Posted,Ref,What,Out\n03/11/2026,A1,SAMPLE TAXI MELBOURNE,27.40\n"
    "04/11/2026,A2,NORTHWIND CAFE CARLTON,18.00\n"
)
OTHER_BANK_NEXT = "Posted,Ref,What,Out\n01/12/2026,B1,SAMPLE TAXI MELBOURNE,31.00\n"
OTHER_COLUMNS = '{"date": "Posted", "description": "What", "amount": "Out"}'
DECEMBER = (
    "Date,Card Number,Narrative,Amount\n"
    "01/12/2026,4111 1111 1111 1234,SAMPLE TAXI MELBOURNE,31.00\n"
)


@pytest.fixture
async def boss(world: World) -> User:
    world.clock.now = NOW
    return await make_platform_admin(world, name="Al Sample")


def problem(answer: httpx.Response, status: int, code_: str) -> dict[str, Any]:
    assert answer.status_code == status, answer.text
    assert answer.headers["content-type"].startswith("application/problem+json"), answer.text
    body: dict[str, Any] = answer.json()
    assert body["code"] == code_, body
    return body


async def count(world: World, table: str) -> int:
    async with world.factory() as db:
        return int((await db.execute(text(f"select count(*) from finance.{table}"))).scalar_one())


def cells_of(answer: httpx.Response) -> list[list[str]]:
    return list(csv.reader(io.StringIO(answer.content.decode("utf-8-sig"))))


async def export(browser: httpx.AsyncClient, **more: str) -> httpx.Response:
    return await browser.post(f"{CARD}/exports", json={"month": "2026-11", **more})


async def set_scene(browser: httpx.AsyncClient) -> dict[str, Any]:
    """The account list and the November statement, loaded."""
    await load_accounts(browser)
    return await loaded(browser)


# --- Who ----------------------------------------------------------------------------------------

READS = ("form", "accounts", "months", "statements", "lines", "exports")


async def test_without_the_tick_nobody_sees_or_changes_anything(world: World, boss: User) -> None:
    await person(world, "jo", TICK)
    await person(world, "lee", ["finance.approve"])  # an approver isn't a coder
    async with as_person(world, "jo") as browser:
        done = await set_scene(browser)
        taxi = await by_words(browser, "taxi")
        await browser.put(f"{CARD}/lines/{taxi['id']}/receipt", files=csv_file(JPEG, "r.jpg"))
        assert (await code(browser, taxi, "6-1200")).status_code == 200
        made = (await export(browser)).json()
    statement = done["statement"]["id"]
    async with as_person(world, "lee") as browser:
        for path in READS:
            problem(await browser.get(f"{CARD}/{path}"), 403, "feature_not_allowed")
        for path in (
            f"statements/{statement}",
            f"lines/{taxi['id']}",
            f"lines/{taxi['id']}/receipt",
            f"exports/{made['id']}/file",
        ):
            problem(await browser.get(f"{CARD}/{path}"), 403, "feature_not_allowed")
        refused = [
            await browser.post(f"{CARD}/accounts/preview", files=csv_file(XERO_ACCOUNTS)),
            await browser.post(f"{CARD}/accounts/load", files=csv_file(XERO_ACCOUNTS)),
            await preview(browser, DECEMBER),
            await load(browser, DECEMBER),
            await browser.delete(f"{CARD}/statements/{statement}"),
            await browser.post(f"{CARD}/statements/{statement}/suggest"),
            await code(browser, taxi, "6-1300"),
            await browser.post(
                f"{CARD}/lines/confirm", json={"lines": [{"id": NOTHING, "version": 1}]}
            ),
            await browser.post(
                f"{CARD}/lines/uncode", json={"lines": [{"id": NOTHING, "version": 1}]}
            ),
            await browser.put(f"{CARD}/lines/{taxi['id']}/receipt", files=csv_file(JPEG, "r.jpg")),
            await browser.delete(f"{CARD}/lines/{taxi['id']}/receipt"),
            await export(browser),
            await browser.post(f"{CARD}/exports/{made['id']}/undo"),
        ]
        for answer in refused:
            problem(answer, 403, "feature_not_allowed")
    async with world.browser() as nobody:  # not signed in
        assert (await nobody.get(f"{CARD}/lines")).status_code == 401
        assert (await load(nobody, DECEMBER)).status_code == 401
    assert await count(world, "statements") == 1 and await count(world, "card_exports") == 1


async def test_a_viewer_with_the_tick_looks_and_changes_nothing(world: World, boss: User) -> None:
    await person(world, "jo", TICK)
    await person(world, "vee", TICK, role="viewer")
    async with as_person(world, "jo") as browser:
        done = await set_scene(browser)
    statement = done["statement"]["id"]
    async with as_person(world, "vee") as browser:
        assert (await browser.get(f"{CARD}/form")).json()["can_code"] is False
        found = await lines(browser, month="2026-11")
        assert found["total"] == LINES and found["can_code"] is False
        assert all(item["actions"] == [] for item in found["items"])
        assert (await browser.get(f"{CARD}/statements/{statement}")).json()["can_delete"] is False
        taxi = found["items"][0]
        refused = [
            await browser.post(f"{CARD}/accounts/load", files=csv_file(MYOB_ACCOUNTS)),
            await preview(browser, DECEMBER),
            await load(browser, DECEMBER),
            await browser.delete(f"{CARD}/statements/{statement}"),
            await browser.post(f"{CARD}/statements/{statement}/suggest"),
            await code(browser, taxi, "6-1200"),
            await browser.post(
                f"{CARD}/lines/confirm", json={"lines": [{"id": taxi["id"], "version": 1}]}
            ),
            await browser.put(f"{CARD}/lines/{taxi['id']}/receipt", files=csv_file(JPEG, "r.jpg")),
            await export(browser),
        ]
        for answer in refused:
            problem(answer, 403, "viewer_read_only")
        assert (await lines(browser, month="2026-11"))["counts"]["to_code"] == LINES


# --- The account list ----------------------------------------------------------------------------


async def test_the_account_list_loads_from_xeros_file_after_a_preview(
    world: World, boss: User
) -> None:
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        seen = await browser.post(f"{CARD}/accounts/preview", files=csv_file(XERO_ACCOUNTS))
        assert seen.status_code == 200, seen.text
        assert (seen.json()["layout"], seen.json()["new"]) == ("xero", 5)
        assert seen.json()["sample"][0] == {
            "code": "6-1200",
            "name": "Travel",
            "kind": "Expense",
            "active": True,
        }
        assert await count(world, "accounts") == 0  # a preview saves nothing
        done = await load_accounts(browser)
        assert (done["new"], done["active_total"]) == (5, 5)
        again = await load_accounts(browser)  # the same file again changes nothing
        assert (again["new"], again["changed"], again["unchanged"]) == (0, 0, 5)
        listed = (await browser.get(f"{CARD}/accounts", params={"q": "meals"})).json()
        assert [item["code"] for item in listed["items"]] == ["6-1300", "6-1310"]
        assert (await browser.get(f"{CARD}/form")).json()["accounts_active"] == 5


async def test_loading_myobs_file_updates_and_switches_off_never_deletes(
    world: World, boss: User
) -> None:
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        await set_scene(browser)
        software = await by_words(browser, "software")
        assert (await code(browser, software, "6-1900")).status_code == 200
        # MYOB's list has no 6-1900 and marks 6-1400 inactive.
        done = await load_accounts(browser, MYOB_ACCOUNTS)
        assert (done["layout"], done["switched_off"], done["active_total"]) == ("myob", 2, 3)
        assert await count(world, "accounts") == 5  # none is deleted
        active = (await browser.get(f"{CARD}/accounts", params={"active": "true"})).json()
        assert [item["code"] for item in active["items"]] == ["6-1200", "6-1300", "6-1310"]
        # The line keeps its account, shown as switched off.
        kept = await by_words(browser, "software")
        assert kept["status"] == "coded"
        assert kept["account"] == {
            "code": "6-1900",
            "name": "Software",
            "kind": "Expense",
            "active": False,
        }
        # And it can't be picked for another line.
        taxi = await by_words(browser, "taxi")
        refused = problem(await code(browser, taxi, "6-1900"), 422, "account_off")
        assert refused["errors"][0]["field"] == "body.account_code"
        problem(await code(browser, taxi, "9-9999"), 422, "account_not_found")


@pytest.mark.parametrize(
    ("data", "status", "code_"),
    [
        (b"", 422, "csv_unreadable"),
        (b"PK\x03\x04 a spreadsheet", 422, "csv_unreadable"),
        (STATEMENT.encode(), 422, "csv_unreadable"),  # a CSV, and not an account list
        (b"Code,Name\n,No code\n", 422, "no_accounts"),
        (
            b"Code,Name\n" + b"6-1200,Travel\n" * (ACCOUNTS_MAX_BYTES // 14 + 10),
            413,
            "csv_too_large",
        ),
    ],
)
async def test_an_account_file_that_cant_be_used_changes_nothing(
    world: World, boss: User, data: bytes, status: int, code_: str
) -> None:
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        await load_accounts(browser)
        body = problem(
            await browser.post(f"{CARD}/accounts/load", files=csv_file(data)), status, code_
        )
        assert "file.csv" not in str(body)
        assert (await browser.get(f"{CARD}/form")).json()["accounts_active"] == 5


# --- Loading a statement -------------------------------------------------------------------------


async def test_a_preview_says_what_would_load_and_saves_nothing(world: World, boss: User) -> None:
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        seen = await preview(browser)
        assert seen.status_code == 200, seen.text
        body = seen.json()
        assert body["columns"] == {
            "date": "Date",
            "description": "Narrative",
            "amount": "Amount",
            "card_holder": "Card Number",
        }
        assert (body["needs_columns"], body["remembered"], body["spends_are"]) == (
            False,
            False,
            "positive",
        )
        assert (body["rows"], body["ready"], body["already_loaded"]) == (LINES, LINES, 0)
        assert (body["month"], body["month_label"]) == ("2026-11-01", "November 2026")
        assert (body["first_day"], body["last_day"], body["total"]) == (
            "2026-11-03",
            "2026-11-09",
            "344.40",
        )
        assert "4111" not in seen.text  # a card number shows its last 4 digits only
        assert body["sample_raw"][0][1] == "**** 1234"
        assert await count(world, "statements") == 0 and await count(world, "card_lines") == 0
        assert await count(world, "column_maps") == 0


async def test_a_statement_loads_and_no_card_number_is_kept(world: World, boss: User) -> None:
    jo = await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        done = await loaded(browser)
        assert (done["loaded"], done["already_loaded"], done["problems_total"]) == (LINES, 0, 0)
        statement = done["statement"]
        assert statement["label"] == "November 2026 card statement"
        assert statement["loaded_by"] == {"id": str(jo.id), "name": "Jo Sample"}
        assert statement["counts"] == {"to_code": LINES, "coded": 0, "exported": 0}
        assert (statement["total"], statement["missing_receipts"]) == ("344.40", 4)
        assert statement["due_on"] == "2026-12-07"  # the 5th working day of December 2026
        found = await lines(browser, month="2026-11")
        assert [item["card_holder"] for item in found["items"]] == [
            "**** 1234",
            "**** 1234",
            "**** 5678",
            "**** 5678",
            "**** 1234",
        ]
        assert found["card_holders"] == ["**** 1234", "**** 5678"]
        assert "4111" not in str(found)
    async with world.factory() as db:  # nowhere in the database either
        for table in ("card_lines", "statements", "column_maps"):
            rows = await db.execute(text(f"select row_to_json(t)::text from finance.{table} t"))
            assert all("4111" not in row for (row,) in rows), table


async def test_a_card_number_written_an_odd_way_is_cut_everywhere(
    world: World, boss: User, caplog: pytest.LogCaptureFixture
) -> None:
    """The T3-6 review: dots, spaced dashes, slashes, underscores and 20 digits were kept
    whole. Checked where a card number could pass: the preview, the save, the list, a name, a
    note, a refusal's words, both export files, Activity, the database and the log."""
    caplog.set_level(logging.DEBUG)
    jo = await person(world, "jo", TICK)
    first, first_last = ODD_CARDS[0]
    async with as_person(world, "jo") as browser:
        await load_accounts(browser)
        seen = await preview(browser, ODD_STATEMENT)
        assert seen.status_code == 200 and odd_left(seen.text) == []
        assert [row[1] for row in seen.json()["sample_raw"]] == [
            f"**** {last}" for _, last in ODD_CARDS
        ]
        named = await preview(browser, ODD_STATEMENT, columns=json.dumps({"date": first}))
        assert f"**** {first_last}" in problem(named, 422, "csv_columns")["detail"]
        assert odd_left(named.text) == []
        done = await loaded(browser, ODD_STATEMENT, label=f"Card {first} November")
        assert done["statement"]["label"] == f"Card **** {first_last} November"
        found = await lines(browser, month="2026-11")
        assert [(item["card_holder"], item["description"]) for item in found["items"]] == [
            (f"**** {last}", f"SAMPLE SHOP **** {last} MELBOURNE") for _, last in ODD_CARDS
        ]
        assert found["card_holders"] == sorted(f"**** {last}" for _, last in ODD_CARDS)
        assert odd_left(str(found) + str(done)) == []
        for item, (card, last) in zip(found["items"], ODD_CARDS, strict=True):
            noted = await browser.patch(
                f"{CARD}/lines/{item['id']}",
                json={
                    "version": item["version"],
                    "account_code": "6-1200",
                    "note": f"Paid on {card}",
                },
            )
            assert noted.status_code == 200, noted.text
            assert noted.json()["note"] == f"Paid on **** {last}"
        for layout in ("xero", "myob"):
            made = await export(browser, layout=layout)
            assert made.status_code == 201, made.text
            file = (await browser.get(made.json()["url"])).content.decode("utf-8-sig")
            assert odd_left(file) == [] and f"**** {first_last}" in file, layout
            assert (
                await browser.post(f"{CARD}/exports/{made.json()['id']}/undo")
            ).status_code == 200
    async with as_person(world, "alkhair") as browser:
        activity = await browser.get(f"/api/v1/people/{jo.id}/activity/sent")
        assert activity.status_code == 200 and odd_left(activity.text) == []
        assert f"Card **** {first_last} November" in activity.text
    async with world.factory() as db:
        for table in ("card_lines", "statements", "column_maps", "accounts", "card_exports"):
            rows = await db.execute(text(f"select row_to_json(t)::text from finance.{table} t"))
            assert all(odd_left(row) == [] for (row,) in rows), table
    said = "\n".join(f"{record.getMessage()} {record.__dict__}" for record in caplog.records)
    assert odd_left(said) == []


async def test_a_refund_is_kept_below_zero_and_needs_no_receipt(world: World, boss: User) -> None:
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        await loaded(browser)
        refund = await by_words(browser, "refund")
        assert (refund["amount"], refund["refund"], refund["missing_receipt"]) == (
            "-40.15",
            True,
            False,
        )
        spend = await by_words(browser, "taxi")
        assert (spend["amount"], spend["refund"], spend["missing_receipt"]) == (
            "27.40",
            False,
            True,
        )
        missing = await lines(browser, receipt="missing")
        assert missing["total"] == 4 and refund["id"] not in [
            item["id"] for item in missing["items"]
        ]


async def test_a_new_banks_file_asks_for_its_columns_once(world: World, boss: User) -> None:
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        first = (await preview(browser, OTHER_BANK)).json()
        assert first["needs_columns"] is True and first["ready"] == 0
        assert first["header"] == ["Posted", "Ref", "What", "Out"]
        problem(await load(browser, OTHER_BANK), 422, "csv_columns")  # not before they are picked
        assert await count(world, "statements") == 0
        picked = (await preview(browser, OTHER_BANK, columns=OTHER_COLUMNS)).json()
        assert (picked["needs_columns"], picked["ready"], picked["remembered"]) == (False, 2, False)
        done = await loaded(browser, OTHER_BANK, columns=OTHER_COLUMNS)
        assert done["loaded"] == 2
        # The next file with the same header needs no asking.
        after = (await preview(browser, OTHER_BANK_NEXT)).json()
        assert (after["needs_columns"], after["remembered"], after["ready"]) == (False, True, 1)
        assert after["columns"] == {"date": "Posted", "description": "What", "amount": "Out"}
        assert (await loaded(browser, OTHER_BANK_NEXT))["loaded"] == 1


async def test_the_same_line_never_loads_twice(world: World, boss: User) -> None:
    await person(world, "jo", TICK)
    await person(world, "pat", TICK)
    async with as_person(world, "jo") as browser:
        await loaded(browser)
        seen = (await preview(browser)).json()
        assert (seen["ready"], seen["already_loaded"]) == (0, LINES)
        body = problem(await load(browser), 409, "nothing_new")
        assert body["detail"] == "Every line of this file is loaded already."
        assert await count(world, "statements") == 1  # and no empty statement is left behind
    async with as_person(world, "pat") as browser:  # nor by someone else
        problem(await load(browser), 409, "nothing_new")
        # A file with the old lines and one new one loads the new one only.
        more = STATEMENT + "10/11/2026,4111 1111 1111 1234,SAMPLE TAXI MELBOURNE,12.00\n"
        done = await loaded(browser, more)
        assert (done["loaded"], done["already_loaded"]) == (1, LINES)
    assert await count(world, "card_lines") == LINES + 1


async def test_two_loads_of_the_same_file_at_once_load_it_once(world: World, boss: User) -> None:
    await person(world, "jo", TICK)
    await person(world, "pat", TICK)
    async with as_person(world, "jo") as jo, as_person(world, "pat") as pat:
        first, second = await asyncio.gather(load(jo), load(pat))
        assert sorted([first.status_code, second.status_code]) == [201, 409]
    assert await count(world, "card_lines") == LINES and await count(world, "statements") == 1


@pytest.mark.parametrize(
    ("data", "fields", "status", "code_"),
    [
        (b"", {}, 422, "csv_unreadable"),
        (b"Date,Narrative,Amount\n", {}, 422, "csv_unreadable"),
        (b"%PDF-1.7 a statement", {}, 422, "csv_unreadable"),
        (STATEMENT.encode(), {"columns": '{"date": "Nope"}'}, 422, "csv_columns"),
        (STATEMENT.encode(), {"columns": '{"date": "Date", "amount": "Date"}'}, 422, "csv_columns"),
        (STATEMENT.encode(), {"columns": "not json"}, 422, "csv_columns"),
        (STATEMENT.encode(), {"columns": '{"owner": "Date"}'}, 422, "csv_columns"),
        # The amount picked from the wrong column: no line can be read.
        (
            STATEMENT.encode(),
            {"columns": '{"date": "Date", "description": "Amount", "amount": "Narrative"}'},
            422,
            "csv_unreadable",
        ),
        (b"Date,Narrative,Amount\n" + b"x" * STATEMENT_MAX_BYTES, {}, 413, "csv_too_large"),
    ],
)
async def test_a_statement_file_that_cant_be_read_is_refused_in_plain_words(
    world: World, boss: User, data: bytes, fields: dict[str, str], status: int, code_: str
) -> None:
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        for send in (preview, load):
            answer = await send(browser, data, **fields)
            if send is preview and code_ == "csv_unreadable" and "columns" in fields:
                assert answer.status_code == 200 and answer.json()["ready"] == 0  # it shows why
                assert answer.json()["problems_total"] == LINES
                continue
            body = problem(answer, status, code_)
            assert "file.csv" not in str(body) and "Traceback" not in str(body)
    assert await count(world, "statements") == 0 and await count(world, "column_maps") == 0


async def test_rows_that_cant_be_read_are_listed_and_the_rest_load(
    world: World, boss: User
) -> None:
    await person(world, "jo", TICK)
    mixed = STATEMENT + "soon,,BAD DATE,5.00\n25/12/2026,,AFTER TODAY,5.00\n09/11/2026,,ZERO,0\n"
    async with as_person(world, "jo") as browser:
        done = await loaded(browser, mixed)
        assert (done["loaded"], done["problems_total"]) == (LINES, 3)
        assert [item["row"] for item in done["problems"]] == [7, 8, 9]
        assert "after today" in done["problems"][1]["reason"]


@pytest.mark.parametrize("month", ["2027-01", "2031-01", "2099-12"])
async def test_a_month_that_hasnt_started_is_refused(world: World, boss: User, month: str) -> None:
    """The T3-6 review: November's lines loaded as "January 2031", and Reporting followed it.
    It is Friday 4 December 2026 in Melbourne."""
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        for answer in (await preview(browser, month=month), await load(browser, month=month)):
            body = problem(answer, 422, "month_not_started")
            assert body["detail"] == (
                "A statement's month can't be after this month, December 2026. Pick this "
                "month or an earlier one."
            )
            assert body["errors"] == [{"field": "body.month", "message": body["detail"]}]
        assert await count(world, "statements") == 0
        # This month is fine, and so is an earlier one.
        assert (await preview(browser, month="2026-12")).status_code == 200
        assert (await load(browser, month="2026-12")).status_code == 201


async def test_this_month_is_melbournes_not_londons(world: World, boss: User) -> None:
    await person(world, "jo", TICK)
    world.clock.now = datetime(2026, 11, 30, 12, 0, tzinfo=UTC)  # 11 pm on 30 November there
    async with as_person(world, "jo") as browser:
        problem(await preview(browser, month="2026-12"), 422, "month_not_started")
        world.clock.now = datetime(2026, 11, 30, 13, 0, tzinfo=UTC)  # midnight: 1 December
        assert (await preview(browser, month="2026-12")).status_code == 200


async def test_a_line_dated_years_from_its_statements_month_is_listed_not_loaded(
    world: World, boss: User
) -> None:
    """A wrong year, like 2023 for 2026: more than 24 months from the statement's month."""
    await person(world, "jo", TICK)
    mixed = (
        STATEMENT
        + "03/11/2023,,WRONG YEAR,5.00\n"  # three years before
        + "01/11/2024,,TWO YEARS BEFORE,6.00\n"  # 24 months before: still loads
        + "31/10/2024,,A DAY MORE,7.00\n"
    )
    async with as_person(world, "jo") as browser:
        seen = (await preview(browser, mixed)).json()
        assert (seen["ready"], seen["problems_total"], seen["month"]) == (
            LINES + 1,
            2,
            "2026-11-01",
        )
        assert [item["row"] for item in seen["problems"]] == [7, 9]
        assert seen["problems"][0]["reason"] == (
            "The date 03/11/2023 is more than 2 years from November 2026. Check its year."
        )
        done = await loaded(browser, mixed)
        assert (done["loaded"], done["problems_total"]) == (LINES + 1, 2)
        # With the month given, the lines are measured from it.
        old = "Date,Narrative,Amount\n03/11/2023,OLD SHOP,5.00\n04/11/2026,NEW SHOP,6.00\n"
        given = (await preview(browser, old, month="2023-11")).json()
        assert (given["ready"], [item["row"] for item in given["problems"]]) == (1, [3])


async def test_the_month_can_be_given_and_a_month_can_have_two_statements(
    world: World, boss: User
) -> None:
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        await loaded(browser)
        late = await loaded(browser, DECEMBER, month="2026-11", label="Late lines 4111111111111234")
        assert late["statement"]["month"] == "2026-11-01"
        assert late["statement"]["label"] == "Late lines **** 1234"
        months = (await browser.get(f"{CARD}/months")).json()["items"]
        assert [(item["month"], item["statements"], item["lines"]) for item in months] == [
            ("2026-11-01", 2, LINES + 1)
        ]
        assert (months[0]["opens_on"], months[0]["due_on"], months[0]["overdue"]) == (
            "2026-12-01",
            "2026-12-07",
            False,
        )
        listed = (await browser.get(f"{CARD}/statements", params={"month": "2026-11"})).json()
        assert listed["total"] == 2
        assert (await lines(browser, statement=late["statement"]["id"]))["total"] == 1
        bad = await browser.get(f"{CARD}/statements", params={"month": "2026-13"})
        assert bad.status_code == 422


async def test_a_month_is_overdue_after_its_due_day_until_every_line_is_exported(
    world: World, boss: User
) -> None:
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        await set_scene(browser)
    world.clock.advance(days=4)  # Tuesday 8 December: a day past the 5th working day
    async with as_person(world, "jo") as browser:
        month = (await browser.get(f"{CARD}/months")).json()["items"][0]
        assert (month["overdue"], month["done"]) == (True, False)
        found = (await lines(browser, month="2026-11"))["items"]
        for item in found:
            assert (await code(browser, item, "6-1200")).status_code == 200
        assert (await export(browser)).status_code == 201
        month = (await browser.get(f"{CARD}/months")).json()["items"][0]
        assert (month["overdue"], month["done"]) == (False, True)


async def test_a_statement_loaded_by_mistake_can_be_deleted_until_it_is_exported(
    world: World, boss: User
) -> None:
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        done = await set_scene(browser)
        statement = done["statement"]["id"]
        taxi = await by_words(browser, "taxi")
        await browser.put(f"{CARD}/lines/{taxi['id']}/receipt", files=csv_file(PDF, "r.pdf"))
        assert (await browser.delete(f"{CARD}/statements/{statement}")).status_code == 204
        assert await count(world, "card_lines") == 0 and await count(world, "card_receipts") == 0
        problem(await browser.delete(f"{CARD}/statements/{statement}"), 404, "statement_not_found")
        problem(await browser.get(f"{CARD}/statements/{statement}"), 404, "statement_not_found")
        # The right file loads after: nothing of the old one is in the way.
        again = await loaded(browser)
        taxi = await by_words(browser, "taxi")
        assert (await code(browser, taxi, "6-1200")).status_code == 200
        assert (await export(browser)).status_code == 201
        problem(
            await browser.delete(f"{CARD}/statements/{again['statement']['id']}"),
            409,
            "statement_exported",
        )
        assert await count(world, "card_lines") == LINES


# --- Coding --------------------------------------------------------------------------------------


async def test_a_line_is_coded_by_hand_and_taken_back(world: World, boss: User) -> None:
    jo = await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        await set_scene(browser)
        taxi = await by_words(browser, "taxi")
        assert (taxi["status"], taxi["version"], taxi["actions"]) == (
            "to_code",
            1,
            ["code", "receipt"],
        )
        done = await code(browser, taxi, "6-1200")
        assert done.status_code == 200, done.text
        coded = done.json()
        assert (coded["status"], coded["status_word"], coded["version"]) == ("coded", "Coded", 2)
        assert coded["account"]["name"] == "Travel"
        assert coded["coded_by"] == {"id": str(jo.id), "name": "Jo Sample"}
        assert coded["actions"] == ["code", "uncode", "receipt"]
        # Another account, with a note; an email address in the note is hidden.
        changed = await browser.patch(
            f"{CARD}/lines/{taxi['id']}",
            json={"version": 2, "account_code": "6-1300", "note": "Ask pat@example.test  why"},
        )
        assert changed.status_code == 200, changed.text
        assert changed.json()["account"]["code"] == "6-1300"
        assert "pat@example.test" not in changed.json()["note"]
        # Sent empty: back to To code, and the note goes too.
        back = await browser.patch(
            f"{CARD}/lines/{taxi['id']}", json={"version": 3, "account_code": "", "note": ""}
        )
        assert back.status_code == 200, back.text
        assert (back.json()["status"], back.json()["account"], back.json()["note"]) == (
            "to_code",
            None,
            None,
        )
        assert back.json()["coded_by"] is None
        problem(
            await code(browser, {"id": NOTHING, "version": 1}, "6-1200"), 404, "card_line_not_found"
        )
        refused = await browser.patch(f"{CARD}/lines/{taxi['id']}", json={"account_code": "6-1200"})
        assert refused.status_code == 422  # no version: nothing is changed blind


async def test_two_people_on_one_line_cant_undo_each_other_silently(
    world: World, boss: User
) -> None:
    await person(world, "jo", TICK)
    await person(world, "pat", TICK)
    async with as_person(world, "jo") as jo, as_person(world, "pat") as pat:
        await set_scene(jo)
        mine = await by_words(jo, "taxi")
        theirs = await by_words(pat, "taxi")  # both read version 1
        assert (await code(jo, mine, "6-1200")).status_code == 200
        body = problem(await code(pat, theirs, "6-1300"), 409, "line_changed")
        assert body["detail"] == "Someone changed it just now. Open it again."
        assert (await by_words(pat, "taxi"))["account"]["code"] == "6-1200"  # Jo's work stands
        # In a batch, the line is left and says why.
        left = await pat.post(
            f"{CARD}/lines/uncode", json={"lines": [{"id": theirs["id"], "version": 1}]}
        )
        assert left.json()["done"] == []
        assert [(item["reason"]) for item in left.json()["skipped"]] == ["changed"]
        # At the very same moment: one wins, the other is told.
        cafe = await by_words(jo, "cafe")
        first, second = await asyncio.gather(code(jo, cafe, "6-1300"), code(pat, cafe, "6-1310"))
        assert sorted([first.status_code, second.status_code]) == [200, 409]
        winner = first if first.status_code == 200 else second
        assert (await by_words(jo, "cafe"))["account"] == winner.json()["account"]
        assert (await by_words(jo, "cafe"))["version"] == 2


async def test_the_same_merchant_gets_last_times_code_as_a_suggestion_to_confirm(
    world: World, boss: User
) -> None:
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        first = await set_scene(browser)
        assert first["suggested_by_rule"] == 0 and first["ai_started"] is False
        assert (await code(browser, await by_words(browser, "taxi"), "6-1200")).status_code == 200
        hardware = (await lines(browser, q="SAMPLE HARDWARE 0042", sort="biggest"))["items"][0]
        assert (await code(browser, hardware, "6-1400")).status_code == 200
        # Next month: the taxi and the hardware shop again, and a shop never seen.
        next_month = (
            "Date,Card Number,Narrative,Amount\n"
            "01/12/2026,4111 1111 1111 1234,SAMPLE TAXI MELBOURNE,31.00\n"
            "02/12/2026,4111 1111 1111 1234,SAMPLE HARDWARE 0077,12.50\n"
            "03/12/2026,4111 1111 1111 1234,SAMPLE FLORIST,60.00\n"
        )
        done = await loaded(browser, next_month)
        assert done["suggested_by_rule"] == 2
        found = await lines(browser, month="2026-12")
        assert found["confirmable"] == 2 and found["counts"]["to_code"] == 3
        taxi, shop, florist = found["items"]
        assert taxi["suggestion"] == {
            "kind": "sure",
            "by": "rule",
            "account": {"code": "6-1200", "name": "Travel", "kind": "Expense", "active": True},
            "question": None,
            "answers": [],
        }
        assert shop["suggestion"]["account"]["code"] == "6-1400"
        assert florist["suggestion"] is None
        assert taxi["status"] == "to_code" and "confirm" in taxi["actions"]  # nothing is coded yet
        assert (await lines(browser, month="2026-12", suggestion="sure"))["total"] == 2
        assert (await lines(browser, month="2026-12", suggestion="none"))["total"] == 1
        # "Confirm 2 codes": the florist has nothing to confirm and is left with why.
        asked = [{"id": item["id"], "version": item["version"]} for item in found["items"]]
        batch = (await browser.post(f"{CARD}/lines/confirm", json={"lines": asked})).json()
        assert sorted(item["account"]["code"] for item in batch["done"]) == ["6-1200", "6-1400"]
        assert [(item["id"], item["reason"]) for item in batch["skipped"]] == [
            (florist["id"], "not_sure")
        ]
        # A second click changes nothing.
        again = (await browser.post(f"{CARD}/lines/confirm", json={"lines": asked})).json()
        assert again["done"] == [] and len(again["skipped"]) == 3
        # Undo: back to To code, each with its suggestion still there.
        coded = [{"id": item["id"], "version": item["version"]} for item in batch["done"]]
        undone = (await browser.post(f"{CARD}/lines/uncode", json={"lines": coded})).json()
        assert [item["status"] for item in undone["done"]] == ["to_code", "to_code"]
        assert all(item["suggestion"]["kind"] == "sure" for item in undone["done"])


async def test_a_confirm_takes_the_lines_own_suggestion_and_skips_one_switched_off(
    world: World, boss: User
) -> None:
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        await set_scene(browser)
        assert (
            await code(browser, await by_words(browser, "software"), "6-1900")
        ).status_code == 200
        done = await loaded(
            browser, "Date,Narrative,Amount\n01/12/2026,=SAMPLE SOFTWARE PTY LTD,99.00\n"
        )
        assert done["suggested_by_rule"] == 1
        line = (await lines(browser, month="2026-12"))["items"][0]
        await load_accounts(browser, MYOB_ACCOUNTS)  # 6-1900 is gone from the list
        seen = await lines(browser, month="2026-12")
        assert seen["confirmable"] == 0 and "confirm" not in seen["items"][0]["actions"]
        batch = await browser.post(
            f"{CARD}/lines/confirm",
            json={"lines": [{"id": line["id"], "version": line["version"]}]},
        )
        assert [item["reason"] for item in batch.json()["skipped"]] == ["account_off"]
        # The body can't smuggle an account in: only id and version are taken.
        smuggled = await browser.post(
            f"{CARD}/lines/confirm",
            json={
                "lines": [{"id": line["id"], "version": line["version"], "account_code": "6-1200"}]
            },
        )
        assert smuggled.status_code == 422
        too_many = [{"id": NOTHING, "version": 1}] * 201
        assert (
            await browser.post(f"{CARD}/lines/confirm", json={"lines": too_many})
        ).status_code == 422


async def test_the_lists_filters_add_up(world: World, boss: User) -> None:
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        await set_scene(browser)
        assert (await code(browser, await by_words(browser, "taxi"), "6-1200")).status_code == 200
        everything = await lines(browser, month="2026-11")
        assert (everything["total"], everything["amount_total"]) == (LINES, "344.40")
        assert everything["counts"] == {"to_code": 4, "coded": 1, "exported": 0}
        assert [item["spent_on"] for item in everything["items"]] == sorted(
            item["spent_on"] for item in everything["items"]
        )
        coded = await lines(browser, month="2026-11", status="coded")
        assert (coded["total"], coded["amount_total"]) == (1, "27.40")
        assert coded["counts"] == everything["counts"]  # the counts are for the month
        both = await lines(browser, status=["coded", "to_code"])
        assert both["total"] == LINES
        assert (await lines(browser, account="6-1200"))["total"] == 1
        holder = await lines(browser, card_holder="**** 5678")
        assert (holder["total"], holder["amount_total"]) == (2, "200.00")
        assert (await lines(browser, card_holder="**** 5678", status="coded"))["total"] == 0
        assert (await lines(browser, q="100%"))["total"] == 0  # a % is a word, not a wildcard
        biggest = await lines(browser, sort="biggest", limit=2)
        assert [item["amount"] for item in biggest["items"]] == ["240.15", "99.00"]
        newest = await lines(browser, sort="newest", limit=1, offset=1)
        assert newest["items"][0]["spent_on"] == "2026-11-06"
        assert (await lines(browser, month="2026-10"))["total"] == 0
        assert (await browser.get(f"{CARD}/lines", params={"status": "done"})).status_code == 422
        assert (await browser.get(f"{CARD}/lines", params={"limit": 201})).status_code == 422


async def test_a_lines_receipt_is_kept_served_and_removed(world: World, boss: User) -> None:
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        await loaded(browser)
        taxi = await by_words(browser, "taxi")
        url = f"{CARD}/lines/{taxi['id']}/receipt"
        problem(await browser.get(url), 404, "receipt_not_found")
        problem(await browser.put(url, files=csv_file(PAGE, "receipt.jpg")), 422, "receipt_type")
        problem(await browser.put(url, files=csv_file(b"", "receipt.jpg")), 422, "receipt_empty")
        big = b"\xff\xd8\xff" + b"x" * (2 * 1024 * 1024 + 70_000)
        problem(await browser.put(url, files=csv_file(big, "receipt.jpg")), 413, "receipt_too_big")
        kept = await browser.put(url, files=csv_file(JPEG, "receipt.jpg"))
        assert kept.status_code == 200, kept.text
        line = kept.json()
        assert line["missing_receipt"] is False and line["version"] == taxi["version"]
        assert line["receipt"]["content_type"] == "image/jpeg" and line["receipt"]["url"] == url
        served = await browser.get(url)
        assert served.content == JPEG and served.headers["content-type"] == "image/jpeg"
        assert served.headers["x-content-type-options"] == "nosniff"
        assert "no-store" in served.headers["cache-control"]
        assert (await lines(browser, receipt="attached"))["total"] == 1
        swapped = await browser.put(url, files=csv_file(PDF, "anything.html"))
        assert swapped.json()["receipt"]["content_type"] == "application/pdf"
        assert await count(world, "card_receipts") == 1
        gone = await browser.delete(url)
        assert gone.json()["receipt"] is None and gone.json()["missing_receipt"] is True
        assert (await browser.delete(url)).status_code == 200  # a second click changes nothing
        problem(
            await browser.put(f"{CARD}/lines/{NOTHING}/receipt", files=csv_file(JPEG)),
            404,
            "card_line_not_found",
        )


# --- The export ----------------------------------------------------------------------------------


async def test_an_export_takes_the_coded_lines_once_and_always_gives_the_same_file(
    world: World, boss: User
) -> None:
    jo = await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        await set_scene(browser)
        problem(await export(browser), 409, "nothing_to_export")
        for words, account in (("taxi", "6-1200"), ("software", "6-1900"), ("refund", "6-1400")):
            assert (await code(browser, await by_words(browser, words), account)).status_code == 200
        made = await export(browser)
        assert made.status_code == 201, made.text
        body = made.json()
        assert (body["layout"], body["line_count"], body["total"]) == ("xero", 3, "86.25")
        assert body["made_by"] == {"id": str(jo.id), "name": "Jo Sample"}
        assert body["url"] == f"{CARD}/exports/{body['id']}/file"
        # Its lines are Exported; the two still To code stay behind.
        after = await lines(browser, month="2026-11")
        assert after["counts"] == {"to_code": 2, "coded": 0, "exported": 3}
        taxi = await by_words(browser, "taxi")
        assert (taxi["status"], taxi["export_id"], taxi["actions"]) == (
            "exported",
            body["id"],
            ["receipt"],
        )
        # A second click exports nothing twice.
        problem(await export(browser), 409, "nothing_to_export")
        assert await count(world, "card_exports") == 1
        # The file: a formula-like merchant is made safe, and a spend is still a number.
        first = await browser.get(body["url"])
        assert first.status_code == 200 and first.headers["content-type"].startswith("text/csv")
        assert body["file_name"] in first.headers["content-disposition"]
        assert first.headers["x-content-type-options"] == "nosniff"
        rows = cells_of(first)
        assert rows[0] == ["Date", "Amount", "Payee", "Description", "Reference", "Account Code"]
        assert rows[1:] == [
            ["03/11/2026", "-27.40", "SAMPLE TAXI MELBOURNE", "", "**** 1234", "6-1200"],
            ["06/11/2026", "40.15", "SAMPLE HARDWARE 0042 REFUND", "", "**** 5678", "6-1400"],
            ["09/11/2026", "-99.00", "'=SAMPLE SOFTWARE PTY LTD", "", "**** 1234", "6-1900"],
        ]
        assert sum(Decimal(row[1]) for row in rows[1:]) == Decimal("-86.25")
        # An exported line can't change, so the file can't either.
        problem(await code(browser, taxi, "6-1300"), 409, "line_exported")
        batch = await browser.post(
            f"{CARD}/lines/uncode", json={"lines": [{"id": taxi["id"], "version": taxi["version"]}]}
        )
        assert [item["reason"] for item in batch.json()["skipped"]] == ["exported"]
        # Coding more lines and exporting again makes a second export; the first file is the same.
        assert (await code(browser, await by_words(browser, "cafe"), "6-1300")).status_code == 200
        world.clock.advance(minutes=5)
        second = await export(browser, layout="myob")
        assert (second.json()["layout"], second.json()["line_count"]) == ("myob", 1)
        assert (await browser.get(body["url"])).content == first.content
        assert cells_of(await browser.get(second.json()["url"]))[1] == [
            "04/11/2026",
            "NORTHWIND CAFE CARLTON",
            "6-1300",
            "18.00",
            "",
        ]
        listed = (await browser.get(f"{CARD}/exports", params={"month": "2026-11"})).json()
        assert [item["id"] for item in listed["items"]] == [second.json()["id"], body["id"]]
        statement = (await browser.get(f"{CARD}/statements")).json()["items"][0]
        assert statement["export_layout"] == "myob" and statement["exported_at"] is not None


async def test_two_exports_at_once_make_one(world: World, boss: User) -> None:
    await person(world, "jo", TICK)
    await person(world, "pat", TICK)
    async with as_person(world, "jo") as jo, as_person(world, "pat") as pat:
        await set_scene(jo)
        assert (await code(jo, await by_words(jo, "taxi"), "6-1200")).status_code == 200
        first, second = await asyncio.gather(export(jo), export(pat))
        assert sorted([first.status_code, second.status_code]) == [201, 409]
    assert await count(world, "card_exports") == 1


async def coded_november(browser: httpx.AsyncClient) -> uuid.UUID:
    """The November statement with every line coded. Its id."""
    done = await set_scene(browser)
    for item in (await lines(browser, month="2026-11"))["items"]:
        assert (await code(browser, item, "6-1200")).status_code == 200
    return uuid.UUID(done["statement"]["id"])


async def test_a_delete_that_starts_while_an_export_is_saved_deletes_nothing(
    world: World, boss: User
) -> None:
    """The T3-6 review: the delete waited for the export, then deleted the exported lines, and
    the export stayed with a file of column names only."""
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        statement_id = await coded_november(browser)
        async with world.factory() as exporting, world.factory() as deleting:
            taken = await export_store.take_coded(exporting, NOVEMBER)
            await export_store.add(
                exporting,
                month=NOVEMBER,
                layout="xero",
                line_ids=[line_id for line_id, _ in taken],
                total_cents=sum(cents for _, cents in taken),
                by=None,
                now=NOW,
            )
            delete = asyncio.create_task(statements.delete(deleting, statement_id))
            await asyncio.sleep(0.3)
            assert not delete.done()  # it waits for the export
            await exporting.commit()
            with pytest.raises(Problem) as refused:
                await asyncio.wait_for(delete, 10)
            assert (refused.value.status, refused.value.code) == (409, "statement_exported")
        after = await lines(browser, month="2026-11")
        assert after["counts"] == {"to_code": 0, "coded": 0, "exported": LINES}
        (made,) = (await browser.get(f"{CARD}/exports")).json()["items"]
        assert len(cells_of(await browser.get(made["url"]))) == LINES + 1  # every line is in it


async def test_an_export_that_starts_while_a_delete_is_saved_exports_nothing(
    world: World, boss: User
) -> None:
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        statement_id = await coded_november(browser)
        async with world.factory() as deleting, world.factory() as exporting:
            assert await statement_store.remove(deleting, statement_id)
            export_ = asyncio.create_task(
                card_export.make(exporting, NOVEMBER, "xero", actor=Actor(user_id=None), now=NOW)
            )
            await asyncio.sleep(0.3)
            assert not export_.done()  # it waits for the delete
            await deleting.commit()
            with pytest.raises(Problem) as refused:
                await asyncio.wait_for(export_, 10)
            assert (refused.value.status, refused.value.code) == (409, "nothing_to_export")
    assert await count(world, "card_exports") == 0 and await count(world, "card_lines") == 0


async def test_an_export_can_be_undone_once(world: World, boss: User) -> None:
    await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        await set_scene(browser)
        assert (await code(browser, await by_words(browser, "taxi"), "6-1200")).status_code == 200
        made = (await export(browser)).json()
        undone = await browser.post(f"{CARD}/exports/{made['id']}/undo")
        assert undone.status_code == 200 and undone.json() == {"month": "2026-11-01", "lines": 1}
        taxi = await by_words(browser, "taxi")
        assert (taxi["status"], taxi["export_id"]) == ("coded", None)
        assert taxi["account"]["code"] == "6-1200"  # its code stays
        problem(await browser.post(f"{CARD}/exports/{made['id']}/undo"), 404, "export_not_found")
        problem(await browser.get(made["url"]), 404, "export_not_found")
        statement = (await browser.get(f"{CARD}/statements")).json()["items"][0]
        assert (statement["exported_at"], statement["export_layout"]) == (None, None)
        assert (await code(browser, taxi, "6-1300")).status_code == 200  # it can change again
        assert (await export(browser)).status_code == 201


async def test_the_export_starts_on_the_layout_in_the_settings(world: World, boss: User) -> None:
    await person(world, "jo", TICK)
    async with as_person(world, "alkhair") as browser:
        saved = await browser.patch(
            "/api/v1/settings", json={"values": {"card_export_format": "myob"}}
        )
        assert saved.status_code == 200, saved.text
    async with as_person(world, "jo") as browser:
        await set_scene(browser)
        assert (await browser.get(f"{CARD}/form")).json()["export_layout"] == "myob"
        assert (await code(browser, await by_words(browser, "taxi"), "6-1200")).status_code == 200
        assert (await export(browser)).json()["layout"] == "myob"
        assert (await export(browser, layout="sage")).status_code == 422
        assert (
            await browser.post(f"{CARD}/exports", json={"month": "November"})
        ).status_code == 422


# --- Activity ------------------------------------------------------------------------------------


async def test_activity_lists_the_statements_a_person_loaded_and_exported(
    world: World, boss: User
) -> None:
    jo = await person(world, "jo", TICK)
    async with as_person(world, "jo") as browser:
        await set_scene(browser)
        world.clock.advance(minutes=5)
        assert (await code(browser, await by_words(browser, "taxi"), "6-1200")).status_code == 200
        assert (await export(browser)).status_code == 201
    async with as_person(world, "alkhair") as browser:
        mine = (await browser.get(f"/api/v1/people/{jo.id}/activity/sent")).json()
        assert [(item["what"], item["detail"], item["state"]) for item in mine["items"]] == [
            ("November 2026 card lines", "1 line", "Card lines exported"),
            ("November 2026 card statement", "5 lines", "Card statement loaded"),
        ]
        assert "SAMPLE TAXI" not in str(mine)  # never a card line's words
