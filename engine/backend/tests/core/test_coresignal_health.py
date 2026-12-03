"""Core Signal's row on Admin's Health tab, and its usage words (PLAN-V30 T1-2, choices 11 and 12).

Fast: no database and no network. The row's words come from made-up facts; the check itself runs
with fake probes and a month's use made up in memory. The route and the database side are in
test_coresignal_calls.py.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import replace
from datetime import UTC, date, datetime
from typing import Any, cast

import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.config import Settings
from core.coresignal.errors import (
    CoreSignalError,
    CoreSignalOutOfCredits,
    CoreSignalTimeout,
    CoreSignalUnavailable,
)
from core.coresignal.usage import CoreSignalUsage, MonthUse, level_of, per_cent, usage_words
from core.health import checks
from core.health.checks import CoreSignalFacts, Probes, coresignal_finding, coresignal_listed
from core.health.run import Finding
from tests.core.coresignal_fake import KEY, FakeCoreSignal, rules_without_coresignal

# Wednesday 2 Dec 2026, 9:00 am in Melbourne (UTC+11).
NOW = datetime(2026, 12, 1, 22, 0, tzinfo=UTC)


def usage(used: int = 660, budget: int = 2000, **changes: Any) -> CoreSignalUsage:
    """A month's use as the call log would give it."""
    base = CoreSignalUsage(
        month="2026-12",
        budget=budget,
        used=used,
        left=max(0, budget - used),
        used_per_cent=per_cent(used, budget),
        level=level_of(used, budget),
        starts_again=date(2027, 1, 1),
        credits_left=1840,
        credits_left_at=NOW,
        last_error=None,
        last_error_at=None,
        words=usage_words(used, budget),
        months=[MonthUse(month="2026-12", calls=0, credits=used, by_purpose=[])],
    )
    return base.model_copy(update=changes)


def facts(
    error: Exception | None = None, *, out_of_credits: bool = False, **changes: Any
) -> CoreSignalFacts:
    return CoreSignalFacts(
        key_set=True,
        listed=True,
        error=error,
        usage=usage(**changes),
        out_of_credits=out_of_credits,
    )


# --- The month's budget -----------------------------------------------------------------------


def test_the_level_is_amber_from_80_per_cent_and_stopped_when_a_read_no_longer_fits() -> None:
    assert level_of(1599, 2000) == "ok"
    assert level_of(1600, 2000) == "amber"  # 80% exactly
    assert level_of(1986, 2000) == "amber"  # one more company read (14) still fits
    assert level_of(1987, 2000) == "stopped"
    assert level_of(2000, 2000) == "stopped"
    assert level_of(0, 0) == "stopped"  # a budget of 0 sends no paid call
    assert (per_cent(1640, 2000), per_cent(1, 3), per_cent(0, 0)) == (82, 33, 100)
    assert usage_words(660, 2000) == "660 used of 2,000 this month."


# --- Off -----------------------------------------------------------------------------------------


def test_off_without_a_key_or_without_a_project_that_lists_it_and_says_which() -> None:
    no_key = coresignal_finding(CoreSignalFacts(False, True, None, None), NOW)
    assert (no_key.state, no_key.sentence) == (
        "off",
        "No Core Signal key is set, so nothing is read from Core Signal.",
    )
    assert no_key.next_step == (
        "Add the Core Signal key to the server's settings and restart the backend."
    )
    not_listed = coresignal_finding(CoreSignalFacts(True, False, None, None), NOW)
    assert (not_listed.state, not_listed.sentence) == (
        "off",
        "The Core Signal key is set, but no project lists Core Signal as a source, so nothing "
        "is read from it.",
    )
    assert "Lead Finder's rules" in (not_listed.next_step or "")
    neither = coresignal_finding(CoreSignalFacts(False, False, None, None), NOW)
    assert neither.state == "off" and "no project lists" in neither.sentence


async def test_the_check_is_off_and_asks_nothing_without_a_key_or_a_listing() -> None:
    asked: list[str] = []

    async def probe(settings: Settings, sessions: async_sessionmaker[AsyncSession]) -> int:
        asked.append("check")
        return 1

    def context(key: str | None, listed: bool) -> checks.Context:
        return checks.Context(
            app=FastAPI(),
            settings=Settings(_env_file=None, coresignal_api_key=key),
            sessions=cast(Any, None),  # the database is never reached
            now=NOW,
            probes=Probes(coresignal_check=probe, coresignal_listed=lambda app: listed),
        )

    assert (await checks.check_coresignal(context(None, True))).state == "off"
    assert (await checks.check_coresignal(context("  ", True))).state == "off"
    assert (await checks.check_coresignal(context(KEY, False))).state == "off"
    assert asked == []


