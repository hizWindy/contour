"""Research one company inside a run: the work of the graph's `research` step.

In order, for each company:
1. Wait for a place (the run's research gate, `run_company_concurrency` at once).
2. Already researched in this run? (a resume, or the same name twice) Then nothing more: no event,
   no cost. The lead id is fixed by the run and the company, so this is a plain lookup.
3. A HubSpot name (the watchlist) waits for Levi's OK: `company_skipped` if it is off. A goal of
   good leads never skips a company: it is a number to report against (`goal.py`, PLAN-V20).
4. A Find new leads run's company found on the web: one live HubSpot search for its website's
   domain (`hubspot_live.py`, PLAN-V36 T2-2). A hit is left out, counted, and said once at the
   run's end; its fresh signs stay on the company (`new_signs.py`, T2-4). HubSpot down: the run
   carries on with the copy.
5. Count the company against `max_companies`, and hold the company cap in the run budget. When
   the run's money is used up, the run stops cleanly (`cap_reached`) and the rest is skipped.
6. Save discovery's signals to memory under the name being researched (research then reads them).
7. `company_started`, research, `company_done`. One company failing never stops the others:
   `company_failed` with a plain reason (the details go to the log). Claude being down
   (`ClaudeUnavailable`) and a cancel stop the whole run.
8. A good lead in a tier 1 or tier 2 industry: one cheap Claude web search names up to 5 rivals in
   its city, saved for a later run (PLAN-V9 B5). It is paid from the same company hold, and a
   problem with it never changes the lead.
The hold ends in a `finally` with what the company really cost.
"""

import logging
import uuid
from decimal import Decimal
from typing import Any

from apps.lead_finder.context import OnFinding, ResearchContext, StepModels
from apps.lead_finder.coresignal_company import is_core_signal_link
from apps.lead_finder.found_by import found_by_words
from apps.lead_finder.hubspot_live import LIVE_REASON, LiveHit
from apps.lead_finder.new_signs import LeftOut, keep_signs
from apps.lead_finder.params import CompanyParams
from apps.lead_finder.research import (
    APP,
    LeadCard,
    ResearchRequest,
    known_note_urls,
    lead_of_run,
    newest_reset,
    research_company,
    save_after_error,
)
from apps.lead_finder.rivals import RIVALS_PROMPT_VERSION, find_rivals, save_rivals, wants_rivals
from apps.lead_finder.sanitize import clean_city, one_line, safe_http_url
from apps.lead_finder.scoring import city_of, parse_date, priority_sector
from apps.lead_finder.sources import tool_of
from apps.lead_finder.steps.choose import OVER_LIMIT_REASON
from apps.lead_finder.steps.plan import run_cities
from apps.lead_finder.steps.state import CompanyTask, RunCtx, day_of, signals_of
from apps.lead_finder.tables import company_key
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import ClaudeUnavailable, Reply
from core.config import Settings
from core.hubspot.meetings import without_contact_details
from core.logs import scrub
from core.memory.service import Note, remember_many
from core.runs.schemas import (
    FINDING_QUESTION_MAX,
    FINDING_TEXT_MAX,
    CompanyDoneData,
    CompanyFailedData,
    CompanySkippedData,
    CompanyStartedData,
    FindingData,
)
from core.searches.service import log_reply

log = logging.getLogger(__name__)

NOT_APPROVED = "HubSpot names are not approved"
CAP_REACHED = "the run's cost limit is reached"
RESEARCH_FAILED = "Research failed because of an unexpected error. The details are in the log."
SIGNAL_MAX_CHARS = 400


def outcome(task: CompanyTask, status: str, **more: Any) -> dict[str, Any]:
    """What the step adds to the state for one company. JSON only."""
    return {"name": task["name"], "key": company_key(task["name"]), "status": status, **more}


async def _skip(run: RunCtx, task: CompanyTask, reason: str) -> dict[str, Any]:
    run.run.totals.counts.skipped += 1
    await run.run.emit_event(CompanySkippedData(name=task["name"], reason=reason))
    return outcome(task, "skipped", reason=reason)


