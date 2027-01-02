"""Free times, the week and the clash check over the API (PLAN-V35 T6-3, and PLAN-V41 T1-3 for
the week a clash looks in), with the fake Microsoft's calendar."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import httpx
import pytest

from apps.calendar.connect import RECONNECT_WORDS
from apps.calendar.links import outlook_link
from apps.calendar.tables import Booking
from tests.calendar.world import API, Cal

pytestmark = pytest.mark.integration

# The harness's clock starts on Wednesday 4 November 2026, 9:00 UTC: 8:00 pm in Melbourne.
THURSDAY_10 = datetime(2026, 11, 4, 23, 0, tzinfo=UTC)  # Thursday 10:00 am in Melbourne
HOUR = timedelta(hours=1)


async def test_the_best_three_for_a_connected_person(cal: Cal) -> None:
    await cal.person()
    cal.fake.add_event("Team catch-up", THURSDAY_10, THURSDAY_10 + timedelta(hours=1))
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        found = (await browser.get(f"{API}/free-times")).json()
    assert found["state"] == "connected" and found["time_zone"] == "Australia/Melbourne"
    assert found["minutes"] == 60 and found["error"] is None
    assert [slot["label"] for slot in found["slots"]] == [
        "Thu 5 Nov, 2:00 pm",  # 10:00 is taken, so mid-afternoon
        "Fri 6 Nov, 10:00 am",
        "Mon 9 Nov, 10:00 am",
    ]
    assert found["slots"][1]["starts_at"] == "2026-11-05T23:00:00Z"
    assert found["slots"][1]["day"] == "2026-11-06"


async def test_a_day_that_was_picked_has_its_own_times_first(cal: Cal) -> None:
    """PLAN-V41 T2-11: two weeks ahead, its own events are read, and its best two come first."""
    await cal.person()
    ahead = THURSDAY_10 + timedelta(days=14)
    cal.fake.add_event("Team catch-up", ahead, ahead + timedelta(hours=1))
    async with cal.signed_in() as browser:
        await cal.connect(browser)

        async def labels(day: str) -> list[str]:
            found = (await browser.get(f"{API}/free-times", params={"day": day})).json()
            return [slot["label"] for slot in found["slots"]]

        picked = await labels("2026-11-19")
        passed = await labels("2026-11-02")
        absurd = await browser.get(f"{API}/free-times", params={"day": "2100-01-02"})
    # 10:00 is taken, and its travel time with it, so the morning's is 8:30.
    assert picked == ["Thu 19 Nov, 8:30 am", "Thu 19 Nov, 2:00 pm", "Fri 20 Nov, 10:00 am"]
    # A day that has passed counts as none, like one that is half typed.
    assert passed == ["Thu 5 Nov, 10:00 am", "Fri 6 Nov, 10:00 am", "Mon 9 Nov, 10:00 am"]
    assert absurd.status_code == 422


async def test_a_person_in_perth_gets_their_own_zone_from_outlook(cal: Cal) -> None:
    await cal.person()
    cal.fake.zone_name = "W. Australia Standard Time"
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        found = (await browser.get(f"{API}/free-times", params={"minutes": 30})).json()
    assert found["time_zone"] == "Australia/Perth" and found["minutes"] == 30
    # 9:00 UTC is 5:00 pm in Perth on Wednesday: the first slot is Thursday, 10:00 Perth time.
    assert found["slots"][0]["starts_at"] == "2026-11-05T02:00:00Z"
    assert found["slots"][0]["label"] == "Thu 5 Nov, 10:00 am"


async def test_a_zone_outlook_does_not_give_is_melbourne(cal: Cal) -> None:
    await cal.person()
    cal.fake.zone_name = None
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        mine = (await browser.get(f"{API}/connection")).json()
    assert mine["time_zone"] == "Australia/Melbourne"


async def test_a_person_who_has_not_connected_is_told_to_connect_first(cal: Cal) -> None:
    await cal.person()
    async with cal.signed_in() as browser:
        times = await browser.get(f"{API}/free-times")
        week = await browser.get(f"{API}/week")
        clash = await browser.post(
            f"{API}/clash",
            json={
                "starts_at": THURSDAY_10.isoformat(),
                "ends_at": (THURSDAY_10 + timedelta(hours=1)).isoformat(),
            },
        )
    for answer in (times, week, clash):
        assert answer.status_code == 200
        assert answer.json()["state"] == "not_connected"
        assert answer.json()["error"] == "Connect your Outlook calendar first."
    assert times.json()["slots"] == [] and week.json()["events"] == []
    assert cal.fake.requests == []


async def test_the_week_shows_events_and_marks_the_ones_booked_here(cal: Cal) -> None:
    jo = await cal.person()
    client = cal.fake.add_event(
        "Northwind and Contour", THURSDAY_10, THURSDAY_10 + timedelta(hours=1), place="1 Sample St"
    )
    cal.fake.add_event(
        "Lunch", THURSDAY_10 + timedelta(hours=3), THURSDAY_10 + timedelta(hours=4), show_as="free"
    )
    cal.fake.add_event(
        "Next week", THURSDAY_10 + timedelta(days=7), THURSDAY_10 + timedelta(days=7, hours=1)
    )
    async with cal.factory() as db:
        db.add(
            Booking(
                user_id=jo.id,
                source="calendar",
                send_key="made-up-key-1",
                status="booked",
                title=client.subject,
                starts_at=client.start,
                ends_at=client.end,
                time_zone="Australia/Melbourne",
                place_kind="their_office",
                outlook_event_id=client.id,
                company_name="Northwind",
            )
        )
        await db.commit()
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        week = (await browser.get(f"{API}/week")).json()
        later = (await browser.get(f"{API}/week", params={"start": "2026-11-09"})).json()
    assert week["state"] == "connected"
    assert week["starts_at"] == "2026-11-01T13:00:00Z"  # Monday 2 Nov, midnight in Melbourne
    assert (week["day_start"], week["day_end"]) == ("08:30", "17:30")
    first, second = week["events"]
    assert first["title"] == "Northwind and Contour" and first["place"] == "1 Sample St"
    assert first["booked_here"] is True and first["company_name"] == "Northwind"
    assert first["busy"] is True and first["booking_id"]
    assert second["title"] == "Lunch" and second["busy"] is False and second["booked_here"] is False
    assert set(first) == {
        "id",
        "title",
        "starts_at",
        "ends_at",
        "all_day",
        "place",
        "busy",
        "tentative",
        "booked_here",
        "booking_id",
        "company_name",
        "outlook_link",
    }  # only what the view needs: never a text or a guest
    assert first["outlook_link"] == f"https://outlook.office365.com/owa/?itemid={client.id}"
    assert [item["title"] for item in later["events"]] == ["Next week"]


async def test_the_week_takes_a_number_of_days(cal: Cal) -> None:
    """A day or a month on the screen (PLAN-V41 T2-1), in the same shape. Left out, it is a week."""
    await cal.person()
    first = datetime(2026, 11, 4, 13, 0, tzinfo=UTC)  # Thursday 5 Nov, midnight in Melbourne
    for title, start in (
        ("Wednesday", first - 2 * HOUR),
        ("Thursday", first + 10 * HOUR),
        ("Thursday's last hour", first + 23 * HOUR),
        ("Friday", first + 24 * HOUR),
        ("In five weeks", first + timedelta(days=41, hours=10)),
        ("In six weeks", first + timedelta(days=42)),
    ):
        cal.fake.add_event(title, start, start + HOUR)
    async with cal.signed_in() as browser:
        await cal.connect(browser)

        async def shown(**params: Any) -> list[str]:
            answer = await browser.get(f"{API}/week", params={"start": "2026-11-05", **params})
            assert answer.status_code == 200, answer.text
            page = answer.json()
            assert page["starts_at"] == "2026-11-04T13:00:00Z"
            ends = datetime.fromisoformat(page["ends_at"])
            assert ends == first + timedelta(days=int(params.get("days", 7)))
            return [event["title"] for event in page["events"]]

        assert await shown(days=1) == ["Thursday", "Thursday's last hour"]
        week = ["Thursday", "Thursday's last hour", "Friday"]
        assert await shown() == await shown(days=7) == week
        assert await shown(days=42) == [*week, "In five weeks"]
        for wrong in ({"days": 0}, {"days": 43}, {"start": "9999-12-31"}, {"start": "0001-01-01"}):
            refused = await browser.get(f"{API}/week", params=wrong)
            assert refused.status_code == 422, refused.text


async def test_the_days_are_as_long_for_someone_not_connected(cal: Cal) -> None:
    await cal.person()
    async with cal.signed_in() as browser:
        page = (await browser.get(f"{API}/week", params={"start": "2026-11-05", "days": 1})).json()
    assert page["state"] == "not_connected" and page["events"] == []
    assert (page["starts_at"], page["ends_at"]) == ("2026-11-04T13:00:00Z", "2026-11-05T13:00:00Z")


def _day(year: int, month: int, day: int) -> datetime:
    """An all-day event's midnight, as Outlook sends it: a day, not a moment."""
    return datetime(year, month, day, tzinfo=UTC)


