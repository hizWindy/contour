"""`engine ai-check` (PLAN-V31 choice 13, T1-6): the quality test that picks each AI task's
default. It tries tasks on samples from the local HubSpot copy with five setups, and Al-khair
grades the answers with the setup hidden. The fifth, "Claude Opus 5.5, high", is PLAN-V40's
(choice 14, T2-4), for the deal review.

- **Free part** (`engine ai-check`). Each project's `AppSpec.ai_checks` builds its samples as the
  task builds its requests, 10 for each task (Companies: the deal review and call prep). They are
  saved in `ai-check/`, a folder git ignores, because they hold company names, which stay out of
  git and the Log. It prints how many requests the paid part sends (2 tasks x 5 setups x 10
  samples = 100), each setup's requests, and the most they could cost. It sends nothing.
- **One task alone** (`--task deal_review`, PLAN-V40 T2-4): only that task's samples are built
  and sent, so the deal review can be checked on its own (1 task x 5 setups x 10 samples = 50).
  A task no project has is refused in words that list the ones there are.
- **Paid part** (`engine ai-check --yes`). It builds the samples again and sends each to each
  setup through the normal Claude client, so the daily limit and the request log apply. A request
  is logged under the step `ai_check:<task>`, which no AI task's usual time counts, with no
  subject. Each answer is saved with its time, tokens, cost and whether it was cut off.
- **Grading.** `answers.md` shows each sample's answers as A to E, shuffled for each sample, so the
  setup is hidden. `key.json` says which letter is which setup: open it only after grading.
  `grades.csv` has a row for each answer, to fill with a grade from 1 to 5.
- **Score** (`engine ai-check --score`). Each task's setups with their mean grade, median time,
  cost and cut-offs. It prints no company or person name, so it can go in the Log.
- **Its own setup** (`engine ai-check --own`, PLAN-V41 T3-9): for the AI helpers, which aren't
  compared with each other. Each sample goes once, with the setup the task has in Admin's AI tasks
  now, 5 samples for each helper: 7 helpers are 35 requests, not 350. A person reads the answers
  in `own-answers.md`: there is nothing to hide, so nothing to grade. A helper's switch can be off
  for this. The five setups leave the helpers out, unless `--task` names one. Its files have names
  of their own, so a test that is being graded stays as it is.
"""

import asyncio
import csv
import io
import json
import math
import random
import statistics
from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import asdict, dataclass
from decimal import Decimal
from pathlib import Path
from typing import TYPE_CHECKING, Any, Final

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.ai_tasks import ai_task_settings, tasks_of
from core.claude.client import (
    Claude,
    ClaudeError,
    ClaudeUnavailable,
    Reply,
    Thinking,
    output_limit,
)
from core.claude.daily import DailyLimitReached
from core.claude.pricing import Usage, cost_usd
from core.config import BACKEND_DIR, Settings
from core.searches.service import log_reply

if TYPE_CHECKING:
    from core.apps import AppSpec

SAMPLES: Final = 10  # for each task
OWN_SAMPLES: Final = 5  # for each task with its own setup
AT_ONCE: Final = 5  # requests side by side with a task's own setup, as many as the five setups send
FOLDER: Final = BACKEND_DIR / "ai-check"  # git ignores it (engine/.gitignore)
STEP_PREFIX: Final = "ai_check:"  # the request log's step: "ai_check:deal_review"
NOTE: Final = "ai-check"
# For the most it could cost: English has about 4 characters a token, so 3 counts high.
CHARS_PER_TOKEN: Final = 3
SAMPLES_FILE: Final = "samples.json"
RESULTS_FILE: Final = "results.json"
ANSWERS_FILE: Final = "answers.md"
KEY_FILE: Final = "key.json"
GRADES_FILE: Final = "grades.csv"
OWN_SAMPLES_FILE: Final = "own-samples.json"
OWN_RESULTS_FILE: Final = "own-results.json"
OWN_ANSWERS_FILE: Final = "own-answers.md"
GRADES_HEADER: Final = ("task", "sample", "label", "grade")
LOWEST_GRADE, HIGHEST_GRADE = 1, 5


