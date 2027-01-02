"""The fake backend for the website: the real engine on its own database, with a FakeClaude.

    uv run python -m tests.e2e.serve              # from engine/backend
    uv run python -m tests.e2e.serve --hubspot-ok # also allow the HubSpot watchlist runs
    uv run python -m tests.e2e.serve --auth       # sign-in on, with a demo Admin (PLAN-V6)
    uv run python -m tests.e2e.serve --perf       # the big database, kept as it is (PLAN-V7)

It is for clicking through the website (and for browser checks) without the real Claude. The
made-up samples it adds at start live in `tests/e2e/samples.py`, whose `fill` adds them in order
(PLAN-V39 T2-1): the demo site fills the same ones. What they hold:

- The database is `leadfinder_e2e`, never the dev or the test database. It is made if missing,
  migrated, and its runs, leads, searches and memory notes are wiped on every start. The HubSpot
  export (`projects/leads/research/COMPANIES.xlsx`) is loaded and the profiles are rebuilt, so
  matching and look-alikes work.
- Claude is a slow FakeClaude: every request waits a moment, so a run can be watched live. Discovery
  finds companies all named "Sample ...", spread over the three cities and the main signs, with
  every result (pass, director review, watch, drop) among them. No request leaves this computer:
  the Anthropic and Signal Hire keys are blanked before anything reads the settings.
- One lead, "Sample Headcount", is added at start. A fake Signal Hire gives it company details,
  senior people and a staff number that is far from the research's own (a conflict), so the lead
  card's Signal Hire parts, its source labels and its flag can be seen without a key.
- Three research reports are added at start for the Research tab (PLAN-V29 T3-3): Sample
  Headcount's own, fresh (from its lead, through the Lead Finder's report hook), one older than
  the days a report stays fresh ("Sample Logistics Pty Ltd", 45 days), and one that didn't finish
  ("Sample Allied Clinics"). A research started in the tab runs with the FakeClaude, so its
  findings arrive as a real one's do.
- Three made-up active deals are added at start for the Deals tab (PLAN-V29 T5-5): one red, one
  amber with a ready review, and one green, for two made-up owners (`add_sample_deals`). The fake
  HubSpot has them too, and may write their fields, so "Update HubSpot" can be tried. Deal reviews
  stay off until the Settings page turns them on; then the FakeClaude writes them.
  Since PLAN-V40 each has what the deal check reads, with dates counted back from today: when its
  fields last changed, calls and meetings with made-up people (a name and a job title, never an
  email or a phone), and a lease end for the amber one's company. Red has a field not updated for
  a while and one person reached; amber's review is in PLAN-V40's form (a verdict, reasons, a
  close date that doesn't match the calls, and questions for its owner); green is up to date.
- Core Signal's Growth part (PLAN-V30 T1-1), with a fake Core Signal for these researches only:
  "Sample Scaling Pty Ltd" has full growth numbers (with its headcount in Australia and 36 months
  of headcount), "Sample Steady Pty Ltd" has none (Core Signal doesn't know it), and "Sample Unread
  Pty Ltd" has a read that failed (a timeout). The made-up HubSpot company "Sample Freight Pty
  Ltd" has a saved snapshot, so its company page and call prep show the part, and two big moves
  the monthly tracking found (PLAN-V30 T2-3: a headcount jump and a new COO), so Today shows
  "Jump on this now" lines. No Core Signal key is used, and nothing reaches it.
- The Dashboards (PLAN-V30 T4-1 to T4-3) get made-up numbers at start (`add_sample_dashboards`):
  four HubSpot owners, Jo and Pat in the "Sample BD" team (set as the BD team) and Kim and Lee
  who sell; new leads, calls, first meetings (one cancelled), a pre-read sent and one drafted, a
  call logged in Contour only and a lead the Lead Finder sent; and deals in the Sales and Whales
  Pipelines across their stages: won this quarter, lost, late, gone quiet, a proposal asked for,
  one to follow up and one on hold. So BD, Sales and the Overview show real-looking numbers, a
  biggest drop, quiet deals and Needs you today. Dates are relative to today. Jo has an account
  (no one signs in as Jo) to have logged the call; with `--auth` the demo Admin is Pat in HubSpot,
  so Just me shows numbers. A sync from the fake HubSpot doesn't know these, and would drop them.
- Ops (PLAN-V35 T4-4) gets seven made-up jobs at start (`add_sample_ops`), with dates relative
  to today: two made from the Dashboards' won deals (Sample Property Group, a week late with two
  variations waiting, and Sample Logistics West, due in two days and over budget), four added by
  hand (one late with no budget and no project manager, one with no dates, one on time with a
  credit, one handed over six days ago) and one from the old tool's file. So Ops' list, "This
  week" and Reporting's Ops report show real-looking numbers. The won deal "Sample Clinic - Level
  2" has no job yet, so "Hand over to Ops" makes one. Jo manages three of them, and with `--auth`
  the demo Admin manages the two from won deals (so Today shows a handover and a variation that
  waits). The job ids are the same on every start (`ops_job_id`).
- Finance (PLAN-V35 T2-5) gets a few made-up claims at start (`add_sample_claims`): Jo's and
  Pat's, at every step (sent, approved, paid this month and last, sent back), one with no receipt
  and one over the limit that has waited 10 days, so Finance's lists and Reporting's Claims page
  show numbers and problems to check. Pat has an account that approves and pays (no one signs in
  as Pat). With `--auth` the demo Admin has two claims of its own, one sent back to fix, so My
  claims and Today show them. A receipt is a small grey picture.
- Reporting's AI helpers (PLAN-V35 T5-7) get made-up rows at start (`add_sample_report_helpers`):
  this week's What changed note under BD pipeline and Sales pipeline (their first lines are code's
  own count of the made-up numbers, so they agree with the page), and four months of Leads that
  worked, so it shows ranked groups, groups with too few leads and what to look for more. Ask
  your numbers is switched on here: a question from its list costs nothing, and for other words
  a small fake Claude (`HelperClaude`) picks first meetings, calls or won this quarter by a word
  in the question, and says "not on the list" for anything else. It also writes the two notes
  when their jobs are started by hand, in words that hold no number.
- Card coding (PLAN-V35 T3-5) gets two made-up statements at start (`add_sample_card`), loaded
  through Finance's own code: an account list of six, the month before last (four lines, coded
  and exported) and last month's ten lines: four coded (one a refund, two with a receipt), one
  suggested by the same merchant as before, two suggested by "Claude", one with a question and
  two with no suggestion. So the Card coding page, Reporting's Card coding report and Today's
  item show numbers. Pat coded them and holds both Card coding ticks. No Claude is asked.
- The Strategy meeting (PLAN-V38) gets a made-up week at start (`add_sample_strategy`), after the
  Dashboards' numbers and the demo Admin, with dates relative to today: eight key projects on the
  Dashboards' made-up deals, in all five sections (one new since the last meeting, one whose value
  rose, one whose strategy date moved to next quarter, one in the news); status updates saved
  since the last meeting, saved before it with nothing new since, AI's draft waiting with a fill,
  and none; the last meeting (within the past week), ended, with its copy of the list, two
  notes, a change to HubSpot and its minutes sent; its actions, open, late (due yesterday) and
  done, with their tasks in the fake HubSpot; and the texts written ahead: news on two projects
  and the question on each "Talk about these first" card, with the switches of the question and
  of news that matters on. Jo owns two projects and the demo Admin (Pat in HubSpot) two. No Claude
  is asked.
- Sign-in is OFF, whatever engine/.env says, so the website works as it always has. `--auth` turns
  it on (`AUTH_REQUIRED=true`) and makes a demo Admin, `demo@example.test` (or `demo`), with a new
  random password printed once when it starts. The sign-in tables are wiped on every start, so the
  account and its sessions are new each time. This is how the login page is tried in a browser.
- `--perf` serves `leadfinder_perf` as it is: nothing is wiped and nothing is seeded, so the
  10,000 fake leads that `python -m tests.e2e.perf_seed` made stay (PLAN-V7 A2). Sign-in is off.
- It serves on `API_PORT` (the usual 127.0.0.1:8000), so the website's dev server proxies to it.
"""

