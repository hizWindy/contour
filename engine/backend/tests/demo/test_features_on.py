"""The demo starts with its main features on, and each one shows something (PLAN-V39 T4-3).

What the browser run found: on a new demo, Meetings, Call logs and call prep each said they
were switched off and to ask an admin, a lead card said Why now was off when it was researched,
and "Draft it now" on the weekly report was a red error.

Now each feature that has samples or a stand-in starts on (`guard.FEATURES_ON`), and the three
that ask Claude on a person's press have a stand-in of the demo's own (`demo/claude.py`): call
prep's script, a pre-read's summaries and the weekly report's draft. So do what we promised and
the thank-you email (PLAN-V41 T3-3 and T3-4), which read a note once it is sent. The tests here
press each button, most of them as an invited rep (a Staff person with the usual ticks, as a
visitor is), and read what comes back. Nothing may fail, and nothing may say it is switched off.

Integration: the test database and the memory model.
"""

import asyncio
import contextlib
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import delete, select

from apps.companies import assistant
from apps.companies.tables import CallNote, MeetingForm
from apps.lead_finder.tables import Lead
from core.ai_notes import MELBOURNE
from core.auth.models import User
from core.hubspot.models import HubSpotCall, HubSpotCompany, HubSpotMeeting
from demo import claude, guard
from tests.core.auth_world import GOOD
from tests.demo.conftest import ADMIN_EMAIL, API, Site, open_browser, sign_in

pytestmark = pytest.mark.integration

SUMMARIES = ("what_they_do", "what_we_know", "talks_so_far")
SWITCHED_ON = tuple(name.lower() for name in guard.FEATURES_ON)
REP = "rae.sample@example.com"
SWITCHED_OFF = "switched off"


async def settings_now(site: Site) -> dict[str, Any]:
    fields = (await site.get("/settings"))["fields"]
    return {field["key"]: field for field in fields}


@contextlib.asynccontextmanager
async def invited_rep(site: Site) -> AsyncIterator[httpx.AsyncClient]:
    """A Staff person added on the People tab with the usual ticks, signed in: a visitor."""
    people = await site.get("/people")
    taken = {person["hubspot_owner"]["id"] for person in people if person["hubspot_owner"]}
    owners = (await site.get("/hubspot/owners"))["owners"]
    free = next(owner["id"] for owner in owners if owner["id"] not in taken)
    await site.post(
        "/people",
        json={
            "name": "Rae Sample",
            "email": REP,
            "role": "staff",
            "hubspot_owner_id": free,
            "password": GOOD,
        },
    )
    async with open_browser(site.app) as browser:
        await sign_in(browser, REP)
        yield browser


async def ok(browser: httpx.AsyncClient, method: str, path: str, **more: Any) -> Any:
    answer = await browser.request(method, f"{API}{path}", **more)
    assert answer.status_code < 300, f"{method} {path}: {answer.status_code} {answer.text[:300]}"
    return answer.json() if answer.content else None


async def test_every_feature_with_samples_or_a_stand_in_starts_on(demo_site: Site) -> None:
    fields = await settings_now(demo_site)
    shown = {key: fields[key]["value"] for key in SWITCHED_ON if key in fields}
    assert len(shown) == len(SWITCHED_ON) and all(shown.values()), shown

    # Each page's first read answers a rep, where it said "switched off" before.
    async with invited_rep(demo_site) as rep:
        for path in (
            "/companies/meetings",
            "/companies/meetings/summary",
            "/companies/call-notes",
            "/companies/call-notes/summary",
            "/companies/preps/today",
            "/companies/weekly-reports",
        ):
            answer = await rep.get(f"{API}{path}")
            assert answer.status_code == 200, f"{path}: {answer.status_code} {answer.text[:200]}"
            assert SWITCHED_OFF not in answer.text, path


async def test_a_switch_the_admin_turns_off_stays_off_through_a_reset(demo_site: Site) -> None:
    await demo_site.ok("PATCH", "/settings", json={"values": {"prep_enabled": False}})
    assert (await settings_now(demo_site))["prep_enabled"]["value"] is False

    done = await demo_site.browser.post(f"{API}/demo/reset")
    assert done.status_code == 200, done.text
    await sign_in(demo_site.browser, ADMIN_EMAIL)
    fields = await settings_now(demo_site)
    assert fields["prep_enabled"]["value"] is False  # the admin's choice, kept
    assert fields["call_notes_enabled"]["value"] is True  # the demo's own, still on

    # Back to the default: on the demo, that is on.
    back = await demo_site.browser.delete(f"{API}/settings/prep_enabled")
    assert back.status_code < 300, back.text
    assert (await settings_now(demo_site))["prep_enabled"]["value"] is True


