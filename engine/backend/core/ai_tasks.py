"""Admin's AI tasks (PLAN-V31 choice 11): one row for each kind of request to Claude, with its
model, effort, Think first and output limit, how long it usually takes and how often it failed.

- **Where the rows come from.** Each project lists its own through `AppSpec.ai_tasks`, like
  `dashboard_facts`, so the core never imports a project. A row names the request log's steps it
  covers (`search:*` is every step that starts with `search:`) and its settings.
- **Its settings are ordinary settings** (core/config.py), changed through PATCH /settings by the
  Platform admin. A row's model and its effort are each a list of settings: its own first, then
  the shared ones a blank one follows (`model_prep`, `claude_effort` ...), so a new setting
  changes nothing until someone sets it. A row's own settings are in no other row's lists
  (`tasks_of` checks), so a change to one task never changes another.
- **Each task reads its own settings** with `ai_task_settings` and passes them to `ask(...)`. A
  cut-off's second try (`after_cut_off`) still changes the effort and the output limit, as before.
- **Think first** shows only for Claude Sonnet 5.5, the one model whose thinking can be turned
  off. Off, a request says `between_tools`, which the API takes only at high effort or below, so
  a settings change that leaves a row with Think first off at extra high or max is refused
  (`think_first_problems`). On another model, Think first left off does nothing.
- **Usual time and failures** come from the request log, the last 30 days (`task_times`).
- **Reset** deletes only the row's own overrides, so the row follows its defaults again.
"""

from collections.abc import Collection, Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING, Final

from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from core.api.errors import Problem
from core.api.models import OutModel
from core.claude.client import (
    BETWEEN_TOOLS_EFFORTS,
    BETWEEN_TOOLS_MODEL,
    Claude,
    Reply,
    Thinking,
    WebTools,
    output_limit,
)
from core.config import (
    EDITABLE_KEYS,
    EFFORT_CHOICES,
    MODEL_CHOICES,
    TASK_LIMIT_MAX,
    TASK_LIMIT_MIN,
    Settings,
)
from core.prefs import service as prefs
from core.searches.service import USUAL_DAYS, StepTimes, task_times

if TYPE_CHECKING:
    from core.apps import AppSpec

# The efforts Claude Sonnet 5.5 takes with Think first off, lowest first.
EFFORTS_WHEN_OFF: Final[tuple[str, ...]] = tuple(
    effort for effort in EFFORT_CHOICES if effort in BETWEEN_TOOLS_EFFORTS
)
NOT_FOUND_TITLE = "No such AI task"
NOT_FOUND_DETAIL = "No AI task has this name. Reload the page to see the tasks there are."


@dataclass(frozen=True)
class AITask:
    """One row of Admin's AI tasks: one kind of request to Claude."""

    app: str  # the project it belongs to, like "companies"
    key: str  # like "deal_review", in the row's address
    name: str  # in words, like "Deal review"
    about: str  # what it does, in one plain sentence
    steps: tuple[str, ...]  # its steps in the request log; "search:*" is every "search:" step
    model: tuple[str, ...]  # its own model setting, then the ones a blank one follows, in order
    effort: tuple[str, ...]  # the same for its effort
    think_first: str  # its Think first setting
    max_tokens: str  # its output limit setting; blank follows the effort

    @property
    def own(self) -> tuple[str, ...]:
        """Its own four settings: the ones its row changes and its Reset deletes."""
        return (self.model[0], self.effort[0], self.think_first, self.max_tokens)

    @property
    def reads(self) -> frozenset[str]:
        """Every setting its four values come from."""
        return frozenset((*self.model, *self.effort, self.think_first, self.max_tokens))


@dataclass(frozen=True)
class AITaskSettings:
    """What one request of a task is sent with."""

    model: str
    effort: str
    # between_tools: Think first is off on Claude Sonnet 5.5. None: Claude thinks as it likes.
    thinking: Thinking | None
    max_tokens: int | None  # None: the effort's own output limit


def _first(settings: Settings, keys: Sequence[str]) -> str:
    """The first of these settings that isn't blank. The last one never is (`tasks_of`)."""
    for key in keys:
        value = getattr(settings, key)
        if value is not None:
            return str(value)
    raise ValueError(f"{keys[-1]} is blank, so the task has no value")


def ai_task_settings(
    settings: Settings, task: AITask, *, model: str | None = None
) -> AITaskSettings:
    """The task's own settings in use now. `model` is for a caller that chose its model already,
    like a run that keeps the models it started with: Think first follows that model."""
    chosen = model or _first(settings, task.model)
    think = bool(getattr(settings, task.think_first))
    return AITaskSettings(
        model=chosen,
        effort=_first(settings, task.effort),
        thinking=None if think or chosen != BETWEEN_TOOLS_MODEL else "between_tools",
        max_tokens=getattr(settings, task.max_tokens),
    )


