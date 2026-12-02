"""Core Signal's change alerts (PLAN-V30 T2-5, choice 17): built but off.

Core Signal can post the day's changes at companies we subscribed to (headcount, job ads, new
executives, offices, the head office's city, funding) to an address of ours. Its docs show no
signature, so a long random secret in the address is the check:
`POST /api/v1/coresignal/changes/{secret}` (core/api/coresignal.py).

- **Off by default** (`coresignal_alerts_enabled`, TBC with Levi, L1: alerts on or off, and
  whether they cost credits). While it is off, or with no usable secret, every call answers 404,
  as for an address that doesn't exist, and saves nothing; and nothing subscribes.
- **The secret** (`coresignal_alerts_secret`): 32 to 200 letters, digits, - or _. One shorter, or
  with other characters, opens nothing. It is compared in constant time; a wrong one is the same
  404 and saves nothing. It never reaches a log: the request line logs the route as written in the
  code, the server's own access log is off, an error logs the route too, and core/logs.py
  redacts the secret from any text.
- **The body is untrusted:** at most `MAX_BODY_BYTES`; a JSON object, or a list of them (at most
  `MAX_ITEMS`). Each is one company: Core Signal's id, its website, which watched fields changed,
  and their new values, read with the same lenient reader as a company read (record.py): company
  numbers, job titles and days, offices' places and rounds only, each text short. Anything else
  is dropped. The shape is TBC: the docs read on 2 Dec don't show it, so the reader tries the
  likely names, and the first real alert checks them.
- **Saving:** each company's alert is one row in `core.coresignal_changes` (source `alerts`),
  with the company as our snapshots know it (by Core Signal's id, else its website). Its new
  values are laid over the company's newest snapshot and compared with it by the same rules as
  the monthly tracking (core/coresignal/moves.py), so a big change makes "Jump on this now" in the
  same place (core/coresignal/changes.py). An alert for a company with no snapshot is saved with
  no move: there is nothing to compare.
- **Subscribing** (`subscribe_tracked`): the monthly tracking subscribes the Core Signal ids of the
  companies it may read (the privacy rule holds) to our address, when the last subscription that
  worked is `RENEW_DAYS` old or more (a subscription lasts 91 days, TBC), so it is renewed before
  it ends. Only while the alerts are on, with a secret and the public address
  (`public_origin`): a laptop has none, so it never subscribes.

Log lines hold counts only: never the secret, a website or a name.
"""

import hmac
import json
import logging
import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Final

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.config import Settings
from core.coresignal.changes import ChangeCompany, save_change
from core.coresignal.client import WATCHED_FIELDS, CoreSignal
from core.coresignal.errors import CoreSignalError
from core.coresignal.growth import (
    GrowthSnapshot,
    domain_key,
    newest_by_coresignal_id,
    newest_by_domain,
)
from core.coresignal.ledger import MONTH_ZONE
from core.coresignal.models import CoreSignalCall, CoreSignalChange
from core.coresignal.moves import Move, moves_between
from core.coresignal.record import GrowthRecord, read_record

log = logging.getLogger(__name__)

ROUTE: Final = "/api/v1/coresignal/changes"
SECRET_SHAPE: Final = re.compile(r"[A-Za-z0-9_-]{32,200}")
MAX_BODY_BYTES: Final = 256 * 1024  # one alert's body (TBC: Core Signal's daily batch size)
MAX_ITEMS: Final = 500  # the most companies one alert's body may hold
MAX_KEPT: Final = 10  # the most leaders, offices or rounds a change keeps
TEXT_CHARS: Final = 80  # the most characters a place or a round's kind keeps
SUBSCRIPTION_DAYS: Final = 91  # how long a subscription lasts (the docs' summary, TBC)
RENEW_DAYS: Final = SUBSCRIPTION_DAYS - 7  # subscribe again a week before it ends

