"""PLAN-V30 T4-1: the BD pipeline. The funnel and its biggest drop, the click list of who stopped
at each step, each button's data, Do next, the side chart, the notices, and each call counted
once. Fast: pure code over made-up facts (`samples.py`).
"""

import uuid
from dataclasses import replace
from datetime import date
from decimal import Decimal as D

from apps.dashboards import actions, bd
from apps.dashboards.facts import BdIndex, active_owners, me_who, team_who
from apps.dashboards.gather import CALLS_LOOK_BACK, merge_calls, new_leads
from apps.dashboards.metrics import (
    DaysToMeeting,
    days_to_first_meeting,
    days_to_meeting_note,
    median_of,
)
from apps.dashboards.modules import BD as BD_MODULE
from apps.dashboards.schemas import BarsChart, DashboardOut, FunnelChart, RowOut
from apps.dashboards.store import CopiedCall, CreatedCompany
from core import demo as core_demo
from core.auth.models import User, UserSession
from core.auth.sessions import AuthContext
from core.dashboard_facts import LoggedCall, SentLead
from tests.dashboards.samples import (
    JO,
    KIM,
    NOW,
    SAM,
    ago,
    call,
    company,
    deal,
    facts,
    meeting,
    new_lead,
    pre_read,
    settings,
)

COMPANIES = {
    found.id: found
    for found in (
        company("n1", "Northwind", JO),
        company("n2", "Sample Logistics Pty Ltd", SAM),
        company("n3", "Acme Freight", JO),
        company("n4", "Bright Fitouts"),  # nobody owns it yet
        company("n5", "Cobalt Labs", SAM),
        company("n6", "Delta Dental", JO),
        company("n7", "Echo Studio", SAM),
        company("n8", "Kestrel Mining", KIM),
        company("n9", "Old Customer Pty Ltd", JO),
        company("n10", "Unowned Example"),
        company("n11", "Faraway Foods", JO),
    )
}
PIPELINE = facts(
    companies=COMPANIES,
    new_leads=(
        new_lead("n1", 25),  # not called
        new_lead("n2", 20),  # called, no meeting
        new_lead("n3", 15),  # called twice, no meeting
        new_lead("n4", 10, via="lead_finder"),  # a meeting coming, its pre-read a draft
        new_lead("n5", 12),  # met, no pre-read, no deal
        new_lead("n6", 9),  # a meeting coming, its pre-read sent
        new_lead("n7", 28),  # all the way to a deal
        new_lead("n8", 5),  # Kim's: not the BD team's
        new_lead("n9", 3, via="lead_finder"),  # a deal before: not a new lead
        new_lead("n10", 2),  # HubSpot's, with no owner: nobody works it
        new_lead("n11", 40),  # before the last 30 days
    ),
    calls=(
        call("n2", SAM, 18, contact="p2"),
        call("n3", JO, 14),
        call("n3", JO, 6, contact="p3"),
        call("n4", JO, 9),
        call("n5", SAM, 11),
        call("n7", SAM, 27),
    ),
    meetings=(
        meeting("m4", "n4", JO, 2),
        meeting("m5", "n5", SAM, -4),
        meeting("m6", "n6", JO, 6),
        meeting("m7", "n7", SAM, -21),
    ),
    pre_reads=(
        pre_read("f4", "m4", "n4", None),  # a draft, not sent
        pre_read("f6", "m6", "n6", 1),
        pre_read("f7", "m7", "n7", 22),
    ),
    deals=(deal("d7", "n7", 7), deal("d9", "n9", 100)),
)


def team() -> DashboardOut:
    return bd.build(PIPELINE, team_who(PIPELINE), "team", settings())


def funnel_of(dashboard: DashboardOut) -> FunnelChart:
    chart = dashboard.charts[0]
    assert isinstance(chart, FunnelChart)
    return chart


def side_of(dashboard: DashboardOut) -> BarsChart:
    chart = dashboard.charts[1]
    assert isinstance(chart, BarsChart)
    return chart


def keys(rows: list[RowOut]) -> list[str]:
    return [row.key for row in rows]


