"""The week's summary from our own tables (PLAN-V41 T2-6): who gets one, what we know about the
companies they meet, and the one row a person and week has in `companies.week_summaries`. Table
code only: what a summary is, is in `week_summary.py`. It asks HubSpot and Claude nothing. The
week's meetings come from Calendar's own reader (`meeting_range.py`), so the two always agree.

- **What we know** (`known_about`), by company: the promises still open, the open deal (the person's
  own first, then the newest), the last meeting with notes, the last 3 calls and the last 3 news
  items. A meeting's notes are the ones typed in HubSpot, else what was logged about it in Contour
  HQ. News is what My accounts found, and the company's big moves from Core Signal.
- **The row** is taken under a lock for the person (`take`), so two starts at once write one summary
  and pay once, and the day's counts are right over all their weeks. Every save after that is an
  UPDATE of a row that is still being written: a person deleted meanwhile took theirs with them,
  and nothing may put it back.
- **The counts:** "Write it again" 6 times a day, and after a change 4 times a day, for one person.
  A try that Claude never answered doesn't count.
"""

import uuid
from collections import defaultdict
from collections.abc import Collection, Iterable, Mapping, Sequence
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any, Final, Literal

from sqlalchemy import and_, case, func, select, text, update
from sqlalchemy.dialects.postgresql import distinct_on, insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from apps.companies.accounts.models import AccountNews
from apps.companies.helper_models import Promise, WeekSummary
from apps.companies.meeting_step import CANCELLED
from apps.companies.promises import LOOK_BACK
from apps.companies.week_summary import Known
from core.ai_notes import MELBOURNE, day_words, money_words
from core.auth.features import effective_features, is_admin
from core.auth.models import User
from core.coresignal.changes import moves_for_companies
from core.coresignal.moves import JUMP_WORDS
from core.hubspot.deals import active_deals
from core.hubspot.models import HubSpotCall, HubSpotCompany, HubSpotDeal, HubSpotMeeting
from core.hubspot.written_notes import notes_on_meetings

# What opens the summary: it is on Calendar, and it is about client meetings (choice 11).
TICKS: Final = frozenset({"calendar.book", "companies.meetings"})
CHANGES_A_DAY: Final = 4  # written again after a meeting changed (TBC)
WRITES_A_DAY: Final = 6  # "Write it again"
TAKE_LOCK: Final = 7_244_504  # a Postgres advisory lock key, used with the person's id

PROMISES_MOST: Final = 5
CALLS_MOST: Final = 3
NEWS_MOST: Final = 3
LOOKED_THROUGH: Final = 5  # the past meetings with a company, for the last one with notes
MET_SINCE: Final = timedelta(days=90)  # as far back as our copy of meetings goes
NEWS_SINCE: Final = timedelta(days=180)

Trigger = Literal["job", "change", "person"]
type Contact = tuple[datetime, Literal["call", "meeting"]]
type KnownBy = Mapping[str, Sequence[Known]]  # by the company's HubSpot id


def gets_summary(user: User) -> bool:
    """Whether the job writes for this person: they can open the summary."""
    if not user.active:
        return False
    return is_admin(user.role) or set(effective_features(user.role, user.features)) >= TICKS


async def people(session: AsyncSession) -> list[User]:
    """Everyone who can open a summary, by name."""
    found = await session.scalars(
        select(User).where(User.active.is_(True)).order_by(func.lower(User.name), User.id)
    )
    return [user for user in found if gets_summary(user)]


# --- What we know about the companies -------------------------------------------------------------


def _day(moment: datetime) -> date:
    return moment.astimezone(MELBOURNE).date()


def _first[Row](rows: Iterable[tuple[str, Row]], most: int) -> dict[str, list[Row]]:
    """The first `most` of each company's rows."""
    found: defaultdict[str, list[Row]] = defaultdict(list)
    for company, row in rows:
        if len(found[company]) < most:
            found[company].append(row)
    return found


# A promise we still have to keep (T3-3). One whose task in HubSpot is done looks kept.
TO_KEEP: Final = and_(Promise.state == "open", Promise.task_state.is_distinct_from("done"))


