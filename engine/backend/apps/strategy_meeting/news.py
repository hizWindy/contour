"""AI task 6, news that matters (PLAN-V38 T6-4, choices 16 and 43): for each key project's company,
a lease, a move, hiring, funding or a new leader, each with its page and one line on why it
matters. The grid's "In the news" mark and the panel's In the news read it.

- **Weekly for each company,** searched by the morning job (`morning.py`, each day at 6:30 am):
  a company is searched again once its news is a week old, the oldest first, so the lowest cap of
  all still reaches every company over a week. Two projects at one company share one search.
- **Through the Lead Finder's news search** (`core/news_search.py`, which the Lead Finder fills):
  its searches for one company to start with, and the sites Claude's web tools never read. One
  request a company, with at most 2 web searches and no page reads.
- **Its cap is the lowest of all** (`ai_strategy_news_cap_usd`, US$0.25 a day to start, choice
  43), because web searches cost the most. The gate is asked before each company: once the cap is
  reached the job stops, and the rest wait for the next morning.
- **It sends the company's name, city and website,** so it runs only while HubSpot names may go
  to Claude (`hubspot_names_to_claude_ok`). No person's name, no deal and no call note goes.
- **Never trusted as it is** (`checked_items`): an item counts only when its kind is one of the
  five, its link is a page the web search really returned and isn't a blocked site, its day is in
  the last 30 days, and its words are cut and hold no email address or phone number. Its words
  pass the number check: what happened against its page's title and its day (code never sees the
  page itself, only its title), and why it matters against what happened. At most 3, each page
  once.
- **A page's hidden instructions stay data:** the prompt says so, the company's own words go as
  a JSON line with its angle brackets escaped, and the form has no room for an action. The words
  are shown as words, next to their link. Nothing but the news rows is ever written.

With AI's news off, nothing is searched and the panel and the grid show no news. A failure is
saved on the rows in plain words (the last news found stays), and logged without a name.
"""

import contextlib
import hashlib
import logging
import uuid
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import TYPE_CHECKING, Final, Literal, cast

from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.strategy_meeting import copy_store, project_store, written_store
from apps.strategy_meeting.ai_blocks import json_line
from apps.strategy_meeting.ai_tasks import APP, TASKS
from apps.strategy_meeting.cycle import today_of
from apps.strategy_meeting.schemas import NewsKind, StrategyNewsItemOut, StrategyNewsOut
from apps.strategy_meeting.tables import WrittenAhead
from core import news_search, work
from core.ai_notes import Facts, check_lines, day_words, may_ask, strip_contacts, tidy
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import (
    Claude,
    ClaudeError,
    Reply,
    SecondTry,
    Source,
    WebTools,
    after_cut_off,
)
from core.config import Settings
from core.news_search import NewsSearch
from core.searches.service import log_reply

if TYPE_CHECKING:
    from core.apps import AppSpec

log = logging.getLogger(__name__)

KIND: Final = "news"
STEP: Final = "strategy_news"
TASK: Final = next(task for task in TASKS if task.key == STEP)
PROMPT_FILE: Final = Path(__file__).with_name("news.md")
NEWS_DAYS: Final = 30  # how far back a search looks
REFRESH: Final = timedelta(days=6, hours=12)  # a company's news is searched again after a week
RETRY: Final = timedelta(hours=20)  # a failed search is tried again the next morning
SEARCHES: Final = 2  # web searches a request may use
ITEMS_MOST: Final = 3
WHAT_CHARS: Final = 240
WHY_CHARS: Final = 240
COMPANIES_A_START: Final = 20  # TBC: the cap stops a start long before this
FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."

KIND_LABELS: Final[Mapping[NewsKind, str]] = {
    "lease": "Lease",
    "move": "Move",
    "hiring": "Hiring",
    "funding": "Funding",
    "new_leader": "New leader",
}

# Words saved on a row (Admin's Data tab shows them). The last news found stays on the page.
CAP_REACHED: Final = "News that matters has reached its AI limit for today."
DAILY_LIMIT: Final = "Claude has reached today's limit for all of Contour."
CLAUDE_FAILED: Final = "Claude couldn't search the news this time."
INCOMPLETE: Final = "Claude's answer came back incomplete."
SERVER_FAULT: Final = "Something went wrong on our side while AI was searching."

type ClaudeSource = Callable[[], Claude]
type Found = Literal["lease", "move", "hiring", "funding", "new_leader", "other"]


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # its name and the first 12 characters of the file's SHA-256


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    raw = PROMPT_FILE.read_bytes().replace(b"\r\n", b"\n")
    digest = hashlib.sha256(raw).hexdigest()[:12]
    return Prompt(raw.decode("utf-8").strip(), f"strategy-news-{digest}")


