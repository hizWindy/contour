"""One question to Claude from an AI helper that writes ahead and saves (PLAN-V41 T3-6): the
request, one more try, the log and the cost. The helper keeps what is its own: its prompt, its
form, its checks and where the words go.

- **Two tries at most.** An answer that was cut off is asked for again at low effort
  (`core.claude.client.after_cut_off`). One that doesn't fit the form is asked for once more, and
  told so.
- **Each try is logged and paid for** as soon as it is back, in a transaction of its own: the
  request log is what the helper's own cap for the day reads. `paid` puts the cost on the
  helper's row in the same one.
- **No database connection is held** while Claude answers.
- **The caller's gate comes first** (`core/ai_notes.may_ask`), and its `left_usd` is the budget.
  Past it, `BudgetSpent` is raised before a request is sent.
- **What stopped it** is a code (`what_stopped`), and each helper has its own plain words for it.
"""

import hashlib
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from typing import Final

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies.prep import claude_words
from core import work
from core.ai_tasks import AITask, ai_task_settings
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import Claude, ClaudeError, Reply, SecondTry, after_cut_off
from core.config import Settings
from core.searches.service import log_reply

FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # its name, like "weekly-report-", and the first 12 characters of its SHA-256


def read_prompt(file: Path, name: str) -> Prompt:
    """A prompt file's instructions. The version changes with every edit of the file."""
    raw = file.read_bytes().replace(b"\r\n", b"\n")
    return Prompt(raw.decode("utf-8").strip(), name + hashlib.sha256(raw).hexdigest()[:12])


async def ask_twice[Form: BaseModel](
    claude: Claude,
    sessions: async_sessionmaker[AsyncSession],
    settings: Settings,
    *,
    task: AITask,
    prompt: Prompt,
    text: str,
    form: type[Form],
    cap_usd: Decimal,
    row_id: uuid.UUID,
    paid: Callable[[AsyncSession, uuid.UUID, Decimal], Awaitable[None]],
) -> Form | None:
    """Claude's answer in `form`, or None when neither try could be read. `row_id` is the
    helper's own row, which `paid` adds each try's cost to. What stops a request (`ClaudeError`,
    `BudgetSpent`) is the caller's to say in plain words."""
    step, chosen = task.steps[0], ai_task_settings(settings, task)
    budget = Budget(cap_usd=cap_usd, max_searches=0)

    async def ask(words: str, again: SecondTry | None) -> Reply[Form]:
        budget.check()
        with work.waiting_as(f"{step}:{row_id}"):
            reply = await claude.ask(
                system=prompt.text,
                prompt=words,
                form=form,
                model=chosen.model,
                effort=again.effort if again is not None else chosen.effort,
                max_continues=1,
                max_tokens=again.max_tokens if again is not None else chosen.max_tokens,
                thinking=chosen.thinking,
            )
        budget.record(reply)
        async with sessions() as session:
            # No subject: the request log never names a person or a company for a helper.
            log_reply(
                session,
                reply,
                app=task.app,
                step=step,
                job_id=row_id,
                prompt_version=prompt.version,
            )
            await paid(session, row_id, reply.cost_usd)
            await session.commit()
        return reply

    reply = await ask(text, None)
    if reply.parsed is None:
        again = after_cut_off(reply)
        reply = await ask(text if again is not None else text + FORM_MISS, again)
    return reply.parsed


def what_stopped(error: BudgetSpent | ClaudeError) -> str:
    """What stopped a request: `cap` (the helper's own limit for the day), `daily_limit` (all of
    Contour's), or one of the codes of `prep.claude_words`, like `claude_busy`."""
    if isinstance(error, BudgetSpent):
        return "daily_limit" if isinstance(error, ClaudeError) else "cap"
    code, _ = claude_words(error)
    return code
