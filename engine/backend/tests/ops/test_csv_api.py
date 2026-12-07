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

from apps.ops import job_store
from apps.ops.jobs import SAME_SITE_WORDS as SAME_SITE
from apps.ops.tables import CsvLayout, Job, JobChange
from core.auth.models import User
from tests.core.auth_world import World, all_rows, make_platform_admin
from tests.ops.helpers import API, BOSS, as_person, person

pytestmark = pytest.mark.integration

FILE = (
    "Customer,Where,Status,PM,Handover,Budget,Spent,% done\n"
    'Northwind,1 Sample Street,On site,jones sample,18/12/2026,"$1,200,000",650000,60%\n'
    "Sample Logistics Pty Ltd,2 Sample Road,Complete,Nobody Known,31/08/2026,480000,471000,90\n"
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


async def no_twin(*_: object) -> bool:
    """The look before a save, missing the other job: as when two people save at once."""
    return False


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
        assert second["percent_done"] == 100  # a Done row is fully done, whatever its cell says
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
        # And it is fully done, as a move to Done makes a job.
        assert (rows[1]["handed_over_on"], rows[1]["percent_done"]) == ("2026-08-31", 100)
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


async def test_a_loaded_job_cant_take_the_client_and_site_of_another_loaded_job(
    world: World, boss: User, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The database keeps two loaded jobs from sharing a client and site, deleted or not. An
    edit that would is a 422 on the field in plain words, never a failed save."""
    file = (
        "Client,Site\n"
        "Northwind,1 Sample Street\n"
        "Northwind,2 Sample Road\n"
        "Sample Freight,2 Sample Road\n"
    )
    async with as_person(world, "alkhair") as browser:
        assert (await send(browser, "load", file)).json()["loaded"] == 3
        rows = (await browser.get(f"{API}/jobs")).json()["items"]
        ids = {(row["client_name"], row["site_address"]): row["id"] for row in rows}
        first = f"{API}/jobs/{ids['Northwind', '1 Sample Street']}"
        second = f"{API}/jobs/{ids['Northwind', '2 Sample Road']}"
        third = f"{API}/jobs/{ids['Sample Freight', '2 Sample Road']}"

        async def refused(url: str, field: str, value: str) -> None:
            answer = await browser.patch(url, json={"version": 1, field: value})
            assert answer.status_code == 422, answer.text
            assert answer.headers["content-type"].startswith("application/problem+json")
            assert answer.json()["errors"] == [{"field": f"body.{field}", "message": SAME_SITE}]
            kept = (await browser.get(url)).json()
            assert (kept["version"], kept["site_address"]) == (1, "2 Sample Road")

        # The site, compared in lower case with no spaces around, and the client likewise.
        await refused(second, "site_address", " 1 SAMPLE street ")
        await refused(third, "client_name", "northwind")
        # A deleted job still holds its client and site: the file must not load it again.
        assert (await browser.delete(f"{first}?version=1")).status_code == 200
        await refused(second, "site_address", "1 Sample Street")
        # Two people saving at the same moment: the database refuses, with the same answer.
        with monkeypatch.context() as patch:
            patch.setattr(job_store, "csv_twin", no_twin)
            await refused(second, "site_address", "1 Sample Street")
        # Bringing it back can't clash: nothing took its place while it was deleted.
        back = await browser.post(f"{first}/restore")
        assert (back.status_code, back.json()["deleted_at"]) == (200, None)
        # Its own client and site in other letters is no clash with itself.
        own = await browser.patch(
            first, json={"version": back.json()["version"], "site_address": "1 SAMPLE STREET"}
        )
        assert (own.status_code, own.json()["site_address"]) == (200, "1 SAMPLE STREET")
        # A job added by hand may share a client and site: only the file's jobs are kept apart.
        hand = await browser.post(
            f"{API}/jobs", json={"client_name": "Northwind", "site_address": "1 Sample Street"}
        )
        assert hand.status_code == 201, hand.text
        moved = await browser.patch(
            f"{API}/jobs/{hand.json()['id']}", json={"version": 1, "site_address": "2 Sample Road"}
        )
        assert moved.status_code == 200, moved.text
    assert len(await all_rows(world, Job)) == 4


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
