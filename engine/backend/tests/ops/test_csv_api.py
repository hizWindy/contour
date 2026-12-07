"""PLAN-V35 T4-2, choice 26: the one-time load of the old tool's jobs from a CSV file.

A preview first, then the load; a row that can't be read is listed with its reason and the rest
load; the same client and site never load twice; the choice of columns is remembered by the
file's header; and a file over 2 MB is refused. The clock starts on 4 Nov 2026 (Melbourne). Every
name is made up.
"""

import json
from typing import Any

import httpx
import pytest

from apps.ops.tables import CsvLayout, Job, JobChange
from core.auth.models import User
from tests.core.auth_world import World, all_rows, make_platform_admin
from tests.ops.helpers import API, BOSS, as_person, person

pytestmark = pytest.mark.integration

FILE = (
    "Customer,Where,Status,PM,Handover,Budget,Spent,% done\n"
    'Northwind,1 Sample Street,On site,jones sample,18/12/2026,"$1,200,000",650000,60%\n'
    "Sample Logistics Pty Ltd,2 Sample Road,Complete,Nobody Known,31/08/2026,480000,471000,100\n"
    "Sample Freight,3 Sample Lane,Painting,,,,,\n"
    ",4 Sample Way,,,,,,\n"
    "NORTHWIND, 1 sample street ,Ordering,,,,,\n"
)
COLUMNS = {
    "client": "Customer",
    "site": "Where",
    "stage": "Status",
    "manager": "PM",
    "agreed_handover": "Handover",
    "budget": "Budget",
    "spent": "Spent",
    "percent_done": "% done",
}


@pytest.fixture
async def boss(world: World) -> User:
    return await make_platform_admin(world, name=BOSS)


async def send(
    browser: httpx.AsyncClient,
    what: str,
    data: bytes | str = FILE,
    columns: dict[str, str] | str | None = None,
) -> httpx.Response:
    form: dict[str, Any] = {}
    if columns is not None:
        form["columns"] = columns if isinstance(columns, str) else json.dumps(columns)
    body = data.encode() if isinstance(data, str) else data
    return await browser.post(
        f"{API}/jobs/csv/{what}", files={"file": ("jobs.csv", body, "text/csv")}, data=form
    )


async def test_a_preview_first_then_the_load(world: World, boss: User) -> None:
    jo = await person(world, "jones", ["ops.jobs"])
    async with as_person(world, "jones") as browser:
        # With no choice yet, the columns are guessed. "Customer" is guessed as the client.
        guess = await send(browser, "preview")
        assert guess.status_code == 200, guess.text
        assert guess.json()["remembered"] is False
        assert guess.json()["columns"]["client"] == "Customer"
        assert "site" not in guess.json()["columns"]  # "Where" says nothing to the guess

        preview = await send(browser, "preview", columns=COLUMNS)
        assert preview.status_code == 200, preview.text
        body = preview.json()
        assert body["header"] == [
            "Customer",
            "Where",
            "Status",
            "PM",
            "Handover",
            "Budget",
            "Spent",
            "% done",
        ]
        assert body["columns"] == COLUMNS
        assert (body["needs_columns"], body["remembered"]) == (False, False)
        # 5 rows: 2 load, 1 repeats the first (same client and site, however typed), 2 can't
        # be read.
        assert (body["rows"], body["ready"], body["already_loaded"], body["problems_total"]) == (
            5,
            2,
            1,
            2,
        )
        assert body["problems"] == [
            {
                "row": 4,
                "reason": (
                    "The stage 'Painting' isn't one we know. Use one of: Design and approvals, "
                    "Ordering, On site, Handover, Done."
                ),
            },
            {"row": 5, "reason": "The row has no client."},
        ]
        first, second, third = body["sample"]
        assert first == {
            "row": 2,
            "client_name": "Northwind",
            "site_address": "1 Sample Street",
            "stage": "on_site",
            "stage_label": "On site",
            "manager": {"id": str(jo.id), "name": "Jones Sample"},
            "start_on": None,
            "agreed_handover": "2026-12-18",
            "expected_handover": None,
            "budget_cents": 120_000_000,
            "spent_cents": 65_000_000,
            "percent_done": 60,
            "already_loaded": False,
        }
        assert (second["stage"], second["manager"]) == ("done", None)  # a name nobody has
        assert (third["row"], third["already_loaded"]) == (6, True)
        # Nothing is saved by a preview: not the jobs, and not the choice of columns.
        assert await all_rows(world, Job) == []
        assert await all_rows(world, CsvLayout) == []

        loaded = await send(browser, "load", columns=COLUMNS)
        assert loaded.status_code == 200, loaded.text
        assert loaded.json() == {
            "loaded": 2,
            "already_loaded": 1,
            "problems": body["problems"],
            "problems_total": 2,
        }
        rows = (await browser.get(f"{API}/jobs?sort=client")).json()["items"]
        assert [(row["client_name"], row["source"], row["stage"]) for row in rows] == [
            ("Northwind", "csv", "on_site"),
            ("Sample Logistics Pty Ltd", "csv", "done"),
        ]
        assert rows[0]["manager"] == {"id": str(jo.id), "name": "Jones Sample"}
        # A job loaded as Done takes its handover date as the day it was handed over.
        assert rows[1]["handed_over_on"] == "2026-08-31"
        history = (await browser.get(f"{API}/jobs/{rows[0]['id']}")).json()["history"]
        assert [(line["line"], line["by"]["name"]) for line in history] == [
            ("Added, at On site", "Jones Sample")
        ]

        # The same file again loads nothing new, and the choice of columns is remembered.
        again = await send(browser, "preview")
        assert (again.json()["remembered"], again.json()["columns"]) == (True, COLUMNS)
        assert (again.json()["ready"], again.json()["already_loaded"]) == (0, 3)
        twice = await send(browser, "load")
        assert (twice.json()["loaded"], twice.json()["already_loaded"]) == (0, 3)
    assert len(await all_rows(world, Job)) == 2
    assert len(await all_rows(world, JobChange)) == 2


