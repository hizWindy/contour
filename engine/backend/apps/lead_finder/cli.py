"""The `lead-finder` command: research one company, or run the test set.

Run it from engine/backend:
    uv run lead-finder research "Culture Amp" --city Melbourne
    uv run lead-finder testset --yes
    uv run lead-finder rejudge
    uv run lead-finder rejudge --save --yes
    uv run lead-finder headcount "Culture Amp" --city Melbourne --yes
    uv run lead-finder forms
    uv run lead-finder refill --yes
    uv run lead-finder why-now --lead <id> --lead <id> --yes
    uv run lead-finder compare-research --yes
    uv run lead-finder coresignal-check [website ...] [--yes]
The first two spend money on Claude. Every request is in the search log. `rejudge` is free: it
judges the saved leads again with the current rules, from their cards, and saves nothing.
`rejudge --save --yes` also saves the new result, score, tier and confidence on each lead
(PLAN-V16 T1-6). It changes saved leads, so it needs `--yes`. While Core Signal is on, both judge
with the newest saved snapshot of each lead's website, so its growth sign can go as well as come
(PLAN-V30 choice 13; read free, Core Signal is never asked).
`why-now` writes the lead card's Why now for saved leads, from their cards and notes: no web
search, one short Claude request a lead (PLAN-V12 C3). Without `--yes` it lists the leads and the
estimated cost, and spends nothing.
`headcount` reads Signal Hire's numbers for one company (1 company credit, plus 2 searches from
the daily quota). It needs SIGNALHIRE_API_KEY in engine/.env, and uses no database.
`forms` checks that every answer form Claude gets is under Anthropic's limits for strict forms
(free). With `--live --yes` it also sends each form to Claude once, at low effort (a few cents).
`compare-research` (PLAN-V27 T5-2) runs today's research and Quick Deep Research's loop on the
10 test companies, with memory off, and prints the facts, signs, cost and times of each. It spends
money (at most US$20), so it needs `--yes`, on Al-khair's word.
`refill` fills the answer form again for the leads whose form failed, from the notes memory
keeps: no web search, about US$0.35 a lead, two requests (PLAN-V4 B5, PLAN-V20).
`coresignal-check` (PLAN-V30 T1-4) checks Core Signal's real answers on this plan: free unless
`--yes`, which reads up to 5 websites given (14 credits each), a made-up one for a 404 (free) and
one job ad (1 credit): at most 71 credits, within the month's budget. The websites must not be
HubSpot companies: one in our HubSpot copy is refused while CORESIGNAL_HUBSPOT_OK is off. It says
Core Signal's own credits left before and after the free part, and prints counts and shapes only:
never a company's name, website or numbers (core/coresignal/probe.py).
"""

import argparse
import asyncio
import sys
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel
from sqlalchemy.exc import OperationalError

from apps.lead_finder.context import ResearchContext
from apps.lead_finder.fields import AngleNotes, Candidates, CompanyCoreForm, CompanyExtrasForm
from apps.lead_finder.headcount import HeadcountReading, describe_reading, read_headcount
from apps.lead_finder.property import hidden_sources
from apps.lead_finder.rejudge import Rejudged, newest_snapshots, rejudge, save_rejudged, table
from apps.lead_finder.research import (
    LeadCard,
    ResearchRequest,
    hubspot_name_may_go,
    refill_lead,
    research_company,
    why_now_for_lead,
)
from apps.lead_finder.rules import load_rules
from apps.lead_finder.sources import FACT_FIELDS
from apps.lead_finder.sourcing import SOURCE_NAMES
from apps.lead_finder.testing import load_testset
from apps.lead_finder.why import WhyNowAnswer, estimate_usd, facts_sheet, why_input, why_skip
from core import demo
from core.claude.client import ClaudeError, close_claude, configure_claude, get_claude
from core.claude.forms import OPTIONAL_FIELDS_LIMIT, UNION_FIELDS_LIMIT, form_size
from core.cli import DATABASE_DOWN, migrate
from core.config import get_settings
from core.logs import setup_logging
from core.runtime import loop_factory
from core.signalhire.client import HttpSignalHire, SignalHireError, get_signalhire


