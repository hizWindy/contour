"""Admin's Health row "Outlook calendar" (PLAN-V35 T6-2): the keys, how many people are
connected, and the last error. Never a token, and never anyone's address."""

from datetime import UTC, datetime

import pytest

from core.health.checks import Context, check_outlook, outlook_finding
from core.health.outlook import OutlookFacts
from tests.calendar.world import API, Cal

NOW = datetime(2026, 12, 7, 2, 0, tzinfo=UTC)


def test_the_words_of_the_row() -> None:
    off = outlook_finding(
        ("MS_CLIENT_SECRET", "CALENDAR_TOKEN_KEY"), OutlookFacts(0, 0, None, None), NOW
    )
    assert off.state == "off"
    assert off.sentence == (
        "Calendar is off: MS_CLIENT_SECRET and CALENDAR_TOKEN_KEY are not set, so nobody can "
        "connect their Outlook calendar."
    )
    assert off.next_step == "Add them to the server's settings and restart the backend."
    fine = outlook_finding((), OutlookFacts(3, 0, None, None), NOW)
    assert (fine.state, fine.sentence) == (
        "ok",
        "The Microsoft app's keys are set. 3 people have connected their Outlook calendar.",
    )
    one = outlook_finding((), OutlookFacts(1, 0, None, None), NOW)
    assert "1 person has connected" in one.sentence
    again = outlook_finding(
        (),
        OutlookFacts(2, 1, "Outlook needs reconnecting.", datetime(2026, 12, 6, 23, 5, tzinfo=UTC)),
        NOW,
    )
    assert again.state == "watch"
    assert "1 person needs to connect again." in again.sentence
    assert "Last error (10:05 am): Outlook needs reconnecting." in again.sentence
    assert again.next_step == "Each of them connects again from the profile menu."
    assert outlook_finding((), None, NOW).state == "off"  # the project isn't loaded


@pytest.mark.integration
async def test_the_row_counts_the_people_connected(cal: Cal) -> None:
    await cal.person()
    await cal.person("pat")
    ctx = Context(app=cal.world.app, settings=cal.settings, sessions=cal.factory, now=NOW)
    assert "0 people have connected" in (await check_outlook(ctx)).sentence
    async with cal.signed_in() as browser:
        await cal.connect(browser)
    async with cal.signed_in("pat") as browser:
        await cal.connect(browser)
        cal.world.clock.advance(minutes=58)
        cal.fake.fail("refresh", "refused")
        await browser.get(f"{API}/week")
    found = await check_outlook(ctx)
    assert found.state == "watch"
    assert (
        "1 person has connected" in found.sentence
        and "1 person needs to connect again" in found.sentence
    )
    assert cal.fake.email not in f"{found.sentence} {found.next_step}"
