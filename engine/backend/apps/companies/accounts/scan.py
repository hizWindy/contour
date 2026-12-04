"""My accounts' monthly scan (PLAN-V29 choices 23 to 26 and 28).

- **Who** (choice 23): each HubSpot owner linked to an active Contour account with the Research
  tick (the tick is TBC), once, however many accounts link to it. An account without a HubSpot
  user owns no HubSpot companies, so it gets nothing.
- **The free pass** (choice 24, no Claude request): every HubSpot company the owner has in our
  copy, ranked from our own data (`rank.py`): the property tools' lease ends 1 to 3 years away
  (only for an owner who may see the Lead Finder's companies, as on the Assistant's research
  card), a fresh research report's checked signs, this month's saved news, Core Signal's newest
  saved numbers when they meet the rules' growth marks (PLAN-V30 T1-3: read free from our
  snapshots, by the company's website or HubSpot id; the marks come from the project that has
  them, `AppSpec.growth_marks`), the big moves Core Signal saw in the last 31 days (PLAN-V30 T2-3:
  the monthly tracking's and the change alerts', read free from `core.coresignal_changes`, by the
  company's HubSpot id or website; each is "Jump on this now"), and the last activity. The picks
  are saved at once, so there is a list even if the news pass is cut short.
- **The news pass** (choice 25): the best `account_news_per_owner` of each owner after the free
  pass, in turns (each owner's best, then each owner's second ...), each company once a month.
  One request each (`news.py`), one at a time, in the Jobs lane. It runs only while HubSpot names
  may go to Claude, and says so when it doesn't. It stops at the month's cap
  (`account_scan_cap_usd`, Melbourne months: a check starts only while US$0.20 is left, TBC), at
  the daily limit, or when Claude can't be reached. A Claude error on one company leaves it
  unchecked for the next start. Each check is saved as it ends, with its cost in the search log,
  so a second start never pays twice for a company.
- **The pick** (choice 26): each owner's companies are ranked again with the news, and the best
  `account_picks_per_owner` with a change are saved, each with its reasons and links.
- **One at a time:** the scanner keeps one task. When the backend stops, the scan is marked
  stopped, and its next start carries on.

Log lines hold ids, counts and kinds only.
"""

import asyncio
import logging
import uuid
from collections.abc import Callable, Collection, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any, Final

from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies.accounts import news, rank, store, words
from apps.companies.accounts.models import AccountScan
from apps.companies.accounts.store import Lease, Owned, Owner, PickRow
from apps.companies.ai_tasks import ACCOUNT_NEWS
from apps.companies.notes import MELBOURNE
from apps.companies.research import store as research_store
from apps.companies.research.keys import domain_of
from apps.companies.research.models import ResearchReport
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.claude.client import Claude, ClaudeError, ClaudeUnavailable, Reply, get_claude
from core.claude.daily import DailyLimitReached
from core.company_leads import CompanyReport
from core.config import Settings
from core.coresignal.changes import MovesFound, moves_for_companies
from core.coresignal.growth import (
    GrowthMarks,
    GrowthSnapshot,
    growth_words,
    meets_marks,
    newest_for_companies,
    same_company,
)
from core.coresignal.moves import MOVE_DAYS
from core.hubspot.matching import clean_name
from core.schedules.jobs import JobSkipped
from core.searches.service import log_reply
from core.sources.types import SOURCE_NAMES

log = logging.getLogger(__name__)

APP: Final = "companies"
NOTE: Final = "account scan"  # in the search log
HOLD_USD: Final = Decimal("0.20")  # a check starts only while this much of the cap is left (TBC)
REPORT_SIGNS: Final = 3  # a fresh report's best signs that count
# A done scan whose news checks ended so is done for the month: a start on time skips it. One
# stopped at the daily limit, or without Claude, carries on at the next start on time.
FINAL_NEWS: Final = frozenset({"checked", "names_off", "cap"})
TOOL_NAMES: Final[dict[str, str]] = {str(tool): name for tool, name in SOURCE_NAMES.items()}

type ClaudeSource = Callable[[], Claude]
type MarksSource = Callable[[], GrowthMarks | None]


def no_marks() -> GrowthMarks | None:
    """No project gives growth marks: saved growth numbers are no reason."""
    return None


@dataclass(frozen=True)
class Month:
    first: date  # the month's first day, Melbourne
    start: datetime  # [start, end) in UTC
    end: datetime


