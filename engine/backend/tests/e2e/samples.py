"""The made-up samples: one home for the fake backend and the demo site (PLAN-V39 T2-1).

Everything here is made up. Each part of the website gets something to show: a lead with Signal
Hire details, research reports, deals, growth numbers, the Dashboards' numbers, Ops' jobs,
claims, card statements, the AI helpers' rows and the Strategy meeting's week. What each one
holds is told in `tests/e2e/serve.py`, at the top.

**`fill` owns the order.** `STEPS` lists each sample once, with the samples it needs before it.
The fake backend (`tests/e2e/serve.py`, at its start) and the demo site (`demo/samples.py`, at
its start and at each reset) both call `fill`, so they show the same samples. **A new plan adds
its sample here once:** a function that writes it, and one line in `STEPS`.

**It runs inside any event loop.** `fill` takes the sessions to write with, makes no loop of its
own and closes no connection pool, so a running app can call it (the demo's reset does).

**The "demo Admin"** is the person the samples give their own claims, Ops jobs, calendar and
Strategy projects to: `admin_email`. The fake backend names its `--auth` account; the demo site
names its Platform admin. None leaves those samples out.

Nothing heavy is imported at the top: the fake backend sets its database's name before anything
reads the settings.
"""

import asyncio
import json
import uuid
from collections.abc import Awaitable, Callable, Collection, Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any

# The demo Admin's made-up Outlook tokens: the fake Microsoft is all that ever answers them.
DEMO_ACCESS, DEMO_REFRESH = "access-demo-made-up", "refresh-demo-made-up"
DEMO_EVENT = "evt-demo-booked"  # the one event of the sample week that was booked here


# The Deals tab's made-up deals (PLAN-V29 T5-5): their ids are far from the export's.
SAMPLE_OWNERS = (("990000001", "Sam Example"), ("990000002", "Alex Example"))
SAMPLE_COMPANIES = (
    ("990000101", "Northwind"),
    ("990000102", "Sample Logistics Pty Ltd"),
    ("990000103", "Sample Freight Pty Ltd"),
)
SAMPLE_DEALS = ("990000501", "990000502", "990000503")  # red, amber, green
# PLAN-V30 T1-1: Sample Freight's website in our copy, so its saved growth snapshot is found. A
# reserved domain (example.com), so no link can lead to a real company's site.
SAMPLE_SITES = {"990000103": "samplefreight.example.com"}
# PLAN-V40: the people at those companies, (id, company, name, job title). A name and a job title
# only, never an email or a phone. The calls and meetings below carry their ids, so "People
# reached" and "A senior person" can be judged. None is linked to a deal: with any deal's contacts
# in our copy, every other made-up deal (Reporting's, Key projects') would flag "No contacts on
# the deal", and its rating would change.
SAMPLE_PEOPLE = (
    ("990000601", "990000101", "Dana Sample", "Office Manager"),
    ("990000602", "990000102", "Tom Sample", "Operations Manager"),
    ("990000603", "990000102", "Priya Sample", "Chief Financial Officer"),
    ("990000604", "990000103", "Ari Sample", "Managing Director"),
    ("990000605", "990000103", "Bea Sample", "Office Manager"),
)
DANA, TOM, PRIYA, ARI, BEA = (person for person, *_ in SAMPLE_PEOPLE)
# Their calls: (id, company, who made it, the person, days ago, HubSpot's outcome, the note).
# Only a "Connected" one counts as a real contact.
SAMPLE_CALLS = (
    (
        "990000301",
        "990000102",
        0,
        TOM,
        3,
        "Connected",
        "They like our design, but another fitout firm is pitching. We spoke to their "
        "operations lead as well.",
    ),
    (
        "990000311",
        "990000102",
        0,
        PRIYA,
        9,
        "Connected",
        "Their CFO says they must be in before their lease ends. She wants the cost by floor.",
    ),
    (
        "990000312",
        "990000101",
        0,
        DANA,
        40,
        "Connected",
        "They are waiting on head office before they pick a fitout firm.",
    ),
    ("990000313", "990000101", 0, DANA, 12, "No answer", None),
    ("990000314", "990000103", 1, ARI, 2, "Connected", "Ari wants a site visit next week."),
    ("990000315", "990000103", 1, BEA, 16, "Connected", "Bea sent their floor plans."),
)
# Their meetings: (id, company, whose it is, the people on it, days ago, title, HubSpot's
# outcome). Red's was cancelled, so it has none held: "No meeting in 90 days".
SAMPLE_MEETINGS = (
    ("990000321", "990000102", 0, (TOM, PRIYA), 8, "Level 3 walk-through", "COMPLETED"),
    ("990000322", "990000103", 1, (ARI, BEA), 12, "Design workshop", "COMPLETED"),
    ("990000323", "990000103", 1, (ARI,), 26, "First meeting", "COMPLETED"),
    ("990000324", "990000101", 0, (DANA,), 30, "Design presentation", "CANCELED"),
)
# The amber deal's company must move before its close date (60 days ahead): the check "The close
# date is after their lease ends", and the line of its review that doesn't match HubSpot.
SAMPLE_LEASE = ("990000102", 45)  # (company, days until its lease ends)
SAMPLE_PIPELINE = "default"
SAMPLE_STAGES = (  # (id, label, closed, order): the fake HubSpot's Sales Pipeline
    ("34700939", "Unqualified Information Deal", False, 0),
    ("presentationscheduled", "Qualified Deal", False, 3),
    ("closedwon", "Ordered - Contract Signed", True, 12),
)


def sample_deal_rows(today: date) -> list[dict[str, Any]]:
    """The three made-up deals as our copy keeps them: red (six flags), amber (a strong
    incumbent named) and green (nothing to flag). Created in HubSpot 120, 3 and 30 days ago, so
    the Deals list's newest first (PLAN-V31 T5-1) is amber, green, then red.

    PLAN-V40: each has when its fields last changed (`field_changed_at`), so the gaps show. Red's
    deal overview last changed 100 days ago ("Not updated for a while": the limit is 90) and two
    fields are missing; amber misses its deal overview; green has every field, changed lately."""
    red, amber, green = SAMPLE_DEALS
    (sam, _), (alex, _) = SAMPLE_OWNERS
    base = {"pipeline": "Sales Pipeline", "pipeline_id": SAMPLE_PIPELINE, "source": "api"}

    def changed(**days: int) -> dict[str, str]:
        """Each field's last change, that many days ago, as our copy keeps it."""
        return {name: _at(today - timedelta(days=ago)).isoformat() for name, ago in days.items()}

    return [
        base
        | {
            "hubspot_deal_id": red,
            "hubspot_company_id": SAMPLE_COMPANIES[0][0],
            "name": "Northwind - Fitout",
            "stage": "Qualified Deal",
            "stage_id": "presentationscheduled",
            "amount_aud": 450_000,
            "close_date": today - timedelta(days=20),
            "owner": "Sam Example",
            "owner_id": sam,
            "last_contacted": today - timedelta(days=40),
            "next_step": None,
            "stage_entered_at": _at(today - timedelta(days=70)),
            "contacts_count": 1,
            "custom_fields": {"deal_overview": "A fitout of their Melbourne office."},
            "field_changed_at": changed(deal_overview=100, amount=120, close_date=120),
            "created_in_hubspot": today - timedelta(days=120),
        },
        base
        | {
            "hubspot_deal_id": amber,
            "hubspot_company_id": SAMPLE_COMPANIES[1][0],
            "name": "Sample Logistics - Level 3",
            "stage": "Qualified Deal",
            "stage_id": "presentationscheduled",
            "amount_aud": 180_000,
            "close_date": today + timedelta(days=60),
            "owner": "Sam Example",
            "owner_id": sam,
            "last_contacted": today - timedelta(days=3),
            "next_step": "Send the floor plan",
            "stage_entered_at": _at(today - timedelta(days=10)),
            "contacts_count": 3,
            "custom_fields": {"decision_maker_tagged": "Yes", "strong_incumbent": "Yes"},
            "field_changed_at": changed(next_step=3, amount=3, close_date=3),
            "created_in_hubspot": today - timedelta(days=3),
        },
        base
        | {
            "hubspot_deal_id": green,
            "hubspot_company_id": SAMPLE_COMPANIES[2][0],
            "name": "Sample Freight - New office",
            "stage": "Unqualified Information Deal",
            "stage_id": "34700939",
            "amount_aud": None,
            "close_date": today + timedelta(days=90),
            "owner": "Alex Example",
            "owner_id": alex,
            "last_contacted": today - timedelta(days=2),
            "next_step": "Book the site visit",
            "stage_entered_at": _at(today - timedelta(days=5)),
            "contacts_count": 2,
            "custom_fields": {
                "decision_maker_tagged": "Yes",
                "strong_incumbent": "No",
                "deal_overview": "A new office in Melbourne for about 40 people.",
            },
            "field_changed_at": changed(next_step=2, deal_overview=30, close_date=30),
            "created_in_hubspot": today - timedelta(days=30),
        },
    ]


def _at(day: date) -> Any:
    from datetime import UTC, datetime, time

    return datetime.combine(day, time(1, 0), tzinfo=UTC)


def sample_review(deal_id: str, today: date) -> Any:
    """A ready review of the amber deal in PLAN-V40's form, as the FakeClaude would write it and
    the rules would keep it: the verdict (the word from the checks, the sentence with its
    sources), three reasons, what it read, this week's action, the next steps, the questions for
    the next call and for the deal's owner, the missing deal overview's line, a close date that
    doesn't match the calls, a fill from the newest call, and an email."""
    from datetime import UTC, datetime
    from decimal import Decimal

    from apps.companies.deals.models import DealReview
    from apps.companies.deals.review import (
        ReviewAction,
        ReviewBody,
        ReviewEmail,
        ReviewFill,
        ReviewLine,
        ReviewMismatch,
        ReviewMissing,
        ReviewSource,
        ReviewStep,
        ReviewVerdict,
    )
    from apps.companies.deals.verdict import based_on, short_day

    called = today - timedelta(days=3)  # C1: Sam with Tom
    earlier = today - timedelta(days=9)  # C2: Sam with Priya
    close = today + timedelta(days=60)  # the amber deal's close date in HubSpot
    lease = today + timedelta(days=SAMPLE_LEASE[1])
    body = ReviewBody(
        verdict=ReviewVerdict(
            word="needs_a_look",  # the checks' rating: amber
            text="They like our design, but another fitout firm is pitching and the timing is "
            "tight.",
            sources=["C1", "C2"],
            from_checks=False,
            thin=False,
        ),
        reasons=[
            ReviewLine(text="Another fitout firm is pitching for the job.", sources=["C1", "F9"]),
            ReviewLine(
                text="They must be in before their lease ends, sooner than HubSpot's close date.",
                sources=["C2", "F15"],
            ),
            ReviewLine(
                text="We have reached two people this month, their CFO among them.",
                sources=["C2", "F14"],
            ),
        ],
        based_on=based_on(calls=2, meetings=1, report_on=None),
        this_week=ReviewAction(
            text="Call this week to ask who the other fitout firm is, and what they offered: "
            "they are pitching against us now.",
            sources=["F13", "C1"],
            kind="call",
        ),
        next_steps=[
            ReviewStep(
                text="Send the floor plan for level 3 by Friday.",
                sources=["F6"],
                kind="email",
                why="It is the deal's next step in HubSpot.",
            ),
            ReviewStep(
                text="Book a site visit with their operations lead.",
                sources=["C1"],
                kind="task",
                why="We spoke to their operations lead on the last call.",
            ),
        ],
        ask_next=[
            ReviewLine(text="Who else is pitching, and what did they offer?", sources=["C1"]),
            ReviewLine(text="When will they decide on level 3?", sources=["F2"]),
        ],
        missing=[
            ReviewMissing(
                text="No call says what the deal covers yet.",
                sources=["C1"],
                field="deal_overview",
            )
        ],
        doesnt_match=[
            ReviewMismatch(
                field="close_date",
                label="Close date",
                text=f"HubSpot says {short_day(close)}. On the {short_day(earlier)} call their "
                f"CFO said they must be in before the lease ends on {short_day(lease)}.",
                sources=["C2"],
            )
        ],
        ask_owner=[
            ReviewLine(
                text="Who is the other fitout firm, and what do we know about their offer?",
                sources=["C1"],
            ),
            ReviewLine(
                text="Can we finish before their lease ends, and should the close date move?",
                sources=["C2", "F15"],
            ),
            ReviewLine(text="Does their CFO sign this off, or someone above?", sources=["C2"]),
        ],
        fills=[
            ReviewFill(
                field="second_contact_talked_to",
                label="Second contact talked to",
                value="Yes",
                source="C1",
                call_id="990000301",
                called_on=called,
            )
        ],
        email=ReviewEmail(
            subject="Level 3 floor plan",
            subject_sources=["F6"],
            lines=[
                ReviewLine(text="Hi, thanks for your time on the phone this week.", sources=["C1"]),
                ReviewLine(
                    text="As promised, the floor plan for level 3 is attached.", sources=["F6"]
                ),
                ReviewLine(
                    text="Could we visit the site next week to walk through it?", sources=["C1"]
                ),
            ],
        ),
    )
    sources = [
        ReviewSource(id="C1", kind="call", label="HubSpot call", date=called, who="Sam Example"),
        ReviewSource(id="C2", kind="call", label="HubSpot call", date=earlier, who="Sam Example"),
        ReviewSource(id="F2", kind="deal", label="HubSpot: deal"),
        ReviewSource(id="F6", kind="deal", label="HubSpot: next step"),
        ReviewSource(id="F9", kind="deal", label="HubSpot: field"),
        ReviewSource(id="F13", kind="checks", label="Deal checks"),
        ReviewSource(id="F14", kind="checks", label="Deal checks"),
        ReviewSource(id="F15", kind="checks", label="Deal checks"),
    ]
    return DealReview(
        hubspot_deal_id=deal_id,
        status="ready",
        facts={
            "deal": 15,
            "calls": 2,
            "report": 0,
            "names_ok": False,
            "rating": "amber",
            "flags": 1,
            "meetings": 1,
            "thin": False,
        },
        review=body.model_dump(mode="json"),
        sources=[source.model_dump(mode="json") for source in sources],
        report_used=False,
        cost_usd=Decimal("0.02"),
        finished_at=datetime.now(UTC),
    )


async def add_sample_deals(session: Any, today: date) -> list[str]:
    """The Deals tab's made-up deals in our copy: their owners, companies, the Sales Pipeline's
    stages, and a ready review of the amber one. PLAN-V40: the people at their companies, their
    calls and meetings, and the amber company's lease end, so both scores and every check can be
    judged. Written afresh on every start. Returns the deals' ids."""
    from datetime import UTC, datetime, time

    from sqlalchemy import delete
    from sqlalchemy.dialects.postgresql import insert

    from core.hubspot.models import (
        HubSpotCall,
        HubSpotCompany,
        HubSpotContact,
        HubSpotDeal,
        HubSpotDealStage,
        HubSpotMeeting,
        HubSpotOffice,
        HubSpotOwner,
    )

    companies = [company_id for company_id, _ in SAMPLE_COMPANIES]
    people = [person for person, *_ in SAMPLE_PEOPLE]
    meetings = [meeting for meeting, *_ in SAMPLE_MEETINGS]
    await session.execute(delete(HubSpotCall).where(HubSpotCall.hubspot_company_id.in_(companies)))
    await session.execute(delete(HubSpotMeeting).where(HubSpotMeeting.hubspot_id.in_(meetings)))
    await session.execute(delete(HubSpotContact).where(HubSpotContact.hubspot_id.in_(people)))
    # An office goes with its company.
    await session.execute(delete(HubSpotCompany).where(HubSpotCompany.hubspot_id.in_(companies)))
    for owner_id, name in SAMPLE_OWNERS:
        owner = insert(HubSpotOwner).values(owner_id=owner_id, name=name, archived=False)
        await session.execute(
            owner.on_conflict_do_update(
                index_elements=[HubSpotOwner.owner_id], set_={"name": name, "archived": False}
            )
        )
    for stage_id, label, closed, order in SAMPLE_STAGES:
        stage = insert(HubSpotDealStage).values(
            pipeline_id=SAMPLE_PIPELINE,
            stage_id=stage_id,
            pipeline="Sales Pipeline",
            label=label,
            display_order=order,
            closed=closed,
        )
        await session.execute(
            stage.on_conflict_do_update(
                index_elements=[HubSpotDealStage.pipeline_id, HubSpotDealStage.stage_id],
                set_={"label": label, "closed": closed, "display_order": order},
            )
        )
    session.add_all(
        HubSpotCompany(
            hubspot_id=company_id,
            name=name,
            city="Melbourne",
            domain=SAMPLE_SITES.get(company_id),
            source="api",
        )
        for company_id, name in SAMPLE_COMPANIES
    )
    await session.flush()
    session.add_all(HubSpotDeal(**row) for row in sample_deal_rows(today))

    def at(days_ago: int) -> datetime:
        return datetime.combine(today - timedelta(days=days_ago), time(1, 0), tzinfo=UTC)

    session.add_all(
        HubSpotContact(hubspot_id=person, hubspot_company_id=company, name=name, job_title=title)
        for person, company, name, title in SAMPLE_PEOPLE
    )
    session.add_all(
        HubSpotCall(
            hubspot_id=call,
            hubspot_company_id=company,
            hubspot_contact_id=person,
            called_at=at(days),
            outcome=outcome,
            owner=SAMPLE_OWNERS[owner][1],
            owner_id=SAMPLE_OWNERS[owner][0],
            note=note,
        )
        for call, company, owner, person, days, outcome, note in SAMPLE_CALLS
    )
    session.add_all(
        HubSpotMeeting(
            hubspot_id=meeting,
            hubspot_company_id=company,
            contact_ids=list(on_it),
            owner_id=SAMPLE_OWNERS[owner][0],
            title=title,
            starts_at=at(days),
            ends_at=at(days) + timedelta(hours=1),
            outcome=outcome,
        )
        for meeting, company, owner, on_it, days, title, outcome in SAMPLE_MEETINGS
    )
    lease_company, lease_days = SAMPLE_LEASE
    session.add(
        HubSpotOffice(
            hubspot_company_id=lease_company,
            label="Melbourne",
            city="Melbourne",
            lease_expiry=today + timedelta(days=lease_days),
        )
    )
    await session.flush()
    session.add(sample_review(SAMPLE_DEALS[1], today))
    await session.commit()
    return list(SAMPLE_DEALS)


