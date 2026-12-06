"""The command-line test set saves test leads (PLAN-V34 choice 12), like the website's test set, so
its companies never block a run and Results never shows them. `compare-research`, which researches
the same companies, does too. One company researched by name (`lead-finder research`) is still a
real lead. With the fake Claude, and `FakeEmbedder` for the memory model: nothing is paid."""

from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder import cli
from apps.lead_finder.compare import compare
from apps.lead_finder.research import ResearchRequest
from apps.lead_finder.rules import load_rules
from apps.lead_finder.tables import Lead
from core.config import Settings
from core.memory import embedder as embedder_module
from tests.lead_finder.factories import FakeEmbedder
from tests.lead_finder.samples import FakeClaude

NORTHWIND = ResearchRequest(company="Northwind Advisory", city="Perth")


def test_the_test_set_command_asks_for_test_leads_and_research_for_real_ones(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    asked: list[tuple[int, bool]] = []

    async def record(requests: list[ResearchRequest], *, is_test: bool = False) -> list[Any]:
        asked.append((len(requests), is_test))
        return []

    monkeypatch.setattr(cli, "_research", record)
    monkeypatch.setattr(cli, "migrate", lambda: None)
    assert cli.main(["testset", "--yes"]) == 0
    assert cli.main(["research", "Northwind Advisory", "--city", "Perth"]) == 0
    assert asked == [(10, True), (1, False)]


@pytest.mark.integration
async def test_the_command_line_test_set_saves_test_leads(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    claude = FakeClaude()
    monkeypatch.setattr(cli, "get_claude", lambda: claude)
    monkeypatch.setattr(embedder_module, "get_embedder", FakeEmbedder)
    [card] = await cli._research([NORTHWIND], is_test=True)
    saved = await session.scalar(select(Lead.is_test).where(Lead.id == card.id))
    assert saved is True


@pytest.mark.integration
async def test_compare_research_saves_test_leads(session: AsyncSession) -> None:
    settings = Settings(_env_file=None)
    measured, stopped = await compare(
        session, FakeEmbedder(), FakeClaude(), load_rules(), settings, [NORTHWIND]
    )
    assert stopped is None and [m.kind for m in measured] == ["standard", "deep"]
    saved = (await session.scalars(select(Lead.is_test))).all()
    assert saved and set(saved) == {True}
    assert sum((m.cost_usd for m in measured), Decimal(0)) > 0
