"""About 40 made-up HubSpot companies (PLAN-V39 T2-2, choice 9).

The demo site never opens the client export, so these stand where it would be: companies with
offices, people, calls, meetings and a few deals, spread over the states, sizes and industries
the screens filter by. Companies, its search, call prep and look-alikes then have something to
show. They are the demo site's own: the fake backend leaves them out (`serve.add_samples`), so
it starts with the samples it always had.

**One definition, two places.** Each record is written once, as HubSpot would hold it:
`add_made_up_hubspot` puts them in the fake HubSpot. Our copy is then made from that same fake
HubSpot with the sync's own code (`add_sample_companies`), so the copy holds what a sync of the
stand-in would bring: nothing here writes a row by hand that HubSpot's stand-in doesn't have.

**Nobody exists, and nothing reaches anyone.**

- Every company is "Sample ...", and every person is a first name with "Sample", "Example" or
  "Demo".
- Websites and emails are on `example.com` (RFC 2606: kept for examples, it leads nowhere).
- Streets are "Sample Street", "Example Avenue" and the like.
- Phone numbers are the ones the ACMA keeps for TV, radio and film, which are never given to a
  service: landlines `0X 5550 XXXX`, and eight mobiles in `0491 570 XXX` (`MOBILES`).
  **TBC: check against ACMA's list** (written from memory: its page could not be read on 18 Dec
  2026). From memory the mobiles are single numbers, not the whole range, so only those eight
  are used.

Dates are counted from `today`, so the companies look fresh after each reset.
"""

import re
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any

from tests.e2e.samples import DASH_OWNERS, JO, KIM, LEE, PAT

RESERVED_SITE = "example.com"
# The ACMA's mobile numbers for fiction (TBC: check against ACMA's list, see the module text).
MOBILES = (
    "0491 570 006",
    "0491 570 156",
    "0491 570 157",
    "0491 570 158",
    "0491 570 159",
    "0491 570 110",
    "0491 570 313",
    "0491 570 737",
)
# Each state's phone area code, and its capital's postcode.
AREA = {"NSW": "02", "ACT": "02", "VIC": "03", "TAS": "03", "QLD": "07", "WA": "08", "SA": "08"}
AREA["NT"] = "08"
POSTCODES = {
    "Melbourne": "3000",
    "Sydney": "2000",
    "Brisbane": "4000",
    "Perth": "6000",
    "Adelaide": "5000",
    "Canberra": "2601",
    "Hobart": "7000",
    "Darwin": "0800",
    "Newcastle": "2300",
    "Geelong": "3220",
    "Gold Coast": "4217",
}
STATE_OF = {
    "Melbourne": "VIC",
    "Sydney": "NSW",
    "Brisbane": "QLD",
    "Perth": "WA",
    "Adelaide": "SA",
    "Canberra": "ACT",
    "Hobart": "TAS",
    "Darwin": "NT",
    "Newcastle": "NSW",
    "Geelong": "VIC",
    "Gold Coast": "QLD",
}
# HubSpot has one group of office fields for each of these cities, and one spare.
OFFICE_LABELS = ("Melbourne", "Adelaide", "Brisbane", "Sydney", "Perth")
SPARE_OFFICE = "Other Office 2"
STREETS = ("Sample Street", "Example Avenue", "Demo Lane", "Specimen Parade", "Placeholder Road")
QUALITY = ("Good", "Needs an Upgrade", "Brand New", "Average")
FIRST_NAMES = (
    "Avery", "Blake", "Casey", "Dana", "Eden", "Finley", "Gray", "Harper", "Indi", "Jamie",
    "Kai", "Logan", "Morgan", "Noel", "Oakley", "Parker", "Quinn", "Riley", "Sasha", "Taylor",
    "Uma", "Val", "Wren", "Xan", "Yael", "Zane", "Ari", "Billie", "Corey", "Devon",
    "Ellis", "Frankie", "Glenn", "Hollis", "Jules", "Kerry", "Lane", "Marlo", "Nico", "Reese",
)  # fmt: skip
SURNAMES = ("Sample", "Example", "Demo")
JOB_TITLES = (
    "Chief Operating Officer",
    "Head of Property",
    "Office Manager",
    "Chief Financial Officer",
    "Facilities Manager",
    "People and Culture Lead",
    "Managing Director",
    "Head of Workplace",
    "Executive Assistant",
    "General Manager",
)
# HubSpot's own codes for a call's outcome (core/hubspot/people.py, `OUTCOMES`).
CONNECTED = "f240bbac-87c9-4f6e-bf70-924b57d47db7"
NO_ANSWER = "73a0d17f-1163-4015-bdd5-ec830791da20"
VOICEMAIL = "b2cf5968-551e-4856-9783-52b3da59a7d0"
CALL_NOTES = (
    "Spoke with the office manager. Their lease ends next year and they are weighing up staying "
    "or moving. They asked for a short call with their operations lead.",
    "They are growing and the floor is full. They want to see what a refit of the current space "
    "would cost before they look elsewhere.",
    "A short call. They renewed last year, so no change soon. Happy to hear from us again in "
    "six months.",
    "They are merging two teams onto one floor. Asked for examples of similar projects.",
    "The board wants more people back in the office. They are reviewing how the space is used "
    "this quarter.",
)