def add_sample_hubspot(fake: Any, today: date) -> None:
    """The made-up deals in the fake HubSpot, with their fields' kinds, so "Update HubSpot" can
    preview and fill them (the fake key may write deals)."""
    from tests.core.hubspot_fake import deal_definitions

    fake.grant_deal_writes()
    fake.deal_fields = deal_definitions()
    for company_id, name in SAMPLE_COMPANIES:
        fake.add_company(
            company_id, name=name, city="Melbourne", domain=SAMPLE_SITES.get(company_id)
        )
    for row in sample_deal_rows(today):
        fake.add_deal(
            row["hubspot_deal_id"],
            row["hubspot_company_id"],
            dealname=row["name"],
            dealstage=row["stage_id"],
            pipeline=SAMPLE_PIPELINE,
            closedate=row["close_date"].isoformat(),
            hubspot_owner_id=row["owner_id"],
        )


def sample_events(today: date) -> list[dict[str, Any]]:
    """A made-up fortnight in Outlook, in Melbourne's time: a short catch-up each working day
    at our office, one client meeting across town (booked here), one online, a tentative one
    and a day off. Free times and the week view have something to work around."""
    from zoneinfo import ZoneInfo

    zone = ZoneInfo("Australia/Melbourne")
    monday = today - timedelta(days=today.weekday())

    def at(day: date, hour: int, minute: int = 0) -> datetime:
        return datetime(day.year, day.month, day.day, hour, minute, tzinfo=zone).astimezone(UTC)

    found: list[dict[str, Any]] = []
    for week in (0, 1):
        first = monday + timedelta(days=7 * week)
        for offset in range(5):
            day = first + timedelta(days=offset)
            found.append(
                {
                    "subject": "Team catch-up",
                    "start": at(day, 9),
                    "end": at(day, 9, 30),
                    "place": "Contour office",
                }
            )
        found += [
            {
                "subject": "Sample Logistics and Contour",
                "start": at(first + timedelta(days=1), 10),
                "end": at(first + timedelta(days=1), 11),
                "place": "Level 3, 1 Sample Street, Richmond",
                **({"id": DEMO_EVENT} if week == 0 else {}),
            },
            {
                "subject": "Northwind: design review",
                "start": at(first + timedelta(days=2), 14),
                "end": at(first + timedelta(days=2), 15),
                "place": "Microsoft Teams Meeting",
                "online": True,
            },
            {
                "subject": "Supplier lunch (to be confirmed)",
                "start": at(first + timedelta(days=3), 12),
                "end": at(first + timedelta(days=3), 13),
                "show_as": "tentative",
            },
        ]
    friday = monday + timedelta(days=11)  # next week's Friday: a day off, all day
    found.append(
        {
            "subject": "Day off",
            "start": datetime(friday.year, friday.month, friday.day, tzinfo=UTC),
            "end": datetime(friday.year, friday.month, friday.day, tzinfo=UTC) + timedelta(days=1),
            "all_day": True,
            "show_as": "oof",
        }
    )
    return found


SIGNALHIRE_SAMPLE = "Sample Headcount"
STOCK_NAME = "Acme"  # the company the tests' stock facts are written about


def under_its_own_name(model: Any, company: str) -> Any:
    """The stock facts' sentences, said about `company`: where one names the stock company, it
    names this one (PLAN-V39 T4-3: a sample's lead card named another company). Only the
    sentences change: a page's address is in small letters and keeps its own words."""
    if STOCK_NAME.casefold() in company.casefold():
        return model
    name = json.dumps(company, ensure_ascii=False)[1:-1]
    return type(model).model_validate_json(model.model_dump_json().replace(STOCK_NAME, name))


async def research_signalhire_sample(session: Any, embedder: Any, today: date) -> Any:
    """Researches one made-up company that a fake Signal Hire knows. Signal Hire gives it company
    details, two senior people and 285 people on file in Melbourne, about 570 staff, while the
    research found 250 on a web page: the two are far apart, so the card shows a flag. Signal Hire
    is on for this one research only, whatever the real rules say. Returns the lead card."""
    from apps.lead_finder.fields import DecisionMaker
    from apps.lead_finder.research import ResearchRequest, research_company
    from apps.lead_finder.rules import load_rules
    from core.config import get_settings
    from core.signalhire.client import CompanyInfo, CompanyRef, Office
    from tests.lead_finder.samples import (
        FakeClaude,
        FakeSignalHire,
        fact,
        make_facts,
        rules_with_signalhire,
        sample_who_they_are,
    )

    website = "sampleheadcount.example.com"  # a reserved name: it leads nowhere
    about = f"https://{website}/about"  # FakeClaude's notes cite the company's own site here
    facts = make_facts(
        name=SIGNALHIRE_SAMPLE,
        website=fact(website, about),
        city=fact("Melbourne"),
        staff_in_city=fact(250, about),
        office_m2=fact(None),
        local_team_runs_project=fact(True, about),
        decision_makers=[
            DecisionMaker(
                name="Robin Sample",
                role="Chief Operating Officer",
                source_url=about,
                source_date=None,
            )
        ],
        summary=f"{SIGNALHIRE_SAMPLE} is a sample company. A fake Signal Hire gives it company "
        "details, senior people and a staff number far from the research's own.",
        who_they_are=sample_who_they_are(SIGNALHIRE_SAMPLE),  # PLAN-V32 T3-2
    )
    facts = under_its_own_name(facts, SIGNALHIRE_SAMPLE)
    claude = FakeClaude(company_facts={SIGNALHIRE_SAMPLE.casefold(): facts}, reserved_sites=True)
    ref = CompanyRef(id=9, slug="sample-headcount", name=SIGNALHIRE_SAMPLE)
    info = CompanyInfo(
        name=SIGNALHIRE_SAMPLE,
        website=website,
        industry="Software Development",
        staff_count=1200,
        staffing_company=False,
        linkedin_id=None,  # no LinkedIn page: a made-up number could be a real company's
        offices=(
            Office("Melbourne", "Victoria", "Australia", True),
            Office("Sydney", "New South Wales", "Australia", False),
        ),
    )
    signalhire = FakeSignalHire([ref], info=info, people=285)
    request = ResearchRequest(company=SIGNALHIRE_SAMPLE, city="Melbourne", website=website)
    return await research_company(
        session,
        embedder,
        claude,
        rules_with_signalhire(load_rules()),
        get_settings(),
        request,
        today,
        signalhire=signalhire,
    )


# --- Research reports (PLAN-V29 T3-3) ----------------------------------------------------------

OLDER_REPORT = "Sample Logistics Pty Ltd"
FAILED_REPORT = "Sample Allied Clinics"
REPORT_AGE_DAYS = 45  # older than research_reuse_days (30): the tab says how old it is


def sample_reports(now: datetime) -> list[Any]:
    """Two made-up reports for the Research tab, not saved: one older than the days a report stays
    fresh, with its facts, signs, Why now and findings, and one that didn't finish, with why. Each
    has every field the table's checks need (`ResearchReport`'s constraints). Nobody started them:
    sign-in is off in the fake backend."""
    from apps.companies.research.keys import Company, city_key, name_key
    from apps.companies.research.models import ResearchReport
    from apps.companies.research.words import failed_because
    from core.company_leads import CompanyReport

    finished = now - timedelta(days=REPORT_AGE_DAYS)
    # A reserved domain (example.com), so no link can lead to a real company's site.
    older = Company.of(OLDER_REPORT, city="Melbourne", website="samplelogistics.example.com")
    site = "https://samplelogistics.example.com"
    body = CompanyReport.model_validate(
        {
            "lead_id": uuid.uuid5(uuid.NAMESPACE_URL, f"{site}/sample-report"),
            "company": OLDER_REPORT,
            "domain": older.domain,
            "city": "Melbourne",
            "industry": "Transport and logistics",
            "result": "pass",
            "result_label": "Pass",
            "tier": "B",
            "score": 64,
            "summary": f"{OLDER_REPORT} is a sample company: it is hiring drivers and planners, "
            "and its Melbourne lease ends in 2027.",
            "facts": [
                {
                    "key": "staff_in_city",
                    "label": "Staff in the city",
                    "value": "180",
                    "source": "web",
                    "source_url": f"{site}/about",
                    "certainty": "confirmed",
                },
                {
                    "key": "office_m2",
                    "label": "Office size",
                    "value": "About 1,800 m²",
                    "source": "web",
                    "source_url": f"{site}/about",
                    "certainty": "estimated",
                },
            ],
            "signs": [
                {
                    "kind": "fast_growth",
                    "label": "Fast growth",
                    "what_happened": f"{OLDER_REPORT} is hiring 30 staff in Melbourne.",
                    "date": (finished - timedelta(days=20)).date().isoformat(),
                    "strength": "high",
                    "points": 18,
                    "source": "web",
                    "source_url": f"{site}/careers",
                    "checked": True,
                },
                {
                    "kind": "lease_ending",
                    "label": "Lease ending",
                    "what_happened": "Its Melbourne lease ends in 2027.",
                    "date": "2027-03",
                    "strength": "medium",
                    "points": 8,
                    "source": "web",
                    "source_url": f"{site}/news",
                    "checked": False,
                },
            ],
            "why_now": {
                "reason": "It is growing, and its lease ends within two years.",
                "likely_next": "It looks at bigger offices next year.",
                "ask": ["Where will the new team sit?"],
                "when": "Lease ends March 2027.",
                "size": "About 1,800 m², estimated.",
                "confidence": "medium",
                "missing": ["Who runs the move"],
                "links": [f"{site}/careers"],
            },
            "findings": [
                {
                    "text": f"{OLDER_REPORT} opened a second depot in 2025.",
                    "url": f"{site}/news",
                    "published": (finished - timedelta(days=60)).date().isoformat(),
                    "angle": "property",
                    "from_memory": False,
                }
            ],
            "researched_at": finished,
        }
    )
    failed = Company.of(FAILED_REPORT, city="Adelaide")

    def row(company: Any, **values: Any) -> Any:
        return ResearchReport(
            company_key=company.key,
            company_name=company.name,
            city=company.city,
            domain=company.domain,
            hubspot_id=company.hubspot_id,
            name_key=name_key(company.name),
            city_key=city_key(company.city),
            style="standard",
            **values,
        )

    return [
        row(
            older,
            status="done",
            report=body.model_dump(mode="json"),
            lead_id=body.lead_id,
            result=body.result,
            tier=body.tier,
            score=body.score,
            cost_usd=Decimal("0.391200"),
            created_at=finished - timedelta(minutes=4),
            finished_at=finished,
        ),
        row(
            failed,
            status="failed",
            error=failed_because("Claude's daily limit is reached"),
            cost_usd=Decimal("0.020000"),
            created_at=now - timedelta(days=1, minutes=2),
            finished_at=now - timedelta(days=1),
        ),
    ]


async def fresh_report(session: Any, now: datetime) -> Any | None:
    """Sample Headcount's own report, made from its lead by the Lead Finder's report hook, as a
    research's end makes one: fresh, finished three days ago. None without its lead."""
    from sqlalchemy import select

    from apps.companies.research.keys import Company, city_key, name_key
    from apps.companies.research.models import ResearchReport
    from apps.lead_finder.company_leads import lead_report
    from apps.lead_finder.tables import Lead

    lead_id = await session.scalar(
        select(Lead.id)
        .where(Lead.company == SIGNALHIRE_SAMPLE)
        .order_by(Lead.created_at.desc())
        .limit(1)
    )
    report = await lead_report(session, lead_id) if lead_id is not None else None
    if report is None:
        return None
    company = Company.of(SIGNALHIRE_SAMPLE, city="Melbourne", website=report.domain)
    finished = now - timedelta(days=3)
    return ResearchReport(
        company_key=company.key,
        company_name=company.name,
        city=company.city,
        domain=company.domain,
        hubspot_id=None,
        name_key=name_key(company.name),
        city_key=city_key(company.city),
        status="done",
        style="standard",
        report=report.model_dump(mode="json"),
        lead_id=report.lead_id,
        result=report.result,
        tier=report.tier,
        score=report.score,
        cost_usd=Decimal("0.412000"),
        created_at=finished - timedelta(minutes=5),
        finished_at=finished,
    )


# --- Core Signal's Growth part (PLAN-V30 T1-1) --------------------------------------------------

GROWTH_FULL = "Sample Scaling Pty Ltd"  # full numbers: Australia and 36 months of headcount
GROWTH_NONE = "Sample Steady Pty Ltd"  # Core Signal doesn't know it
GROWTH_FAILED = "Sample Unread Pty Ltd"  # the read timed out
GROWTH_SITES = {
    GROWTH_FULL: "samplescaling.example.com",
    GROWTH_NONE: "samplesteady.example.com",
    GROWTH_FAILED: "sampleunread.example.com",
}


def _month_before(today: date) -> tuple[int, int]:
    """Core Signal's newest month: the one before today's."""
    first = today.replace(day=1) - timedelta(days=1)
    return first.year, first.month


def growth_answer(name: str, website: str, today: date) -> dict[str, Any]:
    """A made-up growing company as Core Signal would answer: 36 months of headcount (180 to
    270), its headcount in Australia (235, 190 a year before) and its job ads rising (16 now)."""
    from tests.core.coresignal_fake import growing_answer

    return growing_answer(
        name,
        website,
        newest=_month_before(today),
        counts=[270 - round(month * 2.5) for month in range(36)],
        in_australia=(235, 190),
        jobs=[16, 14, 12, 11, 9, 8],
    )


async def research_growth_samples(session: Any, embedder: Any, today: date) -> list[Any]:
    """Researches the three made-up companies of the Growth part, each with its own fake Core
    Signal, listed in the rules for these researches only, whatever the real rules say. Returns
    the lead cards: full numbers, none, and a read that failed."""
    from apps.lead_finder.research import ResearchRequest, research_company
    from apps.lead_finder.rules import load_rules
    from core.config import get_settings
    from core.coresignal.client import TIMEOUT_TITLE
    from core.coresignal.errors import CoreSignalTimeout
    from tests.core.coresignal_fake import FakeCoreSignal, rules_with_coresignal
    from tests.lead_finder.samples import FakeClaude, fact, make_facts, sample_who_they_are

    rules = rules_with_coresignal(load_rules())
    slow = CoreSignalTimeout(
        TIMEOUT_TITLE, "It didn't answer in time, and it wasn't asked again in case it had charged."
    )
    fakes = {
        GROWTH_FULL: FakeCoreSignal(
            answers={
                GROWTH_SITES[GROWTH_FULL]: growth_answer(
                    GROWTH_FULL, GROWTH_SITES[GROWTH_FULL], today
                )
            }
        ),
        GROWTH_NONE: FakeCoreSignal(answers={}),
        GROWTH_FAILED: FakeCoreSignal(failure=slow),
    }
    cards = []
    for name, coresignal in fakes.items():
        website = GROWTH_SITES[name]
        about = f"https://{website}/about"
        facts = make_facts(
            name=name,
            website=fact(website, about),
            city=fact("Melbourne"),
            summary=f"{name} is a sample company for the Growth part (Core Signal, all fake).",
            who_they_are=sample_who_they_are(name),  # PLAN-V32 T3-2
        )
        facts = under_its_own_name(facts, name)
        claude = FakeClaude(company_facts={name.casefold(): facts}, reserved_sites=True)
        request = ResearchRequest(company=name, city="Melbourne", website=website)
        cards.append(
            await research_company(
                session,
                embedder,
                claude,
                rules,
                get_settings(),
                request,
                today,
                coresignal=coresignal,
            )
        )
    return cards


# PLAN-V30 T2-3: the big moves the monthly tracking found at Sample Freight, for Today's "Jump on
# this now" lines and My accounts (made up).
SAMPLE_MOVES = (
    ("headcount_jump", "Jump on this now: staff up 18% since 2 Nov (229 to 270)"),
    ("new_leader", "Jump on this now: a new COO"),
)


async def add_hubspot_growth(session: Any, now: datetime) -> str:
    """Sample Freight's snapshot, as the monthly tracking keeps one: by its website in our copy,
    with its HubSpot id. Its company page and call prep then show the Growth part. And the big
    moves the tracking found there (PLAN-V30 T2-3): a "Jump on this now" line in Today."""
    from core.coresignal.changes import ChangeCompany, save_change
    from core.coresignal.growth import save_snapshot
    from core.coresignal.moves import Move
    from core.coresignal.record import read_record

    company_id, name = SAMPLE_COMPANIES[2]
    website = SAMPLE_SITES[company_id]
    record = read_record(growth_answer(name, website, now.date()))
    read_at = now - timedelta(days=5)
    await save_snapshot(
        session,
        domain=website,
        record=record,
        purpose="tracking",
        read_at=read_at,
        hubspot_company_id=company_id,
    )
    leader_day = (read_at - timedelta(days=12)).date()
    await save_change(
        session,
        source="tracking",
        at=read_at,
        company=ChangeCompany(domain=website, hubspot_id=company_id, name=name),
        moves=[
            Move(
                kind="headcount_jump",
                words=SAMPLE_MOVES[0][1],
                on=read_at.date(),
                before=229,
                after=270,
                change_pct=17.9,
                scope="all",
            ),
            Move(
                kind="new_leader",
                words=SAMPLE_MOVES[1][1],
                on=leader_day,
                role="COO",
                title="Chief Operating Officer",
            ),
        ],
    )
    await session.commit()
    return company_id


