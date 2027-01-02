"""Tells the core about the Companies page (PLAN-V10): its name, endpoints, schema and HubSpot
needs. Its rows from other projects come through their `company_leads` hook."""

from dataclasses import replace
from datetime import datetime

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.accounts.job import stop_account_scan
from apps.companies.accounts.tracked import tracked_picks
from apps.companies.activity import ACTIVITY, SPEND_KINDS
from apps.companies.after_notes import meeting_went
from apps.companies.ai_check import AI_CHECKS
from apps.companies.ai_tasks import TASKS as AI_TASKS
from apps.companies.ai_work import AI_WORK
from apps.companies.api import router
from apps.companies.call_tips_job import JOBS as CALL_TIPS_JOBS
from apps.companies.call_tips_job import stop_call_tips
from apps.companies.dashboard_facts import DASHBOARD_FACTS
from apps.companies.data_tables import DATA_TABLES
from apps.companies.day_plan_job import JOBS as DAY_PLAN_JOBS
from apps.companies.day_plan_job import stop_day_plans
from apps.companies.deals.ahead import stop_reviews_ahead
from apps.companies.deals.checks import load_rules as load_deal_rules
from apps.companies.deals.fills import check_fills
from apps.companies.deals.playbook import load_playbook
from apps.companies.deals.review import ReviewRunner
from apps.companies.deals.scores import load_scores
from apps.companies.editables import EDITABLES
from apps.companies.first_calls_job import JOBS as FIRST_CALLS_JOBS
from apps.companies.first_calls_job import stop_first_calls
from apps.companies.jobs import JOBS
from apps.companies.live_voice.messages import CONTRACT as LIVE_VOICE_MESSAGES
from apps.companies.live_voice.service import stop_live_voice
from apps.companies.meeting_booked import meeting_booked
from apps.companies.meeting_form import MeetingFormRunner
from apps.companies.note_batch import NoteSender
from apps.companies.note_fields import check_note_fields
from apps.companies.notes import NoteSorter
from apps.companies.person_deleted import person_deleted
from apps.companies.prep import PrepRunner
from apps.companies.promises_job import JOBS as PROMISES_JOBS
from apps.companies.promises_job import stop_promises
from apps.companies.research.hook import RESEARCH_REPORTS
from apps.companies.research.service import run_finished as fill_research_reports
from apps.companies.thank_you_writer import stop_thank_yous
from apps.companies.week_summary_job import JOBS as WEEK_SUMMARY_JOBS
from apps.companies.week_summary_job import meetings_changed, stop_week_summaries
from apps.companies.weekly_jobs import JOBS as WEEKLY_JOBS
from apps.companies.weekly_jobs import stop_weekly_jobs
from apps.companies.weekly_report import stop_weekly_reports
from apps.companies.weekly_service import team_weeks, weekly_today_items
from core.apps import AppSpec
from core.hubspot.check import ACTIVITY_WRITE_SCOPE, DEALS_WRITE_SCOPE
from core.hubspot.needs import HubSpotNeeds, WritePart
from core.prefs.service import effective_settings

# What the Companies page uses HubSpot for. People need the contacts scope. HubSpot reads logged
# calls without it (PLAN-V17 T1-2, 15 Nov). Call notes and the pre-read's copy write a call, its
# tasks and a note with ACTIVITY_WRITE_SCOPE (core's: the scope that lets the key write calls,
# notes and tasks, its name TBC), and a call's field changes with the companies scope
# (PLAN-V17). The Deals tab fills a deal's empty fields with the deals write scope (PLAN-V29
# T5-4, A4): a part of its own, so call notes never wait for it.
HUBSPOT_NEEDS = HubSpotNeeds(
    read=(
        "crm.objects.companies.read",
        "crm.objects.deals.read",
        "crm.objects.owners.read",
        "crm.objects.contacts.read",
        "crm.objects.tasks.read",  # the rep's open tasks on Today (PLAN-V22 T1-3)
    ),
    write=("crm.objects.companies.write", ACTIVITY_WRITE_SCOPE),
    uses=(
        "Reads companies, offices, deals and owners for the list and the company panel, and "
        "people and their logged calls for the People list, Call history and call prep, and a "
        "rep's open tasks for Today. Writes "
        "the calls, tasks and field changes a rep confirms from call notes, and a pre-read's "
        "copy as a note, and fills a deal's empty fields from its review once a rep confirms."
    ),
    parts=(WritePart(DEALS_WRITE_SCOPE, "Filling deal fields"),),
)


