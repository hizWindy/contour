"""PLAN-V40 T5-1: the fingerprint, and a review made again when the deal changes (choices 28 and
29), on the test database with the fake Claude (`tests/lead_finder/samples.py`), which records
every request, and a fake HubSpot writer.

Done when:
- the same facts give the same fingerprint, and a changed call, field, flag or band gives a new
  one: `test_the_same_facts_give_the_same_fingerprint_even_a_day_later`,
  `test_a_changed_call_field_flag_or_band_gives_a_new_fingerprint`;
- Review again on an unchanged deal answers at once and sends nothing:
  `test_review_again_on_an_unchanged_deal_answers_at_once_and_sends_nothing`;
- a logged call starts one background review, within the cap:
  `test_a_landed_call_tells_its_company_and_a_refused_one_doesnt` (the call notes' sender tells
  the Deals tab), `test_a_logged_call_starts_one_background_review_within_the_cap` (the Deals tab
  makes it again);
- the morning job skips an unchanged deal whose review is under 7 days old:
  `test_the_morning_job_skips_an_unchanged_deal_whose_review_is_under_7_days_old`.

Also: Fill in HubSpot makes the review again, and two quick changes never make two reviews of the
same facts. Made-up names only (Northwind, Jo Sample, Pat Owner, Sample Logistics Pty Ltd).
"""

import asyncio
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies.deals import ahead
from apps.companies.deals.ahead import deals_changed, review_ahead
from apps.companies.deals.checks import MELBOURNE
from apps.companies.deals.models import DealReview
from apps.companies.deals.review import (
    AHEAD_NOTE,
    FINGERPRINT_KEY,
    STEP,
    ReviewPack,
    ReviewRunner,
    build_pack,
    fingerprint_of,
    review_fingerprint,
)
from apps.companies.facts import report_rules
from apps.companies.note_batch import NoteSender
from core.api.deps import settings_dependency
from core.config import Settings
from core.hubspot.models import HubSpotCall, HubSpotDeal, HubSpotDealStage
from core.prefs.models import Setting
from core.searches.models import SearchLog
from tests.companies.helpers import signed_in_as
from tests.companies.test_call_notes_api import NOTES, a_company, log_call, notes_settings
from tests.companies.test_call_notes_batch import FAKE_HUBSPOT, FakeWriter, a_hubspot, confirm
from tests.companies.test_deal_review import ON, northwind, review
from tests.companies.test_deals_tab import DEALS, TICK, wait_ready
from tests.companies.test_today import signed_in
from tests.core.auth_world import World
from tests.lead_finder.samples import FakeClaude

pytestmark = pytest.mark.integration


async def an_open_stage(session: AsyncSession) -> None:
    """Northwind's deal stage, open, so the deal is active (`core.hubspot.deals.active_deals`)."""
    session.add(
        HubSpotDealStage(
            pipeline_id="default",
            stage_id="presentationscheduled",
            pipeline="Sales Pipeline",
            label="Qualified Deal",
            closed=False,
        )
    )
    await session.commit()


async def pack_at(session: AsyncSession, now: datetime, *, reports: bool = False) -> ReviewPack:
    session.expire_all()  # read what another session changed
    pack = await build_pack(
        session,
        "501",
        now=now,
        quiet_days=ON.today_quiet_days,
        reports=reports,
        hidden=report_rules(ON).hidden,  # as a review reads it (`ReviewContext.of`)
    )
    assert pack is not None
    return pack


def mark(pack: ReviewPack) -> str:
    return review_fingerprint(pack, names_ok=ON.hubspot_names_to_claude_ok)


def asked(fake: FakeClaude) -> int:
    return len([call for call in fake.requests if call.step == STEP])


# --- Same facts, same fingerprint ----------------------------------------------------------------


async def test_the_same_facts_give_the_same_fingerprint_even_a_day_later(
    session: AsyncSession,
) -> None:
    await northwind(session)
    now = datetime.now(UTC)

    first, again = await pack_at(session, now), await pack_at(session, now)
    tomorrow = await pack_at(session, now + timedelta(days=1))

    assert mark(first) == mark(again)
    # A day later the words count one more day ("No contact for 21 days"), and the fingerprint
    # doesn't: day counts aren't in it (choice 28).
    assert [fact.text for fact in first.facts] != [fact.text for fact in tomorrow.facts]
    assert mark(first) == mark(tomorrow)
    # A short code: no name, no text, nothing of the deal's words.
    code = mark(first)
    assert len(code) == 16 and int(code, 16) >= 0
    # Whether names go to AI changes what it reads, so it is in it too.
    assert review_fingerprint(first, names_ok=True) != review_fingerprint(first, names_ok=False)