async def _in_hubspot_now(run: RunCtx, task: CompanyTask) -> LiveHit | None:
    """The live check (PLAN-V36 T2-2): only a company the run found on the web, never a test."""
    if run.live is None or task["origin"] != "web" or task["is_test"]:
        return None
    return await run.live.in_hubspot(task["website"])


def _place_searched(run: RunCtx, task: CompanyTask) -> str | None:
    """When no page said a found company's city: the run's city whose search found it, so the
    research looks at its office there first (PLAN-V36 T2-5). None for a national run (its
    "Australia" is no city), a feed's company, and any run but Find new leads."""
    found = task.get("found_by")
    place = found.get("place") if found else None
    if run.run.mode != "discovery" or not isinstance(place, str):
        return None
    return clean_city(place, run_cities(run.run.params, run.rules))


def _hubspot_names_approved(run: RunCtx) -> bool:
    """Levi's OK to send HubSpot names to Claude. It lives only in engine/.env and changes only
    with a restart, so the settings the run started with are the settings now (a resume after a
    restart reads them again)."""
    return run.run.settings.hubspot_names_to_claude_ok


async def save_signals(run: RunCtx, task: CompanyTask) -> int:
    """Discovery's signals become memory notes about the company, under the name being
    researched, so research reads them first. A link already noted is not saved again. A signal
    from a property tool's feed is never a note (PLAN-V16 T1-8): notes go to Claude, and the tools'
    facts reach Claude only as hints, while their switch allows it. The research adds its sign
    itself (`property.record_signs`). Nor is one from Core Signal's numbers (PLAN-V30 T2-2): the
    research adds its sign too (`with_trigger_signs`). After a Reset of the company's newest lead,
    only the notes saved since count as known (PLAN-V34 choice 2), so the research, which reads
    only those, still gets discovery's signals."""
    signals = signals_of(task)
    if not signals:
        return 0
    async with run.run.session() as session:
        reset = await newest_reset(session, company_key(task["name"]))
        known = await known_note_urls(session, task["name"], since=reset)
        notes = []
        for signal in signals:
            if signal.url in known or not safe_http_url(signal.url):
                continue
            if tool_of(signal.url, run.rules.criteria) is not None:
                continue
            if is_core_signal_link(signal.url):
                continue
            known.add(signal.url)
            notes.append(
                Note(
                    content=one_line(signal.what_happened, SIGNAL_MAX_CHARS),
                    subject=task["name"],
                    url=signal.url,
                    source_date=parse_date(signal.published or signal.date),
                    meta={
                        "origin": "discovery",
                        "angle": "discovery",
                        "trigger_id": signal.trigger_id,
                        "run_id": str(run.run.run_id),
                    },
                )
            )
        await remember_many(session, run.run.embedder, notes, app=APP, kind="source_note")
        await session.commit()
    return len(notes)


