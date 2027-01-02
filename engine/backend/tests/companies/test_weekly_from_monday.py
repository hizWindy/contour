"""A weekly report that is there from Monday on (PLAN-V41 T3-6): what its page, Today, the reminder,
the email and the team's page say about it. The daily fill itself is in `test_weekly_fill.py`, and
what AI may write in a box in `test_weekly_boxes.py`.

The plan's five points under "A report now starts on Monday", a test for each:

1. Today, the reminder and the email say nothing before Friday 12:00, as before;
2. the page opens on last week's report while that one isn't sent;
3. "Draft it now" stays on a week that holds only daily lines;
4. a report says when it is due, so "Send my report" can ask first before then;
5. the team's page says when the week's reports are due.

Then the page's new fields, and two promises: nobody sends words AI wrote after their page was
opened, and no line of AI's is lost under a person's save. Made-up names only.
"""

import asyncio
from collections.abc import Mapping
from datetime import date, datetime, timedelta
from typing import Any

import httpx
import pytest

from apps.companies import weekly_store as store
from apps.companies.ai_work import weekly_reports as ai_work_reports
from apps.companies.helper_models import WeeklyReport
from apps.companies.weekly_boxes import KEYS, AnswerKey, Box, SoFar, answers_json
from apps.companies.weekly_jobs import email_team, nudge_all
from apps.companies.weekly_report import questions_of, weekly_runner
from apps.companies.weekly_service import weekly_today_items
from apps.companies.weekly_week import Week
from core.ai_work import WorkAsk
from core.auth.models import User
from tests.companies.helpers import add
from tests.companies.test_meetings_api import melbourne
from tests.companies.test_weekly_report import (
    API,
    FRIDAY_NOON,
    MONDAY,
    NEXT_MONDAY_9,
    OFF,
    TEAM,
    WEEK,
    FakeClaude,
    KeptSender,
    a_week,
    ask_of,
    browser,
    claude,
    emails,
    helper_settings,
    rep,
    report_of,
    settings,
)
from tests.core.auth_world import World

__all__ = ["claude", "emails", "settings"]  # the fixtures these tests ask for

pytestmark = pytest.mark.integration

LAST_WEEK = WEEK.previous()
AT_FIVE = 17  # the daily fill's hour
BOOKED = "I booked a first meeting with Northwind."
RANG = "Sample Labs rang back."
PRICE = "I need a price guide for Sample Health."


def filled(
    user: User,
    boxes: Mapping[AnswerKey, Box],
    *,
    answers: Mapping[AnswerKey, str] | None = None,
    week: date = MONDAY,
    at: datetime | None = None,
    **more: Any,
) -> WeeklyReport:
    """A report as the daily fill leaves it: ready, with no draft of the whole week. The boxes hold
    AI's own words unless `answers` says what the person made of them."""
    at = at or melbourne(3, AT_FIVE, 1)
    words = {key: box.put or "" for key, box in boxes.items()}
    so_far = SoFar(
        boxes=boxes,
        added_on=(at + timedelta(hours=11)).date(),
        added=sum(len(box.lines) for box in boxes.values()),
    )
    values: dict[str, Any] = {
        "status": "ready",
        "stage": 2,
        "numbers": {"calls": 2},
        "counted_at": at,
        "questions": questions_of(OFF),
        "answers": answers_json({**words, **(answers or {})}),
        "so_far": so_far.as_json(),
        "filled_at": at,
    }
    return WeeklyReport(user_id=user.id, week_start=week, **{**values, **more})


def wrote(*lines: str, waiting: tuple[str, ...] = ()) -> Box:
    return Box(lines=lines, put="\n".join(lines), waiting=waiting)


async def mine(client: httpx.AsyncClient, **params: Any) -> dict[str, Any]:
    answer = await client.get(API, params=params)
    assert answer.status_code == 200, answer.text
    page: dict[str, Any] = answer.json()
    return page


def box_of(report: Mapping[str, Any], key: str) -> dict[str, Any]:
    found: dict[str, Any] = next(one for one in report["answers"] if one["key"] == key)
    return found


# --- 1. Nothing before Friday 12:00 --------------------------------------------------------------


