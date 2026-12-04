"""Migration 0040 (PLAN-V31 T2-2 and T2-4): the deal review's and the call note's `stage`, and the
indexes of a person's own deal reviews and runs, for the top bar's AI work. Made-up names only
(Northwind, Jo Sample).
"""

import psycopg
import pytest
from alembic import command
from alembic.script import ScriptDirectory

from tests.conftest import alembic_config

MIGRATION = "0040_v31_stages"
BEFORE = "0039_v31_ai_tasks"


def stage_columns(conninfo: str) -> dict[str, tuple[str, str, str | None]]:
    """The new stage columns, by table: (type, nullable, default)."""
    with psycopg.connect(conninfo, autocommit=True) as connection:
        found = connection.execute(
            "SELECT table_name, data_type, is_nullable, column_default "
            "FROM information_schema.columns WHERE table_schema = 'companies' "
            "AND table_name IN ('deal_reviews', 'call_notes') AND column_name = 'stage'"
        ).fetchall()
    return {table: (kind, nullable, default) for table, kind, nullable, default in found}


def new_indexes(conninfo: str) -> set[str]:
    with psycopg.connect(conninfo, autocommit=True) as connection:
        found = connection.execute(
            "SELECT indexname FROM pg_indexes WHERE indexname IN "
            "('ix_deal_reviews_made_by', 'ix_runs_started_by')"
        ).fetchall()
    return {name for (name,) in found}


@pytest.mark.integration
def test_0040_adds_the_stages_and_the_indexes_after_0039_and_runs_down(
    scratch_url: tuple[str, str],
) -> None:
    url, conninfo = scratch_url
    config = alembic_config(url)
    script = ScriptDirectory.from_config(config)
    assert script.get_revision(MIGRATION).down_revision == BEFORE
    assert len(script.get_heads()) == 1

    command.upgrade(config, BEFORE)
    assert stage_columns(conninfo) == {} and new_indexes(conninfo) == set()
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(
            "INSERT INTO companies.deal_reviews (id, hubspot_deal_id, status, review, error, "
            "finished_at) VALUES "
            "('00000000-0000-0000-0000-000000000501', '501', 'ready', '{}', NULL, now()), "
            "('00000000-0000-0000-0000-000000000502', '502', 'failed', NULL, 'Stopped.', now()), "
            "('00000000-0000-0000-0000-000000000503', '503', 'reviewing', NULL, NULL, NULL)"
        )
        connection.execute(
            "INSERT INTO companies.call_notes (id, company_key, company_name, text, source, "
            "called_at, status, sorted_by) VALUES "
            "('00000000-0000-0000-0000-000000000601', '101', 'Northwind', 'Spoke to Jo Sample.', "
            "'typed', now(), 'to_confirm', 'ai'), "
            "('00000000-0000-0000-0000-000000000602', '101', 'Northwind', 'Rang the office.', "
            "'typed', now(), 'sorting', 'person'), "
            "('00000000-0000-0000-0000-000000000603', '101', 'Northwind', 'No answer.', "
            "'typed', now(), 'to_confirm', 'person')"
        )

    command.upgrade(config, MIGRATION)
    assert stage_columns(conninfo) == {
        "deal_reviews": ("integer", "NO", "0"),
        "call_notes": ("integer", "YES", None),
    }
    assert new_indexes(conninfo) == {"ix_deal_reviews_made_by", "ix_runs_started_by"}
    with psycopg.connect(conninfo, autocommit=True) as connection:
        reviews = connection.execute(
            "SELECT hubspot_deal_id, stage FROM companies.deal_reviews ORDER BY hubspot_deal_id"
        ).fetchall()
        notes = connection.execute(
            "SELECT text, stage FROM companies.call_notes ORDER BY id"
        ).fetchall()
    assert reviews == [("501", 3), ("502", 0), ("503", 0)]  # ready: every step
    # Sorted by Claude: both steps. Being sorted: from the start. Sorted by hand: none.
    assert notes == [("Spoke to Jo Sample.", 2), ("Rang the office.", 0), ("No answer.", None)]

    command.downgrade(config, BEFORE)
    assert stage_columns(conninfo) == {} and new_indexes(conninfo) == set()
    with psycopg.connect(conninfo, autocommit=True) as connection:
        kept = connection.execute(
            "SELECT (SELECT count(*) FROM companies.deal_reviews), "
            "(SELECT count(*) FROM companies.call_notes)"
        ).fetchone()
    assert kept == (3, 3)  # going down drops the columns, never the rows
    command.upgrade(config, "head")
    command.check(config)  # the models declare the same columns and indexes
