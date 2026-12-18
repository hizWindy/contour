"""What the demo's tests share: a clean start, and the recorder under the block.

The demo keeps a little state in its own process (what its runner has passed, and the block on
outside hosts). No test starts with another's, and none leaves its own behind.
"""

import contextlib
from collections.abc import AsyncIterator, Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.auth import admin
from core.auth.models import User
from core.config import get_settings
from core.db.engine import get_engine
from demo import block, guard
from tests.core.auth_world import FAST, GOOD
from tests.demo.network import Recorder

type Factory = async_sessionmaker[AsyncSession]
NOW = datetime.now(UTC)
ADMIN_EMAIL = "demo.admin@example.com"
API = "/api/v1"


@pytest.fixture(autouse=True)
def _a_clean_demo(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """No runner has passed anything, the block is off, and the Anthropic client's own
    environment names are not set, before and after each test."""
    for name in guard.OTHER_ENV:
        monkeypatch.delenv(name, raising=False)
    block.uninstall()
    guard.forget_runner()
    yield
    block.uninstall()
    guard.forget_runner()
    get_settings.cache_clear()


@pytest.fixture
def recorder(monkeypatch: pytest.MonkeyPatch, _a_clean_demo: None) -> Recorder:
    """A recorder where the real socket functions are. Switch the block on after asking for it,
    so the block is on top. The block comes off before the recorder does (`_a_clean_demo`)."""
    made = Recorder()
    made.install(monkeypatch)
    return made


@pytest.fixture
async def demo_database(
    recorder: Recorder,
    session_factory: Factory,
    server_env: Callable[..., None],
    monkeypatch: pytest.MonkeyPatch,
) -> AsyncIterator[Factory]:
    """The runner's steps up to the samples, on the test database (which stands in for
    `contour_demo`): the settings, the mark, the runner's own values and the block, with the
    recorder under it."""
    monkeypatch.setattr(guard, "DATABASE", get_settings().postgres_db)
    server_env(DEMO_MODE="true", ANTHROPIC_API_KEY="")
    guard.require_settings(get_settings())
    async with session_factory() as db:
        await guard.write_mark(db, NOW)
        await db.commit()
    server_env(**guard.RUNNER_ENV)
    block.install(lookups=[get_settings().postgres_host])
    await get_engine().dispose()
    yield session_factory
    await get_engine().dispose()


async def add_admin(
    factory: Factory,
    email: str = ADMIN_EMAIL,
    name: str = "Demo Admin",
    role: str = "platform_admin",
) -> User:
    """A Platform admin for the demo, as its start makes one (or a person with another role)."""
    async with factory() as db:
        return await admin.create_admin(
            db,
            email=email,
            username=email.split("@")[0].replace(".", ""),
            name=name,
            password=GOOD,
            now=NOW,
            hasher=FAST,
            role=role,
        )


@dataclass
class Site:
    """The demo site, started: its app, a browser signed in as its Platform admin, and the
    database."""

    app: FastAPI
    browser: httpx.AsyncClient
    sessions: Factory
    admin: User | None

    async def get(self, path: str, **more: Any) -> Any:
        return await self.ok("GET", path, **more)

    async def post(self, path: str, **more: Any) -> Any:
        return await self.ok("POST", path, **more)

    async def ok(self, method: str, path: str, **more: Any) -> Any:
        answer = await self.browser.request(method, f"{API}{path}", **more)
        assert answer.status_code < 300, f"{method} {path}: {answer.status_code} {answer.text}"
        return answer.json() if answer.content else None


def open_browser(app: FastAPI) -> httpx.AsyncClient:
    """A browser on the app, from the site's own address (a POST needs its origin)."""
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost")


async def sign_in(browser: httpx.AsyncClient, login: str = ADMIN_EMAIL) -> None:
    answer = await browser.post(f"{API}/auth/login", json={"login": login, "password": GOOD})
    assert answer.status_code == 200, answer.text


@contextlib.asynccontextmanager
async def open_site(
    factory: Factory, *, today: date, now: datetime = NOW, with_admin: bool = True
) -> AsyncIterator[Site]:
    """The demo as its runner starts it, on the test database: a Platform admin (unless
    `with_admin` is off), the samples filled for `today`, the app with its stand-ins, started,
    and that admin signed in."""
    from demo import samples
    from demo.app import build_app

    person = await add_admin(factory) if with_admin else None
    await samples.fill_once(factory, today=today, now=now)
    await get_engine().dispose()
    app = build_app(today, delay_seconds=0)
    app.state.hasher = FAST  # cheap passwords, as the sign-in tests use
    async with app.router.lifespan_context(app), open_browser(app) as browser:
        if person is not None:
            await sign_in(browser)
        yield Site(app=app, browser=browser, sessions=factory, admin=person)


@pytest.fixture
async def demo_site(demo_database: Factory) -> AsyncIterator[Site]:
    """The demo, started and filled for today, with its Platform admin signed in."""
    async with open_site(demo_database, today=date.today()) as site:
        yield site