# --- The answer ----------------------------------------------------------------------------------


class NewsFound(BaseModel):
    kind: Found = Field(description="lease, move, hiring, funding, new_leader, or other")
    what: str = Field(description="What happened, in one plain sentence from the page")
    why_it_matters: str = Field(description="One short line on why it could matter")
    happened_on: str = Field(description="The day it happened, else the page's date: YYYY-MM-DD")
    url: str = Field(description="The exact address of the page it rests on")


class NewsAnswer(BaseModel):
    """Claude's form (core.claude.forms): up to 3 items, the newest first."""

    items: list[NewsFound] = Field(description="Up to 3, the newest first. None found: empty")


def page_key(url: str) -> str:
    """A page's address without its #part and last slash, to compare two addresses of it."""
    return url.strip().split("#", 1)[0].rstrip("/")


def _day(text: str) -> date | None:
    try:
        return date.fromisoformat(text.strip()[:10])
    except ValueError:
        return None


def _words(text: str, limit: int) -> str:
    clean = tidy(strip_contacts(text))
    return clean if len(clean) <= limit else f"{clean[: limit - 3].rstrip()}..."


def checked_items(
    answer: NewsAnswer | None,
    pages: Sequence[Source],
    site_of: Callable[[str], str | None],
    today: date,
    *,
    names: Sequence[str] = (),
) -> list[dict[str, str]]:
    """The items that may be saved (see the module text), as the news row keeps them, the newest
    first."""
    if answer is None:
        return []
    titles = {page_key(page.url): page.title or "" for page in pages}
    since = today - timedelta(days=NEWS_DAYS)
    kept: list[dict[str, str]] = []
    seen: set[str] = set()
    for item in answer.items:
        if item.kind not in KIND_LABELS:
            continue
        url = item.url.strip()
        key = page_key(url)
        day = _day(item.happened_on)
        if not url.startswith(("https://", "http://")) or key not in titles or key in seen:
            continue
        if day is None or not since <= day <= today:
            continue
        site = site_of(url)
        what = _words(item.what, WHAT_CHARS)
        if site is None or not what or "{" in what or "}" in what:
            continue
        page = Facts.of(titles[key], days=[day], names=names)
        said = check_lines([what], page, most=1, line_max=WHAT_CHARS)
        if said.empty:
            continue  # a number or a date its page's title doesn't give
        what = said.lines[0]
        facts = Facts.of(what, titles[key], days=[day], names=names)
        why = check_lines([item.why_it_matters], facts, most=1, line_max=WHY_CHARS)
        if why.empty or "{" in why.lines[0] or "}" in why.lines[0]:
            continue
        seen.add(key)
        kept.append(
            {
                "kind": item.kind,
                "what": what,
                "why": why.lines[0],
                "on": day.isoformat(),
                "url": url,
                "site": site,
            }
        )
    kept.sort(key=lambda found: found["on"], reverse=True)
    return kept[:ITEMS_MOST]


# --- Which companies are due ---------------------------------------------------------------------


@dataclass(frozen=True)
class Target:
    """One company to search, and the projects on the list that share it."""

    company: copy_store.Company
    project_ids: tuple[uuid.UUID, ...]
    last: datetime | None  # when its news was last searched. None: never


def _due(row: WrittenAhead | None, now: datetime) -> bool:
    if row is None:
        return True
    if row.error is not None:  # the last search failed: it is tried again the next morning
        return row.updated_at is None or now - row.updated_at >= RETRY
    return row.made_at is None or now - row.made_at >= REFRESH


async def due(session: AsyncSession, now: datetime) -> list[Target]:
    """The companies whose news is due (see the module text): never searched first, then the
    oldest."""
    listed = await project_store.listed(session)
    by_company: dict[str, list[uuid.UUID]] = {}
    for item in listed:
        company_id = item.deal.hubspot_company_id if item.deal is not None else None
        if company_id:
            by_company.setdefault(company_id, []).append(item.project.id)
    companies = await copy_store.companies(session, by_company)
    rows = await written_store.by_projects(
        session, KIND, [project for ids in by_company.values() for project in ids]
    )
    found: list[Target] = []
    for company_id, ids in by_company.items():
        company = companies.get(company_id)
        if company is None or not company.name.strip():
            continue
        if not any(_due(rows.get(project_id), now) for project_id in ids):
            continue
        made = [rows[pid].made_at for pid in ids if pid in rows and rows[pid].made_at is not None]
        last = min((moment for moment in made if moment is not None), default=None)
        found.append(Target(company=company, project_ids=tuple(ids), last=last))
    found.sort(key=lambda target: (target.last is not None, target.last or now))
    return found


# --- The request ---------------------------------------------------------------------------------