async def test_the_sample_pre_reads_open_with_their_facts_and_summaries(demo_site: Site) -> None:
    async def read_them() -> None:
        async with demo_site.sessions() as db:
            forms = (await db.scalars(select(MeetingForm))).all()
        assert sorted(form.status for form in forms) == ["draft", "sent"]  # the sent one stays so
        for form in forms:
            opened = await demo_site.get(f"/companies/meetings/forms/{form.id}")
            assert opened["facts"], opened  # the facts were read
            assert opened["error"] is None
            written = [name for name in SUMMARIES if opened["summaries"][name]["text"]]
            assert "what_they_do" in written and len(written) >= 2, opened["summaries"]
            for name in written:
                assert opened["summaries"][name]["sources"], name  # each rests on a fact

    await read_them()
    # A reset writes the samples again, and drafts the new ones.
    done = await demo_site.browser.post(f"{API}/demo/reset")
    assert done.status_code == 200, done.text
    await sign_in(demo_site.browser, ADMIN_EMAIL)
    await read_them()
    assert await claude.write_sample_pre_reads(demo_site.app) == 0  # nothing left to draft


async def test_a_rep_starts_a_pre_read_and_the_stand_in_drafts_it(demo_site: Site) -> None:
    async with demo_site.sessions() as db:
        taken = set((await db.scalars(select(MeetingForm.meeting_id))).all())
        meetings = (
            await db.scalars(
                select(HubSpotMeeting.hubspot_id)
                .where(HubSpotMeeting.starts_at > datetime.now(UTC))
                .order_by(HubSpotMeeting.starts_at)
            )
        ).all()
    meeting = next(item for item in meetings if item not in taken)
    runner = demo_site.app.state.meeting_form_runner

    async with invited_rep(demo_site) as rep:
        started = await ok(rep, "POST", "/companies/meetings/forms", json={"meeting_id": meeting})
        await runner.wait()
        form = await ok(rep, "GET", f"/companies/meetings/forms/{started['id']}")

        assert (form["status"], form["error"]) == ("draft", None), form
        assert form["facts"] and form["summaries"]["what_they_do"]["text"]
        # "Draft again" is the same press: it works again, and never says the draft failed.
        await ok(rep, "POST", f"/companies/meetings/forms/{started['id']}/redraft")
        await runner.wait()
        again = await ok(rep, "GET", f"/companies/meetings/forms/{started['id']}")
        assert (again["status"], again["error"]) == ("draft", None)

        # And it can be sent: a task for each person picked, in the stand-in for HubSpot.
        await ok(
            rep,
            "PATCH",
            f"/companies/meetings/forms/{started['id']}",
            json={"next_step": "Agree a site visit.", "going": "Rae Sample"},
        )
        preview = await ok(
            rep, "POST", f"/companies/meetings/forms/{started['id']}/preview", json={}
        )
        picked = [person["owner_id"] for person in preview["people"] if person["allowed"]][:1]
        assert picked, preview["people"]
        sent = await ok(
            rep,
            "POST",
            f"/companies/meetings/forms/{started['id']}/send",
            json={"owner_ids": picked, "email_them": False},
        )
        assert (sent["status"], sent["error"]) == ("sent", None), sent
        assert [person["task"] for person in sent["sent_to"]] == ["sent"]