async def test_an_all_day_event_belongs_to_its_own_day(cal: Cal) -> None:
    """Outlook sends all-day events as midnight to midnight UTC. Melbourne's week starts at
    13:00 UTC on Sunday, while Sunday's all-day event is still going in UTC: it isn't in the
    week. The week's own Monday and Sunday are."""
    await cal.person()
    add = cal.fake.add_event
    add("Sunday before", _day(2026, 11, 1), _day(2026, 11, 2), all_day=True)
    add("Monday", _day(2026, 11, 2), _day(2026, 11, 3), all_day=True)
    add("Sunday", _day(2026, 11, 8), _day(2026, 11, 9), all_day=True)
    add("Monday after", _day(2026, 11, 9), _day(2026, 11, 10), all_day=True)
    add("Away", _day(2026, 10, 30), _day(2026, 11, 4), all_day=True)  # Friday to Tuesday
    add("No length", _day(2026, 11, 4), _day(2026, 11, 4), all_day=True)  # still one day
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        week = (await browser.get(f"{API}/week")).json()
        before = (await browser.get(f"{API}/week", params={"start": "2026-10-26"})).json()
        after = (await browser.get(f"{API}/week", params={"start": "2026-11-09"})).json()
    assert week["starts_at"] == "2026-11-01T13:00:00Z"  # Monday 2 Nov in Melbourne
    assert sorted(item["title"] for item in week["events"]) == [
        "Away",
        "Monday",
        "No length",
        "Sunday",
    ]
    assert all(item["all_day"] for item in week["events"])
    assert sorted(item["title"] for item in before["events"]) == ["Away", "Sunday before"]
    assert [item["title"] for item in after["events"]] == ["Monday after"]