@dataclass(frozen=True)
class MadeUp:
    """One made-up company. Its ids, website, phones and people come from `number`."""

    number: int  # 1 to 40
    name: str
    industry: str  # HubSpot's label
    city: str  # the head office
    staff: int
    stage: str  # HubSpot's lifecycle code: lead, opportunity or customer
    owner: str | None  # the HubSpot owner's id. None: nobody's yet
    last_call: int | None  # days since the last call. None: never called
    more: tuple[str, ...] = ()  # the cities of its other offices

    @property
    def id(self) -> str:
        return f"99000{1000 + self.number}"

    @property
    def state(self) -> str:
        return STATE_OF[self.city]

    @property
    def site(self) -> str:
        words = re.sub(r"\b(pty|ltd)\b", "", self.name.lower())
        return f"{re.sub(r'[^a-z0-9]+', '-', words).strip('-')}.{RESERVED_SITE}"

    def phone(self, line: int = 0) -> str:
        """A landline in the ACMA's fiction range, in the state's area code."""
        return f"{AREA[self.state]} 5550 {(self.number * 137 + line * 11) % 10_000:04d}"

    @property
    def cities(self) -> tuple[str, ...]:
        return (self.city, *self.more)


COMPANIES: tuple[MadeUp, ...] = (
    MadeUp(1, "Sample Harbour Law Pty Ltd", "Law Practice", "Melbourne", 220, "opportunity",
           PAT, 4, ("Sydney",)),
    MadeUp(2, "Sample Kookaburra Couriers", "Logistics and Supply Chain", "Brisbane", 640, "lead",
           JO, 12, ("Sydney", "Melbourne")),
    MadeUp(3, "Sample Coastal Aged Care", "Hospital & Health Care", "Adelaide", 310, "lead",
           PAT, 30),
    MadeUp(4, "Sample Lighthouse Underwriters Pty Ltd", "Insurance", "Sydney", 1200, "customer",
           KIM, 9, ("Melbourne", "Brisbane")),
    MadeUp(5, "Sample Riverside Bookkeepers", "Accounting", "Brisbane", 85, "lead", JO, None),
    MadeUp(6, "Sample Summit Digital Pty Ltd", "Computer Software", "Melbourne", 180,
           "opportunity", PAT, 2, ("Sydney",)),
    MadeUp(7, "Sample Coastline Surveyors", "Civil Engineering", "Perth", 420, "lead", LEE, 45,
           ("Brisbane",)),
    MadeUp(8, "Sample Ironbark Drilling", "Mining & Metals", "Perth", 2600, "customer", KIM, 20,
           ("Brisbane", "Adelaide")),
    MadeUp(9, "Sample Lakeside Wealth Advisers", "Financial Services", "Sydney", 760, "lead",
           PAT, 60),
    MadeUp(10, "Sample Wattle Recruitment", "Staffing and Recruiting", "Melbourne", 60, "lead",
           JO, 7),
    MadeUp(11, "Sample Banksia Medical Centres", "Hospital & Health Care", "Melbourne", 950,
           "opportunity", LEE, 15, ("Adelaide",)),
    MadeUp(12, "Sample Redgum Constructions Pty Ltd", "Construction", "Adelaide", 340, "lead",
           None, None),
    MadeUp(13, "Sample Bluegum Power", "Utilities", "Perth", 510, "lead", PAT, 90,
           ("Melbourne",)),
    MadeUp(14, "Sample Parkview Estates", "Real Estate", "Sydney", 140, "customer", KIM, 3),
    MadeUp(15, "Sample Highland Telecom", "Telecommunications", "Melbourne", 4200, "customer",
           LEE, 11, ("Sydney", "Perth", "Brisbane")),
    MadeUp(16, "Sample Bayside Design Collective", "Architecture & Planning", "Melbourne", 45,
           "lead", JO, 22),
    MadeUp(17, "Sample Greenfield Produce Pty Ltd", "Food & Beverages", "Brisbane", 880, "lead",
           PAT, 14, ("Sydney",)),
    MadeUp(18, "Sample Central Credit Union", "Banking", "Adelaide", 290, "opportunity", KIM, 6),
    MadeUp(19, "Sample Northern Haulage Pty Ltd", "Transportation/Trucking/Railroad", "Darwin",
           150, "lead", None, None),
    MadeUp(20, "Sample Southern Pharma", "Pharmaceuticals", "Melbourne", 370, "lead", PAT, 35,
           ("Sydney",)),
    MadeUp(21, "Sample Eastside Broadcasting", "Media Production", "Sydney", 95, "lead", JO, 1),
    MadeUp(22, "Sample Westgate Warehousing Pty Ltd", "Logistics and Supply Chain", "Melbourne",
           1300, "opportunity", LEE, 8, ("Perth", "Adelaide")),
    MadeUp(23, "Sample Hilltop Consulting", "Management Consulting", "Canberra", 210, "lead",
           PAT, 18, ("Sydney",)),
    MadeUp(24, "Sample Capital Policy Institute", "Think Tanks", "Canberra", 120, "lead", JO, 50),
    MadeUp(25, "Sample Derwent Outfitters", "Retail", "Hobart", 70, "lead", None, None),
    MadeUp(26, "Sample Tasman Aquaculture", "Fishery", "Hobart", 260, "lead", KIM, 40),
    MadeUp(27, "Sample Harbourview Superannuation", "Financial Services", "Sydney", 480,
           "opportunity", PAT, 5, ("Melbourne",)),
    MadeUp(28, "Sample Goldfields Exploration", "Mining & Metals", "Perth", 1750, "lead", LEE,
           28),
    MadeUp(29, "Sample Sunshine College", "Higher Education", "Brisbane", 3100, "customer", KIM,
           16),
    MadeUp(30, "Sample Reef Travel", "Leisure, Travel & Tourism", "Brisbane", 55, "lead", JO, 10),
    MadeUp(31, "Sample Murray Water", "Utilities", "Adelaide", 610, "lead", PAT, 75),
    MadeUp(32, "Sample Vineyard Cellars Pty Ltd", "Wine and Spirits", "Adelaide", 130, "lead",
           None, None),
    MadeUp(33, "Sample Docklands Data Centres", "Information Technology and Services",
           "Melbourne", 240, "opportunity", JO, 3, ("Sydney",)),
    MadeUp(34, "Sample Pilbara Rail", "Transportation/Trucking/Railroad", "Perth", 900,
           "customer", LEE, 25),
    MadeUp(35, "Sample Swan River Biotech", "Biotechnology", "Perth", 110, "lead", PAT, 13),
    MadeUp(36, "Sample Top End Aerospace", "Defense & Space", "Darwin", 430, "lead", KIM, 33,
           ("Adelaide",)),
    MadeUp(37, "Sample Hunter Steelworks", "Mining & Metals", "Newcastle", 1500, "lead", None,
           120),
    MadeUp(38, "Sample Geelong Machinery", "Machinery", "Geelong", 320, "lead", JO, 19),
    MadeUp(39, "Sample Gold Coast Events", "Events Services", "Gold Coast", 40, "lead", None,
           None),
    MadeUp(40, "Sample Federation Members Fund", "Financial Services", "Melbourne", 5200,
           "customer", KIM, 12, ("Sydney", "Brisbane", "Perth")),
)  # fmt: skip
BY_NUMBER = {company.number: company for company in COMPANIES}
COMPANY_IDS = tuple(company.id for company in COMPANIES)