async def still_to_keep(
    session: AsyncSession, promises: Collection[uuid.UUID]
) -> frozenset[uuid.UUID]:
    """Which of these promises we still have to keep. One that is gone isn't in it."""
    if not promises:
        return frozenset()
    rows = await session.scalars(
        select(Promise.id).where(Promise.id.in_(sorted(promises)), TO_KEEP)
    )
    return frozenset(rows)


async def _promises(session: AsyncSession, ids: Sequence[str], now: datetime) -> KnownBy:
    """The promises still to keep, the soonest due first."""
    rows = await session.scalars(
        select(Promise)
        .where(Promise.company_key.in_(ids), TO_KEEP, Promise.said_at >= now - LOOK_BACK)
        .order_by(Promise.due_on.asc().nulls_last(), Promise.said_at.desc(), Promise.position)
    )

    def known(one: Promise) -> Known:
        said, due = _day(one.said_at), ""
        if one.due_on is not None:
            late = one.due_on < _day(now)
            due = f", {'late: it was due' if late else 'due'} on {day_words(one.due_on)}"
        words = f"a promise we still have to keep{due}, said on {day_words(said)}"
        return Known("promise", words, one.words, said, promise=one.id)

    return _first(((one.company_key, known(one)) for one in rows), PROMISES_MOST)


async def _deals(session: AsyncSession, ids: Sequence[str], owner: str) -> KnownBy:
    """Each company's open deal: this owner's own first, then the newest."""
    deal = HubSpotDeal
    rows = await session.scalars(
        active_deals()
        .where(deal.hubspot_company_id.in_(ids))
        .ext(distinct_on(deal.hubspot_company_id))
        .order_by(
            deal.hubspot_company_id,
            case((deal.owner_id == owner, 0), else_=1),
            deal.created_in_hubspot.desc().nulls_last(),
            deal.hubspot_deal_id,
        )
    )

    def known(one: HubSpotDeal) -> Known:
        parts = ["an open deal"]
        parts += [f"at the stage {one.stage}"] if one.stage else []
        parts += [f"worth {money_words(one.amount_aud)}"] if one.amount_aud else []
        parts += [f"to close on {day_words(one.close_date)}"] if one.close_date else []
        return Known("deal", ", ".join(parts), link=one.hubspot_url)

    return {one.hubspot_company_id: [known(one)] for one in rows}


async def _meetings(session: AsyncSession, ids: Sequence[str], now: datetime) -> KnownBy:
    """The last meeting with each company that has notes."""
    met = HubSpotMeeting
    nth = (
        func.row_number()
        .over(partition_by=met.hubspot_company_id, order_by=(met.starts_at.desc(), met.hubspot_id))
        .label("nth")
    )
    last = (
        select(met.hubspot_id, nth)
        .where(
            met.hubspot_company_id.in_(ids),
            met.starts_at >= now - MET_SINCE,
            func.coalesce(met.ends_at, met.starts_at) <= now,
            func.upper(func.btrim(func.coalesce(met.outcome, ""))).not_in(sorted(CANCELLED)),
        )
        .subquery()
    )
    rows = list(
        await session.scalars(
            select(met)
            .join(last, last.c.hubspot_id == met.hubspot_id)
            .where(last.c.nth <= LOOKED_THROUGH)
            .order_by(met.starts_at.desc(), met.hubspot_id)
        )
    )
    ours = await notes_on_meetings(
        session, [one.hubspot_id for one in rows], since=now - 2 * MET_SINCE
    )
    found: dict[str, list[Known]] = {}
    for one in rows:
        notes = (one.notes or "").strip() or "\n".join(ours.get(one.hubspot_id, ()))
        if notes and one.hubspot_company_id is not None:
            day = _day(one.starts_at)
            words = f"the last meeting with notes, on {day_words(day)}"
            known = Known("meeting", words, notes, day, one.hubspot_url)
            found.setdefault(one.hubspot_company_id, [known])
    return found