# --- The Dashboards' made-up numbers (PLAN-V30 T4-1 to T4-3) -------------------------------------

# (owner id, name, HubSpot team id, team name). Their ids are far from the export's.
DASH_OWNERS = (
    ("990000011", "Jo Sample", "990000091", "Sample BD"),
    ("990000012", "Pat Sample", "990000091", "Sample BD"),
    ("990000013", "Kim Sample", "990000092", "Sample Sales"),
    ("990000014", "Lee Sample", "990000092", "Sample Sales"),
)
JO, PAT, KIM, LEE = (owner for owner, _, _, _ in DASH_OWNERS)
DASH_TEAM = "Sample BD"
# The settings the samples save, which the Settings page shows (PLAN-V39 T4-3): the BD team's
# name with the Dashboards' sample, and two AI switches with the Strategy meeting's. The fake
# backend saves them at every start. The demo site's first fill saves them, and its reset
# leaves them as a person set them (`fill`'s `keep_settings`).
STRATEGY_SWITCHES = ("ai_strategy_question_enabled", "ai_strategy_news_enabled")
SAMPLE_SETTINGS = ("bd_team_name", *STRATEGY_SWITCHES)
DEMO_OWNER = PAT  # the demo Admin (--auth) is Pat in HubSpot: Just me shows Pat's numbers
DASH_REP = ("jo.sample@example.test", "josample", "Jo Sample")  # Jo's account: logged a call


async def free_username(session: Any, wanted: str) -> str:
    """A sample person's username: the one they always have, or, when another person holds it,
    the first free one after it ("josample2", then "josample3").

    A sample person is known by their email, which the website can't change or give to anyone
    else: the fill deletes that account and makes it again. A username can be changed on the
    People tab, so a person made by hand can hold the sample's. Their account is never touched,
    and the fill never stops on a taken name (PLAN-V39 T4-3: on the demo site that would break
    every later reset, after the wipe). Call it after the sample's own account is deleted."""
    from sqlalchemy import select

    from core.auth.models import User

    taken = set(
        await session.scalars(
            select(User.username).where(User.username.startswith(wanted, autoescape=True))
        )
    )
    if wanted not in taken:
        return wanted
    number = 2
    while f"{wanted}{number}" in taken:
        number += 1
    return f"{wanted}{number}"


SALES_ID, WHALES_ID = "default", "68405822"
DASH_STAGES = (  # (pipeline id, pipeline, stage id, stage, closed, order): with the deals sample's
    (SALES_ID, "Sales Pipeline", "presentationscheduled", "Qualified Deal", False, 3),
    (SALES_ID, "Sales Pipeline", "990000701", "Strategy Proposal Request", False, 4),
    (SALES_ID, "Sales Pipeline", "990000702", "Proposal Submitted - 50%", False, 8),
    (SALES_ID, "Sales Pipeline", "990000703", "Proposal Submitted - 70%", False, 9),
    (SALES_ID, "Sales Pipeline", "990000704", "Design Engagement", False, 10),
    (SALES_ID, "Sales Pipeline", "closedwon", "Ordered - Contract Signed", True, 12),
    (SALES_ID, "Sales Pipeline", "closedlost", "Closed lost", True, 13),
    (SALES_ID, "Sales Pipeline", "contractsent", "Dissolved", True, 14),
    (SALES_ID, "Sales Pipeline", "990000705", "On Hold", False, 15),
    (WHALES_ID, "Whales Pipeline", "990000711", "Proposal Submitted 50%", False, 5),
    (
        WHALES_ID,
        "Whales Pipeline",
        "990000712",
        "Contract Signed - transfer to main pipeline",
        True,
        8,
    ),
)
# BD's leads: (id, name, owner, days since HubSpot got it, its last contact in days ago).
# Sample Architects has no owner: the Lead Finder sent it.
DASH_LEADS = (
    ("990000201", "Sample Builders", JO, 25, None),  # not called yet
    ("990000202", "Sample Dental Group", PAT, 20, 6),  # called twice, no meeting
    ("990000203", "Sample Studio Co", JO, 12, 4),  # met 4 days ago, no deal yet
    ("990000204", "Sample Engineering", PAT, 9, 8),  # meets in 2 days, its pre-read a draft
    ("990000205", "Sample Legal Partners", JO, 15, 2),  # met, pre-read sent, a deal 2 days ago
    ("990000206", "Sample Media House", JO, 5, 3),  # called in Contour 3 days ago
    ("990000207", "Sample Accounting", PAT, 28, 5),  # met 20 days ago, called since
    ("990000208", "Sample Architects", None, 3, None),  # sent by the Lead Finder, not called
)
# The Sales pipeline's clients: (id, name, its last contact, in days ago; None: never).
DASH_CLIENTS = (
    ("990000221", "Sample Labs", 3),
    ("990000222", "Sample Retail Group", 5),
    ("990000223", "Sample Insurance", 9),
    ("990000224", "Sample Tech", 30),
    ("990000225", "Sample Council", 2),
    ("990000226", "Sample Foods", 7),
    ("990000227", "Sample Hotels", 50),
    ("990000228", "Sample Airline", None),
    ("990000229", "Sample Bank", 20),
    ("990000230", "Sample Clinic", 2),
    ("990000231", "Sample Property Group", 40),
    ("990000232", "Sample Transport", 30),
    ("990000233", "Sample Energy Co", 60),
    ("990000234", "Sample Logistics West", 75),
)
# (id, company, owner, days ago). Kim's call counts for everyone, not the BD team.
DASH_CALLS = (
    ("990000401", "990000202", PAT, 18),
    ("990000402", "990000202", PAT, 6),
    ("990000403", "990000203", JO, 11),
    ("990000404", "990000204", PAT, 8),
    ("990000405", "990000205", JO, 14),
    ("990000406", "990000207", PAT, 26),
    ("990000407", "990000221", PAT, 3),
    ("990000408", "990000225", KIM, 2),
    ("990000409", "990000207", PAT, 5),
)
# (id, company, owner, days from today: below 0 is past, cancelled)
DASH_MEETINGS = (
    ("990000301", "990000203", JO, -4, False),
    ("990000302", "990000204", PAT, 2, False),
    ("990000303", "990000205", JO, -7, False),
    ("990000304", "990000207", PAT, -20, False),
    ("990000305", "990000201", JO, 5, True),
    ("990000306", "990000225", KIM, 3, False),
)
DASH_DEALS = tuple(f"9900005{n:02}" for n in range(21, 36))


def sample_dashboard_deals(today: date) -> list[dict[str, Any]]:
    """The made-up deals, as our copy keeps them: dates relative to today, so the quarter always
    has some won, some due by its end, one late, two quiet and one on hold."""
    from apps.dashboards.quarters import quarter_end, quarter_start

    start, end = quarter_start(today), quarter_end(today)
    gone = (today - start).days

    def due(days: int) -> date:  # a close date by the quarter's end
        return min(today + timedelta(days=days), end)

    def won_at(share: float) -> date:  # a day this quarter, before today
        return start + timedelta(days=int(gone * share))

    names = {owner: name for owner, name, _, _ in DASH_OWNERS}
    labels = {(pipe, stage): (label, name) for pipe, label, stage, name, _, _ in DASH_STAGES}
    rows = [  # (id, company, deal, owner, pipeline, stage, amount, close date, more)
        (21, 205, "Sample Legal Partners - Fitout", JO, SALES_ID, "presentationscheduled",
         350_000, due(40), {"created_in_hubspot": today - timedelta(days=2)}),
        (22, 221, "Sample Labs - New office", PAT, SALES_ID, "presentationscheduled", 300_000,
         due(18), {}),
        (23, 222, "Sample Retail Group - Head office", LEE, SALES_ID, "990000701", 450_000,
         today + timedelta(days=45), {"stage_entered_at": _at(today - timedelta(days=5))}),
        (24, 223, "Sample Insurance - Level 5", KIM, SALES_ID, "990000702", 500_000, due(13),
         {}),
        (25, 224, "Sample Tech - Fitout", LEE, SALES_ID, "990000703", 700_000, due(8), {}),
        (26, 225, "Sample Council - Civic centre", KIM, SALES_ID, "990000704", 850_000, due(16),
         {}),
        (27, 226, "Sample Foods - Office", LEE, SALES_ID, "presentationscheduled", 250_000,
         today - timedelta(days=12), {}),
        (28, 227, "Sample Hotels - Refurbishment", KIM, SALES_ID, "990000705", 400_000,
         due(29), {}),
        (29, 228, "Sample Airline - Campus", LEE, WHALES_ID, "990000711", 2_500_000,
         today + timedelta(days=90), {}),
        (30, 229, "Sample Bank - Head office", KIM, WHALES_ID, "990000712", 300_000,
         won_at(0.6), {}),
        (31, 230, "Sample Clinic - Level 2", PAT, SALES_ID, "closedwon", 180_000,
         max(start, today - timedelta(days=2)), {}),
        (32, 231, "Sample Property Group - Fitout", KIM, SALES_ID, "closedwon", 420_000,
         won_at(0.2), {}),
        (33, 232, "Sample Transport - Office", LEE, SALES_ID, "closedlost", 150_000,
         today - timedelta(days=30), {}),
        (34, 233, "Sample Energy Co - Fitout", KIM, SALES_ID, "contractsent", 80_000,
         today - timedelta(days=60), {}),
        (35, 234, "Sample Logistics West - Warehouse office", LEE, SALES_ID, "closedwon",
         250_000, today - timedelta(days=75), {}),
    ]  # fmt: skip
    made: list[dict[str, Any]] = []
    for number, company, name, owner, pipeline, stage, amount, close, more in rows:
        pipe, label = labels[(pipeline, stage)]
        deal_id = f"9900005{number:02}"
        made.append(
            {
                "hubspot_deal_id": deal_id,
                "hubspot_company_id": f"990000{company}",
                "name": name,
                "pipeline": pipe,
                "pipeline_id": pipeline,
                "stage": label,
                "stage_id": stage,
                "amount_aud": amount,
                "close_date": close,
                "owner": names[owner],
                "owner_id": owner,
                "created_in_hubspot": today - timedelta(days=120),
                "hubspot_url": f"https://app.hubspot.com/contacts/1/deal/{deal_id}",
                "source": "api",
                **more,
            }
        )
    return made


async def add_sample_dashboards(session: Any, now: datetime, *, own_settings: bool = True) -> str:
    """The Dashboards' made-up numbers in the e2e database (see the module text). Written afresh
    on every start: each row this made before is removed first. `own_settings`: it also saves
    the BD team's name in Settings (`SAMPLE_SETTINGS`). False for the demo site's reset, where
    what a person chose on the Settings page stays."""
    import secrets

    from sqlalchemy import delete, func, or_, select
    from sqlalchemy.dialects.postgresql import insert

    from apps.companies.tables import CallNote, MeetingForm
    from apps.dashboards.words import melbourne_day
    from apps.finance.tables import Claim
    from apps.lead_finder.tables import Lead
    from core.auth import admin
    from core.auth.models import User
    from core.hubspot.models import (
        HubSpotCall,
        HubSpotCompany,
        HubSpotDeal,
        HubSpotDealStage,
        HubSpotMeeting,
        HubSpotOwner,
        HubSpotOwnerTeam,
        HubSpotWrite,
    )
    from core.hubspot.writer import StepResult, WritePlan
    from core.prefs.models import Setting
    from tests.lead_finder.factories import make_lead
    from tests.lead_finder.samples import reserved_sites_in

    today = melbourne_day(now)
    owners = [owner for owner, _, _, _ in DASH_OWNERS]
    companies = [company for company, *_ in DASH_LEADS] + [company for company, *_ in DASH_CLIENTS]
    meetings = [meeting for meeting, *_ in DASH_MEETINGS]
    await session.execute(delete(MeetingForm).where(MeetingForm.meeting_id.in_(meetings)))
    await session.execute(delete(CallNote).where(CallNote.company_key.in_(companies)))
    await session.execute(delete(HubSpotMeeting).where(HubSpotMeeting.hubspot_id.in_(meetings)))
    await session.execute(
        delete(HubSpotCall).where(HubSpotCall.hubspot_id.in_([call for call, *_ in DASH_CALLS]))
    )
    await session.execute(delete(HubSpotCompany).where(HubSpotCompany.hubspot_id.in_(companies)))
    await session.execute(delete(HubSpotOwnerTeam).where(HubSpotOwnerTeam.owner_id.in_(owners)))
    await session.execute(delete(Lead).where(Lead.hubspot_id == "990000208"))
    # Jo's claims go first (PLAN-V35): an account with a claim can't be deleted.
    jo = select(User.id).where(User.email == DASH_REP[0]).scalar_subquery()
    await session.execute(
        delete(Claim).where(or_(Claim.person_id == jo, Claim.decided_by == jo, Claim.paid_by == jo))
    )
    await session.execute(delete(User).where(User.email == DASH_REP[0]))
    for owner, name, team, team_name in DASH_OWNERS:
        row = insert(HubSpotOwner).values(owner_id=owner, name=name, archived=False)
        await session.execute(
            row.on_conflict_do_update(
                index_elements=[HubSpotOwner.owner_id], set_={"name": name, "archived": False}
            )
        )
        session.add(
            HubSpotOwnerTeam(owner_id=owner, team_id=team, team_name=team_name, is_primary=True)
        )
    for pipeline_id, pipeline, stage_id, label, closed, order in DASH_STAGES:
        stage = insert(HubSpotDealStage).values(
            pipeline_id=pipeline_id,
            stage_id=stage_id,
            pipeline=pipeline,
            label=label,
            display_order=order,
            closed=closed,
        )
        await session.execute(
            stage.on_conflict_do_update(
                index_elements=[HubSpotDealStage.pipeline_id, HubSpotDealStage.stage_id],
                set_={"label": label, "closed": closed, "display_order": order},
            )
        )
    if own_settings:
        setting = insert(Setting).values(key="bd_team_name", value=DASH_TEAM)
        await session.execute(
            setting.on_conflict_do_update(index_elements=[Setting.key], set_={"value": DASH_TEAM})
        )
    names = {owner: name for owner, name, _, _ in DASH_OWNERS}
    session.add_all(
        HubSpotCompany(
            hubspot_id=company,
            name=name,
            city="Melbourne",
            owner_id=owner,
            owner=names.get(owner) if owner else None,
            created_in_hubspot=today - timedelta(days=days),
            last_contacted=today - timedelta(days=contact) if contact is not None else None,
            hubspot_url=f"https://app.hubspot.com/contacts/1/company/{company}",
            source="api",
        )
        for company, name, owner, days, contact in DASH_LEADS
    )
    session.add_all(
        HubSpotCompany(
            hubspot_id=company,
            name=name,
            city="Melbourne",
            owner_id=None,
            created_in_hubspot=today - timedelta(days=400),
            last_contacted=today - timedelta(days=days) if days is not None else None,
            hubspot_url=f"https://app.hubspot.com/contacts/1/company/{company}",
            source="api",
        )
        for company, name, days in DASH_CLIENTS
    )
    await session.flush()
    session.add_all(HubSpotDeal(**row) for row in sample_dashboard_deals(today))
    session.add_all(
        HubSpotCall(
            hubspot_id=call,
            hubspot_company_id=company,
            called_at=now - timedelta(days=days),
            outcome="Connected",
            owner=names[owner],
            owner_id=owner,
        )
        for call, company, owner, days in DASH_CALLS
    )
    session.add_all(
        HubSpotMeeting(
            hubspot_id=meeting,
            hubspot_company_id=company,
            owner_id=owner,
            title="First meeting",
            starts_at=now + timedelta(days=days),
            ends_at=now + timedelta(days=days, hours=1),
            outcome="CANCELED" if cancelled else "SCHEDULED",
        )
        for meeting, company, owner, days, cancelled in DASH_MEETINGS
    )
    leads = {company: name for company, name, *_ in DASH_LEADS}
    session.add_all(
        [
            MeetingForm(  # drafted, not sent: Do next drafts it
                meeting_id="990000302",
                company_key="990000204",
                company_name=leads["990000204"],
                title="First meeting",
                starts_at=now + timedelta(days=2),
                status="draft",
            ),
            MeetingForm(
                meeting_id="990000303",
                company_key="990000205",
                company_name=leads["990000205"],
                title="First meeting",
                starts_at=now - timedelta(days=7),
                status="sent",
                sent_at=now - timedelta(days=8),
            ),
        ]
    )
    email, username, name = DASH_REP
    rep = await admin.create_person(
        session,
        email=email,
        username=await free_username(session, username),
        name=name,
        role="staff",
        password=f"Sample-{secrets.token_urlsafe(24)}",  # nobody signs in as Jo
        now=now,
        features=["dashboards.bd", "companies.call_logs", "companies.meetings"],
        hubspot_owner_id=JO,
    )
    session.add(
        CallNote(  # in Contour only: it waits for a follow-up
            made_by=rep.id,
            company_key="990000206",
            company_name=leads["990000206"],
            text="Left a message about their office plans.",
            source="typed",
            called_at=now - timedelta(days=3),
            status="to_confirm",
        )
    )
    lead = make_lead(
        leads["990000208"], status="sent", hubspot_id="990000208", hubspot_status="in_hubspot"
    )
    # The factory's card cites the tests' own pages: here they are shown in public, so each is
    # moved under example.com, which leads nowhere (PLAN-V39 T2-2). And its sentences are about
    # the stock company: here they name this one (T4-3).
    told = json.dumps(leads["990000208"], ensure_ascii=False)[1:-1]
    lead.card = json.loads(
        reserved_sites_in(json.dumps(lead.card, ensure_ascii=False)).replace(STOCK_NAME, told)
    )
    session.add(lead)
    await session.flush()
    sent_at = now - timedelta(days=3)
    company_url = "https://app.hubspot.com/contacts/1/company/990000208"
    session.add(
        HubSpotWrite(
            app="lead_finder",
            subject=f"lead:{lead.id}",
            status="done",
            # As a send saves it: Admin's HubSpot tab reads the plan and each step back, and an
            # empty plan made its list answer 500 (PLAN-V39 T4-3).
            plan=WritePlan(
                action="update",
                company_id="990000208",
                company_name=leads["990000208"],
                company_url=company_url,
                domain=None,
                fields=[],
                note="Sent from the Lead Finder. A made-up lead: no such company exists.",
                list_name=None,
                list_id=None,
            ).model_dump(mode="json"),
            result={
                "steps": [
                    StepResult(step="company", status="done", hubspot_id="990000208").model_dump(
                        mode="json"
                    ),
                    StepResult(step="note", status="done").model_dump(mode="json"),
                ]
            },
            hubspot_company_id="990000208",
            hubspot_url=company_url,
            applied_at=sent_at,
            finished_at=sent_at,
        )
    )
    await session.commit()
    deals = await session.scalar(
        select(func.count())
        .select_from(HubSpotDeal)
        .where(HubSpotDeal.hubspot_deal_id.in_(DASH_DEALS))
    )
    return (
        f"Added the Dashboards' made-up numbers: {len(DASH_OWNERS)} owners, {len(DASH_LEADS)} "
        f"leads, {len(DASH_CALLS)} calls, {len(DASH_MEETINGS)} meetings and {deals} deals."
    )


