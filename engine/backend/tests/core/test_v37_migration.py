"""Migration 0053 (PLAN-V37 choice 25): invites and Delete on `core.users`, and four new events.

It runs up and down on an empty database and with rows in it. The table refuses an invite that
isn't a SHA-256 or has no end, and keeps the new events. Every name is made up.
"""

import uuid
from collections.abc import Iterator

import psycopg
import pytest
from alembic import command
from psycopg import sql

from core.auth.invites import hash_code
from core.config import get_settings
from tests.conftest import alembic_config, server_conninfo

pytestmark = pytest.mark.integration

MIGRATION = "0053_v37_people"
BEFORE = "0052_v36_new_signs"
NEW_EVENTS = ("invite_sent", "invite_used", "account_deleted", "account_restored")
USER = "INSERT INTO core.users (id, email, name, password_hash) VALUES (%s, %s, %s, 'x')"


@pytest.fixture
def scratch(database_url: str) -> Iterator[tuple[str, str]]:
    """A throwaway database to move up and down: (Alembic's url, psycopg's conninfo)."""
    settings = get_settings()
    name = f"{settings.postgres_db}_people"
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


def columns(conninfo: str) -> set[str]:
    with psycopg.connect(conninfo) as connection:
        rows = connection.execute(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema = 'core' AND table_name = 'users'"
        ).fetchall()
    return {row[0] for row in rows}


NEW_COLUMNS = {
    "invite_hash",
    "invite_sealed",
    "invite_sent_at",
    "invite_ends_at",
    "invite_send_failed",
    "deleted_at",
    "deleted_by",
}


def test_0053_runs_up_and_down_empty_and_with_rows(scratch: tuple[str, str]) -> None:
    url, conninfo = scratch
    config = alembic_config(url)
    command.upgrade(config, BEFORE)
    command.upgrade(config, MIGRATION)  # up on an empty database
    assert columns(conninfo) >= NEW_COLUMNS
    command.downgrade(config, BEFORE)  # and down again, with nothing in it
    assert not NEW_COLUMNS & columns(conninfo)

    command.upgrade(config, MIGRATION)
    jo, al = uuid.uuid4(), uuid.uuid4()
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(USER, (al, "al@example.test", "Al Sample"))
        connection.execute(USER, (jo, "jo@example.test", "Jo Sample"))
        connection.execute(
            "UPDATE core.users SET invite_hash = %s, invite_sealed = 'sealed', "
            "invite_sent_at = now(), invite_ends_at = now() + interval '7 days', "
            "deleted_at = now(), deleted_by = %s WHERE id = %s",
            (hash_code("a-made-up-code"), al, jo),
        )
        for event in NEW_EVENTS:
            connection.execute(
                "INSERT INTO core.audit_log (event, user_id) VALUES (%s, %s)", (event, jo)
            )
        connection.execute(
            "INSERT INTO core.audit_log (event, user_id) VALUES ('sign_in', %s)", (jo,)
        )
        # Who deleted a person can be removed: the mark stays, with no one behind it.
        connection.execute("DELETE FROM core.users WHERE id = %s", (al,))
        row = connection.execute(
            "SELECT deleted_at IS NOT NULL, deleted_by FROM core.users WHERE id = %s", (jo,)
        ).fetchone()
        assert row == (True, None)

    command.downgrade(config, BEFORE)  # down with rows in it
    with psycopg.connect(conninfo) as connection:
        events = [row[0] for row in connection.execute("SELECT event FROM core.audit_log")]
    assert events == ["sign_in"]  # the older list can't hold the four new ones
    assert not NEW_COLUMNS & columns(conninfo)
    command.upgrade(config, "head")


def test_the_table_refuses_an_invite_that_isnt_a_hash_or_has_no_end(
    scratch: tuple[str, str],
) -> None:
    url, conninfo = scratch
    command.upgrade(alembic_config(url), "head")
    jo = uuid.uuid4()
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(USER, (jo, "jo@example.test", "Jo Sample"))
        set_invite = "UPDATE core.users SET invite_hash = %s, invite_ends_at = %s WHERE id = %s"
        with pytest.raises(psycopg.errors.CheckViolation):
            connection.execute(set_invite, ("a-made-up-code", "2026-12-16", jo))  # not a hash
        with pytest.raises(psycopg.errors.CheckViolation):
            connection.execute(set_invite, (hash_code("a-made-up-code"), None, jo))  # no end
        with pytest.raises(psycopg.errors.CheckViolation):
            connection.execute(set_invite, (None, "2026-12-16", jo))  # an end with no invite
        with pytest.raises(psycopg.errors.CheckViolation):
            connection.execute("INSERT INTO core.audit_log (event) VALUES ('invite_guessed')")
        connection.execute(set_invite, (hash_code("a-made-up-code"), "2026-12-16", jo))
        pat = uuid.uuid4()
        connection.execute(USER, (pat, "pat@example.test", "Pat Sample"))
        with pytest.raises(psycopg.errors.UniqueViolation):  # one code, one person
            connection.execute(set_invite, (hash_code("a-made-up-code"), "2026-12-16", pat))