# --- The funnel and its biggest drop -------------------------------------------------------------


def test_the_funnel_counts_how_far_each_new_lead_got() -> None:
    funnel = funnel_of(team())
    assert [step.label for step in funnel.steps] == [
        "New leads",
        "Called",
        "Meeting booked",
        "Pre-read sent",
        "Deal opened",
    ]
    assert [step.count for step in funnel.steps] == [7, 6, 4, 2, 1]  # n1 to n7
    assert [step.stopped for step in funnel.steps] == [1, 2, 2, 1, 0]
    assert [step.went_on for step in funnel.steps] == [D("85.7"), D("66.7"), D(50), D(50), None]
    assert funnel.steps[0].went_on_line == "86% went on"
    assert [step.rows_total for step in funnel.steps] == [1, 2, 2, 1, 0]


def test_the_biggest_drop_is_where_most_stopped_the_earlier_on_a_tie() -> None:
    funnel = funnel_of(team())
    assert funnel.biggest_drop == "called"  # 2 stopped there, and 2 at the meeting
    assert [step.biggest_drop for step in funnel.steps] == [False, True, False, False, False]
    assert funnel.draft_all is not None
    assert (funnel.draft_all.action, funnel.draft_all.label, funnel.draft_all.count) == (
        "draft_follow_up",
        "Draft all 2",
        2,
    )


def test_a_funnel_where_nobody_stopped_has_no_biggest_drop() -> None:
    nobody = bd.build(facts(), team_who(facts()), "team", settings())
    funnel = funnel_of(nobody)
    assert [step.count for step in funnel.steps] == [0, 0, 0, 0, 0]
    assert (funnel.biggest_drop, funnel.draft_all) == (None, None)
    assert nobody.answer.line.endswith("No new leads in the last 30 days.")


# --- Who stopped at each step, and their buttons -------------------------------------------------


def test_a_click_on_a_step_lists_who_stopped_there_the_most_urgent_first() -> None:
    steps = funnel_of(team()).steps
    assert keys(steps[0].rows) == ["call:n1"]
    assert keys(steps[1].rows) == ["follow_up:n2", "follow_up:n3"]  # the oldest call first
    assert keys(steps[2].rows) == ["pre_read:n4", "open_deal:n5"]  # the meeting coming first
    assert keys(steps[3].rows) == ["meeting:n6"]
    assert steps[4].rows == []


def test_a_new_lead_not_called_offers_call_now_and_a_reminder() -> None:
    (row,) = funnel_of(team()).steps[0].rows
    assert (row.kind, row.company.name, row.company.hubspot_id) == ("call", "Northwind", "n1")
    assert row.company.hubspot_url == "https://app.hubspot.com/contacts/1/company/n1"
    assert (row.owner_id, row.owner) == (JO, "Jo Sample")
    assert row.line == "New lead 25 days ago. Not called yet."
    assert row.at == ago(25)
    assert [item.action for item in row.actions] == ["call_now", "set_reminder"]
    assert [item.label for item in row.actions] == ["Call now", "Set a reminder"]
    reminder = row.actions[1].reminder
    assert reminder is not None
    assert (reminder.subject, reminder.kind, reminder.due) == (
        "Call Northwind",
        "call",
        date(2026, 12, 3),
    )


def test_a_lead_called_with_no_meeting_offers_a_follow_up_with_the_contact_last_called() -> None:
    row = funnel_of(team()).steps[1].rows[1]
    assert (row.kind, row.company.name, row.owner) == ("follow_up", "Acme Freight", "Jo Sample")
    assert row.line == "Called 6 days ago. No meeting since."
    assert (row.contact_id, row.at) == ("p3", ago(6))
    assert [item.action for item in row.actions] == ["draft_follow_up", "set_reminder"]
    reminder = row.actions[1].reminder
    assert reminder is not None
    assert (reminder.subject, reminder.kind) == ("Follow up with Acme Freight", "todo")