# A few deals: (id, company, name, owner, stage id, amount, close date in days from today).
# The stages are the fake HubSpot's Sales Pipeline's own.
DEALS = (
    ("990004001", 1, "Sample Harbour Law - Level 12 fitout", PAT, "presentationscheduled",
     380_000, 35),
    ("990004002", 6, "Sample Summit Digital - New office", PAT, "presentationscheduled",
     220_000, 50),
    ("990004003", 27, "Sample Harbourview Superannuation - Refurbishment", PAT, "34700939", None,
     80),
    ("990004004", 22, "Sample Westgate Warehousing - Head office", LEE, "presentationscheduled",
     900_000, 20),
    ("990004005", 15, "Sample Highland Telecom - Level 8", LEE, "closedwon", 650_000, -40),
    ("990004006", 18, "Sample Central Credit Union - Branch refresh", KIM, "closedlost", 120_000,
     -15),
)  # fmt: skip
DEAL_IDS = tuple(deal_id for deal_id, *_ in DEALS)
# Meetings: (id, company, owner, days from today, online, title). Below 0 is past, and held.
MEETINGS = (
    ("990005001", 1, PAT, 3, False, "Workplace strategy catch-up"),
    ("990005002", 6, PAT, 6, True, "Fitout options walk-through"),
    ("990005003", 27, PAT, -5, False, "First meeting"),
    ("990005004", 22, LEE, 1, False, "Site visit"),
    ("990005005", 33, JO, -2, True, "First meeting"),
    ("990005006", 4, KIM, 9, False, "Lease review"),
)
MEETING_IDS = tuple(meeting_id for meeting_id, *_ in MEETINGS)
# My accounts (PLAN-V29 Part 4): the companies of Pat's most worth a call this month, best first,
# each with why: (company, the reason's kind, its words, days ago, jump on it now).
PICKS = (
    (27, "merger", "It is merging with another fund, and the two teams will share one office.",
     6, True),
    (1, "office", "Its Melbourne lease is up for review, and it has asked for options.", 12,
     False),
    (17, "growth", "It is hiring: 40 new roles were listed in Brisbane this month.", 9, False),
    (20, "leader", "A new chief operating officer started this month.", 15, False),
    (35, "growth", "It raised money to double its lab space.", 20, False),
)  # fmt: skip


