"""My accounts' monthly scan (PLAN-V29 T4-1), on the test database, with a fake Claude. Nothing is
paid and nothing reaches HubSpot. Made-up names only (Northwind, Sample Logistics Pty Ltd, Jo
Sample).

- The free pass ranks every company of each owner with no Claude request, and saves the picks.
- The news pass runs only while HubSpot names may go to Claude, stops at the month's cap and at
  the daily limit, saves each reason with its link, and never pays twice for a company in a
  month.
- The top 50 are saved for each owner and month; Jump on this now comes first.
- An account without a HubSpot user, or without the Research tick, gets nothing.
- A start on time skips a month whose scan is done, and "Run now" starts it again; a scan the
  backend stops is marked stopped and carries on at its next start.
"""

import asyncio
import uuid
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import func, select

from apps.companies.accounts import news, words
from apps.companies.accounts.job import start_account_scan
from apps.companies.accounts.models import AccountNews, AccountScan
from apps.companies.accounts.scan import AccountScanner, is_final, month_of
from apps.companies.notes import MELBOURNE
from apps.companies.research.keys import Company
from core import work
from core.claude.client import ClaudeError, ClaudeUnavailable
from core.claude.daily import DailyLimitReached
from core.company_leads import CompanyReport, ReportSign
from core.schedules.jobs import JobContext, JobSkipped
from core.searches.models import SearchLog
from tests.companies.accounts_world import (
    WITH_BOTH,
    WITH_RESEARCH,
    NewsClaude,
    a_news_item,
    lease,
    linked,
    owned,
    picks_of,
    scan,
    scan_settings,
    the_scan,
)
from tests.companies.helpers import add
from tests.companies.research_world import a_report
from tests.core.auth_world import World

pytestmark = pytest.mark.integration

NOW = datetime.now(UTC)  # the search log's rows are dated by the database, so the scan is too
SOON = NOW.astimezone(MELBOURNE).date() + timedelta(days=500)  # a lease end in 1 to 3 years


def today() -> date:
    return NOW.astimezone(MELBOURNE).date()


def a_fresh_report_of(hubspot_id: str, name: str, *, what: str | None = None) -> object:
    body = CompanyReport.model_validate(
        {
            "lead_id": uuid.uuid4(),
            "company": name,
            "result": "pass",
            "result_label": "Pass",
            "score": 70,
            "summary": f"{name} is hiring.",
            "researched_at": NOW,
            "signs": [
                ReportSign(
                    kind="fast_growth",
                    label="Fast growth",
                    what_happened=what or f"{name} is hiring 40 staff in Perth",
                    date=(today() - timedelta(days=20)).isoformat(),
                    strength="high",
                    points=18,
                    source="web",
                    source_url="https://news.example.com/hiring",
                    checked=True,
                ).model_dump(mode="json"),
                ReportSign(
                    kind="fast_growth",
                    label="Fast growth",
                    what_happened="A sign the research didn't find again",
                    strength="very_high",
                    points=25,
                    source="web",
                    checked=False,
                ).model_dump(mode="json"),
            ],
        }
    )
    row = a_report(
        Company.of(name, hubspot_id=hubspot_id),
        finished=NOW - timedelta(days=2),
        report=body.model_dump(mode="json"),
    )
    return row


async def three_companies(world: World, owner_id: str = "o1") -> None:
    """Northwind (a lease end in about 16 months), Sample Logistics (a fresh report) and Sample
    Quiet (nothing), all of `owner_id`, and a company of another owner nobody links to."""
    await add(
        world,
        owned("101", "Northwind Pty Ltd", owner_id),
        owned("102", "Sample Logistics Pty Ltd", owner_id),
        owned("103", "Sample Quiet Pty Ltd", owner_id),
        owned("901", "Sample Elsewhere Pty Ltd", "o9"),
        lease("Northwind Pty Ltd", SOON),
        lease("Sample Elsewhere Pty Ltd", SOON),
    )
    await add(world, a_fresh_report_of("102", "Sample Logistics Pty Ltd"))