async def _calls(session: AsyncSession, ids: Sequence[str], now: datetime) -> KnownBy:
    """The last 3 calls with each company."""
    call = HubSpotCall
    nth = (
        func.row_number()
        .over(
            partition_by=call.hubspot_company_id, order_by=(call.called_at.desc(), call.hubspot_id)
        )
        .label("nth")
    )
    last = (
        select(call.hubspot_id, nth)
        .where(call.hubspot_company_id.in_(ids), call.called_at < now)
        .subquery()
    )
    rows = await session.scalars(
        select(call)
        .join(last, last.c.hubspot_id == call.hubspot_id)
        .where(last.c.nth <= CALLS_MOST)
        .order_by(call.called_at.desc(), call.hubspot_id)
    )
    found: defaultdict[str, list[Known]] = defaultdict(list)
    for one in rows:
        if one.hubspot_company_id is None or one.called_at is None:
            continue
        day = _day(one.called_at)
        ended = f", ended as {one.outcome}" if one.outcome else ""
        found[one.hubspot_company_id].append(
            Known(
                "call",
                f"a call on {day_words(day)}{ended}",
                one.note or one.title,
                day,
                one.hubspot_url,
            )
        )
    return found


def _news_of_accounts(items: Iterable[Mapping[str, Any]]) -> Iterable[Known]:
    """My accounts' saved news, without an item that has no words or no day."""
    for item in items:
        try:
            day, words = date.fromisoformat(str(item.get("day"))), str(item.get("what") or "")
        except ValueError:
            continue
        if words.strip():
            link = str(item.get("url") or "") or None
            yield Known("news", f"news from {day_words(day)}", words, day, link)


async def _news(session: AsyncSession, ids: Sequence[str], now: datetime) -> KnownBy:
    """The last 3 news items about each company, the newest first."""
    since = now - NEWS_SINCE
    found: defaultdict[str, list[Known]] = defaultdict(list)
    saved = await session.execute(
        select(AccountNews.hubspot_id, AccountNews.items)
        .where(AccountNews.hubspot_id.in_(ids), AccountNews.month >= _day(since).replace(day=1))
        .order_by(AccountNews.month.desc())
    )
    for company, items in saved.all():
        found[company] += _news_of_accounts(items)
    domains = await session.execute(
        select(HubSpotCompany.hubspot_id, HubSpotCompany.domain).where(
            HubSpotCompany.hubspot_id.in_(ids)
        )
    )
    pairs = [(company, domain) for company, domain in domains.all()]
    for company, moves in (await moves_for_companies(session, pairs, since)).items():
        for item in moves:
            day = _day(item.found_at)
            found[company] += [
                Known(
                    "news",
                    f"news found on {day_words(day)}",
                    move.words.removeprefix(f"{JUMP_WORDS}: "),
                    move.on or day,
                )
                for move in item.moves
            ]
    return {
        company: sorted(
            {one.words: one for one in reversed(items)}.values(),  # the same news twice is once
            key=lambda one: one.day or date.min,
            reverse=True,
        )[:NEWS_MOST]
        for company, items in found.items()
    }


async def known_about(
    session: AsyncSession,
    companies: Collection[str],
    *,
    owner_id: str | None,
    now: datetime,
    promises: bool,
) -> dict[str, list[Known]]:
    """What we know about each of these companies (HubSpot ids), what matters most first. One we
    know nothing of isn't in it. `promises`: What we promised is switched on."""
    ids = sorted(companies)
    if not ids:
        return {}
    parts: list[KnownBy] = [
        await _promises(session, ids, now) if promises else {},
        await _deals(session, ids, owner_id or ""),
        await _meetings(session, ids, now),
        await _calls(session, ids, now),
        await _news(session, ids, now),
    ]
    found = {key: [one for part in parts for one in part.get(key, ())] for key in ids}
    return {key: known for key, known in found.items() if known}


async def last_contacts(
    session: AsyncSession, companies: Collection[str], now: datetime
) -> dict[str, Contact]:
    """The newest call, or meeting that is over, with each of these companies."""
    ids = sorted(companies)
    if not ids:
        return {}
    call, met = HubSpotCall, HubSpotMeeting
    calls = await session.execute(
        select(call.hubspot_company_id, func.max(call.called_at))
        .where(call.hubspot_company_id.in_(ids), call.called_at < now)
        .group_by(call.hubspot_company_id)
    )
    meetings = await session.execute(
        select(met.hubspot_company_id, func.max(met.starts_at))
        .where(
            met.hubspot_company_id.in_(ids),
            met.starts_at < now,
            func.coalesce(met.ends_at, met.starts_at) <= now,
            func.upper(func.btrim(func.coalesce(met.outcome, ""))).not_in(sorted(CANCELLED)),
        )
        .group_by(met.hubspot_company_id)
    )
    found: dict[str, Contact] = {}
    for company, at in calls.all():
        if company is not None and at is not None:
            found[company] = (at, "call")
    for company, at in meetings.all():
        if company is not None and (company not in found or at > found[company][0]):
            found[company] = (at, "meeting")
    return found


