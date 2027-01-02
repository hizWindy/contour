"""The demo's reset, on a database (PLAN-V39 T2-3, choice 12).

On the test database, which stands in for `contour_demo`, behind the block on outside hosts with
a recorder under it. What these show:

- "Reset now" puts every sample back with today's dates, and keeps people, passwords, sessions
  and the Settings page's choices;
- it stops a run that is going, and the run engine works again afterwards;
- only the Platform admin may press it, and it isn't there for an app the demo didn't wire;
- a second reset at the same time waits for the first, and other pages are told to wait;
- a reset that hangs is stopped at its time limit, and so is a start that hangs after it: the
  gate opens, and it fails like any other (PLAN-V39 T4-3);
- a sample person's username held by a person made by hand never stops a reset, and that
  person's account is never touched;
- the wipe empties every table it lists and no other, and only on the demo's own database;
- a start resets stale samples: filled before the latest 3:00 am in Melbourne, filled with no
  Platform admin where one exists now, or left half filled.

The rules with no database are in `test_reset_rules.py`.

Integration: the test database and the memory model.
"""

import asyncio
import logging
import uuid
from collections.abc import Callable
from datetime import date, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import delete, func, select, text, update

from apps.calendar.tables import Connection
from apps.finance.tables import Claim
from apps.ops.tables import Job
from core.auth.models import User
from core.demo import DemoRefused
from core.prefs.models import Setting, UserPref
from core.prefs.service import effective_settings
from core.runs.models import Run
from demo import block, guard, reset, samples
from tests.core.runs_fakes import wait_until, wait_until_idle
from tests.demo.conftest import (
    ADMIN_EMAIL,
    API,
    NOW,
    Factory,
    Site,
    add_admin,
    open_browser,
    open_site,
    sign_in,
)
from tests.demo.network import Recorder
from tests.e2e import samples as shared

pytestmark = pytest.mark.integration

WEEK = timedelta(days=7)
TODAY = reset.today_of(NOW)
# The same time of day a week earlier, on Melbourne's clock (so the day is a week earlier too).
A_WEEK_AGO = NOW.astimezone(reset.ZONE) - WEEK
EVERY_GROUP = len(shared.STEPS)
# One column for each kind of sample whose dates are counted from the day, like "today + 3".
DAY_COLUMNS = (
    ("companies.research_reports", "created_at"),
    ("core.coresignal_changes", "received_at"),  # growth
    ("ops.variations", "sent_on"),
    ("calendar.bookings", "starts_at"),
    ("finance.claims", "spent_on"),
    ("finance.statements", "loaded_at"),  # card coding
    ("companies.call_picks", "day"),  # the AI helpers
    ("companies.weekly_reports", "week_start"),
    ("dashboards.notes", "finished_at"),  # Reporting's helpers
    ("strategy_meeting.actions", "due_on"),
    ("core.hubspot_calls", "called_at"),  # the made-up companies
    ("core.hubspot_meetings", "starts_at"),
)


def quoted(name: str) -> str:
    return '"{}"."{}"'.format(*name.split(".", 1))


async def every_table(factory: Factory) -> set[str]:
    """Every table in the database, like `core.users`."""
    async with factory() as db:
        rows = await db.execute(
            text(
                "SELECT table_schema, table_name FROM information_schema.tables "
                "WHERE table_type = 'BASE TABLE' "
                "AND table_schema NOT IN ('pg_catalog', 'information_schema')"
            )
        )
        return {f"{schema}.{table}" for schema, table in rows}


async def row_counts(factory: Factory, tables: Any) -> dict[str, int]:
    async with factory() as db:
        return {
            name: int(await db.scalar(text(f"SELECT count(*) FROM {quoted(name)}")) or 0)
            for name in sorted(tables)
        }


async def latest_days(factory: Factory) -> dict[str, date]:
    """The latest day in each of `DAY_COLUMNS`, on Melbourne's calendar."""
    found: dict[str, date] = {}
    async with factory() as db:
        for table, column in DAY_COLUMNS:
            latest = await db.scalar(text(f'SELECT max("{column}") FROM {quoted(table)}'))
            assert latest is not None, f"{table} has no sample"
            is_moment = isinstance(latest, datetime)
            found[f"{table}.{column}"] = reset.today_of(latest) if is_moment else latest
    return found


async def people(factory: Factory, *emails: str) -> list[tuple[Any, ...]]:
    async with factory() as db:
        rows = await db.scalars(select(User).where(User.email.in_(emails)).order_by(User.email))
        return [
            (
                person.id,
                person.email,
                person.username,
                person.name,
                person.role,
                person.password_hash,
                person.active,
                tuple(person.apps),
                person.created_at,
            )
            for person in rows
        ]


