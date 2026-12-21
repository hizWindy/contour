"""The Deals tab (PLAN-V29 T5-5, choice 36): the owner picker, the list of active deals, one
deal's page and its review. The routes are in api_deals.py.

- **The owner picker** (`deal_owners`): Me first (when my account is linked to a HubSpot owner),
  then every other owner with active deals, by name, then Everyone, each with its count. It reads
  our copy only. It is the Deals tab's own, behind its tick: `GET /companies/team` stays as it is
  for pre-reads and follow-ups.
- **The list** (`deal_list`): the active deals of one owner (or everyone's), each with its checks
  (`checks.py`, free) and its two scores (`scores.py`, free, PLAN-V40), in one of four orders:
  newest first by HubSpot's created date (the default; a deal with no created date last); by
  rating, red, then amber, then green (PLAN-V31 choice 32); the lowest Admin score first; or the
  lowest Engagement score first, a deal whose engagement isn't known last (PLAN-V40 choice 19).
  Newest first inside each; then the name and the id. `q` (words in a name) and
  `flag` (one of the rules' flags, T4-2) narrow it, then `rating`. It is worked out whole, then
  paged, so "Next deal" (J and K) follows the same order (`deal_page`'s `previous` and `next`),
  and each rating group's count and open value are the whole list's (`groups`). The checks and
  the scores run in a thread: many deals at once.
- **A row's next-step button** (`NEXT_STEPS`, choice 35) comes from its top flag: Call now,
  Set a next step, Fix the close date, Add a contact, or Open.
- **Today and the Assistant** keep the most urgent order (`urgent`): red first, then more flags
  that count toward the rating, the more important top flag (the rules' order), more flags of
  any kind, and the sooner close date (none last).
- **One deal** (`deal_page`): its facts, checks, both scores with their lost points, its four
  field ages (`stale`), the stage's missing fields and next steps, its review and its fills. The
  scores are the same for everyone who may see the deal. Free: it never starts a review, so the
  website may fetch it ahead (on a
  pointer resting on a row) without spending anything. Since PLAN-V32 (T2-3) each contact has
  their last call and how it went (`store.last_calls`, one query), and a person with the
  Research tick gets the company's news since the last contact (`since.py`, by code).
- **The review** (`open_review`): the deal page asks for it once it is open, as call prep does: a
  ready one from the last `deal_review_reuse_days` comes back free; else the one running; else a
  new one starts (while `deal_review_enabled` is on and today's reviews are under the day cap),
  in the background (`deal_review_runner`). "Review again" starts a new one. A Viewer never
  starts one. The page then asks `read_review` every 2 seconds until it is ready or failed.
- **Whose deals** a person may see: `visibility.may_see_deal`, everyone's for now (TBC with
  Levi, L10).

No name of a deal, a company or a person goes to a log line here.
"""

import asyncio
import uuid
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Final, Literal

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.deals import gaps as gap_rules
from apps.companies.deals import review as reviews
from apps.companies.deals import store, visibility
from apps.companies.deals.checks import (
    MELBOURNE,
    CheckId,
    DealChecks,
    DealFacts,
    check_deal,
    load_rules,
    melbourne_day,
)
from apps.companies.deals.gaps import DealGaps
from apps.companies.deals.models import DealReview
from apps.companies.deals.playbook import load_playbook, missing_words
from apps.companies.deals.review import DealReviewOut, ReviewRunner, review_out
from apps.companies.deals.schemas import (
    DealCheck,
    DealField,
    DealFlag,
    DealLink,
    DealOut,
    DealOwners,
    DealPage,
    DealPerson,
    DealRow,
    DealRowScores,
    DealScore,
    DealScores,
    DealSort,
    GroupTotal,
    LostPoint,
    MissingOut,
    NextStep,
    OwnerChoice,
    RatingCounts,
    RatingGroups,
    ScoreMark,
    StaleField,
)
from apps.companies.deals.scores import DealScores as Scored
from apps.companies.deals.scores import Score, load_scores, score_deal
from apps.companies.deals.since import since_last_contact
from apps.companies.deals.store import DealRecord, LastCall
from apps.companies.deals.update import deal_not_found, fills_of, review_not_found
from apps.companies.deals.verdict import checks_verdict, is_thin, read_of
from apps.companies.deals.visibility import DealAccess
from apps.companies.note_store import sending_state
from core.api.errors import Problem
from core.config import Settings
from core.hubspot.mapping import load_field_map, read_field_ages
from core.hubspot.models import HubSpotDeal
from core.hubspot.owners import hubspot_user, shown_name
from core.searches.usual import usual_seconds

