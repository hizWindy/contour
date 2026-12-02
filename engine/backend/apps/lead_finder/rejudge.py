"""Judge saved leads again with the current rules, from the facts in their cards (PLAN-V2 D1).

It makes no searches and costs nothing. `table` shows what the current rules would say about leads
made under an older version, and saves nothing. A fact the current rules need but an older card
lacks is unknown, so its check says "not known yet". `save_rejudged` (`rejudge --save`) saves the
new verdict on each lead: its result, score, tier and confidence (PLAN-V16 T1-6).

**Core Signal's newest numbers** (PLAN-V30 choice 13): while the rules list Core Signal, a lead
whose website has a snapshot newer than its card's own read, and read in the last 92 days
(`REGROW_DAYS`, as My accounts; TBC with Levi, L5), is judged with that snapshot's numbers
(`regrow`): the card's growth numbers become the newest, and Core Signal's sign goes when the
newest numbers no longer meet the marks, or comes when they now do. An older snapshot changes
nothing: the card keeps the numbers, words and signs it shows. The snapshots are read
free, a few queries for every lead, and nothing asks Core Signal, so a lead from HubSpot is
judged with its snapshot too (its research shows its saved numbers, PLAN-V29's L5 only stops a
paid read). Every lead is left as it is while the rules don't list Core Signal. `rejudge --save`
saves the new numbers and sign with the verdict. A snapshot whose
record is another company's leaves the card with no numbers, and `--save` keeps the line that says
so in its problems, as a research's card would (`regrown_problems`), so `growth_problem` says it.
"""

from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from typing import Any

from pydantic import TypeAdapter, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.coresignal_company import (
    GrowthFacts,
    Regrown,
    growth_headcount,
    regrow,
    regrown_problems,
    wants_growth,
)
from apps.lead_finder.fields import CompanyFacts
from apps.lead_finder.rules import LeadFinderRules
from apps.lead_finder.scoring import Override, Verdict, judge
from apps.lead_finder.tables import Lead
from core.coresignal.growth import GrowthSnapshot, domain_key, newest_by_domains, table_ready
from core.hubspot.matching import HubSpotMatch

RULE_RENAMES = {"Industry": "Office"}  # version 1 called the office check "Industry"
OUTCOME_WORDS = {
    "ok": "met",
    "fail": "not met",
    "director": "Director review",
    "unknown": "not known",
    "flag": "check",
}


# What changed with Core Signal's newest numbers, for the table's last column (PLAN-V30).
SIGN_GONE = "Core Signal's growth sign: gone with its newest numbers"
SIGN_CAME = "Core Signal's growth sign: added with its newest numbers"


@dataclass(frozen=True)
class Rejudged:
    company: str
    was_result: str
    was_score: int
    now: Verdict
    changes: list[str]  # the rule checks whose outcome changed, in plain words
    # The card's facts and growth numbers with Core Signal's newest snapshot (PLAN-V30), when one
    # newer than the card's own read was used. None: the card's own were judged.
    regrown: Regrown | None = None


def _changes(old_checks: list[dict[str, Any]], now: Verdict) -> list[str]:
    before = {RULE_RENAMES.get(c["rule"], c["rule"]): c["outcome"] for c in old_checks}
    found = []
    for check in now.checks:
        was = before.get(check.rule)
        if was is not None and was != check.outcome:
            found.append(f"{check.rule}: {OUTCOME_WORDS[was]} to {OUTCOME_WORDS[check.outcome]}")
    return found


def card_growth(card: dict[str, Any]) -> GrowthFacts | None:
    """The card's own growth numbers, or None: none, or a shape this code can't read."""
    saved = card.get("growth")
    if not isinstance(saved, dict):
        return None
    try:
        return GrowthFacts.model_validate(saved)
    except ValidationError:
        return None


def rejudge(
    company: str,
    was_result: str,
    was_score: int,
    card: dict[str, Any],
    rules: LeadFinderRules,
    today: date,
    *,
    snapshot: GrowthSnapshot | None = None,
) -> Rejudged:
    """The lead as the current rules judge it, and what changed from its saved rule checks. With
    `snapshot` (the newest of the lead's website, PLAN-V30), Core Signal's numbers and sign are
    the snapshot's when it is newer than the card's own read and was read in the last 92 days
    before `today` (`regrow`)."""
    facts = CompanyFacts.model_validate(card["facts"])
    hubspot = TypeAdapter(HubSpotMatch).validate_python(card["hubspot"])
    growth = card_growth(card)
    regrown = None
    if snapshot is not None:
        regrown = regrow(facts, growth, snapshot, company, rules, today=today)
        if regrown is not None:
            facts, growth = regrown.facts, regrown.growth
    now = judge(
        facts,
        hubspot,
        rules,
        today,
        overrides=overrides_of(card),
        headcount=growth_headcount(growth),  # the shrinking dampener (PLAN-V30 T2-4)
    )
    changes = _changes(card.get("checks", []), now)
    if regrown is not None and regrown.sign_was != regrown.sign_now:
        changes.append(SIGN_GONE if regrown.sign_was else SIGN_CAME)
    return Rejudged(company, was_result, was_score, now, changes, regrown)