def month_of(now: datetime) -> Month:
    """This Melbourne calendar month."""
    local = now.astimezone(MELBOURNE)
    first = local.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    following = (first + timedelta(days=32)).replace(day=1)
    return Month(first.date(), first.astimezone(UTC), following.astimezone(UTC))


def next_month(first: date) -> date:
    return (first + timedelta(days=32)).replace(day=1)


def is_final(scan: AccountScan) -> bool:
    """The month's scan is done for good: a start on time skips the month. One whose news checks
    stopped at the daily limit or without Claude, or left a company's news unknown, carries on at
    the next start on time."""
    return scan.status == "done" and scan.news in FINAL_NEWS and scan.news_unknown == 0


def first_monday(first: date) -> date:
    """The month's first Monday."""
    return first + timedelta(days=(7 - first.weekday()) % 7)


# --- The free pass -------------------------------------------------------------------------------


def _soonest_lease(leases: Sequence[Lease], company: Owned) -> Lease | None:
    """The soonest lease end of the company: in its city, or with no city (a city of its own is
    another branch, maybe another company), as `records_for` reads them."""
    key = clean_name(company.name)
    city = (company.city or "").casefold()
    found = [
        lease
        for lease in leases
        if lease.company_key == key
        and (not city or lease.city is None or lease.city.casefold() == city)
    ]
    return min(found, key=lambda lease: lease.lease_end, default=None)


def _report_reasons(report: ResearchReport | None) -> list[rank.Reason]:
    """A fresh report's best checked signs, each with its own link, else the report's page."""
    if report is None or report.report is None:
        return []
    try:
        body = CompanyReport.model_validate(report.report)
    except ValidationError:
        log.warning("account_scan_bad_report", extra={"report_id": str(report.id)})
        return []
    reasons: list[rank.Reason] = []
    for sign in [sign for sign in body.signs if sign.checked][:REPORT_SIGNS]:
        reason = rank.sign_reason(
            sign.what_happened,
            strength=sign.strength,
            day_text=sign.date,
            url=sign.source_url or f"/research/{report.id}",
        )
        if reason is not None:
            reasons.append(reason)
    return reasons


def growth_reason_of(
    company: Owned, snapshot: GrowthSnapshot | None, marks: GrowthMarks | None, today: date
) -> rank.Reason | None:
    """Core Signal's newest saved numbers as a reason, when they meet the marks (PLAN-V30 T1-3).
    A record of another company (found by a website our copy has wrong) is no reason."""
    if snapshot is None or marks is None:
        return None
    record = snapshot.record
    if record.name and not same_company(company.name, record.name):
        return None
    now, before, jobs = record.headcount_now, record.headcount_year_ago, record.open_jobs
    if not meets_marks(now, before, jobs, marks):
        return None
    read_on = snapshot.read_at.astimezone(MELBOURNE).date()
    return rank.growth_reason(growth_words(now, before, jobs, marks), read_on=read_on, today=today)


def move_reasons(found: Sequence[MovesFound], today: date) -> list[rank.Reason]:
    """Each big move Core Signal saw at the company in the last 31 days, as a "Jump on this now"
    reason (PLAN-V30 T2-3), each move once."""
    reasons: list[rank.Reason] = []
    seen: set[str] = set()
    for item in found:
        found_on = item.found_at.astimezone(MELBOURNE).date()
        for move in item.moves:
            reason = rank.move_reason(move, found_on=found_on, today=today)
            if reason is not None and reason.text not in seen:
                seen.add(reason.text)
                reasons.append(reason)
    return reasons


def candidate_of(
    company: Owned,
    *,
    leases: Sequence[Lease],
    report: ResearchReport | None,
    news_items: Sequence[Mapping[str, Any]],
    today: date,
    growth: rank.Reason | None = None,
    moves: Sequence[rank.Reason] = (),
) -> rank.Candidate:
    reasons: list[rank.Reason] = []
    lease = _soonest_lease(leases, company)
    if lease is not None:
        found = rank.lease_reason(
            lease.lease_end,
            source=TOOL_NAMES.get(lease.source, "A property tool"),
            url=lease.url,
            day=lease.day,
            today=today,
        )
        if found is not None:
            reasons.append(found)
    reasons += _report_reasons(report)
    reasons += [
        reason for item in news_items if (reason := rank.news_reason(item, today)) is not None
    ]
    if growth is not None:
        reasons.append(growth)
    reasons += moves
    return rank.Candidate(
        hubspot_id=company.hubspot_id,
        name=company.name,
        staff=company.staff,
        last_activity=company.last_activity,
        reasons=tuple(reasons),
    )