import argparse
import asyncio
import os
import sys
from collections.abc import Collection
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING, Any

from tests.e2e import samples
from tests.e2e.samples import (
    DEMO_ACCESS,
    DEMO_OWNER,
    DEMO_REFRESH,
    SAMPLE_OWNERS,
    HelperClaude,
    add_day_tasks,
    add_missed_people,
    add_promise_tasks,
    add_sample_hubspot,
    add_strategy_tasks,
    give_ops_jobs,
    sample_events,
)

if TYPE_CHECKING:
    from fastapi import FastAPI

    from tests.lead_finder.samples import FakeClaude

DATABASE = "leadfinder_e2e"
PERF_DATABASE = "leadfinder_perf"  # PLAN-V7: 10,000 fake leads, for timing the website
ENGINE_DIR = Path(__file__).resolve().parents[3]
EXPORT = ENGINE_DIR.parent / "projects" / "leads" / "research" / "COMPANIES.xlsx"
DELAY_SECONDS = 0.6
# Everything a run or a person made. HubSpot tables stay: they are reloaded from the export.
WIPED_TABLES = (
    "core.audit_log",
    "core.sessions",
    "core.user_prefs",  # PLAN-V30: each person's star
    "core.users",
    "lead_finder.leads",
    "lead_finder.signalhire_details",
    "lead_finder.coresignal_details",  # PLAN-V29 T2-3
    "core.searches",
    "core.memory",
    "core.run_events",
    "core.runs",
    "core.settings",
    "core.hubspot_writes",
    "core.hubspot_syncs",
    "companies.research_reports",
    "companies.deal_reviews",
    "core.company_growth",  # PLAN-V30 T1-1
    "core.coresignal_calls",
    "core.coresignal_changes",  # PLAN-V30 T2-3
    "core.abn_lookups",  # PLAN-V34 T6-2
    "ops.jobs",  # PLAN-V35 T4-4: its variations and history go with it
    "calendar.bookings",  # PLAN-V35 Part 6
    "calendar.connections",
    "finance.claims",  # PLAN-V35 T2-5 (their receipts go with them)
    "finance.statements",  # PLAN-V35 T3-1: card coding (their lines and receipts go with them)
    "finance.card_exports",
    "finance.column_maps",
    "finance.accounts",
    # PLAN-V38: the Strategy meeting (each table that points at these goes with them)
    "strategy_meeting.projects",
    "strategy_meeting.meetings",
    "strategy_meeting.reminders",
    # PLAN-V41 T1-5: the two of its tables with no link to a person. The rest go with core.users.
    "companies.promise_reads",
    "companies.weekly_summaries",
)