def request_text(target: Target, searches: Sequence[str], today: date) -> str:
    """The request: the company as data, the days to search between and searches to start with."""
    company = target.company
    values = {
        "company": _words(company.name, 200),
        "city": _words(company.city, 120) if company.city else "not known",
        "website": _words(company.domain, 200) if company.domain else "not known",
    }
    since = today - timedelta(days=NEWS_DAYS)
    lines = "\n".join(f"- {json_line({'search': search})}" for search in searches)
    return (
        f"<company>\n{json_line(values)}\n</company>\n"
        f"<dates>From {day_words(since)} to {day_words(today)} (today)</dates>\n"
        f"<searches>\n{lines}\n</searches>"
    )


# --- Searching -----------------------------------------------------------------------------------


@dataclass
class Searched:
    """What one start did, in counts: for the log and the tests."""

    companies: int = 0  # due
    asked: int = 0  # companies searched
    kept: int = 0  # items kept
    gate: str = "ok"  # why it stopped early: the gate's code, names, unavailable, claude or error
    cost: Decimal = field(default=Decimal(0))


async def _ask(
    claude: Claude, task: AITaskSettings, text: str, web: WebTools, again: SecondTry | None
) -> Reply[NewsAnswer]:
    with work.waiting_as(STEP):
        return await claude.ask(
            system=prompt().text,
            prompt=text,
            form=NewsAnswer,
            web=web,
            model=task.model,
            effort=again.effort if again is not None else task.effort,
            max_continues=1,
            max_tokens=again.max_tokens if again is not None else task.max_tokens,
            thinking=task.thinking,
        )


async def _asked(
    session: AsyncSession,
    claude: Claude,
    task: AITaskSettings,
    budget: Budget,
    text: str,
    web: WebTools,
    again: SecondTry | None = None,
) -> Reply[NewsAnswer]:
    """One request inside the budget, logged under the task's step."""
    reserved = budget.reserve_request(SEARCHES)
    try:
        reply = await _ask(claude, task, text, web, again)
    except BaseException:
        budget.release(reserved)
        raise
    budget.record(reply, reserved)
    # No subject: the request log never names a company.
    log_reply(session, reply, app=APP, step=STEP, prompt_version=prompt().version)
    await session.commit()
    return reply


async def _save(
    session: AsyncSession,
    target: Target,
    items: list[dict[str, str]] | None,
    *,
    cost: Decimal,
    now: datetime,
    pages: int,
    error: str | None = None,
) -> None:
    """Saves the news on each of the company's projects: the items, or (None) the failure in
    plain words. A failed search leaves the last news found on the page and in the grid: the row
    stays ready with its words, and is searched again the next morning (its news is old)."""
    rows = await written_store.by_projects(session, KIND, target.project_ids)
    share = (cost / len(target.project_ids)).quantize(Decimal("0.000001"))
    for project_id in target.project_ids:
        row = rows.get(project_id)
        if row is None:
            row = WrittenAhead(kind=KIND, subject=str(project_id), project_id=project_id)
            written_store.add(session, row)
            row.cost_usd = Decimal(0)
        row.facts = {"company_id": target.company.hubspot_id, "pages": pages}
        row.cost_usd = (row.cost_usd or Decimal(0)) + share
        row.updated_at = now
        if items is None:
            had_news = row.status == "ready" and isinstance(row.lines, list) and bool(row.lines)
            row.status = "ready" if had_news else "failed"
            row.error = error or SERVER_FAULT
            continue
        row.status, row.error = "ready", None
        row.lines = items
        row.sources = [item["url"] for item in items]
        row.ai_written = bool(items)
        row.made_at = now
    await session.commit()


async def _search_one(
    session: AsyncSession,
    claude: Claude,
    task: AITaskSettings,
    hook: NewsSearch,
    target: Target,
    left_usd: Decimal,
    today: date,
    now: datetime,
) -> int:
    """One company's search, saved on its projects. Raises BudgetSpent and ClaudeError."""
    company = target.company
    plan = news_search.plan_for(hook, company.name, company.city, today)
    if plan is None:
        await _save(session, target, None, cost=Decimal(0), now=now, pages=0, error=SERVER_FAULT)
        return 0
    web = WebTools(
        max_searches=SEARCHES, max_fetches=0, blocked_domains=plan.blocked, place=company.city
    )
    budget = Budget(cap_usd=left_usd, max_searches=SEARCHES * 2)
    text = request_text(target, plan.searches, today)
    reply = await _asked(session, claude, task, budget, text, web)
    if reply.parsed is None:
        # One more try, if the cap allows: a cut-off at low effort, else for the form.
        again = after_cut_off(reply)
        with contextlib.suppress(BudgetSpent):  # the cap is reached: the first answer stands
            reply = await _asked(
                session, claude, task, budget, text if again else text + FORM_MISS, web, again
            )
    if reply.parsed is None:
        await _save(
            session,
            target,
            None,
            cost=budget.spent_usd,
            now=now,
            pages=len(reply.sources),
            error=INCOMPLETE,
        )
        return 0
    items = checked_items(
        reply.parsed,
        reply.sources,
        lambda url: news_search.site_of(hook, url),
        today,
        names=[company.name],
    )
    await _save(session, target, items, cost=budget.spent_usd, now=now, pages=len(reply.sources))
    return len(items)