def test_a_project_lists_core_signal_through_its_hook() -> None:
    app = FastAPI()
    assert not coresignal_listed(app)  # no projects at all

    class Spec:
        name = "sample"

        def __init__(self, uses: Any) -> None:
            self.uses_coresignal = uses

    def broken() -> bool:
        raise RuntimeError("the rules can't be read")

    app.state.apps = [Spec(None), Spec(broken), Spec(lambda: False)]
    assert not coresignal_listed(app)  # a broken hook is logged, never a crash
    app.state.apps.append(Spec(lambda: True))
    assert coresignal_listed(app)


def test_the_lead_finder_lists_core_signal_only_when_its_rules_do(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from apps.lead_finder import coresignal_company
    from apps.lead_finder.app import APP
    from apps.lead_finder.coresignal_company import uses_core_signal
    from apps.lead_finder.rules import load_rules

    assert APP.uses_coresignal is uses_core_signal
    assert uses_core_signal() is True  # criteria.yaml lists it since 4 Dec 2026
    off = rules_without_coresignal(load_rules())
    monkeypatch.setattr(coresignal_company, "load_rules", lambda: off)
    assert uses_core_signal() is False


# --- OK -------------------------------------------------------------------------------------------


def test_ok_says_the_credits_left_and_the_months_use() -> None:
    assert coresignal_finding(facts(), NOW) == Finding(
        "ok", "Working. 1,840 credits left. 660 used of 2,000 this month."
    )
    before_any_paid = coresignal_finding(facts(credits_left=None), NOW)
    assert before_any_paid.sentence == "Working. 660 used of 2,000 this month."


def test_ok_also_says_the_months_last_error() -> None:
    found = coresignal_finding(
        facts(last_error="Too many requests to Core Signal", last_error_at=NOW), NOW
    )
    assert found.state == "ok"
    assert found.sentence == (
        "Working. 1,840 credits left. 660 used of 2,000 this month. Last error: Too many "
        "requests to Core Signal, 9:00 am."
    )


# --- Problems -------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("error", "sentence", "next_step"),
    [
        (
            CoreSignalUnavailable("Core Signal refused the key", "Check it.", status=401),
            "The key is wrong.",
            "Make a new key in Core Signal's dashboard",
        ),
        (
            CoreSignalOutOfCredits("Core Signal has no credits left", "Used up.", status=402),
            "Out of credits until the plan's next month or a top-up.",
            "Top up in Core Signal's dashboard",
        ),
        (
            CoreSignalUnavailable("Core Signal said no", "Check the plan.", status=403),
            "The plan can't use this.",
            "Check the plan in Core Signal's dashboard",
        ),
        (
            CoreSignalError("Too many requests to Core Signal", "Slow down.", status=429),
            "Too many requests.",
            "Wait a minute, then check again.",
        ),
        (
            CoreSignalError("Core Signal is busy", "Try again.", status=503),
            "Core Signal is busy.",
            "Check again in a few minutes.",
        ),
        (
            CoreSignalError("Core Signal had a problem", "Error 500.", status=500),
            "Core Signal had a problem (error 500).",
            "Check again in a few minutes.",
        ),
        (
            CoreSignalTimeout("Core Signal took too long", "It didn't answer."),
            "Core Signal didn't answer in time.",
            "Check again in a minute.",
        ),
        (
            CoreSignalUnavailable("Core Signal can't be reached", "Check the connection."),
            "Core Signal can't be reached.",
            "Check this computer's internet connection",
        ),
        (RuntimeError("secret text"), "The check of Core Signal failed.", "backend log"),
    ],
)
def test_each_problem_is_said_in_our_own_words_with_the_months_use(
    error: Exception, sentence: str, next_step: str
) -> None:
    found = coresignal_finding(facts(error), NOW)
    assert found.state == "problem"
    assert found.sentence == f"{sentence} 1,840 credits left. 660 used of 2,000 this month."
    assert next_step in (found.next_step or "")
    assert "secret text" not in found.sentence + (found.next_step or "")