async def test_today_the_reminder_and_the_email_say_nothing_before_friday_noon(
    world: World, claude: FakeClaude, emails: KeptSender
) -> None:
    jo = await rep(world, "jo")
    await add(world, filled(jo, {"wins": wrote(BOOKED)}, at=melbourne(2, AT_FIVE, 1)))
    async with world.factory() as db:
        for quiet in (
            melbourne(2, AT_FIVE, 5),  # Monday, just after the first fill
            melbourne(4, 9),
            melbourne(5, 23),
            FRIDAY_NOON - timedelta(seconds=1),
        ):
            assert await weekly_today_items(db, ask_of(jo, quiet)) == [], quiet
        (due,) = await weekly_today_items(db, ask_of(jo, FRIDAY_NOON))
        assert due.key == "weekly_report:2026-11-02"

    # The reminder and the email are about the week before, whenever they start
    wednesday = melbourne(4, 9)
    told = await nudge_all(world.app, OFF, wednesday)
    assert (told.nudged, told.emailed, emails.sent) == (0, 0, [])
    report = await report_of(world, jo)
    assert report is not None and report.nudged_at is None
    to_boss = helper_settings(weekly_report_to="boss@example.test")
    assert await email_team(world.app, to_boss, wednesday) is True
    ((email, key),) = emails.sent
    assert key == "weekly-team:2026-10-26"
    assert "the week of 26 October" in email.subject

    # On the Monday after, the reminder goes, as before
    told = await nudge_all(world.app, OFF, NEXT_MONDAY_9)
    assert (told.nudged, told.emailed) == (1, 1)
    assert claude.asked == []


# --- 2. The page opens on last week's report while it isn't sent ---------------------------------


@pytest.mark.parametrize("limit", [10, 1])  # 1: last week's report isn't in the list's first page
@pytest.mark.parametrize("now", [melbourne(2, 9), melbourne(4, 9), melbourne(6, 15)])
async def test_the_page_opens_on_last_weeks_report_while_that_one_is_not_sent(
    world: World, settings: dict[str, Any], limit: int, now: datetime
) -> None:
    jo = await rep(world, "jo")
    await add(
        world,
        filled(jo, {"wins": wrote(BOOKED)}),
        filled(jo, {"wins": wrote(RANG)}, week=LAST_WEEK.start, at=melbourne(30, 17, month=10)),
    )
    world.clock.now = now
    async with browser(world, "jo") as client:
        assert (await mine(client, limit=limit))["opens_on"] == "2026-10-26"
        last = await report_of(world, jo, LAST_WEEK.start)
        assert last is not None
        assert (await client.post(f"{API}/{last.id}/send")).status_code == 200
        assert (await mine(client, limit=limit))["opens_on"] == "2026-11-02"


async def test_with_no_report_for_last_week_the_page_opens_on_this_week(
    world: World, settings: dict[str, Any]
) -> None:
    jo = await rep(world, "jo")
    world.clock.now = melbourne(3, 10)
    async with browser(world, "jo") as client:
        assert (await mine(client))["opens_on"] == "2026-11-02"  # no report at all yet
        await add(world, filled(jo, {"wins": wrote(BOOKED)}))
        assert (await mine(client))["opens_on"] == "2026-11-02"


async def test_a_link_about_one_report_names_its_week(world: World, claude: FakeClaude) -> None:
    """With both weeks unsent on a Friday afternoon, Today asks for this week's. Without its week
    the link would open last week's."""
    jo = await rep(world, "jo")
    await add(
        world,
        filled(jo, {"wins": wrote(BOOKED)}, trigger="person", made_by=jo.id, status="drafting"),
        filled(jo, {"wins": wrote(RANG)}, week=LAST_WEEK.start),
    )
    async with world.factory() as db:
        ask = WorkAsk(user_id=jo.id, now=FRIDAY_NOON, may=lambda _: True, app=world.app)
        (work,) = await ai_work_reports(db, ask)
        assert work.link == "/assistant/weekly-report?week=2026-11-02"
        (item,) = await weekly_today_items(db, ask_of(jo, FRIDAY_NOON))
        assert item.link == "/assistant/weekly-report?week=2026-10-26"
        report = await store.of_week(db, jo.id, MONDAY)
        assert report is not None
        report.status = "ready"
        await db.commit()
        (item,) = await weekly_today_items(db, ask_of(jo, FRIDAY_NOON))
        assert item.link == "/assistant/weekly-report?week=2026-11-02"


# --- 3. "Draft it now" stays ---------------------------------------------------------------------


