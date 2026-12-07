from collections.abc import AsyncIterator

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from tests.calendar.world import Cal, build_cal


@pytest.fixture
async def cal(session_factory: async_sessionmaker[AsyncSession]) -> AsyncIterator[Cal]:
    made = build_cal(session_factory)
    yield made
    await made.outlook.aclose()
