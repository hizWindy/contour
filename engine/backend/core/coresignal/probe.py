"""Core Signal's first real answers, at the laptop (PLAN-V30 T1-4): what `lead-finder
coresignal-check` runs and says.

**Free unless `--yes`.** Without it: the free check (one narrow search, timed), one free company
search in Sydney, the two named filters the client guessed (headcount and industry), whether an
Elasticsearch search can filter on growth or on job ads, and one free job ad search. Core
Signal's own credits left (`x-credits-remaining`) before and after the free part are said, to
show the searches are free. With `--yes`, also: the websites given (at most 5, 14 credits each:
70), a made-up website, to see what a 404 looks like (free: only an answer that finds a company
is charged), and one job ad (1 credit): 71 credits at most. A website that is a company in our
HubSpot copy is refused, while HubSpot companies may not go to Core Signal
(core/coresignal/privacy.py, the one rule).
Every call goes through the call log with the purpose `check`, and every paid one through the
month's budget: a paid read that doesn't fit stops the check, and the check says so.

**Counts and shapes only.** A company's name, website or numbers are never shown, logged or kept:
the websites given are "company 1", "company 2" ..., and no snapshot is saved. An answer is said
by its shape (a list of 1,000 whole numbers; a list of objects with the keys date and
employees_count), never by a value. A key that doesn't look like a field name, like a country's
name, is counted, not shown.

**No HubSpot company** (`refuse_hubspot`, the one rule in core/coresignal/privacy.py): with
`--yes`, a website that is a HubSpot company's in our copy stops the check before anything is
sent, while HubSpot companies may not go to Core Signal (PLAN-V29's L5, open with Levi).

**What it says:** a yes or no for each guess the foundation made about Core Signal's real answers
(the field names, the keys inside each part, the search answer's shape, the job ad read path, the
free check's speed), whether the Growth Signals bundle answers on this plan, whether a search can
filter on growth, how many companies have a headcount in Australia, and what a 404 looks like.
"""

import re
import secrets
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, Final

from core.config import Settings
from core.coresignal.client import (
    CHECK_SECONDS,
    CREDITS_PER_COMPANY,
    PRICES,
    CompanyFilters,
    CoreSignal,
    Heard,
)
from core.coresignal.errors import CoreSignalError, CoreSignalMonthSpent, CoreSignalTimeout
from core.coresignal.growth import domain_key
from core.coresignal.privacy import may_send
from core.coresignal.record import (
    AMOUNT_KEYS,
    ANNOUNCED_KEYS,
    ANZ_KEY,
    ARRIVAL_KEYS,
    CITY_KEYS,
    COUNT_KEYS,
    COUNTRY_KEYS,
    DEPARTURE_KEYS,
    FIELDS,
    JOB_COUNT_KEYS,
    MORE_FIELDS,
    ROUND_KEYS,
    STATE_KEYS,
    TITLE_KEYS,
    GrowthRecord,
)