async def test_draft_it_now_stays_on_a_week_that_holds_only_daily_lines(
    world: World, claude: FakeClaude, settings: dict[str, Any]
) -> None:
    jo = await rep(world, "jo")
    await a_week(world, jo)
    await add(world, filled(jo, {"wins": wrote(BOOKED)}))
    world.clock.now = melbourne(5, 10)  # Thursday
    async with browser(world, "jo") as client:
        page = await mine(client)
        (report,) = page["reports"]
        assert (page["can_draft"], report["can_draft"], report["daily_only"]) == (True, True, True)
        assert (report["ai_written"], report["drafted_at"]) == (True, None)
        started = await client.post(f"{API}/draft", json={})
        assert started.status_code == 202, started.text
        assert started.json()["daily_only"] is False  # it is being written
        await weekly_runner(world.app).wait()
        page = await mine(client)
        (report,) = page["reports"]
        assert (report["status"], report["daily_only"]) == ("ready", False)
        assert (page["can_draft"], report["can_draft"]) == (False, False)
    assert len(claude.asked) == 1


# --- 4. Sending before Friday 12:00 --------------------------------------------------------------


@pytest.mark.parametrize(
    ("week", "due_at"),
    [
        (MONDAY, "2026-11-06T01:00:00Z"),  # summer time in Melbourne
        (date(2026, 8, 3), "2026-08-07T02:00:00Z"),  # winter time
        (date(2026, 9, 28), "2026-10-02T02:00:00Z"),  # the clocks change on its Sunday
    ],
)
async def test_a_report_says_when_it_is_due_and_sends_all_the_same_before_that(
    world: World, settings: dict[str, Any], week: date, due_at: str
) -> None:
    """The page asks "The week isn't over. Send it now?" before `due_at`. The server doesn't
    refuse: after that one question the report goes."""
    jo = await rep(world, "jo")
    await add(world, filled(jo, {"wins": wrote(BOOKED)}, week=week))
    world.clock.now = Week(week).starts_at + timedelta(days=2, hours=10)  # its Wednesday
    async with browser(world, "jo") as client:
        (report,) = (await mine(client))["reports"]
        assert report["due_at"] == due_at
        assert report["can_send"] is True
        sent = await client.post(f"{API}/{report['id']}/send", json={"ai_at": report["ai_at"]})
    assert sent.status_code == 200, sent.text
    assert sent.json()["status"] == "sent"


# --- 5. The team's page --------------------------------------------------------------------------


async def test_the_teams_page_says_when_the_weeks_reports_are_due(
    world: World, settings: dict[str, Any]
) -> None:
    jo = await rep(world, "jo")
    await rep(world, "max", owner="o9", features=("dashboards.bd",))
    await add(
        world,
        filled(jo, {"wins": wrote(BOOKED)}),
        filled(jo, {"wins": wrote(RANG)}, week=LAST_WEEK.start),
    )
    world.clock.now = melbourne(3, 10)  # Tuesday: this week's isn't due, last week's is late
    async with browser(world, "max") as boss:
        answer = await boss.get(TEAM)
    assert answer.status_code == 200, answer.text
    this, last = answer.json()["weeks"]
    assert (this["week_start"], this["due_at"]) == ("2026-11-02", "2026-11-06T01:00:00Z")
    assert (last["week_start"], last["due_at"]) == ("2026-10-26", "2026-10-30T01:00:00Z")
    for week in (this, last):
        (report,) = week["reports"]
        # AI's daily lines are the writer's own, like any draft
        assert (report["sent"], report["answers"]) == (False, [])
    now = world.clock.now.isoformat()
    assert last["due_at"] < now < this["due_at"]


# --- What the page shows about AI's daily lines --------------------------------------------------


