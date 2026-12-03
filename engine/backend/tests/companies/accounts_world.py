"""What the My accounts tests share (PLAN-V29 T4-1): a fake Claude for the news checks, people
linked to made-up HubSpot owners, their companies, and a scan run to its end. Made-up names only.

- `NewsClaude` answers each news check by the company's name in the prompt: its items, its cost
  and the pages its search returned. Any other company: nothing found, for US$0.05. It can raise
  for a company, or wait until a test lets it go.
- `linked(...)` makes an account that signs in, with its ticks, linked to a HubSpot owner.
"""

import asyncio
from collections.abc import Mapping, Sequence
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

from pydantic import BaseModel
from sqlalchemy import select, update

from apps.companies.accounts.models import AccountPick, AccountScan
from apps.companies.accounts.news import NewsAnswer, NewsItem
from apps.companies.accounts.scan import AccountScanner
from core.auth.models import User
from core.claude.client import Reply, Source, Thinking, WebTools
from core.claude.pricing import Usage
from core.config import Settings
from core.coresignal.growth import GrowthMarks
from core.hubspot.matching import clean_name
from core.hubspot.models import HubSpotCompany
from core.sources.models import PropertyRecordRow
from tests.companies.helpers import company
from tests.companies.research_world import person
from tests.core.auth_world import World

COMPANIES = ["companies.companies", "companies.call_prep"]
WITH_RESEARCH = [*COMPANIES, "companies.research"]
WITH_BOTH = [*WITH_RESEARCH, "lead_finder.results"]
LEAD_PROJECTS = ("lead_finder",)

type Answer = tuple[Sequence[NewsItem], str, Sequence[str]]


class NewsClaude:
    """The news checks' Claude (see the module text)."""

    def __init__(
        self,
        answers: Mapping[str, Answer] | None = None,
        *,
        fail: Mapping[str, BaseException] | None = None,
        hold: str | None = None,
        unfit: Mapping[str, int] | None = None,
    ) -> None:
        self.answers = dict(answers or {})
        self.fail = dict(fail or {})
        self.hold = hold  # the company whose check waits for `release`
        # How many of a company's next requests give an answer that doesn't fit the form
        self.unfit = dict(unfit or {})
        self.release = asyncio.Event()
        self.waiting = asyncio.Event()
        self.asked: list[str] = []
        self.prompts: list[str] = []
        self.webs: list[WebTools | None] = []

    async def ask[T: BaseModel](
        self,
        *,
        system: str,
        prompt: str,
        form: type[T],
        web: WebTools | None = None,
        model: str | None = None,
        effort: str | None = None,
        max_continues: int | None = None,
        max_tokens: int | None = None,
        thinking: Thinking | None = None,
    ) -> Reply[T]:
        name = prompt.split("\n", 1)[0].removeprefix("Company: ")
        self.asked.append(name)
        self.prompts.append(prompt)
        self.webs.append(web)
        if name == self.hold:
            self.waiting.set()
            await self.release.wait()
        if name in self.fail:
            raise self.fail[name]
        items, cost, pages = self.answers.get(name, ((), "0.05", ()))
        fits = self.unfit.get(name, 0) <= 0
        if not fits:
            self.unfit[name] -= 1
        return Reply(
            model=model or "claude-sonnet-5-5",
            stop_reason="end_turn" if fits else "max_tokens",
            parsed=NewsAnswer(items=list(items)) if fits else None,  # type: ignore[arg-type]
            text="",
            sources=tuple(Source(url=page) for page in pages),
            queries=(f"{name} news",),
            usage=Usage(web_searches=2),
            cost_usd=Decimal(cost),
            request_id=f"req-{len(self.asked)}",
        )


def scan_settings(**changes: Any) -> Settings:
    values: dict[str, Any] = {
        "hubspot_names_to_claude_ok": False,
        "auth_required": True,
        "account_scan_cap_usd": Decimal("40"),
    }
    values.update(changes)
    return Settings(_env_file=None, **values)


def a_news_item(kind: str, days_ago: int, *, today: date, strong: bool = False) -> NewsItem:
    return NewsItem(
        kind=kind,
        what=f"News of the {kind} kind.",
        happened_on=(today - timedelta(days=days_ago)).isoformat(),
        url=f"https://news.example.com/{kind}-{days_ago}",
        strong=strong,
    )


async def linked(
    world: World,
    login: str,
    owner_id: str | None,
    features: list[str] | None = None,
    *,
    role: str = "staff",
    no_hubspot_user: bool = False,
) -> User:
    """An account that signs in with `login`, linked to the HubSpot owner `owner_id` (or not)."""
    made = (await person(world, login, role, features or WITH_RESEARCH)).user
    async with world.factory() as db:
        await db.execute(
            update(User)
            .where(User.id == made.id)
            .values(
                hubspot_owner_id=owner_id,
                hubspot_owner_matched_by="person" if owner_id else None,
                no_hubspot_user=no_hubspot_user,
            )
        )
        await db.commit()
        found = await db.get(User, made.id)
    assert found is not None
    return found


def owned(hubspot_id: str, name: str, owner_id: str, **more: Any) -> HubSpotCompany:
    """A HubSpot company of an owner, quiet since June 2026 unless said."""
    values: dict[str, Any] = {
        "city": "Perth",
        "employees": 200,
        "last_activity": datetime(2026, 6, 1, 1, tzinfo=UTC),
    }
    return company(hubspot_id, name, owner_id=owner_id, **{**values, **more})


def lease(name: str, ends: date, **more: Any) -> PropertyRecordRow:
    """Property Daily's lease end of a company, by its cleaned name."""
    key = clean_name(name)
    values: dict[str, Any] = {
        "source": "property_daily",
        "kind": "lease",
        "via": "lookup",
        "company": name,
        "company_key": key,
        "city": None,
        "lease_end": ends,
        "published_on": date(2026, 10, 3),
        "summary": f"{name}'s lease ends in {ends:%B %Y}.",
        "url": f"https://propertydaily.example/report/{key.replace(' ', '-')}",
        "record_key": f"lease-{key}",
        "read_at": datetime(2026, 10, 3, 1, tzinfo=UTC),
    }
    return PropertyRecordRow(**{**values, **more})


async def scan(
    world: World,
    claude: NewsClaude,
    settings: Settings,
    *,
    now: datetime | None = None,
    on_time: bool = False,
    marks: GrowthMarks | None = None,
) -> AccountScanner:
    """One scan, to its end. `marks`: when Core Signal's saved numbers count (PLAN-V30 T1-3)."""
    scanner = AccountScanner(
        sessions=world.factory,
        claude=lambda: claude,
        lead_projects=LEAD_PROJECTS,
        growth_marks=lambda: marks,
    )
    await scanner.begin(settings, now or datetime.now(UTC), on_time=on_time)
    await scanner.wait()
    return scanner


async def picks_of(world: World, owner_id: str) -> list[AccountPick]:
    async with world.factory() as db:
        rows = await db.scalars(
            select(AccountPick)
            .where(AccountPick.owner_id == owner_id)
            .order_by(AccountPick.month, AccountPick.rank)
        )
        return list(rows)


async def the_scan(world: World) -> AccountScan:
    async with world.factory() as db:
        found = await db.scalar(select(AccountScan).order_by(AccountScan.month.desc()).limit(1))
    assert found is not None
    return found