async def last_contact_a_day_inside_quiet_days(session: AsyncSession, now: datetime) -> None:
    """The deal's last contact 13 days ago: two days from now it is past the 14 quiet days, so
    the no-contact check flags it, though nothing in HubSpot changed."""
    quiet = now.astimezone(MELBOURNE).date() - timedelta(days=ON.today_quiet_days - 1)
    await session.execute(
        update(HubSpotDeal).where(HubSpotDeal.hubspot_deal_id == "501").values(last_contacted=quiet)
    )
    await session.commit()


@pytest.mark.parametrize("change", ["call", "call_note", "field", "flag", "band"])
async def test_a_changed_call_field_flag_or_band_gives_a_new_fingerprint(
    session: AsyncSession, change: str
) -> None:
    await northwind(session)
    now = datetime.now(UTC)
    if change == "flag":
        await last_contact_a_day_inside_quiet_days(session, now)
    before = await pack_at(session, now)
    later = now
    if change == "call":  # a call logged since
        session.add(
            HubSpotCall(
                hubspot_id="303",
                hubspot_company_id="101",
                called_at=now - timedelta(hours=1),
                outcome="Connected",
                note="They chose a date for the move.",
            )
        )
    elif change == "call_note":  # a call's note edited in HubSpot
        await session.execute(
            update(HubSpotCall)
            .where(HubSpotCall.hubspot_id == "301")
            .values(note="They need three floors by May.")
        )
    elif change == "field":
        await session.execute(
            update(HubSpotDeal).where(HubSpotDeal.hubspot_deal_id == "501").values(amount_aud=900)
        )
    elif change == "flag":  # nothing in HubSpot changed: the last contact grew too old
        later = now + timedelta(days=3)
    else:  # band: nothing changed, but the last call aged out of the strong band
        later = now + timedelta(days=10)
    await session.commit()

    after = await pack_at(session, later)

    assert mark(after) != mark(before)
    if change == "flag":
        assert ["no_contact", "flag"] in after.read["flags"]
        assert ["no_contact", "flag"] not in before.read["flags"]
        assert after.read["bands"] == before.read["bands"]  # only the flag changed
    if change == "band":
        assert (before.read["bands"], after.read["bands"]) == (
            ["fair", "strong"],
            ["fair", "fair"],
        )
        assert after.read["flags"] == before.read["flags"]  # only the band changed


