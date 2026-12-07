"""Today's hook (PLAN-V35 T1-4, choice 7): how a project adds its own items to Today and to Home's
"Needs you today", like Finance's "Claims to approve" or Calendar's "How did it go?".

The core never imports a project. Each project hands over one reader in `AppSpec.today_items`: an
async function of a session and who asks (`TodayAsk`: the person, their ticks and now) that gives
the person's items (`TodayItem`). `for_person` reads every loaded project's reader for whoever is
signed in, through `gather`. It has two callers, so both give the same items in the same order:
Companies' Today (`apps/companies/today.py`), which sends them in Today's one answer as `items`,
and `GET /api/v1/today/items` (`core/api/today.py`), for anyone signed in. Today needs the Call
logs or the Meetings tick, so the route is how a person with neither, like a Finance approver,
gets their items on Home's "Needs you today".

- **Fixed rules, no AI.** A reader reads its own tables only: no Claude, no HubSpot request and no
  website, because Today opens often. It never writes.
- **Where an item goes** (`place`): `next_up`, something to do now (a claim sent back to fix), or
  `waiting`, something that waits on the person (claims to approve).
- **The order** in each place: the soonest due first, an item with no due time after those with
  one, then the heaviest (`weight`, 0 to 100), then by id, so the order never changes between two
  reads. Next up's items come first in the list, then Waiting's.
- **Kept short** (the plan's Risks: "More on Today"): a project gives at most 5 items
  (`PER_PROJECT`), and Today shows at most 5 in Next up and 5 in Waiting from all projects
  (`NEXT_UP_MOST`, `WAITING_MOST`, TBC at the look). When there are more, what is late or due
  within 2 hours stays first, then the heaviest, then the soonest due. So a late item is never
  cut by ones with no due time, the weight decides the rest, and the due time decides the order.
  A key given twice counts once: the one that would stay first.
- **Ticks.** A reader checks the person's ticks itself (`TodayAsk.may`) before it reads. As a
  second check, an item can name the ticks it needs (`TodayItem.needs`): `gather` leaves it out
  for someone with none of them.
- **A broken project is left out.** Its reader runs inside a savepoint: one that raises, or gives
  something that isn't a list of items, adds nothing, and the others still show. An item that
  breaks a rule below (a link that isn't a page of this app, a due time with no time zone) is left
  out on its own. Each leaves one log line with the project's name and the error's type: never the
  item's words, a person or a company.
- **The words** (`title`, `line`, `button`) go on screen as they are: plain words, never an email
  address or a phone number, and a client's name only if the person may see that client. A title
  or a line that is too long (a long company name) is cut with "…", not left out.

The website draws them (F `apps/assistant/today/`). An item due within 2 hours, or late, is as
urgent as a meeting that starts soon (`DUE_SOON`, the same 2 hours as Next up's meetings).
"""

import logging
import re
import uuid
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, Final, Literal

from pydantic import Field, ValidationError, field_validator
from sqlalchemy.ext.asyncio import AsyncSession

from core.api.access import can_feature
from core.api.models import OutModel
from core.auth.features import is_viewer

if TYPE_CHECKING:
    from core.apps import AppSpec
    from core.auth.models import User
    from core.auth.sessions import AuthContext

log = logging.getLogger(__name__)

PER_PROJECT: Final = 5  # the most items one project adds
NEXT_UP_MOST: Final = 5  # the most items all projects add to Next up (TBC at the look)
WAITING_MOST: Final = 5  # the most they add to Waiting on you (TBC at the look)
# An item due within this long, or late, is as urgent as a meeting that starts soon (the website's
# `MEETING_SOON_MS`). The website decides it from `due_at`, as the clock moves while Today is open.
DUE_SOON: Final = timedelta(hours=2)

KEY_MAX: Final = 120
TITLE_MAX: Final = 80
LINE_MAX: Final = 140
BUTTON_MAX: Final = 24
LINK_MAX: Final = 300
COUNT_MAX: Final = 9_999
DEFAULT_WEIGHT: Final = 50

TodayPlace = Literal["next_up", "waiting"]
_NEVER: Final = datetime.max.replace(tzinfo=UTC)  # sorts an item with no due time last

_KEY: Final = re.compile(r"[A-Za-z0-9_.:-]+")
_KIND: Final = re.compile(r"[a-z][a-z0-9_]{0,39}")
_APP: Final = re.compile(r"[a-z][a-z0-9_]{0,39}")
# A page of this app: a path, never another site (`//host`, `/\host`), with no space or control
# character in it.
_LINK: Final = re.compile(r"/(?![/\\])[^\s\x00-\x1f\x7f\\]*")


@dataclass(frozen=True)
class TodayAsk:
    """Who Today is for, and when it is."""

    user: "User | None"  # None: sign-in is off, so nobody is "me"
    now: datetime  # UTC, with its zone
    may: Callable[[str], bool]  # whether the person has a tick, like "finance.approve"

    @property
    def user_id(self) -> uuid.UUID | None:
        return self.user.id if self.user is not None else None

    @property
    def viewer(self) -> bool:
        """A Viewer looks but never changes: an item that asks them to act is no use to them."""
        return self.user is not None and is_viewer(self.user.role)