RATING_ORDER: Final = {"red": 0, "amber": 1, "green": 2}
EVERYONE: Final = "everyone"
ME: Final = "me"
CENT: Final = Decimal("0.01")
# The list's four orders (`DealSort`), and the most urgent one Today and the Assistant keep.
ListOrder = Literal["newest", "rating", "admin", "engagement", "urgent"]

# Each top flag's next-step button (PLAN-V31 choice 35). A deal with no flag: open.
NEXT_STEPS: Final[Mapping[CheckId, NextStep]] = {
    "close_date_passed": "fix_close_date",
    "no_next_step": "set_next_step",
    "no_contact": "call_now",
    "stuck_in_stage": "call_now",
    "senior_not_contacted": "add_contact",
    "no_decision_maker": "add_contact",
    "incumbent_or_competitor": "open",
    "few_contacts": "add_contact",
    # The engagement checks (PLAN-V40 choice 6): a meeting is booked by a call, a second person
    # is reached by one, and a close date past the lease end is fixed in HubSpot.
    "no_meeting": "call_now",
    "one_person": "call_now",
    "close_after_lease": "fix_close_date",
}

# The words (PLAN-V15 "Words for errors": what happened, then what to do).
NOT_LINKED: Final = (
    "Your account isn't linked to a HubSpot owner yet, so Me is empty. Everyone shows all active "
    "deals. An admin can link you in Admin, People."
)
NO_HUBSPOT_USER: Final = (
    "Your account has no HubSpot user, so Me is empty. Everyone shows all active deals."
)
VIEWER_NOTE: Final = "Viewers can read a deal's review, but can't start one."


def deal_not_active() -> Problem:
    return Problem(
        404,
        "This deal isn't active",
        "HubSpot marks its stage closed now, so it isn't on the Deals tab. Go back to the list.",
        code="deal_not_active",
    )


def review_running() -> Problem:
    return Problem(
        409,
        "Someone is reviewing this deal",
        "A review of this deal is being written right now. Try again in a minute.",
        code="deal_review_running",
    )


def refused(error: reviews.ReviewRefused) -> Problem:
    """A review that can't start, in its own words: 404 for a deal our copy hasn't, else 409."""
    status = 404 if error.code == "deal_not_found" else 409
    return Problem(status, error.title, error.detail, code=error.code)


UNKNOWN_FLAG_DETAIL: Final = (
    "This link filters deals by a flag we don't know. Open Deals without it."
)


def unknown_flag() -> Problem:
    return Problem(
        422,
        "We can't filter deals by that",
        UNKNOWN_FLAG_DETAIL,
        code="unknown_flag",
        errors=[{"field": "query.flag", "message": UNKNOWN_FLAG_DETAIL}],
    )


def known_flag(value: str | None) -> CheckId | None:
    """The `flag` filter, checked against the rules' flags (rules.yaml): None for none (or
    blank), else the flag. An unknown one is a 422 in plain words (`unknown_flag`)."""
    if value is None or not value.strip():
        return None
    known = {rule.id for rule in load_rules().checks}
    if value not in known:
        raise unknown_flag()
    return value


