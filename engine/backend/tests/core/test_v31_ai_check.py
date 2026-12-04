"""PLAN-V31 T1-6: `engine ai-check`, the quality test. The free part builds the samples from the
HubSpot copy and sends nothing; the paid part needs --yes and sends each sample to each of the
four setups through the normal client, logged; the letters hide the setup; and the score adds up
with no company or person name in it. Claude is always a fake here."""

import json
import random
from collections.abc import Sequence
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any, cast

import pytest
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core import ai_check, cli
from core.ai_check import (
    LABELS,
    SETUPS,
    AICheck,
    GradesUnreadable,
    Result,
    Sample,
    SampleRequest,
    answers_page,
    grades_sheet,
    hide_setups,
    most_cost,
    read_grades,
    score,
    score_folder,
    score_text,
)
from core.apps import AppSpec, load_apps
from core.claude.client import Claude, ClaudeError, Reply, claude_holder
from core.claude.daily import DailyLimitReached
from core.claude.pricing import Usage
from core.config import Settings
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealStage,
)
from core.prefs import service as prefs
from core.searches.models import SearchLog


class Answer(BaseModel):
    summary: str


def sample(task: str, number: int, subject: str = "Northwind") -> Sample:
    return Sample(task, number, subject, "Answer in the form.", f"Deal {number} at {subject}.")


# A word for each setup's answers, so a test can find them without the setup's name.
WORDS = {"sonnet-low": "apple", "sonnet-medium": "pear", "opus-low": "plum", "opus-medium": "fig"}


def result(
    number: int,
    setup: str,
    *,
    ms: int | None = 10_000,
    cost: str = "0.10",
    cut_off: bool = False,
    error: str | None = None,
) -> Result:
    answered = not cut_off and error is None
    return Result(
        task="deal_review",
        number=number,
        setup=setup,
        ms=ms,
        input_tokens=1_000,
        output_tokens=500,
        cost_usd=Decimal(cost),
        cut_off=cut_off,
        answer={"summary": f"Answer {number}: {WORDS[setup]}"} if answered else None,
        error=error,
    )


# --- Fast ----------------------------------------------------------------------------------------


def test_four_setups_sonnet_without_thinking_first_and_opus() -> None:
    assert [(s.model, s.effort, s.thinking) for s in SETUPS] == [
        ("claude-sonnet-5-5", "low", "between_tools"),
        ("claude-sonnet-5-5", "medium", "between_tools"),
        ("claude-opus-5-5", "low", None),
        ("claude-opus-5-5", "medium", None),
    ]
    assert len(LABELS) == len(SETUPS)


def test_the_letters_hide_the_setup_and_change_from_sample_to_sample() -> None:
    samples = [sample("deal_review", number) for number in range(1, 11)]
    key = hide_setups(samples, SETUPS, random.Random(7))
    setups = sorted(setup.key for setup in SETUPS)
    for each in samples:
        assert list(key[each.id]) == list(LABELS)
        assert sorted(key[each.id].values()) == setups
    assert len({tuple(mapping.values()) for mapping in key.values()}) > 1
    results = [result(each.number, setup.key) for each in samples for setup in SETUPS]
    checks = [AICheck("companies", "deal_review", "Deal review", Answer, 1, made_by([]))]
    page = answers_page(samples, results, key, checks)
    for setup in SETUPS:  # nothing on the page tells the setup
        for word in (setup.key, setup.name, setup.model):
            assert word not in page
    assert page.count("### ") == 4 * len(samples)
    # Under each letter is the answer of the setup the key gives it.
    section = page.split("## Deal review, sample 1: Northwind")[1].split("\n## ")[0]
    for label, hidden in key[samples[0].id].items():
        answer = section.split(f"### {label}")[1].split("### ")[0]
        assert f"Answer 1: {WORDS[hidden]}" in answer
    rows = grades_sheet(samples).splitlines()
    assert rows[0] == "task,sample,label,grade"
    assert rows[1:5] == [f"deal_review,1,{label}," for label in LABELS]
    assert len(rows) == 1 + 4 * len(samples)


def test_the_most_it_could_cost_counts_every_request_at_its_whole_output_limit() -> None:
    one = Sample("deal_review", 1, "Northwind", "s" * 300, "p" * 2_700)  # 1,000 tokens at most
    # Sonnet low 0.0025 + 0.16, Sonnet medium 0.0025 + 0.32, Opus low 0.005 + 0.32, Opus medium
    # 0.005 + 0.64: input written to the cache (x1.25), output at the effort's whole limit.
    assert most_cost([one]) == Decimal("1.455")
    plan = [replace(one, number=n) for n in range(1, 21)]  # 2 tasks x 10 samples
    assert Decimal("29") < most_cost(plan) < Decimal("30")  # the plan's "about US$30 at most"