async def test_an_all_day_event_west_of_utc_stays_out_of_the_week_before(cal: Cal) -> None:
    """West of UTC the week ends after the next Monday's all-day event has begun in UTC."""
    await cal.person()
    cal.fake.zone_name = "America/Los_Angeles"  # UTC-8 in November
    cal.fake.add_event("Monday after", _day(2026, 11, 9), _day(2026, 11, 10), all_day=True)
    cal.fake.add_event("Monday", _day(2026, 11, 2), _day(2026, 11, 3), all_day=True)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        week = (await browser.get(f"{API}/week", params={"start": "2026-11-02"})).json()
    assert week["time_zone"] == "America/Los_Angeles"
    assert [item["title"] for item in week["events"]] == ["Monday"]


def test_only_outlooks_own_https_address_is_passed_on() -> None:
    good = "https://outlook.office365.com/owa/?itemid=AAMk%2Fx&exvsurl=1&path=/calendar/item"
    assert outlook_link(good) == good
    assert outlook_link("https://outlook.office.com/calendar/item/AAMk") is not None
    assert outlook_link("https://outlook.live.com/calendar/item/AAMk") is not None
    for bad in (
        None,
        "",
        "http://outlook.office365.com/owa/?itemid=1",  # not https
        "https://outlook.office365.com.evil.example/owa/",  # another site
        "https://evil.example/?next=outlook.office365.com",
        "https://outlook.office365.com@evil.example/owa/",  # a name inside the address
        "https://user:pw@outlook.office365.com/owa/",
        "https://outlook.office365.com:8443/owa/",  # a port
        "javascript:alert(1)",
        "//outlook.office365.com/owa/",
        "https://outlook.office365.com/owa/ ?x",  # a space
        "https://outlook.office365.com/" + "a" * 2_000,
        "https://[bad/owa",
    ):
        assert outlook_link(bad) is None, bad