async def test_the_review_saves_its_fingerprint_and_whether_it_read_the_report(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    from tests.companies.test_deal_review import a_fresh_report

    await northwind(session)
    await a_fresh_report(session)
    fake = FakeClaude()
    without = await review(session_factory, fake)
    with_report = await review(session_factory, fake, reports=True, again=True)

    now = datetime.now(UTC)
    assert fingerprint_of(without) == mark(await pack_at(session, now))
    assert fingerprint_of(with_report) == mark(await pack_at(session, now, reports=True))
    # Read with and without the report, the two never share one (T2-5 finding 5).
    assert fingerprint_of(without) != fingerprint_of(with_report)
    assert set(without.facts) >= {FINGERPRINT_KEY, "rating", "flags", "thin"}


# --- Review again on an unchanged deal -----------------------------------------------------------


@pytest.fixture
def reviews_on(world: World) -> Iterator[FakeClaude]:
    """Deal reviews on, and the fake Claude behind the Deals tab's runner."""
    world.app.dependency_overrides[settings_dependency] = lambda: Settings(
        _env_file=None, auth_required=True, anthropic_api_key=None, deal_review_enabled=True
    )
    fake = FakeClaude()
    world.app.state.deal_review_runner = ReviewRunner(sessions=world.factory, claude=lambda: fake)
    yield fake


async def test_review_again_on_an_unchanged_deal_answers_at_once_and_sends_nothing(
    world: World, reviews_on: FakeClaude
) -> None:
    world.clock.now = datetime.now(UTC)  # the review reads the deal at the real time
    async with world.factory() as db:
        await northwind(db)
        await an_open_stage(db)
    review_url = f"{DEALS}/501/review"
    async with signed_in(world, "mia", owner="11", features=TICK) as (client, _):
        started = await client.post(review_url, json={})
        ready = await wait_ready(client, "501", started.json()["id"])
        again = await client.post(review_url, json={"again": True})
        anyway = await client.post(review_url, json={"again": True, "anyway": True})
        newer = await wait_ready(client, "501", anyway.json()["id"])
        # A call logged since: Review again makes a new one.
        async with world.factory() as db:
            db.add(
                HubSpotCall(
                    hubspot_id="303",
                    hubspot_company_id="101",
                    called_at=datetime.now(UTC) - timedelta(minutes=5),
                    outcome="Connected",
                    note="They chose a date for the move.",
                )
            )
            await db.commit()
        changed = await client.post(review_url, json={"again": True})
        await wait_ready(client, "501", changed.json()["id"])

    assert ready["status"] == "ready" and ready["unchanged"] is False
    # At once, free: the ready review, marked unchanged, and nothing sent to AI.
    assert again.status_code == 200, again.text
    body = again.json()
    assert (body["id"], body["status"], body["reused"], body["unchanged"]) == (
        ready["id"],
        "ready",
        True,
        True,
    )
    assert body["created_at"] == ready["created_at"]  # for "Nothing new since the review on ..."
    # Review anyway: a new one. A changed deal: a new one.
    assert anyway.status_code == 202 and anyway.json()["unchanged"] is False
    assert newer["id"] not in (ready["id"],) and newer["status"] == "ready"
    assert changed.status_code == 202 and changed.json()["id"] not in (ready["id"], newer["id"])
    assert asked(reviews_on) == 3


async def test_opening_a_deal_shows_the_last_review_while_one_is_made_again(
    world: World, reviews_on: FakeClaude
) -> None:
    """A review made in the background (made again after a change, or made ahead) leaves the last
    ready one on the page: no wait, no blank. The new one shows on a later read. A review a
    person started still shows while it runs, as before."""
    world.clock.now = datetime.now(UTC)
    async with world.factory() as db:
        await northwind(db)
        await an_open_stage(db)
    async with signed_in(world, "mia", owner="11", features=TICK) as (client, user):
        first = await client.post(f"{DEALS}/501/review", json={})
        ready = await wait_ready(client, "501", first.json()["id"])
        async with world.factory() as db:
            background = DealReview(hubspot_deal_id="501", status="reviewing", made_by=None)
            db.add(background)
            await db.commit()
            background_id = background.id
        page = (await client.get(f"{DEALS}/501")).json()
        opened = await client.post(f"{DEALS}/501/review", json={})
        async with world.factory() as db:  # the background one is ready now
            await db.execute(
                update(DealReview)
                .where(DealReview.id == background_id)
                .values(status="ready", review=ready["review"], finished_at=datetime.now(UTC))
            )
            await db.commit()
        later = (await client.get(f"{DEALS}/501")).json()
        async with world.factory() as db:  # a review the person started, running
            mine = DealReview(hubspot_deal_id="501", status="reviewing", made_by=user.id)
            db.add(mine)
            await db.commit()
            mine_id = mine.id
        while_mine = (await client.get(f"{DEALS}/501")).json()

    assert (page["review"]["id"], page["review"]["status"]) == (ready["id"], "ready")
    assert opened.status_code == 200 and opened.json()["id"] == ready["id"]  # free, at once
    assert (later["review"]["id"], later["review"]["status"]) == (str(background_id), "ready")
    assert (while_mine["review"]["id"], while_mine["review"]["status"]) == (
        str(mine_id),
        "reviewing",
    )
    assert asked(reviews_on) == 1


async def test_a_viewer_still_never_starts_one_with_anyway(
    world: World, reviews_on: FakeClaude
) -> None:
    async with world.factory() as db:
        await northwind(db)
        await an_open_stage(db)
    async with signed_in(world, "vic", owner=None, role="viewer", features=TICK) as (client, _):
        answer = await client.post(f"{DEALS}/501/review", json={"again": True, "anyway": True})
    assert answer.status_code == 403
    assert answer.json()["code"] == "viewer_read_only"
    assert asked(reviews_on) == 0


# --- A logged call starts one background review ---------------------------------------------------


@pytest.fixture
def told() -> list[tuple[str, uuid.UUID]]:
    return []


@pytest.fixture
def sender(world: World, told: list[tuple[str, uuid.UUID]]) -> NoteSender:
    """The backend's call note sender with a fake writer, telling `told` each changed company and
    the note that changed it."""
    world.app.dependency_overrides[settings_dependency] = lambda: notes_settings(
        hubspot_write_enabled=True
    )
    world.app.state.hubspot_provider = lambda: FAKE_HUBSPOT
    fake = FakeWriter()
    world.app.state.fake_writer = fake
    made = NoteSender(
        sessions=world.factory,
        hubspot=a_hubspot,
        writer=fake.writer(),
        clock=lambda: world.clock.now,
        changed=lambda company, note: told.append((company, note)),
    )
    world.app.state.note_sender = made
    return made


async def test_a_landed_call_tells_its_company_and_a_refused_one_doesnt(
    world: World, sender: NoteSender, told: list[tuple[str, uuid.UUID]]
) -> None:
    await a_company(world)
    fake: FakeWriter = world.app.state.fake_writer
    async with signed_in_as(world, "mia", ["companies"]) as client:
        landed, refused = await log_call(client), await log_call(client)
        fake.refuse_call.add(uuid.UUID(refused["id"]))
        await confirm(client, landed, refused)
        await sender.wait()
    assert fake.written == [f"call_note:{landed['id']}", f"call_note:{refused['id']}"]
    # Once, for the call that landed: Sample Logistics Pty Ltd, and the note's own id.
    assert told == [("201", uuid.UUID(landed["id"]))]


async def test_a_send_that_a_person_settles_tells_its_company_once(
    world: World, sender: NoteSender, told: list[tuple[str, uuid.UUID]]
) -> None:
    """HubSpot didn't answer, and the person says whether it's there (PLAN-V41 T3-9)."""
    await a_company(world)
    fake: FakeWriter = world.app.state.fake_writer
    async with signed_in_as(world, "mia", ["companies"]) as client:
        there, missing = await log_call(client), await log_call(client)
        fake.unsure_call.update(uuid.UUID(note["id"]) for note in (there, missing))
        await confirm(client, there, missing)
        await sender.wait()
        assert told == []
        answers = [
            await client.post(f"{NOTES}/{note['id']}/resolve", json={"step": "call", "landed": is_})
            for note, is_ in ((there, True), (there, True), (missing, False))
        ]
    assert [answer.status_code for answer in answers] == [200, 409, 200]
    assert told == [("201", uuid.UUID(there["id"]))]


def an_app(sessions: async_sessionmaker[AsyncSession], fake: FakeClaude) -> FastAPI:
    """What the made-again work uses of the app: the database and the Deals tab's runner."""
    app = FastAPI()
    app.state.session_factory = sessions
    app.state.deal_review_runner = ReviewRunner(sessions=sessions, claude=lambda: fake)
    return app


async def reviews_switched_on(session: AsyncSession, **more: Any) -> None:
    """The saved settings the background work reads (Admin, Settings)."""
    session.add(Setting(key="deal_review_enabled", value=True))
    for key, value in more.items():
        session.add(Setting(key=key, value=value))
    await session.commit()


async def a_call_logged_since(session: AsyncSession, hubspot_id: str = "303") -> None:
    """What a landed call leaves in our copy: core's writer saves it at once."""
    session.add(
        HubSpotCall(
            hubspot_id=hubspot_id,
            hubspot_company_id="101",
            called_at=datetime.now(UTC) - timedelta(minutes=2),
            outcome="Connected",
            note="They chose a date for the move.",
        )
    )
    await session.commit()


async def changed_now(app: FastAPI, **which: str) -> int:
    """`deals_changed`, waited for to the end, with the reviews it started."""
    task = deals_changed(app, **which)
    assert task is not None
    started = await task
    await app.state.deal_review_runner.wait()
    return started


async def all_reviews(session: AsyncSession) -> list[DealReview]:
    session.expire_all()
    return list(await session.scalars(select(DealReview).order_by(DealReview.created_at)))


async def test_a_logged_call_starts_one_background_review_within_the_cap(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    await an_open_stage(session)
    await reviews_switched_on(session)
    fake = FakeClaude()
    first = await review(session_factory, fake)  # Jo's review, this morning
    app = an_app(session_factory, fake)

    # Nothing changed yet: no request.
    assert await changed_now(app, company_id="101") == 0
    assert asked(fake) == 1

    await a_call_logged_since(session)
    assert await changed_now(app, company_id="101") == 1

    rows = await all_reviews(session)
    assert len(rows) == 2 and rows[0].id == first.id
    again = rows[1]
    assert (again.status, again.made_by, again.report_used) == ("ready", None, False)
    assert fingerprint_of(again) == mark(await pack_at(session, datetime.now(UTC)))
    assert asked(fake) == 2
    # It counts toward the morning's cap, apart from the people's (the search log's note).
    notes = (await session.scalars(select(SearchLog.note).where(SearchLog.step == STEP))).all()
    assert notes == [None, AHEAD_NOTE]

    # Told again with nothing new since: nothing more.
    assert await changed_now(app, company_id="101") == 0
    assert asked(fake) == 2

    # With the morning's cap spent, another call starts nothing.
    session.add(
        SearchLog(
            app="companies",
            step=STEP,
            model="claude-sonnet-5-5",
            cost_usd=ON.deal_reviews_ahead_cap_usd,
            answer_ok=True,
            note=AHEAD_NOTE,
        )
    )
    await session.commit()
    await a_call_logged_since(session, "304")
    assert await changed_now(app, company_id="101") == 0
    assert asked(fake) == 2


async def test_two_quick_changes_never_make_two_reviews_of_the_same_facts(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    await an_open_stage(session)
    await reviews_switched_on(session)
    fake = FakeClaude()
    await review(session_factory, fake)
    app = an_app(session_factory, fake)
    await a_call_logged_since(session)

    # Two notes of one batch land a moment apart, for the same company.
    first, second = deals_changed(app, company_id="101"), deals_changed(app, company_id="101")
    assert first is not None and second is not None
    started = await asyncio.gather(first, second)
    await app.state.deal_review_runner.wait()

    assert sorted(started) == [0, 1]
    assert asked(fake) == 2  # one made again: the second waited for it, then saw nothing new


async def test_fill_in_hubspot_and_a_deal_without_a_recent_review(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    await an_open_stage(session)
    await reviews_switched_on(session)
    fake = FakeClaude()
    app = an_app(session_factory, fake)

    # No review in the last 7 days: none is made (the morning job or the page makes it).
    await a_call_logged_since(session)
    assert await changed_now(app, deal_id="501") == 0
    assert asked(fake) == 0

    # A field Fill in HubSpot wrote to our copy: the review is made again.
    await review(session_factory, fake)
    await session.execute(
        update(HubSpotDeal).where(HubSpotDeal.hubspot_deal_id == "501").values(amount_aud=900)
    )
    await session.commit()
    assert await changed_now(app, deal_id="501") == 1
    assert asked(fake) == 2

    # Reviews switched off: nothing.
    await session.execute(update(Setting).values(value=False))
    await session.commit()
    await session.execute(
        update(HubSpotDeal).where(HubSpotDeal.hubspot_deal_id == "501").values(amount_aud=950)
    )
    await session.commit()
    assert await changed_now(app, deal_id="501") == 0
    assert asked(fake) == 2


async def test_stopping_the_backend_starts_no_more(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    app = an_app(session_factory, FakeClaude())
    await ahead.stop_reviews_ahead(app)  # nothing running: nothing to stop
    await ahead.stop_reviews_ahead(an_app(session_factory, FakeClaude()))
    ahead._state(app)["stopping"] = True
    assert deals_changed(app, company_id="101") is None
    assert deals_changed(an_app(session_factory, FakeClaude())) is None  # neither given


# --- The morning job -----------------------------------------------------------------------------


async def test_the_morning_job_skips_an_unchanged_deal_whose_review_is_under_7_days_old(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    await northwind(session)
    await an_open_stage(session)
    fake = FakeClaude()
    made = await review(session_factory, fake)
    # HubSpot touched the deal since (its "Last modified date"), in a field the review doesn't
    # read: by the old rule it was stale; by its fingerprint nothing changed.
    await session.execute(
        update(HubSpotDeal)
        .where(HubSpotDeal.hubspot_deal_id == "501")
        .values(hubspot_updated_at=datetime.now(UTC))
    )
    await session.execute(
        update(DealReview)
        .where(DealReview.id == made.id)
        .values(created_at=datetime.now(UTC) - timedelta(days=2))
    )
    await session.commit()
    app = an_app(session_factory, fake)

    morning = await review_ahead(app, ON)
    assert (morning.reviewed, morning.unchanged, morning.skipped) == (0, 1, 0)
    assert asked(fake) == 1  # free

    # A call logged since: the morning job makes it again.
    await a_call_logged_since(session)
    morning = await review_ahead(app, ON)
    assert (morning.reviewed, morning.unchanged) == (1, 0)
    assert asked(fake) == 2

    # Unchanged, but older than the 7 days a review is reused: made again.
    await session.execute(
        update(DealReview).values(created_at=datetime.now(UTC) - timedelta(days=8))
    )
    await session.commit()
    assert (
        await ahead.due(
            session,
            "501",
            since=ahead.stale_before(ON, datetime.now(UTC)),
            settings=ON,
            now=datetime.now(UTC),
        )
        == "due"
    )
    morning = await review_ahead(app, ON)
    assert (morning.reviewed, morning.unchanged) == (1, 0)
    assert asked(fake) == 3
