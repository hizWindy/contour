"""Remind (PLAN-V38 T3-4, choices 21 and 22): one email that asks a teammate to update their key
projects, through the real route (`POST /strategy-meeting/updates/remind`) and the log sender.

- one email, with a link to the person's drafts and no client name in its subject (nor anywhere
  in it); the log masks the address;
- a second Remind the same day is refused in plain words, whoever presses it, and the next day
  it goes again;
- only Contour addresses; never for yourself or for someone who is ready; never from a Viewer;
- an email that doesn't go can be pressed again.

The team and its projects are in `status_world.py`. Made-up names only.
"""

import logging
from datetime import date, timedelta
from typing import Any

import pytest

from apps.strategy_meeting import remind
from apps.strategy_meeting.tables import Reminder
from core.email.sender import Email, EmailError, LogSender, Sent
from tests.core.auth_world import World, all_rows
from tests.strategy_meeting.helpers import API, as_person
from tests.strategy_meeting.status_world import MONDAY_NOON, SITE, a_team, use_settings

REMIND = f"{API}/updates/remind"
CLIENTS = ("Northwind", "Southwind", "Eastwind", "Westwind", "Lee Sample")
db = pytest.mark.integration


# --- The email, without a database ---------------------------------------------------------------


def test_the_email_has_a_link_and_no_client_name() -> None:
    made = remind.build(
        asked_by="Sam Sample",
        waiting=2,
        total=3,
        meeting_on=date(2026, 12, 15),
        meeting_at=MONDAY_NOON + timedelta(hours=21),  # 9 am on Tuesday 15 Dec in Melbourne
        today=date(2026, 12, 14),
        link=f"{SITE}/strategy-meeting/updates",
        to="jo.sample@contourinteriors.com.au",
        site=SITE,
    )
    assert made.subject == "Update your key projects for tomorrow's strategy meeting"
    assert made.text.splitlines()[:3] == [
        "Your key projects for Tuesday",
        "",
        "Sam Sample asked for your update.",
    ]
    assert "2 of your 3 key projects aren't ready yet." in made.text
    assert f"Update now:\n{SITE}/strategy-meeting/updates" in made.text
    assert (
        "Meeting: Tue 15 Dec, 9:00 am" in made.text and "Your projects: 1 of 3 ready" in made.text
    )
    assert "Ready means updated, or nothing new since the last update." in made.text
    assert f'href="{SITE}/strategy-meeting/updates"' in made.html


def test_the_subject_says_the_meeting_by_its_day() -> None:
    monday = date(2026, 12, 14)
    assert remind.meeting_words(monday, monday) == "today's strategy meeting"
    assert remind.meeting_words(date(2026, 12, 15), monday) == "tomorrow's strategy meeting"
    assert remind.meeting_words(date(2026, 12, 18), monday) == "Friday's strategy meeting"
    assert remind.meeting_words(date(2026, 12, 22), monday) == (
        "the strategy meeting on Tue 22 Dec"
    )
    assert remind.waiting_words(1, 1) == "Your key project isn't ready yet."
    assert remind.waiting_words(2, 2) == "Your 2 key projects aren't ready yet."
    assert remind.waiting_words(1, 4) == "1 of your 4 key projects isn't ready yet."


# --- Through the route ---------------------------------------------------------------------------


@pytest.fixture
def emails(world: World) -> LogSender:
    sender = LogSender()
    world.app.state.email_sender = sender
    return sender


async def press(world: World, login: str, person_id: Any) -> Any:
    async with as_person(world, login) as browser:
        return await browser.post(REMIND, json={"person_id": str(person_id)})


async def team_row(world: World, login: str, name: str) -> dict[str, Any]:
    async with as_person(world, login) as browser:
        answer = await browser.get(f"{API}/updates/team")
    assert answer.status_code == 200, answer.text
    (row,) = [row for row in answer.json()["rows"] if row["person"]["name"] == name]
    found: dict[str, Any] = row
    return found


def everything_in(email: Email) -> str:
    return " ".join([email.subject, email.text, email.html or ""])