MAX_WEBSITES: Final = 5
JOB_AD_CREDITS: Final = PRICES["job_read"]
HEADER: Final = (
    "Core Signal check (PLAN-V30 T1-4). Counts and shapes only: no company's name, website or "
    "numbers are shown or kept."
)
SYDNEY: Final = CompanyFilters(hq_city="Sydney", hq_country="Australia")
# The named filters the client guessed (TBC): Core Signal answers 422 to one it doesn't know.
SIZED: Final = CompanyFilters(
    hq_city="Sydney", hq_country="Australia", employees_count_gte=50, employees_count_lte=500
)
INDUSTRY: Final = CompanyFilters(
    hq_city="Sydney", hq_country="Australia", industry="Software Development"
)
# Elasticsearch queries (free). The growth and job ad fields are the record's names (TBC): an
# unknown field may be refused, or quietly match nothing.
_IN_SYDNEY: Final = (
    {"match": {"hq_country": "Australia"}},
    {"match": {"hq_city": "Sydney"}},
)
GROWTH_RANGE: Final = {"range": {"employees_count_change.change_yearly_percentage": {"gte": 20}}}
JOBS_RANGE: Final = {"range": {"active_job_postings_count": {"gte": 10}}}
JOB_QUERY: Final = {
    "query": {
        "bool": {"must": [{"match": {"country": "Australia"}}, {"match": {"city": "Sydney"}}]}
    }
}
GROWTH_PARTS: Final = (
    "employees_count_change",
    "employees_count_by_month",
    "active_job_postings_count_by_month",
)
FIELD_NAME: Final = re.compile(r"[a-z][a-z0-9_]{0,63}")
# The keys the reader looks for inside each part (record.py): at least one of each group.
PART_KEYS: Final[dict[str, tuple[tuple[str, ...], ...]]] = {
    "employees_count_change": (("current",), ("change_yearly",)),
    "active_job_postings_count_change": (("current",),),
    "employees_count_by_month": (("date",), COUNT_KEYS),
    "active_job_postings_count_by_month": (("date",), JOB_COUNT_KEYS),
    "employees_count_by_country": (COUNTRY_KEYS, COUNT_KEYS),
    "employees_count_by_country_by_month": (
        ("date",),
        ("employees_count_by_country", *COUNTRY_KEYS),
    ),
    "employees_count_breakdown_by_region": ((ANZ_KEY,),),
    "employees_count_breakdown_by_region_by_month": (
        ("date",),
        ("employees_count_breakdown_by_region", ANZ_KEY),
    ),
    "key_executive_arrivals": (TITLE_KEYS, ARRIVAL_KEYS),
    "key_executive_departures": (TITLE_KEYS, DEPARTURE_KEYS),
    "company_locations_full": ((*CITY_KEYS, *STATE_KEYS, *COUNTRY_KEYS),),
    "funding_rounds": ((*ROUND_KEYS, *ANNOUNCED_KEYS, *AMOUNT_KEYS),),
}


# --- Shapes, never values ------------------------------------------------------------------------


def _plural(count: int, word: str, many: str | None = None) -> str:
    return f"{count:,} {word if count == 1 else (many or word + 's')}"


def keys_of(value: Any) -> tuple[list[str], int]:
    """The keys of an object, or of every object in a list, that look like field names, sorted;
    and how many other keys there were (a country's name, say), which are never shown."""
    objects = [value] if isinstance(value, dict) else value if isinstance(value, list) else []
    names: set[str] = set()
    others: set[str] = set()
    for item in objects:
        if isinstance(item, dict):
            for key in item:
                text = str(key)
                (names if FIELD_NAME.fullmatch(text) else others).add(text)
    return sorted(names), len(others)


def _kind(value: Any) -> str:
    if value is None:
        return "nulls"
    if isinstance(value, bool):
        return "true or false values"
    if isinstance(value, int):
        return "whole numbers"
    if isinstance(value, float):
        return "numbers with a point"
    if isinstance(value, str):
        return "texts"
    if isinstance(value, list):
        return "lists"
    if isinstance(value, dict):
        return "objects"
    return "other values"


def _keys_words(value: Any) -> str:
    names, others = keys_of(value)
    said = ", ".join(names) if names else "no field names"
    return said + (f", and {_plural(others, 'other key')}" if others else "")


def shape_of(value: Any) -> str:
    """What an answer is, never what it holds: "a list of 1,000 whole numbers", "an object with
    the keys detail", "a list of 13 objects with the keys date, employees_count"."""
    if isinstance(value, list):
        if not value:
            return "an empty list"
        kinds = sorted({_kind(item) for item in value})
        if len(value) == 1:
            kinds = [kind.replace("numbers", "number").removesuffix("s") for kind in kinds]
        if kinds in (["objects"], ["object"]):
            return f"a list of {len(value):,} {kinds[0]} with the keys {_keys_words(value)}"
        return f"a list of {len(value):,} {' and '.join(kinds)}"
    if isinstance(value, dict):
        return f"an object with the keys {_keys_words(value)}"
    if value is None:
        return "no JSON"
    return _kind(value).removesuffix("s")


# --- The check ---------------------------------------------------------------------------------


class CheckRefused(ValueError):
    """The websites given can't be checked. The message never repeats a website."""


