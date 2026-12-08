"""The Lead Finder's part of `engine searches report` (PLAN-V34 T2-4, choice 19): what each search
found and what it cost, so a search limit cuts the weakest first.

It reads our own tables only, so it's free: the runs, their saved events, the search log and the
leads. Its text has counts, never a company's name.

**Which runs.** The Lead Finder's runs made in the days asked for, except the test set's runs and
reset runs: cost per good lead counts neither (PLAN-V34 choice 3). A deleted run counts, as its
cost stays in every total (choice 8), but a deleted lead is clutter, so it is no good lead.

**One row for each sign or industry and place.** Every sweep of a sign in a place is the same row.
- Requests and cost: the discovery requests in the search log (step `discover`), each matched to
  its slice by its job id (`job_id_of_slice`) through the run's `slice_started` events. A request
  whose slice can't be found (the run's events were purged) goes in a row of its own.
- Companies found: what its searches listed that passed the checks (`slice_done`). A company two
  searches found counts in each.
- Good leads: Pass or Director review (`run_email.GOOD_RESULTS`), each counted once, for what
  found it (`found_by.py`'s rule: a feed or a tool first, then the earliest sweep, then a sign's
  search before an industry's).
- Pages from Australia: the share of the pages its searches read whose address ends in `.au`.
  The rest are "not sure": an Australian company's page can end in .com.

The best rows come first: those with good leads, by their cost per good lead, then the rest by
cost, so the weakest are last.

Then what came in without a search (a tool's feed, the newsletters, Core Signal, the rivals, the
watchlist), and the companies the runs' feeds left out, by reason (PLAN-V27 S2's numbers). A
reason shows only when it is one of the code's own (`REASONS`, `REASON_PATTERNS`): the words of
some hold a name, like a HubSpot deal's, and those never show. Anything else is "another reason".
"""

import re
import uuid
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from typing import Any, Final
from urllib.parse import urlsplit

from pydantic import ValidationError
from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder import coresignal_trigger as core_signal
from apps.lead_finder.found_by import SOURCE_WORDS, WEB, FoundBy, sign_words
from apps.lead_finder.hubspot_live import LIVE_REASON
from apps.lead_finder.rules import LeadFinderRules, load_rules
from apps.lead_finder.run_email import GOOD_RESULTS, cost_per_good_lead, usd
from apps.lead_finder.steps import discover
from apps.lead_finder.steps.choose import IN_HUBSPOT_REASON, OVER_LIMIT_REASON, PAST_STAGE_REASON
from apps.lead_finder.steps.company import CAP_REACHED, NOT_APPROVED
from apps.lead_finder.steps.plan import job_id_of_slice, place_slug
from apps.lead_finder.tables import Lead
from apps.lead_finder.testing import MODE as TESTSET_MODE
from core.runs.models import Run
from core.runs.models import RunEvent as RunEventRow
from core.searches.models import SearchLog

APP: Final = "lead_finder"
STEP: Final = "discover"  # the search log's step of a discovery request
EVENTS: Final = ("slice_started", "slice_done", "company_skipped")
AU: Final = ".au"
NONE: Final = "-"  # a cell with nothing to show

# The headings of the searches' table (PLAN-V34 "Words on screen")
HEADINGS: Final = (
    "Sign or industry",
    "Place",
    "Requests",
    "Companies found",
    "Good leads",
    "Cost",
    "Cost per good lead",
    "Pages from Australia",
)
UNMATCHED: Final = "Searches whose run has no saved events"
OLDER: Final = "Not known (an older lead)"  # from before leads kept what found them
NO_SEARCH: Final = "The watchlist or a typed name"
ANOTHER: Final = "another reason"

