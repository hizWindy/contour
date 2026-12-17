"""What the tests of Part 6's texts share (PLAN-V38 T6-1, T6-2 and T6-4): Northwind's Research
report, a call with its CFO, and a made-up Claude whose web search returns the pages a test gives.
No request leaves the test. Made-up names only (Northwind, Grace Sample).
"""

import json
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

import pytest
from pydantic import BaseModel

from apps.companies.research.models import ResearchReport
from apps.strategy_meeting.news import NewsAnswer
from core.claude.client import Reply, Source, claude_holder
from core.claude.pricing import Usage
from core.company_leads import CompanyReport, ReportPerson
from core.config import get_settings
from core.hubspot.models import HubSpotCall, HubSpotContact
from core.searches.models import SearchLog
from tests.core.auth_world import World
from tests.strategy_meeting.helpers import add

REPORTED_AT = datetime(2026, 12, 3, 2, 0, tzinfo=UTC)  # 1 pm on Thursday 3 Dec in Melbourne
CALLED_AT = datetime(2026, 12, 14, 2, 0, tzinfo=UTC)  # Monday 14 Dec in Melbourne
CALL_URL = "https://app.hubspot.com/contacts/1/record/0-48/c1"
MODEL = "a-made-up-model"  # what the request log keeps: no real model is ever asked


def a_report() -> CompanyReport:
    return CompanyReport(
        lead_id=uuid.uuid4(),
        company="Northwind",
        hubspot_id="101",
        result="pass",
        result_label="Pass",
        tier="A",
        score=81,
        summary="Northwind is hiring 40 staff in Melbourne this year.",
        researched_at=REPORTED_AT,
        people=[ReportPerson(name="Grace Sample", title="Chief Financial Officer")],
    )


async def reported(world: World) -> uuid.UUID:
    """Northwind's Research report, finished on 3 Dec."""
    row = ResearchReport(
        company_key="hubspot:101",
        company_name="Northwind",
        hubspot_id="101",
        name_key="northwind",
        status="done",
        style="standard",
        report=a_report().model_dump(mode="json"),
        finished_at=REPORTED_AT,
    )
    await add(world, row)
    return row.id


async def called(world: World, note: str = "Their CFO wants one team for the move.") -> None:
    """A call with Northwind's CFO on 14 Dec, in the copy of HubSpot."""
    await add(
        world,
        HubSpotContact(
            hubspot_id="k1", hubspot_company_id="101", name="Grace Sample", job_title="CFO"
        ),
        HubSpotCall(
            hubspot_id="c1",
            hubspot_company_id="101",
            hubspot_contact_id="k1",
            called_at=CALLED_AT,
            outcome="Connected",
            title="Call with Grace Sample",
            note=note,
            hubspot_url=CALL_URL,
        ),
    )


@contextmanager
def env_setting(monkeypatch: pytest.MonkeyPatch, name: str, value: str) -> Iterator[None]:
    """An env-only setting for one test, as engine/.env would have it, like HubSpot's names
    switch or a mapped field."""
    monkeypatch.setenv(name, value)
    get_settings.cache_clear()
    try:
        yield
    finally:
        monkeypatch.delenv(name)
        get_settings.cache_clear()  # so no later test sees it


async def spend(world: World, step: str, usd: str, at: datetime) -> None:
    """A request in the request log, as if the Strategy meeting's AI task spent this today."""
    async with world.factory() as db:
        db.add(
            SearchLog(
                app="strategy_meeting",
                step=step,
                model=MODEL,
                input_tokens=1,
                output_tokens=1,
                cost_usd=Decimal(usd),
                answer_ok=True,
                created_at=at,
            )
        )
        await db.commit()


type NewsReply = tuple[NewsAnswer | BaseException | None, tuple[Source, ...]]


def company_in(prompt: str) -> str:
    """The company a news request is for: its `<company>` line, read as JSON."""
    line = prompt.split("<company>\n", 1)[1].split("\n</company>", 1)[0]
    name: str = json.loads(line)["company"]
    return name


@dataclass
class Searcher:
    """A made-up Claude. A news request gets the answer and the pages the test gave for the
    company it names (no answer and no page for another), as if its web search returned them.
    Every other form gets the answer in `answers`. It keeps what it was asked."""

    news: dict[str, NewsReply] = field(default_factory=dict)
    answers: dict[type[BaseModel], BaseModel] = field(default_factory=dict)
    cost: str = "0.01"
    asked: list[dict[str, Any]] = field(default_factory=list)

    def of(self, form: type[BaseModel]) -> list[dict[str, Any]]:
        """The requests for one form."""
        return [request for request in self.asked if request["form"] is form]

    async def ask(self, *, system: str, prompt: str, form: Any, **more: Any) -> Reply[Any]:
        self.asked.append({"system": system, "prompt": prompt, "form": form, **more})
        parsed: BaseModel | None = self.answers.get(form)
        pages: tuple[Source, ...] = ()
        if form is NewsAnswer:
            answer, pages = self.news.get(company_in(prompt), (None, ()))
            if isinstance(answer, BaseException):
                raise answer
            parsed = answer
        return Reply(
            model=more.get("model") or MODEL,
            stop_reason="end_turn",
            parsed=parsed,
            text="",
            sources=pages,
            queries=(),
            usage=Usage(input_tokens=700, output_tokens=150),
            cost_usd=Decimal(self.cost),
            request_id=f"req_{uuid.uuid4().hex[:8]}",
        )


def use_searcher(world: World) -> Iterator[Searcher]:
    """A fixture's body: the app's Claude is the made-up one, and no other test's spend is
    remembered."""
    fake = Searcher()
    world.app.state.claude_provider = lambda: fake
    claude_holder._daily = None
    yield fake
    claude_holder._daily = None