async def _rivals(
    run: RunCtx, card: LeadCard, task: CompanyTask, spent: Decimal, on_reply: Any
) -> int:
    """Finds and saves the rivals of a good lead in a booming industry (PLAN-V9 B5). Returns how
    many were saved. Paid from what is left of the company's hold; a problem is logged, never
    raised, except Claude being down or the daily limit (the run stops for those anyway)."""
    ctx = run.run
    rules = run.rules
    place = card.facts.city.value if isinstance(card.facts.city.value, str) else task["city"]
    city = city_of(place, rules) if place else None
    signs = [score.trigger.id for score in card.triggers]
    # The sector the lead counts in: a competitor is in none, even after an override (T1-2)
    sector = priority_sector(card.facts, rules)
    if not wants_rivals(rules, card.result, sector, city, signs):
        return 0
    assert city is not None  # wants_rivals says no without a city
    left = ctx.caps.company_cap_usd - spent
    budget = Budget(
        max(left, Decimal(0)),
        rules.criteria.rivals.max_searches,
        request_reserve_usd=min(ctx.settings.request_reserve_usd, max(left, Decimal(0))),
    )
    industry = card.facts.industry.value if isinstance(card.facts.industry.value, str) else None
    try:
        found = await find_rivals(
            ctx.claude,
            rules,
            ctx.settings,
            company=card.company,
            industry=industry,
            city=city,
            budget=budget,
            on_reply=on_reply,
        )
    except (ClaudeUnavailable, BudgetSpent):
        raise
    except Exception as error:
        log.warning(
            "rivals_failed", extra={"run_id": str(ctx.run_id), "kind": type(error).__name__}
        )
        return 0
    async with ctx.session() as session:
        if found.reply is not None:
            log_reply(
                session,
                found.reply,
                app=APP,
                step="rivals",
                job_id=card.id,
                run_id=ctx.run_id,
                subject=card.company,
                prompt_version=RIVALS_PROMPT_VERSION,
            )
        saved = await save_rivals(session, card.id, card.company, city, found.rivals)
        await session.commit()
    for problem in found.problems:
        log.info("rivals_problem", extra={"run_id": str(ctx.run_id), "problem": problem})
    return saved


def deep_research(run: RunCtx, settings: Settings) -> bool:
    """The Assistant's research searches with Quick Deep Research's loop while
    `assistant_research_style` is `deep` (PLAN-V27 choice 25). Every other run keeps the angles."""
    params = run.run.params
    return (
        isinstance(params, CompanyParams)
        and params.from_assistant
        and settings.assistant_research_style == "deep"
    )


def findings_of(run: RunCtx, name: str) -> OnFinding | None:
    """A run the Assistant started sends each finding as it arrives (PLAN-V27 choice 19), for
    its progress. Other runs send none, so their feed stays as it is."""
    params = run.run.params
    if not isinstance(params, CompanyParams) or not params.from_assistant:
        return None

    async def found(text: str, url: str, next_question: str | None) -> None:
        # One plain line each, never an email address or a phone number, whoever sends it
        line = one_line(without_contact_details(text), FINDING_TEXT_MAX)
        question = one_line(without_contact_details(next_question or ""), FINDING_QUESTION_MAX)
        if not line:
            return
        await run.run.emit_event(
            FindingData(
                company=name,
                text=line,
                source_url=url if safe_http_url(url) else None,
                next_question=question or None,
            )
        )

    return found