def test_the_score_adds_up_for_each_setup() -> None:
    results = [
        result(1, "sonnet-low", ms=4_000, cost="0.01"),
        result(2, "sonnet-low", ms=6_000, cost="0.02", cut_off=True),
        result(1, "opus-medium", ms=30_000, cost="0.30"),
        result(2, "opus-medium", ms=None, cost="0", error="Claude is busy. Try again."),
        result(1, "sonnet-medium", ms=8_000),
        result(1, "opus-low", ms=20_000),
    ]
    key = {
        "deal_review/1": {"A": "opus-medium", "B": "sonnet-low", "C": "opus-low", "D": "x"},
        "deal_review/2": {"A": "sonnet-low", "B": "opus-medium", "C": "x", "D": "y"},
    }
    grades = {("deal_review", 1, "A"): 5, ("deal_review", 1, "B"): 2, ("deal_review", 2, "A"): 3}
    [rows] = score(results, key, grades).values()
    by = {row.setup.key: row for row in rows}
    low = by["sonnet-low"]
    assert (low.grade, low.graded, low.median_seconds) == (Decimal("2.5"), 2, Decimal("5.0"))
    assert (low.cost_usd, low.cut_off, low.failed, low.requests) == (Decimal("0.03"), 1, 0, 2)
    top = by["opus-medium"]
    assert (top.grade, top.graded, top.median_seconds) == (Decimal("5.0"), 1, Decimal("30.0"))
    assert (top.cost_usd, top.failed, top.requests) == (Decimal("0.30"), 1, 2)
    assert by["opus-low"].grade is None  # C on sample 1 wasn't graded
    text = score_text(score(results, key, grades), {"deal_review": "Deal review"})
    assert text.splitlines()[0] == "Deal review"
    assert "Claude Opus 5.5, medium" in text and "Northwind" not in text


def test_a_grade_must_be_a_whole_number_from_1_to_5() -> None:
    good = "task,sample,label,grade\ndeal_review,1,A,4\ndeal_review,1,B,\n\n"
    assert read_grades(good) == {("deal_review", 1, "A"): 4}
    with pytest.raises(GradesUnreadable, match="Row 2: a grade is a whole number from 1 to 5"):
        read_grades("task,sample,label,grade\ndeal_review,1,A,6\n")
    with pytest.raises(GradesUnreadable, match="The first row must be"):
        read_grades("sample,grade\n1,4\n")
    with pytest.raises(GradesUnreadable, match="isn't one of ours"):
        read_grades("task,sample,label,grade\ndeal_review,1,E,4\n")


def test_the_score_says_to_send_the_answers_first(tmp_path: Path) -> None:
    text, ok = score_folder(tmp_path)
    assert not ok and "Send them first" in text


