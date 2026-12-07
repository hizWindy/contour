"""PLAN-V34 T5-3 and T5-4 (choices 37 and 38): Get email, Get phone and Save to HubSpot on the
lead card, over HTTP, with sign-in on, the fake Core Signal, a fake Signal Hire Person API, the
fake HubSpot and the fake Claude.

The plan's Done when:
- while `CONTACTS_ON_CLICK_OK` is off, the routes answer 403 (and `GET /contacts` says the buttons
  don't show);
- an email or a phone is never in the database, a log line, a Claude request or the click log: a
  test searches each one;
- the callback needs its secret, and its answer is gone after 10 minutes;
- at the month's cap (0 by default) the route answers with the cap's words; a Viewer gets 403.

Also: the person is a row key on the card, never a name; the click log keeps who asked, when, the
company, the kind and the credits; a failed lookup gives its credits back unless it may have been
charged.

Save to HubSpot's Done when (T5-4), with the fake HubSpot: one `hubspot_writes` row a save;
"Already in HubSpot" links the contact it found; "Send the company first"; and nothing goes while
writing is off. The 5-second hold and Undo are the website's (T5-5): this route is called once,
after the hold, and a call is what saves. Made-up people only: Jo Sample, Robin Sample,
jo.sample@example.com, +61 400 000 000.
"""

import contextlib
import json
import logging
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from pydantic import ValidationError
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder.api_contacts import (
    contacts_coresignal_dependency,
    contacts_signalhire_dependency,
)
from apps.lead_finder.app import APP
from apps.lead_finder.contacts import EMAIL_HELD_BACK, EMAIL_HELD_BACK_NOTE, ContactToSave
from apps.lead_finder.fields import DecisionMaker
from apps.lead_finder.headcount import SignalHirePerson
from apps.lead_finder.people import person_key
from apps.lead_finder.research import ResearchRequest, research_company
from apps.lead_finder.rules import load_rules
from core.api.deps import settings_dependency
from core.api.signalhire import callback_settings_dependency
from core.auth.features import ROLE_DEFAULT_FEATURES
from core.auth.models import User
from core.config import Settings
from core.contacts.inbox import LIFE_SECONDS, PhoneInbox
from core.contacts.models import ContactClick
from core.coresignal.errors import CoreSignalError, CoreSignalTimeout
from core.coresignal.record import CompanyDetails, CompanyLeader
from core.hubspot.check import (
    CONTACTS_READ_SCOPE,
    CONTACTS_WRITE_SCOPE,
    PROBES,
    ConnectionCheck,
    ScopeOut,
)
from core.hubspot.connection import project_readiness
from core.hubspot.models import HubSpotCompany, HubSpotWrite
from core.memory.embedder import get_embedder
from core.signalhire.client import SignalHireError, SignalHireMaybeCharged, SignalHireOutOfQuota
from core.signalhire.person import CALLBACK_ROUTE, PHONE_CREDITS
from tests.core.auth_world import World, build_world, make_platform_admin, sign_in
from tests.core.coresignal_fake import FakeCoreSignal
from tests.core.hubspot_fake import FakeHubSpot
from tests.lead_finder.factories import FakeEmbedder, add_all, make_card, make_lead
from tests.lead_finder.samples import SITE, FakeClaude
from tests.lead_finder.test_lead_marks import make_person

db = pytest.mark.integration
BASE = "/api/v1/lead-finder"
COMPANY = "Northwind Advisory"
WEBSITE = "acme.com.au"  # the sample facts' website
EMAIL = "jo.sample@example.com"
PHONE = "+61 400 000 000"
SECRET = "sample-callback-secret-0123456789-abcdefghijklm"  # made up, 47 characters
WRONG = "sample-callback-secret-0123456789-abcdefghijkln"
PUBLIC = "https://hq.example.com"
JO, ROBIN = person_key("Jo Sample"), person_key("Robin Sample")
EMAIL_USED_UP = "This month's email credits are used up. Ask an admin."
PHONE_USED_UP = "This month's phone credits are used up. Ask an admin."


class FakePersonApi:
    """Signal Hire's Person API: keeps each ask. The answer comes by the callback, as it would."""

    def __init__(self, failure: SignalHireError | None = None) -> None:
        self.asked: list[tuple[str, str]] = []
        self.failure = failure

    async def ask_contacts(self, person_id: str, callback_url: str) -> str | None:
        self.asked.append((person_id, callback_url))
        if self.failure is not None:
            raise self.failure
        return "4242"


class Ticks:
    """The inbox's clock: moved by hand."""

    def __init__(self) -> None:
        self.now = 5000.0

    def __call__(self) -> float:
        return self.now


