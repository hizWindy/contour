"""Companies' part of `engine ai-check` (PLAN-V31 choice 13, T1-6): the tasks it tries, and the
sample requests for the deal review and call prep, built from the local HubSpot copy as the two
tasks build them. Free: it only reads the database. The setups and the grading are in
core/ai_check.py.

- **Deal review:** the open deals changed last in HubSpot, newest first, each with its facts pack
  and prompt as a review of it sends them. Research reports are in, as for a person with the
  Research tick: the Platform admin, who runs the check, may see them. Since PLAN-V40 that is
  the review's new form (the verdict, its reasons, what doesn't match, and questions for the
  owner), with both scores and the field ages among the facts. `engine ai-check --task
  deal_review` runs it alone, with the setup "Claude Opus 5.5, high" among the five (PLAN-V40
  choice 14, T2-4).
- **Call prep:** the companies called last, each with the person on its last call (the
  switchboard when that call names nobody), as call prep's request without the web: the script
  from what we know, with the team's style notes and tone. Its row in Admin's AI tasks is "Call
  prep (script)". The request with the web isn't sampled: its searches would differ from setup to
  setup, so the grades would compare the searches, not the setups (TBC whether it needs a test of
  its own).
- **The seven AI helpers** (PLAN-V41 T3-9), for `engine ai-check --own`: 5 samples of each, sent
  once, with the setup the helper has in Admin's AI tasks. `ai_check_helpers.py` makes the samples.

All follow `hubspot_names_to_claude_ok` as the tasks do: with it off, the prompts hide the names.
"""

from datetime import UTC, datetime

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import ai_check_helpers as helpers
from apps.companies import store
from apps.companies.ai_tasks import (
    APP,
    CALL_TIPS,
    DAY_PLAN,
    DEAL_REVIEW,
    PREP_SCRIPT,
    PREP_WEB,
    PROMISES,
    TEAM_SUMMARY,
    THANK_YOU,
    WEEK_SUMMARY,
    WEEKLY_FILL,
)
from apps.companies.call_tips import CallTipsAnswer
from apps.companies.day_plan import DayPlanAnswer
from apps.companies.deals import review
from apps.companies.deals import store as deal_store
from apps.companies.deals.checks import MELBOURNE
from apps.companies.facts import build_facts, report_rules
from apps.companies.prep import SYSTEM as PREP_SYSTEM
from apps.companies.prep import PrepAnswer, PrepContext, script_prompt
from apps.companies.promises import PromisesAnswer
from apps.companies.script_notes import notes_for_prompt
from apps.companies.team_summary import SummaryAnswer
from apps.companies.thank_you import ThankYouAnswer
from apps.companies.tones import tone_for
from apps.companies.week_summary import WeekSummaryAnswer
from apps.companies.weekly_fill import FillAnswer
from core.ai_check import AICheck, SampleMaker, SampleRequest
from core.ai_tasks import AITask, ai_task_settings
from core.config import Settings


async def deal_samples(
    session: AsyncSession, settings: Settings, count: int
) -> list[SampleRequest]:
    """At most `count` deal reviews, as `ReviewRunner` builds them."""
    now = datetime.now(UTC)
    today = now.astimezone(MELBOURNE).date()
    names_ok = settings.hubspot_names_to_claude_ok
    instructions = review.prompt()
    samples: list[SampleRequest] = []
    for deal_id in await deal_store.latest_active(session, count):
        pack = await review.build_pack(
            session,
            deal_id,
            now=now,
            quiet_days=settings.today_quiet_days,
            reports=True,
            hidden=report_rules(settings).hidden,
        )
        if pack is None:
            continue
        text = review.review_prompt(pack, names_ok=names_ok, today=today)
        samples.append(SampleRequest(pack.company_name, instructions.text, text))
    return samples


async def prep_samples(
    session: AsyncSession, settings: Settings, count: int
) -> list[SampleRequest]:
    """At most `count` call preps without the web, as `PrepRunner` builds them for the morning
    search ahead: the team's style notes and tone, and no project's leads."""
    now = datetime.now(UTC)
    report = report_rules(settings)
    context = PrepContext(
        hooks=[],
        names_ok=settings.hubspot_names_to_claude_ok,
        cap_usd=settings.prep_cap_usd,
        max_searches=settings.prep_max_searches,
        reuse_days=settings.prep_reuse_days,
        web_task=ai_task_settings(settings, PREP_WEB),
        script_task=ai_task_settings(settings, PREP_SCRIPT),
        trigger="search_ahead",
        report=report,
    )
    style = await notes_for_prompt(session, None, with_mine=False)
    tone = await tone_for(session, None, with_mine=False)
    samples: list[SampleRequest] = []
    for key, contact_id in await store.called_last(session, count):
        pack = await build_facts(session, key, contact_id, [], now, report=report)
        if pack is None:
            continue
        text = script_prompt(pack, context, style=style, tone=tone)
        samples.append(SampleRequest(pack.company.name, PREP_SYSTEM, text))
    return samples


def _helper(task: AITask, form: type[BaseModel], samples: SampleMaker) -> AICheck:
    """One of the AI helpers, which `--own` tries."""
    return AICheck(
        app=APP,
        task=task.key,
        name=task.name,
        form=form,
        max_continues=1,
        samples=samples,
        helper=True,
    )


AI_CHECKS: tuple[AICheck, ...] = (
    AICheck(
        app=APP,
        task=DEAL_REVIEW.key,
        name=DEAL_REVIEW.name,
        form=review.DealReviewAnswer,
        max_continues=1,
        samples=deal_samples,
    ),
    AICheck(
        app=APP,
        task=PREP_SCRIPT.key,
        name=PREP_SCRIPT.name,
        form=PrepAnswer,
        max_continues=1,
        samples=prep_samples,
    ),
    _helper(WEEK_SUMMARY, WeekSummaryAnswer, helpers.week_summary_samples),
    _helper(PROMISES, PromisesAnswer, helpers.promise_samples),
    _helper(THANK_YOU, ThankYouAnswer, helpers.thank_you_samples),
    _helper(DAY_PLAN, DayPlanAnswer, helpers.day_plan_samples),
    _helper(WEEKLY_FILL, FillAnswer, helpers.weekly_fill_samples),
    _helper(TEAM_SUMMARY, SummaryAnswer, helpers.team_summary_samples),
    _helper(CALL_TIPS, CallTipsAnswer, helpers.call_tips_samples),
)