def test_a_meeting_coming_with_no_pre_read_offers_its_draft() -> None:
    coming, held = funnel_of(team()).steps[2].rows
    assert (coming.kind, coming.meeting_id, coming.form_id) == ("pre_read", "m4", "f4")
    assert coming.line == "First meeting on Fri 4 Dec. No pre-read sent."
    assert (coming.owner, coming.company.name) == ("Jo Sample", "Bright Fitouts")
    assert [item.action for item in coming.actions] == ["draft_pre_read"]
    assert (held.kind, held.meeting_id, held.line) == (
        "open_deal",
        "m5",
        "Met 4 days ago. No deal yet.",
    )
    assert [item.action for item in held.actions] == ["open_deal"]


def test_a_meeting_coming_with_its_pre_read_sent_has_nothing_to_do_yet() -> None:
    (row,) = funnel_of(team()).steps[3].rows
    assert (row.kind, row.line, row.actions) == (
        "meeting",
        "First meeting on Tue 8 Dec. Pre-read sent.",
        [],
    )


def test_a_click_list_keeps_25_rows_and_the_full_count() -> None:
    many = facts(
        companies={f"x{n}": company(f"x{n}", f"Sample Co {n}", JO) for n in range(30)},
        new_leads=tuple(new_lead(f"x{n}", 1 + n % 20) for n in range(30)),
    )
    step = funnel_of(bd.build(many, team_who(many), "team", settings())).steps[0]
    assert (step.stopped, step.rows_total, len(step.rows)) == (30, 30, 25)
    assert step.rows[0].at == ago(20)  # the oldest first


# --- Do next ---------------------------------------------------------------------------------


def test_do_next_takes_the_lists_in_turn_one_row_per_company() -> None:
    rows = team().do_next
    assert keys(rows) == [
        "pre_read:n4",  # a first meeting in 2 days with no pre-read
        "follow_up:n2",  # waiting for a follow-up, the oldest call first
        "open_deal:n5",  # met with no deal
        "call:n1",  # a new lead not called yet
        "follow_up:n3",
    ]
    assert all(row.actions for row in rows)


def test_do_next_keeps_8_rows_at_most() -> None:
    many = facts(
        companies={f"x{n}": company(f"x{n}", f"Sample Co {n}", JO) for n in range(12)},
        new_leads=tuple(new_lead(f"x{n}", 3) for n in range(12)),
    )
    assert len(bd.build(many, team_who(many), "team", settings()).do_next) == 8


# --- Whose numbers --------------------------------------------------------------------------


def test_just_me_counts_only_my_own_leads_and_my_weeks() -> None:
    mine = bd.build(PIPELINE, me_who(JO), "me", settings())
    funnel = funnel_of(mine)
    assert [step.count for step in funnel.steps] == [3, 2, 1, 1, 0]  # n1, n3, n6
    assert funnel.biggest_drop == "new"
    assert mine.answer.line == (
        "Not yet. 0 of 4 first meetings booked. Leads stall before the first call."
    )
    weeks = side_of(mine)
    assert weeks.key == "first_meetings_by_week"
    assert [bar.label for bar in weeks.bars][-2:] == ["25 Nov", "2 Dec"]
    assert len(weeks.bars) == 8 and all(bar.value == 0 for bar in weeks.bars)
    assert (weeks.target, weeks.target_line) == (D("0.9"), "Target 0.9 a week")
    assert mine.notices == []


def test_the_whole_teams_side_chart_is_first_meetings_by_rep_against_target() -> None:
    reps = side_of(team())
    assert reps.key == "first_meetings_by_rep"
    assert [(bar.label, bar.value, bar.status) for bar in reps.bars] == [
        ("Jo Sample", D(0), "behind"),  # by name, never ranked (PLAN-V31 choice 31)
        ("Sam Sample", D(2), "behind"),  # n5 and n7
    ]
    assert (reps.target, reps.target_line, reps.more) == (D(4), "Target 4 a rep a month", 0)
    blank = side_of(
        bd.build(PIPELINE, team_who(PIPELINE), "team", settings(bd_target_first_meetings=None))
    )
    assert (blank.target, blank.target_line) == (None, None)
    assert all(bar.status is None for bar in blank.bars)