def clean_websites(websites: Sequence[str]) -> list[str]:
    """The websites given, as plain domains, at most `MAX_WEBSITES`. Raises `CheckRefused` with
    words that never repeat a website."""
    if len(websites) > MAX_WEBSITES:
        raise CheckRefused(
            f"Give at most {MAX_WEBSITES} websites: each costs {CREDITS_PER_COMPANY} credits."
        )
    cleaned: list[str] = []
    for place, website in enumerate(websites, start=1):
        text = website.strip().lower()
        text = text.removeprefix("https://").removeprefix("http://").split("/", 1)[0]
        key = domain_key(text)
        if key is None:
            raise CheckRefused(f"Website {place} isn't a website, like northwind.com.au.")
        cleaned.append(key)
    return cleaned


def most_credits(websites: int) -> int:
    """What `--yes` may cost at most: the websites and one job ad. The made-up website is free,
    since Core Signal doesn't know it. 71 at most: 5 reads and one job ad."""
    return websites * CREDITS_PER_COMPANY + JOB_AD_CREDITS


def most_words(websites: int) -> str:
    """ "at most 71 credits (5 reads and one job ad)"."""
    reads = _plural(websites, "read")
    return f"at most {most_credits(websites)} credits ({reads} and one job ad)"


def refuse_hubspot(websites: Sequence[str], in_copy: Mapping[str, str], settings: Settings) -> None:
    """Refuses a website that is a HubSpot company's in our copy, while HubSpot companies may not
    go to Core Signal (core/coresignal/privacy.py, the one rule). The words never repeat it."""
    for place, website in enumerate(websites, start=1):
        if not may_send(settings, hubspot_company=website in in_copy):
            raise CheckRefused(
                f"Website {place} is a company in our HubSpot copy, and HubSpot companies don't "
                "go to Core Signal until Levi says yes. Give websites of companies that aren't in "
                "HubSpot."
            )


def balance_words(before: int | None, after: int | None) -> list[str]:
    """Core Signal's own credits left before and after the free part (`x-credits-remaining`),
    so the check shows whether the searches were free (PLAN-V30's review)."""
    said = [
        "Core Signal's credits left before the free part: "
        + (f"{before:,}." if before is not None else "not known yet (no answer has said).")
    ]
    if after is None:
        said.append(
            "After the free part: not said (its free answers don't give the balance); a paid "
            "answer will."
        )
    elif before is None:
        said.append(f"After the free part: {after:,}.")
    elif after == before:
        said.append(f"After the free part: {after:,}, the same, so the free part was free.")
    else:
        said.append(
            f"After the free part: {after:,}, {before - after:,} fewer, so a free call may have "
            "been charged."
        )
    return said


@dataclass
class CheckReport:
    """What the check says, line by line, and what it was charged."""

    lines: list[str] = field(default_factory=list)
    guesses: list[tuple[str, str]] = field(default_factory=list)  # (the guess, its answer)
    charged: int = 0
    stopped: str | None = None  # why it stopped early, in our words

    def guess(self, words: str, answer: str) -> None:
        self.guesses.append((words, answer))

    def text(self) -> str:
        said = [*self.lines, "", "The foundation's guesses:"]
        said += [f"- {words}: {answer}." for words, answer in self.guesses]
        return "\n".join(said)


@dataclass
class _Read:
    """What one company read found, for the counts: never its values."""

    record: GrowthRecord
    body: Mapping[str, Any]


def _answers(heard: Sequence[Heard], mark: int) -> list[Heard]:
    return list(heard[mark:])


def _refusal(error: CoreSignalError) -> bool:
    return error.status in (400, 422)


async def _filter_search(
    client: CoreSignal, filters: CompanyFilters, report: CheckReport, words: str
) -> None:
    try:
        ids = await client.search_companies(filters, purpose="check")
    except CoreSignalError as error:
        if _refusal(error):
            report.guess(words, f"no: Core Signal refused it (error {error.status})")
        else:
            report.guess(words, f"not known: {error.title}")
        return
    report.guess(words, f"yes: it answered, with {_plural(len(ids), 'id')}")


async def _dsl_count(client: CoreSignal, *more: Mapping[str, Any]) -> int | CoreSignalError:
    query = {"query": {"bool": {"must": [*_IN_SYDNEY, *more]}}}
    try:
        return len(await client.search_companies_dsl(query, purpose="check"))
    except CoreSignalError as error:
        return error