# --- The free pass -------------------------------------------------------------------------------


async def test_the_free_pass_ranks_with_no_claude_request(world: World) -> None:
    await linked(world, "josample", "o1", WITH_BOTH)
    await three_companies(world)
    claude = NewsClaude()

    await scan(world, claude, scan_settings(), now=NOW)

    assert claude.asked == []  # HubSpot names may not go to Claude: no news check at all
    done = await the_scan(world)
    assert (done.status, done.news, done.owner_ids, done.picks) == ("done", "names_off", ["o1"], 2)
    assert done.companies == 3 and done.cost_usd == 0
    picks = await picks_of(world, "o1")
    assert [(pick.rank, pick.company_name) for pick in picks] == [
        (1, "Northwind Pty Ltd"),
        (2, "Sample Logistics Pty Ltd"),
    ]  # Sample Quiet showed no change; o9 is nobody's here
    lease_reason, sign_reason = picks[0].reasons[0], picks[1].reasons[0]
    assert lease_reason["kind"] == "lease_end" and lease_reason["source"] == "Property Daily"
    assert lease_reason["url"] == "https://propertydaily.example/report/northwind"
    assert lease_reason["text"] == f"Property Daily: the lease ends {SOON:%B %Y}."
    assert (sign_reason["kind"], sign_reason["url"]) == (
        "report_sign",
        "https://news.example.com/hiring",
    )
    assert len(picks[1].reasons) == 1  # the sign the research didn't find again is left out
    assert picks[0].month == month_of(NOW).first


async def test_the_lease_ends_count_only_for_an_owner_who_may_see_the_lead_finder(
    world: World,
) -> None:
    await linked(world, "josample", "o1", WITH_RESEARCH)  # no Lead Finder tick
    await three_companies(world)

    await scan(world, NewsClaude(), scan_settings(), now=NOW)

    picks = await picks_of(world, "o1")
    assert [pick.company_name for pick in picks] == ["Sample Logistics Pty Ltd"]


# --- The news pass -------------------------------------------------------------------------------


async def test_the_news_pass_runs_only_with_the_names_switch_and_saves_each_reason_with_its_link(
    world: World,
) -> None:
    await linked(world, "josample", "o1", WITH_BOTH)
    await three_companies(world)
    leader = a_news_item("leader", 5, today=today())
    old = a_news_item("growth", 40, today=today(), strong=True)  # older than 30 days
    claude = NewsClaude(
        {
            "Sample Quiet Pty Ltd": ([leader], "0.06", [leader.url]),
            "Northwind Pty Ltd": ([old], "0.04", [old.url]),
        }
    )

    await scan(world, claude, scan_settings(hubspot_names_to_claude_ok=True), now=NOW)

    assert claude.asked == ["Northwind Pty Ltd", "Sample Logistics Pty Ltd", "Sample Quiet Pty Ltd"]
    assert all(web is not None and web.max_searches == 2 for web in claude.webs)
    done = await the_scan(world)
    assert (done.news, done.news_planned, done.news_checked) == ("checked", 3, 3)
    assert done.cost_usd == Decimal("0.15")
    picks = await picks_of(world, "o1")
    assert picks[0].company_name == "Sample Quiet Pty Ltd" and picks[0].jump  # jumps first
    assert picks[0].reasons == [
        {
            "kind": "leader",
            "text": "News of the leader kind.",
            "day": (today() - timedelta(days=5)).isoformat(),
            "source": "news.example.com",
            "url": leader.url,
            "jump": True,
        }
    ]
    northwind = next(pick for pick in picks if pick.company_name == "Northwind Pty Ltd")
    assert [reason["kind"] for reason in northwind.reasons] == ["lease_end"]  # old news dropped
    async with world.factory() as db:
        logged = (await db.scalars(select(SearchLog).where(SearchLog.step == "account_news"))).all()
        saved = (await db.scalars(select(AccountNews))).all()
    assert {row.subject for row in logged} == set(claude.asked)
    assert {(row.note, row.prompt_version, row.app) for row in logged} == {
        ("account scan", "account-news-1", "companies")
    }
    assert len(saved) == 3