async def setting(factory: Factory, key: str) -> Any:
    async with factory() as db:
        return await db.scalar(select(Setting.value).where(Setting.key == key))


async def start_a_run(site: Site) -> str:
    options = await site.get("/lead-finder/run-options")
    defaults = options["defaults"]
    params = {key: defaults[key] for key in ("cities", "triggers", "since_days", "area")}
    params["target_companies"] = options["target_companies"]["default"]
    run = await site.post(
        "/runs",
        json={"app": "lead_finder", "mode": "discovery", "params": params},
        headers={"Idempotency-Key": str(uuid.uuid4())},
    )
    return str(run["id"])


# --- Every table is placed -----------------------------------------------------------------------


async def test_every_table_in_the_database_is_either_wiped_or_kept(demo_database: Factory) -> None:
    """As the fast test checks the models: here, the database itself, with the tables the
    migrations and the run engine make."""
    found = await every_table(demo_database)
    run_steps = {name for name in found if name.startswith(f"{reset.RUN_STEPS_SCHEMA}.")}
    not_placed = found - run_steps - set(reset.WIPED) - set(reset.KEPT)
    assert not_placed == set(), f"place these in demo/reset.py, WIPED or KEPT: {not_placed}"
    assert (set(reset.WIPED) | set(reset.KEPT)) - found == set()  # each one listed is a table


# --- "Reset now" ---------------------------------------------------------------------------------


async def test_reset_now_puts_every_sample_back_with_todays_dates_and_keeps_people(
    demo_database: Factory, recorder: Recorder
) -> None:
    async with open_site(demo_database, today=TODAY - WEEK, now=A_WEEK_AGO) as demo:
        resetter: reset.Resetter = demo.app.state.demo_resetter
        resetter.clock = lambda: NOW
        wiped_before = await row_counts(demo_database, reset.WIPED)
        days_before = await latest_days(demo_database)
        hubspot_before = demo.app.state.hubspot_provider()
        claude_before = demo.app.state.claude_provider()
        engine_before = demo.app.state.run_manager

        # People, and what they chose: a second person, a switch, a choice of their own, a
        # project hidden in Settings → Demo, and a row of the demo's own that isn't a setting.
        await add_admin(demo_database, "jo.visitor@example.com", "Jo Visitor", role="staff")
        # Call prep starts on in the demo, so the person's own choice here is off.
        chosen = {"prep_enabled": False, "demo_show_ops": False}
        await demo.ok("PATCH", "/settings", json={"values": chosen})
        assert (await demo.browser.get(f"{API}/ops/jobs")).status_code == 404
        async with demo_database() as db:
            assert demo.admin is not None
            db.add(UserPref(user_id=demo.admin.id, key="dashboards.star", value="bd"))
            db.add(Setting(key="demo_show_band", value=True))
            await db.commit()
        kept_people = await people(demo_database, ADMIN_EMAIL, "jo.visitor@example.com")
        assert len(kept_people) == 2

        # What people did since the fill: some samples are gone, and one is changed.
        async with demo_database() as db:
            await db.execute(delete(Claim))
            await db.execute(update(Job).values(client_name="Changed by a visitor"))
            await db.commit()
        hubspot_before.companies.clear()  # and the stand-in for HubSpot was changed too

        answer = await demo.post("/demo/reset")

        assert answer == {
            "finished_at": NOW.isoformat().replace("+00:00", "Z"),
            "sample_groups": EVERY_GROUP,
        }
        assert EVERY_GROUP == 15

        # Every sample is back: each table holds what the first fill gave it.
        assert await row_counts(demo_database, reset.WIPED) == wiped_before
        async with demo_database() as db:
            changed = select(func.count()).select_from(Job).where(Job.client_name.like("Chan%"))
            assert await db.scalar(changed) == 0
        # With today's dates: each day counted from the day moved a week on.
        days_after = await latest_days(demo_database)
        assert {name: days_after[name] - day for name, day in days_before.items()} == dict.fromkeys(
            days_before, WEEK
        )
        stand = await setting(demo_database, samples.SAMPLES_KEY)
        assert stand == {
            "state": "filled",
            "filled_at": NOW.isoformat(),
            "admin": True,
            "groups": EVERY_GROUP,
        }

        # People stay, with their passwords, and so do their sessions and their choices.
        assert await people(demo_database, ADMIN_EMAIL, "jo.visitor@example.com") == kept_people
        assert (await demo.browser.get(f"{API}/auth/me")).status_code == 200  # still signed in
        async with open_browser(demo.app) as jo:
            await sign_in(jo, "jo.visitor@example.com")  # the same password
        assert await setting(demo_database, "prep_enabled") is False
        assert await setting(demo_database, "demo_show_band") is True
        # A project switched off stays off (choice 10), with its samples put back behind it.
        assert await setting(demo_database, "demo_show_ops") is False
        assert demo.app.state.demo_hidden == frozenset({"ops"})
        assert (await demo.get("/auth/me"))["hidden_projects"] == ["ops"]
        assert (await demo.browser.get(f"{API}/ops/jobs")).status_code == 404
        async with demo_database() as db:
            assert (await db.scalar(select(func.count()).select_from(Job)) or 0) > 0
        assert (await setting(demo_database, guard.MARK_KEY))["site"] == "demo"
        async with demo_database() as db:
            assert await db.scalar(select(UserPref.value).where(UserPref.key == "dashboards.star"))
            # The Platform admin is still Pat in the made-up HubSpot, with their own samples.
            me = await db.get(User, demo.admin.id)
            assert me is not None and me.hubspot_owner_id == shared.DEMO_OWNER
            assert (await db.scalar(select(func.count()).where(Claim.person_id == me.id)) or 0) > 0

        # The stand-ins are new, made for today, and the app's work started again.
        hubspot_after = demo.app.state.hubspot_provider()
        assert hubspot_after is not hubspot_before and len(hubspot_after.companies) > 40
        assert demo.app.state.claude_provider() is not claude_before
        assert demo.app.state.run_manager is not engine_before
        assert demo.app.state.scheduler is not None
        assert resetter.gate.closed is False
        assert (await demo.get("/runs"))["total"] >= 0

    # No call left this computer, before, during or after.
    assert block.refusals() == []
    assert recorder.left == []