@dataclass(frozen=True)
class Setup:
    """One way to send a request: a model, an effort and whether it thinks first."""

    key: str  # like "sonnet-low"
    name: str  # in words, for the score
    model: str
    effort: str
    thinking: Thinking | None  # between_tools: Think first off. None: as Claude likes
    max_tokens: int | None = None  # its own output limit. None: the effort's

    @property
    def most_tokens(self) -> int:
        """The most output one request can come back with."""
        return self.max_tokens or output_limit(self.effort)


SETUPS: Final[tuple[Setup, ...]] = (
    Setup(
        "sonnet-low",
        "Claude Sonnet 5.5, low, Think first off",
        "claude-sonnet-5-5",
        "low",
        "between_tools",
    ),
    Setup(
        "sonnet-medium",
        "Claude Sonnet 5.5, medium, Think first off",
        "claude-sonnet-5-5",
        "medium",
        "between_tools",
    ),
    Setup("opus-low", "Claude Opus 5.5, low", "claude-opus-5-5", "low", None),
    Setup("opus-medium", "Claude Opus 5.5, medium", "claude-opus-5-5", "medium", None),
    # PLAN-V40 choice 14: what the deal review may run on, once Al-khair has graded it blind.
    Setup("opus-high", "Claude Opus 5.5, high", "claude-opus-5-5", "high", None),
)
LABELS: Final[tuple[str, ...]] = ("A", "B", "C", "D", "E")  # one for each setup
OWN: Final = "own"  # the key of a task's own setup


@dataclass(frozen=True)
class SampleRequest:
    """One request as a task builds it."""

    subject: str  # like the company's name, for the person who reads: never printed nor logged
    system: str
    prompt: str


type SampleMaker = Callable[[AsyncSession, Settings, int], Awaitable[list[SampleRequest]]]


@dataclass(frozen=True)
class AICheck:
    """One task `engine ai-check` tries, from a project's `AppSpec.ai_checks`."""

    app: str  # its project, for the request log, like "companies"
    task: str  # its row in Admin's AI tasks, like "deal_review"
    name: str  # in words, like "Deal review"
    form: type[BaseModel]  # the answer's form, as the task asks for it
    max_continues: int  # as the task sends it
    samples: SampleMaker  # at most `count` requests, built free from the local copy
    # An AI helper: `--own` tries every one of these, and the five setups only one that is named.
    helper: bool = False


@dataclass(frozen=True)
class Sample:
    task: str
    number: int  # 1, 2 ... within its task
    subject: str
    system: str
    prompt: str

    @property
    def id(self) -> str:
        return f"{self.task}/{self.number}"


@dataclass(frozen=True)
class Result:
    """One sample's answer from one setup."""

    task: str
    number: int
    setup: str  # its key
    ms: int | None  # how long it took
    input_tokens: int
    output_tokens: int
    cost_usd: Decimal
    cut_off: bool  # it hit its output limit
    answer: dict[str, Any] | None  # None: no answer that fits the form
    error: str | None = None  # why no answer came at all, in words


class UnknownTask(Exception):
    """`--task` named a task no project's AI check has. Its text is for the person."""


def checks_of(
    specs: "Sequence[AppSpec]", task: str | None = None, *, own: bool = False
) -> list[AICheck]:
    """The AI checks to run: the AI helpers' with `own` (PLAN-V41 T3-9), the other tasks' without.
    With `task` (PLAN-V40 T2-4) only that one, like "deal_review", whichever it is. Raises
    `UnknownTask`, in plain words, for a task there is none of."""
    checks = [check for spec in specs for check in spec.ai_checks]
    if task is None:
        return [check for check in checks if check.helper is own]
    chosen = [check for check in checks if check.task == task]
    if not chosen:
        known = ", ".join(check.task for check in checks) or "none"
        raise UnknownTask(f"No AI task is called {task!r}. Use one of: {known}.")
    return chosen