async def test_the_news_pass_stops_at_the_months_cap_and_never_pays_twice(world: World) -> None:
    await linked(world, "josample", "o1", WITH_BOTH)
    await add(
        world,
        *(owned(str(200 + n), f"Sample Company {n}", "o1", employees=900 - n) for n in range(5)),
    )
    claude = NewsClaude({f"Sample Company {n}": ((), "0.15", ()) for n in range(5)})
    names_on = {"hubspot_names_to_claude_ok": True}

    # Each check holds US$0.20: 0.00, 0.15 and 0.30 leave room; 0.45 doesn't under US$0.50
    await scan(
        world, claude, scan_settings(account_scan_cap_usd=Decimal("0.50"), **names_on), now=NOW
    )
    first = await the_scan(world)
    assert (first.news, first.news_planned, first.news_checked) == ("cap", 5, 3)
    assert len(claude.asked) == 3 and first.cost_usd == Decimal("0.45")

    # "Run now" with a bigger cap checks only the two left: no company twice in a month
    await scan(world, claude, scan_settings(account_scan_cap_usd=Decimal("2"), **names_on), now=NOW)
    again = await the_scan(world)
    assert (again.news, again.news_checked) == ("checked", 5)
    assert len(claude.asked) == 5 and len(set(claude.asked)) == 5
    assert again.id == first.id  # one row a month


async def test_a_cap_of_nothing_checks_no_news_and_still_ranks(world: World) -> None:
    await linked(world, "josample", "o1", WITH_BOTH)
    await three_companies(world)
    claude = NewsClaude()

    settings = scan_settings(hubspot_names_to_claude_ok=True, account_scan_cap_usd=Decimal("0"))
    await scan(world, claude, settings, now=NOW)

    assert claude.asked == []
    done = await the_scan(world)
    assert (done.news, done.picks) == ("cap", 2)


@pytest.mark.parametrize(
    ("raised", "state", "asked"),
    [
        (
            DailyLimitReached(cap=Decimal(1), spent=Decimal(1), held=Decimal(0), needed=Decimal(1)),
            "daily_limit",
            2,
        ),
        (ClaudeUnavailable("Claude isn't set up", "An admin needs to check it."), "claude_off", 2),
        (ClaudeError("Claude couldn't answer", "Try again."), "checked", 3),  # one company waits
    ],
)
async def test_a_claude_problem_stops_the_news_pass_or_skips_one_company(
    world: World, raised: Exception, state: str, asked: int
) -> None:
    await linked(world, "josample", "o1", WITH_BOTH)
    await three_companies(world)
    claude = NewsClaude(fail={"Sample Logistics Pty Ltd": raised})

    await scan(world, claude, scan_settings(hubspot_names_to_claude_ok=True), now=NOW)

    done = await the_scan(world)
    assert (done.status, done.news, len(claude.asked)) == ("done", state, asked)
    assert done.picks == 2  # the free pass's picks are kept
    async with world.factory() as db:
        checked = await db.scalar(select(func.count()).select_from(AccountNews))
    assert checked == (2 if state == "checked" else 1)  # the one that failed isn't saved


async def test_no_claude_at_all_says_so(world: World) -> None:
    await linked(world, "josample", "o1", WITH_BOTH)
    await three_companies(world)

    def no_claude() -> NewsClaude:
        raise ClaudeUnavailable("Claude isn't set up", "An admin needs to check it.")

    scanner = AccountScanner(
        sessions=world.factory, claude=no_claude, lead_projects=("lead_finder",)
    )
    await scanner.begin(scan_settings(hubspot_names_to_claude_ok=True), NOW, on_time=False)
    await scanner.wait()

    assert (await the_scan(world)).news == "claude_off"