# --- Ops' made-up jobs (PLAN-V35 T4-4) -----------------------------------------------------------

OPS_NAMESPACE = uuid.UUID("0b5e35a0-0000-4000-8000-000000000035")


def ops_job_id(key: str) -> uuid.UUID:
    """A sample job's id, the same on every start, so a browser check can open the job."""
    return uuid.uuid5(OPS_NAMESPACE, key)


# Who manages a sample job: Jo's account, the demo Admin (with --auth; nobody without), or nobody.
OPS_JO, OPS_DEMO = "jo", "demo"
# Each job: its key, the client, where it came from, and what is set. Days count from today (a
# minus is the past); money is whole dollars. `variations`: (what, dollars, sent, status, decided).
OPS_JOBS: tuple[dict[str, Any], ...] = (
    {
        "key": "property",  # a week late, with two variations waiting (one for 16 days)
        "client": "Sample Property Group",
        "company": "990000231",
        "deal": ("990000532", "Sample Property Group - Fitout"),
        "site": "Level 4, 12 Sample Street, Melbourne VIC 3000",
        "manager": OPS_DEMO,
        "stage": "on_site",
        "start": -30,
        "agreed": 20,
        "expected": 27,
        "budget": 420_000,
        "spent": 300_000,
        "done": 60,
        "note": "The client moved the boardroom wall. The new glass is on order.",
        "variations": (
            ("Extra power points in the boardroom", 12_000, -16, "waiting", None),
            ("A stone top for the reception counter", 3_500, -4, "waiting", None),
            ("Move the boardroom wall", 8_000, -25, "approved", -20),
        ),
    },
    {
        "key": "logistics",  # due in two days, and over its budget
        "client": "Sample Logistics West",
        "company": "990000234",
        "deal": ("990000535", "Sample Logistics West - Warehouse office"),
        "site": "Unit 3, 80 Sample Road, Perth WA 6000",
        "manager": OPS_DEMO,
        "stage": "handover",
        "start": -70,
        "agreed": 2,
        "expected": 2,
        "budget": 250_000,
        "spent": 262_000,
        "done": 95,
    },
    {
        "key": "freight",  # late, with no budget and nobody on it
        "client": "Sample Freight Pty Ltd",
        "company": "990000103",
        "site": "5 Sample Way, Sydney NSW 2000",
        "stage": "ordering",
        "start": -40,
        "agreed": -3,
    },
    {
        "key": "northwind",  # new: no dates yet
        "client": "Northwind",
        "site": "",
        "manager": OPS_JO,
        "stage": "design_approvals",
        "budget": 150_000,
    },
    {
        "key": "dental",  # on time, a day ahead, with a credit
        "client": "Sample Dental Group",
        "company": "990000202",
        "site": "Shop 2, 40 Sample Parade, Brisbane QLD 4000",
        "manager": OPS_JO,
        "stage": "on_site",
        "start": -20,
        "agreed": 5,
        "expected": 4,
        "budget": 90_000,
        "spent": 40_000,
        "done": 50,
        "variations": (("Leave out the second sink", -2_000, -10, "approved", -8),),
    },
    {
        "key": "labs",  # handed over six days ago
        "client": "Sample Labs",
        "company": "990000221",
        "site": "Level 1, 7 Sample Lane, Melbourne VIC 3000",
        "manager": OPS_JO,
        "stage": "done",
        "start": -90,
        "agreed": -7,
        "expected": -6,
        "handed_over": -6,
        "budget": 300_000,
        "spent": 295_000,
        "done": 100,
    },
    {
        "key": "council",  # from the old tool's file
        "client": "Sample Council",
        "company": "990000225",
        "site": "1 Sample Square, Adelaide SA 5000",
        "source": "csv",
        "stage": "ordering",
        "start": -10,
        "agreed": 60,
        "expected": 60,
        "budget": 850_000,
        "spent": 85_000,
        "done": 10,
    },
)
OPS_JOB_IDS = tuple(ops_job_id(job["key"]) for job in OPS_JOBS)
OPS_DEMO_JOBS = tuple(ops_job_id(job["key"]) for job in OPS_JOBS if job.get("manager") == OPS_DEMO)


async def add_sample_ops(session: Any, now: datetime) -> str:
    """Ops' made-up jobs in the e2e database (see the module text), after the Dashboards' numbers
    (their won deals and Jo's account). Written afresh: each job this made before is removed
    first, with its variations and history."""
    from sqlalchemy import delete, select

    from apps.dashboards.words import melbourne_day
    from apps.ops.tables import Job, JobChange, Variation
    from core.auth.models import User

    today = melbourne_day(now)

    def day(days: int | None) -> date | None:
        return None if days is None else today + timedelta(days=days)

    def cents(dollars: int | None) -> int | None:
        return None if dollars is None else dollars * 100

    await session.execute(delete(Job).where(Job.id.in_(OPS_JOB_IDS)))
    jo = await session.scalar(select(User).where(User.email == DASH_REP[0]))
    if jo is not None and "ops.jobs" not in jo.features:
        jo.features = [*jo.features, "ops.jobs"]  # a project manager has Ops' tick
    variations = 0
    for spec in OPS_JOBS:
        job_id = ops_job_id(spec["key"])
        deal_id, deal_name = spec.get("deal", (None, None))
        source = spec.get("source", "deal" if deal_id else "hand")
        stage = spec["stage"]
        made_at = now - timedelta(days=-spec["start"] + 5 if "start" in spec else 1)
        session.add(
            Job(
                id=job_id,
                client_name=spec["client"],
                hubspot_company_id=spec.get("company"),
                hubspot_deal_id=deal_id,
                deal_name=deal_name,
                site_address=spec["site"],
                manager_id=jo.id if jo is not None and spec.get("manager") == OPS_JO else None,
                stage=stage,
                start_on=day(spec.get("start")),
                agreed_handover=day(spec.get("agreed")),
                expected_handover=day(spec.get("expected")),
                handed_over_on=day(spec.get("handed_over")),
                budget_cents=cents(spec.get("budget")),
                spent_cents=cents(spec.get("spent")) or 0,
                percent_done=spec.get("done", 0),
                note=spec.get("note", ""),
                source=source,
                created_at=made_at,
                updated_at=made_at,
            )
        )
        await session.flush()  # the job first: its history and variations point at it
        first = "design_approvals" if source != "csv" else stage
        session.add(JobChange(job_id=job_id, field="created", to_value=first, changed_at=made_at))
        if stage != first:  # one move, to where it is now
            moved = spec.get("handed_over", -2)
            session.add(
                JobChange(
                    job_id=job_id,
                    field="stage",
                    from_value=first,
                    to_value=stage,
                    changed_at=now + timedelta(days=moved),
                )
            )
        for what, dollars, sent, status, decided in spec.get("variations", ()):
            variations += 1
            session.add(
                Variation(
                    job_id=job_id,
                    description=what,
                    amount_cents=dollars * 100,
                    sent_on=today + timedelta(days=sent),
                    status=status,
                    decided_on=day(decided),
                )
            )
    await session.commit()
    return f"Added Ops' made-up jobs: {len(OPS_JOBS)} jobs and {variations} variations."


async def give_ops_jobs(session: Any, user_id: uuid.UUID) -> None:
    """Makes a person the project manager of the sample jobs kept for the demo Admin. The caller
    commits."""
    from sqlalchemy import update

    from apps.ops.tables import Job

    await session.execute(update(Job).where(Job.id.in_(OPS_DEMO_JOBS)).values(manager_id=user_id))


# --- Finance's made-up claims (PLAN-V35 T2-5) ----------------------------------------------------

CLAIMS_APPROVER = ("pat.sample@example.test", "patsample", "Pat Sample")  # approves and pays
CLAIMS_JOB = ("990000221", "Sample Labs")  # a client company from the Dashboards' sample
# Jo's and Pat's claims: (who, what for, category, dollars, sent days ago, step, receipt, the
# client job). A paid claim was approved 2 days after it was sent and paid the day after that, or
# today if that is sooner.
# - Jo's parking and lunch wait for an approver; the lunch has no receipt.
# - Pat's boards are over the A$500 limit and have waited 10 days: two problems to check.
# - Jo's paid claims: the taxi today (2 days to repay), the train 3 days ago (3 days) and the
#   pens 35 days ago (too old for "days to repay"; last month's spend).
SAMPLE_CLAIMS: tuple[tuple[str, str, str, str, int, str, bool, bool], ...] = (
    ("jo", "Parking at Northwind's site", "travel", "18.00", 1, "sent", True, True),
    ("jo", "Lunch with Sample Logistics Pty Ltd", "meals", "96.40", 5, "sent", False, True),
    ("pat", "Sample boards for a pitch", "materials", "640.00", 10, "sent", True, False),
    ("jo", "Printer paper", "office", "49.00", 4, "approved", True, False),
    ("jo", "Taxi to Northwind's site", "travel", "36.00", 2, "paid", True, True),
    ("jo", "Train to a site visit", "travel", "132.50", 6, "paid", True, True),
    ("jo", "Pens and folders", "office", "58.00", 38, "paid", True, False),
    ("jo", "Coffee with a client", "meals", "42.00", 3, "sent_back", False, False),
)
# The demo Admin's own (--auth): one to fix, on My claims and Today, and one that waits.
DEMO_CLAIMS: tuple[tuple[str, str, str, str, int, str, bool, bool], ...] = (
    ("demo", "Team lunch", "meals", "85.00", 4, "sent_back", True, False),
    ("demo", "Parking in the city", "travel", "24.00", 2, "sent", True, False),
)
SEND_BACK_NOTE = "Add the receipt and the client job, please."


def sample_receipt() -> bytes:
    """A small grey picture (a real PNG), so a receipt opens in the browser."""
    import struct
    import zlib

    def chunk(kind: bytes, data: bytes) -> bytes:
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    width, height = 120, 160
    rows = (b"\x00" + b"\xd9" * width) * height  # one grey a pixel, no filter
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 0, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(rows))
        + chunk(b"IEND", b"")
    )


async def add_sample_claims(session: Any, now: datetime, admin_email: str | None = None) -> str:
    """A few made-up claims in the e2e database, so Finance's lists and Reporting's Claims page
    show something: Jo's (the Dashboards' sample made the account), Pat's, who approves and pays,
    and the demo Admin's own when there is one (`--auth`). Written afresh on every start."""
    import secrets

    from sqlalchemy import delete, or_, select

    from apps.dashboards.words import melbourne_day
    from apps.finance import category_store, files, receipt_store
    from apps.finance.tables import Claim
    from core.auth import admin
    from core.auth.models import User

    async def account(email: str) -> Any | None:
        found: Any | None = await session.scalar(select(User).where(User.email == email))
        return found

    today = melbourne_day(now)
    email, username, name = CLAIMS_APPROVER
    emails = [DASH_REP[0], email, *([admin_email] if admin_email else [])]
    ours = select(User.id).where(User.email.in_(emails))
    await session.execute(
        delete(Claim).where(
            or_(Claim.person_id.in_(ours), Claim.decided_by.in_(ours), Claim.paid_by.in_(ours))
        )
    )
    await session.execute(delete(User).where(User.email == email))
    pat = await admin.create_person(
        session,
        email=email,
        username=await free_username(session, username),
        name=name,
        role="staff",
        password=f"Sample-{secrets.token_urlsafe(24)}",  # nobody signs in as Pat
        now=now,
        features=[
            "finance.approve",
            "finance.card_coding",
            "dashboards.claims",
            "dashboards.card_coding",
        ],
    )
    jo = await account(DASH_REP[0])
    demo = await account(admin_email) if admin_email else None
    if jo is None:
        raise SystemExit("The claims sample needs Jo's account: add the Dashboards' sample first.")
    people = {"jo": jo, "pat": pat, "demo": demo}
    wanted = SAMPLE_CLAIMS + (DEMO_CLAIMS if demo is not None else ())
    await category_store.put_first(session)  # the migration's eight, if they aren't there
    upload = files.checked(sample_receipt())
    job_id, job_label = CLAIMS_JOB
    for who, what_for, category, dollars, days, step, receipt, job in wanted:
        cents = int(Decimal(dollars) * 100)
        sent_at = now - timedelta(days=days)
        decided, paid = step in ("approved", "paid", "sent_back"), step == "paid"
        claim = Claim(
            person_id=people[who].id,
            spent_on=today - timedelta(days=days + 1),
            what_for=what_for,
            category=category,
            job_kind="hubspot_company" if job else "none",
            job_id=job_id if job else None,
            job_label=job_label if job else None,
            amount_cents=cents,
            gst_cents=round(cents / 11),
            status=step,
            sent_at=sent_at,
            decided_by=pat.id if decided else None,
            decided_at=sent_at + timedelta(days=1 if step == "sent_back" else 2)
            if decided
            else None,
            send_back_note=SEND_BACK_NOTE if step == "sent_back" else None,
            paid_on=today - timedelta(days=max(days - 3, 0)) if paid else None,
            paid_by=pat.id if paid else None,
            paid_at=min(sent_at + timedelta(days=3), now) if paid else None,
        )
        session.add(claim)
        await session.flush()
        if receipt:
            await receipt_store.put(session, claim.id, upload, sent_at)
    await session.commit()
    names = "Jo Sample, Pat Sample and the demo Admin" if demo else "Jo Sample and Pat Sample"
    return f"Added {len(wanted)} made-up claims for {names} (all fake)."


# --- Card coding's made-up statements (PLAN-V35 T3-5) ---------------------------------------------

# The account list, as Xero writes it.
CARD_ACCOUNTS = (
    "*Code,*Name,*Type,*Tax Code,Description\n"
    "6-1100,Office supplies,Expense,GST on Expenses,\n"
    "6-1200,Travel,Expense,GST on Expenses,Taxis and flights\n"
    "6-1300,Client meals,Expense,GST on Expenses,\n"
    "6-1310,Staff meals,Expense,GST on Expenses,\n"
    "6-1400,Tools and materials,Expense,GST on Expenses,\n"
    "6-1900,Software,Expense,GST on Expenses,\n"
)
CARD_NUMBERS = ("4111 1111 1111 1234", "4111 1111 1111 5678")  # made up; only "**** 1234" is kept
# The month before last: (day of the month, the bank's words, dollars, which card, the account).
# All four were coded and exported, so last month's same merchants get code's own suggestion.
CARD_BEFORE: tuple[tuple[int, str, str, int, str], ...] = (
    (4, "SAMPLE SOFTWARE PTY LTD", "99.00", 0, "6-1900"),
    (11, "SAMPLE TAXI MELBOURNE", "31.80", 0, "6-1200"),
    (18, "SAMPLE HARDWARE 0042", "112.00", 1, "6-1400"),
    (25, "SAMPLE COURIER 0311", "45.00", 0, "6-1100"),
)
# Last month: (day, the bank's words, dollars, which card, what happened to it, a receipt).
# `rule` keeps code's own suggestion, `confirm` takes it, `code:` is an account picked by hand,
# `ai:` is Claude's sure suggestion, `ask` is Claude's question, and `none` has no suggestion.
CARD_LINES: tuple[tuple[int, str, str, int, str, bool], ...] = (
    (3, "SAMPLE TAXI MELBOURNE", "27.40", 0, "confirm", False),
    (5, "NORTHWIND CAFE CARLTON", "18.00", 0, "ask", False),
    (8, "SAMPLE HARDWARE 0042", "240.15", 1, "confirm", True),
    (9, "SAMPLE HARDWARE 0042 REFUND", "-40.15", 1, "code:6-1400", False),
    (12, "SAMPLE SOFTWARE PTY LTD", "99.00", 0, "rule", False),
    (14, "SAMPLE AIRLINE MEL-SYD", "389.00", 1, "ai:6-1200", False),
    (15, "SAMPLE PARKING CBD", "24.00", 1, "ai:6-1200", False),
    (19, "SAMPLE FLORIST RICHMOND", "60.00", 0, "none", False),
    (22, "SAMPLE PRINT SHOP", "132.50", 0, "none", False),
    (26, "SAMPLE STATIONERY 0007", "58.00", 1, "code:6-1100", True),
)
CARD_QUESTION = ("Was a client there?", "6-1300", "6-1310")  # the cafe: client meals or staff


