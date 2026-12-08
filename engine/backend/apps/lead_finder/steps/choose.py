"""Choose: which merged companies to research, and why the others are skipped. Pure code.

`decide` takes plain data. The caller reads the database first (the HubSpot match of each company
and the leads that already exist) and passes the rows in, so every rule here is quick to test and
the same input always gives the same answer.

The rules, in this order, for each company (the first that applies skips it):

1. HubSpot says it has an open deal.
2. HubSpot says a deal was dissolved less than `never_suggest.dissolved_deal_wait_months` ago,
   unless a signal is newer than the day it was dissolved. This is the rule of the lead card,
   asked of `scoring.judge`, so the card and the choice can't disagree.
   With `new_only` (a Find new leads run, PLAN-V27 choice 3), any company HubSpot surely has is
   left out too, unless nobody has worked it for `hubspot_quiet_months` (`quiet.py`). That is 0
   since PLAN-V36 (choice 5): every company HubSpot surely has is left out, however long nobody
   has worked it. A maybe (`possible_match`) is never left out: only a sure match (choice 26). It
   is researched, and Results keeps it under "In HubSpot" until a person says "It's new"
   (PLAN-V36 choice 7). These are counted in `left_out_hubspot`, and the run says so in one line
   (choice 7).
   Then a company whose every signal is news that it has already picked its next office (a lease
   signed, a space committed, a fitout started, a move made: `Signal.office_news_only`, PLAN-V29
   T1-1) is past the lead stage. It is left out before any research, so it costs nothing and takes
   no place in the target. They are counted in `left_out_past_stage`, said in one line too.
3. A lead for it was made less than `memory_fresh_days` ago (unless the run is a re-check).
   Test leads (`is_test`) are ignored.
4. A lead for it was sent or rejected, unless a signal is newer than that decision.

Then the rest are ranked (`rank_candidate`) and the top `max_companies` are kept. The others are
counted in `over_limit_count`, and the caller says so in one summary line.

A "signal is newer" means the news date: the date of the event, or the page's date when there is
none. For a lease ending the event date is in the future by nature, so only the page's date counts.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any

from apps.lead_finder.context import Signal
from apps.lead_finder.fields import MORE_TO_SHOW, CompanyFacts, ExpectedMove, Fact, TriggerFound
from apps.lead_finder.quiet import CAN_BE_QUIET, SURE_MATCH, is_quiet, last_worked
from apps.lead_finder.rules import LeadFinderRules, Sign
from apps.lead_finder.scoring import DAYS_PER_YEAR, Group, judge, parse_date
from apps.lead_finder.sources import source_kind
from apps.lead_finder.steps.merge import Merged
from core.config import Settings
from core.hubspot.matching import HubSpotMatch

OVER_LIMIT_REASON = "over the run's company limit"
# The one feed line of a Find new leads run (PLAN-V27 choice 7): "Left out 12 companies already
# in HubSpot." The website words it from this reason.
IN_HUBSPOT_REASON = "already in HubSpot"
# The one feed line for the companies left out as past the lead stage (PLAN-V29 T1-1): "Skipped 3
# companies: past the lead stage (only news of a signed lease or a move)"
PAST_STAGE_REASON = "past the lead stage (only news of a signed lease or a move)"
LEASE_ENDING = "lease_ending"  # the trigger whose date is when the lease ends


@dataclass(frozen=True)
class ExistingLead:
    """What `decide` needs to know about a lead that is already saved. Plain data."""

    company_key: str  # the cleaned name that was asked for
    status: str  # new, watching, rejected or sent
    created_at: datetime
    updated_at: datetime | None = None  # when a person last changed it (the decision date)
    is_test: bool = False  # a lead of the test set: never counts
    # The signs on the saved card (PLAN-V16 T1-10). None: not known, so no sign counts as new.
    trigger_ids: tuple[str, ...] | None = None


@dataclass(frozen=True)
class Decision:
    """Who is researched and who is not.

    - `chosen`: the companies to research, best first (at most `max_companies`).
    - `skipped`: (name, reason) for each company left out by a rule. Plain words.
    - `over_limit_count`: how many more were left out because of the company limit. They are
      counted, not listed: say it once with `OVER_LIMIT_REASON`.
    - `left_out_hubspot`: with `new_only`, the names left out because HubSpot has them (an open
      deal, a recent dissolved deal, or recent activity). Said once, with `IN_HUBSPOT_REASON`.
    - `left_out_past_stage`: the names whose only news is that they have already picked their
      next office (PLAN-V29 T1-1). Said once, with `PAST_STAGE_REASON`.
    """

    chosen: list[Merged]
    skipped: list[tuple[str, str]] = field(default_factory=list)
    over_limit_count: int = 0
    left_out_hubspot: list[str] = field(default_factory=list)
    left_out_past_stage: list[str] = field(default_factory=list)


# --- Ranking --------------------------------------------------------------------------------


def _group_of(rules: LeadFinderRules, trigger_id: str) -> Group | None:
    triggers = rules.criteria.triggers
    groups: tuple[tuple[Group, list[Sign]], ...] = (
        ("main", triggers.main),
        ("other", triggers.other),
        ("weak", triggers.weak),
    )
    for group, items in groups:
        if any(item.id == trigger_id for item in items):
            return group
    return None


def signal_day(signal: Signal) -> date | None:
    """When a signal is news (see the module text). None when no date can be read."""
    published = parse_date(signal.published)
    if signal.trigger_id == LEASE_ENDING:
        return published
    return parse_date(signal.date) or published


def signal_points(
    signal: Signal, rules: LeadFinderRules, today: date, company_domain: str | None = None
) -> int:
    """Points for one signal: its trigger group, how recent it is, and what kind of page says it.

    The same weights and the same recency steps as the lead card's score (`scoring._triggers`).
    The difference: the card leaves out a trigger that is too old, or a lease already ended or too
    far away; here it just gets no recency points, because ranking is only about the order.
    """
    criteria = rules.criteria
    group = _group_of(rules, signal.trigger_id)
    if group is None:
        return 0
    score = criteria.score
    window_days = criteria.triggers.window_years * DAYS_PER_YEAR
    low, high = criteria.triggers.best_window_years
    recent = timedelta(days=round(criteria.triggers.recent_months * 30.44))
    lease = signal.trigger_id == LEASE_ENDING
    when = parse_date(signal.date) or (None if lease else parse_date(signal.published))
    recency = 0
    if when is None:
        recency = score.undated
    elif lease:
        days_out = (when - today).days
        if 0 <= days_out <= window_days:
            in_best = low * DAYS_PER_YEAR <= days_out <= high * DAYS_PER_YEAR
            recency = score.lease_in_best_window if in_best else score.recency[-1].points
    elif when > today:
        if (when - today).days <= window_days:
            recency = score.recency[0].points  # announced and still to come
    elif today - when <= recent:
        age = (today - when).days
        recency = next((step.points for step in score.recency if age <= step.within_days), 0)
    kind = source_kind(signal.url, criteria, company_domain)
    return score.trigger_group[group] + recency + score.source.get(kind, 0)


def rank_candidate(company: Merged, rules: LeadFinderRules, today: date) -> int:
    """The points of the company's best signal. A higher number is researched first. Ties are
    settled by name (see `rank`)."""
    return max(
        (signal_points(signal, rules, today, company.website) for signal in company.signals),
        default=0,
    )


def rank(companies: Sequence[Merged], rules: LeadFinderRules, today: date) -> list[Merged]:
    """Best first. Equal points: by name, A to Z, so the order never changes between runs."""
    points = {id(company): rank_candidate(company, rules, today) for company in companies}
    return sorted(companies, key=lambda c: (-points[id(c)], c.name.casefold(), c.name))


# --- The rules ------------------------------------------------------------------------------


def _unknown() -> Fact[Any]:
    return Fact(value=None, source_url=None, source_date=None, label=None)


def _facts_of(company: Merged) -> CompanyFacts:
    """A card with nothing known except the signals, so `scoring.judge` can be asked about
    HubSpot. Only its HubSpot check is read."""
    return CompanyFacts(
        name=company.name,
        website=_unknown(),
        city=_unknown(),
        industry=_unknown(),
        industry_group=None,
        owner=_unknown(),
        staff_in_city=_unknown(),
        staff_from_linkedin=False,
        staff_projected=_unknown(),
        office_m2=_unknown(),
        local_team_runs_project=_unknown(),
        healthy=_unknown(),
        triggers=[
            TriggerFound(
                id=signal.trigger_id,
                what_happened=signal.what_happened,
                date=day.isoformat() if (day := signal_day(signal)) else None,
                source_url=signal.url,
                label="estimated",
            )
            for signal in company.signals
        ],
        boosters=[],
        expected_move=ExpectedMove.unknown(),
        growth_plan=_unknown(),
        size_needed_m2=_unknown(),
        growth_by=_unknown(),
        open_roles=_unknown(),
        office_matters=_unknown(),
        tier_group=None,
        office_since=_unknown(),
        last_fitout=_unknown(),
        tender_only=_unknown(),
        dampeners=[],
        fitout_contractors=[],
        talking_points=[],
        contact_role=None,
        contact_roles=[],
        contour_angle=None,
        decision_makers=[],
        summary="",
        who_they_are=[],
        opening_line=None,
        **{name: _unknown() for name in MORE_TO_SHOW},  # PLAN-V34 T6-1
    )


def _hubspot_reason(
    company: Merged, match: HubSpotMatch | None, rules: LeadFinderRules, today: date
) -> str | None:
    """Why HubSpot says skip: an open deal, or a deal dissolved too recently. None if it doesn't."""
    if match is None or match.status not in ("open_deal", "dissolved_deal"):
        return None
    for check in judge(_facts_of(company), match, rules, today).checks:
        if check.rule == "HubSpot" and check.outcome == "fail":
            return check.detail
    return None