def contacts_settings(**values: Any) -> Settings:
    base: dict[str, Any] = {
        "contacts_on_click_ok": True,
        "contact_email_month_credits": 100,
        "contact_phone_month_credits": 5,
        "signalhire_callback_secret": SECRET,
        "public_origin": PUBLIC,
        "coresignal_api_key": "cs-test-key",  # made up: the fakes answer
        "signalhire_api_key": "sh-test-key",
    }
    return Settings(_env_file=None, **(base | values))


@pytest.fixture
def world(session_factory: async_sessionmaker[AsyncSession]) -> World:
    made = build_world(session_factory)  # sign-in on
    made.app.dependency_overrides[get_embedder] = lambda: FakeEmbedder()
    return made


def use(
    world: World,
    settings: Settings,
    core: FakeCoreSignal | None = None,
    person_api: FakePersonApi | None = None,
) -> None:
    overrides = world.app.dependency_overrides
    overrides[settings_dependency] = lambda: settings
    overrides[callback_settings_dependency] = lambda: settings
    overrides[contacts_coresignal_dependency] = lambda: core
    overrides[contacts_signalhire_dependency] = lambda: person_api


def northwind() -> Any:
    """A lead whose Who to call has Jo Sample (Signal Hire's sh-1 and Core Signal's 77) and Robin
    Sample (from the public pages only)."""
    lead_id = uuid.uuid4()
    card = make_card(lead_id, COMPANY)
    card["signalhire_people"] = [
        SignalHirePerson(
            name="Jo Sample", title="Chief Operating Officer", signalhire_id="sh-1"
        ).model_dump(mode="json")
    ]
    card["coresignal_company"] = CompanyDetails(
        leaders=(CompanyLeader(name="Jo Sample", title="COO", since=None, coresignal_id=77),)
    ).model_dump(mode="json")
    card["facts"]["decision_makers"] = [
        DecisionMaker(
            name="Robin Sample", role="Chief Executive Officer", source_url=SITE, source_date=None
        ).model_dump(mode="json")
    ]
    return make_lead(COMPANY, id=lead_id, card=card)


async def people_and_lead(world: World) -> uuid.UUID:
    await make_platform_admin(
        world, email="sam.sample@example.test", username="samsample", name="Sam Sample"
    )
    await make_person(world, "rep", "staff", ["lead_finder.results"])
    await make_person(world, "looker", "viewer", list(ROLE_DEFAULT_FEATURES["viewer"]))
    lead = northwind()
    async with world.factory() as session:
        await add_all(session, lead)
    lead_id: uuid.UUID = lead.id
    return lead_id


@contextlib.asynccontextmanager
async def signed_in(world: World, login: str = "rep") -> AsyncIterator[httpx.AsyncClient]:
    async with world.browser() as client:
        assert (await sign_in(client, login=login)).status_code == 200
        yield client


def email_url(lead_id: uuid.UUID) -> str:
    return f"{BASE}/leads/{lead_id}/contacts/email"


def phone_url(lead_id: uuid.UUID) -> str:
    return f"{BASE}/leads/{lead_id}/contacts/phone"


async def clicks(world: World) -> list[ContactClick]:
    async with world.factory() as session:
        return list(await session.scalars(select(ContactClick).order_by(ContactClick.id)))


async def user_id(world: World, login: str) -> uuid.UUID:
    async with world.factory() as session:
        found = await session.scalar(select(User.id).where(User.username == login))
    assert found is not None
    return found


async def every_row(world: World) -> str:
    """Every row of every table of ours, as text: what a search of the database sees."""
    async with world.factory() as session:
        tables = (
            await session.execute(
                text(
                    "SELECT table_schema, table_name FROM information_schema.tables "
                    "WHERE table_schema IN ('core', 'lead_finder', 'companies', 'dashboards') "
                    "AND table_type = 'BASE TABLE'"
                )
            )
        ).all()
        rows: list[str] = []
        for schema, table in tables:
            found = await session.scalars(
                text(f'SELECT row_to_json(t)::text FROM "{schema}"."{table}" t')
            )
            rows.extend(found)
    return "\n".join(rows)


def logged(caplog: pytest.LogCaptureFixture) -> str:
    return caplog.text + " ".join(str(record.__dict__) for record in caplog.records)


def callback(person: str, phone: str | None) -> list[dict[str, Any]]:
    contacts = [{"type": "email", "value": EMAIL}]
    if phone is not None:
        contacts.append({"type": "phone", "value": phone})
    return [{"item": person, "status": "success", "candidate": {"contacts": contacts}}]


async def post_callback(client: httpx.AsyncClient, secret: str, body: Any) -> httpx.Response:
    content = body if isinstance(body, bytes) else json.dumps(body).encode()
    return await client.post(
        f"{CALLBACK_ROUTE}/{secret}", content=content, headers={"content-type": "application/json"}
    )