def card_file(month: date, rows: Any) -> bytes:
    """A month's made-up lines as a bank's file: the day, the whole card number, words, amount."""
    lines = ["Date,Card Number,Narrative,Amount"]
    for day, words, dollars, card, *_ in rows:
        lines.append(f"{month.replace(day=day):%d/%m/%Y},{CARD_NUMBERS[card]},{words},{dollars}")
    return ("\n".join(lines) + "\n").encode()


async def add_sample_card(session: Any, now: datetime) -> str:
    """Card coding's made-up month in the e2e database, loaded through Finance's own code: an
    account list, the month before last (coded and exported) and last month's statement with
    lines coded, suggested (by the same merchant as before, and by Claude, one as a question)
    and with no suggestion yet, a refund and two receipts. So the Card coding page, Reporting's
    Card coding report and Today's item show something. Pat coded them, when Pat has an account
    (the claims sample makes it). Written afresh on every start."""
    from sqlalchemy import delete, select

    from apps.dashboards.words import melbourne_day
    from apps.finance import accounts, card_export, files, line_store, statement_store, statements
    from apps.finance.tables import (
        CardAccount,
        CardColumnMap,
        CardExport,
        CardLine,
        CardStatement,
    )
    from core.auth.models import User
    from core.working_days import previous_month

    for table in (CardLine, CardExport, CardStatement, CardColumnMap, CardAccount):
        await session.execute(delete(table))  # a line's receipt goes with its line
    pat_id = await session.scalar(select(User.id).where(User.email == CLAIMS_APPROVER[0]))
    actor = statements.Actor(user_id=pat_id)
    await accounts.load(session, accounts.read_file(CARD_ACCOUNTS.encode()), now)

    async def load(month: date, rows: Any, at: datetime) -> dict[str, Any]:
        """Loads the month's file as one statement. Its lines, by the bank's words."""
        sheet = statements.read_file(card_file(month, rows))
        found = await statements.read(session, sheet, columns=None, spends_are="positive", now=at)
        done = await statements.load(session, found, month=month, label=None, actor=actor, now=at)
        await line_store.suggest_by_rule(session, done.statement_id, at)
        lines = await session.scalars(
            select(CardLine).where(CardLine.statement_id == done.statement_id)
        )
        return {line.description: line for line in lines}

    async def code(line: Any, account: str, at: datetime) -> None:
        values = {"status": "coded", "account_code": account, "coded_by": pat_id, "coded_at": at}
        if not await line_store.change(session, line.id, line.version, values, at):
            raise SystemExit("The card sample couldn't code one of its own lines.")

    last = previous_month(melbourne_day(now))
    before = previous_month(last)
    old_day = now - timedelta(days=30)
    old = await load(before, CARD_BEFORE, old_day)
    for _, words, _, _, account in CARD_BEFORE:
        await code(old[words], account, old_day)
    await session.flush()
    await card_export.make(session, before, "xero", actor=actor, now=old_day + timedelta(hours=2))

    loaded_at, asked_at = now - timedelta(hours=3), now - timedelta(hours=2)
    fresh = await load(last, CARD_LINES, loaded_at)
    statement_id = next(iter(fresh.values())).statement_id
    upload = files.checked(sample_receipt())
    question, answer_a, answer_b = CARD_QUESTION
    for _, words, _, _, step, receipt in CARD_LINES:
        line = fresh[words]
        if step == "confirm":
            if not await line_store.confirm(session, line.id, line.version, by=pat_id, now=now):
                raise SystemExit("The card sample's own rule didn't suggest an account.")
        elif step.startswith("code:"):
            await code(line, step.removeprefix("code:"), now)
        elif step.startswith("ai:"):
            sure = {"suggestion": "sure", "suggested_code": step.removeprefix("ai:")}
            await line_store.set_suggestion(session, line.id, sure, asked_at)
        elif step == "ask":
            asked = {
                "suggestion": "question",
                "question": question,
                "answer_a_code": answer_a,
                "answer_b_code": answer_b,
            }
            await line_store.set_suggestion(session, line.id, asked, asked_at)
        if receipt:
            await line_store.put_receipt(session, line.id, upload, by=pat_id, now=now)
    # Claude's run, as a finished one that cost nothing (nothing was asked).
    await statement_store.start_suggesting(session, statement_id, by=pat_id, now=asked_at)
    await statement_store.end_suggesting(
        session, statement_id, status="ready", note=None, now=asked_at + timedelta(seconds=40)
    )
    await session.commit()
    return (
        f"Added a made-up card statement for {last:%B %Y} ({len(CARD_LINES)} lines) and "
        f"{before:%B}'s, exported ({len(CARD_BEFORE)} lines), with {CARD_ACCOUNTS.count('6-')} "
        "accounts (all fake)."
    )


# --- The AI helpers' made-up rows (PLAN-V35 T5-7) -------------------------------------------------

# Each account's three first calls today: (company id, name, the reason's kind, code's reason,
# why now, the first line). The companies are the Dashboards' made-up leads above.
HELPER_CALLS: dict[str, tuple[tuple[str, str, str, str, str, str], ...]] = {
    PAT: (
        (
            "990000204",
            "Sample Engineering",
            "late_task",
            "A task is late: it was due yesterday.",
            "You promised their pre-read before the meeting, and it is still a draft.",
            "I wanted to send through the notes for our meeting and check the time still suits.",
        ),
        (
            "990000202",
            "Sample Dental Group",
            "deal",
            "An open deal: nobody has talked to them for a while.",
            "Two calls and no meeting yet, so a third call keeps it moving.",
            "I wanted to follow up on our last call and see if a short meeting would help.",
        ),
        (
            "990000207",
            "Sample Accounting",
            "account_pick",
            "On your Worth a call list this month.",
            "They are on your Worth a call list and you spoke to them not long ago.",
            "I wanted to check in on how the office plans are coming along.",
        ),
    ),
    JO: (
        (
            "990000201",
            "Sample Builders",
            "new_lead",
            "A new lead: it was sent to HubSpot not long ago.",
            "A new lead that nobody has rung yet.",
            "I saw your team is growing and wanted to introduce myself.",
        ),
        (
            "990000206",
            "Sample Media House",
            "late_task",
            "A task is late: it was due yesterday.",
            "You left a message about their office plans and owe a follow-up.",
            "I left a message the other day and wanted to pick that up with you.",
        ),
        (
            "990000203",
            "Sample Studio Co",
            "deal",
            "An open deal: nobody has talked to them for a while.",
            "You met them and there is no deal yet, so now is the time to ask.",
            "I wanted to hear what you thought after our meeting.",
        ),
    ),
}
# Each of the three answers, as AI drafted it: (key, the lines).
HELPER_DRAFT = (
    ("wins", ("I booked a first meeting with Sample Engineering.", "Sample Accounting rang back.")),
    ("help", ("I need a price guide for Sample Dental Group before I ring them again.",)),
    ("focus", ("Send Sample Engineering their pre-read.", "Follow up Sample Dental Group.")),
)
HELPER_NUMBERS = ((6, 2, 1, 1), (9, 1, 2, 0), (4, 1, 0, 1))  # the newest week first
# What each rep wrote about the Dashboards' made-up calls (PLAN-V41 T3-8), so a tip has words to
# point at, and so has a promise (T3-3): (the call, the note).
TIP_NOTES = (
    ("990000401", "Asked when their lease ends: the middle of next year. No plan to move yet."),
    ("990000402", "Asked who else decides: their practice manager. They may stay and redo it."),
    (
        "990000404",
        "Asked when their lease ends. We agreed to meet and walk the floor. I'll send the agenda "
        "before we meet. I'll send two floor layouts by Friday, and I'll ask our builder about the "
        "power on level 2.",
    ),
    ("990000406", "Their team has grown. Asked who else decides, and agreed on a first meeting."),
    ("990000407", "Asked when their lease ends. I send a sample layout, then we talk again."),
    (
        "990000409",
        "They liked the meeting. Asked when their lease ends, and agreed on a next call.",
    ),
    ("990000403", "Asked about the lease before I talked about us. They want to meet."),
    ("990000405", "Asked about the lease first. They have two floors and want one. We set a time."),
    ("990000408", "They want the front desk moved. I'll bring two options when we meet."),
)
# Each account's call tips: (how many best calls, (the habit, the calls that show it)).
HELPER_TIPS: dict[str, tuple[int, tuple[tuple[str, tuple[str, ...]], ...]]] = {
    PAT: (
        6,
        (
            (
                "You asked when their lease ends",
                ("990000407", "990000409", "990000404", "990000401"),
            ),
            (
                "You agreed on the next step before you hung up",
                ("990000409", "990000404", "990000406"),
            ),
            ("You asked who else decides", ("990000402", "990000406")),
        ),
    ),
    JO: (
        2,
        (("You asked about the lease before you talked about us", ("990000403", "990000405")),),
    ),
}
TIPS_AGE = timedelta(days=5)  # so they are due again in about three weeks
# The demo Admin's tasks that are late or due today, in the order of the plan (PLAN-V41 T3-5): (the
# task in the fake HubSpot, company id, company, what, its HubSpot type, due in days from today, why
# it goes there, as AI writes it).
DAY_TASKS: tuple[tuple[str, str, str, str, str, int, str], ...] = (
    ("990000971", "990000204", "Sample Engineering", "Send the agenda for our first meeting",
     "EMAIL", 0, "You meet them next, so have this ready."),
    ("990000972", "990000202", "Sample Dental Group", "Ring them back about the second floor",
     "CALL", -1, "It was due yesterday."),
    ("990000973", "990000221", "Sample Labs", "Ask what they thought of the layout", "CALL", 0,
     "Their deal is at Qualified Deal."),
    ("990000974", "990000207", "Sample Accounting", "Send two dates for a walk through", "EMAIL", 0,
     "It's due today."),
    ("990000975", "990000230", "Sample Clinic", "Put the signed contract in the folder", "TODO", 0,
     "It's due today."),
)  # fmt: skip


def add_day_tasks(fake: Any, today: date) -> None:
    """The demo Admin's tasks for today in the fake HubSpot, so Tasks lists them and "Plan the rest
    of my day" has something to plan."""
    for task_id, company, _, what, kind, days, _ in DAY_TASKS:
        fake.add_task(
            task_id,
            companies=[company],
            hs_task_subject=what,
            hs_task_type=kind,
            hs_task_status="NOT_STARTED",
            hubspot_owner_id=DEMO_OWNER,
            # 9:00 am in Melbourne's summer, as a task made in Contour is due
            hs_timestamp=f"{(today + timedelta(days=days - 1)).isoformat()}T22:00:00Z",
        )


# Who the demo Admin rang and nobody picked up (PLAN-V41 T3-1), so Try again has someone to ring:
# the people, and each call (its id, the person, working days ago, when in Melbourne, HubSpot's
# outcome). Their companies last picked up before these calls (`DASH_CALLS`).
MISSED_PEOPLE = (
    ("990000611", "990000202", "Sam Sample", "Office Manager"),
    ("990000612", "990000207", "Priya Sample", "Operations Manager"),
)
MISSED_CALLS = (
    ("990000411", "990000611", 3, time(10, 20), "No answer"),
    ("990000412", "990000611", 2, time(15, 10), "Left voicemail"),
    ("990000413", "990000612", 2, time(11, 40), "No answer"),
)


def add_missed_people(fake: Any) -> None:
    """Who didn't pick up, in the fake HubSpot, so "Later" can put a task on them."""
    for person, company, name, title in MISSED_PEOPLE:
        first, _, last = name.partition(" ")
        fake.add_contact(
            person, firstname=first, lastname=last, jobtitle=title, associatedcompanyid=company
        )


async def add_missed_calls(session: Any, now: datetime) -> None:
    """The calls of `MISSED_CALLS` in our copy, written afresh, with the people they were to."""
    from sqlalchemy import delete

    from core.ai_notes import MELBOURNE
    from core.hubspot.models import HubSpotCall, HubSpotContact

    calls = [call for call, *_ in MISSED_CALLS]
    people = [person for person, *_ in MISSED_PEOPLE]
    await session.execute(delete(HubSpotCall).where(HubSpotCall.hubspot_id.in_(calls)))
    await session.execute(delete(HubSpotContact).where(HubSpotContact.hubspot_id.in_(people)))
    session.add_all(
        HubSpotContact(hubspot_id=person, hubspot_company_id=company, name=name, job_title=title)
        for person, company, name, title in MISSED_PEOPLE
    )
    companies = {person: company for person, company, *_ in MISSED_PEOPLE}
    for call, person, ago, at, outcome in MISSED_CALLS:
        day = now.astimezone(MELBOURNE).date()
        for _ in range(ago):  # back over the weekend
            day -= timedelta(days=3 if day.weekday() == 0 else max(1, day.weekday() - 4))
        session.add(
            HubSpotCall(
                hubspot_id=call,
                hubspot_company_id=companies[person],
                hubspot_contact_id=person,
                called_at=datetime.combine(day, at, tzinfo=MELBOURNE),
                outcome=outcome,
                owner=next(name for owner, name, *_ in DASH_OWNERS if owner == DEMO_OWNER),
                owner_id=DEMO_OWNER,
            )
        )


# What we promised in those calls (PLAN-V41 T3-3), to two companies with a meeting in the next days:
# (the call, what, the note's words that show it, the words in them that say by when, its task in
# the fake HubSpot, and that task's state). One is in HubSpot's tasks, one is late, one looks done,
# and one has no day.
HELPER_PROMISES: tuple[tuple[str, str, str, str, str | None, str | None], ...] = (
    ("990000404", "Send the agenda for our first meeting", "I'll send the agenda before we meet",
     "", "990000971", "open"),
    ("990000404", "Send two floor layouts", "I'll send two floor layouts by Friday",
     "by Friday", None, None),
    ("990000404", "Ask our builder about the power on level 2",
     "I'll ask our builder about the power on level 2", "", "990000981", "done"),
    ("990000408", "Bring two options for the front desk",
     "They want the front desk moved. I'll bring two options when we meet", "", None, None),
)  # fmt: skip


def add_promise_tasks(fake: Any, today: date) -> None:
    """The done task of a sample promise in the fake HubSpot, so the promise still looks done once
    its job has asked. The open one's task is one of today's (`DAY_TASKS`)."""
    called = {call: (company, owner) for call, company, owner, _ in DASH_CALLS}
    for call, what, _, _, task_id, state in HELPER_PROMISES:
        if task_id is not None and state == "done":
            company, owner = called[call]
            fake.add_task(
                task_id,
                companies=[company],
                hs_task_subject=what,
                hs_task_type="TODO",
                hs_task_status="COMPLETED",
                hubspot_owner_id=owner,
                hs_timestamp=f"{(today - timedelta(days=3)).isoformat()}T22:00:00Z",
            )


def sample_promises(
    now: datetime, accounts: Mapping[str, uuid.UUID]
) -> tuple[list[Any], list[Any]]:
    """The rows of the sample promises: each call's note as read, then what was promised in them.
    The day is worked out as the real reading does. `accounts`: HubSpot's owner id to the
    account."""
    from apps.companies.helper_models import Promise, PromiseRead
    from apps.companies.note_words import due_day
    from core.ai_notes import MELBOURNE

    names = {company: name for company, name, *_ in (*DASH_LEADS, *DASH_CLIENTS)}
    called = {call: (company, owner, days) for call, company, owner, days in DASH_CALLS}
    reads: dict[str, Any] = {}
    rows: list[Any] = []
    for call, what, quote, by_when, task_id, state in HELPER_PROMISES:
        company, owner, days = called[call]
        said_at = now - timedelta(days=days)
        if call not in reads:
            reads[call] = PromiseRead(
                id=uuid.uuid4(),
                source="call",
                source_id=call,
                company_key=company,
                status="read",
                found=0,
                facts={"sample": True},
                finished_at=now,
            )
        read = reads[call]
        rows.append(
            Promise(
                read_id=read.id,
                position=read.found,
                source="call",
                source_id=call,
                company_key=company,
                company_name=names[company],
                user_id=accounts.get(owner),
                owner_id=owner,
                words=what,
                quote=quote,
                due_on=due_day(by_when, said_at.astimezone(MELBOURNE).date()),
                said_at=said_at,
                hubspot_task_id=task_id,
                task_link="made" if task_id else None,
                task_state=state,
                task_checked_at=now,
            )
        )
        read.found += 1
    return [*reads.values()], rows


# The demo Admin's thank-you email after a meeting last month (PLAN-V41 T3-4): what the notes of
# the meeting gave, and one line about money that was left out.
HELPER_THANKS = (
    ("thanks", "Thank you for showing us around your office.", "They showed us around the office"),
    ("agreed", "You'd like two meeting rooms near the front desk.",
     "They'd like two meeting rooms near the front desk"),
    ("agreed", "You want to keep your team on one floor.", "want to keep the team on one floor"),
    ("next_steps", "We'll send you two floor layouts.", "I'll send two floor layouts"),
    ("next_steps", "You'll ask the building about the lifts.",
     "Priya will ask the building about the lifts"),
)  # fmt: skip