async def test_a_reset_stops_a_run_that_is_going_and_runs_work_afterwards(
    demo_site: Site,
) -> None:
    demo_site.app.state.claude_provider().delay_seconds = 5.0  # slow enough to be still going
    going = await start_a_run(demo_site)
    engine = demo_site.app.state.run_manager

    async def is_going() -> bool:
        return going in {str(run_id) for run_id in engine.active_run_ids}

    await wait_until(is_going, 30)

    await demo_site.post("/demo/reset")

    assert not engine.active_run_ids  # the old engine stopped its run
    async with demo_site.sessions() as db:
        assert await db.scalar(select(Run.id).where(Run.id == uuid.UUID(going))) is None
    missing = await demo_site.browser.get(f"{API}/runs/{going}")
    assert missing.status_code == 404

    # A new run, on the new engine, goes from start to finish.
    fresh = await start_a_run(demo_site)
    await wait_until_idle(demo_site.app.state.run_manager, timeout=180)
    finished = await demo_site.get(f"/runs/{fresh}")
    assert finished["status"] == "done", finished
    assert block.refusals() == []


async def test_only_the_platform_admin_may_reset(demo_site: Site) -> None:
    before = await setting(demo_site.sessions, samples.SAMPLES_KEY)
    await add_admin(demo_site.sessions, "alex.admin@example.com", "Alex Admin", role="admin")
    await add_admin(demo_site.sessions, "sam.staff@example.com", "Sam Staff", role="staff")
    for login in ("alex.admin@example.com", "sam.staff@example.com"):
        async with open_browser(demo_site.app) as browser:
            await sign_in(browser, login)
            refused = await browser.post(f"{API}/demo/reset")
            assert refused.status_code == 403, login
            assert refused.json()["code"] == "platform_admin_only"

    async with open_browser(demo_site.app) as nobody:  # live's rules for any route: a session
        unsigned = await nobody.post(f"{API}/demo/reset")
        assert (unsigned.status_code, unsigned.json()["code"]) == (401, "auth_required")
    # And the site's own origin, as for any POST.
    elsewhere = await demo_site.browser.post(
        f"{API}/demo/reset", headers={"Origin": "https://elsewhere.example.com"}
    )
    assert elsewhere.status_code == 403

    assert await setting(demo_site.sessions, samples.SAMPLES_KEY) == before  # nothing was reset


async def test_the_route_isnt_there_for_an_app_the_demo_didnt_wire(demo_site: Site) -> None:
    del demo_site.app.state.demo_reset

    answer = await demo_site.browser.post(f"{API}/demo/reset")
    unknown = await demo_site.browser.post(f"{API}/demo/no-such-route")

    assert answer.status_code == unknown.status_code == 404
    same = ("type", "title", "status", "detail", "code")
    assert {key: answer.json().get(key) for key in same} == {
        key: unknown.json().get(key) for key in same
    }