async def stop_preps(app: FastAPI) -> None:
    """Stops the preps running in this backend when it shuts down, and logs their spend (PLAN-V15
    T3-7). The backend calls it through `AppSpec.on_shutdown` (Track 1's T1-6)."""
    runner: PrepRunner | None = getattr(app.state, "prep_runner", None)
    if runner is not None:
        await runner.stop()


async def stop_note_sorts(app: FastAPI) -> None:
    """Stops the call notes this backend is sorting (PLAN-V17 T2-4). Each goes to the rep's batch
    to be sorted by hand, never lost, and its spend is logged."""
    sorter: NoteSorter | None = getattr(app.state, "note_sorter", None)
    if sorter is not None:
        await sorter.stop()


async def stop_note_sending(app: FastAPI) -> None:
    """Stops the batch of call notes this backend is sending to HubSpot (PLAN-V17 T2-6). What was
    sent stays sent, the note in flight takes what its write says, and the rest go back to the
    rep's batch."""
    sender: NoteSender | None = getattr(app.state, "note_sender", None)
    if sender is not None:
        await sender.stop()


async def stop_meeting_forms(app: FastAPI) -> None:
    """Stops the pre-reads this backend is drafting (PLAN-V17 T2-12). Each fails in plain words,
    keeps its facts and the rep's edits, and what it had spent is logged."""
    runner: MeetingFormRunner | None = getattr(app.state, "meeting_form_runner", None)
    if runner is not None:
        await runner.stop()


async def stop_deal_reviews(app: FastAPI) -> None:
    """Stops the deal reviews this backend is writing (PLAN-V29 T5-3), as the preps stop: each
    fails in plain words ("Contour stopped while this review was running. Review it again."),
    and what it had spent is logged. The morning job (PLAN-V31 T1-4) stops first, so it starts
    no more."""
    try:
        await stop_reviews_ahead(app)
    finally:
        runner: ReviewRunner | None = getattr(app.state, "deal_review_runner", None)
        if runner is not None:
            await runner.stop()


async def stop_ai_helpers(app: FastAPI) -> None:
    """Stops the AI helpers' work (PLAN-V35 Part 5): the weekly report's jobs start nothing more,
    and a draft being written fails in plain words, with its spend kept on its row. The first
    calls job stops too: the list it was on keeps code's three. So does the call tips job: the
    person it was on keeps the tips from before. Each day plan being made keeps code's order. Each
    week's summary being written keeps the text from before. No more notes are read for what we
    promised: the one being read is free to be read again. And each thank-you email being written
    says so, for its person to try again."""
    try:
        await stop_weekly_jobs(app)
    finally:
        try:
            await stop_weekly_reports(app)
        finally:
            try:
                await stop_first_calls(app)
            finally:
                try:
                    await stop_call_tips(app)
                finally:
                    try:
                        await stop_day_plans(app)
                    finally:
                        try:
                            await stop_week_summaries(app)
                        finally:
                            try:
                                await stop_promises(app)
                            finally:
                                await stop_thank_yous(app)


async def meetings_refreshed(app: FastAPI, session: AsyncSession, now: datetime) -> None:
    """With each read of HubSpot's meetings (every 15 minutes, and Sync): each saved summary of a
    week is compared with its meetings, in the background (PLAN-V41 T2-6)."""
    meetings_changed(app, await effective_settings(session))