def sample_thank_you(now: datetime, user: Any | None) -> Any:
    """The row of the sample thank-you email, for this person (None: nobody signed in). Code writes
    the email around its lines, as it does for everyone."""
    from apps.companies.helper_models import ThankYou
    from apps.companies.thank_you import Draft, Line, write_email
    from core.auth.users import first_name

    (meeting_id, company, _, days, _) = next(
        one for one in DASH_MEETINGS if one[2] == DEMO_OWNER and one[3] < 0
    )
    parts = {
        part: tuple(Line(said, quote) for which, said, quote in HELPER_THANKS if which == part)
        for part in ("thanks", "agreed", "next_steps")
    }
    draft = Draft(parts["thanks"][0], parts["agreed"], parts["next_steps"])
    held_at = now + timedelta(days=days)
    subject, body = write_email(
        draft,
        to_first="Priya",
        from_first=first_name(user.name) if user is not None else None,
        held_at=held_at,
        now=now,
    )
    written = held_at + timedelta(hours=2)
    return ThankYou(
        meeting_id=meeting_id,
        user_id=user.id if user is not None else None,
        trigger="notes",
        company_key=company,
        company_name=next(name for key, name, *_ in DASH_LEADS if key == company),
        person_name="Priya Sample",
        title="First meeting",
        held_at=held_at,
        status="ready",
        stage=2,
        draft=draft.as_json(),
        subject=subject,
        body=body,
        facts={"sample": True, "left_out": {"price": 1}},
        ai_written=True,
        started_at=written,
        finished_at=written,
        written_at=written,
    )


def sample_day_plan(today: date) -> Any:
    """The demo Admin's plan for today: their tasks around the morning catch-up their made-up
    Outlook has each working day. Code fits them in, as it does for everyone."""
    from apps.companies.day_plan import Day, Order, Taken, TaskFacts, fit
    from core.ai_notes import MELBOURNE
    from core.hubspot.tasks import OpenTask

    def at(hour: int, minute: int = 0) -> datetime:
        return datetime.combine(today, time(hour, minute), tzinfo=MELBOURNE).astimezone(UTC)

    kinds: dict[str, Any] = {"CALL": "call", "EMAIL": "email", "TODO": "todo"}
    tasks = [
        (
            TaskFacts(
                OpenTask(
                    id=task_id,
                    subject=what,
                    kind=kinds[kind],
                    status="NOT_STARTED",
                    priority=None,
                    due_at=at(9) + timedelta(days=days),
                    owner_id=DEMO_OWNER,
                    company_id=company,
                ),
                company=name,
            ),
            why,
        )
        for task_id, company, name, what, kind, days, why in DAY_TASKS
    ]
    day = Day(
        today=today,
        zone=MELBOURNE,
        starts_at=at(8, 30),
        ends_at=at(17, 30),
        taken=(Taken(at(9), at(9, 30)),),
        minutes={"call": 10, "email": 15, "todo": 30},
    )
    return fit(day, Order(tuple(tasks)))


async def add_sample_helpers(session: Any, now: datetime, admin_email: str | None = None) -> str:
    """The AI helpers' made-up rows in the e2e database, for the demo Admin (with --auth) and for
    Jo Sample's account: three weekly reports each (the demo Admin's newest is ready to check,
    the rest are sent), today's three first calls, and what their best calls share. The demo Admin
    has a plan for today too, a thank-you email from a past meeting, and two people who didn't pick
    up. And two companies with a meeting soon have what we promised them, for everyone to see.
    Written afresh on every start. No Claude request: every word here is made up."""
    from typing import cast

    from sqlalchemy import delete, select, update

    from apps.companies.call_tips import Tip
    from apps.companies.day_plan_job import saved
    from apps.companies.first_calls import Candidate, Kind, Pick, Reason, as_json
    from apps.companies.helper_models import (
        CallPicks,
        CallTips,
        DayPlan,
        PromiseRead,
        ThankYou,
        WeeklyReport,
    )
    from apps.companies.weekly_jobs import draft_week
    from apps.companies.weekly_report import questions_of
    from apps.companies.weekly_week import WeekNumbers
    from apps.dashboards.words import melbourne_day
    from core.ai_notes import MELBOURNE
    from core.auth.models import User
    from core.hubspot.models import HubSpotCall
    from core.prefs.service import effective_settings

    people = (
        await session.scalars(
            select(User).where(
                User.email.in_([DASH_REP[0], *([admin_email] if admin_email else [])])
            )
        )
    ).all()
    ids = [user.id for user in people]
    await session.execute(delete(WeeklyReport).where(WeeklyReport.user_id.in_(ids)))
    await session.execute(delete(CallPicks).where(CallPicks.user_id.in_(ids)))
    await session.execute(delete(CallTips).where(CallTips.user_id.in_(ids)))
    await session.execute(delete(DayPlan).where(DayPlan.user_id.in_(ids)))
    for call, note in TIP_NOTES:
        await session.execute(
            update(HubSpotCall).where(HubSpotCall.hubspot_id == call).values(note=note)
        )
    await add_missed_calls(session, now)
    # Each note once, and its promises go with it.
    calls_read = sorted({call for call, *_ in HELPER_PROMISES})
    await session.execute(delete(PromiseRead).where(PromiseRead.source_id.in_(calls_read)))
    accounts = {user.hubspot_owner_id: user.id for user in people if user.hubspot_owner_id}
    notes_read, promises = sample_promises(now, accounts)
    session.add_all(notes_read)
    await session.flush()
    session.add_all(promises)
    admin = next((user for user in people if user.email == admin_email), None)
    thanks = sample_thank_you(now, admin)  # with sign-in off it is nobody's, so everybody sees it
    await session.execute(delete(ThankYou).where(ThankYou.meeting_id == thanks.meeting_id))
    session.add(thanks)
    questions = questions_of(await effective_settings(session))
    answers = [{"key": key, "text": "\n".join(lines)} for key, lines in HELPER_DRAFT]
    draft = [{"key": key, "lines": list(lines)} for key, lines in HELPER_DRAFT]
    newest = draft_week(now)  # the week Friday's job drafts: the one Today asks about
    today = melbourne_day(now)
    reports = 0
    for user in people:
        week = newest
        for place, numbers in enumerate(HELPER_NUMBERS):
            # The demo Admin's newest report waits for a look. Every other one is sent.
            waiting = place == 0 and admin_email is not None and user.email == admin_email
            sent_at = None if waiting else min(now, week.ends_at + timedelta(hours=10))
            session.add(
                WeeklyReport(
                    user_id=user.id,
                    week_start=week.start,
                    status="ready" if waiting else "sent",
                    trigger="job",
                    stage=2,
                    numbers=WeekNumbers(*numbers).as_json(),
                    counted_at=now,
                    questions=questions,
                    facts={"sample": True},
                    draft=draft,
                    answers=answers,
                    ai_written=True,
                    drafted_at=now - timedelta(hours=1),
                    sent_at=sent_at,
                )
            )
            reports += 1
            week = week.previous()
        calls = HELPER_CALLS.get(user.hubspot_owner_id or "", ())
        candidates = [
            Candidate(
                key=key,
                name=name,
                score=40 - 5 * place,
                reasons=(Reason(kind=cast(Kind, kind), text=reason, plain=reason),),
            )
            for place, (key, name, kind, reason, _, _) in enumerate(calls)
        ]
        picks = [
            Pick(
                key=key,
                name=name,
                why_now=why,
                first_line=line,
                reasons=(reason,),
                kinds=(cast(Kind, kind),),
                ai_written=True,
            )
            for key, name, kind, reason, why, line in calls
        ]
        if picks:
            session.add(
                CallPicks(
                    user_id=user.id,
                    day=today,
                    status="ready",
                    candidates=as_json(candidates),
                    picks=as_json(picks),
                    facts={"sample": True, "candidates": len(candidates)},
                    ai_written=True,
                    finished_at=now,
                )
            )
        best_calls, habits = HELPER_TIPS.get(user.hubspot_owner_id or "", (0, ()))
        if habits:
            tips = [
                Tip(text=habit, times=len(calls), call_ids=[f"hubspot:{call}" for call in calls])
                for habit, calls in habits
            ]
            session.add(
                CallTips(
                    user_id=user.id,
                    status="ready",
                    tips=[tip.model_dump() for tip in tips],
                    best_calls=best_calls,
                    facts={"sample": True},
                    written_at=now - TIPS_AGE,
                    finished_at=now - TIPS_AGE,
                    copied_at=now - TIPS_AGE,
                )
            )
        if user.hubspot_owner_id == DEMO_OWNER:
            plan = saved(sample_day_plan(today))
            made_at = min(now, datetime.combine(today, time(6, 56), tzinfo=MELBOURNE))
            session.add(
                DayPlan(
                    user_id=user.id,
                    day=today,
                    status="ready",
                    stage=2,
                    items=list(plan.items),
                    did_not_fit=list(plan.did_not_fit),
                    facts={"sample": True, "tasks": len(DAY_TASKS), "calendar": "connected"},
                    planned_from=datetime.combine(today, time(8, 30), tzinfo=MELBOURNE),
                    copied_at=now,
                    ai_written=True,
                    started_at=made_at,
                    finished_at=made_at,
                    written_at=made_at,
                )
            )
    await session.commit()
    return (
        f"Added the AI helpers' made-up rows: {reports} weekly reports, today's first calls and "
        f"call tips for {len(people)} {'person' if len(people) == 1 else 'people'}, "
        f"{len(promises)} promises and a thank-you email."
    )


# --- The week's summary in Calendar (PLAN-V41 T2-6) ----------------------------------------------

# The demo Admin's summary of this week, by the client's HubSpot id: what the meeting is about, one
# thing to do in it, and the calls it rests on. Anyone else they meet is new to us.
WEEK_LINES: dict[str, tuple[str, str, tuple[str, ...]]] = {
    "990000204": (
        "A first look at their floor, and when their lease ends.",
        "Bring the two floor layouts we promised, and the builder's answer about the power.",
        ("990000404",),
    ),
}


async def add_sample_week_summary(session: Any, now: datetime, admin_email: str | None) -> str:
    """The demo Admin's summary of this week, over the client meetings the samples before it made:
    the week is read with Calendar's own reader, so the lines sit on the meetings it shows. Written
    afresh on every start, and only while one of `WEEK_LINES`'s meetings is still to come this week.
    No Claude request: every word here is made up."""
    from types import SimpleNamespace

    from sqlalchemy import delete, select

    from apps.companies.helper_models import WeekSummary
    from apps.companies.meeting_store import MeetingSource
    from apps.companies.week_summary import Known, own_week_line, source_label
    from apps.companies.week_summary_gather import (
        Person,
        SavedLines,
        SavedSource,
        monday_of,
        read_week,
    )
    from core.ai_notes import MELBOURNE
    from core.apps import load_apps
    from core.auth.models import User
    from core.config import get_settings
    from core.hubspot.meetings import MeetingsStatus

    async def ready(session: Any) -> MeetingsStatus:
        return MeetingsStatus(state="ready")  # the samples are the copy, synced or not

    user = (
        await session.scalar(select(User).where(User.email == admin_email)) if admin_email else None
    )
    if user is None:
        return "No demo Admin, so there is no summary of a week."
    await session.execute(delete(WeekSummary).where(WeekSummary.user_id == user.id))
    await session.commit()
    today = now.astimezone(MELBOURNE).date()
    monday = monday_of(today)
    app: Any = SimpleNamespace(
        state=SimpleNamespace(
            apps=load_apps(get_settings().apps), meeting_source=MeetingSource(status=ready)
        )
    )
    mine = await read_week(session, app, Person.of(user), monday)
    coming = mine.to_come(now)
    if not any(item.company_key in WEEK_LINES for item in coming):
        return "The demo Admin's week in Calendar has no summary: their first meeting is next week."
    called = {call: now - timedelta(days=days) for call, _, _, days in DASH_CALLS}
    sources: list[SavedSource] = []
    lines: list[SavedLines] = []
    for item in coming:
        about, suggestion, calls = WEEK_LINES.get(item.company_key or "", (None, None, ()))
        rests_on = [len(sources) + place for place, _ in enumerate(calls)]
        for call in calls:
            day = called[call].astimezone(MELBOURNE).date()
            label = source_label(Known("promise", "", day=day), today)
            sources.append(SavedSource(kind="promise", label=label, link=None))
        lines.append(
            SavedLines(
                key=item.key,
                company=item.company_key,
                about=about,
                suggestion=suggestion,
                suggestion_sources=rests_on,
                nothing=about is None,
            )
        )
    written_at = now - timedelta(minutes=40)
    session.add(
        WeekSummary(
            user_id=user.id,
            week_start=monday,
            status="ready",
            trigger="job",
            stage=2,
            headline=f"{own_week_line(mine.days)} Sample Engineering wait for two floor layouts.",
            meetings=[line.model_dump(mode="json") for line in lines],
            sources=[source.model_dump(mode="json") for source in sources],
            facts={"sample": True},
            copied_at=now,
            fingerprint=mine.fingerprint,
            ai_written=True,
            started_at=written_at,
            finished_at=written_at,
            written_at=written_at,
        )
    )
    await session.commit()
    return f"The demo Admin's week in Calendar has a summary of {len(mine.items)} client meetings."


# --- Reporting's AI helpers (PLAN-V35 T5-7) -----------------------------------------------------

# What the made-up note says after code's own first line: words only, so no number can be wrong.
NOTE_WHY = {
    "bd": "The numbers suggest leads wait longest between the first call and a meeting.",
    "sales": "The numbers suggest the open deals that have gone quiet hold the forecast back.",
}
NOTE_NEXT = "Start with the rows at the top of Do next."
# Leads that worked, by month, the newest first: (key, leads sent, had a meeting, had a deal).
# New CEO stays under 5 leads in all, so it shows as too few to judge though each one met.
WORKED_SOURCES = (
    (("web", 9, 4, 1), ("property_daily", 6, 1, 0), ("newsletter", 2, 0, 0)),
    (("web", 8, 3, 1), ("property_daily", 5, 1, 0), ("unknown", 2, 0, 0)),
    (("web", 7, 3, 0), ("property_daily", 6, 0, 0)),
    (("web", 6, 2, 1), ("property_daily", 4, 1, 0), ("newsletter", 1, 0, 0)),
)
WORKED_SIGNS = (
    (("fast_growth", 7, 4, 1), ("lease_ending", 6, 1, 0), ("capital_raise", 3, 0, 0)),
    (("fast_growth", 6, 3, 1), ("lease_ending", 5, 1, 0), ("new_ceo", 1, 1, 0)),
    (("fast_growth", 5, 2, 0), ("lease_ending", 6, 1, 0), ("new_ceo", 1, 1, 0)),
    (("fast_growth", 5, 2, 1), ("lease_ending", 4, 1, 0), ("capital_raise", 1, 0, 0)),
)
WORKED_SOURCE_WORDS = {
    "web": "Web search",
    "property_daily": "Property Daily",
    "newsletter": "Newsletters",
    "unknown": "The watchlist, a typed name or an older lead",
}
WORKED_LINES = (
    "Fast growth and Web search brought the most meetings.",
    "Look for more companies that are growing fast, and read the small groups with care.",
)
# A word in a question, and the question the fake Claude picks for it.
ASK_WORDS = (
    ("meeting", "bd.first_meetings"),
    ("call", "bd.calls_made"),
    ("won", "sales.won_quarter"),
    ("win", "sales.win_rate"),
)


class HelperClaude:
    """The fake Claude for Reporting's AI helpers, in front of the Lead Finder's fake one, which
    answers everything else. No request leaves this computer.

    - Ask your numbers: it picks a question by a word in what was asked (`ASK_WORDS`), "me" when
      the words say "my" or "I", and "none" for anything else.
    - What changed and Leads that worked: a few words that hold no number, so the number check
      keeps them, and the first button or group on code's list.
    """

    def __init__(self, inner: Any) -> None:
        self._inner = inner

    def __getattr__(self, name: str) -> Any:
        return getattr(self._inner, name)

    async def ask(self, *, system: str, prompt: str, form: Any, **more: Any) -> Any:
        from apps.dashboards.ask import NumbersPick
        from apps.dashboards.leads_worked import LeadsWorkedAnswer
        from apps.dashboards.notes import WhatChangedAnswer
        from core.claude.client import Reply
        from core.claude.pricing import Usage

        parsed: Any
        if form is NumbersPick:
            asked = prompt.rsplit("<asked>", 1)[-1].casefold()
            listed = prompt.split("</questions>", 1)[0]
            key = next((key for word, key in ASK_WORDS if word in asked and key in listed), "none")
            words = set(asked.replace("?", " ").split())
            mine = bool(words & {"my", "i", "mine"})
            week = "last week" in asked or "week ago" in asked
            parsed = NumbersPick(
                question=key, scope="me" if mine else "team", when="week_ago" if week else "now"
            )
        elif form is WhatChangedAnswer:
            module = "sales" if "Sales pipeline" in prompt else "bd"
            parsed = WhatChangedAnswer(lines=[NOTE_WHY[module], NOTE_NEXT], action="a1")
        elif form is LeadsWorkedAnswer:
            parsed = LeadsWorkedAnswer(lines=list(WORKED_LINES), look_for=["g1"])
        else:
            return await self._inner.ask(system=system, prompt=prompt, form=form, **more)
        await asyncio.sleep(0.3)  # long enough to see the page wait
        return Reply(
            model=more.get("model") or "claude-haiku-5-5",
            stop_reason="end_turn",
            parsed=parsed,
            text=parsed.model_dump_json(),
            sources=(),
            queries=(),
            usage=Usage(input_tokens=600, output_tokens=80),
            cost_usd=Decimal("0.002"),
        )


def sample_worked_months(now: datetime) -> list[Any]:
    """Four made-up months of Leads that worked, the newest first (`WORKED_SOURCES`)."""
    from apps.dashboards import leads_worked as lw
    from apps.lead_finder.found_by import sign_words

    newest = lw.cohort_of(lw.month_of(now))
    months = []
    for back, (sources, signs) in enumerate(zip(WORKED_SOURCES, WORKED_SIGNS, strict=True)):
        months.append(
            lw.MonthCounts(
                month=lw.months_before(newest, back),
                sent=sum(sent for _, sent, _, _ in sources),
                met=sum(met for _, _, met, _ in sources),
                deals=sum(deals for _, _, _, deals in sources),
                source=[
                    lw.GroupCount(
                        key=key, label=WORKED_SOURCE_WORDS[key], sent=sent, met=met, deals=deals
                    )
                    for key, sent, met, deals in sources
                ],
                sign=[
                    lw.GroupCount(key=key, label=sign_words(key), sent=sent, met=met, deals=deals)
                    for key, sent, met, deals in signs
                ],
            )
        )
    return months