def unknown_facts(card: LeadCard) -> list[str]:
    return [name for name in FACT_FIELDS if getattr(card.facts, name).value is None]


def describe(card: LeadCard) -> str:
    lines = [
        f"{card.company}: {card.result.replace('_', ' ')}, score {card.score}",
        f"  {card.summary}",
        f"  Why: {card.why_it_fits}",
    ]
    for trigger in card.triggers:
        t = trigger.trigger
        lines.append(f"  Trigger: {t.what_happened} ({t.date or 'no date'}) {t.source_url}")
    lines.append(f"  Contact: {card.contact_role or 'unknown'}")
    lines += [
        f"  Decision maker: {person.name}, {person.role} {person.source_url}"
        for person in card.facts.decision_makers
    ]
    lines.append(f"  Opening line: {card.opening_line or '-'}")
    lines += why_lines(card)
    lines.append(f"  Unknown: {', '.join(unknown_facts(card)) or 'nothing'}")
    lines += [f"  From Signal Hire: {note}" for note in card.from_signalhire]
    for entry in card.fact_sources:
        said = "".join(f"; {SOURCE_NAMES[o.source]} says {o.value}" for o in entry.others)
        lines.append(f"  {entry.fact}: used {SOURCE_NAMES[entry.used]}{said}")
        if entry.conflict:
            lines.append(f"  Check: {entry.conflict}")
    lines += [f"  Removed: {item}" for item in card.dropped]
    lines += [f"  Problem: {item}" for item in card.problems]
    cost = card.research
    memory = (
        f", from memory: {', '.join(cost.angles_from_memory)}" if cost.angles_from_memory else ""
    )
    lines.append(
        f"  Cost: US${cost.cost_usd:.4f} of ${cost.cap_usd} cap, "
        f"{cost.web_searches} searches, {cost.claude_requests} Claude requests{memory}"
    )
    lines.append(f"  Lead id: {card.id}")
    return "\n".join(lines)


def why_lines(card: LeadCard) -> list[str]:
    """The card's Why now (PLAN-V12), or why it has none."""
    why = card.why_now
    if why is None:
        reason = card.why_now_skipped or "an older lead"
        return [f"  Why now: not written ({reason.replace('_', ' ')})"]
    lines = [f"  Why now ({why.confidence} confidence): {why.reason or '(removed by the check)'}"]
    if why.likely_next:
        lines.append(f"  Likely next: {why.likely_next}")
    lines += [
        f"  When: {why.when.text}",
        f"  Size: {why.size.text}",
        f"  Missing: {'; '.join(why.missing) or 'nothing key'}",
    ]
    lines += [f'  Ask: "{question}"' for question in why.ask]
    lines += [f"  Why now link: {link}" for link in why.links]
    lines += [f"  Why now check removed: {item}" for item in why.dropped]
    lines.append(f"  Why now cost: US${why.cost_usd:.4f} ({why.model})")
    return lines


async def _research(requests: list[ResearchRequest], *, is_test: bool = False) -> list[LeadCard]:
    """Researches each company in turn. `is_test`: the test set's, so each lead is a test lead,
    which Results hides and the rules ignore, like a test set run's (PLAN-V34 choice 12)."""
    from core.db.engine import get_engine, get_sessionmaker
    from core.memory.embedder import get_embedder

    settings = get_settings()
    claude = get_claude()
    context = ResearchContext(is_test=is_test)
    cards = []
    try:
        async with get_sessionmaker()() as session:
            for request in requests:
                card = await research_company(
                    session,
                    get_embedder(),
                    claude,
                    load_rules(),
                    settings,
                    request,
                    context=context,
                )
                print(describe(card), end="\n\n", flush=True)
                cards.append(card)
    finally:
        await get_engine().dispose()
    return cards