# --- The pick ------------------------------------------------------------------------------------


async def test_the_top_50_are_saved_for_each_owner_and_month(world: World) -> None:
    await linked(world, "josample", "o1", WITH_BOTH)
    await linked(world, "leesample", "o2", WITH_BOTH)
    await linked(world, "jo2sample", "o1", WITH_RESEARCH)  # a second account of the same owner
    rows: list[object] = []
    for n in range(53):
        name = f"Sample Tenant {n:02d}"
        rows += [owned(str(1000 + n), name, "o1", employees=1000 + n), lease(name, SOON)]
    rows += [owned("2001", "Northwind Pty Ltd", "o2"), lease("Northwind Pty Ltd", SOON)]
    await add(world, *rows)

    await scan(world, NewsClaude(), scan_settings(), now=NOW)
    await scan(world, NewsClaude(), scan_settings(), now=NOW)  # again: in place, never twice

    mine, theirs = await picks_of(world, "o1"), await picks_of(world, "o2")
    assert [pick.rank for pick in mine] == list(range(1, 51))
    assert mine[0].company_name == "Sample Tenant 52"  # the same score: the bigger company first
    assert [pick.company_name for pick in theirs] == ["Northwind Pty Ltd"]
    assert {pick.month for pick in [*mine, *theirs]} == {month_of(NOW).first}
    done = await the_scan(world)
    assert (done.owners, done.owner_ids, done.picks) == (2, ["o1", "o2"], 51)


# --- Who gets nothing ----------------------------------------------------------------------------


async def test_a_person_without_a_hubspot_user_gets_nothing(world: World) -> None:
    await linked(world, "josample", "o1", WITH_BOTH)
    await linked(world, "kimsample", None, WITH_BOTH, no_hubspot_user=True)
    await linked(world, "miasample", None, WITH_BOTH)  # not linked yet
    await linked(world, "zoesample", "o3", ["companies.companies"])  # no Research tick
    await three_companies(world)
    await add(
        world, owned("301", "Sample Third Pty Ltd", "o3"), lease("Sample Third Pty Ltd", SOON)
    )

    await scan(world, NewsClaude(), scan_settings(), now=NOW)

    done = await the_scan(world)
    assert done.owner_ids == ["o1"]
    assert await picks_of(world, "o3") == []


# --- Starting it ---------------------------------------------------------------------------------


async def test_a_start_on_time_skips_a_done_month_and_run_now_starts_it_again(
    world: World,
) -> None:
    await linked(world, "josample", "o1", WITH_BOTH)
    await three_companies(world)
    scanner = AccountScanner(
        sessions=world.factory, claude=NewsClaude, lead_projects=("lead_finder",)
    )
    world.app.state.account_scanner = scanner
    on_time = JobContext(world.app, uuid.uuid4(), {}, NOW)
    by_hand = JobContext(world.app, uuid.uuid4(), {}, NOW, by_hand=True)

    started = await start_account_scan(on_time)
    await scanner.wait()
    assert started.ref == f"account-scan:{month_of(NOW).first:%Y-%m}"
    with pytest.raises(JobSkipped) as skipped:
        await start_account_scan(on_time)
    assert skipped.value.reason.startswith("This month's accounts were picked on ")
    assert "first Monday of" in skipped.value.reason
    with work.doing(work.Work("jobs", uuid.uuid4())), pytest.raises(JobSkipped):
        await start_account_scan(on_time)  # a person doesn't make it Run now: the scheduler does

    # "Run now", with sign-in off too, where nobody is signed in (PLAN-V29 T4-4)
    assert work.current().user_id is None
    again = await start_account_scan(by_hand)
    await scanner.wait()
    assert again.ref == started.ref
    assert (await the_scan(world)).status == "done"