async def test_the_clash_check(cal: Cal) -> None:
    await cal.person()
    away = cal.fake.add_event(
        "Site visit", THURSDAY_10, THURSDAY_10 + timedelta(hours=1), place="1 Sample Street"
    )
    async with cal.signed_in() as browser:
        await cal.connect(browser)

        async def check(start: datetime, **more: object) -> dict[str, Any]:
            body = {
                "starts_at": start.isoformat(),
                "ends_at": (start + timedelta(hours=1)).isoformat(),
                **more,
            }
            answer = await browser.post(f"{API}/clash", json=body)
            assert answer.status_code == 200, answer.text
            found: dict[str, Any] = answer.json()
            return found

        over = await check(THURSDAY_10 + timedelta(minutes=30))
        assert over["clashes"] == [
            {
                "title": "Site visit",
                "starts_at": "2026-11-04T23:00:00Z",
                "ends_at": "2026-11-05T00:00:00Z",
                "travel": False,
            }
        ]
        trip = await check(THURSDAY_10 + timedelta(hours=1), place_kind="online")
        assert [item["travel"] for item in trip["clashes"]] == [True]
        free = await check(THURSDAY_10 + timedelta(hours=2))
        assert free["clashes"] == [] and free["outside_hours"] is False and free["in_past"] is False
        moved = await check(THURSDAY_10 + timedelta(minutes=30), ignore_event_id=away.id)
        assert moved["clashes"] == []
        early = await check(THURSDAY_10 - timedelta(hours=3))  # 7:00 am
        assert early["outside_hours"] is True
        past = await check(THURSDAY_10 - timedelta(days=2))
        assert past["in_past"] is True
        bad = await browser.post(
            f"{API}/clash",
            json={"starts_at": THURSDAY_10.isoformat(), "ends_at": THURSDAY_10.isoformat()},
        )
        assert bad.status_code == 422


def _local(text: str, zone: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=ZoneInfo(zone)).astimezone(UTC)


OVERLAPS, TRAVEL = [("Taken", False)], [("Taken", True)]
# By time zone: what is taken (two times, or a whole day), when an hour's meeting would start,
# and what it clashes with. 9 November 2026 is a Monday: the first day of a week.
EDGES: dict[str, list[tuple[str | tuple[str, str], str, list[tuple[str, bool]]]]] = {
    "Australia/Melbourne": [
        # Timed events around the midnight between two weeks.
        (("2026-11-08T23:00", "2026-11-09T01:00"), "2026-11-09T00:30", OVERLAPS),
        (("2026-11-08T23:00", "2026-11-08T23:45"), "2026-11-09T00:10", TRAVEL),
        (("2026-11-09T00:10", "2026-11-09T01:00"), "2026-11-08T22:55", TRAVEL),
        (("2026-11-09T00:10", "2026-11-09T01:00"), "2026-11-08T23:30", OVERLAPS),
        (("2026-11-09T02:00", "2026-11-09T03:00"), "2026-11-08T22:55", []),
        # An all-day event comes as midnight to midnight UTC, which is 11 am in Melbourne. It
        # takes its own day all the same, from the first hour to the last, and no other. (Before
        # PLAN-V41 a 9 am meeting on that day was called free.)
        ("2026-11-12", "2026-11-12T09:00", OVERLAPS),
        ("2026-11-12", "2026-11-12T22:30", OVERLAPS),
        ("2026-11-12", "2026-11-11T17:00", []),
        ("2026-11-12", "2026-11-13T09:00", []),
        ("2026-11-09", "2026-11-09T08:30", OVERLAPS),  # the week's Monday
        ("2026-11-08", "2026-11-09T09:00", []),  # the Sunday before it
        ("2026-11-15", "2026-11-15T09:00", OVERLAPS),  # its own Sunday
        ("2026-11-16", "2026-11-15T20:00", []),  # the Monday after it
        # The week the clocks go back (Sunday 4 April 2027) has one hour more.
        (("2027-04-05T00:10", "2027-04-05T01:00"), "2027-04-04T22:55", TRAVEL),
        ("2027-04-04", "2027-04-04T22:30", OVERLAPS),
    ],
    "Australia/Perth": [
        ("2026-11-09", "2026-11-09T07:00", OVERLAPS),
        (("2026-11-08T23:00", "2026-11-08T23:45"), "2026-11-09T00:10", TRAVEL),
    ],
    "America/Los_Angeles": [
        ("2026-11-15", "2026-11-15T20:00", OVERLAPS),
        ("2026-11-16", "2026-11-15T20:00", []),
    ],
}


@pytest.mark.parametrize("zone", list(EDGES))
async def test_a_clash_near_the_edge_of_a_day_or_a_week(cal: Cal, zone: str) -> None:
    """An hour's meeting at their office, with 30 minutes of travel either side of it."""
    jo = await cal.person()
    cal.fake.zone_name = zone
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        for taken, meeting, clashes in EDGES[zone]:
            cal.fake.events = {}  # each case has its own calendar
            cal.outlook.kept.drop(jo.id)
            if isinstance(taken, str):
                day = datetime.fromisoformat(taken).replace(tzinfo=UTC)
                cal.fake.add_event("Taken", day, day + timedelta(days=1), all_day=True)
            else:
                cal.fake.add_event("Taken", _local(taken[0], zone), _local(taken[1], zone))
            start = _local(meeting, zone)
            body = {"starts_at": start.isoformat(), "ends_at": (start + HOUR).isoformat()}
            answer = await browser.post(f"{API}/clash", json=body)
            assert answer.status_code == 200, answer.text
            assert answer.json()["state"] == "connected"
            found = [(item["title"], item["travel"]) for item in answer.json()["clashes"]]
            assert found == clashes, (taken, meeting)