# What the sample weekly reports say, as the team's summary of them (PLAN-V41 T3-7).
TEAM_LINES = (
    ("wins", "A first meeting with Sample Engineering is booked, and Sample Accounting rang back."),
    ("help", "A price guide for Sample Dental Group is missing."),
    ("focus", "Send Sample Engineering their pre-read, and follow up Sample Dental Group."),
)


async def add_sample_team_summary(session: Any, now: datetime) -> str | None:
    """The team's summary in the e2e database, of the newest week that two sample people sent a
    report for (with no demo Admin there is none). Written afresh on every start, after the weekly
    reports. It shows under Reporting's BD pipeline while the team summary is switched on. No
    Claude request: every word here is made up."""
    from sqlalchemy import delete, func, select

    from apps.companies.helper_models import TeamSummary, WeeklyReport

    week = await session.scalar(
        select(WeeklyReport.week_start)
        .where(WeeklyReport.status == "sent")
        .group_by(WeeklyReport.week_start)
        .having(func.count() >= 2)
        .order_by(WeeklyReport.week_start.desc())
        .limit(1)
    )
    if week is None:
        return None
    sent = await session.scalars(
        select(WeeklyReport.id).where(
            WeeklyReport.week_start == week, WeeklyReport.status == "sent"
        )
    )
    reports = [str(report) for report in sent]
    await session.execute(delete(TeamSummary).where(TeamSummary.week_start == week))
    session.add(
        TeamSummary(
            week_start=week,
            status="ready",
            lines={part: [{"text": text, "reports": reports}] for part, text in TEAM_LINES},
            report_ids=reports,
            reports_due=len(reports),
            facts={"sample": True},
            ai_written=True,
            started_at=now,
            finished_at=now,
            written_at=now,
        )
    )
    await session.commit()
    return f"Added the team's summary of {len(reports)} of them, for Reporting's BD pipeline."


async def add_sample_report_helpers(session: Any, now: datetime) -> str:
    """Reporting's AI helpers' made-up rows in the e2e database (see the module text), after the
    Dashboards' numbers: this week's What changed notes, and four months of Leads that worked.
    Written afresh on every start. No Claude request: every word here is made up, and every
    number in a line is code's own count."""
    from sqlalchemy import delete

    from apps.dashboards import leads_worked as lw
    from apps.dashboards import notes, service
    from apps.dashboards.cache import DashboardCache
    from apps.dashboards.modules import MODULES, find
    from apps.dashboards.tables import DashboardNote
    from core.apps import load_apps
    from core.config import get_settings
    from core.prefs.service import effective_settings

    await session.execute(delete(DashboardNote))
    await session.commit()  # counting a report ends its read, so nothing may wait unsaved
    settings = await effective_settings(session)
    specs = load_apps(get_settings().apps)
    cache = DashboardCache()
    rows: list[Any] = []
    for key in notes.NOTED:
        module = find(key, MODULES)
        if module is None:
            continue
        dashboard = await service.counted(
            module,
            cache=cache,
            session=session,
            specs=specs,
            settings=settings,
            now=now,
            scope="team",
            owner_id=None,
        )
        changes = notes.changes_of(dashboard, now)
        if changes is None:
            continue
        rows.append(
            DashboardNote(
                module=key,
                kind=notes.KIND,
                period_start=notes.week_start(now),
                status="ready",
                facts={"sample": True},
                code_lines=list(changes.code_lines),
                lines=[changes.code_lines[0], NOTE_WHY[key], NOTE_NEXT],
                extra={"action": notes.saved_action(changes.code_action), "action_by": "code"},
                ai_written=True,
                finished_at=now,
            )
        )
    written = len(rows)
    months = sample_worked_months(now)
    period = lw.month_of(now)
    for back, counts in enumerate(months):
        window = lw.window_of(months[back:])  # as it stood when that month was written
        newest = back == 0
        rows.append(
            DashboardNote(
                module=lw.MODULE,
                kind=lw.KIND,
                period_start=lw.months_before(period, back),
                status="ready",
                facts={"sample": True},
                code_lines=lw.code_lines(window),
                lines=[lw.code_lines(window)[0], *WORKED_LINES] if newest else None,
                extra={
                    "month": counts.model_dump(mode="json"),
                    "look_for": lw.saved_picks(lw.code_look_for(window)),
                    "look_for_by": "ai" if newest else "code",
                },
                ai_written=newest,
                finished_at=now,
            )
        )
    session.add_all(rows)
    await session.commit()
    return (
        f"Added Reporting's made-up notes: {written} What changed notes and {len(months)} "
        "months of Leads that worked. Ask your numbers is on."
    )


# --- The Strategy meeting's made-up week (PLAN-V38) ----------------------------------------------

STRATEGY_NAMESPACE = uuid.UUID("5a7e9e00-0000-4000-8000-000000000038")


def strategy_id(key: str) -> uuid.UUID:
    """A sample row's id, the same on every start, so a browser check can open it."""
    return uuid.uuid5(STRATEGY_NAMESPACE, key)


# Each key project: (key, deal, group, Focus follow-up, rating, its strategy date, its CR rep). The
# deals are the Dashboards' made-up ones, so each value and close date is theirs. The strategy
# date: "this" (a week on, in this quarter), "passed" (6 days ago), "next" (next quarter) or none.
# The CR rep: "jo", "demo" (the demo Admin with --auth, else Jo) or nobody.
STRATEGY_PROJECTS: tuple[tuple[str, str, str, bool, int | None, str | None, str | None], ...] = (
    ("legal", "990000521", "bd", False, 4, "this", None),  # Jo's: saved since the meeting
    ("labs", "990000522", "bd", False, 3, "passed", None),  # Pat's (the demo Admin's): a draft
    ("council", "990000526", "bd", False, 4, "next", None),  # moved to next quarter since
    ("retail", "990000523", "bd", True, 3, None, None),  # Focus follow-up
    ("insurance", "990000524", "cr", False, 2, None, "jo"),  # not started, with a late action
    ("tech", "990000525", "cr", False, 4, None, "demo"),  # nothing new since its update
    ("hotels", "990000528", "cr", False, None, None, None),  # new since the last meeting
    ("airline", "990000529", "cr", False, 5, None, None),  # next quarter, in the news
)
# What the last meeting's copy held where it differs from the list today: a value in dollars, or
# a close date a week earlier (the meeting moved it, and the change went to HubSpot).
STRATEGY_THEN: dict[str, dict[str, Any]] = {
    "legal": {"dollars": 300_000},  # its value rose since
    "council": {"strategy": "this"},  # its strategy date moved to next quarter since
    "tech": {"close_days": -7},  # the meeting moved its close date a week on
    "airline": {"dollars": 2_800_000},  # its value fell since
}
# Each project's status updates: (before the last meeting, since it). None: none saved.
STRATEGY_STATUS: dict[str, tuple[str | None, str | None]] = {
    "legal": (
        "Test fit under way. Their board meets next month.",
        "Test fit sent on Monday. Their board decides by the strategy date.",
    ),
    "retail": (
        "Waiting on their new head of property.",
        "Their new head of property starts in January.",
    ),
    "council": ("Budget review first, so the strategy waits for next quarter.", None),
    "tech": ("Lease ends in March. The site walk is next.", None),
    "airline": ("Second campus on hold until their results.", None),
}
# The last meeting's actions: (key, project, owner, what, due in days from today, done, its task
# in HubSpot). The late one was due yesterday; the done one was ticked on the Actions page.
STRATEGY_ACTIONS: tuple[tuple[str, str, str, str, int, bool, str], ...] = (
    ("legal", "legal", "jo", "Send Sample Legal Partners the test fit", 4, False, "990000961"),
    ("insurance", "insurance", "jo", "Call Sample Insurance about their lease end", -1, False,
     "990000962"),
    ("tech", "tech", "demo", "Book the site walk with Sample Tech", 2, True, "990000963"),
    ("labs", "labs", "demo", "Confirm Sample Labs' new strategy date", 3, False, "990000964"),
)  # fmt: skip
STRATEGY_NOTES = (
    ("legal", "Board meets next month. Send the test fit before then."),
    ("council", "Their budget review comes first, so the strategy moves to next quarter."),
)
STRATEGY_SUMMARY = (
    "7 of 7 projects talked about, one with nothing to discuss.",
    "4 actions agreed, and Sample Tech's contract date moved a week.",
    "Sample Council's strategy waits for their budget review.",
)
# The question on each "Talk about these first" card, by its first reason, as AI writes it ahead.
STRATEGY_QUESTIONS = {
    "put_first": "What did we want to check first this week?",
    "date_passed": "What is the new strategy date?",
    "late_action": "When will the late action be done, and by whom?",
    "moved": "What keeps moving the date?",
    "quiet": "Who has spoken to them since the last meeting?",
    "no_next_action": "What is the next step, and who owns it?",
}
# The news on two projects, in the news writer's own shape (kind, day, what, why, link, site), so
# the panel and the meeting screen show it. Made up, with a reserved domain, so no link leads to a
# real site. Each day is this many days before today.
STRATEGY_NEWS = {
    "airline": (
        ("move", 6, "Sample Airline plans a second campus.", "Two sites can mean a new fit-out."),
        ("hiring", 12, "Sample Airline is hiring 40 engineers.", "More staff need more desks."),
    ),
    "legal": (
        ("new_leader", 9, "Sample Legal Partners names a new managing partner.",
         "A new leader often reviews the office."),
    ),
}  # fmt: skip
_CARD_TEXTS = frozenset({"company", "project", "status_update", "next_action"})


def add_strategy_tasks(fake: Any, today: date) -> None:
    """The last meeting's tasks in the fake HubSpot, so the Actions page's task check finds them
    and a tick or an Undo changes them: the open ones not started, the done one completed."""
    companies = {
        row["hubspot_deal_id"]: row["hubspot_company_id"] for row in sample_dashboard_deals(today)
    }
    deals = {key: deal for key, deal, *_ in STRATEGY_PROJECTS}
    for _, project, owner, what, days, done, task_id in STRATEGY_ACTIONS:
        fake.add_task(
            task_id,
            companies=[companies[deals[project]]],
            hs_task_subject=what,
            hs_task_status="COMPLETED" if done else "NOT_STARTED",
            hubspot_owner_id=JO if owner == "jo" else PAT,
            hs_timestamp=f"{(today + timedelta(days=days)).isoformat()}T22:00:00Z",
        )