# --- The rows ----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Rated:
    """One deal with its facts, checks and scores, and its row on the list."""

    record: DealRecord
    facts: DealFacts
    checks: DealChecks
    scores: Scored
    row: DealRow


def _mark(score: Score) -> ScoreMark:
    return ScoreMark(value=score.value, band=score.band)


def _score(score: Score) -> DealScore:
    return DealScore(
        value=score.value,
        band=score.band,
        got=score.got,
        of=score.of,
        lost=[LostPoint(**point.model_dump()) for point in score.lost],
        note=score.note,
    )


def _row(
    record: DealRecord, facts: DealFacts, checks: DealChecks, scores: Scored, today: date
) -> DealRow:
    deal = record.deal
    top = checks.top
    return DealRow(
        deal_id=deal.hubspot_deal_id,
        name=deal.name,
        company_key=deal.hubspot_company_id,
        company_name=record.company.name if record.company is not None else deal.name,
        pipeline=deal.pipeline,
        stage=deal.stage,
        days_in_stage=(today - facts.stage_entered).days if facts.stage_entered else None,
        amount_aud=deal.amount_aud,
        close_date=deal.close_date,
        last_contact=facts.last_contact,
        rating=checks.rating,
        flags=checks.flags,
        top_flag=DealFlag(id=top.id, words=top.words or "", action=top.action, counts=top.counts)
        if top is not None
        else None,
        owner_id=deal.owner_id,
        owner=deal.owner,
        hubspot_url=deal.hubspot_url,
        created_in_hubspot=deal.created_in_hubspot,
        next_step=NEXT_STEPS[top.id] if top is not None else "open",
        flag_ids=[result.id for result in checks.results if result.state == "flag"],
        stage_entered=facts.stage_entered,
        scores=DealRowScores(admin=_mark(scores.admin), engagement=_mark(scores.engagement)),
    )


def _check_all(
    facts: Sequence[DealFacts], today: date, quiet_days: int
) -> list[tuple[DealChecks, Scored]]:
    """Every deal's checks and scores: pure code on the facts alone, so it runs in a thread."""
    return [
        (check_deal(item, today=today, quiet_days=quiet_days), score_deal(item, today=today))
        for item in facts
    ]


async def rate_all(records: Sequence[DealRecord], today: date, quiet_days: int) -> list[Rated]:
    """Every deal's facts (read from its rows here), checks and scores (in a thread, as a long
    list keeps the event loop busy) and row."""
    facts = [record.facts for record in records]
    judged = await asyncio.to_thread(_check_all, facts, today, quiet_days)
    return [
        Rated(record, fact, checks, scores, _row(record, fact, checks, scores, today))
        for record, fact, (checks, scores) in zip(records, facts, judged, strict=True)
    ]


def _newest(row: DealRow) -> tuple[bool, int]:
    """HubSpot's created date, newest first; a deal with none last."""
    created = row.created_in_hubspot
    return (created is None, -created.toordinal() if created is not None else 0)


UrgentKey = tuple[int, int, int, int, date, str, str]


def _urgent_key(ranks: Mapping[CheckId, int]) -> Callable[[Rated], UrgentKey]:
    """Red first, then amber, then green; more flags that count first; the more important top
    flag first (the rules' order); more flags of any kind first; the sooner close date (none
    last); then the name and the id.

    A flag that never counts toward the rating (an engagement check, PLAN-V40 choice 6) never
    moves a deal ahead of one whose counting flags are more, or more important: an amber deal
    with few contacts and two engagement flags stays behind an amber deal with no contact."""

    def key(item: Rated) -> UrgentKey:
        row = item.row
        top = ranks.get(row.top_flag.id, len(ranks)) if row.top_flag is not None else len(ranks)
        counting = sum(result.counts for result in item.checks.results if result.state == "flag")
        return (
            RATING_ORDER[row.rating],
            -counting,
            top,
            -row.flags,
            row.close_date or date.max,
            row.name.casefold(),
            row.deal_id,
        )

    return key