def _worked_recently(
    match: HubSpotMatch | None,
    activity: Mapping[str, date | None],
    months: int,
    today: date,
) -> bool:
    """HubSpot surely has it, and someone worked it in the last `months` (PLAN-V27 choice 3). A
    maybe, or a match the matcher wasn't sure of, is never "in HubSpot" here (choice 26)."""
    if match is None or match.hubspot_id is None or match.status not in CAN_BE_QUIET:
        return False
    if match.matched_by not in SURE_MATCH:
        return False
    return not is_quiet(last_worked(match, activity.get(match.hubspot_id)), months, today)


def _day(moment: datetime) -> date:
    return moment.date()


def past_the_lead_stage(company: Merged) -> bool:
    """Discovery found only news that the company has already picked its next office: every signal
    says so (PLAN-V29 T1-1). One signal of anything else, like growth, is enough to research it:
    the research then finds how far it has got."""
    return bool(company.signals) and all(signal.office_news_only for signal in company.signals)


def _newer_signal(company: Merged, than: date) -> bool:
    return any((day := signal_day(signal)) is not None and day > than for signal in company.signals)


def _made(lead: ExistingLead) -> datetime:
    return lead.created_at


def _new_sign(company: Merged, lead: ExistingLead) -> bool:
    """True when discovery found a sign the saved lead doesn't have, dated after that research.
    Both must hold, so the same news found again never pays for a second research: the sign's id
    isn't one of the lead's signs, and the event's own date (not the page's) is after the day it
    was researched. A lead whose signs aren't known here (`trigger_ids` None) has no new sign."""
    if lead.trigger_ids is None:
        return False
    since = _day(lead.created_at)
    return any(
        signal.trigger_id not in lead.trigger_ids
        and (day := parse_date(signal.date)) is not None
        and day > since
        for signal in company.signals
    )