@dataclass(frozen=True)
class TodayItem:
    """One item a project adds to Today (see the module text).

    `key` is the item's own id inside its project, the same at every read while the item stands
    for the same thing, like "claims_to_approve" or "claim_sent_back:7f3a": the website keeps Not
    now and the keyboard's place by it. `kind` names what it is, for its icon, like
    "claims_to_approve". `link` is the page of this app that deals with it, like
    "/finance/approve". With nothing to do, the project gives no item: never one with a count
    of 0."""

    key: str
    kind: str
    title: str  # like "Claims to approve": at most 80 characters
    link: str
    place: TodayPlace
    line: str | None = None  # one line under the title, like "The oldest has waited 8 days"
    due_at: datetime | None = None  # when it is due, with its time zone. None: no due time
    weight: int = DEFAULT_WEIGHT  # 0 to 100: the heaviest stay when Today is full
    count: int | None = None  # how many things it stands for, like 4 claims. None: one thing
    button: str | None = None  # its main button's words, like "Approve". None: "Open"
    needs: tuple[str, ...] = ()  # the ticks, any of which shows it. None named: everyone


type TodayReader = Callable[[AsyncSession, TodayAsk], Awaitable[Sequence[TodayItem]]]


class TodayItemOut(OutModel):
    """An item a project added to Today (PLAN-V35 T1-4), as the website draws it: in Next up or in
    Waiting on you, by fixed rules, with no AI."""

    id: str = Field(
        description="Its id on Today, the same at every read: the project's name, a colon, then "
        "the project's own key for it. Not now, Undo and the keyboard's place go by it",
        examples=["finance:claims_to_approve"],
        max_length=KEY_MAX + 41,
    )
    app: str = Field(
        description="The project it came from, by name, for its tab's name and colour",
        examples=["finance"],
    )
    kind: str = Field(
        description="What it is, in the project's own words, for its icon. A kind the website "
        "doesn't know yet is drawn the plain way",
        examples=["claims_to_approve"],
    )
    title: str = Field(
        description="What to do, in plain words",
        examples=["Claims to approve"],
        max_length=TITLE_MAX,
    )
    line: str | None = Field(
        description="One line under the title. null: none",
        examples=["The oldest has waited 8 days"],
        max_length=LINE_MAX,
    )
    link: str = Field(
        description="The page of this app that deals with it: a path, never another site",
        examples=["/finance/approve"],
        max_length=LINK_MAX,
    )
    place: TodayPlace = Field(
        description="`next_up`: something to do now, for Next up's list (and Home's Needs you "
        "today, its first 3). `waiting`: something that waits on me, for Waiting on you"
    )
    due_at: datetime | None = Field(
        description="When it is due, in UTC. An item due within 2 hours, or late, is as urgent "
        "as a meeting that starts soon. null: no due time"
    )
    weight: int = Field(
        ge=0,
        le=100,
        description="How much it matters, 0 to 100 (50 when the project doesn't say): between "
        "two items due at the same time, the heavier comes first",
    )
    count: int | None = Field(
        ge=1,
        le=COUNT_MAX,
        description="How many things it stands for, like 4 claims, for a number on its row and "
        "in Home's count. null: one thing",
    )
    button: str | None = Field(
        description="Its main button's words. null: Open",
        examples=["Approve"],
        max_length=BUTTON_MAX,
    )

    @field_validator("title", "line", "button")
    @classmethod
    def _one_line(cls, value: str | None) -> str | None:
        if value is not None and (not value.strip() or any(ord(char) < 32 for char in value)):
            raise ValueError("one line of words")
        return value

    @field_validator("due_at")
    @classmethod
    def _in_utc(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("a due time needs its time zone")
        return value.astimezone(UTC)


class BadItem(ValueError):
    """An item that breaks one of the hook's rules. Its words never go in the message."""


def shown(app: str, item: TodayItem) -> TodayItemOut:
    """A project's item as the website gets it, or `BadItem` when it breaks a rule."""
    if not isinstance(item, TodayItem):
        raise BadItem("not a TodayItem")
    if not isinstance(item.key, str) or not _KEY.fullmatch(item.key) or len(item.key) > KEY_MAX:
        raise BadItem("key")
    if not isinstance(item.kind, str) or not _KIND.fullmatch(item.kind):
        raise BadItem("kind")
    if not isinstance(item.link, str) or not _LINK.fullmatch(item.link):
        raise BadItem("link")
    if not isinstance(item.needs, tuple | list) or not all(
        isinstance(tick, str) for tick in item.needs
    ):
        raise BadItem("needs")
    try:
        return TodayItemOut(
            id=f"{app}:{item.key}",
            app=app,
            kind=item.kind,
            title=_cut(item.title, TITLE_MAX),
            line=_cut(item.line, LINE_MAX),
            link=item.link,
            place=item.place,
            due_at=item.due_at,
            weight=item.weight,
            count=item.count,
            button=item.button,
        )
    except ValidationError as error:
        # Only which fields were wrong: a field's value may hold a person or a company.
        fields = sorted({str(part["loc"][0]) for part in error.errors() if part["loc"]})
        raise BadItem(", ".join(fields) or "item") from None


def _cut[Words: (str, None, str | None)](words: Words, most: int) -> Words:
    """A title or a line that is too long ends in "…": a long name never drops the whole item."""
    if isinstance(words, str) and len(words) > most:
        return words[: most - 1].rstrip() + "…"
    return words


type _Stays = Callable[[TodayItemOut], tuple[bool, int, bool, datetime, str]]


def _stays(now: datetime) -> _Stays:
    """What stays when there are too many: what is late or due within `DUE_SOON` first, then the
    heaviest, then the soonest due."""
    soon = now + DUE_SOON

    def key(item: TodayItemOut) -> tuple[bool, int, bool, datetime, str]:
        urgent = item.due_at is not None and item.due_at <= soon
        return (not urgent, -item.weight, *_soonest(item)[:2], item.id)

    return key


def _soonest(item: TodayItemOut) -> tuple[bool, datetime, int, str]:
    """The order on screen: the soonest due, none due last, then the heaviest, then by id."""
    return (item.due_at is None, item.due_at or _NEVER, -item.weight, item.id)


def in_order(items: Sequence[TodayItemOut], now: datetime) -> list[TodayItemOut]:
    """Next up's items, then Waiting's, each the soonest due first (see the module text), with at
    most `NEXT_UP_MOST` and `WAITING_MOST` of them: what is late or due soon stays first, then the
    heaviest."""
    ordered: list[TodayItemOut] = []
    stays = _stays(now)
    for place, most in (("next_up", NEXT_UP_MOST), ("waiting", WAITING_MOST)):
        here = sorted((item for item in items if item.place == place), key=stays)[:most]
        ordered.extend(sorted(here, key=_soonest))
    return ordered


def _checked(app: str, given: object, ask: TodayAsk) -> list[TodayItemOut]:
    """One project's items, each checked: the person's ticks, the rules, one id once, and at most
    `PER_PROJECT`, the heaviest."""
    if isinstance(given, str | bytes) or not isinstance(given, Sequence):
        raise BadItem("not a list of items")
    kept: dict[str, TodayItemOut] = {}
    bad: list[str] = []
    stays = _stays(ask.now)
    for item in given:
        try:
            made = shown(app, item)
        except BadItem as error:
            bad.append(str(error))
            continue
        if item.needs and not any(ask.may(tick) for tick in item.needs):
            continue  # not this person's: left out quietly, as a page they can't open
        before = kept.get(made.id)
        if before is None or stays(made) < stays(before):
            kept[made.id] = made  # a key given twice counts once: the one that would stay
    if bad:  # one line a project, with what was wrong and never the items' words
        log.warning(
            "today_items_left_out",
            extra={"app": app, "count": len(bad), "error": "; ".join(sorted(set(bad)))},
        )
    items = sorted(kept.values(), key=stays)
    if len(items) > PER_PROJECT:
        log.info("today_items_cut", extra={"app": app, "given": len(items), "kept": PER_PROJECT})
    return items[:PER_PROJECT]


async def gather(
    session: AsyncSession, specs: Sequence["AppSpec"], ask: TodayAsk
) -> list[TodayItemOut]:
    """Every loaded project's items for this person, in Today's order (see the module text). A
    project whose reader fails is left out with one log line, and the rest still shows."""
    found: list[TodayItemOut] = []
    for spec in specs:
        # Read with defaults: a project that says nothing about Today adds nothing.
        reader: TodayReader | None = getattr(spec, "today_items", None)
        name = getattr(spec, "name", None)
        if reader is None or not isinstance(name, str) or not _APP.fullmatch(name):
            continue
        try:
            async with session.begin_nested():  # a failed read never spoils the next one
                given = await reader(session, ask)
            found.extend(_checked(name, given, ask))
        except Exception as error:  # a fault in one project never stops Today
            log.warning("today_items_failed", extra={"app": name, "error": type(error).__name__})
    return in_order(found, ask.now)


async def for_person(
    session: AsyncSession,
    specs: Sequence["AppSpec"],
    auth: "AuthContext | None",
    now: datetime,
) -> list[TodayItemOut]:
    """The items of whoever is signed in, from every loaded project: what Today sends as `items`
    and what `GET /api/v1/today/items` sends, so the two never differ. `auth` is None with sign-in
    off: nobody is "me", and every tick counts as held, as on the rest of Today. It only reads,
    and leaves the transaction to its caller."""
    ask = TodayAsk(
        user=auth.user if auth is not None else None,
        now=now,
        may=lambda tick: can_feature(auth, tick),
    )
    return await gather(session, specs, ask)