async def _fail(session: AsyncSession, target: Target, why: str, now: datetime) -> None:
    try:
        await session.rollback()
        await _save(session, target, None, cost=Decimal(0), now=now, pages=0, error=why)
    except Exception:
        log.exception("strategy_news_not_marked")


async def search_all(
    sessions: async_sessionmaker[AsyncSession],
    specs: Sequence["AppSpec"],
    settings: Settings,
    claude: ClaudeSource,
    now: datetime,
) -> Searched:
    """Searches the news of each company that is due (see the module text), one after the
    other, until the cap is reached. Never raises."""
    done = Searched()
    today = today_of(now)
    try:
        async with sessions() as session:
            gate = await may_ask(session, settings, STEP, now=now)
            if not gate.ok:
                done.gate = gate.code
                return done
            if not settings.hubspot_names_to_claude_ok:
                done.gate = "names"
                return done
            hook = news_search.hook_of(specs)
            if hook is None:
                done.gate = "unavailable"
                return done
            targets = await due(session, now)
            await session.commit()  # nothing is held while Claude answers
    except Exception:
        log.exception("strategy_news_failed")
        done.gate = "error"
        return done
    done.companies = len(targets)
    task = ai_task_settings(settings, TASK)
    asker = claude()
    for target in targets[:COMPANIES_A_START]:
        async with sessions() as session:
            try:
                gate = await may_ask(session, settings, STEP, now=now)
                if not gate.ok:  # the cap is reached: the rest wait for the next morning
                    done.gate = gate.code
                    break
                await session.commit()
                done.kept += await _search_one(
                    session, asker, task, hook, target, gate.left_usd, today, now
                )
                done.asked += 1
            except BudgetSpent as error:
                daily = isinstance(error, ClaudeError)
                await _fail(session, target, DAILY_LIMIT if daily else CAP_REACHED, now)
                done.gate = "daily_limit" if daily else "cap"
                break
            except ClaudeError as error:
                log.warning("strategy_news_failed", extra={"kind": type(error).__name__})
                await _fail(session, target, CLAUDE_FAILED, now)
                done.gate = "claude"
                break
            except Exception:
                log.exception("strategy_news_failed")
                await _fail(session, target, SERVER_FAULT, now)
    log.info(
        "strategy_news_done",
        extra={
            "companies": done.companies,
            "asked": done.asked,
            "kept": done.kept,
            "gate": done.gate,
        },
    )
    return done


# --- Reading it ----------------------------------------------------------------------------------


def items_of(row: WrittenAhead | None) -> list[StrategyNewsItemOut]:
    """A row's items as the page shows them. One that doesn't read right is left out."""
    if row is None or not isinstance(row.lines, list):
        return []
    items: list[StrategyNewsItemOut] = []
    for raw in row.lines:
        if not isinstance(raw, dict):
            continue
        kind = raw.get("kind")
        day = _day(str(raw.get("on", "")))
        if kind not in KIND_LABELS or day is None:
            continue
        values = {name: raw.get(name) for name in ("what", "why", "url", "site")}
        if not all(isinstance(value, str) and value for value in values.values()):
            continue
        news_kind = cast(NewsKind, kind)
        items.append(
            StrategyNewsItemOut(
                kind=news_kind,
                kind_label=KIND_LABELS[news_kind],
                what=str(values["what"]),
                why_it_matters=str(values["why"]),
                happened_on=day,
                url=str(values["url"]),
                site=str(values["site"]),
            )
        )
    return items


def news_out(row: WrittenAhead | None) -> StrategyNewsOut | None:
    """The news the page shows, or None when there is none."""
    items = items_of(row)
    if row is None or row.status == "drafting" or not items or row.made_at is None:
        return None
    return StrategyNewsOut(items=items, searched_at=row.made_at, ai_written=row.ai_written)


async def for_projects(
    session: AsyncSession, settings: Settings, project_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, StrategyNewsOut]:
    """The news of these projects, by project: none while AI's news is off."""
    if not settings.ai_strategy_news_enabled:
        return {}
    rows = await written_store.by_projects(session, KIND, project_ids)
    found = {project_id: news_out(row) for project_id, row in rows.items()}
    return {project_id: out for project_id, out in found.items() if out is not None}