async def add_sample_strategy(
    session: Any, now: datetime, admin_email: str | None = None, *, own_settings: bool = True
) -> str:
    """The Strategy meeting's made-up week in the e2e database (see the module text), after the
    Dashboards' sample (its deals and Jo's account) and the demo Admin. Written afresh: each row
    this made before is removed first, with what hangs off it. `own_settings`: it also switches
    its two AI helpers on in Settings (`SAMPLE_SETTINGS`). False for the demo site's reset."""
    from sqlalchemy import delete, or_, select
    from sqlalchemy.dialects.postgresql import insert

    from apps.strategy_meeting import cycle, project_list, project_store
    from apps.strategy_meeting.now import read_week
    from apps.strategy_meeting.rules import Quarters, cents_of, place
    from apps.strategy_meeting.tables import (
        Action,
        AgreedChange,
        Meeting,
        MeetingProject,
        Note,
        Project,
        ProjectChange,
        Send,
        Update,
        UpdateField,
        WrittenAhead,
    )
    from core.auth.models import User
    from core.hubspot.models import HubSpotCompany, HubSpotDeal
    from core.prefs.models import Setting
    from core.prefs.service import effective_settings

    deal_ids = [deal for _, deal, *_ in STRATEGY_PROJECTS]
    ids = [strategy_id(key) for key, *_ in STRATEGY_PROJECTS]
    await session.execute(delete(Meeting).where(Meeting.id == strategy_id("meeting")))
    await session.execute(
        delete(Project).where(or_(Project.id.in_(ids), Project.hubspot_deal_id.in_(deal_ids)))
    )
    # The question on each card, and news that matters (Part 6), show only with their switches on:
    # here they are, for the fake Claude.
    for key in STRATEGY_SWITCHES if own_settings else ():
        switch = insert(Setting).values(key=key, value=True)
        await session.execute(
            switch.on_conflict_do_update(index_elements=[Setting.key], set_={"value": True})
        )
    jo = await session.scalar(select(User).where(User.email == DASH_REP[0]))
    if jo is None:
        raise SystemExit(
            "The Strategy meeting's sample needs Jo's account: add the Dashboards' first."
        )
    if "strategy_meeting.join" not in jo.features:
        jo.features = [*jo.features, "strategy_meeting.join"]  # on the team: can own an action
    demo = (
        await session.scalar(select(User).where(User.email == admin_email)) if admin_email else None
    )
    who = {"jo": jo.id, "demo": (demo or jo).id}
    await session.flush()
    settings = await effective_settings(session)
    today = cycle.today_of(now)
    quarters = Quarters.of(today)
    schedule = cycle.schedule_of(settings)
    last_on = cycle.first_on_or_after(schedule, today - timedelta(days=7))  # within the last week
    started = datetime.combine(last_on, schedule.at, tzinfo=cycle.MELBOURNE).astimezone(UTC)
    ended = started + timedelta(minutes=65)
    sent_at = ended + timedelta(minutes=40)

    deals = {
        deal.hubspot_deal_id: deal
        for deal in await session.scalars(
            select(HubSpotDeal).where(HubSpotDeal.hubspot_deal_id.in_(deal_ids))
        )
    }
    if len(deals) != len(deal_ids):
        raise SystemExit("The Strategy meeting's sample needs the Dashboards' made-up deals.")
    companies = dict(
        (
            await session.execute(
                select(HubSpotCompany.hubspot_id, HubSpotCompany.name).where(
                    HubSpotCompany.hubspot_id.in_(
                        [deal.hubspot_company_id for deal in deals.values()]
                    )
                )
            )
        ).all()
    )

    def strategy_day(when: str | None) -> date | None:
        if when == "this":
            return min(today + timedelta(days=7), quarters.this_last)
        if when == "passed":
            return today - timedelta(days=6)
        if when == "next":
            return quarters.next_first + timedelta(days=20)
        return None

    projects: dict[str, Project] = {}
    for key, deal_id, group, focus, rating, when, rep in STRATEGY_PROJECTS:
        deal = deals[deal_id]
        deal_name, company_name = project_store.names_of(
            deal.name, companies.get(deal.hubspot_company_id or "")
        )
        added = sent_at + timedelta(hours=1) if key == "hotels" else started - timedelta(days=21)
        projects[key] = Project(
            id=strategy_id(key),
            hubspot_deal_id=deal_id,
            deal_name=deal_name,
            company_name=company_name,
            group_key=group,
            focus=focus,
            rating=rating,
            strategy_on=strategy_day(when),
            cr_rep_id=who[rep] if rep else None,
            added_at=added,
            created_at=added,
            updated_at=added,
        )
    session.add_all(projects.values())
    await session.flush()
    for project in projects.values():
        session.add(
            ProjectChange(
                project_id=project.id,
                changed_at=project.added_at,
                field="added",
                to_value=project.group_key,
                via="set_up" if project.added_at < started else "hand",
                changed_by=None if project.added_at < started else who["demo"],
            )
        )
    council = projects["council"]
    session.add(
        ProjectChange(
            project_id=council.id,
            changed_by=jo.id,
            changed_at=ended + timedelta(hours=2),
            field="strategy_on",
            from_value=str(strategy_day("this")),
            to_value=str(council.strategy_on),
            via="hand",
        )
    )

    # The last meeting, ended, with its minutes and summary sent.
    chair = who["demo"]
    meeting = Meeting(
        id=strategy_id("meeting"),
        meeting_on=last_on,
        chair_id=chair,
        state="ended",
        started_at=started,
        ended_at=ended,
        came=[str(person) for person in dict.fromkeys([chair, jo.id])],
        ai_summary="\n".join(STRATEGY_SUMMARY),
        minutes_sent_at=sent_at,
        summary_sent_at=sent_at,
        created_at=started,
        updated_at=sent_at,
    )
    session.add(meeting)
    await session.flush()
    then_quarters = Quarters.of(last_on)
    copies: dict[str, MeetingProject] = {}
    for position, (key, deal_id, group, focus, rating, when, _) in enumerate(
        (spec for spec in STRATEGY_PROJECTS if spec[0] != "hotels"), 1
    ):
        deal, project, then = deals[deal_id], projects[key], STRATEGY_THEN.get(key, {})
        strategy_on = strategy_day(then.get("strategy", when))
        close_on = deal.close_date
        if close_on is not None and "close_days" in then:
            close_on += timedelta(days=then["close_days"])
        dollars = then.get("dollars")
        owner = (
            jo.id if deal.owner_id == JO else (demo.id if demo and deal.owner_id == PAT else None)
        )
        before, _ = STRATEGY_STATUS.get(key, (None, None))
        copies[key] = MeetingProject(
            meeting_id=meeting.id,
            project_id=project.id,
            hubspot_deal_id=deal_id,
            deal_name=project.deal_name,
            company_name=project.company_name,
            section=place(
                "cr" if group == "cr" else "bd", focus, strategy_on, close_on, then_quarters
            ).section,
            position=position,
            amount_cents=dollars * 100 if dollars is not None else cents_of(deal.amount_aud),
            close_on=close_on,
            strategy_on=strategy_on,
            rating=rating,
            status_text=before,
            owner_id=owner,
            owner_name=deal.owner,
            cr_rep_id=project.cr_rep_id,
            cr_rep_name="Jo Sample" if project.cr_rep_id == jo.id else None,
            ready=before is not None,
            discussed_at=None if key == "retail" else started + timedelta(minutes=5 * position),
            nothing_to_discuss=key == "retail",
            created_at=started,
        )
    session.add_all(copies.values())
    for number, (key, body) in enumerate(STRATEGY_NOTES, 1):
        session.add(
            Note(
                meeting_id=meeting.id,
                project_id=projects[key].id,
                author_id=chair,
                client_key=f"sample-{number}",
                body=body,
                ai_state="kept",
                created_at=started + timedelta(minutes=10 * number),
                updated_at=started + timedelta(minutes=10 * number),
            )
        )
    actions: list[Action] = []
    for key, project_key, owner_key, what, days, done, task_id in STRATEGY_ACTIONS:
        made = started + timedelta(minutes=30)
        actions.append(
            Action(
                id=strategy_id(f"action-{key}"),
                meeting_id=meeting.id,
                project_id=projects[project_key].id,
                hubspot_deal_id=projects[project_key].hubspot_deal_id,
                what=what,
                owner_id=who[owner_key],
                due_on=today + timedelta(days=days),
                status="done" if done else "open",
                done_at=now - timedelta(days=1) if done else None,
                done_by=who[owner_key] if done else None,
                hubspot_task_id=task_id,
                created_by=chair,
                created_at=made,
                updated_at=now - timedelta(days=1) if done else made,
            )
        )
    session.add_all(actions)
    tech = copies["tech"]
    change = AgreedChange(
        id=strategy_id("change-tech"),
        meeting_id=meeting.id,
        project_id=projects["tech"].id,
        hubspot_deal_id=tech.hubspot_deal_id,
        kind="deal",
        field="close_date",
        from_value=str(tech.close_on),
        to_value=str(deals[tech.hubspot_deal_id].close_date),
        created_by=chair,
        created_at=started + timedelta(minutes=40),
    )
    session.add(change)
    await session.flush()
    # What the minutes sent, each part once (`send.py` keys).
    parts: list[tuple[str, str, dict[str, Any]]] = [
        (f"task:{action.id}", "task", {"action_id": action.id, "project_id": action.project_id})
        for action in actions
    ]
    parts.append((f"change:{change.id}", "deal_change", {"change_id": change.id}))
    parts += [
        (f"note:{copy.project_id}", "deal_note", {"project_id": copy.project_id})
        for copy in copies.values()
        if copy.discussed_at is not None
    ]
    owning = {action.owner_id for action in actions if action.status == "open"}
    parts += [
        (f"email:{person}", "email" if person in owning else "summary_email", {"person_id": person})
        for person in dict.fromkeys([chair, jo.id, *owning])
    ]
    session.add_all(
        Send(
            meeting_id=meeting.id,
            key=key,
            kind=kind,
            state="sent",
            tries=1,
            sent_at=sent_at,
            created_at=sent_at,
            updated_at=sent_at,
            **more,
        )
        for key, kind, more in parts
    )

    # The status updates: the last meeting's, and the next meeting's (saved, a draft, or none).
    await session.flush()
    meeting_on = (await read_week(session, settings, now)).meeting_on
    linked = {JO: jo.id, PAT: demo.id if demo is not None else None}
    updates = 0
    for key, (before, since) in STRATEGY_STATUS.items():
        project = projects[key]
        owner = project.cr_rep_id or linked.get(deals[project.hubspot_deal_id].owner_id or "")
        for meeting_day, text, saved in (
            (last_on, before, started - timedelta(days=1)),
            (meeting_on, since, now - timedelta(hours=2)),
        ):
            if text is None:
                continue
            updates += 1
            session.add(
                Update(
                    project_id=project.id,
                    meeting_on=meeting_day,
                    owner_id=owner,
                    state="saved",
                    ai_text=text,
                    ai_made_at=saved - timedelta(hours=10),
                    code_text=text,
                    saved_text=text,
                    saved_by=owner,
                    saved_at=saved,
                    created_at=saved - timedelta(hours=10),
                    updated_at=saved,
                )
            )
    labs = projects["labs"]
    draft = Update(
        id=strategy_id("update-labs"),
        project_id=labs.id,
        meeting_on=meeting_on,
        owner_id=linked[PAT],
        ai_text="Their strategy date passed. They asked for two more weeks to agree the brief.",
        ai_next_action="Confirm Sample Labs' new strategy date",
        ai_next_action_on=today + timedelta(days=3),
        ai_sources=[
            {
                "kind": "meeting",
                "id": str(meeting.id),
                "on": str(last_on),
                "label": "the last meeting",
            }
        ],
        ai_made_at=now - timedelta(hours=4),
        code_text="No update saved yet. Its strategy date has passed.",
        created_at=now - timedelta(hours=4),
        updated_at=now - timedelta(hours=4),
    )
    session.add(draft)
    await session.flush()
    session.add(
        UpdateField(
            update_id=draft.id,
            field="strategy_on",
            source="ai",
            value_on=today + timedelta(days=21),
            why="from the last meeting's notes",
        )
    )
    updates += 1

    # The texts written ahead: news on two projects, and the question on each card the list
    # picks now (by Key projects' own code, so each question is for the card's facts today).
    for key, found in STRATEGY_NEWS.items():
        url = f"https://example.com/news/sample-{key}"
        session.add(
            WrittenAhead(
                kind="news",
                subject=str(projects[key].id),
                project_id=projects[key].id,
                status="ready",
                lines=[
                    {
                        "kind": kind,
                        "on": (today - timedelta(days=days)).isoformat(),
                        "what": what,
                        "why": why,
                        "url": url,
                        "site": "example.com",
                    }
                    for kind, days, what, why in found
                ],
                sources=[{"label": "Made-up news", "url": url}],
                ai_written=True,
                made_at=now - timedelta(hours=5),
            )
        )
    await session.flush()
    listing = await project_list.read_list(session, settings, now, project_list.NOBODY)
    for card in listing.questions:
        shown = listing.cards[card.project_id]
        reason = shown.reasons[0].kind if shown.reasons else "no_next_action"
        session.add(
            WrittenAhead(
                kind="question",
                subject=str(card.project_id),
                project_id=card.project_id,
                status="ready",
                facts={key: value for key, value in card.line.items() if key not in _CARD_TEXTS},
                facts_key=card.key,
                code_lines=list(card.code_lines),
                lines=[STRATEGY_QUESTIONS[reason]],
                ai_written=True,
                made_at=now - timedelta(hours=1),
            )
        )
    written = len(STRATEGY_NEWS) + len(listing.questions)
    await session.commit()
    return (
        f"Added the Strategy meeting's made-up week: {len(projects)} key projects in "
        f"{len({row.section for row in listing.rows.values()})} sections, {updates} status "
        f"updates, the meeting on {last_on.day} {last_on:%b} with its minutes sent, "
        f"{len(actions)} actions and {written} texts written ahead."
    )


# --- The demo Admin's own (PLAN-V39 T2-1) --------------------------------------------------------


async def add_sample_calendar(
    session: Any, today: date, now: datetime, admin_email: str | None
) -> str:
    """The demo Admin's Outlook calendar is connected (to the fake Microsoft), and the sample
    week's client meeting is a booking made here."""
    from sqlalchemy import select

    from apps.calendar import lock
    from apps.calendar.tables import Booking, Connection
    from core.auth.models import User
    from core.config import get_settings

    settings = get_settings()
    booked = next(item for item in sample_events(today) if item.get("id") == DEMO_EVENT)
    user = (
        await session.scalar(select(User).where(User.email == admin_email)) if admin_email else None
    )
    if user is None:
        return "No demo Admin, so nobody's calendar is connected."
    session.add(
        Connection(
            user_id=user.id,
            status="connected",
            email="demo.admin@contour.example",
            microsoft_id="00000000-0000-0000-0000-00000000a001",
            access_token=lock.seal(DEMO_ACCESS, settings),
            refresh_token=lock.seal(DEMO_REFRESH, settings),
            expires_at=now + timedelta(days=30),
            time_zone="Australia/Melbourne",
            connected_at=now,
            teams_ok=True,
            teams_checked_at=now,
        )
    )
    session.add(
        Booking(
            user_id=user.id,
            source="calendar",
            send_key="demo-sample-booking",
            status="booked",
            title=booked["subject"],
            starts_at=booked["start"],
            ends_at=booked["end"],
            time_zone="Australia/Melbourne",
            place_kind="their_office",
            place=booked["place"],
            outlook_event_id=DEMO_EVENT,
            company_name="Sample Logistics Pty Ltd",
            contact_name="Pat Sample",
            hubspot_state="off",
        )
    )
    await session.commit()
    return "Connected the demo Admin's Outlook calendar (a fake one) with a sample fortnight."


async def make_admin_pat(session: Any, admin_email: str | None) -> bool:
    """The demo Admin is Pat Sample in the made-up HubSpot (`DEMO_OWNER`), so the Dashboards'
    Just me shows numbers, and the project manager of the Ops jobs kept for that person, so
    Today shows their lines. A person already linked to another owner keeps it. True when there
    is such a person."""
    from sqlalchemy import select

    from core.auth.models import User

    user = (
        await session.scalar(select(User).where(User.email == admin_email)) if admin_email else None
    )
    if user is None:
        return False
    if user.hubspot_owner_id is None:
        user.hubspot_owner_id = DEMO_OWNER
        user.hubspot_owner_matched_by = "person"
    await give_ops_jobs(session, user.id)
    await session.commit()
    return True


# --- The one fill (PLAN-V39 T2-1) ----------------------------------------------------------------


@dataclass(frozen=True)
class Fill:
    """What one fill is told."""

    sessions: Any  # the sessions to write with (an `async_sessionmaker`)
    today: date
    now: datetime
    admin_email: str | None  # the demo Admin. None: their own samples are left out
    embedder: Any  # the memory model, for the samples that are researched
    keep_settings: bool = False  # the samples save none of their own settings (`SAMPLE_SETTINGS`)


@dataclass(frozen=True)
class Step:
    """One sample: its name, what writes it, and what must be in before it."""

    name: str
    run: Callable[[Fill], Awaitable[str | None]]  # says what it added, or nothing
    needs: tuple[str, ...] = ()  # the samples that must be in first
    admin: bool = False  # only with a demo Admin


async def _signalhire(told: Fill) -> str:
    async with told.sessions() as session:
        card = await research_signalhire_sample(session, told.embedder, told.today)
    return f"Added {card.company}: Signal Hire details, people and a staff conflict (all fake)."


async def _research_reports(told: Fill) -> str:
    async with told.sessions() as session:
        rows = sample_reports(told.now)
        fresh = await fresh_report(session, told.now)
        if fresh is not None:
            rows.insert(0, fresh)
        session.add_all(rows)
        await session.commit()
    return f"Added {len(rows)} research reports for the Research tab (all fake)."


async def _deals(told: Fill) -> str:
    async with told.sessions() as session:
        deals = await add_sample_deals(session, told.today)
    return f"Added {len(deals)} made-up deals for the Deals tab: red, amber and green."


async def _growth(told: Fill) -> str:
    async with told.sessions() as session:
        cards = await research_growth_samples(session, told.embedder, told.today)
    async with told.sessions() as session:
        await add_hubspot_growth(session, told.now)
    names = ", ".join(card.company for card in cards)
    return f"Added {names} for the Growth part, and Sample Freight's snapshot (all fake)."


async def _dashboards(told: Fill) -> str:
    async with told.sessions() as session:
        return await add_sample_dashboards(session, told.now, own_settings=not told.keep_settings)


async def _ops(told: Fill) -> str:
    async with told.sessions() as session:
        return await add_sample_ops(session, told.now)


async def _admin(told: Fill) -> None:
    async with told.sessions() as session:
        await make_admin_pat(session, told.admin_email)


async def _calendar(told: Fill) -> str:
    async with told.sessions() as session:
        return await add_sample_calendar(session, told.today, told.now, told.admin_email)


async def _claims(told: Fill) -> str:
    async with told.sessions() as session:
        return await add_sample_claims(session, told.now, told.admin_email)


async def _card(told: Fill) -> str:
    async with told.sessions() as session:
        return await add_sample_card(session, told.now)


async def _helpers(told: Fill) -> str:
    async with told.sessions() as session:
        said = await add_sample_helpers(session, told.now, told.admin_email)
        team = await add_sample_team_summary(session, told.now)
        return f"{said} {team}" if team else said


async def _week_summary(told: Fill) -> str:
    async with told.sessions() as session:
        return await add_sample_week_summary(session, told.now, told.admin_email)


async def _report_helpers(told: Fill) -> str:
    async with told.sessions() as session:
        return await add_sample_report_helpers(session, told.now)


async def _strategy(told: Fill) -> str:
    async with told.sessions() as session:
        return await add_sample_strategy(
            session, told.now, told.admin_email, own_settings=not told.keep_settings
        )


async def _companies(told: Fill) -> str:
    from tests.e2e.companies import add_sample_companies

    async with told.sessions() as session:
        return await add_sample_companies(session, told.embedder, told.today, told.now)


# Every sample, in the order it is added. `needs` says why the order is what it is: a step runs
# only after each sample it names. A new plan's sample is one more line here.
STEPS: tuple[Step, ...] = (
    Step("signalhire", _signalhire),
    Step("research_reports", _research_reports, needs=("signalhire",)),  # its lead's report
    Step("deals", _deals),
    Step("growth", _growth, needs=("deals",)),  # Sample Freight is one of the deals' companies
    Step("dashboards", _dashboards, needs=("deals",)),  # the same pipeline's stages
    Step("ops", _ops, needs=("dashboards",)),  # jobs from the Dashboards' won deals, and Jo
    Step("admin", _admin, needs=("dashboards", "ops"), admin=True),  # Pat, and two Ops jobs
    Step("calendar", _calendar, needs=("admin",), admin=True),
    Step("claims", _claims, needs=("dashboards", "admin")),  # Jo's, and the demo Admin's own
    Step("card", _card, needs=("claims",)),  # Pat, who coded the lines
    Step("helpers", _helpers, needs=("dashboards", "admin")),
    # Calendar's own reader finds the meetings: the Dashboards' and the one booked here
    Step("week_summary", _week_summary, needs=("calendar", "helpers"), admin=True),
    Step("report_helpers", _report_helpers, needs=("dashboards",)),
    Step("strategy", _strategy, needs=("dashboards", "admin")),  # its deals, Jo and Pat
    # PLAN-V39 T2-2: the made-up HubSpot companies, where the client export would be. Last, so
    # every sample company has a profile for look-alikes. Its owners are the Dashboards' four.
    Step("companies", _companies, needs=("dashboards",)),
)


def check_order(steps: tuple[Step, ...] = STEPS) -> None:
    """Raises ValueError unless every step comes after the steps it needs, and no name is used
    twice."""
    seen: set[str] = set()
    for step in steps:
        if step.name in seen:
            raise ValueError(f"two samples are named {step.name}")
        missing = [need for need in step.needs if need not in seen]
        if missing:
            raise ValueError(f"the sample {step.name} must come after {', '.join(missing)}")
        seen.add(step.name)


def steps_to_run(
    *, admin: bool, only: Collection[str] | None = None, without: Collection[str] = ()
) -> list[Step]:
    """The samples a fill adds, in order: every one, or just `only`, less `without`, and less
    the demo Admin's own when there is no demo Admin. Raises ValueError for a name that is no
    sample, and for a sample asked for without one it needs."""
    check_order()
    names = {step.name for step in STEPS}
    unknown = (set(only or ()) | set(without)) - names
    if unknown:
        raise ValueError(f"no sample is named {', '.join(sorted(unknown))}")
    chosen = (names if only is None else set(only)) - set(without)
    for step in STEPS:
        lacking = [need for need in step.needs if need not in chosen]
        if step.name in chosen and lacking:
            raise ValueError(f"the sample {step.name} needs {', '.join(lacking)} too")
    return [step for step in STEPS if step.name in chosen and (admin or not step.admin)]


async def fill(
    sessions: Any,
    *,
    today: date,
    now: datetime,
    admin_email: str | None = None,
    embedder: Any = None,
    only: Collection[str] | None = None,
    without: Collection[str] = (),
    say: Callable[[str], None] | None = None,
    keep_settings: bool = False,
) -> list[str]:
    """Adds every sample, in order, and returns what each one said (`say` hears each line as it
    comes). The tables are expected empty of samples: the fake backend wipes its database
    first, and the demo site fills once, or wipes first (its reset).

    `sessions` makes the sessions to write with. `admin_email` is the demo Admin, or None.
    `only` adds just those samples, and `without` leaves those out (the fake backend leaves out
    the made-up companies: they are the demo site's own). A sample that is added needs each
    sample it names added too. It runs in the caller's event loop, and closes nothing.

    `keep_settings`: the samples save none of their own settings (`SAMPLE_SETTINGS`). The demo
    site's reset says so once a fill has saved them: the Settings page's choices then stay as a
    person left them (PLAN-V39 T4-3). The fake backend saves them at every start, as always.
    """
    steps = steps_to_run(admin=admin_email is not None, only=only, without=without)
    if embedder is None:
        from core.memory.embedder import get_embedder

        embedder = get_embedder()
    told = Fill(
        sessions=sessions,
        today=today,
        now=now,
        admin_email=admin_email,
        embedder=embedder,
        keep_settings=keep_settings,
    )
    said: list[str] = []
    for step in steps:
        line = await step.run(told)
        if line:
            said.append(line)
            if say is not None:
                say(line)
    return said