@db
async def test_remind_sends_one_email_with_a_link_and_no_client_name(
    world: World, emails: LogSender, caplog: pytest.LogCaptureFixture
) -> None:
    team = await a_team(world)
    use_settings(world)
    jo = team.people["jo"]
    before = await team_row(world, "sam.sample", "Jo Sample")
    assert (before["can_remind"], before["reminded_today"]) == (True, False)

    with caplog.at_level(logging.INFO):
        answer = await press(world, "sam.sample", jo.id)

    assert answer.status_code == 200, answer.text
    assert answer.json() == {
        "person": {"id": str(jo.id), "name": "Jo Sample"},
        "reminded_on": "2026-12-14",
    }
    (email,) = emails.sent
    assert email.to == ["jo.sample@contourinteriors.com.au"]
    assert email.subject == "Update your key projects for tomorrow's strategy meeting"
    assert "Sam Sample asked for your update." in email.text
    assert "Your 2 key projects aren't ready yet." in email.text
    assert f"{SITE}/strategy-meeting/updates" in email.text
    assert not any(name in everything_in(email) for name in CLIENTS)
    # The log has the address's domain only.
    logged = " ".join(str(record.__dict__) for record in caplog.records)
    assert "jo.sample@" not in logged and "***@contourinteriors.com.au" in logged

    after = await team_row(world, "sam.sample", "Jo Sample")
    assert (after["can_remind"], after["reminded_today"]) == (False, True)
    (kept,) = await all_rows(world, Reminder)
    assert (kept.person_id, kept.sent_by, kept.sent_on, kept.meeting_on) == (
        jo.id,
        team.people["sam"].id,
        date(2026, 12, 14),
        date(2026, 12, 15),
    )


@db
async def test_a_second_remind_the_same_day_is_refused_in_plain_words(
    world: World, emails: LogSender
) -> None:
    team = await a_team(world)
    use_settings(world)
    jo = team.people["jo"]
    assert (await press(world, "sam.sample", jo.id)).status_code == 200

    again = await press(world, "chair", jo.id)  # whoever presses it

    assert again.status_code == 409
    assert again.headers["content-type"].startswith("application/problem+json")
    assert (again.json()["code"], again.json()["detail"]) == (
        "already_reminded",
        "Jo was reminded today already. You can remind them again tomorrow.",
    )
    assert len(emails.sent) == 1

    world.clock.now += timedelta(days=1)  # Tuesday, the meeting's day: a new day
    tuesday = await press(world, "chair", jo.id)
    assert tuesday.status_code == 200, tuesday.text
    assert emails.sent[-1].subject == "Update your key projects for today's strategy meeting"
    assert len(await all_rows(world, Reminder)) == 2


@db
async def test_only_contour_addresses_and_only_someone_with_a_project_to_update(
    world: World, emails: LogSender
) -> None:
    team = await a_team(world)
    use_settings(world)

    outside = await press(world, "jo.sample", team.people["max"].id)
    assert (outside.status_code, outside.json()["code"]) == (409, "remind_not_internal")
    assert outside.json()["detail"] == (
        "Remind only sends to Contour email addresses, and Max's isn't one. Nothing was sent."
    )
    me = await press(world, "jo.sample", team.people["jo"].id)
    assert (me.status_code, me.json()["code"]) == (409, "remind_yourself")
    ready = await press(world, "jo.sample", team.people["sam"].id)  # all of Sam's are ready
    assert (ready.status_code, ready.json()["code"]) == (409, "nothing_to_remind")
    viewer = await press(world, "vera", team.people["jo"].id)
    assert (viewer.status_code, viewer.json()["code"]) == (403, "viewer_read_only")

    assert emails.sent == [] and await all_rows(world, Reminder) == []
    for answer in (outside, me, ready):
        assert "@" not in answer.text  # never an address on screen


@db
async def test_an_email_that_does_not_go_can_be_pressed_again(world: World) -> None:
    team = await a_team(world)
    use_settings(world)

    class Refused:
        provider = "log"

        async def deliver(self, email: Email, key: str) -> Sent:
            raise EmailError("The email service had a problem", "It answered with error 500.")

    world.app.state.email_sender = Refused()
    failed = await press(world, "sam.sample", team.people["jo"].id)
    assert (failed.status_code, failed.json()["code"]) == (502, "email_failed")
    assert failed.json()["detail"] == (
        "The email service didn't take it, so Jo wasn't reminded. Try again in a minute."
    )
    assert await all_rows(world, Reminder) == []  # the day's claim was let go

    sender = LogSender()
    world.app.state.email_sender = sender
    assert (await press(world, "sam.sample", team.people["jo"].id)).status_code == 200
    assert len(sender.sent) == 1


@db
async def test_remind_with_email_not_set_up_claims_nothing(world: World) -> None:
    team = await a_team(world)
    use_settings(world, email_provider="resend", email_api_key=None)
    answer = await press(world, "sam.sample", team.people["jo"].id)
    assert (answer.status_code, answer.json()["code"]) == (409, "email_not_set_up")
    assert await all_rows(world, Reminder) == []