def _narrows(base: int | CoreSignalError, found: int | CoreSignalError) -> str:
    if isinstance(found, CoreSignalError):
        if _refusal(found):
            return f"no: Core Signal refused the query (error {found.status})"
        return f"not known: {found.title}"
    if isinstance(base, CoreSignalError):
        return f"not known: the search without it failed ({base.title})"
    if found == 0:
        return "not sure: it found none, so the field may be unknown to the search"
    if found < base:
        return f"yes: it narrowed {base:,} ids to {found:,}"
    return f"not sure: the same {found:,} ids as without it"


async def run_check(
    client: CoreSignal,
    heard: Sequence[Heard],
    websites: Sequence[str],
    *,
    pay: bool,
    clock: Callable[[], float] = time.monotonic,
    credits_before: int | None = None,
) -> CheckReport:
    """The whole check (see the module text). `heard` is the list the client's listener fills.
    `websites` are plain domains (`clean_websites`). `credits_before` is Core Signal's own
    balance from the newest answer on record. Never raises for Core Signal's own errors: each is
    a line."""
    report = CheckReport(lines=[HEADER])
    if not await _free_part(client, heard, report, clock):
        report.charged = _charged(heard)
        return report
    job_ids = await _job_search(client, heard, report)
    report.lines += balance_words(credits_before, _balance(heard))
    if pay:
        await _paid_part(client, heard, websites, job_ids, report)
    else:
        report.lines.append(
            f"Not read without --yes: the {_plural(len(websites), 'website')} given, a made-up "
            f"website (for a 404) and one job ad: {most_words(len(websites))}."
        )
        for words in (
            "The Growth Signals bundle answers on this plan",
            "Every field name asked for is known",
            "The keys inside each part are the ones the reader looks for",
            "A job ad is read at its guessed address",
        ):
            report.guess(words, "not checked: it needs --yes")
    report.charged = _charged(heard)
    report.lines.append(
        f"Credits charged by this check: {report.charged} (only an answer that finds something "
        "is charged; a read that timed out may add its credits)."
    )
    return report


def _charged(heard: Sequence[Heard]) -> int:
    return sum(PRICES[answer.kind] for answer in heard if answer.status == 200)


def _balance(heard: Sequence[Heard]) -> int | None:
    """The newest balance an answer said, or None when none did."""
    said = [answer.credits_left for answer in heard if answer.credits_left is not None]
    return said[-1] if said else None


async def _free_part(
    client: CoreSignal, heard: Sequence[Heard], report: CheckReport, clock: Callable[[], float]
) -> bool:
    """The free check, the searches and the filters. False when the key itself was refused:
    then nothing else can answer."""
    started = clock()
    try:
        found = await client.check()
    except CoreSignalError as error:
        took = round((clock() - started) * 1000)
        report.lines.append(f"Free check: {error.title}, after {took:,} ms. {error.detail}")
        report.guess("The free check answers within 3 seconds", f"not known: {error.title}")
        if error.status == 401:
            report.stopped = "Core Signal refused the key, so nothing else was asked."
            report.lines.append(report.stopped)
            return False
    else:
        took = round((clock() - started) * 1000)
        report.lines.append(f"Free check: answered in {took:,} ms, with {_plural(found, 'id')}.")
        fast = took <= CHECK_SECONDS * 1000
        report.guess(
            "The free check answers within 3 seconds",
            "yes" if fast else f"no: it took {took:,} ms",
        )
    mark = len(heard)
    try:
        ids = await client.search_companies(SYDNEY, purpose="check")
    except CoreSignalError as error:
        report.lines.append(f"Search in Sydney (free): {error.title}. {error.detail}")
        report.guess("A search answers a list of ids", f"not known: {error.title}")
    else:
        answers = _answers(heard, mark)
        body = answers[-1].body if answers else None
        report.lines.append(
            f"Search in Sydney (free): {_plural(len(ids), 'id')}. The answer: {shape_of(body)}."
        )
        report.guess("A search answers a list of ids", _ids_answer(body))
    await _filter_search(
        client, SIZED, report, "The named filters employees_count_gte and _lte are known"
    )
    await _filter_search(client, INDUSTRY, report, "The named filter industry is known")
    base = await _dsl_count(client)
    growth = await _dsl_count(client, GROWTH_RANGE)
    jobs = await _dsl_count(client, JOBS_RANGE)
    counts = [
        f"{label}: {value:,}" if isinstance(value, int) else f"{label}: {value.title}"
        for label, value in (
            ("in Sydney", base),
            ("growing 20% or more in 12 months", growth),
            ("with 10 or more job ads", jobs),
        )
    ]
    report.lines.append(f"Search by query (free), ids {'; '.join(counts)}.")
    report.guess("A search can filter on growth", _narrows(base, growth))
    report.guess("A search can filter on job ads", _narrows(base, jobs))
    return True