# The reasons the code itself writes, which never hold a name: shown as they are
REASONS: Final[frozenset[str]] = frozenset(
    {
        OVER_LIMIT_REASON,
        IN_HUBSPOT_REASON,
        LIVE_REASON,
        PAST_STAGE_REASON,
        NOT_APPROVED,
        CAP_REACHED,
        discover.NAME_NOT_USABLE,
        discover.UNKNOWN_TRIGGER,
        discover.CODE_SIGN,
        discover.NOTHING_HAPPENED,
        discover.LINK_NOT_PLAIN,
        discover.LINK_BLOCKED,
        discover.LINK_NOT_READ,
        discover.OUTSIDE_CITIES,
        core_signal.NO_GROWTH,
        core_signal.IN_HUBSPOT,
        core_signal.PAST_STAGE,
        core_signal.NOT_USABLE,
    }
)
# The reasons with a number, a date or a name in them: each shows as its fixed words, never as
# written. The first pattern that matches the whole reason wins.
REASON_PATTERNS: Final[tuple[tuple[re.Pattern[str], str], ...]] = (
    (re.compile(r"older than \d+ days"), "older than the run's look-back"),
    (re.compile(r"left out by the rules \(.+, by its website\)"), "left out by the rules"),
    (
        re.compile(r"researched \d+ days? ago \(memory is fresh for \d+ days\)"),
        "researched recently (memory is fresh)",
    ),
    (
        re.compile(r"already (sent|rejected) on \S+, and nothing newer was found"),
        "already sent or rejected, and nothing newer was found",
    ),
    (re.compile(r"Open deal in HubSpot\b.*", re.DOTALL), "an open deal in HubSpot"),
    (re.compile(r"Deal dissolved\b.*", re.DOTALL), "a deal dissolved too recently"),
    (
        re.compile(r"found by Core Signal, but already a lead from the last \d+ days"),
        "found by Core Signal, but already a recent lead",
    ),
    (re.compile(r"The run reached its limit\b.*", re.DOTALL), "the run's cost limit is reached"),
    (
        re.compile(r".*\bdaily limit\b.*", re.DOTALL | re.IGNORECASE),
        "Claude's daily limit is reached",
    ),
)

type SearchKey = tuple[str, str, str]  # ("sign" or "industry", its id, the place's slug)


# --- What the tables hold -----------------------------------------------------------------------


@dataclass(frozen=True)
class Request:
    """One discovery request in the search log."""

    run_id: uuid.UUID
    job_id: uuid.UUID | None
    cost_usd: Decimal
    pages: tuple[str, ...]  # the addresses it read


@dataclass(frozen=True)
class SliceEvent:
    """A `slice_started` (found None) or `slice_done` event."""

    run_id: uuid.UUID
    slice_id: str
    found: int | None = None


@dataclass(frozen=True)
class LeadSeen:
    result: str
    origin: str
    found_by: Mapping[str, Any] | None


@dataclass(frozen=True)
class LeftOut:
    reason: str
    count: int


@dataclass(frozen=True)
class Gathered:
    runs: int
    requests: Sequence[Request] = ()
    slices: Sequence[SliceEvent] = ()
    leads: Sequence[LeadSeen] = ()
    left_out: Sequence[LeftOut] = ()


def _runs(since: datetime, until: datetime) -> Select[uuid.UUID]:
    """The runs the report counts (the module text)."""
    return select(Run.id).where(
        Run.app == APP,
        Run.created_at >= since,
        Run.created_at < until,
        Run.mode != TESTSET_MODE,
        Run.reset_at.is_(None),
    )


def _count(value: object) -> int:
    return value if isinstance(value, int) and not isinstance(value, bool) and value > 0 else 0


def _pages(sources: object) -> tuple[str, ...]:
    if not isinstance(sources, list):
        return ()
    return tuple(
        str(source["url"])
        for source in sources
        if isinstance(source, dict) and isinstance(source.get("url"), str)
    )


async def gather(session: AsyncSession, since: datetime, until: datetime) -> Gathered:
    """Reads what the report counts, in four small queries. Never a name: a skipped company's
    name stays in the database."""
    runs = _runs(since, until)
    count = await session.scalar(select(func.count()).select_from(runs.subquery())) or 0
    if count == 0:
        return Gathered(runs=0)
    in_runs = runs.scalar_subquery()
    searched = await session.execute(
        select(SearchLog.run_id, SearchLog.job_id, SearchLog.cost_usd, SearchLog.sources).where(
            SearchLog.app == APP, SearchLog.step == STEP, SearchLog.run_id.in_(in_runs)
        )
    )
    events = await session.execute(
        select(
            RunEventRow.run_id,
            RunEventRow.type,
            RunEventRow.data["slice_id"].astext,
            RunEventRow.data["found"],
            RunEventRow.data["reason"].astext,
            RunEventRow.data["count"],
        ).where(RunEventRow.run_id.in_(in_runs), RunEventRow.type.in_(EVENTS))
    )
    leads = await session.execute(
        select(Lead.result, Lead.origin, Lead.found_by).where(
            Lead.run_id.in_(in_runs), Lead.is_test.is_(False), Lead.deleted_at.is_(None)
        )
    )
    slices: list[SliceEvent] = []
    left_out: list[LeftOut] = []
    for run_id, kind, slice_id, found, reason, many in events:
        if kind == "company_skipped":
            left_out.append(LeftOut(reason=str(reason or ""), count=_count(many) or 1))
        elif slice_id:
            done = _count(found) if kind == "slice_done" else None
            slices.append(SliceEvent(run_id=run_id, slice_id=str(slice_id), found=done))
    return Gathered(
        runs=count,
        requests=[
            Request(run_id=run_id, job_id=job_id, cost_usd=cost, pages=_pages(sources))
            for run_id, job_id, cost, sources in searched
            if run_id is not None
        ],
        slices=slices,
        leads=[
            LeadSeen(result=result, origin=origin, found_by=found_by)
            for result, origin, found_by in leads
        ],
        left_out=left_out,
    )