def _newest_key(item: Rated) -> tuple[bool, int, str, str]:
    """Newest first (see `_newest`), then the name and the id."""
    row = item.row
    return (*_newest(row), row.name.casefold(), row.deal_id)


def _rating_key(item: Rated) -> tuple[int, bool, int, str, str]:
    """Red, then amber, then green; newest first inside each; then the name and the id."""
    row = item.row
    return (RATING_ORDER[row.rating], *_newest(row), row.name.casefold(), row.deal_id)


ScoreKey = tuple[bool, int, bool, int, str, str]


def _lowest_key(score: Literal["admin", "engagement"]) -> Callable[[Rated], ScoreKey]:
    """The lowest score first (PLAN-V40 choice 19); a deal whose score can't be judged yet last;
    newest first inside each score; then the name and the id."""

    def key(item: Rated) -> ScoreKey:
        row = item.row
        value = (item.scores.admin if score == "admin" else item.scores.engagement).value
        return (value is None, value or 0, *_newest(row), row.name.casefold(), row.deal_id)

    return key


def order_of(rated: Sequence[Rated], sort: ListOrder = "urgent") -> list[Rated]:
    """The deals in one of the list's orders (`newest`, `rating`, `admin` or `engagement`), or
    the most urgent first (`urgent`, Today's and the Assistant's)."""
    if sort == "newest":
        return sorted(rated, key=_newest_key)
    if sort == "rating":
        return sorted(rated, key=_rating_key)
    if sort == "admin" or sort == "engagement":
        return sorted(rated, key=_lowest_key(sort))
    ranks = {rule.id: rank for rank, rule in enumerate(load_rules().checks)}
    return sorted(rated, key=_urgent_key(ranks))


async def in_order(
    records: Sequence[DealRecord], *, settings: Settings, now: datetime
) -> list[Rated]:
    """These deals, rated, the most urgent first (the Assistant's `open_deal`, PLAN-V29 T5-6)."""
    today = now.astimezone(MELBOURNE).date()
    return order_of(await rate_all(records, today, settings.today_quiet_days))


def _matches(row: DealRow, q: str | None, flag: CheckId | None) -> bool:
    """Words in the deal's or company's name, and the flag among its flags."""
    if flag is not None and flag not in row.flag_ids:
        return False
    words = " ".join((q or "").casefold().split())
    return not words or words in f"{row.name} {row.company_name}".casefold()


def _total(rows: Sequence[DealRow]) -> GroupTotal:
    """How many deals, and the sum of their amounts (one with no amount adds nothing)."""
    value = sum((row.amount_aud for row in rows if row.amount_aud is not None), Decimal(0))
    return GroupTotal(count=len(rows), value_aud=value.quantize(CENT))


def groups_of(rows: Sequence[DealRow]) -> RatingGroups:
    """Each rating group's count and open value, and all of them together."""
    return RatingGroups(
        all=_total(rows),
        red=_total([row for row in rows if row.rating == "red"]),
        amber=_total([row for row in rows if row.rating == "amber"]),
        green=_total([row for row in rows if row.rating == "green"]),
    )


@dataclass(frozen=True)
class Listed:
    """The whole list for one owner, in order, before paging."""

    owner: str
    owner_name: str | None
    sentence: str | None
    rows: list[Rated]  # after `q`, `flag` and `rating`
    counts: RatingCounts  # before `rating`, `q` and `flag`
    groups: RatingGroups  # after `q` and `flag`, before `rating`
    today: date