# Every environment name `use_e2e_database` sets, so a test can put them all back.
E2E_ENV_NAMES = (
    "POSTGRES_DB",
    "ANTHROPIC_API_KEY",
    "SIGNALHIRE_API_KEY",
    "CORESIGNAL_API_KEY",  # PLAN-V29 T2-3
    "ABN_LOOKUP_GUID",  # PLAN-V34 T6-2
    "HUBSPOT_SERVICE_KEY",
    "HUBSPOT_NAMES_TO_CLAUDE_OK",
    "HUBSPOT_WRITE_ENABLED",
    "HUBSPOT_SYNC_MAX_AGE_HOURS",
    "AUTH_REQUIRED",
    "SESSION_COOKIE_SECURE",
    "AI_ASK_NUMBERS_ENABLED",  # PLAN-V35 T5-7
    "MS_TENANT_ID",  # PLAN-V35 Part 6: Calendar
    "MS_CLIENT_ID",
    "MS_CLIENT_SECRET",
    "CALENDAR_TOKEN_KEY",
)
# Calendar's keys here are made up, and so are the demo person's tokens: the fake Microsoft
# (tests/calendar/microsoft_fake.py) is all that ever answers them.
CALENDAR_ENV = {
    "MS_TENANT_ID": "11111111-2222-3333-4444-555555555555",
    "MS_CLIENT_ID": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    "MS_CLIENT_SECRET": "made-up-client-secret",
    "CALENDAR_TOKEN_KEY": "made-up-key-that-locks-the-saved-tokens-0123456789",
}
DEMO_EMAIL = "demo@example.test"
DEMO_USERNAME = "demo"
DEMO_WORDS = (
    "maple", "river", "lantern", "copper", "orchard", "whisper", "meadow", "harvest",
    "quiet", "thunder", "velvet", "granite", "willow", "ember", "harbour", "cobalt",
)  # fmt: skip