@dataclass(frozen=True)
class Person:
    id: str
    company: MadeUp
    first: str
    last: str
    title: str
    phone: str
    mobile: str

    @property
    def name(self) -> str:
        return f"{self.first} {self.last}"

    @property
    def email(self) -> str:
        return f"{self.first.lower()}.{self.last.lower()}@{self.company.site}"


def people() -> list[Person]:
    """Two or three people at each company. No two share a name."""
    found: list[Person] = []
    for company in COMPANIES:
        for place in range(2 + company.number % 2):
            at = len(found)
            found.append(
                Person(
                    id=f"99000{2001 + at}",
                    company=company,
                    first=FIRST_NAMES[at % len(FIRST_NAMES)],
                    last=SURNAMES[at // len(FIRST_NAMES)],
                    title=JOB_TITLES[(company.number + place * 3) % len(JOB_TITLES)],
                    phone=company.phone(place + 1),
                    mobile=MOBILES[at % len(MOBILES)],
                )
            )
    return found


def _moment(day: date, hour: int = 1, minute: int = 30) -> str:
    """A moment on `day` as HubSpot sends it. 1:30 am UTC is about midday in Melbourne."""
    return datetime.combine(day, time(hour, minute), tzinfo=UTC).isoformat().replace("+00:00", "Z")


def _office_fields(company: MadeUp, city: str, place: int, today: date) -> dict[str, str]:
    """One office as our columns name it (`OfficeColumn`)."""
    staff = max(8, round(company.staff * (0.6 if place == 0 else 0.4 / len(company.more))))
    size = staff * 11  # about 11 square metres a person
    low = max(250, size // 250 * 250)
    seed = company.number + place
    return {
        "city": city,
        "street": f"{20 + seed * 13 % 380} {STREETS[seed % len(STREETS)]}",
        "level": f"Level {2 + seed % 30}",
        "postal_code": POSTCODES[city],
        "phone": company.phone(10 + place),
        "last_moved": (today - timedelta(days=365 * (2 + seed % 6))).isoformat(),
        "lease_expiry": (today + timedelta(days=200 + seed * 53 % 1300)).isoformat(),
        "linkedin_staff": str(round(staff * 0.8)),
        "office_m2": str(size),
        "size_bracket": f"{low}-{low + 250} sqm",
        "quality": QUALITY[seed % len(QUALITY)],
        "staff_count_text": str(staff),
    }


def company_properties(company: MadeUp, today: date) -> dict[str, str | None]:
    """The company as HubSpot would hold it: its own fields, then each office's group."""
    from core.hubspot.mapping import load_field_map

    fields = load_field_map()
    calls = call_days(company)
    last = today - timedelta(days=calls[0]) if calls else None
    ours: dict[str, str | None] = {
        "name": company.name,
        "website": company.site,
        "domain": company.site,
        "phone": company.phone(),
        "street": f"{20 + company.number * 13 % 380} {STREETS[company.number % len(STREETS)]}",
        "city": company.city,
        "state_raw": company.state,
        "postal_code": POSTCODES[company.city],
        "country": "Australia",
        "industry": company.industry,
        "employees": str(company.staff),
        "linkedin_staff_au": str(round(company.staff * 0.8)),
        "lifecycle_stage": company.stage,
        "owner_id": company.owner,
        # Long in HubSpot, so the Dashboards' new leads stay the Dashboards' own.
        "created_in_hubspot": _moment(today - timedelta(days=300 + company.number * 17)),
        "last_contacted": _moment(last) if last else None,
        "last_activity": _moment(last) if last else None,
        "contacts_count": str(2 + company.number % 2),
        "description": (
            f"A made-up {company.industry.lower()} company with about {company.staff:,} staff, "
            f"with its head office in {company.city}. Sample data for the demo: no such company "
            "exists."
        ),
    }
    names: dict[str, str] = {str(column): name for column, name in fields.companies.items()}
    properties = {names[column]: value for column, value in ours.items()}
    groups: dict[str, dict[str, str]] = {
        office.label: {str(column): name for column, name in office.fields.items()}
        for office in fields.offices
    }
    spare_used = False
    for place, city in enumerate(company.cities):
        label = city if city in OFFICE_LABELS else SPARE_OFFICE
        if label == SPARE_OFFICE:
            if spare_used:  # HubSpot has one spare group: a second such office has no fields
                continue
            spare_used = True
        for column, value in _office_fields(company, city, place, today).items():
            if column in groups[label]:  # the spare group has fewer fields
                properties[groups[label][column]] = value
    return properties


def call_days(company: MadeUp) -> list[int]:
    """How many days ago each call with the company was, newest first: one to three calls."""
    if company.last_call is None:
        return []
    return [company.last_call + gap for gap in (0, 21, 47)[: 1 + company.number % 3]]


def add_made_up_hubspot(fake: Any, today: date) -> None:
    """Puts the made-up companies, their people, calls, meetings and deals in a fake HubSpot,
    with the Dashboards' four owners and their teams. The fake key may read people."""
    from core.hubspot.client import Owner, OwnerTeam
    from core.hubspot.mapping import load_field_map

    fields = load_field_map()
    known = {owner.id for owner in fake.owners_active}
    for owner_id, name, team_id, team_name in DASH_OWNERS:
        if owner_id not in known:
            team = OwnerTeam(team_id, team_name, True)
            fake.owners_active.append(Owner(owner_id, name, False, (team,)))
    fake.grant_people()
    for company in COMPANIES:
        fake.add_company(company.id, **company_properties(company, today))
    first_person: dict[int, Person] = {}
    for person in people():
        first_person.setdefault(person.company.number, person)
        fake.add_contact(
            person.id,
            firstname=person.first,
            lastname=person.last,
            jobtitle=person.title,
            phone=person.phone,
            mobilephone=person.mobile,
            email=person.email,
            associatedcompanyid=person.company.id,
        )
    made = 0
    for company in COMPANIES:
        person = first_person[company.number]
        for place, days in enumerate(call_days(company)):
            made += 1
            answered = place == 0 and company.number % 2 == 0
            fake.add_call(
                f"99000{3000 + made}",
                company.id,
                person.id,
                hs_timestamp=_moment(today - timedelta(days=days)),
                hs_call_duration=str((240 + company.number * 7) * 1000) if answered else "0",
                hs_call_disposition=(
                    CONNECTED if answered else (NO_ANSWER, VOICEMAIL)[(company.number + place) % 2]
                ),
                hs_call_title=f"Call with {person.name}",
                hs_call_body=(
                    f"<p>{CALL_NOTES[company.number % len(CALL_NOTES)]}</p>" if answered else None
                ),
                hubspot_owner_id=company.owner or JO,
            )
    for meeting_id, number, owner, days, online, title in MEETINGS:
        company = BY_NUMBER[number]
        # 0:30 am UTC is late morning in Melbourne, the same day.
        start = datetime.combine(today + timedelta(days=days), time(0, 30), tzinfo=UTC)
        office = _office_fields(company, company.city, 0, today)
        fake.add_meeting(
            meeting_id,
            companies=[company.id],
            contacts=[first_person[number].id],
            hs_meeting_title=title,
            hs_meeting_start_time=start.isoformat().replace("+00:00", "Z"),
            hs_meeting_end_time=(start + timedelta(hours=1)).isoformat().replace("+00:00", "Z"),
            hs_meeting_location=(
                "Microsoft Teams"
                if online
                else f"{office['level']}, {office['street']}, {company.city}"
            ),
            hs_meeting_location_type="VCE" if online else "ADDRESS",
            hs_meeting_outcome="COMPLETED" if days < 0 else "SCHEDULED",
            hubspot_owner_id=owner,
        )
    names = fields.deals
    for deal_id, number, name, owner, stage, amount, days in DEALS:
        company = BY_NUMBER[number]
        calls = call_days(company)
        last = today - timedelta(days=calls[0]) if calls else None
        fake.add_deal(
            deal_id,
            company.id,
            contacts=[first_person[number].id],
            **{
                names["name"]: name,
                names["stage_id"]: stage,
                names["pipeline_id"]: "default",
                names["amount_aud"]: str(amount) if amount is not None else None,
                names["close_date"]: (today + timedelta(days=days)).isoformat(),
                names["owner_id"]: owner,
                names["created_in_hubspot"]: _moment(today - timedelta(days=45 + number)),
                names["last_contacted"]: _moment(last) if last else None,
                names["next_step"]: "Send the floor plan" if days > 0 else None,
                names["stage_entered_at"]: _moment(today - timedelta(days=9 + number % 20)),
                names["last_activity"]: _moment(last) if last else None,
                names["contacts_count"]: "1",
            },
        )


async def _from_hubspot(session: Any, fake: Any) -> tuple[int, int, int, int, int, int]:
    """Copies what the fake HubSpot holds into our copy, with the sync's own reading code, and
    only adds: nothing another sample wrote is removed. Returns how many companies, offices,
    people, calls, meetings and deals."""
    from core.hubspot.mapping import deal_contact_rows, load_field_map
    from core.hubspot.meetings import FIELDS, meeting_of
    from core.hubspot.models import HubSpotMeeting
    from core.hubspot.people import read_people
    from core.hubspot.service import (
        replace_deal_contacts,
        replace_offices,
        upsert_companies,
        upsert_deals,
        upsert_owners,
    )
    from core.hubspot.sync import read_hubspot

    read = await read_hubspot(fake, load_field_map(), mode="full", since=None)
    companies = [rows.company for rows in read.companies]
    offices = [office for rows in read.companies for office in rows.offices]
    await upsert_owners(
        session,
        [{"owner_id": owner.id, "name": owner.name, "archived": False} for owner in read.owners],
    )
    await upsert_companies(session, companies, source="api")
    await replace_offices(session, [company.hubspot_id for company in companies], offices)
    await upsert_deals(session, read.deals, source="api")
    deal_ids = [deal.hubspot_deal_id for deal in read.deals]
    await replace_deal_contacts(
        session, deal_ids, deal_contact_rows(read.deal_contacts or {}, deal_ids)
    )
    found = await read_people(fake, {owner.id: owner.name for owner in read.owners})
    session.add_all([*found.contacts, *found.calls])
    links = await fake.linked("meetings", "companies", list(fake.meetings))
    guests = await fake.linked("meetings", "contacts", list(fake.meetings))
    meetings = 0
    for record in fake.meetings.values():
        meeting = meeting_of(
            record.as_object(FIELDS, False), links.get(record.id, ()), guests.get(record.id, ())
        )
        if meeting is None:
            continue
        meetings += 1
        session.add(
            HubSpotMeeting(
                hubspot_id=meeting.id,
                hubspot_company_id=meeting.company_id,
                more_companies=meeting.more_companies,
                contact_ids=meeting.contact_ids,
                owner_id=meeting.owner_id,
                attendee_owner_ids=meeting.attendee_owner_ids,
                title=meeting.title,
                starts_at=meeting.starts_at,
                ends_at=meeting.ends_at,
                where=meeting.where,
                location=meeting.location,
                outcome=meeting.outcome,
                notes=meeting.notes,
                hubspot_url=meeting.hubspot_url,
                hubspot_updated_at=record.updated_at,
            )
        )
    await session.flush()
    return (
        len(companies),
        len(offices),
        len(found.contacts),
        len(found.calls),
        meetings,
        len(read.deals),
    )


async def add_my_accounts(session: Any, now: datetime) -> int:
    """This month's My accounts for Pat (the demo's Platform admin is Pat in HubSpot): a finished
    monthly scan, and the companies most worth a call, each with why. Written afresh."""
    from decimal import Decimal

    from sqlalchemy import delete

    from apps.companies.accounts.models import AccountPick, AccountScan
    from apps.companies.accounts.scan import month_of

    month = month_of(now).first
    today = now.date()
    await session.execute(delete(AccountPick).where(AccountPick.month == month))
    await session.execute(delete(AccountScan).where(AccountScan.month == month))
    mine = [company for company in COMPANIES if company.owner == PAT]
    session.add(
        AccountScan(
            month=month,
            status="done",
            news="checked",
            owners=1,
            owner_ids=[PAT],
            companies=len(mine),
            picks=len(PICKS),
            news_planned=len(PICKS),
            news_checked=len(PICKS),
            cost_usd=Decimal("0.25"),
            cap_usd=Decimal("20.00"),
            started_at=now - timedelta(minutes=4),
            finished_at=now - timedelta(minutes=1),
        )
    )
    for place, (number, kind, words, days, jump) in enumerate(PICKS, start=1):
        company = BY_NUMBER[number]
        session.add(
            AccountPick(
                month=month,
                owner_id=PAT,
                hubspot_id=company.id,
                company_name=company.name,
                rank=place,
                score=95 - place * 7,
                jump=jump,
                reasons=[
                    {
                        "kind": kind,
                        "text": words,
                        "day": (today - timedelta(days=days)).isoformat(),
                        "source": f"news.{RESERVED_SITE}",
                        "url": f"https://news.{RESERVED_SITE}/{company.site.split('.')[0]}",
                        "jump": jump,
                    }
                ],
            )
        )
    return len(PICKS)


async def add_sample_companies(session: Any, embedder: Any, today: date, now: datetime) -> str:
    """The made-up companies in our HubSpot copy, from a fake HubSpot that holds them
    (`add_made_up_hubspot`), with Pat's My accounts for the month, and a profile in memory for
    every company in the copy, so look-alikes have something to compare. Written afresh.

    It also says HubSpot's meetings were read just now (one finished read), so Meetings shows
    the copy's meetings at once, as it does after a first read on live."""
    from sqlalchemy import delete

    from core.hubspot.models import (
        HubSpotCall,
        HubSpotCompany,
        HubSpotContact,
        HubSpotMeeting,
        HubSpotMeetingRead,
    )
    from core.hubspot.profiles import rebuild_profiles
    from tests.core.hubspot_fake import FakeHubSpot, deal_definitions

    fake = FakeHubSpot()
    fake.deal_fields = deal_definitions()
    add_made_up_hubspot(fake, today)
    await session.execute(delete(HubSpotMeeting).where(HubSpotMeeting.hubspot_id.in_(MEETING_IDS)))
    await session.execute(
        delete(HubSpotCall).where(HubSpotCall.hubspot_company_id.in_(COMPANY_IDS))
    )
    await session.execute(
        delete(HubSpotContact).where(HubSpotContact.hubspot_company_id.in_(COMPANY_IDS))
    )
    await session.execute(delete(HubSpotCompany).where(HubSpotCompany.hubspot_id.in_(COMPANY_IDS)))
    companies, offices, persons, calls, meetings, deals = await _from_hubspot(session, fake)
    picks = await add_my_accounts(session, now)
    await session.execute(delete(HubSpotMeetingRead))
    session.add(
        HubSpotMeetingRead(
            kind="full", state="done", changed=meetings, started_at=now, finished_at=now
        )
    )
    await session.commit()
    profiles = await rebuild_profiles(session, embedder)
    return (
        f"Added {companies} made-up HubSpot companies with {offices} offices, {persons} people, "
        f"{calls} calls, {meetings} meetings and {deals} deals, {picks} companies worth a call "
        f"for Pat Sample, and {profiles} profiles for look-alikes (all fake)."
    )