async def test_a_deleted_job_isnt_loaded_again(world: World, boss: User) -> None:
    await person(world, "jones", ["ops.jobs"])
    file = "Client,Site\nNorthwind,1 Sample Street\n"
    async with as_person(world, "jones") as browser:
        assert (await send(browser, "load", file)).json()["loaded"] == 1
        job_id = (await browser.get(f"{API}/jobs")).json()["items"][0]["id"]
        assert (await browser.delete(f"{API}/jobs/{job_id}?version=1")).status_code == 200
        again = await send(browser, "load", file)
        assert again.json() == {
            "loaded": 0,
            "already_loaded": 1,
            "problems": [],
            "problems_total": 0,
        }
        # A job added by hand with the same client and site counts too.
        await browser.post(
            f"{API}/jobs", json={"client_name": "Sample Freight", "site_address": "3 Sample Lane"}
        )
        hand = await send(browser, "preview", "Client,Site\nsample freight,3 SAMPLE LANE\n")
        assert (hand.json()["ready"], hand.json()["already_loaded"]) == (0, 1)
    assert len(await all_rows(world, Job)) == 2


async def test_the_columns_are_asked_for_when_they_cant_be_guessed(
    world: World, boss: User
) -> None:
    await person(world, "jones", ["ops.jobs"])
    file = "Who,Where\nNorthwind,1 Sample Street\n"
    async with as_person(world, "jones") as browser:
        preview = await send(browser, "preview", file)
        assert preview.status_code == 200, preview.text
        assert preview.json()["needs_columns"] is True
        assert (preview.json()["header"], preview.json()["ready"]) == (["Who", "Where"], 0)
        refused = await send(browser, "load", file)
        assert (refused.status_code, refused.json()["code"]) == (422, "csv_columns")
        assert refused.json()["detail"] == "Pick the column that holds the client's name."
        assert await all_rows(world, Job) == []

        chosen = await send(browser, "load", file, {"client": "Who", "site": "Where"})
        assert chosen.json()["loaded"] == 1
        # The choice is kept for this header: a later file with the same header needs none.
        later = await send(browser, "load", "WHO, where\nSample Freight,3 Sample Lane\n")
        assert later.json()["loaded"] == 1
        # A new choice for the same header wins.
        swapped = await send(
            browser, "preview", "Who,Where\nA,B\n", {"client": "Where", "site": "Who"}
        )
        assert swapped.json()["sample"][0]["client_name"] == "B"

        for columns in (
            {"client": "Nothing"},
            {"client": "Who", "site": "Who"},
            {"colour": "Who"},
            "not json",
            '["Who"]',
            '{"client": 5}',
        ):
            bad = await send(browser, "preview", file, columns)
            assert (bad.status_code, bad.json()["code"]) == (422, "csv_columns"), columns
            assert bad.json()["title"] == "Say which column is which"
    sites = sorted((found.client_name, found.site_address) for found in await all_rows(world, Job))
    assert sites == [("Northwind", "1 Sample Street"), ("Sample Freight", "3 Sample Lane")]


async def test_a_file_too_large_or_not_a_csv_is_refused_in_plain_words(
    world: World, boss: User
) -> None:
    await person(world, "jones", ["ops.jobs"])
    async with as_person(world, "jones") as browser:
        big = b"Client\n" + b"Northwind,\n" * 200_000  # a little over 2 MB
        assert len(big) > 2 * 1024 * 1024
        for what in ("preview", "load"):
            answer = await send(browser, what, big)
            assert (answer.status_code, answer.json()["code"]) == (413, "csv_too_large"), what
            assert answer.headers["content-type"].startswith("application/problem+json")
            assert answer.json()["detail"] == (
                "The limit is 2 MB. Save the jobs as a smaller CSV file and try again."
            )
        for data, words in (
            (b"", "The file is empty. Its first row must hold the column names."),
            (
                b"PK\x03\x04\x00\x00binary",
                "Save the jobs as a CSV file (comma separated), then load that.",
            ),
            (
                b"Client\n" + b"X\n" * 5001,
                "The file has more than 5,000 rows. Split it and load each part.",
            ),
        ):
            answer = await send(browser, "load", data)
            assert (answer.status_code, answer.json()["code"]) == (422, "csv_unreadable")
            assert answer.json()["detail"] == words
        assert (await browser.post(f"{API}/jobs/csv/load")).status_code == 422  # no file
    assert await all_rows(world, Job) == []


async def test_a_cell_that_looks_like_a_formula_is_kept_as_plain_text(
    world: World, boss: User
) -> None:
    await person(world, "jones", ["ops.jobs"])
    file = 'Client,Site,Budget\n"=HYPERLINK(""http://x"")",+1 Sample Street,=1+1\nNorthwind,,\n'
    async with as_person(world, "jones") as browser:
        loaded = await send(browser, "load", file)
        # The amount isn't a number, so that row is left out; nothing is worked out.
        assert (loaded.json()["loaded"], loaded.json()["problems_total"]) == (1, 1)
        assert loaded.json()["problems"][0]["reason"] == (
            "The budget '=1+1' isn't an amount. Write it like 120000."
        )
    assert [found.client_name for found in await all_rows(world, Job)] == ["Northwind"]