async def _owner_of(
    session: AsyncSession, access: DealAccess, owner: str
) -> tuple[str | None, bool, str | None, str | None]:
    """The owner asked for: (their id, everyone, their name, why the list must stay empty)."""
    if owner == EVERYONE or (owner == ME and access.auth is None):
        return None, True, None, None  # with sign-in off, Me is everyone: nobody is signed in
    if owner == ME:
        if access.me is None:
            assert access.auth is not None
            empty = NO_HUBSPOT_USER if hubspot_user(access.auth.user) == "none" else NOT_LINKED
            return None, False, None, empty
        owner_id = access.me
    else:
        owner_id = owner
    names = await store.owner_names(session, [owner_id])
    return owner_id, False, shown_name(owner_id, names.get(owner_id)), None


async def ordered(
    session: AsyncSession,
    access: DealAccess,
    *,
    owner: str,
    rating: str | None,
    q: str | None,
    settings: Settings,
    now: datetime,
    sort: ListOrder = "urgent",
    flag: CheckId | None = None,
) -> Listed:
    """The active deals of one owner, or everyone's, rated and in this order (the list's `sort`,
    or the most urgent first for Today), narrowed by `q`, `flag` and `rating`."""
    today = now.astimezone(MELBOURNE).date()
    owner_id, everyone, owner_name, empty = await _owner_of(session, access, owner)
    records: list[DealRecord] = []
    if empty is None and (everyone or visibility.may_see_deal(access, owner_id)):
        records = await store.active_records(
            session, owner_id=None if everyone else owner_id, now=now
        )
        records = [item for item in records if visibility.may_see_deal(access, item.deal.owner_id)]
    await session.commit()  # it only read: nothing is held while the checks run
    rated = order_of(await rate_all(records, today, settings.today_quiet_days), sort)
    counts = RatingCounts(
        red=sum(item.row.rating == "red" for item in rated),
        amber=sum(item.row.rating == "amber" for item in rated),
        green=sum(item.row.rating == "green" for item in rated),
    )
    narrowed = [item for item in rated if _matches(item.row, q, flag)]
    return Listed(
        owner=owner,
        owner_name=owner_name,
        sentence=empty,
        rows=[item for item in narrowed if rating is None or item.row.rating == rating],
        counts=counts,
        groups=groups_of([item.row for item in narrowed]),
        today=today,
    )


# --- The routes' answers -----------------------------------------------------------------------


async def deal_list(
    session: AsyncSession,
    access: DealAccess,
    *,
    owner: str,
    rating: str | None,
    q: str | None,
    limit: int,
    offset: int,
    settings: Settings,
    now: datetime,
    sort: DealSort = "newest",
    flag: CheckId | None = None,
) -> DealPage:
    found = await ordered(
        session,
        access,
        owner=owner,
        rating=rating,
        q=q,
        settings=settings,
        now=now,
        sort=sort,
        flag=flag,
    )
    return DealPage(
        owner=found.owner,
        owner_name=found.owner_name,
        sentence=found.sentence,
        items=[item.row for item in found.rows[offset : offset + limit]],
        total=len(found.rows),
        counts=found.counts,
        groups=found.groups,
        limit=limit,
        offset=offset,
        checked_on=found.today,
    )


async def deal_owners(session: AsyncSession, access: DealAccess) -> DealOwners:
    """Me first, then each other owner with active deals by name, and how many deals each has."""
    counts = {
        owner_id: count
        for owner_id, count in (await store.active_counts(session)).items()
        if visibility.may_see_deal(access, owner_id)
    }
    ids = [owner_id for owner_id in counts if owner_id]
    if access.me is not None:
        ids.append(access.me)
    names = await store.owner_names(session, ids)
    others = sorted(
        (
            OwnerChoice(
                owner_id=owner_id,
                name=shown_name(owner_id, names.get(owner_id)),
                deals=count,
                is_me=False,
            )
            for owner_id, count in counts.items()
            if owner_id and owner_id != access.me
        ),
        key=lambda choice: (choice.name.casefold(), choice.owner_id),
    )
    me: OwnerChoice | None = None
    sentence: str | None = None
    if access.me is not None:
        me = OwnerChoice(
            owner_id=access.me,
            name=shown_name(access.me, names.get(access.me)),
            deals=counts.get(access.me, 0),
            is_me=True,
        )
    elif access.auth is not None:
        sentence = NO_HUBSPOT_USER if hubspot_user(access.auth.user) == "none" else NOT_LINKED
    return DealOwners(
        me=me,
        me_sentence=sentence,
        owners=[me, *others] if me is not None else others,
        everyone=sum(counts.values()),
    )