# --- The one row a person and week has -----------------------------------------------------------


async def of_week(session: AsyncSession, user_id: uuid.UUID, monday: date) -> WeekSummary | None:
    """The row as it is now, also when this session has read it before: `take` changes it with one
    statement, and the answer to "Write it again" must say that it is being written."""
    return await session.scalar(
        select(WeekSummary)
        .where(WeekSummary.user_id == user_id, WeekSummary.week_start == monday)
        .execution_options(populate_existing=True)
    )


async def saved_weeks(
    session: AsyncSession, since: date, *, user_id: uuid.UUID | None = None
) -> list[tuple[uuid.UUID, date]]:
    """(the person, the Monday) of each saved summary of a week from `since` on: everyone's, or one
    person's."""
    asked = select(WeekSummary.user_id, WeekSummary.week_start).where(
        WeekSummary.week_start >= since
    )
    if user_id is not None:
        asked = asked.where(WeekSummary.user_id == user_id)
    rows = await session.execute(asked.order_by(WeekSummary.week_start, WeekSummary.user_id))
    return [(person, monday) for person, monday in rows.all()]


async def used_today(
    session: AsyncSession, user_id: uuid.UUID, today: date, trigger: Trigger = "person"
) -> int:
    """How often this person's summaries were written again today, over all their weeks."""
    counted: InstrumentedAttribute[int] = (
        WeekSummary.person_rewrites if trigger == "person" else WeekSummary.change_rewrites
    )
    used = await session.scalar(
        select(func.coalesce(func.sum(counted), 0)).where(
            WeekSummary.user_id == user_id, WeekSummary.rewrites_on == today
        )
    )
    return int(used or 0)


def _job_wants(row: WeekSummary, today: date) -> bool:
    """Whether the morning job writes this one: not when it was written today already, unless a
    meeting changed since, or that try didn't work."""
    if row.status != "ready" or row.changed_at is not None or row.written_at is None:
        return True
    return _day(row.written_at) < today


async def take(
    session: AsyncSession,
    user_id: uuid.UUID,
    monday: date,
    trigger: Trigger,
    *,
    now: datetime,
    stuck_before: datetime,
) -> uuid.UUID | None:
    """Takes this person's summary of the week, to write it. None: there is nothing to write, it is
    being written, the day's limit is reached, or the account is deleted or switched off.

    The text from before stays in the row until the new one is saved over it. The caller commits,
    and until then no other start can take one of this person's."""
    lock = text("SELECT pg_advisory_xact_lock(CAST(:space AS integer), hashtext(:key))")
    await session.execute(lock, {"space": TAKE_LOCK, "key": str(user_id)})
    # Held until the caller commits, so a Delete waits, and then takes this row with it.
    account = select(User.id).where(User.id == user_id, User.active.is_(True))
    if await session.scalar(account.with_for_update(read=True)) is None:
        return None
    today = _day(now)
    row = await session.scalar(
        select(WeekSummary)
        .where(WeekSummary.user_id == user_id, WeekSummary.week_start == monday)
        .with_for_update()
        .execution_options(populate_existing=True)  # what another press did while this one waited
    )
    if row is not None:
        if row.status == "drafting" and row.started_at >= stuck_before:
            return None
        if trigger == "job" and not _job_wants(row, today):
            return None
    most = {"change": CHANGES_A_DAY, "person": WRITES_A_DAY}.get(trigger)
    if most is not None and await used_today(session, user_id, today, trigger) >= most:
        return None
    counted_today = row is not None and row.rewrites_on == today
    changes = row.change_rewrites if row is not None and counted_today else 0
    writes = row.person_rewrites if row is not None and counted_today else 0
    values: dict[str, Any] = {
        "status": "drafting",
        "trigger": trigger,
        "made_by": user_id if trigger == "person" else None,
        "stage": 0,
        "rewrites_on": today,
        "change_rewrites": changes + (trigger == "change"),
        "person_rewrites": writes + (trigger == "person"),
        "changed_at": None,  # the meetings are read from here on
        "error": None,
        "started_at": now,
        "finished_at": None,
    }
    taken: uuid.UUID | None = await session.scalar(
        insert(WeekSummary)
        .values(id=uuid.uuid4(), user_id=user_id, week_start=monday, **values)
        .on_conflict_do_update(
            index_elements=[WeekSummary.user_id, WeekSummary.week_start],
            set_={**values, "updated_at": func.now()},
        )
        .returning(WeekSummary.id)
    )
    return taken


