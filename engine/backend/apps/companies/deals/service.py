"""The Deals tab (PLAN-V29 T5-5, choice 36): the owner picker, the list of active deals, one
deal's page and its review. The routes are in api_deals.py.

- **The owner picker** (`deal_owners`): Me first (when my account is linked to a HubSpot owner),
  then every other owner with active deals, by name, then Everyone, each with its count. It reads
  our copy only. It is the Deals tab's own, behind its tick: `GET /companies/team` stays as it is
  for pre-reads and follow-ups.
- **The list** (`deal_list`): the active deals of one owner (or everyone's), each with its checks
  (`checks.py`, free), red first, then amber, then green; then more flags first, then the more
  important top flag (the rules' order), then the sooner close date (none last), then the name.
  It is worked out whole, then paged, so "Next deal" (J and K) follows the same order
  (`deal_page`'s `previous` and `next`). The checks run in a thread: many deals at once.
- **One deal** (`deal_page`): its facts, checks, the stage's missing fields and next steps, its
  review and its fills. Free: it never starts a review, so the website may fetch it ahead (on a
  pointer resting on a row) without spending anything.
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
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Final

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.deals import review as reviews
from apps.companies.deals import store, visibility
from apps.companies.deals.checks import (
    MELBOURNE,
    DealChecks,
    DealFacts,
    check_deal,
    load_rules,
    melbourne_day,
)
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
    MissingOut,
    OwnerChoice,
    RatingCounts,
)
from apps.companies.deals.store import DealRecord
from apps.companies.deals.update import deal_not_found, fills_of, review_not_found
from apps.companies.deals.visibility import DealAccess
from core.api.errors import Problem
from core.config import Settings
from core.hubspot.mapping import load_field_map
from core.hubspot.models import HubSpotDeal
from core.hubspot.owners import hubspot_user, shown_name

RATING_ORDER: Final = {"red": 0, "amber": 1, "green": 2}
EVERYONE: Final = "everyone"
ME: Final = "me"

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


# --- The rows ----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Rated:
    """One deal with its facts and checks, and its row on the list."""

    record: DealRecord
    facts: DealFacts
    checks: DealChecks
    row: DealRow


def _row(record: DealRecord, facts: DealFacts, checks: DealChecks, today: date) -> DealRow:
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
        top_flag=DealFlag(id=top.id, words=top.words or "", action=top.action)
        if top is not None
        else None,
        owner_id=deal.owner_id,
        owner=deal.owner,
        hubspot_url=deal.hubspot_url,
    )


def _check_all(facts: Sequence[DealFacts], today: date, quiet_days: int) -> list[DealChecks]:
    """Every deal's checks: pure code on the facts alone, so it runs in a thread."""
    return [check_deal(item, today=today, quiet_days=quiet_days) for item in facts]


async def _rate(records: Sequence[DealRecord], today: date, quiet_days: int) -> list[Rated]:
    """Every deal's facts (read from its rows here), checks (in a thread, as a long list keeps
    the event loop busy) and row."""
    facts = [record.facts for record in records]
    checks = await asyncio.to_thread(_check_all, facts, today, quiet_days)
    return [
        Rated(record, fact, check, _row(record, fact, check, today))
        for record, fact, check in zip(records, facts, checks, strict=True)
    ]


def _order(rated: Sequence[Rated]) -> list[Rated]:
    """Red first, then amber, then green; more flags first; the more important top flag first
    (the rules' order); the sooner close date (none last); then the name and the id."""
    ranks = {rule.id: rank for rank, rule in enumerate(load_rules().checks)}

    def key(item: Rated) -> tuple[int, int, int, date, str, str]:
        row = item.row
        top = ranks.get(row.top_flag.id, len(ranks)) if row.top_flag is not None else len(ranks)
        return (
            RATING_ORDER[row.rating],
            -row.flags,
            top,
            row.close_date or date.max,
            row.name.casefold(),
            row.deal_id,
        )

    return sorted(rated, key=key)


async def in_order(
    records: Sequence[DealRecord], *, settings: Settings, now: datetime
) -> list[Rated]:
    """These deals, rated and in the list's order (the Assistant's `open_deal`, PLAN-V29 T5-6)."""
    today = now.astimezone(MELBOURNE).date()
    return _order(await _rate(records, today, settings.today_quiet_days))


def _matches(row: DealRow, rating: str | None, q: str | None) -> bool:
    if rating is not None and row.rating != rating:
        return False
    words = " ".join((q or "").casefold().split())
    return not words or words in f"{row.name} {row.company_name}".casefold()