async def _compare() -> int:
    from apps.lead_finder.compare import compare, table
    from core.db.engine import get_engine, get_sessionmaker
    from core.memory.embedder import get_embedder

    testset = load_testset()
    requests = [
        ResearchRequest(company=c.name, city=c.city, website=c.website) for c in testset.companies
    ]
    try:
        async with get_sessionmaker()() as session:
            measured, stopped = await compare(
                session, get_embedder(), get_claude(), load_rules(), get_settings(), requests
            )
    finally:
        await get_engine().dispose()
    print(table(measured))
    if stopped:
        print(stopped)
    return 0


async def _relabel(*, write: bool) -> str:
    from apps.lead_finder.relabel import describe, relabel
    from core.db.engine import get_engine, get_sessionmaker

    try:
        async with get_sessionmaker()() as session:
            result = await relabel(session, write=write)
    finally:
        await get_engine().dispose()
    return describe(result, written=write)


async def _rejudge() -> list[Rejudged]:
    """The saved leads, judged again with the current rules. Reads only: no migration, no save.
    It selects the card, not the whole row, so it also works on a database not yet migrated."""
    from sqlalchemy import select

    from apps.lead_finder.tables import Lead
    from core.db.engine import get_engine, get_sessionmaker

    rules, today = load_rules(), datetime.now(ZoneInfo("Australia/Melbourne")).date()
    try:
        async with get_sessionmaker()() as session:
            rows = (
                await session.execute(
                    select(
                        Lead.id,
                        Lead.company,
                        Lead.result,
                        Lead.score,
                        Lead.card,
                        Lead.domain,
                    )
                    .where(Lead.is_test.is_(False))
                    .order_by(Lead.created_at)
                )
            ).all()
            # Core Signal's newest numbers, read free (PLAN-V30 choice 13)
            snapshots = await newest_snapshots(
                session, [(row.id, row.domain, row.card) for row in rows], rules
            )
            return [
                rejudge(
                    row.company,
                    row.result,
                    row.score,
                    row.card,
                    rules,
                    today,
                    snapshot=snapshots.get(row.id),
                )
                for row in rows
            ]
    finally:
        await get_engine().dispose()


async def _rejudge_and_save() -> list[Rejudged]:
    """The saved leads, judged again and saved with their new verdict (PLAN-V16 T1-6)."""
    from apps.lead_finder.rules import load_rules as rules_now
    from core.db.engine import get_engine, get_sessionmaker

    rules, today = rules_now(), datetime.now(ZoneInfo("Australia/Melbourne")).date()
    try:
        async with get_sessionmaker()() as session:
            return await save_rejudged(session, rules, today)
    finally:
        await get_engine().dispose()


async def _read_headcount(client: HttpSignalHire, args: argparse.Namespace) -> HeadcountReading:
    async with client:
        return await read_headcount(
            client,
            company=args.company,
            website=args.website,
            city=args.city,
            location=args.location,
        )


def _headcount(args: argparse.Namespace) -> int:
    """Signal Hire's numbers for one company. Uses no database, so it never migrates."""
    if not args.yes:
        print(
            "This uses 1 Signal Hire company credit and 2 searches from the daily quota. "
            "Add --yes to go ahead."
        )
        return 1
    client = get_signalhire()
    if client is None:
        print("SIGNALHIRE_API_KEY is not set in engine/.env.", file=sys.stderr)
        return 1
    reading = asyncio.run(_read_headcount(client, args), loop_factory=loop_factory())
    print(describe_reading(reading))
    return 0


# The answer forms Claude gets, with the kind of step that sends each one.
FORMS: dict[str, tuple[Literal["search", "extract", "discover", "why"], type[BaseModel]]] = {
    "search notes": ("search", AngleNotes),
    "company facts": ("extract", CompanyCoreForm),
    "company extras": ("extract", CompanyExtrasForm),
    "discovery": ("discover", Candidates),
    "why now": ("why", WhyNowAnswer),
}
FORM_CHECK_SYSTEM = (
    "This request only checks that an answer form is accepted. Fill in the form for a made-up "
    "company, Example Pty Ltd, with as little as the form allows: empty lists, null or empty text."
)