def names_of(specs: "Sequence[AppSpec]") -> dict[str, str]:
    """Every task's name in words, for the score."""
    return {check.task: check.name for spec in specs for check in spec.ai_checks}


def own_setups(
    settings: Settings, specs: "Sequence[AppSpec]", checks: Sequence[AICheck]
) -> dict[str, Setup]:
    """Each task's own setup, by the task: what its row in Admin's AI tasks says now."""
    rows = {row.key: row for row in tasks_of(specs)}
    setups: dict[str, Setup] = {}
    for check in checks:
        now = ai_task_settings(settings, rows[check.task])
        setups[check.task] = Setup(
            key=OWN,
            name=f"{now.model}, {now.effort}",
            model=now.model,
            effort=now.effort,
            thinking=now.thinking,
            max_tokens=now.max_tokens,
        )
    return setups


# --- The free part ------------------------------------------------------------------------------


async def build_samples(
    sessions: async_sessionmaker[AsyncSession],
    settings: Settings,
    checks: Sequence[AICheck],
    count: int,
) -> list[Sample]:
    """Each task's samples, at most `count` each. Free: it reads the database only."""
    samples: list[Sample] = []
    async with sessions() as session:
        for check in checks:
            made = await check.samples(session, settings, count)
            samples += [
                Sample(check.task, number, request.subject, request.system, request.prompt)
                for number, request in enumerate(made[:count], start=1)
            ]
        await session.rollback()  # it only read
    return samples


def most_cost(samples: Sequence[Sample], setups: Sequence[Setup] = SETUPS) -> Decimal:
    """The most the paid part could cost: every request at its whole output limit, and all of its
    input written to the cache, the dearest way to send it."""
    total = Decimal(0)
    for sample in samples:
        tokens = math.ceil((len(sample.system) + len(sample.prompt)) / CHARS_PER_TOKEN)
        for setup in setups:
            usage = Usage(cache_write_tokens=tokens, output_tokens=setup.most_tokens)
            total += cost_usd(setup.model, usage)
    return total


def setup_lines(samples: Sequence[Sample], setups: Sequence[Setup] = SETUPS) -> list[str]:
    """One line a setup: its name, the requests it gets and the most they could cost. No company
    or person name, so it can go in the Log."""
    return [
        f"  {setup.name}: {len(samples)} requests, at most US${most_cost(samples, [setup]):.2f}"
        for setup in setups
    ]


def own_lines(
    samples: Sequence[Sample], checks: Sequence[AICheck], setups: Mapping[str, Setup]
) -> list[str]:
    """One line a task: its own setup, its requests and the most they could cost. No company or
    person name, so it can go in the Log."""
    lines: list[str] = []
    for check in checks:
        mine, setup = [one for one in samples if one.task == check.task], setups[check.task]
        most = most_cost(mine, [setup])
        lines.append(
            f"  {check.name} ({setup.name}): {_plural(len(mine), 'request')}, at most US${most:.2f}"
        )
    return lines


def _plural(count: int, word: str) -> str:
    return f"{count} {word}{'' if count == 1 else 's'}"


def _command(task: str | None, option: str, *, own: bool = False) -> str:
    chosen = f"{' --own' if own else ''}{f' --task {task}' if task else ''}"
    return f"engine ai-check{chosen} {option}"


def _counts(samples: Sequence[Sample], checks: Sequence[AICheck]) -> str:
    made = {check.task: 0 for check in checks}
    for sample in samples:
        made[sample.task] = made.get(sample.task, 0) + 1
    return ", ".join(f"{made[check.task]} for {check.name}" for check in checks)


def write_samples(folder: Path, samples: Sequence[Sample], name: str = SAMPLES_FILE) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    rows = [asdict(sample) for sample in samples]
    (folder / name).write_text(json.dumps(rows, indent=2), encoding="utf-8")