def test_the_answer_line_and_the_headline() -> None:
    dashboard = team()
    assert dashboard.answer.line == (
        "Not yet. 2 of 8 first meetings booked. Leads stall after the first call."
    )
    assert (dashboard.status, dashboard.status_word) == ("behind", "Behind")
    assert [card.key for card in dashboard.kpis] == [
        "first_meetings",
        "calls_made",
        "call_to_meeting",
        "waiting",
    ]
    assert [card.headline for card in dashboard.kpis] == [True, False, False, False]
    assert dashboard.amber == sum(1 for card in dashboard.kpis if card.amber)
    assert (dashboard.title, dashboard.scopes) == ("BD pipeline", ["team", "me"])


def test_the_bd_pages_nudges() -> None:
    """PLAN-V31 choice 31. 2 of 8 first meetings is 0.75 behind; 1 of 28 calls is 0.96 behind, so
    calls are lit. The rate is on track (3 of 5 leads, 60%); Waiting is a count with no target."""
    assert [(card.key, card.lit, card.to_go_line, card.target_hit) for card in team().kpis] == [
        ("first_meetings", False, "6 to go", False),
        ("calls_made", True, "27 to go", False),
        ("call_to_meeting", False, None, False),
        ("waiting", False, None, False),
    ]
    hit = bd.build(PIPELINE, team_who(PIPELINE), "team", settings(bd_target_first_meetings=1))
    assert [(card.key, card.lit, card.to_go_line, card.target_hit) for card in hit.kpis][:2] == [
        ("first_meetings", False, None, True),  # 2 of 2: "Target hit" in place of "to go"
        ("calls_made", True, "27 to go", False),
    ]
    blank = settings(
        bd_target_first_meetings=None, bd_target_calls=None, bd_target_call_to_meeting_pct=None
    )
    assert not any(card.lit for card in bd.build(PIPELINE, team_who(PIPELINE), "team", blank).kpis)


def test_without_the_bd_team_everyone_counts_and_the_dashboard_says_so() -> None:
    lost = facts(**{**PIPELINE.__dict__, "team_owners": None, "team_name": "BD"})
    who = team_who(lost)
    assert (who.basis, who.owners) == ("everyone", None)
    assert who.reps == len(active_owners(lost)) == 2  # Jo and Sam called or met lately
    dashboard = bd.build(lost, who, "team", settings())
    assert dashboard.notices == [
        'HubSpot has no team called "BD", so the whole team here is everyone who made a call or '
        "booked a meeting in the last 30 days: 2 people. The Platform admin sets the BD team in "
        "Admin settings."
    ]
    unset = facts(team_owners=None, team_name=None)
    (said, waits) = bd.build(unset, team_who(unset), "team", settings()).notices
    assert said.startswith("The BD team isn't set yet, so the whole team here is everyone")
    assert waits == bd.NO_REPS_NOTICE
    assert funnel_of(dashboard).steps[0].count == 8  # Kim's lead counts too now


# --- Each call once ----------------------------------------------------------------------------

U1, U2 = uuid.uuid4(), uuid.uuid4()


def copied(call_id: str, days: float, owner: str = SAM) -> CopiedCall:
    return CopiedCall(id=call_id, company_id="c1", owner_id=owner, at=ago(days), contact_id=None)


def logged(note: str, days: float, *, landed: str | None = None, **more: object) -> LoggedCall:
    return LoggedCall(
        id=note,
        made_by=more.get("made_by", U1),  # type: ignore[arg-type]
        hubspot_company_id="c2",
        called_at=ago(days),
        contact_id=None,
        hubspot_call_id=landed,
        meeting_notes=bool(more.get("meeting_notes", False)),
    )