@dataclass(frozen=True)
class OwnerList:
    owner: Owner
    ranked: list[rank.Ranked]
    companies: dict[str, Owned]


async def free_pass(
    session: AsyncSession,
    owner: Owner,
    *,
    month: Month,
    today: date,
    now: datetime,
    settings: Settings,
    marks: GrowthMarks | None = None,
) -> OwnerList:
    """Every company of the owner, ranked from our own data, this month's saved news, Core
    Signal's big moves of the last 31 days and, with `marks`, its newest saved numbers (all read
    free: Core Signal is never asked)."""
    owned = await store.owned_companies(session, owner.owner_id)
    by_id = {company.hubspot_id: company for company in owned}
    leases: list[Lease] = []
    if owner.property_ok:
        keys = {key for company in owned if (key := clean_name(company.name))}
        leases = await store.lease_ends(session, keys, rank.lease_window(today))
    since = now - timedelta(days=settings.research_reuse_days)
    reports = await research_store.fresh_for_hubspot(session, by_id, since)
    saved = await store.news_of(session, month.first, by_id)
    snapshots: dict[str, GrowthSnapshot] = {}
    pairs = [(company.hubspot_id, domain_of(company.domain)) for company in owned]
    if marks is not None and owned:
        snapshots = await newest_for_companies(session, pairs)
    moves = await moves_for_companies(session, pairs, now - timedelta(days=MOVE_DAYS))
    candidates = [
        candidate_of(
            company,
            leases=leases,
            report=reports.get(company.hubspot_id),
            news_items=saved.get(company.hubspot_id, []),
            today=today,
            growth=growth_reason_of(company, snapshots.get(company.hubspot_id), marks, today),
            moves=move_reasons(moves.get(company.hubspot_id, []), today),
        )
        for company in owned
    ]
    return OwnerList(owner, rank.rank(candidates, today), by_id)


def pick_rows(owner_list: OwnerList, how_many: int) -> list[PickRow]:
    return [
        PickRow(
            hubspot_id=item.candidate.hubspot_id,
            company_name=item.candidate.name,
            rank=place,
            score=item.score,
            jump=item.jump,
            reasons=[reason.as_json() for reason in item.reasons],
        )
        for place, item in enumerate(rank.pick(owner_list.ranked, how_many), start=1)
    ]


# --- The scanner ---------------------------------------------------------------------------------


@dataclass
class Progress:
    planned: int = 0
    checked: int = 0
    spent: Decimal = Decimal(0)