async def test_a_moved_meeting_never_clashes_with_itself_and_still_does_with_others(
    cal: Cal,
) -> None:
    """A move of 30 minutes, with only the booking's id (PLAN-V41 T1-3). Someone else's booking,
    or one that isn't there, gives the very answer that no booking gives."""
    jo = await cal.person()
    await cal.person("priya")
    mine = cal.fake.add_event("Northwind and Contour", THURSDAY_10, THURSDAY_10 + HOUR)
    other = cal.fake.add_event(
        "Team catch-up", THURSDAY_10 + timedelta(minutes=75), THURSDAY_10 + 2 * HOUR
    )
    async with cal.factory() as db:
        row = Booking(
            user_id=jo.id,
            source="calendar",
            send_key="made-up-key-1",
            status="booked",
            title=mine.subject,
            starts_at=mine.start,
            ends_at=mine.end,
            time_zone="Australia/Melbourne",
            place_kind="online",
            outlook_event_id=mine.id,
        )
        db.add(row)
        await db.commit()
        booking_id = str(row.id)
    later = THURSDAY_10 + timedelta(minutes=30)
    body = {
        "starts_at": later.isoformat(),
        "ends_at": (later + HOUR).isoformat(),
        "place_kind": "online",
    }

    async def answer(browser: httpx.AsyncClient, **more: object) -> dict[str, Any]:
        found = await browser.post(f"{API}/clash", json={**body, **more})
        assert found.status_code == 200, found.text
        shown: dict[str, Any] = found.json()
        return shown

    def titles(found: dict[str, Any]) -> list[str]:
        return [item["title"] for item in found["clashes"]]

    both = ["Northwind and Contour", "Team catch-up"]
    async with cal.signed_in() as browser, cal.signed_in("priya") as another:
        await cal.connect(browser)
        await cal.connect(another)
        assert titles(await answer(browser)) == both
        assert titles(await answer(browser, booking_id=booking_id)) == ["Team catch-up"]
        # Outlook's own id still works, alone and beside the booking's.
        assert titles(await answer(browser, ignore_event_id=mine.id)) == ["Team catch-up"]
        nothing = await answer(browser, booking_id=booking_id, ignore_event_id=other.id)
        assert titles(nothing) == []
        # The fake has one calendar for everyone, so Jo's meeting is in Priya's too: it stays in
        # her answer, which says nothing about whose booking it is.
        plain = await answer(another)
        assert titles(plain) == both
        for not_hers in (booking_id, str(uuid.uuid4())):
            assert await answer(another, booking_id=not_hers) == plain
        wrong = await browser.post(f"{API}/clash", json={**body, "booking_id": "not-an-id"})
        assert wrong.status_code == 422


@pytest.mark.parametrize("how", ["the renewal is refused", "every token is refused"])
async def test_the_clash_check_says_when_outlook_must_be_connected_again(
    cal: Cal, how: str
) -> None:
    """Microsoft refuses the saved sign-in: the answer says "connect again", never an error and
    never "free". From then on our own table says it too."""
    await cal.person()
    body = {
        "starts_at": THURSDAY_10.isoformat(),
        "ends_at": (THURSDAY_10 + HOUR).isoformat(),
    }
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        if how == "the renewal is refused":
            cal.world.clock.advance(minutes=58)
            cal.fake.fail("refresh", "refused")
        else:
            cal.fake.fail("events", "401", "401")
        answer = await browser.post(f"{API}/clash", json=body)
        assert answer.status_code == 200, answer.text
        found = answer.json()
        assert found["state"] == "reconnect" and found["clashes"] == []
        assert found["error"] == RECONNECT_WORDS
        assert (await browser.get(f"{API}/connection")).json()["state"] == "reconnect"
        asked = len(cal.fake.requests)
        assert (await browser.post(f"{API}/clash", json=body)).json() == found
        assert len(cal.fake.requests) == asked  # Microsoft isn't asked again until then


async def test_outlook_not_answering_is_plain_words(cal: Cal) -> None:
    await cal.person()
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        cal.fake.fail("events", "timeout", "timeout", "timeout")
        answer = await browser.get(f"{API}/free-times")
    assert answer.status_code == 503
    assert answer.json()["code"] == "outlook_unavailable"
    assert answer.json()["title"] == "Outlook can't be reached"