async def stop_background(app: FastAPI) -> None:
    """What runs in the background stops when the backend does: the preps, the deal reviews, the
    sorts, the sending, the pre-reads, live voice's talks (kept as dropped, so the browser can
    carry on with the next backend, PLAN-V28 T1-4), then My accounts' scan (marked stopped, so its
    next start carries on, PLAN-V29 T4-1). One that fails never keeps the others running."""
    try:
        await stop_preps(app)
    finally:
        try:
            await stop_deal_reviews(app)
        finally:
            try:
                await stop_note_sorts(app)
            finally:
                try:
                    await stop_note_sending(app)
                finally:
                    try:
                        await stop_meeting_forms(app)
                    finally:
                        try:
                            await stop_live_voice(app)
                        finally:
                            try:
                                await stop_account_scan(app)
                            finally:
                                await stop_ai_helpers(app)


def check_rules() -> None:
    """The Companies page's rules files: what a call may change (PLAN-V17 T2-3), the deal checks
    and the playbook (PLAN-V29 T5-2), the deal fields a review may fill (T5-4), and the deal
    scores (PLAN-V40 T1-2). The backend won't start if one is wrong, or names a field the HubSpot
    field map doesn't have. The prep settings are checked with the others."""
    check_note_fields()
    load_deal_rules()
    load_playbook()
    check_fills()
    load_scores()


APP = AppSpec(
    name="companies",
    title="Companies",
    route_prefix="/companies",
    db_schema="companies",
    router=router,
    check_rules=check_rules,
    tables_module="apps.companies.tables",
    hubspot_needs=HUBSPOT_NEEDS,
    activity=ACTIVITY,  # a person's Activity page in Admin (PLAN-V26 Part 3)
    spend_kinds=SPEND_KINDS,
    editables=EDITABLES,  # calls not yet sent (PLAN-V26 T4-3)
    data_tables=DATA_TABLES,  # Admin's Data tab (PLAN-V26 Part 4)
    # The morning search ahead (PLAN-V10 D5), My accounts' scan (PLAN-V29), and the AI helpers'
    # jobs (PLAN-V35 Part 5), all off until switched on
    jobs=(
        *JOBS,
        *WEEKLY_JOBS,
        *FIRST_CALLS_JOBS,
        *CALL_TIPS_JOBS,
        *DAY_PLAN_JOBS,
        *PROMISES_JOBS,
        *WEEK_SUMMARY_JOBS,
    ),
    on_shutdown=stop_background,  # running preps, reviews and sorts stop and log their spend
    schemas=LIVE_VOICE_MESSAGES,  # live voice's socket messages, for the website (PLAN-V28)
    # A research's report is filled when its run ends, with nobody watching (PLAN-V29 T3-1)
    run_finished=fill_research_reports,
    # The calls logged in Contour and the pre-reads, for the Dashboards (PLAN-V30 T3-1)
    # and everyone's weekly reports, for the past weeks under BD pipeline (PLAN-V35 T5-2)
    dashboard_facts=replace(DASHBOARD_FACTS, weekly_reports=team_weeks),
    coresignal_tracked=tracked_picks,  # My accounts' picks, read again monthly (PLAN-V30 T2-3)
    ai_tasks=AI_TASKS,  # its rows in Admin's AI tasks (PLAN-V31 choice 11)
    ai_checks=AI_CHECKS,  # the deal review and call prep in `engine ai-check` (PLAN-V31 T1-6)
    # Its deal reviews, preps, pre-reads, call notes and research, for the top bar (PLAN-V31)
    ai_work=AI_WORK,
    # Friday's "Check and send your weekly report" in Today (PLAN-V35 T5-2), through the hook
    today_items=weekly_today_items,
    # A meeting booked in Calendar starts its pre-read (PLAN-V35 choice 43), through the hook
    meeting_booked=meeting_booked,
    # "How did it go?" is read for what we promised, and a held meeting gets its thank-you email
    # (PLAN-V41 T3-3 and T3-4), through the hook
    meeting_went=meeting_went,
    # A meeting changed in HubSpot has the week's summary written again (T2-6), through the hook
    meetings_refreshed=meetings_refreshed,
    # A company's current Research report, for the Strategy meeting's win plan (PLAN-V38 T6-1)
    research_reports=RESEARCH_REPORTS,
    # A deleted person's day plans, call tips and week summaries go (PLAN-V41 T1-5)
    person_deleted=person_deleted,
)