def test_a_call_sent_to_hubspot_is_counted_once_from_our_copy() -> None:
    calls, thin = merge_calls(
        [copied("k1", 1, JO), copied("k2", 3), copied("k9", 2)],
        [
            logged("n1", 2),  # in Contour only
            logged("n2", 1, landed="k1"),  # sent: k1 in our copy is the same call
            logged("n3", 2, landed="k9", meeting_notes=True),  # a meeting's notes, not a call
            logged("n4", 4, landed="k404"),  # sent, but our copy hasn't it: counted from Contour
            logged("n5", 5, made_by=None),  # sign-in off: nobody's
            logged("n6", 6, made_by=U2),  # an account with no HubSpot user
        ],
        {U1: JO},
        NOW,
    )
    assert sorted(found.key for found in calls) == [
        "contour:n1",
        "contour:n4",
        "contour:n5",
        "contour:n6",
        "hubspot:k1",
        "hubspot:k2",
    ]
    owners = {found.key: found.owner_id for found in calls}
    assert (owners["contour:n1"], owners["contour:n5"], owners["contour:n6"]) == (JO, None, None)
    assert thin is False  # k2 is HubSpot's own


def test_calls_are_thin_when_our_copy_has_only_contours_own() -> None:
    _, thin = merge_calls([copied("k1", 1)], [logged("n1", 1, landed="k1")], {}, NOW)
    assert thin is True
    _, old = merge_calls([copied("k8", 40)], [], {}, NOW)  # older than 30 days
    assert old is True


def test_new_leads_are_hubspots_from_the_day_and_the_lead_finders_from_the_send() -> None:
    leads = new_leads(
        [CreatedCompany(id="h1", created=date(2026, 11, 20), owner_id=JO)],
        [SentLead(id="lead-1", hubspot_company_id="h2", sent_at=ago(3))],
    )
    assert [(lead.company_id, lead.via) for lead in leads] == [
        ("h1", "hubspot"),
        ("h2", "lead_finder"),
    ]
    assert leads[0].since.isoformat() == "2026-11-20T00:00:00+11:00"  # midnight in Melbourne


# --- Only the buttons each person may use ------------------------------------------------------


def person(
    role: str, features: list[str], *, owner: str | None = None, no_hubspot_user: bool = False
) -> AuthContext:
    user = User(
        id=uuid.uuid4(),
        email="pat@example.test",
        name="Pat Sample",
        role=role,
        features=features,
        password_hash="$argon2id$not-a-real-hash",
        hubspot_owner_id=owner,
        no_hubspot_user=no_hubspot_user,
    )
    return AuthContext(user=user, session=UserSession(user_id=user.id))


EVERY_TICK = [
    "dashboards.bd",
    "companies.call_logs",
    "companies.call_prep",
    "companies.meetings",
    "companies.deals",
]


def actions_on(dashboard: DashboardOut) -> set[str]:
    rows = [*dashboard.do_next, *(row for step in funnel_of(dashboard).steps for row in step.rows)]
    return {item.action for row in rows for item in row.actions}


def test_each_person_gets_only_the_buttons_they_may_use() -> None:
    dashboard = team()
    every = {"call_now", "set_reminder", "draft_follow_up", "draft_pre_read", "open_deal"}
    assert actions_on(dashboard) == every
    assert actions.for_person(dashboard, None) is dashboard  # sign-in off: all of them
    assert actions.for_person(dashboard, person("admin", [])) is dashboard
    prep_only = actions.for_person(
        dashboard, person("staff", ["dashboards.bd", "companies.call_prep"])
    )
    assert actions_on(prep_only) == {"call_now", "open_deal"}
    assert funnel_of(prep_only).draft_all is None  # its follow-ups can't be drafted
    assert keys(prep_only.do_next) == keys(dashboard.do_next)  # every row keeps its place
    caller = actions.for_person(
        dashboard, person("staff", ["dashboards.bd", "companies.call_logs"])
    )
    assert actions_on(caller) == {"draft_follow_up", "set_reminder", "open_deal"}
    assert funnel_of(caller).draft_all is not None