@pytest.mark.parametrize(
    ("news", "unknown", "skips"),
    [
        ("checked", 0, True),
        ("checked", 2, False),  # some companies' news couldn't be read: asked again
        ("names_off", 0, True),
        ("cap", 0, True),
        ("daily_limit", 0, False),
        ("claude_off", 0, False),
    ],
)
async def test_a_start_on_time_carries_on_a_month_cut_short_by_the_daily_limit(
    world: World, news: str, unknown: int, skips: bool
) -> None:
    async with world.factory() as db:
        db.add(
            AccountScan(
                month=month_of(NOW).first,
                status="done",
                news=news,
                news_unknown=unknown,
                cap_usd=Decimal("40"),
                finished_at=NOW - timedelta(days=1),
            )
        )
        await db.commit()
    scanner = AccountScanner(sessions=world.factory, claude=NewsClaude, lead_projects=())

    if skips:
        with pytest.raises(JobSkipped):
            await scanner.begin(scan_settings(), NOW, on_time=True)
    else:
        await scanner.begin(scan_settings(), NOW, on_time=True)
        await scanner.wait()
        assert (await the_scan(world)).status == "done"


async def test_a_scan_the_backend_stops_is_marked_stopped_and_carries_on(world: World) -> None:
    await linked(world, "josample", "o1", WITH_BOTH)
    await three_companies(world)
    claude = NewsClaude(hold="Sample Logistics Pty Ltd")
    scanner = AccountScanner(
        sessions=world.factory, claude=lambda: claude, lead_projects=("lead_finder",)
    )
    names_on = scan_settings(hubspot_names_to_claude_ok=True)

    await scanner.begin(names_on, NOW, on_time=True)
    await asyncio.wait_for(claude.waiting.wait(), timeout=10)
    with pytest.raises(JobSkipped, match="still running"):
        await scanner.begin(names_on, NOW, on_time=False)
    await scanner.stop()

    stopped = await the_scan(world)
    assert (stopped.status, stopped.error) == ("stopped", words.STOPPED)
    assert stopped.picks == 2  # the free pass's list is there already

    claude.hold, claude.asked = None, []
    await scanner.begin(names_on, NOW, on_time=True)  # stopped isn't done: on time carries on
    await scanner.wait()
    assert claude.asked == ["Sample Logistics Pty Ltd", "Sample Quiet Pty Ltd"]
    assert (await the_scan(world)).status == "done"


# --- The Part 4 check's fixes (PLAN-V29 T4-4) -----------------------------------------------------


async def test_two_starts_at_once_run_one_scan_and_pay_once(world: World) -> None:
    """Run now in two tabs, or Run now as the schedule fires (S1)."""
    await linked(world, "josample", "o1", WITH_BOTH)
    await three_companies(world)
    claude = NewsClaude(hold="Northwind Pty Ltd")
    scanner = AccountScanner(
        sessions=world.factory, claude=lambda: claude, lead_projects=("lead_finder",)
    )
    names_on = scan_settings(hubspot_names_to_claude_ok=True)

    answers = await asyncio.gather(
        scanner.begin(names_on, NOW, on_time=False),
        scanner.begin(names_on, NOW, on_time=False),
        return_exceptions=True,
    )
    await asyncio.wait_for(claude.waiting.wait(), timeout=10)
    claude.release.set()
    await scanner.wait()

    assert sorted(type(answer).__name__ for answer in answers) == ["JobSkipped", "str"]
    refused = next(answer for answer in answers if isinstance(answer, JobSkipped))
    assert refused.reason == words.STILL_RUNNING
    assert sorted(claude.asked) == sorted(set(claude.asked))  # each company once
    async with world.factory() as db:
        scans = await db.scalar(select(func.count()).select_from(AccountScan))
        paid = await db.scalar(
            select(func.count()).select_from(SearchLog).where(SearchLog.step == "account_news")
        )
    assert (scans, paid) == (1, 3)