async def test_a_second_reset_waits_for_the_first_and_other_pages_are_told_to_wait(
    demo_site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    real = reset.wipe_and_fill
    started, go = asyncio.Event(), asyncio.Event()
    wipes = 0

    async def held(sessions: Factory, *, now: datetime) -> samples.Filled:
        nonlocal wipes
        wipes += 1
        started.set()
        await go.wait()
        return await real(sessions, now=now)

    monkeypatch.setattr(reset, "wipe_and_fill", held)
    first = asyncio.create_task(demo_site.browser.post(f"{API}/demo/reset"))
    await asyncio.wait_for(started.wait(), 60)
    second = asyncio.create_task(demo_site.browser.post(f"{API}/demo/reset"))

    # While it runs: another page is told to wait, in plain words, and the up check answers.
    waiting = await demo_site.browser.get(f"{API}/runs")
    assert waiting.status_code == 503
    assert waiting.headers["content-type"].startswith("application/problem+json")
    assert waiting.headers["retry-after"] == "10"
    assert waiting.json()["code"] == "demo_resetting"
    signing_in = await demo_site.browser.post(
        f"{API}/auth/login", json={"login": ADMIN_EMAIL, "password": "not this one"}
    )
    assert signing_in.status_code == 503
    assert (await demo_site.browser.get(f"{API}/health")).status_code == 200
    await asyncio.sleep(0.3)
    assert not second.done()

    go.set()
    one, two = await asyncio.gather(first, second)
    assert (one.status_code, two.status_code) == (200, 200)
    assert one.json() == two.json()  # the second got the first's result
    assert wipes == 1  # and nothing was wiped twice
    assert (await demo_site.browser.get(f"{API}/runs")).status_code == 200  # open again


async def test_a_reset_that_fails_says_so_and_leaves_the_site_up(
    demo_site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    real = reset.wipe_and_fill
    before = await row_counts(demo_site.sessions, reset.WIPED)

    async def broken(sessions: Factory, *, now: datetime) -> samples.Filled:
        raise RuntimeError("the database went away at engine/.env")  # never shown to a person

    monkeypatch.setattr(reset, "wipe_and_fill", broken)
    failed = await demo_site.browser.post(f"{API}/demo/reset")

    assert failed.status_code == 503
    body = failed.json()
    assert body["code"] == "demo_reset_failed"
    assert "engine" not in failed.text and "database" not in failed.text
    assert "Reset now again" in body["detail"]
    # The site is up, with the samples it had, and its work started again.
    assert demo_site.app.state.demo_resetter.gate.closed is False
    assert (await demo_site.browser.get(f"{API}/runs")).status_code == 200
    assert demo_site.app.state.run_manager is not None
    assert await row_counts(demo_site.sessions, reset.WIPED) == before

    # Pressed again, it works.
    monkeypatch.setattr(reset, "wipe_and_fill", real)
    assert (await demo_site.post("/demo/reset"))["sample_groups"] == EVERY_GROUP
    assert await row_counts(demo_site.sessions, reset.WIPED) == before


async def test_a_reset_keeps_the_settings_the_samples_saved_as_a_person_left_them(
    demo_site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    """PLAN-V39 T4-3. The first fill saves three settings the Settings page shows: the BD
    team's name and two Strategy meeting AI switches. "Reset now" says the Settings page's
    choices stay, so a reset saves none of them again: not one a person changed, and not one a
    person put back to its default, which leaves no row behind."""
    team, question, news = shared.SAMPLE_SETTINGS

    async def saved() -> dict[str, Any]:
        return {key: await setting(demo_site.sessions, key) for key in shared.SAMPLE_SETTINGS}

    async def in_use() -> tuple[str | None, bool, bool]:
        async with demo_site.sessions() as db:
            now = await effective_settings(db)
        return (now.bd_team_name, now.ai_strategy_question_enabled, now.ai_strategy_news_enabled)

    first = {team: shared.DASH_TEAM, question: True, news: True}
    assert await saved() == first  # the first fill saved them
    await demo_site.post("/demo/reset")
    assert await saved() == first  # untouched, a reset leaves them

    # A person renames the team, and switches one helper off: its default, so no row is left.
    await demo_site.ok(
        "PATCH", "/settings", json={"values": {team: "Sample Sales", question: False}}
    )
    chosen = {team: "Sample Sales", question: None, news: True}
    assert await saved() == chosen

    await demo_site.post("/demo/reset")
    assert await saved() == chosen
    assert await in_use() == ("Sample Sales", False, True)

    # A reset that stops half way, then one that works: the row still says a fill saved them.
    real = samples.add_all

    async def broken(*args: Any, **more: Any) -> samples.Filled:
        raise RuntimeError("stopped half way")

    monkeypatch.setattr(samples, "add_all", broken)
    failed = await demo_site.browser.post(f"{API}/demo/reset")
    assert (failed.status_code, failed.json()["code"]) == (503, "demo_reset_failed")
    row = await setting(demo_site.sessions, samples.SAMPLES_KEY)
    assert (row["state"], row["settings"]) == ("filling", True)
    monkeypatch.setattr(samples, "add_all", real)
    assert (await demo_site.post("/demo/reset"))["sample_groups"] == EVERY_GROUP
    assert await saved() == chosen
    assert await in_use() == ("Sample Sales", False, True)


HANG_LIMIT = 6.0  # the reset's limit in the two tests below: the stop before the fill fits well


async def test_a_reset_that_hangs_is_stopped_at_its_limit_and_the_gate_opens(
    demo_site: Site, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """PLAN-V39 T4-3: a fill that never ends must not keep the site closed for good."""
    real = reset.wipe_and_fill
    before = await row_counts(demo_site.sessions, reset.WIPED)
    reached = asyncio.Event()

    async def stuck(sessions: Factory, *, now: datetime) -> samples.Filled:
        reached.set()
        await asyncio.Event().wait()  # for ever
        raise AssertionError("a fill that hangs never ends")

    monkeypatch.setattr(reset, "wipe_and_fill", stuck)
    monkeypatch.setattr(reset, "RESET_LIMIT_SECONDS", HANG_LIMIT)
    with caplog.at_level(logging.ERROR):
        pressed = asyncio.create_task(demo_site.browser.post(f"{API}/demo/reset"))
        await asyncio.wait_for(reached.wait(), 60)
        assert (await demo_site.browser.get(f"{API}/runs")).status_code == 503  # closed
        failed = await asyncio.wait_for(pressed, HANG_LIMIT + 60)

    assert (failed.status_code, failed.json()["code"]) == (503, "demo_reset_failed")
    assert "Reset now again" in failed.json()["detail"]
    said = [record for record in caplog.records if record.message == "demo_reset_timed_out"]
    assert [(vars(record)["seconds"], vars(record)["step"]) for record in said] == [
        (HANG_LIMIT, "the wipe and the fill")
    ]
    assert "demo_reset_failed" in [record.message for record in caplog.records]  # the route's
    # The gate is open, the work started again, and the samples are as they were.
    assert demo_site.app.state.demo_resetter.gate.closed is False
    assert (await demo_site.browser.get(f"{API}/runs")).status_code == 200
    assert demo_site.app.state.run_manager is not None
    assert await row_counts(demo_site.sessions, reset.WIPED) == before

    # Pressed again, it works.
    monkeypatch.setattr(reset, "wipe_and_fill", real)
    monkeypatch.setattr(reset, "RESET_LIMIT_SECONDS", 90.0)
    assert (await demo_site.post("/demo/reset"))["sample_groups"] == EVERY_GROUP
    assert await row_counts(demo_site.sessions, reset.WIPED) == before


async def test_a_start_that_hangs_after_a_reset_still_opens_the_gate(
    demo_site: Site, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    from core.api import app as core_app

    real = core_app.start_work
    before = await row_counts(demo_site.sessions, reset.WIPED)

    async def stuck(app: Any) -> None:
        await asyncio.Event().wait()  # for ever

    monkeypatch.setattr(core_app, "start_work", stuck)
    monkeypatch.setattr(reset, "RESTART_LIMIT_SECONDS", 0.5)
    with caplog.at_level(logging.ERROR):
        failed = await demo_site.browser.post(f"{API}/demo/reset")

    assert (failed.status_code, failed.json()["code"]) == (503, "demo_reset_failed")
    assert "demo_restart_timed_out" in [record.message for record in caplog.records]
    assert demo_site.app.state.demo_resetter.gate.closed is False
    # The samples went in: only the work didn't start (the scheduler makes its rows when it
    # does). The site answers, and says so plainly.
    after = await row_counts(demo_site.sessions, reset.WIPED)
    assert {**after, "core.schedules": before["core.schedules"]} == before
    assert after["core.schedules"] == 0
    assert (await setting(demo_site.sessions, samples.SAMPLES_KEY))["state"] == "filled"
    assert (await demo_site.browser.get(f"{API}/auth/me")).status_code == 200
    not_ready = await demo_site.browser.get(f"{API}/runs")
    assert (not_ready.status_code, not_ready.json()["code"]) == (503, "runs_not_ready")

    # Pressed again, the work is stopped and started, and all of it is back.
    monkeypatch.setattr(core_app, "start_work", real)
    assert (await demo_site.post("/demo/reset"))["sample_groups"] == EVERY_GROUP
    assert (await demo_site.browser.get(f"{API}/runs")).status_code == 200
    assert await row_counts(demo_site.sessions, reset.WIPED) == before


async def test_a_sample_persons_username_held_by_someone_else_never_stops_a_reset(
    demo_site: Site,
) -> None:
    """PLAN-V39 T4-3. A username can be changed on the People tab, so a person made by hand can
    come to hold a sample person's. The fill made the sample person with that fixed username,
    failed on it after the wipe, and so did every reset after. Now the sample takes the next
    free one, and the other person's account is never touched."""
    jo_email, jo_username, _ = shared.DASH_REP
    pat_email, pat_username, _ = shared.CLAIMS_APPROVER
    ids = {person["email"]: person["id"] for person in await demo_site.get("/people")}
    # On the People tab: the sample people get other usernames, which frees their own.
    for email, renamed in ((jo_email, "jo.renamed"), (pat_email, "pat.renamed")):
        await demo_site.ok("PATCH", f"/people/{ids[email]}", json={"username": renamed})
    # A person made by hand takes Jo's, and the Platform admin takes Pat's.
    await add_admin(
        demo_site.sessions, email="josample@example.com", name="Jo Byhand", role="staff"
    )
    await demo_site.ok("PATCH", f"/people/{ids[ADMIN_EMAIL]}", json={"username": pat_username})
    by_hand = await people(demo_site.sessions, "josample@example.com", ADMIN_EMAIL)
    assert [person[2] for person in by_hand] == [pat_username, jo_username]
    samples_before = await row_counts(demo_site.sessions, reset.WIPED)

    for _ in range(2):  # and the reset after it, when the sample holds its second name
        assert (await demo_site.post("/demo/reset"))["sample_groups"] == EVERY_GROUP
        # Their accounts are exactly as they were: the same rows, logins and passwords.
        assert await people(demo_site.sessions, "josample@example.com", ADMIN_EMAIL) == by_hand
        again = {
            person[1]: (person[2], person[0])
            for person in await people(demo_site.sessions, jo_email, pat_email)
        }
        # The sample people are back, made again, each with the next free username.
        assert again[jo_email][0] == f"{jo_username}2"
        assert again[pat_email][0] == f"{pat_username}2"
        assert str(again[jo_email][1]) != ids[jo_email]
        assert await row_counts(demo_site.sessions, reset.WIPED) == samples_before

    # The person made by hand still signs in with the name they took.
    async with open_browser(demo_site.app) as other:
        await sign_in(other, jo_username)
        assert (await other.get(f"{API}/auth/me")).json()["user"]["email"] == "josample@example.com"
    async with demo_site.sessions() as db:  # and the admin's username stops no start either
        assert await samples.demo_admin(db) == ADMIN_EMAIL


async def test_a_reset_checks_the_demos_mark_before_it_stops_anything(demo_site: Site) -> None:
    engine = demo_site.app.state.run_manager
    before = await row_counts(demo_site.sessions, reset.WIPED)
    async with demo_site.sessions() as db:
        mark = await db.scalar(select(Setting.value).where(Setting.key == guard.MARK_KEY))
        await db.execute(delete(Setting).where(Setting.key == guard.MARK_KEY))
        await db.commit()

    refused = await demo_site.browser.post(f"{API}/demo/reset")

    assert (refused.status_code, refused.json()["code"]) == (503, "demo_reset_failed")
    assert demo_site.app.state.run_manager is engine  # nothing was stopped
    assert demo_site.app.state.demo_resetter.gate.closed is False
    assert await row_counts(demo_site.sessions, reset.WIPED) == before
    assert (await setting(demo_site.sessions, samples.SAMPLES_KEY))["state"] == "filled"
    async with demo_site.sessions() as db:
        db.add(Setting(key=guard.MARK_KEY, value=mark))
        await db.commit()


async def test_filled_is_written_last_so_a_reset_that_stops_is_done_again(
    demo_site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The stand-ins are made new before the row says "filled". If that step breaks, the row
    still says "filling", and the next reset or start does it all again."""
    from demo import app as demo_app

    real = demo_app.wire

    def broken(app: Any, today: date) -> None:
        raise RuntimeError("no stand-ins today")

    monkeypatch.setattr(demo_app, "wire", broken)
    failed = await demo_site.browser.post(f"{API}/demo/reset")
    assert (failed.status_code, failed.json()["code"]) == (503, "demo_reset_failed")
    assert (await setting(demo_site.sessions, samples.SAMPLES_KEY))["state"] == "filling"
    async with demo_site.sessions() as db:
        assert await reset.why_reset(db, NOW) == reset.HALF_FILLED  # a start would reset

    monkeypatch.setattr(demo_app, "wire", real)
    assert (await demo_site.post("/demo/reset"))["sample_groups"] == EVERY_GROUP
    assert (await setting(demo_site.sessions, samples.SAMPLES_KEY))["state"] == "filled"


# --- The wipe ------------------------------------------------------------------------------------


async def test_the_wipe_empties_what_it_lists_and_only_on_the_demos_own_database(
    demo_database: Factory, server_env: Callable[..., None]
) -> None:
    await add_admin(demo_database)
    await samples.fill_once(demo_database, today=TODAY, now=NOW)
    wiped_before = await row_counts(demo_database, reset.WIPED)
    kept_before = await row_counts(demo_database, reset.KEPT)
    assert sum(1 for count in wiped_before.values() if count) > 40  # the samples reach wide

    # Not the demo: nothing is deleted.
    server_env(DEMO_MODE="false")
    async with demo_database() as db:
        with pytest.raises(DemoRefused, match="DEMO_MODE is off"):
            await reset.wipe(db)
    server_env(DEMO_MODE="true")
    # The demo's name, but the mark is gone: nothing is deleted.
    async with demo_database() as db:
        mark = await db.scalar(select(Setting.value).where(Setting.key == guard.MARK_KEY))
        await db.execute(delete(Setting).where(Setting.key == guard.MARK_KEY))
        await db.commit()
        with pytest.raises(DemoRefused, match="no demo mark"):
            await reset.wipe(db)
        await db.rollback()
        db.add(Setting(key=guard.MARK_KEY, value=mark))
        await db.commit()
    assert await row_counts(demo_database, reset.WIPED) == wiped_before

    async with demo_database() as db:
        emptied = await reset.wipe(db)
        run_steps = await reset.run_step_tables(db)
        await db.commit()

    assert emptied == len(reset.WIPED) + len(run_steps)
    assert set((await row_counts(demo_database, [*reset.WIPED, *run_steps])).values()) == {0}
    # People, sessions, settings and the rest of the kept list: untouched. (The two sample
    # people are people too: the fill that follows a wipe deletes and remakes them.)
    assert await row_counts(demo_database, reset.KEPT) == kept_before
    assert reset.RUN_STEPS_KEPT not in {name.split(".")[1] for name in run_steps}


# --- At a start ----------------------------------------------------------------------------------


async def stand_as(factory: Factory, value: dict[str, Any]) -> None:
    async with factory() as db:
        await db.execute(delete(Setting).where(Setting.key == samples.SAMPLES_KEY))
        db.add(Setting(key=samples.SAMPLES_KEY, value=value))
        await db.commit()


async def test_why_a_start_resets_the_samples(demo_database: Factory) -> None:
    """The start's rule, on the row that says where the samples stand: no fill is needed to
    decide."""
    three_am = reset.latest_reset_time(NOW)

    async def why(value: dict[str, Any]) -> str | None:
        await stand_as(demo_database, value)
        async with demo_database() as db:
            return await reset.why_reset(db, NOW)

    def filled(at: datetime, admin: bool) -> dict[str, Any]:
        return {"state": "filled", "filled_at": at.isoformat(), "admin": admin, "groups": 12}

    # No Platform admin yet.
    assert await why(filled(three_am, admin=False)) is None  # filled since 3:00 am: fresh
    assert await why(filled(NOW, admin=False)) is None
    assert await why(filled(three_am - timedelta(seconds=1), admin=False)) == reset.STALE
    assert await why(filled(NOW - timedelta(days=3), admin=False)) == reset.STALE
    assert await why({"state": "filling", "started_at": NOW.isoformat()}) == reset.HALF_FILLED
    assert await why({"state": "filled", "filled_at": "no time at all"}) == reset.STALE
    assert await why({"state": "filled", "filled_at": "2026-12-18T03:00:00"}) == reset.STALE

    # A Platform admin exists now.
    await add_admin(demo_database)
    assert await why(filled(NOW, admin=False)) == reset.NO_ADMIN_THEN
    assert await why(filled(NOW, admin=True)) is None
    assert await why(filled(NOW - timedelta(days=3), admin=True)) == reset.STALE


async def test_a_start_with_no_platform_admin_serves_and_the_admin_made_later_gets_their_samples(
    demo_database: Factory, recorder: Recorder
) -> None:
    """The first deploy runs before the first admin's settings are in, and the second makes the
    admin. Without a reset at that start, nothing would give the admin their own samples."""
    from demo.app import build_app

    # The first start: no Platform admin. The samples go in without the admin's own.
    first = await reset.fill_or_reset(demo_database, now=NOW)
    assert len(first) == 12 and samples.ADMIN_IS_PAT not in first
    assert (await setting(demo_database, samples.SAMPLES_KEY))["admin"] is False
    async with demo_database() as db:
        assert await db.scalar(select(func.count()).select_from(Connection)) == 0

    # The site starts and serves all the same: the sign-in page gets its answers.
    app = build_app(TODAY, delay_seconds=0)
    async with app.router.lifespan_context(app), open_browser(app) as browser:
        assert (await browser.get(f"{API}/health")).status_code == 200
        me = await browser.get(f"{API}/auth/me")
        assert (me.status_code, me.json()["code"]) == (401, "auth_required")
        nobody = await browser.post(
            f"{API}/auth/login", json={"login": ADMIN_EMAIL, "password": "tulip harbour"}
        )
        assert nobody.status_code == 401  # there is nobody to sign in as yet
        assert (await browser.post(f"{API}/demo/reset")).status_code == 401

    # A start again with still no admin: nothing to do, so no reset at every start.
    assert await reset.fill_or_reset(demo_database, now=NOW) == [samples.ALREADY_IN]

    # The second deploy makes the admin, and its start resets, so they get their own samples.
    person = await add_admin(demo_database)
    said = await reset.fill_or_reset(demo_database, now=NOW)
    assert (said[0], said[-1]) == (reset.NO_ADMIN_THEN, reset.RESET_DONE)
    assert samples.ADMIN_IS_PAT in said and len(said) == 14 + 3
    stand = await setting(demo_database, samples.SAMPLES_KEY)
    assert (stand["state"], stand["admin"], stand["groups"]) == ("filled", True, EVERY_GROUP)
    async with demo_database() as db:
        me_now = await db.get(User, person.id)
        assert me_now is not None and me_now.hubspot_owner_id == shared.DEMO_OWNER
        assert me_now.password_hash == person.password_hash
        assert (await db.scalar(select(func.count()).where(Claim.person_id == person.id)) or 0) > 0
        managed = Job.manager_id == person.id
        assert await db.scalar(select(func.count()).where(managed)) == len(shared.OPS_DEMO_JOBS)
        calendar = await db.scalar(select(Connection).where(Connection.user_id == person.id))
        assert calendar is not None and calendar.status == "connected"

    # The next start: nothing more.
    assert await reset.fill_or_reset(demo_database, now=NOW) == [samples.ALREADY_IN]
    assert block.refusals() == []
    assert recorder.left == []


async def test_a_start_after_days_down_resets_and_a_half_filled_one_is_put_right(
    demo_database: Factory,
) -> None:
    await add_admin(demo_database)
    # The server was down over the night's reset (here, for a week): the samples are old.
    assert await reset.fill_or_reset(demo_database, now=A_WEEK_AGO)
    before = await latest_days(demo_database)
    counts = await row_counts(demo_database, reset.WIPED)

    said = await reset.fill_or_reset(demo_database, now=NOW)

    assert (said[0], said[-1]) == (reset.STALE, reset.RESET_DONE)
    after = await latest_days(demo_database)
    assert {name: after[name] - day for name, day in before.items()} == dict.fromkeys(before, WEEK)
    assert await row_counts(demo_database, reset.WIPED) == counts  # no sample twice

    # A fill that stopped half way: some samples are in, and the row still says "filling".
    async with demo_database() as db:
        await samples.set_filling(db, NOW)
        await db.execute(delete(Claim))
        await db.commit()
    said = await reset.fill_or_reset(demo_database, now=NOW)
    assert (said[0], said[-1]) == (reset.HALF_FILLED, reset.RESET_DONE)
    assert await row_counts(demo_database, reset.WIPED) == counts
    assert (await setting(demo_database, samples.SAMPLES_KEY))["state"] == "filled"


async def test_two_starts_at_once_fill_one_after_the_other(demo_database: Factory) -> None:
    """The lock is the database's, so it holds between two servers too."""
    await add_admin(demo_database)
    one, two = await asyncio.gather(
        reset.fill_or_reset(demo_database, now=NOW), reset.fill_or_reset(demo_database, now=NOW)
    )
    # One filled, and the other waited and found the samples in.
    assert sorted([one == [samples.ALREADY_IN], two == [samples.ALREADY_IN]]) == [False, True]
    assert (await setting(demo_database, samples.SAMPLES_KEY))["state"] == "filled"