# The likely names in an alert (TBC: the docs don't show its shape).
ID_KEYS: Final = ("company_id", "coresignal_id", "id", "source_id")
WEBSITE_KEYS: Final = ("website_domain", "website", "domain")
CHANGED_KEYS: Final = ("changed_fields", "fields", "changes", "updated_fields")
DATA_KEYS: Final = ("data", "record", "company", "current", "new")
# Names an alert may give a watched field by, and the watched field each means.
FIELD_NAMES: Final[dict[str, str]] = {
    **{name: name for name in WATCHED_FIELDS},
    "active_job_postings_count": "active_job_postings",
    "active_job_postings_count_change": "active_job_postings",
    "employees_count_change": "employees_count",
}


class AlertsUnreadable(ValueError):
    """The body isn't JSON in a shape we keep."""


# --- Is it open? ----------------------------------------------------------------------------------


def usable_secret(settings: Settings) -> str | None:
    """The alert route's secret, only when it is long and plain enough (see the module text)."""
    secret = settings.coresignal_alerts_secret
    text = secret.get_secret_value().strip() if secret is not None else ""
    return text if SECRET_SHAPE.fullmatch(text) else None


def alerts_open(settings: Settings) -> bool:
    """Whether the alert route takes alerts: switched on, with a usable secret."""
    return settings.coresignal_alerts_enabled and usable_secret(settings) is not None


def secret_matches(given: str, settings: Settings) -> bool:
    """Whether the address's secret is ours: in constant time, and never while the alerts are
    off."""
    expected = usable_secret(settings)
    if not settings.coresignal_alerts_enabled or expected is None:
        return False
    return hmac.compare_digest(given.encode("utf-8"), expected.encode("utf-8"))


def alerts_address(settings: Settings) -> str | None:
    """Where Core Signal posts our alerts: the public address, the route and the secret. None
    while the alerts are off, or without a public address (a laptop)."""
    secret = usable_secret(settings)
    if not settings.coresignal_alerts_enabled or secret is None or not settings.public_origin:
        return None
    return f"{settings.public_origin}{ROUTE}/{secret}"


# --- Reading a body ------------------------------------------------------------------------------


@dataclass(frozen=True)
class Alert:
    """One company's alert, as far as we could read it: company numbers only."""

    coresignal_id: int | None
    domain: str | None
    changed: tuple[str, ...]  # the watched fields it names (those it has values for, if none)
    record: GrowthRecord  # the new values read
    present: frozenset[str]  # the watched fields with a value read


def _id(value: Any) -> int | None:
    if isinstance(value, str) and value.strip().isdigit():
        value = int(value.strip())
    if isinstance(value, bool) or not isinstance(value, int):
        return None
    return value if 0 < value < 2**62 else None


def _first_id(*sources: Mapping[str, Any]) -> int | None:
    for source in sources:
        for key in ID_KEYS:
            found = _id(source.get(key))
            if found is not None:
                return found
    return None


def _first_domain(*sources: Mapping[str, Any]) -> str | None:
    for source in sources:
        for key in WEBSITE_KEYS:
            value = source.get(key)
            if isinstance(value, str):
                text = value.strip().lower()
                text = text.split("://", 1)[-1].split("/", 1)[0].split("?", 1)[0]
                found = domain_key(text)
                if found is not None:
                    return found
    return None


def _changed(item: Mapping[str, Any]) -> list[str]:
    """The watched fields the alert says changed, each once, in the watched order."""
    named: list[str] = []
    for key in CHANGED_KEYS:
        value = item.get(key)
        if isinstance(value, list | dict):  # a list of names, or names to new values
            named = [entry for entry in value if isinstance(entry, str)]
        if named:
            break
    found = {FIELD_NAMES[name.strip()] for name in named if name.strip() in FIELD_NAMES}
    return [field for field in WATCHED_FIELDS if field in found]


def _data(item: Mapping[str, Any]) -> dict[str, Any]:
    for key in DATA_KEYS:
        value = item.get(key)
        if isinstance(value, dict):
            return value
    return dict(item)


def _count(value: Any) -> int | None:
    if isinstance(value, dict):  # like {"current": 14}
        value = value.get("current")
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    if isinstance(value, bool) or not isinstance(value, int):
        return None
    return value if 0 <= value <= 10_000_000 else None