def _forms(args: argparse.Namespace) -> int:
    """Each form's size against Anthropic's limits. Free. `--live --yes` also sends each once."""
    ok = True
    for name, (_, form) in FORMS.items():
        size = form_size(form)
        ok = ok and size.within_limits
        print(
            f"{name}: {size.union_fields} of {UNION_FIELDS_LIMIT} null-or-value fields, "
            f"{size.optional_fields} of {OPTIONAL_FIELDS_LIMIT} optional fields, "
            f"{size.characters:,} characters: {'ok' if size.within_limits else 'TOO COMPLEX'}"
        )
    if not args.live:
        return 0 if ok else 1
    if not args.yes:
        print("This sends each form to Claude once, at low effort (a few cents). Add --yes.")
        return 1
    return asyncio.run(_forms_live(), loop_factory=loop_factory())


async def _forms_live() -> int:
    settings = get_settings()
    configure_claude(settings)
    claude = get_claude()
    refused = 0
    try:
        for name, (step, form) in FORMS.items():
            try:
                reply = await claude.ask(
                    system=FORM_CHECK_SYSTEM,
                    prompt="Fill in the form.",
                    form=form,
                    model=settings.model_for(step),
                    effort="low",
                )
            except ClaudeError as error:
                refused += 1
                print(f"{name}: REFUSED. {error.title}. {error.detail}")
                continue
            print(f"{name}: accepted by {reply.model} (US${reply.cost_usd:.4f})")
    finally:
        await close_claude()
    return 1 if refused else 0


# One form fill was US$0.25 (measured on 2 Nov 2026, PLAN-V4 B1). It is two requests now (PLAN-V20):
# the main form as before and a second one for 5 facts, whose answer is short. Our guess is US$0.35
# until the first refill on live data shows the real figure (TBC).
REFILL_COST_USD = Decimal("0.35")


async def _failed_leads() -> list[tuple[uuid.UUID, str]]:
    """The leads whose answer form failed, oldest first: their id and company."""
    from sqlalchemy import select

    from apps.lead_finder.tables import Lead
    from core.db.engine import get_engine, get_sessionmaker

    try:
        async with get_sessionmaker()() as session:
            rows = await session.execute(
                select(Lead.id, Lead.company)
                .where(Lead.card["form_failed"].as_boolean().is_(True))
                .order_by(Lead.created_at)
            )
            return [(lead_id, company) for lead_id, company in rows.all()]
    finally:
        await get_engine().dispose()


async def _refill(leads: list[tuple[uuid.UUID, str]]) -> Decimal:
    """Fills each lead's form again, one at a time. Prints a line each, returns the cost."""
    from core.db.engine import get_engine, get_sessionmaker
    from core.memory.embedder import get_embedder

    settings, rules, claude = get_settings(), load_rules(), get_claude()
    spent = Decimal(0)
    try:
        for lead_id, company in leads:
            async with get_sessionmaker()() as session:
                card = await refill_lead(session, get_embedder(), claude, rules, settings, lead_id)
            if card is None:
                print(f"{company}: skipped, memory has no fresh notes about it", flush=True)
                continue
            if card.form_failed:
                print(f"{company}: the form failed again. {'; '.join(card.problems)}", flush=True)
                continue
            known = len(FACT_FIELDS) - len(unknown_facts(card))
            print(
                f"{company}: {card.result.replace('_', ' ')}, score {card.score}, "
                f"{known} of {len(FACT_FIELDS)} facts found",
                flush=True,
            )
            spent += card.research.cost_usd
    finally:
        await get_engine().dispose()
    return spent