def use_e2e_database(
    hubspot_ok: bool = False, auth: bool = False, database: str = DATABASE
) -> None:
    """Points the settings at the e2e database (or the perf one) and blanks the Claude, Signal
    Hire, Core Signal, ABN Lookup and HubSpot keys, so no run can reach them, whatever engine/.env
    holds. Sign-in is off unless `auth`, and never Secure (the fake backend is plain http). Call
    before anything reads the settings."""
    os.environ["POSTGRES_DB"] = database
    os.environ["AUTH_REQUIRED"] = "true" if auth else "false"
    os.environ["SESSION_COOKIE_SECURE"] = "false"
    os.environ["ANTHROPIC_API_KEY"] = ""
    os.environ["SIGNALHIRE_API_KEY"] = ""
    os.environ["CORESIGNAL_API_KEY"] = ""
    os.environ["ABN_LOOKUP_GUID"] = ""  # PLAN-V34 T6-2
    os.environ["HUBSPOT_SERVICE_KEY"] = ""
    os.environ["HUBSPOT_NAMES_TO_CLAUDE_OK"] = "true" if hubspot_ok else "false"
    # HubSpot is the fake one below (`fake_hubspot`): the real client is never made, so writing
    # can be on and a send can be tried in the browser. Nothing at start syncs by itself.
    os.environ["HUBSPOT_WRITE_ENABLED"] = "true"
    os.environ["HUBSPOT_SYNC_MAX_AGE_HOURS"] = "0"
    os.environ.update(CALENDAR_ENV)  # Calendar is on, against the fake Microsoft only
    # Ask your numbers is on here (PLAN-V35 T5-7), answered by the fake Claude only: it has no
    # saved rows to show, so it can only be tried switched on.
    os.environ["AI_ASK_NUMBERS_ENABLED"] = "true"
    from core.config import get_settings

    get_settings.cache_clear()
    if get_settings().postgres_db != database:
        raise SystemExit(f"The fake backend only runs on {database}.")


def sample_world(today: date) -> tuple[dict[tuple[str, str], list[Any]], dict[str, Any]]:
    """What discovery finds (by sign and city) and the facts of the companies that are not the
    plain "passes every rule" sample. Dates are a few days before `today`, so a 7-day run finds
    them too."""
    from tests.lead_finder.samples import candidate, fact, make_facts, sample_who_they_are

    found = (today - timedelta(days=3)).isoformat()

    def sample(name: str, trigger: str, city: str, **extra: Any) -> Any:
        slug = name.lower().replace(" ", "")
        return candidate(
            name,
            trigger,
            city=city,
            website=f"{slug}.example.com",  # a reserved name: it leads nowhere
            date=found,
            published=found,
            **extra,
        )

    scenario = {
        ("lease_ending", "Melbourne"): [
            sample("Sample Software", "lease_ending", "Melbourne"),
            sample("Sample Analytics", "lease_ending", "Melbourne"),
        ],
        ("merger_or_takeover", "Melbourne"): [
            sample("Sample Insurance Group", "merger_or_takeover", "Melbourne"),
        ],
        ("fast_growth", "Melbourne"): [sample("Sample Studio", "fast_growth", "Melbourne")],
        ("big_new_contract", "Adelaide"): [
            sample("Sample Defence Systems", "big_new_contract", "Adelaide"),
        ],
        ("lease_ending", "Adelaide"): [sample("Sample Health", "lease_ending", "Adelaide")],
        ("fast_growth", "Perth"): [sample("Sample Mining Services", "fast_growth", "Perth")],
        ("merger_or_takeover", "Perth"): [
            sample("Sample Energy", "merger_or_takeover", "Perth"),
        ],
    }

    def facts(name: str, city: str, **changes: Any) -> Any:
        slug = name.lower().replace(" ", "")
        made = make_facts(
            name=name,
            website=fact(f"{slug}.example.com"),
            city=fact(city),
            summary=f"{name} is a sample company for the fake backend.",
            who_they_are=sample_who_they_are(name, city),  # PLAN-V32 T3-2
            **changes,
        )
        return samples.under_its_own_name(made, name)

    company_facts = {
        # Too small: drop.
        "Sample Studio": facts(
            "Sample Studio", "Melbourne", staff_in_city=fact(30), office_m2=fact(300)
        ),
        # No sign of an office change found: watch. A priority sector keeps its score in Tier C
        # (46: fit 30, access 16), so it isn't a Discard (PLAN-V16 T1-6).
        "Sample Analytics": facts(
            "Sample Analytics",
            "Melbourne",
            triggers=[],
            tier_group="Technology and telecommunications",
        ),
        # Between the two size bands: director review.
        "Sample Health": facts(
            "Sample Health", "Adelaide", staff_in_city=fact(85), office_m2=fact(850)
        ),
        "Sample Defence Systems": facts("Sample Defence Systems", "Adelaide"),
        "Sample Mining Services": facts(
            "Sample Mining Services", "Perth", office_m2=fact(1800, label="estimated")
        ),
        "Sample Energy": facts("Sample Energy", "Perth", staff_in_city=fact(400)),
        "Sample Insurance Group": facts("Sample Insurance Group", "Melbourne"),
    }
    return scenario, company_facts


