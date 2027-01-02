"""On the demo, "Connect Outlook calendar" never leaves the site (PLAN-V39 T4-3).

What the browser run found: for anyone who isn't a sample person, so for every invited visitor,
the button sent the browser to Microsoft's real sign-in page, for a sign-in that can't work.

Now the address the button gets is the app's own return address. The made-up Microsoft has
signed the person in already, and the app's own code does the rest: the state and the browser's
short-lived cookie are checked, the code is exchanged and the tokens are saved. The person lands
on the Calendar tab, connected to the made-up account and its fortnight.

Integration: the test database and the memory model.
"""

from datetime import date, timedelta
from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest

from apps.calendar.links import RETURN_PATH
from apps.calendar.microsoft import NewEvent
from demo import outlook, reset
from tests.core.auth_world import GOOD
from tests.demo.conftest import ADMIN_EMAIL, API, Site, open_browser, sign_in
from tests.e2e.samples import DEMO_ACCESS

pytestmark = pytest.mark.integration

VISITOR = "vic.sample@example.com"
MICROSOFT = "microsoftonline.com"
SAMPLE_ACCOUNT = "demo.admin@contour.example"


async def invite(site: Site) -> None:
    """A Staff person added on the People tab, with the "Book meetings in Outlook" tick."""
    people = await site.get("/people")
    taken = {person["hubspot_owner"]["id"] for person in people if person["hubspot_owner"]}
    owners = (await site.get("/hubspot/owners"))["owners"]
    free = [owner["id"] for owner in owners if owner["id"] not in taken]
    made = await site.post(
        "/people",
        json={
            "name": "Vic Sample",
            "email": VISITOR,
            "role": "staff",
            "hubspot_owner_id": free[0],
            "password": GOOD,
            "features": ["companies.companies", "companies.call_logs", "calendar.book"],
        },
    )
    assert "calendar.book" in made["features"]


async def connect(browser: httpx.AsyncClient) -> str:
    """Presses "Connect Outlook calendar" and follows where it sends the browser. Gives where
    the browser lands."""
    started = await browser.post(f"{API}/calendar/connect/start")
    assert started.status_code == 200, started.text
    address = started.json()["address"]
    # A path on this site: the app's own return address, with a code and a state, and no host.
    parts = urlsplit(address)
    assert (parts.scheme, parts.netloc, parts.path) == ("", "", RETURN_PATH)
    assert set(parse_qs(parts.query)) == {"code", "state"}
    assert MICROSOFT not in started.text

    back = await browser.get(address)
    assert back.status_code == 303, back.text
    assert MICROSOFT not in back.text and MICROSOFT not in str(back.headers)
    return back.headers["location"]


async def connection(browser: httpx.AsyncClient) -> dict[str, Any]:
    answer = await browser.get(f"{API}/calendar/connection")
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


async def week(browser: httpx.AsyncClient) -> httpx.Response:
    return await browser.get(f"{API}/calendar/week")


async def test_an_invited_person_connects_without_leaving_the_site(demo_site: Site) -> None:
    await invite(demo_site)
    async with open_browser(demo_site.app) as visitor:
        await sign_in(visitor, VISITOR)
        assert (await connection(visitor))["state"] == "not_connected"

        landed = await connect(visitor)

        assert urlsplit(landed).path == "/calendar"
        assert parse_qs(urlsplit(landed).query) == {"outlook": ["connected"]}
        now = await connection(visitor)
        assert (now["state"], now["email"]) == ("connected", SAMPLE_ACCOUNT)
        # The made-up fortnight shows: the calendar is read with the tokens just saved.
        theirs = await week(visitor)
        assert theirs.status_code == 200, theirs.text
        assert "Team catch-up" in theirs.text and MICROSOFT not in theirs.text

        # Disconnect is the app's own: the tokens go, and Connect works again.
        gone = await visitor.delete(f"{API}/calendar/connection")
        assert gone.status_code == 200 and gone.json()["state"] == "not_connected"
        assert "Team catch-up" not in (await week(visitor)).text
        await connect(visitor)
        assert (await connection(visitor))["state"] == "connected"
        assert "Team catch-up" in (await week(visitor)).text


async def test_the_sample_person_disconnects_and_connects_again_on_the_site(
    demo_site: Site,
) -> None:
    browser = demo_site.browser  # the Platform admin: the samples connected their calendar
    assert (await connection(browser))["state"] == "connected"

    gone = await browser.delete(f"{API}/calendar/connection")
    assert gone.status_code == 200 and gone.json()["state"] == "not_connected"

    assert urlsplit(await connect(browser)).path == "/calendar"
    assert (await connection(browser))["state"] == "connected"
    assert "Team catch-up" in (await week(browser)).text


async def test_a_calendar_connected_before_a_reset_or_a_restart_still_works(
    demo_site: Site,
) -> None:
    await invite(demo_site)
    async with open_browser(demo_site.app) as visitor:
        await sign_in(visitor, VISITOR)
        await connect(visitor)

        # A restart gives the app a new made-up Microsoft, which never saw this sign-in. It
        # knows the one shared pair of tokens, so the saved connection reads the calendar.
        outlook.wire(demo_site.app, date.today())
        assert "Team catch-up" in (await week(visitor)).text
        assert (await connection(visitor))["state"] == "connected"

    # A reset takes every visitor's connection away with the rest, and keeps the sample
    # person's. One press connects the visitor again.
    done = await demo_site.browser.post(f"{API}/demo/reset")
    assert done.status_code == 200, done.text
    await sign_in(demo_site.browser, ADMIN_EMAIL)
    assert (await connection(demo_site.browser))["state"] == "connected"
    async with open_browser(demo_site.app) as visitor:
        await sign_in(visitor, VISITOR)
        assert (await connection(visitor))["state"] == "not_connected"
        await connect(visitor)
        assert "Team catch-up" in (await week(visitor)).text


def test_the_address_is_this_sites_own_return_address() -> None:
    client = outlook.OnSiteMicrosoft(outlook.made_up_microsoft(reset.today_of(reset.utc_now())))

    address = client.sign_in_address(
        state="s" * 43, challenge="c" * 43, redirect="https://demo.example.com" + RETURN_PATH
    )

    assert address.startswith(f"{RETURN_PATH}?code=")
    assert MICROSOFT not in address and "//" not in address
    assert parse_qs(urlsplit(address).query)["state"] == ["s" * 43]


async def test_a_teams_meeting_on_the_demo_gets_a_made_up_link() -> None:
    """PLAN-V41 T2-8: the made-up account can make Teams meetings, so the booking card, Join and
    the brief work on the demo too. The link opens no real meeting."""
    client = outlook.OnSiteMicrosoft(outlook.made_up_microsoft(reset.today_of(reset.utc_now())))
    start = reset.utc_now().replace(microsecond=0)
    meeting = NewEvent(
        transaction_id="made-up-booking",
        title="Northwind and Contour",
        start=start,
        end=start + timedelta(hours=1),
        body="Made-up invite text.",
        place="Microsoft Teams",
        teams=True,
    )
    try:
        assert await client.makes_teams(DEMO_ACCESS) is True
        made = await client.create_event(DEMO_ACCESS, meeting)
    finally:
        await client.aclose()
    assert made.online and made.join_url is not None and "/made-up-" in made.join_url