async def _save(session: AsyncSession, row_id: uuid.UUID, **values: Any) -> bool:
    """Saves into a row that is still being written. False: it is gone, or no longer ours."""
    saved = await session.scalar(
        update(WeekSummary)
        .where(WeekSummary.id == row_id, WeekSummary.status == "drafting")
        .values(**values)
        .returning(WeekSummary.id)
        .execution_options(synchronize_session=False)
    )
    return saved is not None


async def reading_done(session: AsyncSession, row_id: uuid.UUID) -> bool:
    """The meetings are read, and Claude is asked next. The caller commits."""
    return await _save(session, row_id, stage=1)


async def finish(
    session: AsyncSession,
    row_id: uuid.UUID,
    *,
    headline: str | None,
    meetings: Sequence[Mapping[str, Any]],
    sources: Sequence[Mapping[str, Any]],
    facts: Mapping[str, Any],
    tasks_missing: bool,
    copied_at: datetime | None,
    fingerprint: str,
    now: datetime,
) -> bool:
    """The new summary takes the place of the one from before. The caller commits."""
    return await _save(
        session,
        row_id,
        status="ready",
        stage=2,
        headline=headline,
        meetings=[dict(one) for one in meetings],
        sources=[dict(one) for one in sources],
        facts=dict(facts),
        tasks_missing=tasks_missing,
        copied_at=copied_at,
        fingerprint=fingerprint,
        ai_written=True,
        error=None,
        finished_at=now,
        written_at=now,
    )


async def keep_as_it_is(
    session: AsyncSession, row_id: uuid.UUID, *, fingerprint: str, now: datetime
) -> bool:
    """No meeting is left to write about: what was written stays. The caller commits."""
    return await _save(
        session, row_id, status="ready", stage=2, fingerprint=fingerprint, finished_at=now
    )


async def fail(
    session: AsyncSession, row_id: uuid.UUID, why: str, *, code: str, counts: bool, now: datetime
) -> None:
    """Ends a try that didn't work. The text from before stays. `counts`: it is one of the day's
    tries. The caller commits."""
    back = 0 if counts else 1
    given_back = {
        name: func.greatest(
            column - case((WeekSummary.trigger == trigger, back), else_=0),
            0,
        )
        for name, column, trigger in (
            ("change_rewrites", WeekSummary.change_rewrites, "change"),
            ("person_rewrites", WeekSummary.person_rewrites, "person"),
        )
    }
    facts = WeekSummary.facts.op("||")(func.jsonb_build_object("error_code", code))
    await _save(
        session, row_id, status="failed", error=why, facts=facts, finished_at=now, **given_back
    )


async def mark_changed(
    session: AsyncSession, user_id: uuid.UUID, monday: date, at: datetime | None
) -> None:
    """A meeting of this week changed since its summary was written. None: it changed back. The
    caller commits."""
    await session.execute(
        update(WeekSummary)
        .where(WeekSummary.user_id == user_id, WeekSummary.week_start == monday)
        .values(changed_at=at)
        .execution_options(synchronize_session=False)
    )


async def add_cost(session: AsyncSession, row_id: uuid.UUID, cost_usd: Decimal) -> None:
    """Adds one request's cost to the row, if it is still there. The caller commits."""
    await session.execute(
        update(WeekSummary)
        .where(WeekSummary.id == row_id)
        .values(cost_usd=WeekSummary.cost_usd + cost_usd)
        .execution_options(synchronize_session=False)
    )
