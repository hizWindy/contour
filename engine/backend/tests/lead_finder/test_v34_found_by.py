"""Migration 0042 (PLAN-V34 T2-4, choice 19): each lead keeps what found it, in `found_by`.

The column is empty by default, so old leads keep it empty. When set, it is a JSON object: the way
in, the sign or industry, the place and the search log's job id. Made-up names only (Northwind
Advisory).
"""

import uuid
from collections.abc import Iterator
from typing import Any

import psycopg
import pytest
from alembic import command
from alembic.script import ScriptDirectory
from psycopg import sql
from psycopg.types.json import Jsonb
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.tables import Lead
from core.config import get_settings
from tests.conftest import alembic_config, server_conninfo
from tests.lead_finder.factories import make_lead

MIGRATION = "0042_v34_found_by"
BEFORE = "0041_v34_reset_delete"
FOUND_BY = {
    "source": "web",
    "sign": "fast_growth",
    "industry": "energy_transition",
    "place": "Perth",
    "job_id": str(uuid.uuid5(uuid.NAMESPACE_URL, "slice:perth:industry:energy_transition")),
}


@pytest.fixture
def scratch(database_url: str) -> Iterator[tuple[str, str]]:
    """A throwaway database to move up and down: (Alembic's url, psycopg's conninfo). The shared
    test database is never rolled back."""
    settings = get_settings()
    name = f"{settings.postgres_db}_found_by"
    server = server_conninfo(settings)
    drop = sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(sql.Identifier(name))
    with psycopg.connect(server, autocommit=True) as connection:
        connection.execute(drop)
        connection.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
    try:
        yield settings.database_url(name), server_conninfo(settings, name)
    finally:
        with psycopg.connect(server, autocommit=True) as connection:
            connection.execute(drop)


def found_by_column(conninfo: str) -> tuple[str, str, str | None] | None:
    """(type, nullable, default) of `lead_finder.leads.found_by`, or None when it isn't there."""
    with psycopg.connect(conninfo, autocommit=True) as connection:
        row = connection.execute(
            "SELECT data_type, is_nullable, column_default FROM information_schema.columns "
            "WHERE table_schema = 'lead_finder' AND table_name = 'leads' "
            "AND column_name = 'found_by'"
        ).fetchone()
    return None if row is None else (row[0], row[1], row[2])


@pytest.mark.integration
def test_0042_adds_found_by_after_0041_empty_for_old_leads_and_runs_down(
    scratch: tuple[str, str],
) -> None:
    url, conninfo = scratch
    config = alembic_config(url)
    script = ScriptDirectory.from_config(config)
    assert script.get_revision(MIGRATION).down_revision == BEFORE

    command.upgrade(config, BEFORE)
    assert found_by_column(conninfo) is None
    lead_id = uuid.uuid4()
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(
            "INSERT INTO lead_finder.leads (id, company, company_key, result, score, "
            "hubspot_status, card, cost_usd, web_searches, rules_version, prompt_version) VALUES "
            "(%s, 'Northwind Advisory', 'northwind advisory', 'pass', 67, 'new', '{}', 0.9, 6, "
            "'r1', 'p1')",
            (lead_id,),
        )

    command.upgrade(config, MIGRATION)
    assert found_by_column(conninfo) == ("jsonb", "YES", None)
    with psycopg.connect(conninfo, autocommit=True) as connection:
        old = connection.execute(
            "SELECT found_by FROM lead_finder.leads WHERE id = %s", (lead_id,)
        ).fetchone()
        assert old == (None,)  # an old lead keeps it empty
        connection.execute(
            "UPDATE lead_finder.leads SET found_by = %s WHERE id = %s",
            (Jsonb(FOUND_BY), lead_id),
        )
        kept = connection.execute(
            "SELECT found_by FROM lead_finder.leads WHERE id = %s", (lead_id,)
        ).fetchone()
        assert kept == (FOUND_BY,)
        # Only a JSON object: a list or a bare word is refused.
        for wrong in (["fast_growth", "Perth"], "fast_growth"):
            with pytest.raises(psycopg.errors.CheckViolation):
                connection.execute(
                    "UPDATE lead_finder.leads SET found_by = %s WHERE id = %s",
                    (Jsonb(wrong), lead_id),
                )

    command.upgrade(config, "head")
    command.check(config)  # the model declares the same column

    command.downgrade(config, BEFORE)
    assert found_by_column(conninfo) is None
    with psycopg.connect(conninfo, autocommit=True) as connection:
        still = connection.execute(
            "SELECT company FROM lead_finder.leads WHERE id = %s", (lead_id,)
        ).fetchone()
        assert still == ("Northwind Advisory",)  # the lead stays, without the column
    command.upgrade(config, "head")
    assert found_by_column(conninfo) == ("jsonb", "YES", None)


@pytest.mark.integration
async def test_a_lead_keeps_what_found_it_and_a_lead_made_without_it_keeps_none(
    session: AsyncSession,
) -> None:
    session.add_all(
        [
            make_lead("Northwind Advisory", city="Perth", found_by=FOUND_BY),
            make_lead("Northwind Partners", city="Perth"),
        ]
    )
    await session.commit()
    found = (await session.execute(select(Lead.company, Lead.found_by))).all()
    rows: dict[str, dict[str, Any] | None] = {company: by for company, by in found}
    assert rows == {"Northwind Advisory": FOUND_BY, "Northwind Partners": None}
