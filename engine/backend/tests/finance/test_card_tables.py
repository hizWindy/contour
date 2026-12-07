"""Migration 0048 (PLAN-V35 T3-1): Card coding's six tables.

It sits between 0047 (claims) and 0049 (Ops), so the chain is one line with one head. It runs up
and down on an empty database and with rows in it, and the checks keep impossible rows out. Every
name is made up.
"""

import hashlib
import uuid
from collections.abc import Iterator

import psycopg
import pytest
from alembic import command
from alembic.script import ScriptDirectory
from psycopg import sql

from core.config import get_settings
from tests.conftest import alembic_config, server_conninfo

pytestmark = pytest.mark.integration

MIGRATION = "0048_v35_card_coding"
BEFORE = "0047_v35_claims"
AFTER = "0049_v35_ops"
CLAIMS = {"categories", "claims", "receipts"}
CARD = {"accounts", "column_maps", "statements", "card_lines", "card_exports", "card_receipts"}
JPEG = b"\xff\xd8\xff" + b"0" * 20  # a made-up file: never a real receipt
KEY = "a" * 64

SETUP = (
    "INSERT INTO core.users (id, email, name, password_hash) "
    "VALUES (%(jo)s, 'jo@example.test', 'Jo Sample', 'x')",
    "INSERT INTO finance.accounts (code, name, kind) VALUES ('6-1200', 'Travel', 'Expense'), "
    "('6-1300', 'Meals', 'Expense')",
    "INSERT INTO finance.statements (id, month, label, line_count, loaded_by, loaded_at) "
    "VALUES (%(statement)s, '2026-11-01', 'November 2026', 1, %(jo)s, now())",
    "INSERT INTO finance.card_lines (id, statement_id, row, spent_on, description, amount_cents, "
    "merchant_key, line_key) VALUES (%(line)s, %(statement)s, 2, '2026-11-03', 'SAMPLE TAXI', "
    f"2740, 'sample taxi', '{KEY}')",
)


@pytest.fixture
def scratch(database_url: str) -> Iterator[tuple[str, str]]:
    """A throwaway database to move up and down. The shared test database is never rolled back."""
    settings = get_settings()
    name = f"{settings.postgres_db}_card"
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


@pytest.fixture
def filled(scratch: tuple[str, str]) -> tuple[str, str, dict[str, uuid.UUID]]:
    """The scratch database at the head, with a person, two accounts, a statement and a line."""
    url, conninfo = scratch
    command.upgrade(alembic_config(url), "head")
    ids = {name: uuid.uuid4() for name in ("jo", "statement", "line", "export")}
    with psycopg.connect(conninfo, autocommit=True) as connection:
        for statement in SETUP:
            connection.execute(statement, ids)
    return url, conninfo, ids


def tables(conninfo: str) -> set[str]:
    with psycopg.connect(conninfo, autocommit=True) as connection:
        found = connection.execute(
            "SELECT table_name FROM information_schema.tables WHERE table_schema = 'finance'"
        ).fetchall()
    return {row[0] for row in found}


def test_the_chain_is_one_line_with_card_coding_between_claims_and_ops(
    scratch: tuple[str, str],
) -> None:
    url, _ = scratch
    script = ScriptDirectory.from_config(alembic_config(url))
    assert script.get_revision(MIGRATION).down_revision == BEFORE
    assert script.get_revision(AFTER).down_revision == MIGRATION
    assert len(script.get_heads()) == 1


def test_0048_runs_up_and_down_on_an_empty_database(scratch: tuple[str, str]) -> None:
    url, conninfo = scratch
    config = alembic_config(url)
    command.upgrade(config, BEFORE)
    assert tables(conninfo) == CLAIMS
    command.upgrade(config, MIGRATION)
    assert tables(conninfo) == CLAIMS | CARD
    command.downgrade(config, BEFORE)
    assert tables(conninfo) == CLAIMS  # the claims' tables and the schema stay
    command.upgrade(config, "head")
    assert tables(conninfo) == CLAIMS | CARD