def test_a_hidden_projects_buttons_go_for_everyone_whatever_the_ticks() -> None:
    """PLAN-V39 T4-3: the demo site hides a project for everyone, the Platform admin too. A
    button that opens one of its pages goes; "Open a deal" is HubSpot's own page and stays."""
    dashboard = team()
    admin = person("admin", [])
    assert {need.project for need in actions.NEEDS.values()} - {None} <= {
        project.id for project in core_demo.PROJECTS
    }
    assert actions.for_person(dashboard, admin, frozenset()) is dashboard

    no_assistant = actions.for_person(dashboard, admin, frozenset({"assistant"}))
    assert actions_on(no_assistant) == {"call_now", "open_deal"}
    assert funnel_of(no_assistant).draft_all is None  # "Draft all" opens the Assistant too
    assert keys(no_assistant.do_next) == keys(dashboard.do_next)  # every row keeps its place
    # With sign-in off everyone has every tick: hidden is still hidden.
    assert actions_on(actions.for_person(dashboard, None, frozenset({"assistant"}))) == {
        "call_now",
        "open_deal",
    }

    no_companies = actions.for_person(dashboard, admin, frozenset({"companies"}))
    assert actions_on(no_companies) == {
        "set_reminder",
        "draft_follow_up",
        "draft_pre_read",
        "open_deal",
    }
    assert funnel_of(no_companies).draft_all is not None
    neither = actions.for_person(dashboard, admin, frozenset({"companies", "assistant"}))
    assert actions_on(neither) == {"open_deal"}

    # A project with no button here changes nothing, and a tick still narrows what is left.
    others = frozenset({"ops", "finance", "calendar", "lead_finder", "strategy_meeting"})
    assert actions.for_person(dashboard, admin, others) == dashboard
    caller = person("staff", ["dashboards.bd", "companies.call_logs", "companies.call_prep"])
    assert actions_on(actions.for_person(dashboard, caller, frozenset({"assistant"}))) == {
        "call_now",
        "open_deal",
    }


def test_a_viewer_gets_no_button_since_each_leads_to_a_write() -> None:
    """Call now starts a prep, Open a deal opens one in HubSpot, the rest draft or set a task: a
    Viewer is refused each of those, so gets none of the buttons, whatever their ticks."""
    dashboard = team()
    viewer = actions.for_person(dashboard, person("viewer", EVERY_TICK, owner="o1"))
    assert actions_on(viewer) == set()
    assert funnel_of(viewer).draft_all is None
    assert keys(viewer.do_next) == keys(dashboard.do_next)  # the rows still show, to read
    assert not any(actions.may_use(person("viewer", EVERY_TICK), key) for key in actions.NEEDS)


def test_no_hubspot_user_gets_no_open_a_deal_and_no_reminder_as_today_hides_them() -> None:
    """An account marked "No HubSpot user" can't open a deal in HubSpot, and a reminder for
    itself is refused (409 `no_hubspot_user`), so Today hides both parts for it. A draft's card
    asks it for a teammate instead. Linked, or not linked yet, keeps both, as Today does."""
    dashboard = team()
    marked = actions.for_person(dashboard, person("staff", EVERY_TICK, no_hubspot_user=True))
    assert actions_on(marked) == {"call_now", "draft_follow_up", "draft_pre_read"}
    assert funnel_of(marked).draft_all is not None  # its follow-ups still draft
    for kept in (person("staff", EVERY_TICK, owner="o1"), person("staff", EVERY_TICK)):
        assert actions_on(actions.for_person(dashboard, kept)) == {
            "call_now",
            "set_reminder",
            "draft_follow_up",
            "draft_pre_read",
            "open_deal",
        }
    admin = person("admin", [], no_hubspot_user=True)
    assert not actions.may_use(admin, "open_deal") and actions.may_use(admin, "call_now")


def test_an_index_finds_a_companys_last_call_and_first_meeting() -> None:
    index = BdIndex(PIPELINE)
    last = index.last_call("n3", NOW)
    assert last is not None and last.at == ago(6)
    assert index.last_call("n3", ago(10)) is not None
    assert index.last_call("n1", NOW) is None
    assert [found.id for found in index.first_meetings] == ["m7", "m5", "m4", "m6"]
    assert index.is_lead("n9", date(2026, 11, 29)) is False
    assert index.deal_by("n7", date(2026, 12, 2)) is True


# --- Days to first meeting (PLAN-V31 T4-3, choice 30) ------------------------------------------