def test_watch_from_80_per_cent_says_when_paid_reads_stop() -> None:
    """Amber on the tab (PLAN-V30): fine now, but look soon. Never a problem."""
    found = coresignal_finding(facts(used=1640), NOW)
    assert found.state == "watch"
    assert found.sentence == (
        "Working. 1,840 credits left. 1,640 used of 2,000 this month: 82% of the month's budget."
    )
    assert found.next_step is not None
    assert found.next_step.startswith("Paid reads stop at 2,000 credits until 1 Jan.")


@pytest.mark.parametrize(
    ("used", "state"),
    [
        (1580, "ok"),  # 79%
        (1599, "ok"),  # 79.95%: under 80% yet
        (1600, "watch"),  # 80% exactly
        (1986, "watch"),  # one more company read (14) still fits
        (1987, "problem"),  # paid reads have stopped for the month
        (2000, "problem"),
    ],
)
def test_ok_under_80_per_cent_watch_from_80_and_a_problem_once_paid_reads_stop(
    used: int, state: str
) -> None:
    assert coresignal_finding(facts(used=used), NOW).state == state


def test_a_failed_check_is_a_problem_whatever_the_months_use() -> None:
    slow = CoreSignalTimeout("Core Signal took too long", "It didn't answer.")
    assert coresignal_finding(facts(slow, used=1640), NOW).state == "problem"


def test_watch_is_a_state_of_its_own_that_no_count_of_problems_takes() -> None:
    """The API's state list has watch, and the tab counts only "problem" (PLAN-V30)."""
    from typing import get_args

    from core.api.health import HealthState, SystemCheckOut
    from core.health.run import State

    assert set(get_args(HealthState)) == set(get_args(State)) == {"ok", "watch", "problem", "off"}
    row = SystemCheckOut(
        id="coresignal",
        name="Core Signal",
        state="watch",
        sentence="Working.",
        next_step=None,
        took_ms=12,
        checked_at=NOW,
    )
    rows = [row, row.model_copy(update={"id": "hubspot", "state": "problem"})]
    assert [item.id for item in rows if item.state == "problem"] == ["hubspot"]


def test_stopped_when_the_month_has_no_room_for_a_company_read() -> None:
    found = coresignal_finding(facts(used=1995), NOW)
    assert found.state == "problem"
    assert found.sentence == (
        "Working, but paid reads wait until 1 Jan: 1,995 of this month's 2,000 credits are "
        "used. 1,840 credits left."
    )
    assert "raise the month's Core Signal budget" in (found.next_step or "")
    zero = coresignal_finding(facts(used=0, budget=0), NOW)
    assert (zero.state, zero.sentence) == (
        "problem",
        "Working, but paid reads are off: the month's budget is 0 credits.",
    )


def test_no_word_on_the_row_is_a_setting_or_a_command() -> None:
    """PLAN-V15's words for errors: the row is read by a person, so no setting's name."""
    from tests.core.test_safe_deploys import FORBIDDEN, SETTING_NAMES

    samples = [
        coresignal_finding(CoreSignalFacts(False, False, None, None), NOW),
        coresignal_finding(CoreSignalFacts(False, True, None, None), NOW),
        coresignal_finding(CoreSignalFacts(True, False, None, None), NOW),
        coresignal_finding(facts(), NOW),
        coresignal_finding(facts(used=1640), NOW),
        coresignal_finding(facts(used=1995), NOW),
        coresignal_finding(facts(used=0, budget=0), NOW),
        *(
            coresignal_finding(facts(CoreSignalError("x", "y", status=status)), NOW)
            for status in (401, 402, 403, 429, 503, 500)
        ),
    ]
    for found in samples:
        words = f"{found.sentence} {found.next_step or ''}"
        assert not FORBIDDEN.search(words), words
        assert not SETTING_NAMES.search(words), words


# --- The check, with fake probes ------------------------------------------------------------------


class _Sessions:
    """Stands in for the sessionmaker: the month's use is made up by a patched `usage_of`."""

    def __call__(self) -> Any:
        @asynccontextmanager
        async def session() -> AsyncIterator[object]:
            yield object()

        return session()


OUT_OF_CREDITS: list[bool] = [False]  # what the patched `out_of_credits` answers