# --- The counts (pure) ---------------------------------------------------------------------------


@dataclass
class Row:
    """One sign or industry in one place, or a row of its own."""

    what: str
    place: str
    requests: int = 0
    found: int = 0
    good: int = 0
    cost_usd: Decimal = Decimal(0)
    pages: int = 0
    au_pages: int = 0

    @property
    def per_good_lead(self) -> Decimal | None:
        return cost_per_good_lead(self.cost_usd, self.good)

    def add_pages(self, pages: Iterable[str]) -> None:
        for page in pages:
            self.pages += 1
            self.au_pages += is_australian(page)


@dataclass
class SourceRow:
    """What came in without a search: researched companies and good leads."""

    what: str
    researched: int = 0
    good: int = 0


@dataclass(frozen=True)
class Report:
    runs: int
    rows: list[Row] = field(default_factory=list)  # best first
    total: Row = field(default_factory=lambda: Row(what="All searches", place=""))
    sources: list[SourceRow] = field(default_factory=list)
    left_out: list[tuple[str, int]] = field(default_factory=list)  # most first


def is_australian(url: str) -> bool:
    """The page's address ends in .au. False is "not sure", never "not Australian"."""
    try:
        host = urlsplit(url).hostname
    except ValueError:
        return False
    return bool(host) and str(host).rstrip(".").endswith(AU)


def key_of_slice(slice_id: str) -> SearchKey | None:
    """A slice id's sign or industry and place: "perth:fast_growth:sweep2" is the sign
    fast_growth in Perth, "perth:industry:defence" the industry defence (`steps/plan.py`)."""
    place, _, rest = slice_id.partition(":")
    kind, _, industry = rest.partition(":")
    if not place or not kind:
        return None
    if kind == "industry" and industry:
        return ("industry", industry.partition(":")[0], place)
    return ("sign", kind, place)


def key_of_found_by(found_by: FoundBy) -> SearchKey:
    place = place_slug(found_by.place or "")
    if found_by.industry:
        return ("industry", found_by.industry, place)
    return ("sign", found_by.sign, place)


def reason_words(reason: str) -> str:
    """A skip reason, as the report may show it: the code's own words, or the fixed words of its
    pattern, else "another reason". Never a name."""
    text = reason.strip()
    if text in REASONS:
        return text
    for pattern, words in REASON_PATTERNS:
        if pattern.fullmatch(text):
            return words
    return ANOTHER


def _found_by(value: Mapping[str, Any] | None) -> FoundBy | None:
    if value is None:
        return None
    try:
        return FoundBy.model_validate(value)
    except ValidationError:
        return None


class _Words:
    """The words of a row: a sign's, an industry's label, and a place's name."""

    def __init__(self, rules: LeadFinderRules, places: Iterable[str]) -> None:
        cities = rules.criteria.cities
        names = [*cities.every, cities.national, *places]
        self.rules = rules
        self.places = {place_slug(name): name for name in names if place_slug(name)}

    def what(self, key: SearchKey) -> str:
        kind, id_, _ = key
        if kind == "industry":
            industry = self.rules.queries.industries.get(id_)
            return industry.label if industry is not None else sign_words(id_)
        return sign_words(id_)

    def place(self, slug: str) -> str:
        return self.places.get(slug) or " ".join(word.capitalize() for word in slug.split("-"))


def _order(row: Row) -> tuple[int, Decimal, str, str]:
    per_good = row.per_good_lead
    if per_good is not None:
        return (0, per_good, row.what, row.place)
    return (1, row.cost_usd, row.what, row.place)


