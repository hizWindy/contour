"""The run engine's watchers (PLAN-V29 T3-1, `AppSpec.run_finished`): what other projects do once
any run has ended for good, like Companies filling a research's report with nobody watching.

- each watcher is called once, after the run's last write and after the kind's own `finished`
  hook, for a run that ended done, failed or cancelled;
- a watcher that fails changes nothing: the run stays as written, and the next one still runs;
- `watchers_from_specs` gives each project's hook the app, and the real projects give one: the
  Companies project's.

The handlers are the tiny fakes of `tests/core/runs_fakes.py`. Claude is never called.
"""

import asyncio
import dataclasses
import logging
import uuid
from datetime import UTC, datetime
from typing import Any, cast

import pytest
from fastapi import APIRouter, FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from core.apps import AppSpec, load_apps
from core.config import Settings
from core.runs.manager import watchers_from_specs
from core.runs.schemas import RunOut
from core.runs.types import KindKey, RunKind
from tests.core.conftest import MakeManager
from tests.core.runs_fakes import APP, FakeState, run_row, wait_for_status, wait_until_idle

db = pytest.mark.integration


class Seen:
    """What the hooks saw, in the order they ran."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, str, str]] = []  # (who, run id, the run's status then)

    def hook(self, who: str, *, fail: bool = False) -> Any:
        async def called(run: RunOut, session: AsyncSession, settings: Settings) -> None:
            self.calls.append((who, str(run.id), run.status))
            if fail:
                raise RuntimeError("the watcher broke")

        return called


def with_own_hook(kinds: dict[KindKey, RunKind[Any]], seen: Seen) -> dict[KindKey, RunKind[Any]]:
    """The fake kinds, each with its own `finished` hook, like the Lead Finder's run email."""
    return {
        key: dataclasses.replace(kind, finished=seen.hook("kind")) for key, kind in kinds.items()
    }


@db
@pytest.mark.parametrize(
    ("mode", "params", "status"),
    [("work", {"units": 1}, "done"), ("boom", {}, "failed")],
)
async def test_each_watcher_runs_once_after_the_kinds_own_hook(
    make_manager: MakeManager,
    run_kinds: dict[KindKey, RunKind[Any]],
    mode: str,
    params: dict[str, Any],
    status: str,
) -> None:
    seen = Seen()
    manager = make_manager(
        with_own_hook(run_kinds, seen), watchers=[seen.hook("first"), seen.hook("second")]
    )
    run = await manager.start(APP, mode, params)
    await wait_until_idle(manager)

    assert seen.calls == [
        ("kind", str(run.id), status),
        ("first", str(run.id), status),
        ("second", str(run.id), status),
    ]


@db
async def test_a_cancelled_run_calls_the_watchers_too(
    make_manager: MakeManager, fakes: FakeState, session_factory: Any
) -> None:
    seen = Seen()
    manager = make_manager(watchers=[seen.hook("watcher")])
    run = await manager.start(APP, "block", {})
    await asyncio.wait_for(fakes.entered.wait(), 10)
    await manager.cancel(run.id)
    await wait_for_status(session_factory, run.id, "cancelled")
    await wait_until_idle(manager)
    assert seen.calls == [("watcher", str(run.id), "cancelled")]


@db
async def test_a_watcher_that_fails_changes_nothing_and_the_next_still_runs(
    make_manager: MakeManager, session_factory: Any, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.WARNING, logger="core.runs.manager")
    seen = Seen()
    manager = make_manager(watchers=[seen.hook("broken", fail=True), seen.hook("after")])
    run = await manager.start(APP, "work", {"units": 1})
    await wait_until_idle(manager)

    assert [who for who, _, _ in seen.calls] == ["broken", "after"]
    row = await run_row(session_factory, run.id)
    assert row.status == "done" and row.error is None
    failed = [record for record in caplog.records if record.message == "run_finished_hook_failed"]
    assert len(failed) == 1
    assert "the watcher broke" not in caplog.text  # only the kind of error, never its text


async def test_watchers_from_specs_gives_each_project_its_app() -> None:
    got: list[tuple[Any, str]] = []

    async def hook(app: FastAPI, run: RunOut, session: AsyncSession, settings: Settings) -> None:
        got.append((app, run.status))

    spec = AppSpec(
        name="sample",
        title="Sample",
        route_prefix="/sample",
        db_schema="sample",
        router=APIRouter(),
        check_rules=lambda: None,
        run_finished=hook,
    )
    quiet = dataclasses.replace(spec, name="quiet", run_finished=None)
    app = FastAPI()
    (watch,) = watchers_from_specs(app, [spec, quiet])
    run = RunOut.model_validate(
        {
            "id": uuid.uuid4(),
            "app": "sample",
            "mode": "work",
            "status": "done",
            "params": {},
            "caps": {},
            "rules_version": "",
            "prompt_versions": "",
            "cost_usd": "0",
            "web_searches": 0,
            "claude_requests": 0,
            "counts": {},
            "stop_reason": None,
            "error": None,
            "error_id": None,
            "cancel_requested_at": None,
            "created_at": datetime(2026, 11, 29, tzinfo=UTC),
            "started_at": None,
            "finished_at": None,
        }
    )
    await watch(run, cast(AsyncSession, None), Settings(_env_file=None))
    assert got == [(app, "done")]


def test_the_real_projects_give_one_watcher_the_companies_one() -> None:
    specs = load_apps(["lead_finder", "companies"])
    assert [spec.name for spec in specs if spec.run_finished is not None] == ["companies"]
    assert len(watchers_from_specs(FastAPI(), specs)) == 1