async def free(
    folder: Path,
    count: int = SAMPLES,
    *,
    sessions: async_sessionmaker[AsyncSession],
    settings: Settings,
    specs: "Sequence[AppSpec]",
    task: str | None = None,
    own: bool = False,
) -> tuple[str, bool]:
    """Builds the samples and saves them, and says what the paid part would send and cost, each
    setup on its own line. It sends nothing. `task`: only this task's samples. `own`: each task
    with its own setup, a line for each task."""
    try:
        checks = checks_of(specs, task, own=own)
    except UnknownTask as error:
        return f"{error} Nothing was built or sent.", False
    samples = await build_samples(sessions, settings, checks, count)
    if not samples:
        return (
            "No samples: the HubSpot copy has nothing to take them from yet. Copy HubSpot first "
            "(engine hubspot-sync).",
            False,
        )
    if own:
        return await _free_own(
            folder, count, settings=settings, specs=specs, checks=checks, samples=samples, task=task
        )
    await asyncio.to_thread(write_samples, folder, samples)
    requests = len(samples) * len(SETUPS)
    lines = [
        f"Built the samples from the HubSpot copy: {_counts(samples, checks)}.",
        f"Saved in {folder} (git ignores it: the samples hold company names).",
        f"The paid part sends {requests} requests ({_plural(len(checks), 'task')} x "
        f"{len(SETUPS)} setups x up to {count} samples), at most US${most_cost(samples):.2f}. "
        "It counts in the daily limit for all Claude spending.",
        *setup_lines(samples),
        f"Nothing was sent. To send them: {_command(task, '--yes')}",
    ]
    return "\n".join(lines), True


async def _free_own(
    folder: Path,
    count: int,
    *,
    settings: Settings,
    specs: "Sequence[AppSpec]",
    checks: Sequence[AICheck],
    samples: Sequence[Sample],
    task: str | None,
) -> tuple[str, bool]:
    """The free part with each task's own setup."""
    await asyncio.to_thread(write_samples, folder, samples, OWN_SAMPLES_FILE)
    setups = own_setups(settings, specs, checks)
    most = sum((most_cost([one], [setups[one.task]]) for one in samples), Decimal(0))
    lines = [
        f"Built the samples: {_counts(samples, checks)}.",  # some helpers' are made up
        f"Saved in {folder} (git ignores it: the samples hold company names).",
        f"The paid part sends {_plural(len(samples), 'request')} ({_plural(len(checks), 'task')}, "
        f"each with its own setup, x up to {count} samples), at most US${most:.2f}. "
        "It counts in the daily limit for all Claude spending.",
        *own_lines(samples, checks, setups),
        f"Nothing was sent. To send them: {_command(task, '--yes', own=True)}",
    ]
    return "\n".join(lines), True


# --- The paid part ------------------------------------------------------------------------------


def hide_setups(
    samples: Sequence[Sample], setups: Sequence[Setup], rng: random.Random
) -> dict[str, dict[str, str]]:
    """For each sample, which setup each letter stands for, shuffled for each sample:
    {"deal_review/3": {"A": "opus-low", "B": ...}}."""
    key: dict[str, dict[str, str]] = {}
    for sample in samples:
        order = [setup.key for setup in setups]
        rng.shuffle(order)
        key[sample.id] = dict(zip(LABELS, order, strict=True))
    return key


