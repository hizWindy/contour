"""Migration 0049 (PLAN-V35 T4-1): Ops' tables.

It runs up and down on an empty database and on one that holds jobs, the database refuses
impossible rows, one deal makes one job (deleted or not), the old tool's file never makes the
same job twice, and the models declare what the migration makes. Made-up names only.
"""

import uuid
from collections.abc import Iterator, Mapping, Sequence
from typing import Any

import psycopg
import pytest
from alembic import command
from alembic.script import ScriptDirectory
from psycopg import sql

from core.config import get_settings
from tests.conftest import alembic_config, server_conninfo

MIGRATION = "0049_v35_ops"
TABLES = {"jobs", "variations", "job_changes", "csv_layouts"}
JOB = (
    "INSERT INTO ops.jobs (id, client_name, source, stage, hubspot_deal_id, site_address, "
    "budget_cents, spent_cents, percent_done, start_on, agreed_handover, expected_handover, "
    "handed_over_on) VALUES (%(id)s, %(client)s, %(source)s, %(stage)s, %(deal)s, %(site)s, "
    "%(budget)s, %(spent)s, %(done)s, %(start)s, %(agreed)s, %(expected)s, %(handed)s)"
)
VARIATION = (
    "INSERT INTO ops.variations (id, job_id, description, amount_cents, sent_on, status, "
    "decided_on) VALUES (%s, %s, %s, %s, %s, %s, %s)"
)
CHANGE = (
    "INSERT INTO ops.job_changes (id, job_id, field, from_value, to_value) "
    "VALUES (%s, %s, %s, %s, %s)"
)

type Connection = psycopg.Connection[tuple[Any, ...]]


def job(**changes: object) -> dict[str, object]:
    return {
        "id": uuid.uuid4(),
        "client": "Northwind",
        "source": "hand",
        "stage": "design_approvals",
        "deal": None,
        "site": "Level 3, 1 Sample Street, Melbourne",
        "budget": 120_000_000,
        "spent": 0,
        "done": 0,
        "start": "2026-12-01",
        "agreed": "2027-03-31",
        "expected": None,
        "handed": None,
        **changes,
    }


@pytest.fixture
def scratch(database_url: str) -> Iterator[tuple[str, str]]:
    """A throwaway database to move up and down: (Alembic's url, psycopg's conninfo). The shared
    test database is never rolled back."""
    settings = get_settings()
    name = f"{settings.postgres_db}_ops"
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


def ops_tables(conninfo: str) -> set[str]:
    with psycopg.connect(conninfo, autocommit=True) as connection:
        found = connection.execute(
            "SELECT table_name FROM information_schema.tables WHERE table_schema = 'ops'"
        ).fetchall()
    return {row[0] for row in found}


def refused(
    connection: Connection, statement: str, values: Sequence[Any] | Mapping[str, Any]
) -> None:
    with pytest.raises(psycopg.errors.CheckViolation):
        connection.execute(statement, values)


@pytest.mark.integration
def test_0049_runs_up_and_down_on_an_empty_database_and_on_one_with_jobs(
    scratch: tuple[str, str],
) -> None:
    url, conninfo = scratch
    config = alembic_config(url)
    script = ScriptDirectory.from_config(config)
    before = script.get_revision(MIGRATION).down_revision
    assert isinstance(before, str)

    command.upgrade(config, before)
    assert ops_tables(conninfo) == set()
    command.upgrade(config, MIGRATION)  # up on an empty database
    assert ops_tables(conninfo) == TABLES
    command.downgrade(config, before)  # and down again, with nothing in it
    assert ops_tables(conninfo) == set()

    command.upgrade(config, "head")
    command.check(config)  # the models declare the same tables, columns, checks and indexes
    with psycopg.connect(conninfo, autocommit=True) as connection:
        person = uuid.uuid4()
        connection.execute(
            "INSERT INTO core.users (id, email, name, password_hash) "
            "VALUES (%s, 'jo@example.test', 'Jo Sample', 'not-a-real-hash')",
            (person,),
        )
        first = job(deal="501", source="deal")
        connection.execute(JOB, first)
        connection.execute(
            "UPDATE ops.jobs SET manager_id = %s, created_by = %s WHERE id = %s",
            (person, person, first["id"]),
        )
        connection.execute(
            VARIATION,
            (
                uuid.uuid4(),
                first["id"],
                "More power points",
                250_000,
                "2026-12-02",
                "waiting",
                None,
            ),
        )
        connection.execute(
            CHANGE, (uuid.uuid4(), first["id"], "stage", "design_approvals", "ordering")
        )
        connection.execute(
            "INSERT INTO ops.csv_layouts (header_hash, columns) VALUES (%s, %s)",
            ("a" * 64, '{"client": "Customer"}'),
        )
        # An account that is deleted leaves the job, with nobody on it.
        connection.execute("DELETE FROM core.users WHERE id = %s", (person,))
        assert connection.execute(
            "SELECT manager_id, created_by, version, note, spent_cents FROM ops.jobs"
        ).fetchall() == [(None, None, 1, "", 0)]
        # A job that is removed for good takes its variations and history with it.
        connection.execute("DELETE FROM ops.jobs WHERE id = %s", (first["id"],))
        assert connection.execute("SELECT count(*) FROM ops.variations").fetchone() == (0,)
        assert connection.execute("SELECT count(*) FROM ops.job_changes").fetchone() == (0,)
        connection.execute(JOB, job(deal="502", source="deal"))  # rows are there going down

    command.downgrade(config, before)  # down with test data in it
    assert ops_tables(conninfo) == set()
    with psycopg.connect(conninfo, autocommit=True) as connection:
        gone = connection.execute(
            "SELECT 1 FROM information_schema.schemata WHERE schema_name = 'ops'"
        ).fetchone()
        assert gone is None
    command.upgrade(config, "head")
    assert ops_tables(conninfo) == TABLES