async def test_the_page_says_what_ai_wrote_what_waits_and_how_much_was_added_today(
    world: World, settings: dict[str, Any]
) -> None:
    jo = await rep(world, "jo")
    at = melbourne(3, AT_FIVE, 1)
    await add(
        world,
        filled(
            jo,
            {
                "wins": wrote(BOOKED, RANG),
                "help": wrote(PRICE, waiting=("Sam can't read the floor plans.",)),
                "focus": Box(waiting=("Ring Sample Labs.",)),
            },
            answers={"help": "", "focus": "My own plan."},
            at=at,
        ),
    )
    world.clock.now = melbourne(3, 18)
    async with browser(world, "jo") as client:
        (report,) = (await mine(client))["reports"]
        assert (report["ai_written"], report["note"], report["added_today"]) == (True, None, 3)
        assert report["ai_at"] == "2026-11-03T06:01:00Z"
        wins, help_, focus = (box_of(report, key) for key in KEYS)
        # The mark: AI's while the words are these lines and nothing else
        assert wins["text"] == "\n".join(wins["ai_lines"]) == f"{BOOKED}\n{RANG}"
        assert wins["waiting"] == []
        # Cleared by its person: empty, with AI's new line beside it
        assert (help_["text"], help_["ai_lines"]) == ("", [PRICE])
        assert help_["waiting"] == ["Sam can't read the floor plans."]
        # Typed by its person: AI never wrote in it, so there is no mark
        assert (focus["text"], focus["ai_lines"]) == ("My own plan.", [])

        # "Add": the line goes under the person's words with a normal save, and stops waiting
        words = "My own plan.\nRing Sample Labs."
        body = {"answers": [{"key": "focus", "text": words, "based_on": "My own plan."}]}
        added = await client.patch(f"{API}/{report['id']}", json=body)
        assert added.status_code == 200, added.text
        focus = box_of(added.json(), "focus")
        assert (focus["text"], focus["waiting"], focus["ai_lines"]) == (words, [], [])
        assert box_of(added.json(), "help")["waiting"] == help_["waiting"]  # the others stay

        # Sent: a waiting line isn't sent, and nothing waits or was added any more
        sent = await client.post(f"{API}/{report['id']}/send", json={"ai_at": report["ai_at"]})
        assert sent.status_code == 200, sent.text
        assert sent.json()["added_today"] == 0
        assert [answer["waiting"] for answer in sent.json()["answers"]] == [[], [], []]
        assert box_of(sent.json(), "help")["text"] == ""


async def test_yesterdays_lines_are_not_todays(world: World, settings: dict[str, Any]) -> None:
    jo = await rep(world, "jo")
    await add(world, filled(jo, {"wins": wrote(BOOKED)}, at=melbourne(3, AT_FIVE, 1)))
    world.clock.now = melbourne(4, 9)
    async with browser(world, "jo") as client:
        (report,) = (await mine(client))["reports"]
    assert (report["added_today"], report["ai_written"]) == (0, True)


# --- Nobody sends what they haven't seen, and no line is lost ------------------------------------


async def test_a_line_ai_wrote_after_the_page_was_opened_is_never_sent_unseen(
    world: World, settings: dict[str, Any]
) -> None:
    jo = await rep(world, "jo")
    before = melbourne(5, AT_FIVE, 1) + timedelta(microseconds=123_456)
    await add(world, filled(jo, {"wins": wrote(BOOKED)}, at=before))
    world.clock.now = melbourne(6, 16, 55)
    async with browser(world, "jo") as client:
        (report,) = (await mine(client))["reports"]
        # Friday 5:00 pm: AI adds a line while Jo has the page open
        async with world.factory() as db:
            row = await store.of_week(db, jo.id, MONDAY)
            assert row is not None
            row.answers = answers_json({"wins": f"{BOOKED}\n{RANG}"})
            row.so_far = SoFar(boxes={"wins": wrote(BOOKED, RANG)}).as_json()
            row.filled_at = melbourne(6, AT_FIVE, 1)
            await db.commit()
        send = f"{API}/{report['id']}/send"
        refused = await client.post(send, json={"ai_at": report["ai_at"]})
        assert refused.status_code == 409
        assert refused.json()["code"] == "weekly_report_ai_added"
        assert refused.json()["title"] == "AI added to your report"
        # A page opened before AI wrote anything gives null, and is told the same
        assert (await client.post(send, json={"ai_at": None})).status_code == 409
        unsent = await report_of(world, jo)
        assert unsent is not None and unsent.status == "ready"

        # Once the page shows it, it goes. So does the same moment to the microsecond
        (seen,) = (await mine(client))["reports"]
        sent = await client.post(send, json={"ai_at": seen["ai_at"]})
        assert sent.status_code == 200, sent.text
        # A second click is still fine, whatever it says it saw
        again = await client.post(send, json={"ai_at": report["ai_at"]})
        assert again.status_code == 200 and again.json()["sent_at"] == sent.json()["sent_at"]