class TaskClaude:
    """A Claude that sends an AI task's Think first and output limit when the caller names
    neither. For code that passes only a model and an effort, like the Lead Finder's Why now
    (`why.py`, the rules' own file), so the row's settings reach it unchanged."""

    def __init__(self, claude: Claude, task: AITaskSettings) -> None:
        self._claude = claude
        self._task = task

    async def ask[T: BaseModel](
        self,
        *,
        system: str,
        prompt: str,
        form: type[T],
        web: WebTools | None = None,
        model: str | None = None,
        effort: str | None = None,
        max_continues: int | None = None,
        max_tokens: int | None = None,
        thinking: Thinking | None = None,
    ) -> Reply[T]:
        return await self._claude.ask(
            system=system,
            prompt=prompt,
            form=form,
            web=web,
            model=model or self._task.model,
            effort=effort or self._task.effort,
            max_continues=max_continues,
            max_tokens=self._task.max_tokens if max_tokens is None else max_tokens,
            thinking=thinking or self._task.thinking,
        )


# --- The rows ------------------------------------------------------------------------------------


def tasks_of(specs: "Sequence[AppSpec]") -> list[AITask]:
    """Every project's rows, in the order the projects are listed. Raises when a row is wrong (a
    mistake in the code): two rows with one key, a setting that doesn't exist, an own setting
    a person can't change or that another row reads, or a list whose last setting may be blank."""
    tasks = [task for spec in specs for task in spec.ai_tasks]
    names = [task.key for task in tasks]
    if len(names) != len(set(names)):
        raise RuntimeError(f"Two AI tasks share a key: {sorted(names)}")
    for spec in specs:
        for task in spec.ai_tasks:
            if task.app != spec.name:
                raise RuntimeError(f"The AI task {task.key} says it belongs to {task.app}")
    fields = Settings.model_fields
    for task in tasks:
        for key in task.reads:
            if key not in fields:
                raise RuntimeError(f"The AI task {task.key} reads {key}, which isn't a setting")
        for key in task.own:
            if key not in EDITABLE_KEYS:
                raise RuntimeError(f"The AI task {task.key} owns {key}, which can't be changed")
            others = [other.key for other in tasks if other is not task and key in other.reads]
            if others:
                raise RuntimeError(f"{key} is the AI task {task.key}'s own, but {others} read it")
        for chain in (task.model, task.effort):
            if prefs.setting_nullable(chain[-1]):
                raise RuntimeError(f"The AI task {task.key} ends a list with {chain[-1]}")
    return tasks


def think_first_problems(
    settings: Settings, tasks: Sequence[AITask], changed: Collection[str]
) -> list[tuple[str, str]]:
    """What is wrong when a change leaves a row with Think first off at extra high or max effort on
    Claude Sonnet 5.5, which the API refuses: (a changed setting the row reads, the words) for each
    such row the change touches. A row the change doesn't touch isn't checked, so a row that was
    already wrong never blocks another change."""
    found: list[tuple[str, str]] = []
    for task in tasks:
        touched = [key for key in changed if key in task.reads]
        if not touched:
            continue
        model = _first(settings, task.model)
        effort = _first(settings, task.effort)
        think = bool(getattr(settings, task.think_first))
        if think or model != BETWEEN_TOOLS_MODEL or effort in BETWEEN_TOOLS_EFFORTS:
            continue
        words = (
            f"{task.name}: Think first is off, so its effort can be low, medium or high. "
            "Turn Think first on, or pick one of those."
        )
        found += [(key, words) for key in touched]
    return found


def settings_check(specs: "Sequence[AppSpec]") -> prefs.SettingsCheck:
    """The check the Settings routes run on a change, for these projects' rows."""
    tasks = tasks_of(specs)

    def check(settings: Settings, changed: Collection[str]) -> list[tuple[str, str]]:
        return think_first_problems(settings, tasks, changed)

    return check


# --- What the page reads -------------------------------------------------------------------------


class ChoicePart(OutModel):
    """A row's model or its effort."""

    value: str = Field(description="In use now", examples=["claude-sonnet-5-5"])
    default: str = Field(description="What Reset gives back: what a blank one follows")
    setting: str = Field(
        description="The setting to change with PATCH /settings", examples=["model_deal_review"]
    )
    choices: list[str] = Field(
        description=(
            "What it may be set to now. For the effort with Think first off on Claude Sonnet "
            "5.5: low, medium or high only"
        )
    )


class ThinkFirstPart(OutModel):
    value: bool = Field(description="On: Claude thinks before it answers, as much as it likes")
    shown: bool = Field(
        description=(
            "Only for Claude Sonnet 5.5, the one model whose thinking can be turned off. Hidden, a "
            "value left off does nothing"
        )
    )
    setting: str = Field(examples=["think_first_deal_review"])
    efforts_when_off: list[str] = Field(
        description="The efforts allowed while it is off", examples=[["low", "medium", "high"]]
    )