@dataclass(frozen=True)
class Listed:
    """The whole list for one owner, in order, before paging."""

    owner: str
    owner_name: str | None
    sentence: str | None
    rows: list[Rated]  # after `rating` and `q`
    counts: RatingCounts  # before `rating` and `q`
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
) -> Listed:
    """The active deals of one owner, or everyone's, rated and in the list's order."""
    today = now.astimezone(MELBOURNE).date()
    owner_id, everyone, owner_name, empty = await _owner_of(session, access, owner)
    records: list[DealRecord] = []
    if empty is None and (everyone or visibility.may_see_deal(access, owner_id)):
        records = await store.active_records(session, owner_id=None if everyone else owner_id)
        records = [item for item in records if visibility.may_see_deal(access, item.deal.owner_id)]
    await session.commit()  # it only read: nothing is held while the checks run
    rated = _order(await _rate(records, today, settings.today_quiet_days))
    counts = RatingCounts(
        red=sum(item.row.rating == "red" for item in rated),
        amber=sum(item.row.rating == "amber" for item in rated),
        green=sum(item.row.rating == "green" for item in rated),
    )
    return Listed(
        owner=owner,
        owner_name=owner_name,
        sentence=empty,
        rows=[item for item in rated if _matches(item.row, rating, q)],
        counts=counts,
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
) -> DealPage:
    found = await ordered(
        session, access, owner=owner, rating=rating, q=q, settings=settings, now=now
    )
    return DealPage(
        owner=found.owner,
        owner_name=found.owner_name,
        sentence=found.sentence,
        items=[item.row for item in found.rows[offset : offset + limit]],
        total=len(found.rows),
        counts=found.counts,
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


def _people(record: DealRecord) -> list[DealPerson] | None:
    if record.contacts is None:
        return None
    return [
        DealPerson(
            name=contact.name,
            job_title=contact.job_title,
            last_contact=melbourne_day(contact.last_activity),
        )
        for contact in record.contacts
    ]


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
) -> DealOut:
    """One active deal, free: it never starts a review. `owner`, `rating` and `q` are the list's,
    for where the deal sits in it (Next deal)."""
    found = await ordered(
        session, access, owner=owner, rating=rating, q=q, settings=settings, now=now
    )
    ids = [item.row.deal_id for item in found.rows]
    position = ids.index(deal_id) if deal_id in ids else None
    if position is not None:
        item = found.rows[position]
    else:  # not in this list (another owner's, say): read on its own
        record = await store.one_deal(session, deal_id)
        if record is None or not visibility.may_see_deal(access, record.deal.owner_id):
            raise deal_not_found()
        if not record.active:
            raise deal_not_active()
        [item] = await _rate([record], found.today, settings.today_quiet_days)
    record, facts, checks = item.record, item.facts, item.checks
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
        contacts=_people(record),
        checks=[
            DealCheck(id=result.id, state=result.state, words=result.words, action=result.action)
            for result in checks.results
        ],
        missing=[MissingOut(id=field.id, label=field.label) for field in missing],
        missing_words=missing_words(missing),
        next_steps=list(play.next_steps),
        stage_listed=play.listed,
        review=review_out(row) if row is not None else None,
        review_can_start=can_start,
        review_note=note,
        fills=fills,
        position=position + 1 if position is not None else None,
        total=len(ids),
        previous=link(position - 1) if position is not None else None,
        next=link(position + 1) if position is not None else None,
        checked_on=found.today,
    )


async def open_review(
    session: AsyncSession,
    access: DealAccess,
    deal_id: str,
    *,
    again: bool,
    settings: Settings,
    runner: ReviewRunner,
    now: datetime,
) -> tuple[DealReviewOut, bool]:
    """The deal's review once its page is open: a ready one (free), else the one running, else a
    new one, run in the background. Also whether it is ready now (the route answers 200, else
    202). Raises the review's refusals in plain words: reviews off, the day cap reached."""
    record = await store.one_deal(session, deal_id)
    if record is None or not visibility.may_see_deal(access, record.deal.owner_id):
        raise deal_not_found()
    if not record.active:
        raise deal_not_active()
    try:
        started = await reviews.start_review(
            session,
            deal_id,
            settings=settings,
            reports=access.reports,
            made_by=access.auth.user.id if access.auth is not None else None,
            again=again,
            running=runner.running,
            now=now,
        )
    except reviews.ReviewRefused as error:
        raise refused(error) from None
    if started.joined and not reviews.may_see(started.review, reports=access.reports):
        raise review_running()  # one made with a research report this person can't see
    if started.new:
        runner.start(started.review.id, reviews.ReviewContext.of(settings, reports=access.reports))
    return review_out(started.review, reused=started.reused), started.reused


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
    return review_out(row)