def _present(record: GrowthRecord, data: Mapping[str, Any]) -> frozenset[str]:
    found: set[str] = set()
    if record.headcount_now is not None:
        found.add("employees_count")
    if record.open_jobs is not None:
        found.add("active_job_postings")
    if "key_executive_arrivals" in data and isinstance(data["key_executive_arrivals"], list):
        found.add("key_executive_arrivals")
    if record.offices:
        found.add("company_locations_full")
    if record.hq_city:
        found.add("hq_city")
    if "funding_rounds" in data and isinstance(data["funding_rounds"], list):
        found.add("funding_rounds")
    return frozenset(found)


def _alert(item: Mapping[str, Any]) -> Alert:
    data = _data(item)
    try:
        record = read_record(data)
    except CoreSignalError:
        record = GrowthRecord()
    jobs = _count(data.get("active_job_postings"))
    if jobs is None:
        jobs = _count(data.get("active_job_postings_count"))
    if jobs is not None:
        record = record.model_copy(update={"open_jobs": jobs})
    present = _present(record, data)
    # The watched fields it names; when it names none, those it has values for.
    changed = _changed(item) or [field for field in WATCHED_FIELDS if field in present]
    return Alert(
        coresignal_id=_first_id(item, data),
        domain=_first_domain(item, data),
        changed=tuple(changed),
        record=record,
        present=present,
    )


def read_alerts(raw: bytes) -> list[Alert]:
    """The companies in one alert's body (see the module text). `AlertsUnreadable` for a body
    that isn't JSON, or isn't an object or a list of objects."""
    try:
        data = json.loads(raw)
    except (ValueError, UnicodeDecodeError) as error:
        raise AlertsUnreadable("not JSON") from error
    if isinstance(data, dict):
        for key in ("data", "items", "results", "changes"):  # a list inside an object (TBC)
            inner = data.get(key)
            if isinstance(inner, list):
                data = inner
                break
    items = [data] if isinstance(data, dict) else data
    if not isinstance(items, list):
        raise AlertsUnreadable("not an object or a list")
    alerts = [_alert(item) for item in items[:MAX_ITEMS] if isinstance(item, dict)]
    return [alert for alert in alerts if alert.coresignal_id is not None or alert.domain]


# --- Saving ---------------------------------------------------------------------------------------


def laid_over(older: GrowthRecord, alert: Alert) -> GrowthRecord:
    """The company's newest snapshot with the alert's new values on top, for the comparison.
    A new headcount drops the snapshot's count in Australia, so the whole counts compare."""
    fields = set(alert.changed) & alert.present
    update: dict[str, Any] = {}
    record = alert.record
    if "employees_count" in fields:
        update |= {"headcount_now": record.headcount_now, "headcount_au": None, "au_scope": None}
    if "active_job_postings" in fields:
        update["open_jobs"] = record.open_jobs
    if "key_executive_arrivals" in fields:
        update["leaders_joined"] = record.leaders_joined
    if "company_locations_full" in fields:
        update["offices"] = record.offices
    if "hq_city" in fields:
        update["hq_city"] = record.hq_city
    if "funding_rounds" in fields:
        update["funding"] = record.funding
    return older.model_copy(update=update)


def _short(text: str | None) -> str | None:
    """A text on one line, at most TEXT_CHARS. None for none."""
    if not text:
        return None
    return " ".join(text.split())[:TEXT_CHARS] or None


def kept_numbers(alert: Alert) -> dict[str, Any]:
    """What a change keeps of an alert: the watched fields' new values, company facts only."""
    record, fields = alert.record, set(alert.changed) & alert.present
    numbers: dict[str, Any] = {}
    if "employees_count" in fields:
        numbers["headcount"] = record.headcount_now
    if "active_job_postings" in fields:
        numbers["open_jobs"] = record.open_jobs
    if "hq_city" in fields:
        numbers["hq_city"] = _short(record.hq_city)
    if "key_executive_arrivals" in fields:
        numbers["leaders_joined"] = [
            {"title": _short(move.title), "on": move.on.isoformat() if move.on else None}
            for move in record.leaders_joined[:MAX_KEPT]
        ]
    if "company_locations_full" in fields:
        numbers["offices"] = [
            {
                "city": _short(office.city),
                "state": _short(office.state),
                "country": _short(office.country),
            }
            for office in record.offices[:MAX_KEPT]
        ]
    if "funding_rounds" in fields:
        numbers["funding"] = [
            {
                "kind": _short(item.kind),
                "announced_on": item.announced_on.isoformat() if item.announced_on else None,
                "amount": None if item.amount is None else str(item.amount),
                "currency": _short(item.currency),
            }
            for item in record.funding[:MAX_KEPT]
        ]
    return numbers