def fake_claude(today: date, delay_seconds: float = DELAY_SECONDS) -> "FakeClaude":
    from tests.lead_finder.samples import FakeClaude

    scenario, company_facts = sample_world(today)
    return FakeClaude(
        scenario=scenario,
        company_facts={name.casefold(): value for name, value in company_facts.items()},
        delay_seconds=delay_seconds,
        reserved_sites=True,  # what it answers is shown in public (PLAN-V39 T2-2)
    )


def export_file() -> Path | None:
    """The HubSpot export to load: None when it isn't on this computer, and always None in demo
    mode (PLAN-V39 choice 9: the demo site holds made-up companies only, and never opens the
    export)."""
    from core.config import get_settings

    if get_settings().demo_mode or not EXPORT.is_file():
        return None
    return EXPORT


def fake_hubspot(export: bool = True, *, made_up: bool = False, today: date | None = None) -> Any:
    """A fake HubSpot holding the export's companies, offices and deals, with every permission,
    so the connection page, "Sync now" and "Send to HubSpot" all work without touching the real
    one. A sync from it gives the same copy as the export upload. `export=False` leaves the export
    out. Demo mode always leaves it out (`export_file`). `made_up` adds the demo site's made-up
    companies (`tests/e2e/companies.py`) with their people, calls, meetings and deals: the same
    ones its samples put in our copy (PLAN-V39 T2-2). `today` is the day its dates are counted
    from (today, when not given)."""
    from collections import defaultdict

    from core.hubspot.client import Owner
    from core.hubspot.importer import read_export
    from core.hubspot.mapping import load_field_map
    from tests.core.hubspot_fake import SALES, FakeHubSpot

    fake = FakeHubSpot()
    fake.grant_writes()
    fake.owners_active = [
        Owner("1", "Sample Owner", False),
        *(Owner(owner_id, name, False) for owner_id, name in SAMPLE_OWNERS),
    ]
    day = today or date.today()
    add_sample_hubspot(fake, day)
    add_strategy_tasks(fake, day)  # PLAN-V38: the last meeting's tasks
    add_day_tasks(fake, day)  # PLAN-V41: the demo Admin's tasks for today
    add_promise_tasks(fake, day)  # and a task that kept a promise
    add_missed_people(fake)  # and who didn't pick up
    if made_up:
        from tests.e2e.companies import add_made_up_hubspot

        add_made_up_hubspot(fake, day)
    path = export_file() if export else None
    if path is None:
        return fake
    read = read_export(path)
    groups = {office.label: office.fields for office in load_field_map().offices}
    offices: dict[str, list[Any]] = defaultdict(list)
    for office in read.offices:
        offices[office.hubspot_company_id].append(office)
    for company in read.companies:
        properties: dict[str, str | None] = {
            "name": company.name,
            "domain": company.domain,
            "website": company.website,
            "city": company.city,
            "state": company.state_raw,
            "industry": company.industry,
            "numberofemployees": str(company.employees) if company.employees else None,
        }
        for office in offices[company.hubspot_id]:
            fields = groups.get(office.label, {})
            for column in ("city", "street", "level", "postal_code", "phone"):
                if column in fields:
                    properties[fields[column]] = getattr(office, column)
            if "linkedin_staff" in fields and office.linkedin_staff is not None:
                properties[fields["linkedin_staff"]] = str(office.linkedin_staff)
        fake.add_company(company.hubspot_id, **properties)
    stages = {stage.label.casefold(): stage.id for stage in SALES.stages}
    for deal in read.deals:
        fake.add_deal(
            deal.hubspot_deal_id,
            deal.hubspot_company_id,
            dealname=deal.name,
            dealstage=stages.get((deal.stage or "").casefold()),
            pipeline="default",
        )
    return fake


def build_app(claude: "FakeClaude") -> "FastAPI":
    """The real app, with FakeClaude for runs and for the one-company research route, and the
    fake HubSpot for the connection page and sends."""
    from core.api.app import create_app

    return wire_fakes(create_app(), claude)