def _ids_answer(body: Any) -> str:
    if isinstance(body, list) and all(
        isinstance(item, int) and not isinstance(item, bool) for item in body
    ):
        return "yes: a list of whole numbers"
    if isinstance(body, list) and all(isinstance(item, dict) and "id" in item for item in body):
        return "yes, as objects with an id, which the reader takes too"
    return f"no: {shape_of(body)}"


async def _job_search(client: CoreSignal, heard: Sequence[Heard], report: CheckReport) -> list[int]:
    mark = len(heard)
    try:
        ids = await client.search_jobs(JOB_QUERY, purpose="check")
    except CoreSignalError as error:
        report.lines.append(f"Job ad search in Sydney (free): {error.title}. {error.detail}")
        return []
    answers = _answers(heard, mark)
    body = answers[-1].body if answers else None
    report.lines.append(
        f"Job ad search in Sydney (free): {_plural(len(ids), 'id')}. The answer: {shape_of(body)}."
    )
    return ids


async def _paid_part(
    client: CoreSignal,
    heard: Sequence[Heard],
    websites: Sequence[str],
    job_ids: Sequence[int],
    report: CheckReport,
) -> None:
    reads: list[_Read] = []
    unknown = failed = 0
    refused_fields = refused_plan = False
    for place, website in enumerate(websites, start=1):
        mark = len(heard)
        try:
            record = await client.company_by_website(website, purpose="check")
        except CoreSignalMonthSpent as error:
            report.stopped = (
                f"Stopped before company {place} of {len(websites)}: {error.title}. {error.detail}"
            )
            report.lines.append(report.stopped)
            break
        except CoreSignalError as error:
            failed += 1
            refused_plan = refused_plan or error.status == 403
            maybe = (
                f" It may have been charged, so its {CREDITS_PER_COMPANY} credits stay counted."
                if isinstance(error, CoreSignalTimeout)
                else ""
            )
            report.lines.append(f"Company {place}: {error.title}.{maybe}")
            continue
        answers = _answers(heard, mark)
        refused_fields = refused_fields or any(item.status in (400, 422) for item in answers)
        if record is None:
            unknown += 1
            report.lines.append(f"Company {place}: Core Signal doesn't know it (error 404).")
            continue
        body = answers[-1].body if answers and isinstance(answers[-1].body, dict) else {}
        reads.append(_Read(record, body))
        report.lines.append(f"Company {place}: found, with {_what_came(record)}")
    asked = len(reads) + unknown + failed
    report.lines.append(
        f"Companies: {asked} asked, {len(reads)} found, {unknown} Core Signal doesn't know, "
        f"{failed} failed."
    )
    _australia(reads, report)
    _bundle_and_fields(reads, refused_fields, refused_plan, report)
    _parts(reads, report)
    if report.stopped is not None:
        report.guess("A job ad is read at its guessed address", "not checked: the budget stopped")
        return
    await _not_found(client, heard, report)
    await _job_ad(client, heard, job_ids, report)


def _what_came(record: GrowthRecord) -> str:
    """Which numbers came back, never the numbers."""
    parts = [
        "a headcount now" if record.headcount_now is not None else "no headcount now",
        "one 12 months ago" if record.headcount_year_ago is not None else "none 12 months ago",
        {"australia": "Australia alone", "australia_new_zealand": "Australia with New Zealand"}.get(
            record.au_scope or "", "no Australian headcount"
        ),
        _plural(len(record.headcount_by_month), "month") + " of headcount",
        "job ads now" if record.open_jobs is not None else "no job ads now",
        _plural(len(record.open_jobs_by_month), "month") + " of job ads",
        _plural(len(record.leaders_joined) + len(record.leaders_left), "executive move"),
        _plural(len(record.offices), "office"),
        _plural(len(record.funding), "funding round"),
    ]
    return ", ".join(parts) + "."