async def test_a_rep_preps_a_call_for_any_company(demo_site: Site) -> None:
    async with demo_site.sessions() as db:
        companies = sorted((await db.scalars(select(HubSpotCompany.hubspot_id))).all())
    # The first, the last and one from the middle: the older samples and the made-up HubSpot's.
    picked = (companies[0], companies[len(companies) // 2], companies[-1])

    async with invited_rep(demo_site) as rep:
        for company in picked:
            asked = await ok(
                rep, "POST", "/companies/preps", json={"company_key": company, "cold": True}
            )
            await demo_site.app.state.prep_runner.wait()
            prep = await ok(rep, "GET", f"/companies/preps/{asked['id']}")

            assert (prep["status"], prep["error"]) == ("ready", None), prep
            script = prep["script"]
            assert script["opener"] and script["goal"] and script["why_now"], script
            assert len(script["questions"]) == 3 and len(script["if_they_say"]) == 2
            assert script["dropped"] == 0  # every line rests on a fact of the pack
            # No web page was read: nothing is said about news, or about who is still there.
            assert (script["news"], script["still_there"]) == ([], "not_checked")


async def test_what_we_promised_shows_and_a_logged_call_is_read_for_more(demo_site: Site) -> None:
    """PLAN-V41 T3-3: the samples on a meeting that is coming up, and then a rep's own call."""
    site = demo_site
    async with invited_rep(site) as rep:
        rows = (await ok(rep, "GET", "/companies/meetings"))["items"]
        counts = {row["meeting"]["company_id"]: row["promises"] for row in rows}
        assert (counts["990000204"], counts["990000225"]) == (3, 1)  # both are met soon
        shown = await ok(rep, "GET", "/companies/promises", params={"company_key": "990000204"})
        assert (shown["on"], shown["total"], shown["sentence"]) == (True, 3, None)
        states = {one["words"]: (one["late"], one["task_state"]) for one in shown["promises"]}
        assert states == {
            "Send two floor layouts": (True, None),
            "Send the agenda for our first meeting": (False, "open"),
            "Ask our builder about the power on level 2": (False, "done"),
        }

        # A call of their own. The stand-in reads it as soon as the stand-in for HubSpot has it.
        called_at = datetime.now(UTC) - timedelta(minutes=5)
        note = await ok(
            rep,
            "POST",
            "/companies/call-notes",
            json={
                "company_key": "990000201",
                "text": "They want to meet. I'll send two dates tomorrow.",
                "source": "typed",
                "called_at": called_at.isoformat(),
                "outcome": "Connected",
            },
        )
        await ok(rep, "POST", "/companies/call-notes/confirm", json={"ids": [note["id"]]})
        await site.app.state.note_sender.wait()
        await asyncio.gather(*site.app.state.promises.after)
        mine = await ok(rep, "GET", "/companies/promises", params={"company_key": "990000201"})
        (promise,) = mine["promises"]
        assert promise["words"] == "Send two dates" and promise["said"].startswith("From your call")
        tomorrow = called_at.astimezone(MELBOURNE).date() + timedelta(days=1)
        assert (promise["due_on"], promise["late"]) == (tomorrow.isoformat(), False)
        done = await ok(
            rep, "PATCH", f"/companies/promises/{promise['id']}", json={"state": "done"}
        )
        assert done["state"] == "done"


async def test_a_logged_meeting_gets_its_thank_you_email(demo_site: Site) -> None:
    """PLAN-V41 T3-4: the demo Admin's sample, and then the email for a meeting a rep logs."""
    site = demo_site
    thank_you = "/companies/meetings/thank-you"
    past = (await site.get("/companies/meetings?when=past"))["items"]
    (theirs,) = [row["meeting"]["id"] for row in past if row["thank_you"]]
    sample = await site.get(f"{thank_you}?meeting_id={theirs}")
    assert (sample["state"], sample["left_out"]) == ("ready", "Left out: money.")
    assert sample["body"].startswith("Hi Priya,\n\nThank you for showing us around your office.")

    async with invited_rep(site) as rep:
        rows = (await ok(rep, "GET", "/companies/meetings", params={"when": "past"}))["items"]
        assert not any(row["thank_you"] for row in rows)  # somebody else's stays theirs
        held = next(row for row in rows if row["meeting"]["id"] == "990005005")  # 2 days ago
        note = await ok(
            rep,
            "POST",
            f"/companies/meetings/{held['meeting']['id']}/transcript",
            json={"text": "They want two options. I'll send the first one by Friday."},
        )
        await ok(rep, "POST", "/companies/call-notes/confirm", json={"ids": [note["id"]]})
        await site.app.state.note_sender.wait()
        await site.app.state.thank_you_writer.wait()
        params = {"meeting_id": held["meeting"]["id"]}
        draft = await ok(rep, "GET", thank_you, params=params)
        assert (draft["state"], draft["error"], draft["ai_written"]) == ("ready", None, True)
        assert "- You'd like two options.\n" in draft["body"]
        assert "- We'll send the first one by Friday " in draft["body"]
        assert draft["body"].endswith("Kind regards,\nRae")
        mine = await ok(rep, "PATCH", f"{thank_you}/{draft['id']}", json={"body": "Hi, thanks!"})
        assert (mine["edited"], mine["body"]) == (True, "Hi, thanks!")


async def test_a_rep_drafts_the_weekly_report_and_it_never_fails(demo_site: Site) -> None:
    async with demo_site.sessions() as db:
        company = await db.scalar(select(HubSpotCompany.hubspot_id).limit(1))
    today = datetime.now(UTC).date()
    monday = today - timedelta(days=today.weekday())

    async with invited_rep(demo_site) as rep:
        # The samples give this rep's HubSpot user calls and meetings (PLAN-V40). They go, so
        # the rep starts with nothing logged.
        async with demo_site.sessions.begin() as db:
            theirs = select(User.hubspot_owner_id).where(User.email == REP).scalar_subquery()
            await db.execute(delete(HubSpotCall).where(HubSpotCall.owner_id == theirs))
            await db.execute(delete(HubSpotMeeting).where(HubSpotMeeting.owner_id == theirs))
        # With nothing logged, the report is the week's numbers: ready, and no red error.
        last = await ok(
            rep,
            "POST",
            "/companies/weekly-reports/draft",
            json={"week_start": (monday - timedelta(days=7)).isoformat()},
        )
        await demo_site.app.state.weekly_report_runner.wait()
        empty = await ok(rep, "GET", f"/companies/weekly-reports/{last['id']}")
        assert (empty["status"], empty["ai_written"]) == ("ready", False), empty

        # A call logged this week gives the draft something to read.
        note = await ok(
            rep,
            "POST",
            "/companies/call-notes",
            json={
                "company_key": company,
                "text": "They are looking at a refresh of the office next year.",
                "source": "typed",
                "called_at": datetime.now(UTC).isoformat(),
                "outcome": "Connected",
            },
        )
        sent = await ok(rep, "POST", "/companies/call-notes/confirm", json={"ids": [note["id"]]})
        assert sent["sending"] == 1
        await demo_site.app.state.note_sender.wait()

        asked = await ok(
            rep, "POST", "/companies/weekly-reports/draft", json={"week_start": monday.isoformat()}
        )
        await demo_site.app.state.weekly_report_runner.wait()
        report = await ok(rep, "GET", f"/companies/weekly-reports/{asked['id']}")

    assert (report["status"], report["ai_written"]) == ("ready", True), report
    lines = {answer["key"]: answer["ai_lines"] for answer in report["answers"]}
    stand_in = claude.weekly_report("")
    assert lines == {"wins": stand_in.wins, "help": stand_in.help, "focus": stand_in.focus}


async def test_a_deal_review_is_written_for_every_deal_on_the_list(demo_site: Site) -> None:
    deals = (await demo_site.get("/companies/deals"))["items"]
    assert deals
    started = {
        deal["deal_id"]: await demo_site.post(f"/companies/deals/{deal['deal_id']}/review", json={})
        for deal in deals
    }
    await demo_site.app.state.deal_review_runner.wait()
    for deal, review in started.items():
        read = await demo_site.get(f"/companies/deals/{deal}/reviews/{review['id']}")
        assert (read["status"], read["error"]) == ("ready", None), read
        # PLAN-V40's form: the verdict and its reasons take the place of where it stands.
        made = read["review"]
        assert made["this_week"] and made["verdict"]["text"] and made["reasons"], made


async def test_reportings_helpers_answer(demo_site: Site) -> None:
    worked = await demo_site.get("/dashboards/bd/leads-worked")
    assert (worked["status"], worked["ai_written"]) == ("ready", True), worked
    reports = await demo_site.get("/dashboards/bd/weekly-reports")
    assert reports["weeks"] and reports["weeks"][0]["reports"]


async def test_everyones_weeks_show_the_sample_summary_of_the_sent_reports(demo_site: Site) -> None:
    """PLAN-V41 T3-7: one week has it, and each line says whose reports it comes from."""
    page = await demo_site.get("/dashboards/bd/weekly-reports")
    ((week),) = [week for week in page["weeks"] if week["summary"]]
    summary = week["summary"]
    assert (summary["from_reports"], summary["of_reports"]) == (2, 2), summary
    assert (summary["note"], summary["writing"]) == (None, False), summary
    sent = {report["id"]: report["person"] for report in week["reports"] if report["sent"]}
    for part in ("wins", "help", "focus"):
        ((line),) = summary[part]
        assert line["text"] and line["people"] == [sent[report] for report in line["reports"]], line


async def test_the_sample_leads_have_their_why_now(demo_site: Site) -> None:
    async with demo_site.sessions() as db:
        leads = (await db.scalars(select(Lead))).all()
    assert leads
    off = [lead.company for lead in leads if lead.card.get("why_now_skipped") == "switched_off"]
    assert off == []
    assert sum(1 for lead in leads if lead.card.get("why_now")) >= 4


async def test_the_sample_call_log_shows_and_a_command_says_it_isnt_part_of_the_demo(
    demo_site: Site,
) -> None:
    async with demo_site.sessions() as db:
        samples = (await db.scalars(select(CallNote))).all()
    assert samples  # the sample call note is there to see

    async with invited_rep(demo_site) as rep:
        said = await rep.post(
            f"{API}/companies/assistant/command",
            json={"text": "Log a call with Sample Logistics", "source": "typed"},
        )
    assert said.status_code == 409, said.text
    problem = said.json()
    # The website reads the line from the problem's `detail`.
    assert (problem["code"], problem["detail"]) == ("assistant_off", assistant.NOT_IN_DEMO)
    assert "admin" not in problem["detail"] and SWITCHED_OFF not in problem["detail"]
