"""A made-up Claude and helpers for the tests of Reporting's AI helpers (PLAN-V35 T5-4 to T5-6).
No request ever leaves the test: every answer is written here."""

import asyncio
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel

from core.claude.client import Reply, claude_holder
from core.claude.pricing import Usage
from core.prefs.models import Setting
from core.searches.models import SearchLog
from tests.core.auth_world import World

type Answer = BaseModel | BaseException | Callable[[str], BaseModel | None] | None


@dataclass
class FakeClaude:
    """Answers each form with what the test gave it (a form, None for an answer off the form, an
    error to raise, or a function of the prompt), and keeps what it was asked."""

    answers: dict[type[BaseModel], Answer] = field(default_factory=dict)
    cost: str = "0.01"
    asked: list[dict[str, Any]] = field(default_factory=list)
    pause: float = 0.0

    def of(self, form: type[BaseModel]) -> list[dict[str, Any]]:
        """The requests for one form."""
        return [request for request in self.asked if request["form"] is form]

    async def ask(self, *, system: str, prompt: str, form: Any, **more: Any) -> Reply[Any]:
        self.asked.append({"system": system, "prompt": prompt, "form": form, **more})
        if self.pause:
            await asyncio.sleep(self.pause)
        answer = self.answers.get(form)
        if callable(answer) and not isinstance(answer, BaseModel):
            answer = answer(prompt)
        if isinstance(answer, BaseException):
            raise answer
        return Reply(
            model=more.get("model") or "claude-sonnet-5-5",
            stop_reason="end_turn",
            parsed=answer,
            text="",
            sources=(),
            queries=(),
            usage=Usage(input_tokens=700, output_tokens=150),
            cost_usd=Decimal(self.cost),
            request_id=f"req_{uuid.uuid4().hex[:8]}",
        )


def use_claude(world: World) -> Iterator[FakeClaude]:
    """A fixture's body: the app's Claude is the made-up one, and no other test's spend is
    remembered."""
    fake = FakeClaude()
    world.app.state.claude_provider = lambda: fake
    claude_holder._daily = None
    yield fake
    claude_holder._daily = None


async def set_settings(world: World, **values: Any) -> None:
    """Saves settings as the Settings page does."""
    async with world.factory() as db:
        for key, value in values.items():
            row = await db.get(Setting, key)
            if row is None:
                db.add(Setting(key=key, value=value))
            else:
                row.value = value
        await db.commit()


async def spend(world: World, step: str, usd: str, at: datetime) -> None:
    """A request in the request log, as if the helper had already spent this today."""
    async with world.factory() as db:
        db.add(
            SearchLog(
                app="dashboards",
                step=step,
                model="claude-sonnet-5-5",
                input_tokens=1,
                output_tokens=1,
                cost_usd=Decimal(usd),
                answer_ok=True,
                created_at=at,
            )
        )
        await db.commit()