def wire_fakes(
    app: "FastAPI",
    claude: "FakeClaude",
    *,
    export: bool = True,
    made_up: bool = False,
    today: date | None = None,
) -> "FastAPI":
    """Gives the app its stand-ins: FakeClaude, the fake HubSpot and the fake Microsoft. The demo
    site wires its own app with this too (`demo/app.py`), with the export left out and its
    made-up companies in (`made_up`). `today` is the day the made-up HubSpot's and Microsoft's
    dates are counted from (today, when not given). Calling it again gives the app new ones."""
    from core.api.deps import claude_dependency

    app.state.claude_provider = lambda: claude
    helper = HelperClaude(claude)  # for Reporting's AI helpers only (PLAN-V35 T5-7)
    app.state.report_claude_provider = lambda: helper
    app.dependency_overrides[claude_dependency] = lambda: claude
    day = today or date.today()
    hubspot = fake_hubspot(export, made_up=made_up, today=day)
    app.state.hubspot_provider = lambda: hubspot
    from apps.calendar.connect import Outlook

    # Calendar (PLAN-V35 Part 6): the real client, answered by the fake Microsoft and its
    # made-up week. With --auth the demo Admin is connected to it (`seed_calendar_sample`).
    app.state.outlook = Outlook(fake_microsoft(day).client())
    return app


def fake_microsoft(today: date) -> Any:
    """The fake Microsoft with the sample fortnight, and the demo person's made-up tokens."""
    from tests.calendar.microsoft_fake import FakeMicrosoft

    fake = FakeMicrosoft()
    fake.email, fake.name = "demo.admin@contour.example", "Demo Admin"
    fake.known_tokens(DEMO_ACCESS, DEMO_REFRESH)
    for event in sample_events(today):
        fake.add_event(**event)
    return fake


def prepare_database(database: str = DATABASE) -> None:
    """Makes the e2e database if needed, migrates it and wipes what runs made."""
    import psycopg
    from psycopg import sql

    from core.cli import migrate
    from core.config import get_settings

    settings = get_settings()
    with psycopg.connect(_conninfo(settings, "postgres"), autocommit=True) as connection:
        exists = connection.execute(
            "SELECT 1 FROM pg_database WHERE datname = %s", (database,)
        ).fetchone()
        if exists is None:
            connection.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(database)))
    migrate()
    with psycopg.connect(_conninfo(settings, database), autocommit=True) as connection:
        connection.execute(f"TRUNCATE {', '.join(WIPED_TABLES)} CASCADE")
        connection.execute("DROP SCHEMA IF EXISTS langgraph CASCADE")


def _conninfo(settings: Any, database: str) -> str:
    from psycopg.conninfo import make_conninfo

    return make_conninfo(
        host=settings.postgres_host,
        port=settings.postgres_port,
        user=settings.postgres_user,
        password=settings.postgres_password.get_secret_value(),
        dbname=database,
        connect_timeout=5,
    )


async def load_hubspot() -> str:
    """Loads the HubSpot export and rebuilds the company profiles."""
    from core.db.engine import get_engine, get_sessionmaker
    from core.hubspot.importer import read_export
    from core.hubspot.profiles import rebuild_profiles
    from core.hubspot.service import save_export
    from core.memory.embedder import get_embedder

    path = export_file()  # never in demo mode (PLAN-V39 choice 9)
    if path is None:
        return f"No HubSpot export at {EXPORT}: matching and look-alikes will be empty."
    export = await asyncio.to_thread(read_export, path)
    try:
        async with get_sessionmaker()() as session:
            result = await save_export(session, export)
        async with get_sessionmaker()() as session:
            profiles = await rebuild_profiles(session, get_embedder())
    finally:
        await get_engine().dispose()
    return f"Loaded {result.companies} HubSpot companies and {profiles} profiles."


def demo_password() -> str:
    """Four different random words with dashes: easy to type, and it passes the rules (a repeated
    word would be refused as a repeated chunk). New every start."""
    import secrets

    return "-".join(secrets.SystemRandom().sample(DEMO_WORDS, 4))


