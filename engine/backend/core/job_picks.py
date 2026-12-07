"""The client jobs a project offers to pick from (PLAN-V35 choice 14).

A claim can belong to a client job. Finance's list offers Ops jobs first, then HubSpot companies
from our copy, then "No client (office cost)". Finance never imports Ops: a project that has jobs
hands them over in `AppSpec.job_picks`, and Finance reads every loaded project's through this
module. So when Ops is loaded its jobs show in the list with no change to Finance, and while it
isn't, the list has HubSpot companies only.

A project gives one `JobPicks`:

- `kind`: what its picks are, saved with the claim, like "ops_job".
- `search(session, q, limit)`: at most `limit` picks whose name matches the search word, best
  first. An empty word gives the ones most likely wanted, like the newest open jobs. Never more
  than `limit`.
- `find(session, id)`: one pick by its id, or None. Finance checks a claim's pick with it, and
  saves the label it gives: never a label the browser sent.

A pick is an id as plain text and a label: the claim saves both, with no foreign key, so it keeps
its label when the job is gone. A reader reads its own tables only: no Claude, no HubSpot request.
One that fails is left out with one log line (the project's name and the error's type only), and
the list still opens.
"""

import logging
import re
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING, Final

from sqlalchemy.ext.asyncio import AsyncSession

if TYPE_CHECKING:
    from core.apps import AppSpec

log = logging.getLogger(__name__)

ID_MAX: Final = 64
LABEL_MAX: Final = 300
PICKS_MAX: Final = 25  # the most picks one project gives for one search
_KIND: Final = re.compile(r"[a-z][a-z0-9_]{1,19}")


@dataclass(frozen=True)
class JobPick:
    """One job to pick: its id in its own project, as plain text, and the name the list shows,
    like "Northwind - Level 4 fit-out"."""

    id: str
    label: str


@dataclass(frozen=True)
class JobPicks:
    """The hook (see the module text). `app` is the project that gives these picks."""

    app: str
    kind: str  # saved with the claim, like "ops_job"
    search: Callable[[AsyncSession, str, int], Awaitable[Sequence[JobPick]]]
    find: Callable[[AsyncSession, str], Awaitable[JobPick | None]]


@dataclass(frozen=True)
class Offered:
    """A pick with the kind of the project that offers it."""

    kind: str
    id: str
    label: str


def hooks_of(specs: Sequence["AppSpec"]) -> list[JobPicks]:
    """Every loaded project's hook, in the projects' order. Read with a default, so a project
    that says nothing about jobs adds nothing."""
    found: list[JobPicks] = []
    for spec in specs:
        hook = getattr(spec, "job_picks", None)
        if isinstance(hook, JobPicks) and _KIND.fullmatch(hook.kind):
            found.append(hook)
    return found


def _checked(kind: str, pick: object) -> Offered | None:
    """A pick as Finance may save it, or None for one that breaks the rules."""
    if not isinstance(pick, JobPick):
        return None
    if not isinstance(pick.id, str) or not isinstance(pick.label, str):
        return None
    pick_id, label = pick.id.strip(), " ".join(pick.label.split())
    if not pick_id or not label or len(pick_id) > ID_MAX:
        return None
    return Offered(kind=kind, id=pick_id, label=label[:LABEL_MAX])


async def search(
    session: AsyncSession, specs: Sequence["AppSpec"], q: str, limit: int = PICKS_MAX
) -> list[Offered]:
    """Every loaded project's picks for a search word, at most `limit` a project, in the
    projects' order. A project whose reader fails is left out, and the rest still shows."""
    most = max(1, min(limit, PICKS_MAX))
    found: list[Offered] = []
    for hook in hooks_of(specs):
        try:
            async with session.begin_nested():  # a failed read never spoils the next one
                given = await hook.search(session, q, most)
            picks = [made for pick in list(given)[:most] if (made := _checked(hook.kind, pick))]
        except Exception as error:  # a fault in one project never stops the list
            log.warning("job_picks_failed", extra={"app": hook.app, "error": type(error).__name__})
            continue
        found.extend(picks)
    return found


async def find(
    session: AsyncSession, specs: Sequence["AppSpec"], kind: str, pick_id: str
) -> Offered | None:
    """One pick by its kind and id, from the project that offers that kind, or None: no loaded
    project has the kind, or it has no such job. A reader that fails raises: the caller is saving
    a claim, and must not save a job it couldn't check."""
    for hook in hooks_of(specs):
        if hook.kind == kind:
            return _checked(kind, await hook.find(session, pick_id))
    return None