# --- Off, Viewer and the cap ----------------------------------------------------------------------


@db
async def test_while_contacts_are_off_the_buttons_dont_show_and_every_route_answers_403(
    world: World,
) -> None:
    core, person_api = FakeCoreSignal(emails={77: EMAIL}), FakePersonApi()
    use(world, contacts_settings(contacts_on_click_ok=False), core, person_api)
    lead_id = await people_and_lead(world)

    async with signed_in(world) as rep, world.browser() as outside:
        offer = await rep.get(f"{BASE}/contacts")
        assert offer.status_code == 200, offer.text
        assert (offer.json()["on"], offer.json()["can_click"]) == (False, False)
        for answer in (
            await rep.post(email_url(lead_id), json={"person": JO}),
            await rep.post(phone_url(lead_id), json={"person": JO}),
            await rep.get(f"{BASE}/contacts/phone/{uuid.uuid4()}"),
        ):
            assert answer.status_code == 403, answer.text
            assert answer.json()["code"] == "contacts_off"
            assert answer.json()["title"] == "Get email and Get phone are off"
        # Even the right secret is turned away, with no session, as an address that doesn't exist
        assert (await post_callback(outside, SECRET, callback("sh-1", PHONE))).status_code == 404

    assert core.asked == [] and person_api.asked == [] and await clicks(world) == []


@db
async def test_a_viewer_gets_403_and_its_buttons_cant_click(world: World) -> None:
    core, person_api = FakeCoreSignal(emails={77: EMAIL}), FakePersonApi()
    use(world, contacts_settings(), core, person_api)
    lead_id = await people_and_lead(world)

    async with signed_in(world, "looker") as viewer, signed_in(world) as rep:
        offer = (await viewer.get(f"{BASE}/contacts")).json()
        assert (offer["on"], offer["can_click"]) == (True, False)
        assert (await rep.get(f"{BASE}/contacts")).json()["can_click"] is True
        for answer in (
            await viewer.post(email_url(lead_id), json={"person": JO}),
            await viewer.post(phone_url(lead_id), json={"person": JO}),
        ):
            assert answer.status_code == 403, answer.text
            assert answer.json()["code"] == "viewer_read_only"
        # No session at all: the sign-in guard first
        async with world.browser() as nobody:
            assert (await nobody.post(email_url(lead_id), json={"person": JO})).status_code == 401

    assert core.asked == [] and person_api.asked == [] and await clicks(world) == []


@db
async def test_at_the_months_cap_the_route_answers_with_the_caps_words(world: World) -> None:
    core, person_api = FakeCoreSignal(emails={77: EMAIL}), FakePersonApi()
    zero = contacts_settings(contact_email_month_credits=0, contact_phone_month_credits=0)
    assert Settings(_env_file=None).contact_email_month_credits == 0  # 0 is the default
    use(world, zero, core, person_api)
    lead_id = await people_and_lead(world)

    async with signed_in(world) as rep:
        offer = (await rep.get(f"{BASE}/contacts")).json()
        assert (offer["email"]["used_up"], offer["phone"]["used_up"]) == (True, True)
        assert (offer["email"]["credits"], offer["phone"]["credits"]) == (10, PHONE_CREDITS)
        for url, words in (
            (email_url(lead_id), EMAIL_USED_UP),
            (phone_url(lead_id), PHONE_USED_UP),
        ):
            answer = await rep.post(url, json={"person": JO})
            assert answer.status_code == 429, answer.text
            assert (answer.json()["code"], answer.json()["detail"]) == ("credits_used_up", words)
        assert core.asked == [] and person_api.asked == [] and await clicks(world) == []

        # A cap of 10 credits: one email (10 credits), then the cap's words again
        use(world, contacts_settings(contact_email_month_credits=10), core, person_api)
        first = await rep.post(email_url(lead_id), json={"person": JO})
        assert first.status_code == 200, first.text
        second = await rep.post(email_url(lead_id), json={"person": JO})
        assert second.status_code == 429 and second.json()["detail"] == EMAIL_USED_UP
        assert (await rep.get(f"{BASE}/contacts")).json()["email"]["used_up"] is True

    assert len(core.asked) == 1 and [click.credits for click in await clicks(world)] == [10]


# --- Get email ------------------------------------------------------------------------------------