def test_0048_runs_down_and_up_with_lines_in_it(
    filled: tuple[str, str, dict[str, uuid.UUID]],
) -> None:
    url, conninfo, ids = filled
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(
            "INSERT INTO finance.card_receipts (id, line_id, content, content_type, size_bytes, "
            "sha256) VALUES (%s, %s, %s, 'image/jpeg', %s, %s)",
            (uuid.uuid4(), ids["line"], JPEG, len(JPEG), hashlib.sha256(JPEG).hexdigest()),
        )
    config = alembic_config(url)
    command.downgrade(config, BEFORE)
    assert tables(conninfo) == CLAIMS
    with psycopg.connect(conninfo, autocommit=True) as connection:
        assert connection.execute("SELECT count(*) FROM core.users").fetchone() == (1,)
        assert connection.execute("SELECT count(*) FROM finance.categories").fetchone() == (8,)
    command.upgrade(config, "head")
    with psycopg.connect(conninfo, autocommit=True) as connection:
        assert connection.execute("SELECT count(*) FROM finance.card_lines").fetchone() == (0,)


CODED = "status = 'coded', account_code = '6-1200', coded_at = now()"
REFUSED = {
    "an amount of 0": ("UPDATE finance.card_lines SET amount_cents = 0", "ck_card_lines_amount"),
    "an amount past A$1 million": (
        "UPDATE finance.card_lines SET amount_cents = 100000001",
        "ck_card_lines_amount",
    ),
    "a step nobody knows": ("UPDATE finance.card_lines SET status = 'done'", "ck_card_lines_"),
    "coded with no account": (
        "UPDATE finance.card_lines SET status = 'coded', coded_at = now()",
        "ck_card_lines_coded",
    ),
    "an account on a line still to code": (
        "UPDATE finance.card_lines SET account_code = '6-1200', coded_at = now()",
        "ck_card_lines_coded",
    ),
    "coded with no time": (
        "UPDATE finance.card_lines SET status = 'coded', account_code = '6-1200'",
        "ck_card_lines_coded",
    ),
    "an account that isn't on the list": (
        "UPDATE finance.card_lines SET status = 'coded', account_code = '9-9999', coded_at = now()",
        "fk_card_lines_account_code_accounts",
    ),
    "exported with no export": (
        "UPDATE finance.card_lines SET status = 'exported', account_code = '6-1200', "
        "coded_at = now()",
        "ck_card_lines_exported",
    ),
    "sure with no code": (
        "UPDATE finance.card_lines SET suggestion = 'sure', suggested_by = 'ai'",
        "ck_card_lines_sure",
    ),
    "a suggestion from nobody": (
        "UPDATE finance.card_lines SET suggestion = 'sure', suggested_code = '6-1200'",
        "ck_card_lines_sure",
    ),
    "a question with one answer": (
        "UPDATE finance.card_lines SET suggestion = 'question', suggested_by = 'ai', "
        "question = 'Was a client there?', answer_a_code = '6-1200'",
        "ck_card_lines_question",
    ),
    "a question with the same answer twice": (
        "UPDATE finance.card_lines SET suggestion = 'question', suggested_by = 'ai', "
        "question = 'Was a client there?', answer_a_code = '6-1200', answer_b_code = '6-1200'",
        "ck_card_lines_question",
    ),
    "a question that is also sure": (
        "UPDATE finance.card_lines SET suggestion = 'question', suggested_by = 'ai', "
        "question = 'Was a client there?', answer_a_code = '6-1200', answer_b_code = '6-1300', "
        "suggested_code = '6-1200'",
        "ck_card_lines_sure",
    ),
    "a suggestion from someone else": (
        "UPDATE finance.card_lines SET suggestion = 'sure', suggested_by = 'web', "
        "suggested_code = '6-1200'",
        "ck_card_lines_suggested_by",
    ),
    "a version of 0": ("UPDATE finance.card_lines SET version = 0", "ck_card_lines_version"),
    "the same line twice": (
        "INSERT INTO finance.card_lines (id, statement_id, row, spent_on, description, "
        "amount_cents, merchant_key, line_key) SELECT gen_random_uuid(), statement_id, 3, "
        "spent_on, description, amount_cents, merchant_key, line_key FROM finance.card_lines",
        "uq_card_lines_line_key",
    ),
    "a month that isn't a first day": (
        "UPDATE finance.statements SET month = '2026-11-02'",
        "ck_statements_month",
    ),
    "an export time with no layout": (
        "UPDATE finance.statements SET exported_at = now()",
        "ck_statements_exported",
    ),
    "a layout nobody knows": (
        "UPDATE finance.statements SET exported_at = now(), export_format = 'sage'",
        "ck_statements_export_format",
    ),
    "a suggestion state nobody knows": (
        "UPDATE finance.statements SET suggest_status = 'asked'",
        "ck_statements_suggest_status",
    ),
    "an account with no name": (
        "INSERT INTO finance.accounts (code, name) VALUES ('7-0001', ' ')",
        "ck_accounts_name",
    ),
    "an account whose code has spaces around it": (
        "INSERT INTO finance.accounts (code, name) VALUES (' 7-0001', 'Rent')",
        "ck_accounts_code",
    ),
    "deleting an account a line was suggested": (
        "UPDATE finance.card_lines SET suggestion = 'sure', suggested_by = 'rule', "
        "suggested_code = '6-1200'; DELETE FROM finance.accounts WHERE code = '6-1200'",
        "fk_card_lines_suggested_code_accounts",
    ),
    "an export with no lines": (
        "INSERT INTO finance.card_exports (id, month, format, line_count, total_cents, made_at) "
        "VALUES (gen_random_uuid(), '2026-11-01', 'xero', 0, 0, now())",
        "ck_card_exports_line_count",
    ),
    "a way to write a spend nobody knows": (
        "INSERT INTO finance.column_maps (header_hash, columns, spend_sign) "
        f"VALUES ('{KEY}', '{{}}', 'both')",
        "ck_column_maps_spend_sign",
    ),
}