@pytest.mark.integration
def test_the_database_refuses_impossible_rows(scratch: tuple[str, str]) -> None:
    url, conninfo = scratch
    command.upgrade(alembic_config(url), "head")
    with psycopg.connect(conninfo, autocommit=True) as connection:
        good = job()
        connection.execute(JOB, good)
        for bad in (
            job(stage="painting"),  # a stage off the list
            job(source="email"),
            job(client=""),  # a client is needed
            job(client=" Northwind"),  # tidied before it is saved
            job(site="y" * 501),
            job(budget=-1),  # money is never below zero
            job(spent=-1),
            job(budget=100_000_000_001),  # nor past A$1 billion
            job(done=101),  # a share is 0 to 100
            job(done=-1),
            job(source="deal", deal=None),  # a job from a deal names its deal
            job(handed="2027-03-31"),  # only a Done job was handed over
            job(start="2027-04-01"),  # the agreed handover can't be before the start
            job(expected="2026-11-30"),  # nor the expected one
        ):
            refused(connection, JOB, bad)
        connection.execute(JOB, job(client="Sample Logistics Pty Ltd", stage="done", handed=None))
        connection.execute(
            JOB, job(client="Sample Freight", stage="done", handed="2027-03-30", budget=None)
        )
        refused(connection, "UPDATE ops.jobs SET version = 0 WHERE id = %s", (good["id"],))
        with pytest.raises(psycopg.errors.StringDataRightTruncation):  # a name of 300 at most
            connection.execute(JOB, job(client="x" * 301))

        def variation(*values: object) -> tuple[object, ...]:
            return (uuid.uuid4(), good["id"], *values)

        connection.execute(VARIATION, variation("A credit", -50_000, "2026-12-02", "waiting", None))
        connection.execute(
            VARIATION, variation("Glass wall", 900_000, "2026-12-02", "approved", "2026-12-02")
        )
        for bad_variation in (
            variation("", 100, "2026-12-02", "waiting", None),  # what it is, is needed
            variation("Fine", 100, "2026-12-02", "maybe", None),  # a status off the list
            variation("Fine", 100, "2026-12-02", "waiting", "2026-12-03"),  # waiting has no day
            variation("Fine", 100, "2026-12-02", "approved", None),  # decided has one
            variation(
                "Fine", 100, "2026-12-02", "declined", "2026-12-01"
            ),  # not before it was sent
            variation("Fine", 100_000_000_001, "2026-12-02", "waiting", None),
        ):
            refused(connection, VARIATION, bad_variation)

        def change(*values: object) -> tuple[object, ...]:
            return (uuid.uuid4(), good["id"], *values)

        connection.execute(CHANGE, change("created", None, "design_approvals"))
        connection.execute(CHANGE, change("budget_cents", "120000000", "130000000"))
        connection.execute(CHANGE, change("agreed_handover", "2027-03-31", None))
        for bad_change in (
            change("colour", "red", "blue"),  # a field off the list
            change("stage", None, "ordering"),  # a move names the stage it left
            change("stage", "ordering", "painting"),
            change("stage", "ordering", "ordering"),  # and it moves
        ):
            refused(connection, CHANGE, bad_change)
        refused(
            connection,
            "INSERT INTO ops.csv_layouts (header_hash, columns) VALUES (%s, %s)",
            ("not-a-hash", "{}"),
        )


@pytest.mark.integration
def test_one_deal_makes_one_job_and_the_file_never_makes_a_job_twice(
    scratch: tuple[str, str],
) -> None:
    url, conninfo = scratch
    command.upgrade(alembic_config(url), "head")
    with psycopg.connect(conninfo, autocommit=True) as connection:
        first = job(deal="501", source="deal")
        connection.execute(JOB, first)
        with pytest.raises(psycopg.errors.UniqueViolation):
            connection.execute(JOB, job(deal="501", source="deal", client="Another name"))
        # A deleted job still holds its deal: the deal doesn't come back as a new job.
        connection.execute("UPDATE ops.jobs SET deleted_at = now() WHERE id = %s", (first["id"],))
        with pytest.raises(psycopg.errors.UniqueViolation):
            connection.execute(JOB, job(deal="501", source="hand"))
        connection.execute(JOB, job(deal="502", source="deal"))  # another deal is fine
        connection.execute(JOB, job())  # and so are two jobs with no deal, added by hand
        connection.execute(JOB, job())

        connection.execute(JOB, job(source="csv", client="Sample Freight", site="1 Dock Road"))
        with pytest.raises(psycopg.errors.UniqueViolation):  # the same client and site again
            connection.execute(
                JOB, job(source="csv", client="SAMPLE FREIGHT", site=" 1 dock road ")
            )
        connection.execute(JOB, job(source="csv", client="Sample Freight", site="2 Dock Road"))