@db
async def test_get_email_answers_and_the_email_is_never_kept_logged_or_sent_to_claude(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    core = FakeCoreSignal(emails={77: EMAIL, "Robin Sample": None})
    use(world, contacts_settings(), core, FakePersonApi())
    lead_id = await people_and_lead(world)

    with caplog.at_level(logging.DEBUG):
        async with signed_in(world) as rep:
            jo = await rep.post(email_url(lead_id), json={"person": JO})
            assert jo.status_code == 200, jo.text
            assert jo.json() == {"email": EMAIL, "confidence": "95%", "credits": 10}
            robin = await rep.post(email_url(lead_id), json={"person": ROBIN})
            assert robin.json() == {"email": None, "confidence": None, "credits": 10}
            # A person who isn't on the card, a lead that doesn't exist, a name for a key
            nobody = await rep.post(email_url(lead_id), json={"person": person_key("Pat Lee")})
            assert (nobody.status_code, nobody.json()["code"]) == (404, "person_not_found")
            gone = await rep.post(email_url(uuid.uuid4()), json={"person": JO})
            assert (gone.status_code, gone.json()["code"]) == (404, "lead_not_found")
            named = await rep.post(email_url(lead_id), json={"person": "Jo Sample"})
            assert named.status_code == 422

    # Jo by Core Signal's id for them; Robin, from the pages only, by the name and the website
    assert [(a.kind, a.purpose, a.what) for a in core.asked] == [
        ("contact", "contacts", f"77|{WEBSITE}"),
        ("contact", "contacts", f"Robin Sample|{WEBSITE}"),
    ]
    # The click log: who asked, when, the company, the kind and the credits
    rep_id = await user_id(world, "rep")
    assert [
        (c.user_id, c.app, c.ref, c.company, c.kind, c.status, c.credits)
        for c in await clicks(world)
    ] == [
        (rep_id, "lead_finder", str(lead_id), COMPANY, "email", "found", 10),
        (rep_id, "lead_finder", str(lead_id), COMPANY, "email", "none", 10),
    ]
    # Never kept: not in any table (the click log included), not in a log line
    assert EMAIL not in await every_row(world)
    assert EMAIL not in logged(caplog)

    # And never in a Claude request: research the same company again, and read every prompt
    claude = FakeClaude()
    async with world.factory() as session:
        await research_company(
            session,
            FakeEmbedder(),
            claude,
            load_rules(),
            contacts_settings(),
            ResearchRequest(company=COMPANY, city="Melbourne"),
        )
    assert claude.requests
    for call in claude.requests:
        assert EMAIL not in f"{call.system}\n{call.prompt}", call.step


@db
async def test_a_failed_email_gives_its_credits_back_unless_it_may_have_been_charged(
    world: World,
) -> None:
    lead_id = await people_and_lead(world)
    refused = CoreSignalError("Core Signal didn't accept the request", "It refused (error 422).")
    slow = CoreSignalTimeout("Core Signal took too long", "It didn't answer in time.")
    async with signed_in(world) as rep:
        for failure in (refused, slow):
            use(world, contacts_settings(), FakeCoreSignal(failure=failure), FakePersonApi())
            answer = await rep.post(email_url(lead_id), json={"person": JO})
            assert answer.status_code == 502, answer.text
            assert (answer.json()["code"], answer.json()["title"]) == (
                "lookup_failed",
                failure.title,
            )
        # No Core Signal here: not set up, with a wait to try again
        use(world, contacts_settings(), None, FakePersonApi())
        unset = await rep.post(email_url(lead_id), json={"person": JO})
        assert (unset.status_code, unset.json()["code"]) == (503, "contacts_not_set_up")
        assert unset.headers["retry-after"]
    assert [(c.status, c.credits) for c in await clicks(world)] == [("failed", 0), ("failed", 10)]


# --- Get email and Core Signal's privacy rule (PLAN-V29's L5) ------------------------------------


async def a_lead(world: World, **columns: Any) -> uuid.UUID:
    """Northwind, with these columns changed, like `origin="hubspot"` (a watchlist lead)."""
    lead = northwind()
    for name, value in columns.items():
        setattr(lead, name, value)
    async with world.factory() as session:
        await add_all(session, lead)
    lead_id: uuid.UUID = lead.id
    return lead_id


@db
async def test_get_email_asks_core_signals_privacy_rule_first_and_the_offer_says_why(
    world: World,
) -> None:
    """While HubSpot companies don't go to Core Signal (L5, off by default), Get email is refused
    for a company in HubSpot, or that may be, before the click is booked: nothing is sent, booked
    or paid. The offer for the lead says why, asked when the card opens, since a company can reach
    HubSpot after its research. Get phone is Signal Hire's, so the rule isn't its."""
    core = FakeCoreSignal(emails={77: EMAIL})
    use(world, contacts_settings(), core, FakePersonApi())
    plain = await people_and_lead(world)
    held = {
        "in HubSpot": await lead_in_hubspot(world),
        "a maybe": await lead_in_hubspot(world, status="possible_match", hubspot_id=None),
        "from the watchlist": await a_lead(world, origin="hubspot"),
    }

    async with signed_in(world) as rep:

        async def offered(lead_id: uuid.UUID) -> dict[str, Any]:
            answer = await rep.get(f"{BASE}/contacts", params={"lead_id": str(lead_id)})
            assert answer.status_code == 200, answer.text
            found: dict[str, Any] = answer.json()
            return found

        assert (await offered(plain))["email"]["held_back"] is None
        assert (await rep.get(f"{BASE}/contacts")).json()["email"]["held_back"] is None
        for why, lead_id in held.items():
            offer = await offered(lead_id)
            assert (offer["email"]["held_back"], offer["phone"]["held_back"]) == (
                EMAIL_HELD_BACK_NOTE,
                None,
            ), why
            refused = await rep.post(email_url(lead_id), json={"person": JO})
            assert refused.status_code == 409, (why, refused.text)
            assert (refused.json()["code"], refused.json()["detail"]) == (
                "kept_from_core_signal",
                EMAIL_HELD_BACK,
            )
            assert refused.json()["title"] == "Get email can't be used for this company yet"
        assert core.asked == [] and await clicks(world) == []  # nothing sent, booked or paid

        # A lead that isn't a HubSpot company: sent and booked
        assert (await rep.post(email_url(plain), json={"person": JO})).status_code == 200
        # Then its website reaches our HubSpot copy: held back from now on
        async with world.factory() as session:
            session.add(
                HubSpotCompany(hubspot_id="301", name=COMPANY, domain=WEBSITE, source="api")
            )
            await session.commit()
        assert (await offered(plain))["email"]["held_back"] == EMAIL_HELD_BACK_NOTE
        late = await rep.post(email_url(plain), json={"person": JO})
        assert (late.status_code, late.json()["code"]) == (409, "kept_from_core_signal")

        # With Levi's OK, each one may
        use(world, contacts_settings(coresignal_hubspot_ok=True), core, FakePersonApi())
        for lead_id in (plain, *held.values()):
            assert (await offered(lead_id))["email"]["held_back"] is None
            assert (await rep.post(email_url(lead_id), json={"person": JO})).status_code == 200

        # The switch off: the buttons don't show, so there is nothing to say
        use(world, contacts_settings(contacts_on_click_ok=False), core, FakePersonApi())
        assert (await offered(held["in HubSpot"]))["email"]["held_back"] is None
        # A lead that isn't there
        gone = await rep.get(f"{BASE}/contacts", params={"lead_id": str(uuid.uuid4())})
        assert (gone.status_code, gone.json()["code"]) == (404, "lead_not_found")

    assert len(core.asked) == 5  # the plain lead's first click, then the four with Levi's OK
    assert [click.status for click in await clicks(world)] == ["found"] * 5


# --- Get phone and its callback -------------------------------------------------------------------


@db
async def test_get_phone_waits_for_the_callback_which_needs_its_secret_and_is_gone_after_10_minutes(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    person_api = FakePersonApi()
    use(world, contacts_settings(), FakeCoreSignal(), person_api)
    clock = Ticks()
    world.app.state.phone_inbox = PhoneInbox(clock=clock)
    lead_id = await people_and_lead(world)
    await make_person(world, "other", "staff", ["lead_finder.results"])

    with caplog.at_level(logging.DEBUG):
        async with (
            signed_in(world) as rep,
            signed_in(world, "other") as other,
            world.browser() as signal_hire,
        ):
            asked = await rep.post(phone_url(lead_id), json={"person": JO})
            assert asked.status_code == 202, asked.text
            request_id = asked.json()["request_id"]
            assert asked.json() == {"request_id": request_id, "status": "looking_up", "phone": None}
            assert person_api.asked == [("sh-1", f"{PUBLIC}{CALLBACK_ROUTE}/{SECRET}")]
            lookup = f"{BASE}/contacts/phone/{request_id}"
            assert (await rep.get(lookup)).json()["status"] == "looking_up"
            # Someone else can't read it
            theirs = await other.get(lookup)
            assert (theirs.status_code, theirs.json()["code"]) == (404, "lookup_gone")
            # Robin has no Signal Hire record: nothing to ask
            robin = await rep.post(phone_url(lead_id), json={"person": ROBIN})
            assert (robin.status_code, robin.json()["code"]) == (409, "cant_look_up")

            # The callback needs no session, but its secret: a wrong one is an unknown address
            assert (
                await post_callback(signal_hire, WRONG, callback("sh-1", PHONE))
            ).status_code == 404
            assert (await rep.get(lookup)).json()["status"] == "looking_up"
            unreadable = await post_callback(signal_hire, SECRET, b"not json")
            assert (unreadable.status_code, unreadable.json()["code"]) == (400, "answer_unreadable")
            answered = await post_callback(signal_hire, SECRET, callback("sh-1", PHONE))
            assert answered.status_code == 200, answered.text
            assert answered.json() == {"people": 1, "taken": 1}
            found = (await rep.get(lookup)).json()
            assert (found["status"], found["phone"]) == ("found", PHONE)

            # 10 minutes from the click, it is gone, and its phone with it
            clock.now += LIFE_SECONDS
            later = await rep.get(lookup)
            assert (later.status_code, later.json()["code"]) == (404, "lookup_gone")

    rep_id = await user_id(world, "rep")
    assert [(c.user_id, c.kind, c.status, c.credits) for c in await clicks(world)] == [
        (rep_id, "phone", "found", PHONE_CREDITS)
    ]
    # Never kept: not in any table, not in a log line; and the secret never in a log line
    assert PHONE not in await every_row(world)
    assert PHONE not in logged(caplog) and SECRET not in logged(caplog)
    assert EMAIL not in logged(caplog)  # the callback's email is never read


@db
async def test_a_failed_phone_ask_gives_its_credit_back_unless_it_may_have_been_charged(
    world: World,
) -> None:
    lead_id = await people_and_lead(world)
    no_credits = SignalHireOutOfQuota("Signal Hire has no credits left", "An admin can buy more.")
    slow = SignalHireMaybeCharged("Signal Hire took too long", "It didn't answer in time.")
    async with signed_in(world) as rep:
        for failure in (no_credits, slow):
            use(world, contacts_settings(), FakeCoreSignal(), FakePersonApi(failure))
            answer = await rep.post(phone_url(lead_id), json={"person": JO})
            assert answer.status_code == 502, answer.text
            assert (answer.json()["code"], answer.json()["title"]) == (
                "lookup_failed",
                failure.title,
            )
        # On a laptop (no public address), Get phone isn't set up: nothing is asked or booked
        person_api = FakePersonApi()
        use(world, contacts_settings(public_origin=None), FakeCoreSignal(), person_api)
        unset = await rep.post(phone_url(lead_id), json={"person": JO})
        assert (unset.status_code, unset.json()["code"]) == (503, "contacts_not_set_up")
        offer = (await rep.get(f"{BASE}/contacts")).json()
        assert (offer["email"]["set_up"], offer["phone"]["set_up"]) == (True, False)
    assert person_api.asked == []
    assert [(c.status, c.credits) for c in await clicks(world)] == [
        ("failed", 0),
        ("failed", PHONE_CREDITS),
    ]


# --- Save to HubSpot (T5-4) -----------------------------------------------------------------------

IN_HUBSPOT = "201"  # Northwind Advisory's made-up HubSpot id
SAVE_TICKS = ["lead_finder.results", "lead_finder.send_to_hubspot"]


def save_url(lead_id: uuid.UUID) -> str:
    return f"{BASE}/leads/{lead_id}/contacts/hubspot"


def a_hubspot(world: World, *, writes: bool = True) -> FakeHubSpot:
    """The fake HubSpot, with Northwind Advisory in it, for this backend."""
    fake = FakeHubSpot()
    if writes:
        fake.grant_writes()
    fake.grant_people()  # the search by email reads contacts
    fake.add_company(IN_HUBSPOT, name=COMPANY)
    world.app.state.hubspot_provider = lambda: fake
    return fake


async def lead_in_hubspot(
    world: World, status: str = "in_hubspot", hubspot_id: str | None = IN_HUBSPOT
) -> uuid.UUID:
    """Northwind with its company in HubSpot (or a maybe), and Jo and Robin on Who to call."""
    lead = northwind()
    card = dict(lead.card)
    card["hubspot"] = card["hubspot"] | {
        "status": status,
        "hubspot_id": hubspot_id,
        "name": COMPANY,
        "matched_by": "hubspot_id",
    }
    lead.card, lead.hubspot_status, lead.hubspot_id = card, status, hubspot_id
    async with world.factory() as session:
        await add_all(session, lead)
    lead_id: uuid.UUID = lead.id
    return lead_id


async def writes_logged(world: World) -> list[HubSpotWrite]:
    async with world.factory() as session:
        return list(await session.scalars(select(HubSpotWrite).order_by(HubSpotWrite.created_at)))


@db
async def test_save_to_hubspot_makes_one_contact_with_one_row_and_keeps_no_email_or_phone(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    use(world, contacts_settings(hubspot_write_enabled=True), FakeCoreSignal(), FakePersonApi())
    fake = a_hubspot(world)
    await people_and_lead(world)
    await make_person(world, "sender", "staff", SAVE_TICKS)
    lead_id = await lead_in_hubspot(world)

    with caplog.at_level(logging.DEBUG):
        async with signed_in(world, "sender") as sender, signed_in(world) as rep:
            offer = (await sender.get(f"{BASE}/contacts")).json()
            assert offer["save"] == {"can_save": True, "waiting_for": None}
            # The rep may Get email, but has no Send to HubSpot tick
            assert (await rep.get(f"{BASE}/contacts")).json()["save"]["can_save"] is False
            refused = await rep.post(save_url(lead_id), json={"person": JO, "email": EMAIL})
            assert (refused.status_code, refused.json()["code"]) == (403, "feature_not_allowed")

            # Neither an email nor a phone, or an email that isn't one: 422, the value not echoed
            empty = await sender.post(save_url(lead_id), json={"person": JO})
            assert empty.status_code == 422
            odd = await sender.post(save_url(lead_id), json={"person": JO, "email": "jo at home"})
            assert odd.status_code == 422 and "jo at home" not in odd.text
            assert fake.calls == []

            saved = await sender.post(
                save_url(lead_id), json={"person": JO, "email": EMAIL, "phone": PHONE}
            )
            assert saved.status_code == 200, saved.text
            body = saved.json()
            assert (body["outcome"], body["detail"]) == ("saved", None)

    [made] = fake.contacts.values()
    assert made.properties == {  # the name and title from the card, never from the request
        "firstname": "Jo",
        "lastname": "Sample",
        "jobtitle": "Chief Operating Officer",
        "email": EMAIL,
        "phone": PHONE,
    }
    assert made.companies == (IN_HUBSPOT,)
    [row] = await writes_logged(world)  # one row a save
    assert (str(row.id), row.app, row.status) == (body["write_id"], "lead_finder", "done")
    assert row.subject.startswith(f"contact:{lead_id}:{JO}:")
    assert row.plan["person"] == "Jo Sample, Chief Operating Officer, with an email and a phone"
    # Never kept: not in any table, not in a log line
    everything = await every_row(world)
    assert EMAIL not in everything and PHONE not in everything
    assert EMAIL not in logged(caplog) and PHONE not in logged(caplog)
    async with world.factory() as session:  # the lead itself is as it was
        lead_status = await session.scalar(
            text("SELECT status FROM lead_finder.leads WHERE id = :id"), {"id": lead_id}
        )
    assert lead_status == "new"


@db
async def test_already_in_hubspot_links_the_contact_it_found(world: World) -> None:
    use(world, contacts_settings(hubspot_write_enabled=True), FakeCoreSignal(), FakePersonApi())
    fake = a_hubspot(world)
    fake.add_contact("701", email="Jo.Sample@Example.com", firstname="Joanne")
    await people_and_lead(world)
    await make_person(world, "sender", "staff", SAVE_TICKS)
    lead_id = await lead_in_hubspot(world)

    async with signed_in(world, "sender") as sender:
        saved = await sender.post(save_url(lead_id), json={"person": JO, "email": EMAIL})
    assert saved.status_code == 200, saved.text
    assert saved.json()["outcome"] == "already_in_hubspot"
    assert list(fake.contacts) == ["701"] and fake.contacts["701"].companies == (IN_HUBSPOT,)
    assert fake.contacts["701"].properties["firstname"] == "Joanne"  # left as it was
    assert "create_contacts" not in fake.calls
    [row] = await writes_logged(world)
    assert (row.plan["contact_id"], row.result["steps"][0]["step"]) == ("701", "link")


@db
async def test_send_the_company_first_and_nothing_goes_while_writing_is_off(
    world: World,
) -> None:
    use(world, contacts_settings(hubspot_write_enabled=True), FakeCoreSignal(), FakePersonApi())
    fake = a_hubspot(world)
    not_yet = await people_and_lead(world)  # Northwind isn't in HubSpot
    await make_person(world, "sender", "staff", SAVE_TICKS)
    maybe = await lead_in_hubspot(world, status="possible_match")
    lead_id = await lead_in_hubspot(world)
    pick = {"person": JO, "email": EMAIL, "phone": PHONE}

    async with signed_in(world, "sender") as sender, signed_in(world, "looker") as viewer:
        for lead in (not_yet, maybe):  # a maybe isn't in HubSpot either
            first = await sender.post(save_url(lead), json=pick)
            assert (first.status_code, first.json()["code"]) == (409, "send_company_first")
            assert first.json()["title"] == "Send the company first"
        looked = await viewer.post(save_url(lead_id), json=pick)
        assert (looked.status_code, looked.json()["code"]) == (403, "viewer_read_only")

        # The key can't write contacts: a free probe, then nothing
        fake.scopes.discard(CONTACTS_WRITE_SCOPE)
        missing = await sender.post(save_url(lead_id), json=pick)
        assert (missing.status_code, missing.json()["code"]) == (409, "hubspot_contacts_missing")
        assert fake.calls == ["probe_contacts"]

        # Writing switched off: the button says what it waits for, and nothing goes at all
        use(world, contacts_settings(), FakeCoreSignal(), FakePersonApi())
        off = a_hubspot(world, writes=False)
        offer = (await sender.get(f"{BASE}/contacts")).json()
        assert offer["save"] == {"can_save": False, "waiting_for": "Waiting for write access"}
        held = await sender.post(save_url(lead_id), json=pick)
        assert (held.status_code, held.json()["code"]) == (409, "hubspot_write_off")
        assert off.calls == []

        # No HubSpot key here (the tests blank it): the button says so, and a save is a 503
        world.app.state.hubspot_provider = None
        offer = (await sender.get(f"{BASE}/contacts")).json()
        assert offer["save"] == {
            "can_save": False,
            "waiting_for": "HubSpot isn't connected yet. Ask an admin.",
        }
        unset = await sender.post(save_url(lead_id), json=pick)
        assert (unset.status_code, unset.json()["code"]) == (503, "hubspot_key_missing")
        assert unset.headers["retry-after"]

        # The switch off: 403, as for Get email and Get phone
        use(world, contacts_settings(contacts_on_click_ok=False), FakeCoreSignal(), None)
        a_hubspot(world)
        closed = await sender.post(save_url(lead_id), json=pick)
        assert (closed.status_code, closed.json()["code"]) == (403, "contacts_off")

    assert fake.contacts == {} and off.contacts == {}
    assert await writes_logged(world) == []  # nothing went, so nothing was logged


def test_save_to_hubspot_takes_every_email_and_phone_a_click_can_show() -> None:
    """One shape for both sides (core/contacts/shapes.py): a phone is saved as Signal Hire wrote
    it, like (03) 9000 0000, and what a click never shows is refused (422)."""
    for phone in ("(03) 9000 0000", "+61 (0)4 0000 0000", PHONE, "1300 000 000"):
        assert ContactToSave(person=JO, phone=phone).phone == phone
    for phone in ("12345", "+" + "1" * 16, "(03) 9000 000x", ") 9000 0000"):
        with pytest.raises(ValidationError):
            ContactToSave(person=JO, phone=phone)
    assert ContactToSave(person=JO, email=EMAIL).email == EMAIL
    with pytest.raises(ValidationError):
        ContactToSave(person=JO, email="j" * 65 + "@example.com")  # Get email drops it too


@db
async def test_a_key_that_cant_read_contacts_saves_nothing(world: World) -> None:
    """Save to HubSpot searches by the email first, so it reads contacts: a key without that
    scope is refused like one that can't write them, before anything is saved."""
    use(world, contacts_settings(hubspot_write_enabled=True), FakeCoreSignal(), FakePersonApi())
    fake = a_hubspot(world)
    fake.scopes.discard(CONTACTS_READ_SCOPE)
    await people_and_lead(world)
    await make_person(world, "sender", "staff", SAVE_TICKS)
    lead_id = await lead_in_hubspot(world)

    async with signed_in(world, "sender") as sender:
        missing = await sender.post(save_url(lead_id), json={"person": JO, "email": EMAIL})
    assert (missing.status_code, missing.json()["code"]) == (409, "hubspot_contacts_missing")
    assert fake.calls == ["probe_contacts", "search_contacts"] and fake.contacts == {}
    assert await writes_logged(world) == []


def every_scope(**states: str) -> ConnectionCheck:
    """The connection check, with each scope yes unless given."""
    return ConnectionCheck(
        key_set=True,
        connected=True,
        scopes=[
            ScopeOut(
                scope=p.scope, access=p.access, label=p.label, state=states.get(p.scope, "yes")
            )
            for p in PROBES
        ],
        checked_at=datetime.now(UTC),
    )


def test_admins_check_asks_for_reading_contacts_only_while_contacts_are_on() -> None:
    check = every_scope(**{CONTACTS_READ_SCOPE: "no"})
    [off] = project_readiness(
        [APP], check, contacts_settings(contacts_on_click_ok=False, hubspot_write_enabled=True)
    )
    assert off.summary == "Lead Finder: reading ready. Sending ready." and off.waiting_for == []
    [on] = project_readiness([APP], check, contacts_settings(hubspot_write_enabled=True))
    assert on.waiting_for == [CONTACTS_READ_SCOPE]
    assert on.summary == (
        "Lead Finder: reading ready. Sending ready. Saving people as contacts waits for "
        "crm.objects.contacts.read."
    )