def _lead_reason(
    company: Merged,
    leads: Sequence[ExistingLead],
    today: date,
    fresh_days: int,
    recheck: bool,
) -> str | None:
    """Why an existing lead says skip: a fresh one, or one a person sent or rejected."""
    real = [lead for lead in leads if not lead.is_test]
    if not recheck:
        fresh = [lead for lead in real if (today - _day(lead.created_at)).days < fresh_days]
        # A new sign on a saved lead judges it again (PLAN-V16 T1-10): the company is researched
        # even while memory is fresh.
        if fresh and not _new_sign(company, max(fresh, key=_made)):
            newest = max(fresh, key=lambda lead: lead.created_at)
            age = max(0, (today - _day(newest.created_at)).days)
            unit = "day" if age == 1 else "days"
            return f"researched {age} {unit} ago (memory is fresh for {fresh_days} days)"
    decided = [lead for lead in real if lead.status in ("sent", "rejected")]
    if decided:
        last = max(decided, key=lambda lead: lead.updated_at or lead.created_at)
        when = _day(last.updated_at or last.created_at)
        if not _newer_signal(company, when):
            return f"already {last.status} on {when.isoformat()}, and nothing newer was found"
    return None


def decide(
    merged: Sequence[Merged],
    hubspot_matches: Mapping[str, HubSpotMatch],
    existing_leads: Sequence[ExistingLead],
    rules: LeadFinderRules,
    params: object,
    today: date,
    max_companies: int,
    settings: Settings,
    *,
    ranked: bool = True,
    new_only: bool = False,
    activity: Mapping[str, date | None] | None = None,
) -> Decision:
    """Apply the rules (module text), rank the rest and keep the top `max_companies`.

    - `ranked`: False keeps the order the companies came in instead of ranking them (the
      watchlist is already in its own order, most likely first, and has no signals to rank by).

    - `hubspot_matches`: the HubSpot match of each company, by `Merged.key`. A company with no
      entry counts as not in HubSpot.
    - `existing_leads`: leads already saved. Found by `company_key`, for every name of a company.
    - `params`: only `params.recheck` is read (False when the params have none, as discovery's).
    - `settings`: only `settings.memory_fresh_days` and `settings.hubspot_quiet_months` are read.
    - `new_only`: a Find new leads run (PLAN-V27): leave out the companies HubSpot has (rule 2).
    - `activity`: the last activity day of each matched HubSpot company, by HubSpot id. A company
      missing from it has no activity date, so it is quiet.
    """
    recheck = bool(getattr(params, "recheck", False))
    by_key: dict[str, list[ExistingLead]] = {}
    for lead in existing_leads:
        by_key.setdefault(lead.company_key, []).append(lead)

    kept: list[Merged] = []
    skipped: list[tuple[str, str]] = []
    in_hubspot: list[str] = []
    past_stage: list[str] = []
    worked = activity or {}
    months = settings.hubspot_quiet_months
    order = merged if not ranked else sorted(merged, key=lambda c: (c.name.casefold(), c.name))
    for company in order:
        match = hubspot_matches.get(company.key)
        reason = _hubspot_reason(company, match, rules, today)
        if new_only and (
            (reason is not None and match is not None and match.matched_by in SURE_MATCH)
            or (reason is None and _worked_recently(match, worked, months, today))
        ):
            in_hubspot.append(company.name)
            continue
        if past_the_lead_stage(company):
            past_stage.append(company.name)
            continue
        if reason is None:
            leads = [lead for key in company.keys for lead in by_key.get(key, [])]
            reason = _lead_reason(company, leads, today, settings.memory_fresh_days, recheck)
        if reason is None:
            kept.append(company)
        else:
            skipped.append((company.name, reason))

    best_first = rank(kept, rules, today) if ranked else kept
    limit = max(0, max_companies)
    return Decision(
        chosen=best_first[:limit],
        skipped=skipped,
        over_limit_count=max(0, len(best_first) - limit),
        left_out_hubspot=in_hubspot,
        left_out_past_stage=past_stage,
    )