@pytest.mark.parametrize("what", sorted(REFUSED))
def test_the_database_refuses(what: str, filled: tuple[str, str, dict[str, uuid.UUID]]) -> None:
    _, conninfo, ids = filled
    statement, constraint = REFUSED[what]
    with (
        psycopg.connect(conninfo, autocommit=True) as connection,
        pytest.raises(psycopg.errors.IntegrityError) as refused,
    ):
        for part in statement.split("; "):
            connection.execute(part, ids)
    assert constraint in str(refused.value), what


def test_a_line_goes_through_its_steps_and_its_people_can_leave(
    filled: tuple[str, str, dict[str, uuid.UUID]],
) -> None:
    _, conninfo, ids = filled
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(
            "UPDATE finance.card_lines SET suggestion = 'question', suggested_by = 'ai', "
            "question = 'Was a client there?', answer_a_code = '6-1200', answer_b_code = '6-1300'"
        )
        connection.execute(f"UPDATE finance.card_lines SET {CODED}, coded_by = %(jo)s", ids)
        connection.execute(
            "INSERT INTO finance.card_exports (id, month, format, line_count, total_cents, "
            "made_by, made_at) VALUES (%(export)s, '2026-11-01', 'xero', 1, 2740, %(jo)s, now())",
            ids,
        )
        connection.execute(
            "UPDATE finance.card_lines SET status = 'exported', export_id = %(export)s", ids
        )
        # A code that changes carries its lines; a refund is below zero.
        connection.execute("UPDATE finance.accounts SET code = '6-1250' WHERE code = '6-1200'")
        connection.execute("UPDATE finance.card_lines SET amount_cents = -2740")
        # The person leaves: the line and the statement stay, with nobody's name on them.
        connection.execute("DELETE FROM core.users WHERE id = %(jo)s", ids)
        line = connection.execute(
            "SELECT status, account_code, answer_a_code, coded_by, amount_cents "
            "FROM finance.card_lines"
        ).fetchone()
        assert line == ("exported", "6-1250", "6-1250", None, -2740)
        assert connection.execute("SELECT loaded_by FROM finance.statements").fetchone() == (None,)
        # A statement that goes takes its lines with it.
        with pytest.raises(psycopg.errors.ForeignKeyViolation):
            connection.execute("DELETE FROM finance.card_exports")
        connection.execute("UPDATE finance.card_lines SET status = 'coded', export_id = NULL")
        connection.execute("DELETE FROM finance.statements")
        assert connection.execute("SELECT count(*) FROM finance.card_lines").fetchone() == (0,)