LEADS = {f"a{n}": company(f"a{n}", f"Sample Lead {n}", JO) for n in range(1, 15)}
MET = facts(
    companies=LEADS,
    calls=(
        call("a1", JO, 12),  # met 3 days ago: 9 days
        call("a2", SAM, 20),  # its first call: met 5 days ago, 15 days
        call("a2", SAM, 10),
        call("a3", JO, 2.1),  # the same Melbourne day as its meeting: 0 days
        call("a4", KIM, 40),  # a call by anyone counts: met 33 days ago, 7 days
        call("a5", JO, 100),  # met 60 days ago: 40 days
        call("a6", JO, 150),  # 100 days before its meeting: too long ago, left out
        call("a7", JO, 100),  # its meeting was 95 days ago: left out
        call("a8", KIM, 15),  # Kim's meeting: not the BD team's
        call("a9", JO, 20),  # a deal before its meeting: not a lead
        call("a10", JO, 9),  # its meeting was cancelled
        call("a11", JO, 1),  # its meeting is still to come
        call("a13", JO, 4),  # called after its meeting: met before it was called
    ),
    meetings=(
        meeting("b1", "a1", JO, -3),
        meeting("b2", "a2", SAM, -5),
        meeting("b3", "a3", JO, -2),
        meeting("b4", "a4", SAM, -33),
        meeting("b5", "a5", JO, -60),
        meeting("b6", "a6", JO, -50),
        meeting("b7", "a7", JO, -95),
        meeting("b8", "a8", KIM, -10),
        meeting("b9", "a9", JO, -10),
        meeting("b10", "a10", JO, -8, cancelled=True),
        meeting("b11", "a11", JO, 3),
        meeting("b12", "a12", SAM, -6),  # never called
        meeting("b13", "a13", JO, -8),
    ),
    deals=(deal("d9", "a9", 30),),
)


def test_days_to_first_meeting_is_the_median_from_the_first_call() -> None:
    """a1 to a5 count: 0, 7, 9, 15 and 40 days. The median is 9."""
    found = days_to_first_meeting(BdIndex(MET), team_who(MET), NOW)
    assert (found.days, found.leads) == (D(9), 5)
    funnel = funnel_of(bd.build(MET, team_who(MET), "team", settings()))
    assert funnel.note == "9 days from first call to first meeting, the median of the last 90 days."
    jos = days_to_first_meeting(BdIndex(MET), me_who(JO), NOW)
    assert (jos.days, jos.leads) == (D(9), 3)  # a1, a3 and a5: 9, 0 and 40


def test_an_even_count_takes_the_middle_two_rounded_half_up() -> None:
    more = replace(
        MET,
        calls=(*MET.calls, call("a14", SAM, 26)),
        meetings=(*MET.meetings, meeting("b14", "a14", SAM, -14)),  # 12 days
    )
    found = days_to_first_meeting(BdIndex(more), team_who(more), NOW)
    assert (found.days, found.leads) == (D(11), 6)  # 9 and 12: 10.5
    assert [median_of(values) for values in ([], [5], [3, 9, 12, 40], [1, 2])] == [
        None,
        D(5),
        D(11),
        D(2),  # 1.5, rounded up
    ]
    assert days_to_meeting_note(DaysToMeeting(D(1), 5)) == (
        "1 day from first call to first meeting, the median of the last 90 days."
    )
    assert days_to_meeting_note(DaysToMeeting(D(0), 7)) == (
        "Under a day from first call to first meeting, the median of the last 90 days."
    )


def test_days_to_first_meeting_needs_5_leads_and_hides_when_its_setting_is_off() -> None:
    four = replace(MET, meetings=tuple(m for m in MET.meetings if m.id != "b5"))
    assert days_to_first_meeting(BdIndex(four), team_who(four), NOW).leads == 4
    assert funnel_of(bd.build(four, team_who(four), "team", settings())).note is None
    assert funnel_of(team()).note is None  # the pipeline's sample has 2 leads met
    off = bd.build(MET, team_who(MET), "team", settings(bd_show_days_to_first_meeting=False))
    assert funnel_of(off).note is None
    on = bd.build(MET, team_who(MET), "team", settings())
    assert off.kpis == on.kpis  # nothing else changes
    assert "bd_show_days_to_first_meeting" in BD_MODULE.settings_used  # a change counts again


