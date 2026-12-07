"""Fixtures for Finance's tests that use the database."""

from typing import Any

import pytest

from apps.finance import category_store
from tests.core.auth_world import World, build_world


@pytest.fixture
async def world(session_factory: Any) -> World:
    """The real app with sign-in on, and the first eight claim categories back in: the test
    database is emptied before each test, and the migration's rows go with it."""
    async with session_factory() as db:
        await category_store.put_first(db)
        await db.commit()
    return build_world(session_factory)