async def make_demo_admin(password: str) -> str:
    """Makes the demo Admin in the e2e database (the tables were just wiped). It is Pat Sample in
    HubSpot (`DEMO_OWNER`), so the Dashboards' Just me shows numbers, and the project manager of
    two of Ops' made-up jobs, so Today shows their lines."""
    from datetime import UTC, datetime

    from core.auth import admin
    from core.db.engine import get_engine, get_sessionmaker

    try:
        async with get_sessionmaker()() as db:
            user = await admin.create_admin(
                db,
                email=DEMO_EMAIL,
                username=DEMO_USERNAME,
                name="Demo Admin",
                password=password,
                now=datetime.now(UTC),
                role="platform_admin",
            )
            user.hubspot_owner_id = DEMO_OWNER
            user.hubspot_owner_matched_by = "person"
            await give_ops_jobs(db, user.id)
            await db.commit()
    finally:
        await get_engine().dispose()
    return f"Made the demo Admin {user.email} (or the username {user.username})."


async def add_samples(
    admin_email: str | None = None, *, only: Collection[str] | None = None
) -> list[str]:
    """Adds the made-up samples to this backend's database (`samples.fill`), printing each line
    as it comes. `admin_email` is the demo Admin (with --auth). The made-up HubSpot companies
    are the demo site's own (PLAN-V39 T2-2): here they are left out unless `only` names them,
    so this backend starts with the samples it always had. Run it on a loop of its own: it
    closes the connection pool behind it."""
    from core.db.engine import get_engine, get_sessionmaker

    try:
        return await samples.fill(
            get_sessionmaker(),
            today=date.today(),
            now=datetime.now(UTC),
            admin_email=admin_email,
            only=only,
            without=("companies",) if only is None else (),
            say=lambda line: print(line, file=sys.stderr),
        )
    finally:
        await get_engine().dispose()


async def serve(app: "FastAPI") -> None:
    import uvicorn

    from core.config import get_settings

    settings = get_settings()
    config = uvicorn.Config(
        app, host="127.0.0.1", port=settings.api_port, log_config=None, ws="none"
    )
    await uvicorn.Server(config).serve()


def serve_perf() -> int:
    """Serves the perf database as it is: no wipe, no seeding (PLAN-V7 A2)."""
    import psycopg

    from core.config import get_settings
    from core.runtime import loop_factory

    use_e2e_database(database=PERF_DATABASE)
    settings = get_settings()
    with psycopg.connect(_conninfo(settings, "postgres"), autocommit=True) as connection:
        found = connection.execute(
            "SELECT 1 FROM pg_database WHERE datname = %s", (PERF_DATABASE,)
        ).fetchone()
    if found is None:
        raise SystemExit(
            f"No {PERF_DATABASE} yet. Make it first: uv run python -m tests.e2e.perf_seed"
        )
    app = build_app(fake_claude(date.today()))
    print(f"Fake backend on the perf database {PERF_DATABASE}.", file=sys.stderr)
    asyncio.run(serve(app), loop_factory=loop_factory())
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="The fake backend for the website.")
    parser.add_argument(
        "--hubspot-ok",
        action="store_true",
        help="Allow HubSpot watchlist runs (the names only reach the FakeClaude).",
    )
    parser.add_argument(
        "--auth",
        action="store_true",
        help="Turn sign-in on and make a demo Admin. Its password is printed once.",
    )
    parser.add_argument(
        "--perf",
        action="store_true",
        help="Serve the big perf database as it is (see tests.e2e.perf_seed). Sign-in is off.",
    )
    args = parser.parse_args(argv)
    if args.perf and args.auth:
        raise SystemExit("--perf runs without sign-in: leave out --auth.")
    if args.perf:
        return serve_perf()
    use_e2e_database(hubspot_ok=args.hubspot_ok, auth=args.auth)

    from core.runtime import loop_factory

    prepare_database()
    print(asyncio.run(load_hubspot(), loop_factory=loop_factory()), file=sys.stderr)
    if args.auth:
        password = demo_password()
        print(asyncio.run(make_demo_admin(password), loop_factory=loop_factory()), file=sys.stderr)
        print(f"Sign in with the password: {password}", file=sys.stderr)  # a throwaway one
    # Every sample, in `samples.STEPS`' order. The demo Admin's own come only with --auth.
    asyncio.run(add_samples(DEMO_EMAIL if args.auth else None), loop_factory=loop_factory())
    app = build_app(fake_claude(date.today()))
    print(f"Fake backend on http://127.0.0.1:8000 (database {DATABASE}).", file=sys.stderr)
    asyncio.run(serve(app), loop_factory=loop_factory())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