async def test_a_report_signs_words_lose_emails_and_phones_in_the_picks(world: World) -> None:
    """S3: the picks never rely on the report having been cleaned."""
    await linked(world, "josample", "o1", WITH_BOTH)
    await add(world, owned("102", "Sample Logistics Pty Ltd", "o1"))
    said = "Sample Logistics is hiring: call Jo Sample on 0412 345 678 or jo.sample@sample.example"
    await add(world, a_fresh_report_of("102", "Sample Logistics Pty Ltd", what=said))

    await scan(world, NewsClaude(), scan_settings(), now=NOW)

    (pick,) = await picks_of(world, "o1")
    text = pick.reasons[0]["text"]
    assert "0412" not in text and "jo.sample@" not in text
    assert "[number left out]" in text and "[email left out]" in text


async def test_an_answer_that_doesnt_fit_is_asked_once_more_then_kept_as_unknown(
    world: World,
) -> None:
    """S4: never "nothing found" for an answer that didn't fit, and asked again next time."""
    await linked(world, "josample", "o1", WITH_BOTH)
    await three_companies(world)
    leader = a_news_item("leader", 5, today=today())
    claude = NewsClaude(
        {"Sample Quiet Pty Ltd": ([leader], "0.05", [leader.url])},
        unfit={"Northwind Pty Ltd": 2, "Sample Quiet Pty Ltd": 1},
    )
    names_on = scan_settings(hubspot_names_to_claude_ok=True)

    await scan(world, claude, names_on, now=NOW)

    assert claude.asked == [
        "Northwind Pty Ltd",  # didn't fit
        "Northwind Pty Ltd",  # nor its one more try: unknown
        "Sample Logistics Pty Ltd",
        "Sample Quiet Pty Ltd",  # didn't fit
        "Sample Quiet Pty Ltd",  # its one more try fits
    ]
    assert claude.prompts[1].endswith(news.RETRY) and not claude.prompts[0].endswith(news.RETRY)
    async with world.factory() as db:
        rows = {row.hubspot_id: row for row in (await db.scalars(select(AccountNews))).all()}
        paid = await db.scalar(
            select(func.count()).select_from(SearchLog).where(SearchLog.step == "account_news")
        )
    assert (rows["101"].answered, rows["101"].items, rows["101"].cost_usd) == (
        False,
        [],
        Decimal("0.10"),
    )
    assert rows["103"].answered and rows["103"].items[0]["kind"] == "leader"
    assert paid == 5  # every request that was paid is in the search log
    done = await the_scan(world)
    assert (done.news, done.news_checked, done.news_unknown) == ("checked", 2, 1)
    assert not is_final(done)
    quiet = next(pick for pick in await picks_of(world, "o1") if pick.hubspot_id == "103")
    assert quiet.jump  # the second try's news counts

    # The next start on time isn't skipped: it asks the unknown company again, and only it
    claude.asked = []
    await scan(world, claude, names_on, now=NOW, on_time=True)
    assert claude.asked == ["Northwind Pty Ltd"]
    again = await the_scan(world)
    assert (again.news_checked, again.news_unknown) == (3, 0)
    assert is_final(again)


async def test_no_second_try_without_room_in_the_cap(world: World) -> None:
    await linked(world, "josample", "o1", WITH_BOTH)
    await add(world, owned("201", "Sample Company 0", "o1"))
    claude = NewsClaude({"Sample Company 0": ((), "0.25", ())}, unfit={"Sample Company 0": 2})

    # 0.00 + the 0.20 hold fits under US$0.40; after the first 0.25, one more try doesn't
    settings = scan_settings(hubspot_names_to_claude_ok=True, account_scan_cap_usd=Decimal("0.40"))
    await scan(world, claude, settings, now=NOW)

    assert claude.asked == ["Sample Company 0"]
    async with world.factory() as db:
        row = await db.scalar(select(AccountNews))
    assert row is not None and (row.answered, row.cost_usd) == (False, Decimal("0.25"))
    assert (await the_scan(world)).news_unknown == 1