def _refill_command(args: argparse.Namespace) -> int:
    """Lists the leads whose form failed and what refilling them costs; `--yes` refills them."""
    leads = asyncio.run(_failed_leads(), loop_factory=loop_factory())
    if not leads:
        print("No lead has missing facts. Nothing to refill.")
        return 0
    names = ", ".join(company for _, company in leads)
    if not args.yes:
        print(
            f"{len(leads)} leads have missing facts: {names}. Filling their forms again from the "
            f"notes memory keeps costs about US${REFILL_COST_USD} each, about "
            f"US${REFILL_COST_USD * len(leads):.2f} in all, and no web searches. Add --yes."
        )
        return 1
    asyncio.run(_refill(leads), loop_factory=loop_factory())
    return 0


@dataclass(frozen=True)
class WhyNowItem:
    """A saved lead the `why-now` command was asked about, and what it will do with it."""

    lead_id: uuid.UUID
    company: str
    result: str
    action: str  # "write", "write again", or why it is skipped
    estimate_usd: Decimal  # 0 for a lead that is skipped
    cost_before: Decimal  # the lead's cost so far


WHY_SKIP_WORDS = {
    "drop": "skip: a Drop",
    "no_facts": "skip: its form failed, so it has no facts (refill it first)",
}


async def _why_now_leads(
    lead_ids: list[uuid.UUID], run_id: uuid.UUID | None
) -> tuple[list[WhyNowItem], list[uuid.UUID]]:
    """The leads asked for (by id, or every lead of a run), oldest first, each with what the
    command will do and its estimated cost. Also the ids no lead has. Reads only."""
    from sqlalchemy import select

    from apps.lead_finder.tables import Lead
    from core.db.engine import get_engine, get_sessionmaker

    settings, rules = get_settings(), load_rules()
    model = settings.model_for("why")
    hidden = hidden_sources(settings)  # what Claude never reads (PLAN-V16 T1-8)
    today = datetime.now(ZoneInfo("Australia/Melbourne")).date()
    query = select(Lead.id, Lead.company, Lead.origin, Lead.card).order_by(Lead.created_at)
    query = query.where(Lead.run_id == run_id if run_id is not None else Lead.id.in_(lead_ids))
    try:
        async with get_sessionmaker()() as session:
            rows = (await session.execute(query)).all()
    finally:
        await get_engine().dispose()
    items: list[WhyNowItem] = []
    for lead_id, company, origin, raw in rows:
        card = LeadCard.model_validate(raw)
        cost = card.research.cost_usd
        skipped = why_skip(card)
        words = WHY_SKIP_WORDS.get(skipped, f"skip: {skipped}") if skipped else None
        if not hubspot_name_may_go(origin, settings):
            words = "skip: its name came from HubSpot, and HubSpot names may not go to Claude yet"
        if words is not None:
            items.append(WhyNowItem(lead_id, company, card.result, words, Decimal(0), cost))
            continue
        sheet = facts_sheet(card.facts, card, rules, today, people=len(card.signalhire_people))
        estimate = estimate_usd(why_input(card, sheet, rules, today, hidden), model)
        action = "write again" if card.why_now is not None else "write"
        items.append(WhyNowItem(lead_id, company, card.result, action, estimate, cost))
    found = {item.lead_id for item in items}
    return items, [lead_id for lead_id in lead_ids if lead_id not in found]


async def _write_why_now(items: list[WhyNowItem]) -> Decimal:
    """Writes each lead's Why now, one at a time. Prints each, returns what they cost."""
    from core.db.engine import get_engine, get_sessionmaker

    settings, rules = get_settings(), load_rules()
    configure_claude(settings)
    claude = get_claude()
    spent = Decimal(0)
    try:
        for item in items:
            async with get_sessionmaker()() as session:
                card = await why_now_for_lead(session, claude, rules, settings, item.lead_id)
            if card is None:
                print(f"{item.company}: no such lead any more", flush=True)
                continue
            cost = card.research.cost_usd - item.cost_before
            spent += cost
            print(f"{item.company} (US${cost:.4f})", flush=True)
            print("\n".join(why_lines(card)), flush=True)
            problems = [line for line in card.problems if line.startswith("Why now")]
            print("".join(f"  Problem: {line}\n" for line in problems), flush=True)
    finally:
        await close_claude()
        await get_engine().dispose()
    return spent