async def test_words_changed_in_another_tab_are_never_sent_unseen(
    world: World, settings: dict[str, Any]
) -> None:
    jo = await rep(world, "jo")
    await add(world, filled(jo, {"wins": wrote(BOOKED)}, at=melbourne(5, AT_FIVE, 1)))
    world.clock.now = FRIDAY_NOON
    async with browser(world, "jo") as client:
        (first_tab,) = (await mine(client))["reports"]
        assert first_tab["edited_at"] is None
        send = f"{API}/{first_tab['id']}/send"
        # Another tab changes the words and saves them
        saved = await client.patch(
            f"{API}/{first_tab['id']}",
            json={"answers": [{"key": "help", "text": "A price guide.", "based_on": ""}]},
        )
        assert saved.status_code == 200, saved.text
        seen = {"ai_at": first_tab["ai_at"], "edited_at": first_tab["edited_at"]}
        refused = await client.post(send, json=seen)
        assert refused.status_code == 409
        assert refused.json()["code"] == "weekly_report_changed"
        assert refused.json()["title"] == "Your report was changed"
        unsent = await report_of(world, jo)
        assert unsent is not None and unsent.status == "ready"
        # The tab that shows them sends them
        seen = {"ai_at": saved.json()["ai_at"], "edited_at": saved.json()["edited_at"]}
        sent = await client.post(send, json=seen)
        assert sent.status_code == 200, sent.text
        assert sent.json()["status"] == "sent"


async def test_the_same_moment_to_the_microsecond_is_not_newer(
    world: World, settings: dict[str, Any]
) -> None:
    jo = await rep(world, "jo")
    at = melbourne(5, AT_FIVE, 1) + timedelta(microseconds=123_456)
    await add(world, filled(jo, {"wins": wrote(BOOKED)}, at=at))
    world.clock.now = FRIDAY_NOON
    async with browser(world, "jo") as client:
        (report,) = (await mine(client))["reports"]
        assert report["ai_at"] == "2026-11-05T06:01:00.123456Z"
        sent = await client.post(f"{API}/{report['id']}/send", json={"ai_at": report["ai_at"]})
    assert sent.status_code == 200, sent.text


async def test_a_save_over_a_line_the_person_never_saw_keeps_it_beside_the_box(
    world: World, settings: dict[str, Any]
) -> None:
    jo = await rep(world, "jo")
    await add(world, filled(jo, {"wins": wrote(BOOKED, RANG)}))
    world.clock.now = melbourne(3, 18)
    report = await report_of(world, jo)
    assert report is not None
    async with browser(world, "jo") as client:
        # Jo's page still shows one line: the second came at 5:00 pm, while she was typing
        change = {"key": "wins", "text": f"{BOOKED} In person.", "based_on": BOOKED}
        saved = await client.patch(f"{API}/{report.id}", json={"answers": [change]})
    assert saved.status_code == 200, saved.text
    wins = box_of(saved.json(), "wins")
    assert wins["text"] == f"{BOOKED} In person."  # her words, and only hers
    assert wins["waiting"] == [RANG]


async def test_a_save_and_a_fill_in_the_same_second_keep_both(
    world: World, settings: dict[str, Any]
) -> None:
    """The fill writes in one box while Jo saves another. Each used to read all three answers and
    write all three back, so the second one put back the first one's old words."""
    jo = await rep(world, "jo")
    await add(world, filled(jo, {"wins": wrote(BOOKED)}))
    world.clock.now = melbourne(3, AT_FIVE, 1)
    report = await report_of(world, jo)
    assert report is not None
    async with browser(world, "jo") as client, world.factory() as db:
        held = await store.to_change(db, report.id)  # the fill is writing
        assert held is not None
        body = {"answers": [{"key": "wins", "text": "Mine.", "based_on": BOOKED}]}
        saving = asyncio.create_task(client.patch(f"{API}/{report.id}", json=body))
        await asyncio.sleep(0.3)
        assert not saving.done()  # it waits for the fill
        held.answers = answers_json({"wins": BOOKED, "help": PRICE})
        await db.commit()
        saved = await saving
    assert saved.status_code == 200, saved.text
    assert box_of(saved.json(), "wins")["text"] == "Mine."
    assert box_of(saved.json(), "help")["text"] == PRICE