def growth_domain(card: dict[str, Any], domain: str | None) -> str | None:
    """The website Core Signal is read by for this lead: the one its card's numbers were read by,
    else the lead's own domain."""
    growth = card.get("growth")
    asked = growth.get("website") if isinstance(growth, dict) else None
    return domain_key(asked if isinstance(asked, str) else domain)


async def newest_snapshots(
    session: AsyncSession,
    leads: Sequence[tuple[Any, str | None, dict[str, Any]]],
    rules: LeadFinderRules,
) -> dict[Any, GrowthSnapshot]:
    """The newest snapshot of each lead's website, by the lead's key: `leads` is (key, domain,
    card). Every lead's, a lead from HubSpot's too: reading a snapshot sends nothing to Core
    Signal, and the research shows a HubSpot company's saved numbers too, so its sign must be
    able to go. Empty while the rules don't list Core Signal, or on a database without the
    snapshots' table yet. Free."""
    if not wants_growth(rules) or not await table_ready(session):
        return {}
    wanted: dict[Any, str] = {}
    for key, domain, card in leads:
        found = growth_domain(card, domain)
        if found is not None:
            wanted[key] = found
    snapshots = await newest_by_domains(session, wanted.values())
    return {key: snapshots[domain] for key, domain in wanted.items() if domain in snapshots}


def overrides_of(card: dict[str, Any]) -> dict[str, Override]:
    """The exclusion a person overrode on this card (PLAN-V16 T1-3), so judging it again keeps it
    judged without the exclusion. Empty for a card with no override."""
    excluded = card.get("excluded")
    if not isinstance(excluded, dict) or not excluded.get("overridden_by"):
        return {}
    return {
        str(excluded["reason_id"]): Override(
            by=str(excluded["overridden_by"]), at=excluded["overridden_at"]
        )
    }


def table(items: list[Rejudged]) -> str:
    """A plain table, how many leads moved from one result to another, and the leads by tier."""
    lines = [
        f"{'Company':<24} {'Was':<16} {'Now':<16} {'Score':<10} {'Tier':<8} {'Confidence':<11} "
        "What changed",
    ]
    for item in items:
        now = item.now
        score = str(now.score)
        if now.score_before_dampeners != now.score:
            score += f" ({now.score_before_dampeners})"
        lines.append(
            f"{item.company[:24]:<24} {item.was_result:<16} {now.result:<16} {score:<10} "
            f"{now.tier:<8} {now.confidence:<11} {'; '.join(item.changes) or 'no rule changed'}"
        )
    moved = sum(1 for item in items if item.was_result != item.now.result)
    tiers = Counter(item.now.tier for item in items)
    by_tier = ", ".join(f"{name} {tiers[name]}" for name in ("A", "B", "C", "discard"))
    lines.append(f"\n{len(items)} leads, {moved} with a different result.")
    lines.append(f"By tier: {by_tier}.")
    return "\n".join(lines)


async def save_rejudged(
    session: AsyncSession, rules: LeadFinderRules, today: date
) -> list[Rejudged]:
    """Judges every saved lead again with the current rules and saves the new verdict on it
    (PLAN-V16 T1-6): its result, score, tier, confidence and card fields, and the rules version. A
    person's note, status and override stay, and so does a lead's own research. It costs nothing.
    A Why now is cleared where the result changed, as for any new verdict. Leads of the test set
    are left alone, as in the table. Core Signal's newest numbers and sign are saved too, where a
    newer snapshot was used (PLAN-V30)."""
    from apps.lead_finder.research import LeadCard, apply_verdict, verdict_columns

    leads = (
        await session.scalars(select(Lead).where(Lead.is_test.is_(False)).order_by(Lead.created_at))
    ).all()
    snapshots = await newest_snapshots(
        session, [(lead.id, lead.domain, lead.card) for lead in leads], rules
    )
    done: list[Rejudged] = []
    for lead in leads:
        item = rejudge(
            lead.company,
            lead.result,
            lead.score,
            lead.card,
            rules,
            today,
            snapshot=snapshots.get(lead.id),
        )
        card = LeadCard.model_validate(lead.card)
        if item.regrown is not None:
            card = card.model_copy(
                update={
                    "facts": item.regrown.facts,
                    "growth": item.regrown.growth,
                    # Another company's record says so, as a research's card would
                    "problems": regrown_problems(card.problems, item.regrown),
                }
            )
        card = apply_verdict(card, item.now)
        card = card.model_copy(update={"rules_version": rules.version})
        for column, value in verdict_columns(card).items():
            setattr(lead, column, value)
        lead.rules_version = rules.version
        done.append(item)
    await session.commit()
    return done