async def _known_company(
    session: AsyncSession, alert: Alert
) -> tuple[ChangeCompany, GrowthSnapshot | None]:
    """The company as our snapshots know it (by Core Signal's id, else its website), with the
    project and page the tracking saved for it, and its newest snapshot."""
    snapshot = None
    if alert.coresignal_id is not None:
        snapshot = await newest_by_coresignal_id(session, alert.coresignal_id)
    if snapshot is None and alert.domain:
        snapshot = await newest_by_domain(session, alert.domain)
    domain = snapshot.domain if snapshot is not None else alert.domain
    hubspot_id = snapshot.hubspot_company_id if snapshot is not None else None
    app = link = None
    if domain and hubspot_id is None:
        row = (
            await session.execute(
                select(CoreSignalChange.app, CoreSignalChange.link)
                .where(CoreSignalChange.domain == domain, CoreSignalChange.app.is_not(None))
                .order_by(CoreSignalChange.received_at.desc())
                .limit(1)
            )
        ).first()
        if row is not None:
            app, link = row.app, row.link
    name = snapshot.record.name if snapshot is not None else alert.record.name
    company = ChangeCompany(domain=domain, hubspot_id=hubspot_id, app=app, name=name, link=link)
    return company, snapshot


@dataclass(frozen=True)
class AlertsSaved:
    saved: int  # companies' alerts saved
    moves: int  # big moves among them


async def save_alerts(session: AsyncSession, alerts: Iterable[Alert], at: datetime) -> AlertsSaved:
    """Saves each company's alert and its big moves (see the module text). The caller commits."""
    saved = moves = 0
    for alert in alerts:
        company, snapshot = await _known_company(session, alert)
        found: tuple[Move, ...] = ()
        if snapshot is not None and alert.changed:
            found = moves_between(
                snapshot.record,
                laid_over(snapshot.record, alert),
                older_read_on=snapshot.read_at.astimezone(MONTH_ZONE).date(),
                newer_read_on=at.astimezone(MONTH_ZONE).date(),
            )
        kept = await save_change(
            session,
            source="alerts",
            at=at,
            company=company,
            moves=found,
            coresignal_id=alert.coresignal_id,
            changed=alert.changed,
            numbers=kept_numbers(alert),
        )
        if kept is not None:
            saved += 1
            moves += len(kept.moves)
    return AlertsSaved(saved, moves)


# --- Subscribing ----------------------------------------------------------------------------------


async def subscribe_due(session: AsyncSession, now: datetime) -> bool:
    """Whether to subscribe again: no subscription has worked in the last `RENEW_DAYS`."""
    last = await session.scalar(
        select(CoreSignalCall.at)
        .where(
            CoreSignalCall.kind == "subscribe",
            CoreSignalCall.status >= 200,
            CoreSignalCall.status < 300,
        )
        .order_by(CoreSignalCall.at.desc())
        .limit(1)
    )
    return last is None or last <= now - timedelta(days=RENEW_DAYS)


@dataclass(frozen=True)
class Subscribed:
    ids: int  # companies subscribed this time
    problem: str | None  # why it didn't, in plain words


async def subscribe_tracked(
    client: CoreSignal, settings: Settings, ids: Sequence[int], *, due: bool
) -> Subscribed:
    """Subscribes these companies' Core Signal ids to our alerts, when they are on, have a public
    address, and a subscription is due. Nothing is sent otherwise (see the module text)."""
    url = alerts_address(settings)
    if url is None or not due or not ids:
        return Subscribed(0, None)
    try:
        sent = await client.subscribe(ids, url=url)
    except CoreSignalError as error:
        log.warning("coresignal_subscribe_failed", extra={"status": error.status})
        return Subscribed(0, f"{error.title}. {error.detail}")
    log.info("coresignal_subscribed", extra={"ids": sent})
    return Subscribed(sent, None)