async def _send(
    claude: Claude,
    sessions: async_sessionmaker[AsyncSession],
    check: AICheck,
    sample: Sample,
    setup: Setup,
) -> Result:
    """One request. A refusal or another failure of this one request is a result with an error;
    the daily limit and a Claude that can't be reached stop the run (they are raised)."""
    try:
        reply: Reply[BaseModel] = await claude.ask(
            system=sample.system,
            prompt=sample.prompt,
            form=check.form,
            model=setup.model,
            effort=setup.effort,
            max_continues=check.max_continues,
            max_tokens=setup.max_tokens,
            thinking=setup.thinking,
        )
    except (DailyLimitReached, ClaudeUnavailable):
        raise
    except ClaudeError as error:
        return Result(
            task=sample.task,
            number=sample.number,
            setup=setup.key,
            ms=None,
            input_tokens=0,
            output_tokens=0,
            cost_usd=Decimal(0),
            cut_off=False,
            answer=None,
            error=f"{error.title}. {error.detail}",
        )
    async with sessions() as session:  # its own short session: none waits on Claude
        log_reply(
            session,
            reply,
            app=check.app,
            step=STEP_PREFIX + check.task,
            note=f"{NOTE}, {setup.key}",
        )
        await session.commit()
    parsed = reply.parsed
    return Result(
        task=sample.task,
        number=sample.number,
        setup=setup.key,
        ms=reply.duration_ms,
        input_tokens=reply.usage.input_tokens
        + reply.usage.cache_read_tokens
        + reply.usage.cache_write_tokens,
        output_tokens=reply.usage.output_tokens,
        cost_usd=reply.cost_usd,
        cut_off=reply.stop_reason == "max_tokens",
        answer=parsed.model_dump(mode="json") if parsed is not None else None,
    )


async def send_all(
    claude: Claude,
    sessions: async_sessionmaker[AsyncSession],
    checks: Sequence[AICheck],
    samples: Sequence[Sample],
    setups: Sequence[Setup] = SETUPS,
) -> tuple[list[Result], str | None]:
    """Each sample to each setup: one sample at a time, its setups side by side."""
    groups = [[(sample, setup) for setup in setups] for sample in samples]
    return await _send_groups(claude, sessions, checks, groups)


async def send_own(
    claude: Claude,
    sessions: async_sessionmaker[AsyncSession],
    checks: Sequence[AICheck],
    samples: Sequence[Sample],
    setups: Mapping[str, Setup],
) -> tuple[list[Result], str | None]:
    """Each sample once, with its task's own setup, a few side by side."""
    asks = [(sample, setups[sample.task]) for sample in samples]
    groups = [asks[start : start + AT_ONCE] for start in range(0, len(asks), AT_ONCE)]
    return await _send_groups(claude, sessions, checks, groups)


async def _send_groups(
    claude: Claude,
    sessions: async_sessionmaker[AsyncSession],
    checks: Sequence[AICheck],
    groups: Sequence[Sequence[tuple[Sample, Setup]]],
) -> tuple[list[Result], str | None]:
    """One group after another, each group's requests side by side. Gives the results and why it
    stopped early, or None. Whatever was answered before a stop is kept: it was paid."""
    by_task = {check.task: check for check in checks}
    results: list[Result] = []
    for group in groups:
        done = await asyncio.gather(
            *(
                _send(claude, sessions, by_task[sample.task], sample, setup)
                for sample, setup in group
            ),
            return_exceptions=True,
        )
        stop: BaseException | None = None
        for item in done:
            if isinstance(item, Result):
                results.append(item)
            elif stop is None:
                stop = item
        if isinstance(stop, DailyLimitReached):
            return results, "the daily limit for all Claude spending is reached"
        if isinstance(stop, ClaudeUnavailable):
            return results, f"Claude can't be reached ({stop.title})"
        if stop is not None:
            raise stop
    return results, None


def _answer_text(result: Result | None) -> str:
    if result is None:
        return "Not sent: the run stopped first."
    if result.error is not None:
        return f"No answer: {result.error}"
    if result.answer is None:
        why = "it was cut off" if result.cut_off else "it didn't fit the form"
        return f"No answer: {why}."
    return "```json\n" + json.dumps(result.answer, indent=2, ensure_ascii=False) + "\n```"