def _why_now_command(args: argparse.Namespace) -> int:
    """Lists the leads and the estimated cost; `--yes` writes their Why now (PLAN-V12 C3)."""
    lead_ids: list[uuid.UUID] = args.lead or []
    if not lead_ids and args.run is None:
        print("Name at least one lead (--lead <id>), or a run (--run <id>).", file=sys.stderr)
        return 1
    found = asyncio.run(_why_now_leads(lead_ids, args.run), loop_factory=loop_factory())
    items, unknown = found
    for lead_id in unknown:
        print(f"{lead_id}: no such lead")
    model = get_settings().model_for("why")
    print(f"{'Company':<30} {'Result':<16} {'About US$':>9}  What happens")
    for item in items:
        print(f"{item.company[:30]:<30} {item.result:<16} {item.estimate_usd:>9.3f}  {item.action}")
    todo = [item for item in items if item.estimate_usd > 0]
    if not todo:
        print("Nothing to write.")
        return 1 if unknown else 0
    total = sum((item.estimate_usd for item in todo), Decimal(0))
    if not args.yes:
        print(
            f"Writing the Why now for {len(todo)} lead(s) with {model} costs about "
            f"US${total:.2f} in all (an estimate: the real cost goes in the search log). "
            "No web search. Add --yes to go ahead."
        )
        return 1
    spent = asyncio.run(_write_why_now(todo), loop_factory=loop_factory())
    print(f"Spent US${spent:.4f} on {len(todo)} lead(s), about US${total:.2f} estimated.")
    return 0


async def _coresignal_check(websites: list[str], pay: bool) -> int:
    """Core Signal's check (PLAN-V30 T1-4), with the month's use before and after. Every call is
    in the call log with the purpose `check`, within the month's budget. A website that is a
    company in our HubSpot copy is refused first, while HubSpot companies may not go to Core
    Signal (the one rule, core/coresignal/privacy.py)."""
    from core.coresignal.calls import newest_balance
    from core.coresignal.client import Heard, get_coresignal
    from core.coresignal.privacy import hubspot_domains
    from core.coresignal.probe import CheckRefused, refuse_hubspot, run_check
    from core.coresignal.usage import usage_of
    from core.db.engine import get_engine, get_sessionmaker

    settings = get_settings()
    heard: list[Heard] = []
    client = get_coresignal(settings, listen=heard.append)
    if client is None:
        print("CORESIGNAL_API_KEY is not set in engine/.env.", file=sys.stderr)
        return 1
    try:
        async with get_sessionmaker()() as session:
            in_copy = await hubspot_domains(session, websites)
            balance = await newest_balance(session)
        refuse_hubspot(websites, in_copy, settings)
    except CheckRefused as refused:
        print(str(refused), file=sys.stderr)
        await client.aclose()
        await get_engine().dispose()
        return 1

    async def month_words() -> str:
        async with get_sessionmaker()() as session:
            usage = await usage_of(
                session,
                budget=settings.coresignal_monthly_credits,
                now=datetime.now(ZoneInfo("Australia/Melbourne")),
                months=1,
            )
        return f"This month's Core Signal budget: {usage.words}"

    try:
        print(await month_words(), flush=True)
        async with client:
            report = await run_check(
                client,
                heard,
                websites,
                pay=pay,
                credits_before=balance[0] if balance is not None else None,
            )
        print(report.text(), flush=True)
        print(await month_words(), flush=True)
    finally:
        await get_engine().dispose()
    return 1 if report.stopped else 0


def _coresignal_check_command(args: argparse.Namespace) -> int:
    """Checks the websites first (never repeating one), then runs the check."""
    from core.coresignal.probe import CheckRefused, clean_websites, most_words

    try:
        websites = clean_websites(args.websites or [])
    except CheckRefused as refused:
        print(str(refused), file=sys.stderr)
        return 1
    if args.yes:
        print(
            f"Reading {len(websites)} website(s), a made-up one and one job ad: "
            f"{most_words(len(websites))}, within the month's budget.",
            flush=True,
        )
    # No website reaches the log: httpx2's request lines, which hold a read's address, are kept
    # out by setup_logging (core.logs.QUIET), which main() calls first.
    migrate()
    return asyncio.run(_coresignal_check(websites, args.yes), loop_factory=loop_factory())