def _australia(reads: Sequence[_Read], report: CheckReport) -> None:
    alone = sum(read.record.au_scope == "australia" for read in reads)
    region = sum(read.record.au_scope == "australia_new_zealand" for read in reads)
    report.lines.append(
        f"With a headcount in Australia: {alone + region} of {len(reads)} found ({alone} "
        f"Australia alone, {region} only with New Zealand)."
    )


def _bundle_and_fields(
    reads: Sequence[_Read], refused_fields: bool, refused_plan: bool, report: CheckReport
) -> None:
    bundle = "The Growth Signals bundle answers on this plan"
    if any(any(read.body.get(part) for part in GROWTH_PARTS) for read in reads):
        report.guess(bundle, "yes")
    elif refused_plan:
        report.guess(bundle, "no: the plan refused the read (error 403)")
    elif reads:
        report.guess(bundle, "no: the answers had no growth numbers")
    else:
        report.guess(bundle, "not known: no company was found")
    names = "Every field name asked for is known"
    if refused_fields:
        report.guess(names, "no: Core Signal refused the list, so it was asked again without them")
    elif reads:
        report.guess(names, "yes")
    else:
        report.guess(names, "not known: no company was found")
    if reads:
        came = {key for read in reads for key in read.body}
        missing = [name for name in (*FIELDS, *MORE_FIELDS) if name not in came]
        report.lines.append(
            "Asked for, but in no answer: " + (", ".join(missing) if missing else "none") + "."
        )


def _parts(reads: Sequence[_Read], report: CheckReport) -> None:
    words = "The keys inside each part are the ones the reader looks for"
    if not reads:
        report.guess(words, "not known: no company was found")
        return
    wrong: list[str] = []
    for part, groups in PART_KEYS.items():
        values = [read.body.get(part) for read in reads if read.body.get(part)]
        if not values:
            report.lines.append(f"Part {part}: in no answer.")
            continue
        names = {name for value in values for name in keys_of(value)[0]}
        fits = all(any(key in names for key in group) for group in groups)
        report.lines.append(
            f"Part {part}: in {len(values)} of {len(reads)}, {shape_of(values[0])}."
        )
        if not fits:
            wrong.append(part)
    report.guess(words, f"no, for {', '.join(wrong)}" if wrong else "yes, for every part seen")


async def _not_found(client: CoreSignal, heard: Sequence[Heard], report: CheckReport) -> None:
    """A made-up website, to see a 404: free, since Core Signal doesn't know it."""
    made_up = f"contour-check-{secrets.token_hex(4)}.com.au"
    mark = len(heard)
    try:
        record = await client.company_by_website(made_up, purpose="check")
    except CoreSignalError as error:
        report.lines.append(f"A made-up website: {error.title}. {error.detail}")
        return
    answers = _answers(heard, mark)
    last = answers[-1] if answers else None
    if record is not None:
        report.lines.append("A made-up website found a company, so it was charged.")
        return
    if last is None:
        report.lines.append("A made-up website: no answer was heard.")
        return
    report.lines.append(
        f"A 404 looks like: error {last.status}, {last.content_type or 'no content type'}, "
        f"{shape_of(last.body)}. It costs nothing."
    )


async def _job_ad(
    client: CoreSignal, heard: Sequence[Heard], job_ids: Sequence[int], report: CheckReport
) -> None:
    words = "A job ad is read at its guessed address"
    if not job_ids:
        report.guess(words, "not checked: the job ad search found none")
        return
    mark = len(heard)
    try:
        ad = await client.job_by_id(job_ids[0], purpose="check")
    except CoreSignalError as error:
        report.guess(words, f"not known: {error.title} (error {error.status})")
        return
    answers = _answers(heard, mark)
    last = answers[-1] if answers else None
    if ad is not None:
        report.guess(words, f"yes: {shape_of(last.body if last else None)}")
        return
    shape = shape_of(last.body) if last else "no answer"
    report.guess(words, f"no: error 404 ({shape}): the address may be wrong, or the ad is gone")