def answers_page(
    samples: Sequence[Sample],
    results: Sequence[Result],
    key: dict[str, dict[str, str]],
    checks: Sequence[AICheck],
) -> str:
    """The answers to grade, A to E for each sample, with nothing that tells the setup: no
    model, no time and no cost."""
    names = {check.task: check.name for check in checks}
    found = {(r.task, r.number, r.setup): r for r in results}
    parts = [
        "# The answers to grade",
        "",
        f"Each sample's answers are {LABELS[0]} to {LABELS[-1]}. The setup behind each letter "
        "changes from sample to "
        f"sample, and only {KEY_FILE} says which is which: open it after grading. Write a grade "
        f"from {LOWEST_GRADE} (poor) to {HIGHEST_GRADE} (best) for each answer in {GRADES_FILE}, "
        "then run: engine ai-check --score",
    ]
    for sample in samples:
        parts += ["", f"## {names[sample.task]}, sample {sample.number}: {sample.subject}"]
        for label, setup in key[sample.id].items():
            parts += [
                "",
                f"### {label}",
                "",
                _answer_text(found.get((sample.task, sample.number, setup))),
            ]
    return "\n".join(parts) + "\n"


def own_page(
    samples: Sequence[Sample],
    results: Sequence[Result],
    checks: Sequence[AICheck],
    setups: Mapping[str, Setup],
) -> str:
    """The answers of the tasks' own setups, to read: each with its time and its cost."""
    names = {check.task: check.name for check in checks}
    found = {(r.task, r.number): r for r in results}
    parts = [
        "# The answers to read",
        "",
        "Each sample went to Claude once, with the setup its task has in Admin's AI tasks.",
    ]
    for sample in samples:
        result = found.get((sample.task, sample.number))
        parts += ["", f"## {names[sample.task]}, sample {sample.number}: {sample.subject}", ""]
        if result is not None and result.ms is not None:
            seconds = Decimal(result.ms) / 1000
            setup = setups[sample.task].name
            parts += [f"{setup}: {seconds:.1f} seconds, US${result.cost_usd:.4f}", ""]
        parts.append(_answer_text(result))
    return "\n".join(parts) + "\n"


def grades_sheet(samples: Sequence[Sample]) -> str:
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(GRADES_HEADER)
    for sample in samples:
        for label in LABELS:
            writer.writerow((sample.task, sample.number, label, ""))
    return out.getvalue()


def _result_row(result: Result) -> dict[str, Any]:
    row = asdict(result)
    row["cost_usd"] = str(result.cost_usd)
    return row


def write_results(
    folder: Path,
    samples: Sequence[Sample],
    results: Sequence[Result],
    key: dict[str, dict[str, str]],
    checks: Sequence[AICheck],
) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    rows = [_result_row(result) for result in results]
    (folder / RESULTS_FILE).write_text(json.dumps(rows, indent=2), encoding="utf-8")
    (folder / KEY_FILE).write_text(json.dumps(key, indent=2), encoding="utf-8")
    page = answers_page(samples, results, key, checks)
    (folder / ANSWERS_FILE).write_text(page, encoding="utf-8")
    (folder / GRADES_FILE).write_text(grades_sheet(samples), encoding="utf-8")


async def paid(
    folder: Path,
    count: int = SAMPLES,
    *,
    sessions: async_sessionmaker[AsyncSession],
    settings: Settings,
    specs: "Sequence[AppSpec]",
    claude: Claude,
    rng: random.Random | None = None,
    task: str | None = None,
    own: bool = False,
) -> tuple[str, bool]:
    """Builds the samples again, sends each to each setup, and writes the files to grade.
    `task`: only this task's samples. `own`: each once, with its task's own setup, to read."""
    try:
        checks = checks_of(specs, task, own=own)
    except UnknownTask as error:
        return f"{error} Nothing was sent.", False
    samples = await build_samples(sessions, settings, checks, count)
    if not samples:
        return (
            "No samples: the HubSpot copy has nothing to take them from yet. Nothing was sent.",
            False,
        )
    if own:
        setups = own_setups(settings, specs, checks)
        return await _paid_own(
            folder, sessions=sessions, claude=claude, checks=checks, samples=samples, setups=setups
        )
    await asyncio.to_thread(write_samples, folder, samples)
    key = hide_setups(samples, SETUPS, rng or random.SystemRandom())
    results, stopped = await send_all(claude, sessions, checks, samples)
    await asyncio.to_thread(write_results, folder, samples, results, key, checks)
    lines = [
        f"Sent {len(results)} requests: {_spent(results)}.",
        f"Saved in {folder}. Grade each answer from {LOWEST_GRADE} to {HIGHEST_GRADE} in "
        f"{GRADES_FILE} ({ANSWERS_FILE} shows them, the setup hidden), then run: "
        "engine ai-check --score",
    ]
    if stopped is not None:
        lines.insert(0, f"Stopped early: {stopped}.")
    return "\n".join(lines), stopped is None