def _fields(facts: DealFacts) -> list[DealField]:
    """Contour's own fields that have a value, in the field map's order, with their words."""
    labels = load_playbook().fields
    return [
        DealField(id=name, label=labels.get(name, name.replace("_", " ")), value=value)
        for name in load_field_map().deal_custom
        if (value := (facts.custom.get(name) or "").strip())
    ]


def _people(record: DealRecord, calls: Mapping[str, LastCall]) -> list[DealPerson] | None:
    """The contacts on the deal, each with their last call (`calls`, by contact id)."""
    if record.contacts is None:
        return None
    people: list[DealPerson] = []
    for contact in record.contacts:
        call = calls.get(contact.hubspot_id)
        people.append(
            DealPerson(
                name=contact.name,
                job_title=contact.job_title,
                last_contact=melbourne_day(contact.last_activity),
                last_call=melbourne_day(call.called_at) if call is not None else None,
                last_call_outcome=call.outcome if call is not None else None,
            )
        )
    return people


async def _can_review(
    session: AsyncSession, access: DealAccess, settings: Settings, now: datetime
) -> tuple[bool, str | None]:
    """Whether this person may start a review now, and why not, in plain words."""
    if access.reads_only:
        return False, VIEWER_NOTE
    if not settings.deal_review_enabled:
        return False, reviews.OFF_DETAIL
    if await reviews.spent_today(session, now) >= settings.deal_review_cap_usd:
        return False, reviews.day_cap_words(settings.deal_review_cap_usd)
    return True, None