def build(gathered: Gathered, rules: LeadFinderRules) -> Report:
    """The counts of the module text, from what `gather` read."""
    jobs: dict[tuple[uuid.UUID, uuid.UUID], SearchKey] = {}
    rows: dict[SearchKey, Row] = {}
    found_bys = [(lead, _found_by(lead.found_by)) for lead in gathered.leads]
    words = _Words(rules, (f.place for _, f in found_bys if f is not None and f.place))

    def row_of(key: SearchKey) -> Row:
        if key not in rows:
            rows[key] = Row(what=words.what(key), place=words.place(key[2]))
        return rows[key]

    for event in gathered.slices:
        key = key_of_slice(event.slice_id)
        if key is None:
            continue
        jobs[(event.run_id, job_id_of_slice(event.run_id, event.slice_id))] = key
        if event.found is not None:
            row_of(key).found += event.found
    unmatched = Row(what=UNMATCHED, place=NONE)
    for request in gathered.requests:
        key_or_none = jobs.get((request.run_id, request.job_id)) if request.job_id else None
        row = row_of(key_or_none) if key_or_none is not None else unmatched
        row.requests += 1
        row.cost_usd += request.cost_usd
        row.add_pages(request.pages)

    sources: dict[str, SourceRow] = {}
    for lead, found_by in found_bys:
        good = int(lead.result in GOOD_RESULTS)
        if found_by is not None and found_by.source == WEB:
            row_of(key_of_found_by(found_by)).good += good
            continue
        if found_by is not None:
            what = SOURCE_WORDS.get(found_by.source) or sign_words(found_by.source)
        else:
            what = OLDER if lead.origin == "web" else NO_SEARCH
        source = sources.setdefault(what, SourceRow(what=what))
        source.researched += 1
        source.good += good

    ordered = sorted(rows.values(), key=_order)
    if unmatched.requests:
        ordered.append(unmatched)
    total = Row(what="All searches", place="")
    for row in ordered:
        total.requests += row.requests
        total.found += row.found
        total.good += row.good
        total.cost_usd += row.cost_usd
        total.pages += row.pages
        total.au_pages += row.au_pages
    left_out: Counter[str] = Counter()
    for item in gathered.left_out:
        left_out[reason_words(item.reason)] += item.count
    return Report(
        runs=gathered.runs,
        rows=ordered,
        total=total,
        sources=sorted(sources.values(), key=lambda s: (-s.researched, s.what)),
        left_out=sorted(left_out.items(), key=lambda item: (-item[1], item[0])),
    )


# --- The text (pure) -----------------------------------------------------------------------------


def share(part: int, whole: int) -> str:
    return f"{round(100 * part / whole)}%" if whole else NONE


def _cells(row: Row) -> tuple[str, ...]:
    per_good = row.per_good_lead
    return (
        row.what,
        row.place,
        f"{row.requests:,}",
        f"{row.found:,}",
        f"{row.good:,}",
        usd(row.cost_usd),
        usd(per_good) if per_good is not None else NONE,
        share(row.au_pages, row.pages),
    )


def table(headings: Sequence[str], lines: Sequence[Sequence[str]], left: int) -> list[str]:
    """A plain text table: the first `left` columns lined up on the left, the rest on the right."""
    widths = [max(len(line[i]) for line in [headings, *lines]) for i in range(len(headings))]

    def text(line: Sequence[str]) -> str:
        cells = [
            cell.ljust(width) if i < left else cell.rjust(width)
            for i, (cell, width) in enumerate(zip(line, widths, strict=True))
        ]
        return "  ".join(cells).rstrip()

    return [text(headings), *(text(line) for line in lines)]


def render(report: Report) -> str:
    """The Lead Finder's part of the report, as plain text. Counts only, never a name."""
    runs = "1 run" if report.runs == 1 else f"{report.runs:,} runs"
    lines = [
        f"Lead Finder: {runs} (test set runs and reset runs are left out). Counts only, no names."
    ]
    if report.runs == 0:
        return lines[0]
    total = report.total
    lines.append("")
    if report.rows:
        lines += table(HEADINGS, [_cells(row) for row in [*report.rows, total]], left=2)
        lines += [
            "",
            "Companies found: what each search listed that passed the checks. A company two "
            "searches found counts in each.",
            "Good leads: Pass or Director review. Each counts once: for a feed if one found it, "
            "else for the earliest search, a sign's before an industry's.",
            f"Pages from Australia: {share(total.au_pages, total.pages)} of the {total.pages:,} "
            "pages the searches read end in .au. The rest are not sure.",
        ]
    else:
        lines.append("No searches of the web in these runs.")
    if report.sources:
        lines += ["", "Found without a search:"]
        lines += table(
            ("Found by", "Researched", "Good leads"),
            [(s.what, f"{s.researched:,}", f"{s.good:,}") for s in report.sources],
            left=1,
        )
    lines += ["", "Companies left out, by reason (from the runs' feeds):"]
    if report.left_out:
        lines += [
            f"  {words[:1].upper()}{words[1:]}: {count:,}" for words, count in report.left_out
        ]
    else:
        lines.append("  None.")
    return "\n".join(lines)


async def search_report(session: AsyncSession, since: datetime, until: datetime) -> str:
    """`AppSpec.search_report`: reads, counts and words the Lead Finder's part. Free."""
    gathered = await gather(session, since, until)
    await session.rollback()  # nothing is written: end the read
    return render(build(gathered, load_rules()))