def _spent(results: Sequence[Result]) -> str:
    """What these requests cost, and how many were cut off or failed."""
    cost = sum((result.cost_usd for result in results), Decimal(0))
    cut = sum(result.cut_off for result in results)
    failed = sum(result.error is not None for result in results)
    return f"US${cost:.2f}, {cut} cut off, {failed} failed"


def write_own(
    folder: Path,
    samples: Sequence[Sample],
    results: Sequence[Result],
    checks: Sequence[AICheck],
    setups: Mapping[str, Setup],
) -> None:
    write_samples(folder, samples, OWN_SAMPLES_FILE)
    rows = [_result_row(result) for result in results]
    (folder / OWN_RESULTS_FILE).write_text(json.dumps(rows, indent=2), encoding="utf-8")
    page = own_page(samples, results, checks, setups)
    (folder / OWN_ANSWERS_FILE).write_text(page, encoding="utf-8")


async def _paid_own(
    folder: Path,
    *,
    sessions: async_sessionmaker[AsyncSession],
    claude: Claude,
    checks: Sequence[AICheck],
    samples: Sequence[Sample],
    setups: Mapping[str, Setup],
) -> tuple[str, bool]:
    """The paid part with each task's own setup: a line for each task, for the Log and for the
    plan's "What it costs", with no company or person name."""
    results, stopped = await send_own(claude, sessions, checks, samples, setups)
    await asyncio.to_thread(write_own, folder, samples, results, checks, setups)
    lines = [f"Sent {len(results)} requests: {_spent(results)}."]
    for check in checks:
        mine = [result for result in results if result.task == check.task]
        times = [result.ms for result in mine if result.ms is not None]
        median = f", median {Decimal(statistics.median(times)) / 1000:.1f} s" if times else ""
        lines.append(
            f"  {check.name} ({setups[check.task].name}): {_plural(len(mine), 'request')}, "
            f"{_spent(mine)}{median}"
        )
    lines.append(f"Read the answers in {folder / OWN_ANSWERS_FILE}.")
    if stopped is not None:
        lines.insert(0, f"Stopped early: {stopped}.")
    return "\n".join(lines), stopped is None


# --- The score ----------------------------------------------------------------------------------


class GradesUnreadable(Exception):
    """The grades file has a mistake, said in words."""


@dataclass(frozen=True)
class SetupScore:
    """One setup's numbers for one task."""

    setup: Setup
    grade: Decimal | None  # the mean, one decimal place. None: nothing graded
    graded: int
    median_seconds: Decimal | None
    cost_usd: Decimal
    cut_off: int
    failed: int
    requests: int


def read_grades(text: str) -> dict[tuple[str, int, str], int]:
    """The grades filled in: (task, sample, label) -> grade. An empty grade isn't graded yet."""
    grades: dict[tuple[str, int, str], int] = {}
    rows = csv.reader(io.StringIO(text))
    header = next(rows, None)
    if header is None or tuple(cell.strip() for cell in header) != GRADES_HEADER:
        raise GradesUnreadable(f"The first row must be: {','.join(GRADES_HEADER)}")
    for line, row in enumerate(rows, start=2):
        if not row or not any(cell.strip() for cell in row):
            continue
        if len(row) != len(GRADES_HEADER):
            raise GradesUnreadable(f"Row {line} needs {len(GRADES_HEADER)} cells.")
        task, number, label, grade = (cell.strip() for cell in row)
        if not grade:
            continue
        if not grade.isdigit() or not LOWEST_GRADE <= int(grade) <= HIGHEST_GRADE:
            raise GradesUnreadable(
                f"Row {line}: a grade is a whole number from {LOWEST_GRADE} to {HIGHEST_GRADE}, "
                f"not {grade!r}."
            )
        if not number.isdigit() or label not in LABELS:
            raise GradesUnreadable(f"Row {line}: the sample or the letter isn't one of ours.")
        grades[(task, int(number), label)] = int(grade)
    return grades