async def research_one(run: RunCtx, task: CompanyTask) -> dict[str, Any]:
    """Research one company of the run (the module text has the steps)."""
    ctx = run.run
    name = task["name"]
    key = company_key(name)
    async with ctx.research_gate:
        async with ctx.session() as session:
            existing = await lead_of_run(session, ctx.run_id, key)
        if existing is not None:
            return outcome(task, "done", lead_id=str(existing.id), result=existing.result)
        if run.stop_reason is not None:
            return await _skip(run, task, run.stop_reason)
        # A HubSpot name goes to Claude only with Levi's OK, unless a person asked for this
        # company by name (PLAN-V29 choice 17). Signal Hire keeps its own switch either way.
        if (
            task["origin"] == "hubspot"
            and not task.get("asked", False)
            and not _hubspot_names_approved(run)
        ):
            return await _skip(run, task, NOT_APPROVED)
        hit = await _in_hubspot_now(run, task)
        if hit is not None:
            ctx.totals.counts.skipped += 1  # said once, as a count, at the run's end
            # Its fresh signs stay on the company (PLAN-V36 T2-4): "New sign" on Companies
            await keep_signs(
                ctx.session,
                ctx.embedder,
                [LeftOut(hit.hubspot_id, hit.name or task["name"], signals_of(task))],
                rules=run.rules,
                today=day_of(task["today"]),
                run_id=ctx.run_id,
            )
            return outcome(task, "skipped", reason=LIVE_REASON)
        if not ctx.budget.start_company():
            return await _skip(run, task, OVER_LIMIT_REASON)
        hold = await ctx.budget.acquire(ctx.caps.company_cap_usd)
        if not hold:
            await run.stop(
                "run_cost", f"The run reached its limit of US${ctx.caps.run_cap_usd:.2f}"
            )
            return await _skip(run, task, CAP_REACHED)

        spent = Decimal(0)

        def on_reply(reply: Reply[Any]) -> None:
            nonlocal spent
            spent += reply.cost_usd
            ctx.totals.add_reply(reply)

        context: ResearchContext | None = None
        request: ResearchRequest | None = None
        try:
            await save_signals(run, task)
            found_by = task.get("found_by")  # what found it (PLAN-V34 T2-4)
            await ctx.emit_event(
                CompanyStartedData(
                    name=name,
                    origin=task["origin"],
                    found_by=found_by_words(found_by, run.rules),
                )
            )
            settings = ctx.settings
            context = ResearchContext(
                run_id=ctx.run_id,
                origin=task["origin"],
                hubspot_id=task["hubspot_id"],
                is_test=task["is_test"],
                signals=signals_of(task),
                on_reply=on_reply,
                models=StepModels(
                    discover=settings.model_for("discover"),
                    search=settings.model_for("search"),
                    extract=settings.model_for("extract"),
                    why=settings.model_for("why"),
                ),
                blocked_domains=tuple(run.rules.criteria.source_domains.blocked),
                company_cap_usd=ctx.caps.company_cap_usd,
                signalhire_credits=run.signalhire_credits,
                coresignal_credits=run.coresignal_credits,
                focus=task.get("focus", "growth"),  # tenure: the lease and tenure run (C2)
                on_finding=findings_of(run, name),
                deep=deep_research(run, settings),
                found_by=found_by,
            )
            request = ResearchRequest(
                company=name,
                city=task["city"] or _place_searched(run, task),
                website=task["website"],
                use_memory=not task["recheck"],
            )
            async with ctx.session() as session:
                card = await research_company(
                    session,
                    ctx.embedder,
                    ctx.claude,
                    run.rules,
                    settings,
                    request,
                    day_of(task["today"]),
                    context,
                )
            if not task["is_test"]:
                await _rivals(run, card, task, spent, on_reply)
        except ClaudeUnavailable:
            raise  # Claude is down: the whole run stops (failed), and can be resumed
        except BudgetSpent as stop:  # the daily limit: nothing more can be sent today
            await run.stop("daily", str(stop) or "Claude's daily limit is reached")
            return await _skip(run, task, "Claude's daily limit is reached")
        except Exception as error:
            error_id = uuid.uuid4().hex[:12]
            log.error(
                "company_research_failed",
                extra={
                    "run_id": str(ctx.run_id),
                    "error_id": error_id,
                    "kind": type(error).__name__,
                    "detail": scrub(str(error))[:500],
                },
            )
            ctx.totals.counts.failed += 1
            await ctx.emit_event(
                CompanyFailedData(name=name, reason=f"{RESEARCH_FAILED} ({error_id})")
            )
            # The lead keeps the sign discovery found it with (PLAN-V21 T1-8)
            kept = None
            if context is not None and request is not None:
                async with ctx.session() as session:
                    kept = await save_after_error(
                        session,
                        ctx.embedder,
                        run.rules,
                        ctx.settings,
                        request,
                        day_of(task["today"]),
                        context,
                        error_id,
                    )
            if kept is not None:
                return outcome(task, "failed", lead_id=str(kept.id), error_id=error_id)
            return outcome(task, "failed", error_id=error_id)
        finally:
            hold.release(spent)

        counts = ctx.totals.counts
        counts.researched += 1
        counts.by_result[card.result] = counts.by_result.get(card.result, 0) + 1
        await ctx.emit_event(
            CompanyDoneData(
                name=name,
                lead_id=card.id,
                result=card.result,
                score=card.score,
                cost_usd=card.research.cost_usd,
                hubspot_status=card.hubspot.status,
                origin=task["origin"],
                tier=card.tier,
            )
        )
        return outcome(task, "done", lead_id=str(card.id), result=card.result)