class AccountScanner:
    """Runs the month's scan in the background, one at a time (see the module text). The app
    keeps one (`app.state.account_scanner`); a test puts its own, with a fake Claude."""

    def __init__(
        self,
        *,
        sessions: async_sessionmaker[AsyncSession],
        claude: ClaudeSource = get_claude,
        lead_projects: Collection[str] = (),
        growth_marks: MarksSource = no_marks,
    ) -> None:
        self.sessions = sessions
        self.claude = claude
        self.lead_projects = frozenset(lead_projects)
        self.growth_marks = growth_marks  # PLAN-V30 T1-3: when saved growth numbers count
        self._task: asyncio.Task[None] | None = None
        # One start at a time: the check and the task's start never interleave (PLAN-V29 T4-4).
        self._starting = asyncio.Lock()

    def running(self) -> bool:
        return self._task is not None and not self._task.done()

    async def begin(self, settings: Settings, now: datetime, *, on_time: bool) -> str:
        """Marks the month's scan running and starts it in the background; its ref for the
        Schedules page. `JobSkipped` while one runs here, and for a start on time in a month
        whose scan is done for good (`is_final`); "Run now" starts it again. Two starts at once
        (Run now in two tabs, or as the schedule fires) take turns: the second finds the first
        running, so one scan runs and pays once."""
        async with self._starting:
            if self.running():
                raise JobSkipped(words.STILL_RUNNING)
            month = month_of(now)
            async with self.sessions() as session:
                row = await store.scan_of(session, month.first)
                if on_time and row is not None and is_final(row) and row.finished_at is not None:
                    done_on = row.finished_at.astimezone(MELBOURNE).date()
                    raise JobSkipped(words.done_already(done_on, next_month(month.first)))
                people = await store.owners(session, self.lead_projects)
                row = AccountScan(month=month.first) if row is None else _reset(row, month.first)
                row.owner_ids = [owner.owner_id for owner in people]
                row.owners = len(people)
                row.cap_usd = settings.account_scan_cap_usd
                session.add(row)
                try:
                    await session.commit()
                except IntegrityError:  # another backend made the month's row a moment ago
                    raise JobSkipped(words.STILL_RUNNING) from None
                scan_id = row.id
            log.info("account_scan_started", extra={"scan_id": str(scan_id), "owners": len(people)})
            self._task = asyncio.create_task(
                self._guarded(scan_id, people, settings, now), name="account-scan"
            )
        return f"account-scan:{month.first:%Y-%m}"

    async def stop(self) -> None:
        """When the backend stops: the scan is marked stopped, and its next start carries on."""
        task, self._task = self._task, None
        if task is not None and not task.done():
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def wait(self) -> None:
        """Until the scan started last has ended (for tests and the command line)."""
        if self._task is not None:
            await asyncio.gather(self._task, return_exceptions=True)

    async def _guarded(
        self, scan_id: uuid.UUID, people: list[Owner], settings: Settings, now: datetime
    ) -> None:
        try:
            await self.run(scan_id, people, settings, now)
        except asyncio.CancelledError:
            await self._end(scan_id, "stopped", words.STOPPED)
            raise
        except Exception as error:
            log.exception(
                "account_scan_failed",
                extra={"scan_id": str(scan_id), "kind": type(error).__name__},
            )
            await self._end(scan_id, "failed", words.FAILED)

    async def _end(self, scan_id: uuid.UUID, status: str, error: str) -> None:
        async with self.sessions() as session:
            row = await store.scan_by_id(session, scan_id)
            if row is not None and row.status == "running":
                row.status, row.error, row.finished_at = status, error, datetime.now(UTC)
                await session.commit()

    async def run(
        self, scan_id: uuid.UUID, people: Sequence[Owner], settings: Settings, now: datetime
    ) -> None:
        """The whole scan (see the module text). Tests await it."""
        month = month_of(now)
        today = now.astimezone(MELBOURNE).date()
        lists = await self._rank_and_keep(scan_id, people, month, today, now, settings)
        state, progress = await self._news_pass(scan_id, lists, month, today, settings)
        lists = await self._rank_and_keep(scan_id, people, month, today, now, settings)
        async with self.sessions() as session:
            row = await store.scan_by_id(session, scan_id)
            if row is None:
                return
            spent = await store.month_spent(
                session, app=APP, step=news.STEP, start=month.start, end=month.end
            )
            row.status, row.news, row.finished_at = "done", state, datetime.now(UTC)
            row.cost_usd = spent
            row.news_planned, row.news_checked = progress.planned, progress.checked
            row.news_unknown = await store.unknown_this_month(session, month.first)
            await session.commit()
        log.info(
            "account_scan_done",
            extra={
                "scan_id": str(scan_id),
                "owners": len(lists),
                "news": state,
                "checked": progress.checked,
            },
        )

    async def _rank_and_keep(
        self,
        scan_id: uuid.UUID,
        people: Sequence[Owner],
        month: Month,
        today: date,
        now: datetime,
        settings: Settings,
    ) -> list[OwnerList]:
        """Each owner's list, ranked from what we have now, and its picks saved."""
        lists: list[OwnerList] = []
        companies = picks = 0
        marks = self._marks()
        for owner in people:
            async with self.sessions() as session:
                owner_list = await free_pass(
                    session,
                    owner,
                    month=month,
                    today=today,
                    now=now,
                    settings=settings,
                    marks=marks,
                )
                picks += await store.save_picks(
                    session,
                    month=month.first,
                    owner_id=owner.owner_id,
                    picks=pick_rows(owner_list, settings.account_picks_per_owner),
                )
                await session.commit()
            companies += len(owner_list.ranked)
            lists.append(owner_list)
        async with self.sessions() as session:
            row = await store.scan_by_id(session, scan_id)
            if row is not None:
                row.companies, row.picks = companies, picks
                await session.commit()
        return lists

    def _marks(self) -> GrowthMarks | None:
        """The growth marks, read once a pass. A broken hook only leaves growth out."""
        try:
            return self.growth_marks()
        except Exception as error:
            log.warning("account_scan_marks_failed", extra={"kind": type(error).__name__})
            return None

    async def _news_pass(
        self,
        scan_id: uuid.UUID,
        lists: Sequence[OwnerList],
        month: Month,
        today: date,
        settings: Settings,
    ) -> tuple[str, Progress]:
        """Checks the news of each owner's best companies, in turns (see the module text). How
        far it got, and its counts."""
        progress = Progress()
        if not settings.hubspot_names_to_claude_ok:
            return "names_off", progress
        queue = rank.news_queue([item.ranked for item in lists], settings.account_news_per_owner)
        targets = {
            company.hubspot_id: company for item in lists for company in item.companies.values()
        }
        async with self.sessions() as session:
            done = await store.checked_this_month(session, month.first)
            progress.spent = await store.month_spent(
                session, app=APP, step=news.STEP, start=month.start, end=month.end
            )
        todo = [candidate for candidate in queue if candidate.hubspot_id not in done]
        progress.planned, progress.checked = len(queue), len(queue) - len(todo)
        await self._note(scan_id, progress)
        if not todo:
            return "checked", progress
        try:
            claude = self.claude()
        except ClaudeUnavailable:
            return "claude_off", progress
        task = ai_task_settings(settings, ACCOUNT_NEWS)  # its row in Admin's AI tasks (PLAN-V31)
        cap = settings.account_scan_cap_usd
        for candidate in todo:
            if progress.spent + HOLD_USD > cap:
                return "cap", progress
            company = targets[candidate.hubspot_id]
            stopped = await self._check_one(
                scan_id,
                claude,
                company,
                month=month,
                today=today,
                task=task,
                cap=cap,
                progress=progress,
            )
            if stopped is not None:
                return stopped, progress
            await self._note(scan_id, progress)
        return "checked", progress

    async def _check_one(
        self,
        scan_id: uuid.UUID,
        claude: Claude,
        company: Owned,
        *,
        month: Month,
        today: date,
        task: AITaskSettings,
        cap: Decimal,
        progress: Progress,
    ) -> str | None:
        """One company's news check: one request, and one more if its answer didn't fit the form
        and the cap has room. Each reply goes to the search log as it comes, so what was paid is
        always counted. Then the news is saved, or saved as unknown after two answers that didn't
        fit (never as "nothing found"). Why the pass stops (`daily_limit` or `claude_off`), else
        None. A Claude error on this company leaves it for the next start."""
        target = news.Target(company.hubspot_id, company.name, company.city, company.domain)
        cost = Decimal(0)
        for again in (False, True):
            try:
                reply = await news.ask_news(claude, target, today=today, task=task, again=again)
            except DailyLimitReached:
                return "daily_limit"
            except ClaudeUnavailable:
                return "claude_off"
            except ClaudeError as error:  # this company waits for the next start
                log.warning(
                    "account_news_failed",
                    extra={"scan_id": str(scan_id), "kind": type(error).__name__},
                )
                return None
            await self._log(scan_id, company.name, reply)
            cost += reply.cost_usd
            progress.spent += reply.cost_usd
            if reply.parsed is not None:
                pages = (page.url for page in reply.sources)
                items = news.checked_items(reply.parsed, pages, today)
                await self._save(month, company, items, cost=cost, answered=True)
                progress.checked += 1
                return None
            log.info(
                "account_news_unfit",
                extra={"scan_id": str(scan_id), "again": again, "stop": reply.stop_reason},
            )
            if progress.spent + HOLD_USD > cap:
                break  # no room in the month's cap for one more try
        await self._save(month, company, [], cost=cost, answered=False)
        return None

    async def _log(self, scan_id: uuid.UUID, subject: str, reply: Reply[news.NewsAnswer]) -> None:
        async with self.sessions() as session:
            log_reply(
                session,
                reply,
                app=APP,
                step=news.STEP,
                job_id=scan_id,
                subject=subject,
                prompt_version=news.PROMPT_VERSION,
                note=NOTE,
            )
            await session.commit()

    async def _save(
        self,
        month: Month,
        company: Owned,
        items: Sequence[dict[str, Any]],
        *,
        cost: Decimal,
        answered: bool,
    ) -> None:
        async with self.sessions() as session:
            await store.save_news(
                session,
                month=month.first,
                hubspot_id=company.hubspot_id,
                items=items,
                cost=cost,
                answered=answered,
            )
            await session.commit()

    async def _note(self, scan_id: uuid.UUID, progress: Progress) -> None:
        """The scan's counts so far, for the Data tab while it runs."""
        async with self.sessions() as session:
            row = await store.scan_by_id(session, scan_id)
            if row is not None:
                row.news_planned, row.news_checked = progress.planned, progress.checked
                row.cost_usd = progress.spent
                await session.commit()


def _reset(row: AccountScan, first: date) -> AccountScan:
    """The month's row, running again."""
    row.month = first
    row.status, row.news, row.error, row.finished_at = "running", None, None, None
    row.started_at = datetime.now(UTC)
    row.companies = row.picks = row.news_planned = row.news_checked = row.news_unknown = 0
    return row