def _table(cards: list[LeadCard], label: str) -> None:
    print(f"{label}\n{'Company':<20} {'Result':<16} {'Score':>5} {'Unknown':>7} {'Cost US$':>9}")
    for card in cards:
        print(
            f"{card.company[:20]:<20} {card.result:<16} {card.score:>5} "
            f"{len(unknown_facts(card)):>7} {card.research.cost_usd:>9.4f}"
        )
    total = sum((card.research.cost_usd for card in cards), Decimal(0))
    average = total / len(cards) if cards else Decimal(0)
    print(f"Total US${total:.4f}, average US${average:.4f} per company\n")


def main(argv: Sequence[str] | None = None) -> int:
    setup_logging()
    parser = argparse.ArgumentParser(prog="lead-finder", description="Lead Finder commands.")
    commands = parser.add_subparsers(dest="command", required=True)
    one = commands.add_parser("research", help="Research one company (costs money).")
    one.add_argument("company")
    one.add_argument("--city")
    one.add_argument("--website")
    one.add_argument("--fresh", action="store_true", help="Search again, ignoring memory.")
    tests = commands.add_parser("testset", help="Research the 10 test companies (costs money).")
    tests.add_argument("--twice", action="store_true", help="Run again to show memory savings.")
    tests.add_argument("--yes", action="store_true", help="Confirm the spend.")
    again = commands.add_parser(
        "rejudge",
        help="Judge the saved leads again with the current rules, from their cards. "
        "No searches, no cost, and nothing is saved unless you add --save --yes.",
    )
    again.add_argument(
        "--save",
        action="store_true",
        help="Save the new result, score, tier and confidence on each lead. It changes saved "
        "leads, so it needs --yes.",
    )
    again.add_argument("--yes", action="store_true", help="Confirm that --save changes leads.")
    head = commands.add_parser(
        "headcount",
        help="Read Signal Hire's headcount for one company (1 company credit, and 2 searches "
        "from the daily quota). Counts only, no names or contact details.",
    )
    head.add_argument("company")
    head.add_argument("--city", help="Counts the people on file in this city, in Australia.")
    head.add_argument("--website", help="Helps find the company, like cultureamp.com.")
    head.add_argument(
        "--location", help="Signal Hire's own place text, instead of CITY, Australia."
    )
    head.add_argument("--yes", action="store_true", help="Confirm the credit.")
    forms = commands.add_parser(
        "forms",
        help="Check that every answer form is under Anthropic's limits for strict forms (free).",
    )
    forms.add_argument(
        "--live", action="store_true", help="Also send each form to Claude once (a few cents)."
    )
    forms.add_argument("--yes", action="store_true", help="Confirm the spend for --live.")
    refill = commands.add_parser(
        "refill",
        help="Fill the answer form again for the leads whose form failed, from saved notes "
        "(about US$0.35 a lead, no web search).",
    )
    refill.add_argument("--yes", action="store_true", help="Confirm the spend.")
    relabel_cmd = commands.add_parser(
        "relabel",
        help="Match the saved leads against the HubSpot copy again, after a sync (free). Without "
        "--yes it only shows what would change.",
    )
    relabel_cmd.add_argument("--yes", action="store_true", help="Save the new labels.")
    why_now = commands.add_parser(
        "why-now",
        help="Write the lead card's Why now for saved leads, from their cards and notes (one "
        "short Claude request a lead, no web search). Without --yes it shows the leads and the "
        "estimated cost.",
    )
    why_now.add_argument(
        "--lead", action="append", type=uuid.UUID, help="A lead's id. Give it more than once."
    )
    why_now.add_argument("--run", type=uuid.UUID, help="Every lead of this run.")
    why_now.add_argument("--yes", action="store_true", help="Confirm the spend.")
    compare_cmd = commands.add_parser(
        "compare-research",
        help="Today's research and Quick Deep Research on the 10 test companies, memory off "
        "(costs money, at most US$20; PLAN-V27 T5-2).",
    )
    compare_cmd.add_argument("--yes", action="store_true", help="Confirm the spend.")
    check_cmd = commands.add_parser(
        "coresignal-check",
        help="Check Core Signal's real answers on this plan (PLAN-V30 T1-4). Free, and it says "
        "Core Signal's credits left before and after the free part; with --yes it also reads up "
        "to 5 websites you give (14 credits each) and one job ad (1 credit): at most 71 credits "
        "(5 reads and one job ad). Counts and shapes only.",
    )
    check_cmd.add_argument(
        "websites",
        nargs="*",
        help="Up to 5 Australian companies' websites, like northwind.com.au: not HubSpot "
        "companies (one in our HubSpot copy is refused while CORESIGNAL_HUBSPOT_OK is off). "
        "Never printed, logged or kept.",
    )
    check_cmd.add_argument("--yes", action="store_true", help="Confirm the credits.")
    args = parser.parse_args(argv)

    try:
        if get_settings().demo_mode:  # PLAN-V39: the demo site's samples come from its runner
            print(demo.LEAD_FINDER_WORDS, file=sys.stderr)
            return 1
        if args.command == "rejudge" and not args.save:  # read only: it never migrates
            print(table(asyncio.run(_rejudge(), loop_factory=loop_factory())))
            return 0
        if args.command == "rejudge":
            if not args.yes:
                print("This changes the saved leads: their result, score, tier and confidence.")
                print("Look at the table first (without --save), then add --yes.")
                return 1
            migrate()
            print(table(asyncio.run(_rejudge_and_save(), loop_factory=loop_factory())))
            return 0
        if args.command == "headcount":  # no database either
            return _headcount(args)
        if args.command == "coresignal-check":  # migrates once the websites are checked
            return _coresignal_check_command(args)
        if args.command == "forms":  # no database either
            return _forms(args)
        if args.command == "compare-research" and not args.yes:
            from apps.lead_finder.compare import LIMIT_USD, most_per_company

            count = len(load_testset().companies)
            most = min(most_per_company(get_settings()) * count, LIMIT_USD)
            print(
                f"This researches {count} companies twice (today's research and the deep loop), "
                f"memory off. At most US${most:.2f}. Add --yes to go ahead."
            )
            return 1
        migrate()
        if args.command == "compare-research":
            return asyncio.run(_compare(), loop_factory=loop_factory())
        if args.command == "refill":
            return _refill_command(args)
        if args.command == "why-now":
            return _why_now_command(args)
        if args.command == "relabel":
            print(asyncio.run(_relabel(write=args.yes), loop_factory=loop_factory()))
            return 0
        if args.command == "research":
            request = ResearchRequest(
                company=args.company,
                city=args.city,
                website=args.website,
                use_memory=not args.fresh,
            )
            asyncio.run(_research([request]), loop_factory=loop_factory())
        else:
            testset = load_testset()
            rounds = 2 if args.twice else 1
            most = get_settings().company_cap_usd * len(testset.companies)
            if not args.yes:
                print(
                    f"This researches {len(testset.companies)} companies, {rounds} time(s). "
                    f"At most US${most:.2f} per round, at the per-company cap. "
                    "Add --yes to go ahead."
                )
                return 1
            requests = [
                ResearchRequest(company=c.name, city=c.city, website=c.website)
                for c in testset.companies
            ]
            for number in range(1, rounds + 1):
                cards = asyncio.run(_research(requests, is_test=True), loop_factory=loop_factory())
                _table(cards, f"Round {number}")
    except OperationalError:
        print(DATABASE_DOWN, file=sys.stderr)
        return 1
    except (ClaudeError, SignalHireError) as error:
        print(f"{error.title}. {error.detail}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