def test_the_paid_part_runs_only_with_yes(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    asked: list[tuple[Path, int, bool]] = []

    async def send(
        folder: Path, count: int, *, paid: bool, specs: Sequence[AppSpec]
    ) -> tuple[str, bool]:
        asked.append((folder, count, paid))
        return "done", True

    monkeypatch.setattr(cli, "_ai_check_send", send)
    assert cli.main(["ai-check", "--folder", str(tmp_path)]) == 0
    assert cli.main(["ai-check", "--yes", "--samples", "3", "--folder", str(tmp_path)]) == 0
    assert asked == [(tmp_path, 10, False), (tmp_path, 3, True)]
    with pytest.raises(SystemExit):
        cli.main(["ai-check", "--yes", "--score"])
    with pytest.raises(SystemExit):
        cli.main(["ai-check", "--samples", "0"])
    assert cli.main(["ai-check", "--score", "--folder", str(tmp_path)]) == 1  # nothing sent yet
    assert len(asked) == 2  # --score sends nothing
    capsys.readouterr()


# --- With the database ---------------------------------------------------------------------------


def made_by(requests: list[SampleRequest]) -> Any:
    async def make(session: AsyncSession, settings: Settings, count: int) -> list[SampleRequest]:
        return requests[:count]

    return make


class Recorder:
    """A fake Claude: each answer fits unless its setup is told to be cut off or to fail."""

    def __init__(
        self, *, cut: str | None = None, refuse: str | None = None, limit_on: int | None = None
    ) -> None:
        self.asked: list[dict[str, Any]] = []
        self.cut, self.refuse, self.limit_on = cut, refuse, limit_on

    async def ask(self, **options: Any) -> Reply[Any]:
        self.asked.append(options)
        if self.limit_on is not None and f"Deal {self.limit_on}" in options["prompt"]:
            raise DailyLimitReached(
                cap=Decimal("50"), spent=Decimal("50"), held=Decimal(0), needed=Decimal("0.8")
            )
        if options["model"] == "claude-opus-5-5" and options["effort"] == self.refuse:
            raise ClaudeError("Claude refused", "It said no.")
        cut = options["effort"] == self.cut and options["model"] == "claude-sonnet-5-5"
        return Reply(
            model=options["model"],
            stop_reason="max_tokens" if cut else "end_turn",
            parsed=None if cut else Answer(summary=f"{options['model']} {options['effort']}"),
            text="",
            sources=(),
            queries=(),
            usage=Usage(input_tokens=1_000, output_tokens=300),
            cost_usd=Decimal("0.05"),
            effort=options["effort"],
            duration_ms=12_000 if options["model"] == "claude-opus-5-5" else 3_000,
        )


def fake_spec(requests: list[SampleRequest]) -> AppSpec:
    companies = load_apps(["companies"])[0]
    check = AICheck("companies", "deal_review", "Deal review", Answer, 1, made_by(requests))
    return replace(companies, ai_checks=(check,))


REQUESTS = [SampleRequest("Northwind", "Answer in the form.", f"Deal {n}.") for n in (1, 2)]


@pytest.mark.integration
async def test_the_paid_part_sends_each_sample_to_each_setup_logged_and_ready_to_grade(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession, tmp_path: Path
) -> None:
    claude = Recorder(cut="low", refuse="medium")
    text, ok = await ai_check.paid(
        tmp_path,
        2,
        sessions=session_factory,
        settings=Settings(),
        specs=[fake_spec(REQUESTS)],
        claude=cast(Claude, claude),
        rng=random.Random(3),
    )
    assert ok, text
    assert len(claude.asked) == 2 * 4
    sent = {(o["model"], o["effort"], o["thinking"], o["max_continues"]) for o in claude.asked}
    assert sent == {
        ("claude-sonnet-5-5", "low", "between_tools", 1),
        ("claude-sonnet-5-5", "medium", "between_tools", 1),
        ("claude-opus-5-5", "low", None, 1),
        ("claude-opus-5-5", "medium", None, 1),
    }
    assert text.startswith("Sent 8 requests: US$0.30, 2 cut off, 2 failed.")
    logged = list(await session.scalars(select(SearchLog).order_by(SearchLog.note)))
    assert len(logged) == 6  # the two refusals were never answered, so never logged
    assert {(row.app, row.step, row.subject) for row in logged} == {
        ("companies", "ai_check:deal_review", None)
    }
    assert {row.note for row in logged} == {
        "ai-check, sonnet-low",
        "ai-check, sonnet-medium",
        "ai-check, opus-low",
    }
    results = json.loads((tmp_path / "results.json").read_text(encoding="utf-8"))
    assert len(results) == 8
    one = next(r for r in results if r["setup"] == "opus-low" and r["number"] == 1)
    assert (one["ms"], one["cost_usd"], one["cut_off"]) == (12_000, "0.05", False)
    assert one["answer"] == {"summary": "claude-opus-5-5 low"}
    key = json.loads((tmp_path / "key.json").read_text(encoding="utf-8"))
    assert set(key) == {"deal_review/1", "deal_review/2"}
    page = (tmp_path / "answers.md").read_text(encoding="utf-8")
    assert "No answer: it was cut off." in page and "No answer: Claude refused. It said no." in page

    # Grade every answer A 5 and the rest 1: the setup behind each A gets 5.
    sheet = (tmp_path / "grades.csv").read_text(encoding="utf-8").splitlines()
    filled = [sheet[0]] + [row + ("5" if row.split(",")[2] == "A" else "1") for row in sheet[1:]]
    (tmp_path / "grades.csv").write_text("\n".join(filled) + "\n", encoding="utf-8")
    scored, ok = score_folder(tmp_path, {"deal_review": "Deal review"})
    assert ok and "Northwind" not in scored
    assert scored.splitlines()[0] == "Deal review"
    for setup in SETUPS:
        line = next(row for row in scored.splitlines() if setup.name in row)
        grade = line[2 + 44 : 2 + 44 + 6].strip()  # after the name, in its 44 characters
        as_a = sum(key[f"deal_review/{n}"]["A"] == setup.key for n in (1, 2))
        assert grade == {0: "1.0", 1: "3.0", 2: "5.0"}[as_a]


@pytest.mark.integration
async def test_the_paid_part_stops_at_the_daily_limit_and_keeps_what_it_paid_for(
    session_factory: async_sessionmaker[AsyncSession], tmp_path: Path
) -> None:
    claude = Recorder(limit_on=2)
    text, ok = await ai_check.paid(
        tmp_path,
        2,
        sessions=session_factory,
        settings=Settings(),
        specs=[fake_spec(REQUESTS)],
        claude=cast(Claude, claude),
        rng=random.Random(3),
    )
    assert not ok
    assert text.startswith(
        "Stopped early: the daily limit for all Claude spending is reached.\nSent 4 requests"
    )
    assert "Not sent: the run stopped first." in (tmp_path / "answers.md").read_text("utf-8")


async def copy_of_hubspot(session: AsyncSession) -> None:
    """Two open deals and a closed one, and a company with a call to Jo Sample."""
    now = datetime.now(UTC)
    session.add_all(
        [
            HubSpotCompany(hubspot_id="101", name="Northwind", city="Perth", source="api"),
            HubSpotCompany(hubspot_id="102", name="Sample Logistics Pty Ltd", source="api"),
            HubSpotDealStage(
                pipeline_id="default",
                stage_id="open",
                pipeline="Sales",
                label="Qualified Deal",
                closed=False,
            ),
            HubSpotDealStage(
                pipeline_id="default", stage_id="won", pipeline="Sales", label="Won", closed=True
            ),
            HubSpotContact(
                hubspot_id="201", hubspot_company_id="101", name="Jo Sample", job_title="CFO"
            ),
        ]
    )
    await session.flush()
    deals = [("501", "101", "open", 1), ("502", "102", "open", 2), ("503", "101", "won", 3)]
    session.add_all(
        HubSpotDeal(
            hubspot_deal_id=deal_id,
            hubspot_company_id=company,
            name=f"Deal {deal_id}",
            stage="Qualified Deal" if stage == "open" else "Won",
            pipeline_id="default",
            stage_id=stage,
            hubspot_updated_at=now - timedelta(days=days),
            source="api",
        )
        for deal_id, company, stage, days in deals
    )
    session.add(
        HubSpotCall(
            hubspot_id="301",
            hubspot_company_id="101",
            hubspot_contact_id="201",
            called_at=now - timedelta(days=2),
            outcome="Connected",
        )
    )
    await session.commit()


@pytest.mark.integration
async def test_the_free_part_builds_samples_from_the_copy_and_sends_nothing(
    session: AsyncSession, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    await copy_of_hubspot(session)

    def no_claude() -> Any:
        raise AssertionError("the free part asked for Claude")

    monkeypatch.setattr(claude_holder, "get", no_claude)
    # HubSpot names may not go to Claude, whatever engine/.env holds
    server = Settings(_env_file=None, hubspot_names_to_claude_ok=False)
    monkeypatch.setattr(prefs, "get_settings", lambda: server)
    text, ok = await cli._ai_check_send(tmp_path, 10, paid=False, specs=load_apps(["companies"]))
    assert ok, text
    assert "2 for Deal review, 2 for Call prep (script)" in text
    assert "The paid part sends 16 requests (2 tasks x 4 setups x up to 10 samples)" in text
    assert "Nothing was sent." in text and "Northwind" not in text
    samples = json.loads((tmp_path / "samples.json").read_text(encoding="utf-8"))
    deals = [row for row in samples if row["task"] == "deal_review"]
    assert [(row["number"], row["subject"]) for row in deals] == [
        (1, "Northwind"),  # deal 501, changed last; 503 is closed
        (2, "Sample Logistics Pty Ltd"),
    ]
    preps = [row for row in samples if row["task"] == "prep_script"]
    assert [row["subject"] for row in preps] == ["Northwind", "Sample Logistics Pty Ltd"]
    assert "Do not search the web." in preps[0]["prompt"]
    # HubSpot names may not go to Claude here, so the prompts hide them, as the tasks do.
    for row in samples:
        assert "Northwind" not in row["prompt"] and "Jo Sample" not in row["prompt"]
    assert (await session.scalars(select(SearchLog))).all() == []