async def deal_page(
    session: AsyncSession,
    access: DealAccess,
    deal_id: str,
    *,
    owner: str,
    rating: str | None,
    q: str | None,
    app: FastAPI,
    settings: Settings,
    runner: ReviewRunner,
    now: datetime,
    sort: DealSort = "newest",
    flag: CheckId | None = None,
) -> DealOut:
    """One active deal, free: it never starts a review. `owner`, `rating`, `q`, `sort` and `flag`
    are the list's, for where the deal sits in it (Next deal)."""
    found = await ordered(
        session,
        access,
        owner=owner,
        rating=rating,
        q=q,
        settings=settings,
        now=now,
        sort=sort,
        flag=flag,
    )
    ids = [item.row.deal_id for item in found.rows]
    position = ids.index(deal_id) if deal_id in ids else None
    if position is not None:
        item = found.rows[position]
    else:  # not in this list (another owner's, say): read on its own
        item = await one_rated(session, access, deal_id, settings=settings, now=now)
    record, facts, checks, scores = item.record, item.facts, item.checks, item.scores
    playbook = load_playbook()
    play = playbook.play(facts.pipeline, facts.stage)
    missing = playbook.missing(facts, play)

    row = await reviews.current_review(
        session,
        deal_id,
        settings=settings,
        reports=access.reports,
        running=runner.running,
        now=now,
    )
    can_start, note = await _can_review(session, access, settings, now)
    fills = None
    if row is not None and row.status == "ready":
        fills = await fills_of(session, deal_id, row.id, app=app, settings=settings, access=access)
    calls = await store.last_calls(
        session, [contact.hubspot_id for contact in record.contacts or ()]
    )
    since = (
        await since_last_contact(
            session, record.company, facts.last_contact, now=now, today=found.today
        )
        if access.reports
        else None
    )

    # Too little to judge (choice 10), by the review's own rule (`review.build_pack`): no
    # connected call or held meeting in the look-back, and no fresh research report this person
    # may see. The report is looked for only when the calls and meetings alone say "thin".
    look_back = load_scores().engagement.days
    thin = is_thin(facts.engagement, report=False, today=found.today, days=look_back)
    if thin and access.reports and record.company is not None:
        thin = await reviews.fresh_report(session, record.company, now) is None

    shown = await review_now(session, row) if row is not None else None
    gaps = await gaps_of(
        session, access, item, shown, app=app, settings=settings, today=found.today
    )

    def link(index: int) -> DealLink | None:
        if position is None or not 0 <= index < len(ids):
            return None
        other = found.rows[index].row
        return DealLink(deal_id=other.deal_id, name=other.name)

    return DealOut(
        deal=item.row,
        next_step=record.deal.next_step,
        next_activity=facts.next_activity,
        stage_entered=facts.stage_entered,
        contacts_count=facts.contacts_count,
        fields=_fields(facts),
        contacts=_people(record, calls),
        since_last_contact=since,
        checks=[
            DealCheck(
                id=result.id,
                state=result.state,
                words=result.words,
                action=result.action,
                counts=result.counts,
            )
            for result in checks.results
        ],
        scores=DealScores(admin=_score(scores.admin), engagement=_score(scores.engagement)),
        stale=[StaleField(**age.model_dump()) for age in scores.stale],
        checks_verdict=checks_verdict(
            checks,
            thin=thin,
            days=look_back,
            read=read_of(facts.engagement),
            # The research report is looked for only for someone with the Research tick (T2-5).
            research_days=reviews.REPORT_FRESH_DAYS if access.reports else None,
        ),
        mine=access.me is not None and record.deal.owner_id == access.me,
        gaps=gaps,
        missing=[MissingOut(id=field.id, label=field.label) for field in missing],
        missing_words=missing_words(missing),
        next_steps=list(play.next_steps),
        stage_listed=play.listed,
        review=shown,
        review_can_start=can_start,
        review_note=note,
        fills=fills,
        position=position + 1 if position is not None else None,
        total=len(ids),
        previous=link(position - 1) if position is not None else None,
        next=link(position + 1) if position is not None else None,
        checked_on=found.today,
    )


def may_send_gaps(access: DealAccess) -> bool:
    """Whether this person may press Send to {owner} (choice 18): not a Viewer, and not an
    account marked No HubSpot user. With sign-in off, anyone may."""
    if access.reads_only:
        return False
    return access.auth is None or hubspot_user(access.auth.user) != "none"


async def gaps_of(
    session: AsyncSession,
    access: DealAccess,
    item: Rated,
    review: DealReviewOut | None,
    *,
    app: FastAPI,
    settings: Settings,
    today: date,
) -> DealGaps:
    """What HubSpot needs fixed on this deal (PLAN-V40 choices 17 and 18): the three groups, the
    one line, and Send to {owner}'s task in words. Free: our copy only, and one small read for
    the owner. `review`: the review the page shows this person, so a doesn't-match line comes
    only from a review they may see."""
    playbook = load_playbook()
    missing = playbook.missing(item.facts, playbook.play(item.facts.pipeline, item.facts.stage))
    ready = review if review is not None and review.status == "ready" else None
    found = gap_rules.deal_gaps(
        missing=missing,
        ages=item.scores.stale,
        review=ready.review if ready is not None else None,
        # When it began: it read the deal then, so a field changed since may be answered (T2-5).
        review_made=ready.created_at if ready is not None else None,
        today=today,
        changed_at=dict(read_field_ages(item.record.deal.field_changed_at).items()),
    )
    owner_id = item.record.deal.owner_id
    name, active = (
        await store.owner_state(session, owner_id) if owner_id and found else (None, False)
    )
    return DealGaps(
        items=found,
        sentence=gap_rules.sentence(found),
        task=gap_rules.gaps_task(
            found,
            deal_name=item.row.name,
            owner_id=owner_id or None,
            owner=shown_name(owner_id, name) if owner_id else None,
            owner_active=active,
            may_send=may_send_gaps(access),
            waiting_for=sending_state(app, settings).waiting_for,
            today=today,
        ),
    )


