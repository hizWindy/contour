"""PLAN-V35 T2-6: the client job list looks nothing up under 2 letters. No database: with a
short word the list answers before it would read anything.

Every name is made up.
"""

from types import SimpleNamespace
from typing import Any, cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance import jobs
from core.apps import AppSpec
from core.job_picks import JobPick, JobPicks

NO_SESSION = cast(AsyncSession, None)  # a short word never reaches the database


def project(asked: list[str]) -> AppSpec:
    """A made-up project that offers a job for any word, and notes each word it is asked."""

    async def search(session: AsyncSession, q: str, limit: int) -> list[JobPick]:
        asked.append(q)
        return [JobPick(id="301", label="Northwind fit-out")]

    async def find(session: AsyncSession, pick_id: str) -> JobPick | None:
        return None

    hook = JobPicks(app="sample", kind="ops_job", search=search, find=find)
    return cast(AppSpec, SimpleNamespace(job_picks=hook))


@pytest.mark.parametrize("word", ["", " ", "n", " n ", "n ", "\tn\n"])
async def test_under_two_letters_no_project_and_no_company_is_asked(word: str) -> None:
    asked: list[str] = []
    found = await jobs.picks(NO_SESSION, [project(asked)], word, 10)
    assert [(pick.kind, pick.label) for pick in found.picks] == [
        ("none", "No client (office cost)")
    ]
    assert found.more is False
    assert asked == []  # the project's own search never ran
    later = await jobs.picks(NO_SESSION, [project(asked)], word, 10, offset=10)
    assert (later.picks, later.more, asked) == ([], False, [])


async def test_two_letters_ask_the_projects_with_the_word_tidied() -> None:
    asked: list[str] = []

    class NoCompanies:
        """Stands in for the database: no HubSpot company matches."""

        async def execute(self, *args: Any, **kwargs: Any) -> Any:
            return SimpleNamespace(all=lambda: [])

        def begin_nested(self) -> Any:
            class Nested:
                async def __aenter__(self) -> None:
                    return None

                async def __aexit__(self, *error: object) -> None:
                    return None

            return Nested()

    found = await jobs.picks(cast(AsyncSession, NoCompanies()), [project(asked)], "  no  rth ", 10)
    assert asked == ["no rth"]
    assert [pick.kind for pick in found.picks] == ["ops_job", "none"]
