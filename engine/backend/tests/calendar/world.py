"""The harness Calendar's tests share: the real app with sign-in on, the fake Microsoft behind
the real client, a clock the test moves, and people with and without the Book meetings tick.

Every name, address and password here is made up.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.calendar.connect import Outlook
from apps.calendar.tables import Connection
from core.api.deps import settings_dependency
from core.auth import admin
from core.auth.models import User
from core.config import Settings
from tests.calendar.microsoft_fake import MS_SETTINGS, FakeMicrosoft
from tests.core.auth_world import FAST, GOOD, World, build_world

API = "/api/v1/calendar"
RETURN = f"{API}/connect/return"
BOOK = "calendar.book"


@dataclass
class Cal:
    world: World
    fake: FakeMicrosoft
    settings: Settings
    outlook: Outlook

    @property
    def factory(self) -> async_sessionmaker[AsyncSession]:
        return self.world.factory

    def use(self, **values: Any) -> Settings:
        """Replaces the settings every route sees (the sign-in's and Calendar's)."""
        chosen = self.world.settings(**values)
        self.world.app.dependency_overrides[settings_dependency] = lambda: chosen
        self.settings = chosen
        return chosen

    async def person(
        self, login: str = "jo", *, role: str = "staff", features: tuple[str, ...] = (BOOK,)
    ) -> User:
        async with self.factory() as db:
            return await admin.create_person(
                db,
                email=f"{login}@contour.example",
                username=f"{login}.sample",
                name=f"{login.title()} Sample",
                role=role,
                password=GOOD,
                now=self.world.clock.now,
                apps=sorted({feature.split(".")[0] for feature in features}),
                features=list(features),
                hasher=FAST,
            )

    @asynccontextmanager
    async def signed_in(self, login: str = "jo") -> AsyncIterator[httpx.AsyncClient]:
        """A browser signed in as this person."""
        async with self.world.browser() as browser:
            answer = await browser.post(
                "/api/v1/auth/login", json={"login": f"{login}.sample", "password": GOOD}
            )
            assert answer.status_code == 200, answer.text
            yield browser

    async def connect(self, browser: httpx.AsyncClient) -> httpx.Response:
        """The whole sign-in: start, the person says yes at Microsoft, and back."""
        started = await browser.post(f"{API}/connect/start")
        assert started.status_code == 200, started.text
        code, state = self.fake.sign_in(started.json()["address"])
        return await browser.get(RETURN, params={"code": code, "state": state})

    async def row(self, user: User) -> Connection | None:
        async with self.factory() as db:
            return await db.get(Connection, user.id)


def build_cal(session_factory: async_sessionmaker[AsyncSession], **values: Any) -> Cal:
    world = build_world(session_factory)
    fake = FakeMicrosoft(world.clock)
    outlook = Outlook(fake.client())
    world.app.state.outlook = outlook
    made = Cal(world, fake, world.settings(), outlook)
    made.use(**{**MS_SETTINGS, **values})
    return made