@pytest.fixture
def month_use(monkeypatch: pytest.MonkeyPatch) -> list[CoreSignalUsage]:
    """What the patched `usage_of` answers: the first of this list. `out_of_credits` answers
    `OUT_OF_CREDITS[0]` (False unless a test says)."""
    given = [usage()]
    OUT_OF_CREDITS[0] = False

    async def made_up(session: object, *, budget: int, now: datetime, months: int) -> Any:
        assert (months, now) == (1, NOW)
        return replace_budget(given[0], budget)

    async def said(session: object, month: object) -> bool:
        return OUT_OF_CREDITS[0]

    monkeypatch.setattr(checks, "usage_of", made_up)
    monkeypatch.setattr(checks, "out_of_credits", said)
    return given


def replace_budget(found: CoreSignalUsage, budget: int) -> CoreSignalUsage:
    return found.model_copy(update={"budget": budget, "words": usage_words(found.used, budget)})


def context_with(fake: FakeCoreSignal, *, budget: int = 2000) -> checks.Context:
    async def probe(settings: Settings, sessions: async_sessionmaker[AsyncSession]) -> int:
        return await fake.check()

    return checks.Context(
        app=FastAPI(),
        settings=Settings(
            _env_file=None, coresignal_api_key=KEY, coresignal_monthly_credits=budget
        ),
        sessions=cast(Any, _Sessions()),
        now=NOW,
        probes=Probes(coresignal_check=probe, coresignal_listed=lambda app: True),
    )


async def test_the_check_is_ok_when_the_free_search_answers_and_costs_nothing(
    month_use: list[CoreSignalUsage],
) -> None:
    fake = FakeCoreSignal()
    found = await checks.check_coresignal(context_with(fake))
    assert (found.state, found.sentence) == (
        "ok",
        "Working. 1,840 credits left. 660 used of 2,000 this month.",
    )
    assert [(item.kind, item.purpose) for item in fake.asked] == [("search", "check")]
    assert fake.credits_used == 0  # the free check costs no credits in the fake's count


@pytest.mark.parametrize("status", [401, 402, 403, 429, 503])
async def test_the_check_says_each_problem(month_use: list[CoreSignalUsage], status: int) -> None:
    fake = FakeCoreSignal(failure=CoreSignalError("Core Signal said so", "x", status=status))
    found = await checks.check_coresignal(context_with(fake))
    assert found.state == "problem"
    assert found.sentence.startswith(checks.CORESIGNAL_PROBLEMS[status][0])
    assert fake.credits_used == 0


async def test_the_check_turns_amber_at_80_per_cent_of_the_settings_budget(
    month_use: list[CoreSignalUsage],
) -> None:
    month_use[0] = usage(used=800, budget=1000)
    found = await checks.check_coresignal(context_with(FakeCoreSignal(), budget=1000))
    assert found.state == "watch"  # amber, never a problem (PLAN-V30)
    assert "800 used of 1,000 this month: 80% of the month's budget" in found.sentence


def test_a_paid_reads_402_is_a_problem_though_the_free_check_works() -> None:
    """PLAN-V30's review: the free check is a search, which never says the plan's credits are
    used up. A paid read that got a 402 (or a balance of 0) makes the row a problem until a paid
    read works again."""
    found = coresignal_finding(facts(out_of_credits=True), NOW)
    sentence, next_step = checks.CORESIGNAL_PROBLEMS[402]
    assert (found.state, found.next_step) == ("problem", next_step)
    assert found.sentence == f"{sentence} 1,840 credits left. 660 used of 2,000 this month."


async def test_the_check_reads_whether_a_paid_read_was_refused(
    month_use: list[CoreSignalUsage],
) -> None:
    OUT_OF_CREDITS[0] = True
    fake = FakeCoreSignal()
    found = await checks.check_coresignal(context_with(fake))
    assert found.state == "problem"
    assert found.sentence.startswith(checks.CORESIGNAL_PROBLEMS[402][0])
    assert [(item.kind, item.purpose) for item in fake.asked] == [("search", "check")]


def test_the_rows_place_on_the_tab_is_after_signal_hire() -> None:
    context = checks.Context(
        app=FastAPI(), settings=Settings(_env_file=None), sessions=cast(Any, None), now=NOW
    )
    ids = [check.id for check in checks.all_checks(context)]
    assert ids.index("coresignal") == ids.index("signalhire") + 1
    assert replace(Probes()).coresignal_check is checks.coresignal_check