class OutputLimitPart(OutModel):
    value: int = Field(
        description="The most Claude may write in one answer, thinking included", examples=[32000]
    )
    follows_effort: bool = Field(
        description="True while the setting is blank: the limit is the effort's own"
    )
    setting: str = Field(
        description="Send a number to set it, or null to follow the effort again",
        examples=["max_tokens_deal_review"],
    )
    min: int = Field(examples=[TASK_LIMIT_MIN])
    max: int = Field(examples=[TASK_LIMIT_MAX])


class AITaskOut(OutModel):
    """One row of Admin's AI tasks."""

    key: str = Field(examples=["deal_review"])
    name: str = Field(description="In words", examples=["Deal review"])
    about: str = Field(description="What it does, in one sentence")
    group: str = Field(description="The project it belongs to, in words", examples=["Companies"])
    steps: list[str] = Field(
        description="Its steps in the request log. One ending in * is every step that starts so",
        examples=[["deal_review"]],
    )
    model: ChoicePart
    effort: ChoicePart
    think_first: ThinkFirstPart
    output_limit: OutputLimitPart
    usual_ms: int | None = Field(
        description=(
            "How long one request usually takes, in milliseconds: the median of the last 30 days. "
            "Null with fewer than 5 timed requests"
        ),
        examples=[21500],
    )
    requests: int = Field(description="Its requests in the last 30 days")
    failures: int = Field(
        description=(
            "Of those, the answers that didn't fit the form: cut off, refused or off the form. A "
            "request that failed before Claude answered isn't counted"
        )
    )
    overridden: bool = Field(
        description="One of its own settings is changed, so Reset does something"
    )


class AITasksOut(OutModel):
    tasks: list[AITaskOut]
    days: int = Field(
        description="How far back the usual time and the failures look", examples=[30]
    )


def _row(task: AITask, group: str, resolved: prefs.Resolved, times: StepTimes) -> AITaskOut:
    settings, base = resolved.settings, resolved.base
    now = ai_task_settings(settings, task)
    reset = settings.model_copy(update={key: getattr(base, key) for key in task.own})
    before = ai_task_settings(reset, task)
    think = bool(getattr(settings, task.think_first))
    shown = now.model == BETWEEN_TOOLS_MODEL
    limit = getattr(settings, task.max_tokens)
    efforts = list(EFFORTS_WHEN_OFF if shown and not think else EFFORT_CHOICES)
    return AITaskOut(
        key=task.key,
        name=task.name,
        about=task.about,
        group=group,
        steps=list(task.steps),
        model=ChoicePart(
            value=now.model,
            default=before.model,
            setting=task.model[0],
            choices=list(MODEL_CHOICES),
        ),
        effort=ChoicePart(
            value=now.effort, default=before.effort, setting=task.effort[0], choices=efforts
        ),
        think_first=ThinkFirstPart(
            value=think,
            shown=shown,
            setting=task.think_first,
            efforts_when_off=list(EFFORTS_WHEN_OFF),
        ),
        output_limit=OutputLimitPart(
            value=output_limit(now.effort) if limit is None else limit,
            follows_effort=limit is None,
            setting=task.max_tokens,
            min=TASK_LIMIT_MIN,
            max=TASK_LIMIT_MAX,
        ),
        usual_ms=times.usual_ms,
        requests=times.requests,
        failures=times.failures,
        overridden=any(
            key in resolved.used and getattr(settings, key) != getattr(base, key)
            for key in task.own
        ),
    )


async def _rows(
    session: AsyncSession, specs: "Sequence[AppSpec]", tasks: Sequence[AITask]
) -> list[AITaskOut]:
    groups = {spec.name: spec.title for spec in specs}
    resolved = await prefs.resolved_settings(session)
    times = await task_times(session, {task.key: task.steps for task in tasks})
    return [_row(task, groups[task.app], resolved, times[task.key]) for task in tasks]


async def task_rows(session: AsyncSession, specs: "Sequence[AppSpec]") -> AITasksOut:
    """Every row, with its settings in use, its defaults and the last 30 days from the log."""
    return AITasksOut(tasks=await _rows(session, specs, tasks_of(specs)), days=USUAL_DAYS)


async def reset_task(session: AsyncSession, specs: "Sequence[AppSpec]", key: str) -> AITaskOut:
    """Deletes the row's own overrides only, and gives the row as it is then. A row with none is
    fine. Raises Problem 404 for a key no row has."""
    task = next((one for one in tasks_of(specs) if one.key == key), None)
    if task is None:
        raise Problem(404, NOT_FOUND_TITLE, NOT_FOUND_DETAIL, code="ai_task_not_found")
    await prefs.reset_settings(session, task.own)
    [row] = await _rows(session, specs, [task])
    return row