def test_older_calls_change_no_other_bd_number() -> None:
    """The BD facts read calls 180 days back for days to first meeting (`gather.py`); the rest is
    counted as before."""
    assert CALLS_LOOK_BACK.days == 180
    older = replace(
        PIPELINE,
        calls=(*PIPELINE.calls, call("n2", SAM, 120), call("n3", JO, 170), call("n6", JO, 100)),
    )
    before = bd.build(PIPELINE, team_who(PIPELINE), "team", settings())
    after = bd.build(older, team_who(older), "team", settings())
    assert after == before


# --- The side chart's click lists, and the person's own bar ------------------------------------


def test_a_click_on_a_reps_bar_lists_its_first_meetings_those_with_no_deal_first() -> None:
    jo, sam = side_of(team()).bars
    assert (sam.label, sam.rows_total, keys(sam.rows)) == (
        "Sam Sample",
        2,
        ["open_deal:n5", "met:n7"],  # no deal yet first
    )
    no_deal, met = sam.rows
    assert (no_deal.line, [item.action for item in no_deal.actions]) == (
        "Met 4 days ago. No deal yet.",
        ["open_deal"],
    )
    assert (met.kind, met.line, met.deal_id, met.meeting_id, met.actions) == (
        "met",
        "Met 21 days ago. Deal opened 7 days ago.",
        "d7",
        "m7",
        [],
    )
    assert (jo.rows, jo.rows_total) == ([], 0)
    assert not any(bar.you for bar in side_of(team()).bars)  # marked for each person on reading


def test_a_bars_click_list_keeps_25_rows_and_the_full_count() -> None:
    many = facts(
        companies={f"x{n}": company(f"x{n}", f"Sample Co {n}", JO) for n in range(30)},
        meetings=tuple(meeting(f"mx{n}", f"x{n}", JO, -1 - n % 20) for n in range(30)),
    )
    jo = next(bar for bar in side_of(bd.build(many, team_who(many), "team", settings())).bars)
    assert (jo.label, jo.value, jo.rows_total, len(jo.rows)) == ("Jo Sample", D(30), 30, 25)
    assert jo.rows[0].at == ago(20)  # the oldest first


def test_a_click_on_a_week_lists_that_weeks_first_meetings() -> None:
    weeks = side_of(bd.build(PIPELINE, me_who(SAM), "me", settings())).bars
    assert [bar.rows_total for bar in weeks] == [0, 0, 0, 0, 1, 0, 0, 1]  # m7, then m5
    assert keys(weeks[4].rows) == ["met:n7"]
    assert keys(weeks[7].rows) == ["open_deal:n5"]


def test_each_person_sees_their_own_bar_marked() -> None:
    from apps.dashboards import service

    dashboard = team()
    sams = service.marked_for(dashboard, SAM)
    assert [(bar.label, bar.you) for bar in side_of(sams).bars] == [
        ("Jo Sample", False),
        ("Sam Sample", True),
    ]
    assert keys(side_of(sams).bars[1].rows) == ["open_deal:n5", "met:n7"]  # the list stays
    assert side_of(dashboard).bars[1].you is False  # the memory's own copy is never marked
    assert service.marked_for(dashboard, None) is dashboard  # nobody signed in, or not linked
    assert service.marked_for(dashboard, KIM) is dashboard  # not a rep on this chart
    mine = bd.build(PIPELINE, me_who(SAM), "me", settings())
    assert service.marked_for(mine, SAM) is mine  # Just me's weeks have no rep's bar
    # A bar's click list keeps only the buttons each person may use, as Do next does.
    rep = actions.for_person(dashboard, person("staff", ["dashboards.bd"]))
    assert [item.action for item in side_of(rep).bars[1].rows[0].actions] == ["open_deal"]
    viewer = actions.for_person(dashboard, person("viewer", ["dashboards.bd"]))
    assert side_of(viewer).bars[1].rows[0].actions == []
    marked = person("staff", ["dashboards.bd"], no_hubspot_user=True)
    assert side_of(actions.for_person(dashboard, marked)).bars[1].rows[0].actions == []
