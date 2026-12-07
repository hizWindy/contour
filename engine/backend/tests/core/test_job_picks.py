"""`core/job_picks.py` (PLAN-V35 choice 14): the hook a project offers its client jobs through, so
Finance lists Ops jobs without importing Ops. Every name is made up."""

from contextlib import asynccontextmanager
from typing import Any

from fastapi import APIRouter

from core import job_picks
from core.apps import AppSpec
from core.job_picks import JobPick, JobPicks, Offered


class FakeSession:
    """Only what the hook needs: a savepoint that does nothing."""

    def __init__(self) -> None:
        self.savepoints = 0

    @asynccontextmanager
    async def begin_nested(self) -> Any:
        self.savepoints += 1
        yield self


JOBS = [
    JobPick(id="7", label="Northwind - Level 4 fit-out"),
    JobPick(id="8", label="Sample Logistics Pty Ltd - Warehouse office"),
]


async def search(session: Any, q: str, limit: int) -> list[JobPick]:
    return [job for job in JOBS if q.lower() in job.label.lower()][:limit]


async def find(session: Any, pick_id: str) -> JobPick | None:
    return next((job for job in JOBS if job.id == pick_id), None)


async def broken(session: Any, q: str, limit: int) -> list[JobPick]:
    raise RuntimeError("a fault with jo@example.test in it")


def project(name: str, hook: JobPicks | None) -> AppSpec:
    return AppSpec(
        name=name,
        title=name.title(),
        route_prefix=f"/{name}",
        db_schema=name,
        router=APIRouter(),
        check_rules=lambda: None,
        tables_module=f"apps.{name}.tables",
        job_picks=hook,
    )


OPS = project("ops", JobPicks(app="ops", kind="ops_job", search=search, find=find))
PLAIN = project("finance", None)


async def test_a_loaded_projects_jobs_are_offered_and_one_without_the_hook_adds_nothing() -> None:
    session: Any = FakeSession()
    assert await job_picks.search(session, [PLAIN], "north") == []
    found = await job_picks.search(session, [PLAIN, OPS], "north")
    assert found == [Offered(kind="ops_job", id="7", label="Northwind - Level 4 fit-out")]
    assert len(await job_picks.search(session, [OPS], "")) == 2
    assert len(await job_picks.search(session, [OPS], "", limit=1)) == 1  # never more than asked


async def test_a_pick_is_found_by_its_kind_and_id_with_the_label_the_project_gives() -> None:
    session: Any = FakeSession()
    assert await job_picks.find(session, [PLAIN, OPS], "ops_job", "8") == Offered(
        kind="ops_job", id="8", label="Sample Logistics Pty Ltd - Warehouse office"
    )
    assert await job_picks.find(session, [OPS], "ops_job", "99") is None  # no such job
    assert await job_picks.find(session, [PLAIN], "ops_job", "7") is None  # Ops isn't loaded
    assert await job_picks.find(session, [OPS], "other_kind", "7") is None


async def test_a_project_that_fails_is_left_out_and_logged_without_its_words(
    caplog: Any,
) -> None:
    session: Any = FakeSession()
    bad = project("bad", JobPicks(app="bad", kind="bad_job", search=broken, find=find))
    with caplog.at_level("WARNING"):
        found = await job_picks.search(session, [bad, OPS], "north")
    assert [pick.id for pick in found] == ["7"]  # the rest still shows
    assert "example.test" not in caplog.text
    (record,) = [item for item in caplog.records if item.message == "job_picks_failed"]
    assert (record.app, record.error) == ("bad", "RuntimeError")


async def test_a_pick_that_breaks_the_rules_is_dropped() -> None:
    session: Any = FakeSession()

    async def odd(session: Any, q: str, limit: int) -> list[Any]:
        return [
            JobPick(id="", label="No id"),
            JobPick(id="1", label="   "),
            JobPick(id="x" * 65, label="An id too long"),
            {"id": "2", "label": "Not a JobPick"},
            JobPick(id=" 3 ", label="  Northwind \n fit-out  "),
            JobPick(id="4", label="L" * 400),
        ] + [JobPick(id=str(number), label=f"Job {number}") for number in range(10, 60)]

    spec = project("ops", JobPicks(app="ops", kind="ops_job", search=odd, find=find))
    found = await job_picks.search(session, [spec], "", limit=6)
    assert [(pick.id, pick.label) for pick in found] == [
        ("3", "Northwind fit-out"),
        ("4", "L" * 300),
    ]  # only the first 6 it gave are looked at: a project can't flood the list
    assert len(await job_picks.search(session, [spec], "", limit=500)) <= job_picks.PICKS_MAX


def test_a_hook_with_a_kind_that_isnt_a_plain_word_is_not_used() -> None:
    bad = project("ops", JobPicks(app="ops", kind="Ops Job!", search=search, find=find))
    assert job_picks.hooks_of([bad, PLAIN]) == []
    assert [hook.kind for hook in job_picks.hooks_of([OPS])] == ["ops_job"]