async def one_rated(
    session: AsyncSession, access: DealAccess, deal_id: str, *, settings: Settings, now: datetime
) -> Rated:
    """One active deal this person may see, read on its own and rated. Raises `deal_not_found`
    or `deal_not_active` (404) in plain words."""
    record = await store.one_deal(session, deal_id, now=now)
    if record is None or not visibility.may_see_deal(access, record.deal.owner_id):
        raise deal_not_found()
    if not record.active:
        raise deal_not_active()
    today = now.astimezone(MELBOURNE).date()
    [item] = await rate_all([record], today, settings.today_quiet_days)
    return item


async def review_now(
    session: AsyncSession, row: DealReview, *, reused: bool = False, unchanged: bool = False
) -> DealReviewOut:
    """The review as the contract has it, with a review's usual time while it runs (PLAN-V31
    T2-2), read from the search log at most once a minute."""
    usual = await usual_seconds(session, reviews.STEP) if row.status == "reviewing" else None
    return review_out(row, reused=reused, unchanged=unchanged, usual_seconds=usual)


async def open_review(
    session: AsyncSession,
    access: DealAccess,
    deal_id: str,
    *,
    again: bool,
    anyway: bool = False,
    settings: Settings,
    runner: ReviewRunner,
    now: datetime,
) -> tuple[DealReviewOut, bool]:
    """The deal's review once its page is open: a ready one (free), else the one running, else a
    new one, run in the background. Also whether it is ready now (the route answers 200, else
    202). Raises the review's refusals in plain words: reviews off, the day cap reached.

    Review again (`again`) on a deal where nothing the review reads has changed gives the ready
    review back, `unchanged`, free (PLAN-V40 choice 29); Review anyway (`anyway`) starts a new one
    even then.

    It reads the deal and its stage only (PLAN-V40 T1-5): who may see it and whether it is
    active. The review reads the rest itself (`review.build_pack`), in the background."""
    deal = await session.get(HubSpotDeal, deal_id)
    if deal is None or not visibility.may_see_deal(access, deal.owner_id):
        raise deal_not_found()
    if not await store.is_active(session, deal):
        raise deal_not_active()
    try:
        started = await reviews.start_review(
            session,
            deal_id,
            settings=settings,
            reports=access.reports,
            made_by=access.auth.user.id if access.auth is not None else None,
            again=again or anyway,
            anyway=anyway,
            running=runner.running,
            now=now,
        )
    except reviews.ReviewRefused as error:
        raise refused(error) from None
    if started.joined and not reviews.may_see(started.review, reports=access.reports):
        raise review_running()  # one made with a research report this person can't see
    if started.new:
        runner.start(started.review.id, reviews.ReviewContext.of(settings, reports=access.reports))
    answer = await review_now(
        session, started.review, reused=started.reused, unchanged=started.unchanged
    )
    return answer, started.reused


async def read_review(
    session: AsyncSession,
    access: DealAccess,
    deal_id: str,
    review_id: uuid.UUID,
    *,
    runner: ReviewRunner,
    now: datetime,
) -> DealReviewOut:
    """One review of the deal, as it is now: the page asks every 2 seconds while it runs."""
    deal = await session.get(HubSpotDeal, deal_id)
    if deal is None or not visibility.may_see_deal(access, deal.owner_id):
        raise deal_not_found()
    row = await session.get(DealReview, review_id)
    if row is None or row.hubspot_deal_id != deal_id:
        raise review_not_found()
    if row.status == "reviewing":
        await reviews.running_review(session, deal_id, runner.running, now)  # a left-over: failed
        await session.refresh(row)
    if not reviews.may_see(row, reports=access.reports):
        raise review_not_found()
    return await review_now(session, row)