def score(
    results: Sequence[Result],
    key: dict[str, dict[str, str]],
    grades: dict[tuple[str, int, str], int],
    setups: Sequence[Setup] = SETUPS,
) -> dict[str, list[SetupScore]]:
    """Each task's setups, in the order of `setups`: the mean grade, the median time, what they
    cost, and their cut-offs and failures."""
    graded: dict[tuple[str, str], list[int]] = {}
    for (task, number, label), grade in grades.items():
        behind = key.get(f"{task}/{number}", {}).get(label)  # the setup's key
        if behind is not None:
            graded.setdefault((task, behind), []).append(grade)
    tasks = list(dict.fromkeys(result.task for result in results))
    scores: dict[str, list[SetupScore]] = {}
    for task in tasks:
        rows: list[SetupScore] = []
        for setup in setups:
            mine = [r for r in results if r.task == task and r.setup == setup.key]
            marks = graded.get((task, setup.key), [])
            times = [r.ms for r in mine if r.ms is not None]
            rows.append(
                SetupScore(
                    setup=setup,
                    grade=(
                        (Decimal(sum(marks)) / len(marks)).quantize(Decimal("0.1"))
                        if marks
                        else None
                    ),
                    graded=len(marks),
                    median_seconds=(
                        (Decimal(statistics.median(times)) / 1000).quantize(Decimal("0.1"))
                        if times
                        else None
                    ),
                    cost_usd=sum((r.cost_usd for r in mine), Decimal(0)),
                    cut_off=sum(r.cut_off for r in mine),
                    failed=sum(r.error is not None for r in mine),
                    requests=len(mine),
                )
            )
        scores[task] = rows
    return scores


def score_text(scores: dict[str, list[SetupScore]], names: dict[str, str]) -> str:
    """The score as text for the Log: task and setup names only, never a company or a person."""
    lines: list[str] = []
    for task, rows in scores.items():
        if lines:
            lines.append("")
        lines.append(names.get(task, task))
        lines.append(
            f"  {'Setup':<44}{'Grade':>6}{'Graded':>8}{'Median':>10}{'US$':>9}{'Cut off':>9}"
            f"{'Failed':>8}"
        )
        for row in rows:
            grade = f"{row.grade}" if row.grade is not None else "-"
            median = f"{row.median_seconds} s" if row.median_seconds is not None else "-"
            lines.append(
                f"  {row.setup.name:<44}{grade:>6}{row.graded:>8}{median:>10}"
                f"{row.cost_usd:>9.2f}{row.cut_off:>9}{row.failed:>8}"
            )
    return "\n".join(lines)


def _result_of(row: dict[str, Any]) -> Result:
    return Result(**{**row, "cost_usd": Decimal(str(row["cost_usd"]))})


def score_folder(folder: Path, names: dict[str, str] | None = None) -> tuple[str, bool]:
    """`engine ai-check --score`: reads the folder's results, key and grades."""
    needed = [folder / RESULTS_FILE, folder / KEY_FILE, folder / GRADES_FILE]
    if not all(path.is_file() for path in needed):
        return f"No answers in {folder} yet. Send them first: engine ai-check --yes", False
    results = [_result_of(row) for row in json.loads(needed[0].read_text(encoding="utf-8"))]
    key = json.loads(needed[1].read_text(encoding="utf-8"))
    try:
        grades = read_grades(needed[2].read_text(encoding="utf-8"))
    except GradesUnreadable as error:
        return f"{GRADES_FILE}: {error}", False
    text = score_text(score(results, key, grades), names or {})
    if not grades:
        text += f"\n\nNo grades yet: fill {GRADES_FILE}, then run this again."
    return text, True
