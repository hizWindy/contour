"""Migration 0047 (PLAN-V35 T2-1): Finance's tables for claims.

`finance.categories` comes with choice 13's eight. `finance.claims` keeps impossible rows out by
its checks. `finance.receipts` holds one file a claim, with its size and hash checked. The
migration runs up and down on an empty database and with rows in it. Every name is made up.
"""

import hashlib
import uuid
from collections.abc import Iterator

import psycopg
import pytest
from alembic import command
from alembic.script import ScriptDirectory
from psycopg import sql

from apps.finance import category_store
from apps.finance.tables import CLAIM_STATUSES, JOB_KINDS, RECEIPT_MAX_BYTES, RECEIPT_TYPES
from core.config import get_settings
from tests.conftest import alembic_config, server_conninfo

pytestmark = pytest.mark.integration

MIGRATION = "0047_v35_claims"
BEFORE = "0046_people_days_password"
JPEG = b"\xff\xd8\xff" + b"0" * 20  # a made-up file: never a real receipt

USER = "INSERT INTO core.users (id, email, name, password_hash) VALUES (%s, %s, %s, 'x')"
CLAIM = (
    "INSERT INTO finance.claims (id, person_id, spent_on, what_for, category, amount_cents, "
    "gst_cents, sent_at) VALUES (%s, %s, '2026-12-01', 'Taxi to site', 'travel', %s, %s, now())"
)
RECEIPT = (
    "INSERT INTO finance.receipts (id, claim_id, content, content_type, size_bytes, sha256) "
    "VALUES (%s, %s, %s, %s, %s, %s)"
)


@pytest.fixture
def scratch(database_url: str) -> Iterator[tuple[str, str]]:
    """A throwaway database to move up and down: (Alembic's url, psycopg's conninfo). The shared
    test database is never rolled back."""
    settings = get_settings()
    name = f"{settings.postgres_db}_claims"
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
def filled(scratch: tuple[str, str]) -> Iterator[tuple[str, str, dict[str, uuid.UUID]]]:
    """The scratch database at the head, with two people, a sent claim and its receipt."""
    url, conninfo = scratch
    command.upgrade(alembic_config(url), "head")
    ids = {name: uuid.uuid4() for name in ("jo", "pat", "claim")}
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(USER, (ids["jo"], "jo@example.test", "Jo Sample"))
        connection.execute(USER, (ids["pat"], "pat@example.test", "Pat Sample"))
        connection.execute(CLAIM, (ids["claim"], ids["jo"], 2740, 249))
        connection.execute(
            RECEIPT,
            (
                uuid.uuid4(),
                ids["claim"],
                JPEG,
                "image/jpeg",
                len(JPEG),
                hashlib.sha256(JPEG).hexdigest(),
            ),
        )
    yield url, conninfo, ids


def tables(conninfo: str) -> set[str]:
    with psycopg.connect(conninfo, autocommit=True) as connection:
        found = connection.execute(
            "SELECT table_name FROM information_schema.tables WHERE table_schema = 'finance'"
        ).fetchall()
    return {row[0] for row in found}


def test_0047_comes_after_0046_with_the_first_eight_categories_and_runs_down(
    scratch: tuple[str, str],
) -> None:
    url, conninfo = scratch
    config = alembic_config(url)
    assert ScriptDirectory.from_config(config).get_revision(MIGRATION).down_revision == BEFORE
    command.upgrade(config, BEFORE)
    assert tables(conninfo) == set()
    command.upgrade(config, MIGRATION)
    assert tables(conninfo) == {"categories", "claims", "receipts"}
    with psycopg.connect(conninfo, autocommit=True) as connection:
        seeded = connection.execute(
            "SELECT key, name, active FROM finance.categories ORDER BY position"
        ).fetchall()
    # The migration keeps its own frozen copy of the list: the two must say the same eight.
    assert [(key, name) for key, name, _ in seeded] == list(category_store.FIRST)
    assert len(seeded) == 8 and all(active for *_, active in seeded)
    command.downgrade(config, BEFORE)  # on an empty database
    assert tables(conninfo) == set()
    with psycopg.connect(conninfo, autocommit=True) as connection:
        left = connection.execute(
            "SELECT count(*) FROM information_schema.schemata WHERE schema_name = 'finance'"
        ).fetchone()
    assert left == (0,)
    command.upgrade(config, MIGRATION)  # and up again
    assert tables(conninfo) == {"categories", "claims", "receipts"}


def test_0047_runs_down_and_up_with_claims_and_receipts_in_it(
    filled: tuple[str, str, dict[str, uuid.UUID]],
) -> None:
    url, conninfo, _ = filled
    config = alembic_config(url)
    command.downgrade(config, BEFORE)
    assert tables(conninfo) == set()
    with psycopg.connect(conninfo, autocommit=True) as connection:
        assert connection.execute("SELECT count(*) FROM core.users").fetchone() == (2,)
    command.upgrade(config, MIGRATION)
    with psycopg.connect(conninfo, autocommit=True) as connection:
        assert connection.execute("SELECT count(*) FROM finance.claims").fetchone() == (0,)
        assert connection.execute("SELECT count(*) FROM finance.categories").fetchone() == (8,)


def test_the_lists_in_the_migration_match_the_tables_file() -> None:
    import importlib

    frozen = importlib.import_module(f"core.db.migrations.versions.{MIGRATION}")
    assert frozen.STATUSES == CLAIM_STATUSES
    assert frozen.JOB_KINDS == JOB_KINDS
    assert frozen.RECEIPT_TYPES == RECEIPT_TYPES
    assert frozen.RECEIPT_MAX_BYTES == RECEIPT_MAX_BYTES == 2 * 1024 * 1024
    assert frozen.FIRST_CATEGORIES == category_store.FIRST


APPROVED = "status = 'approved', decided_by = %(pat)s, decided_at = now()"
REFUSED = {
    # Money: a positive amount, and GST between 0 and the amount.
    "an amount of 0": (
        "UPDATE finance.claims SET amount_cents = 0, gst_cents = 0",
        "ck_claims_amount",
    ),
    "a negative amount": ("UPDATE finance.claims SET amount_cents = -5", "ck_claims_amount"),
    "GST over the amount": ("UPDATE finance.claims SET gst_cents = 2741", "ck_claims_gst"),
    "negative GST": ("UPDATE finance.claims SET gst_cents = -1", "ck_claims_gst"),
    # The steps.
    "a step nobody knows": ("UPDATE finance.claims SET status = 'lost'", "ck_claims_status"),
    "approved by nobody": ("UPDATE finance.claims SET status = 'approved'", "ck_claims_decided"),
    "approved with no time": (
        "UPDATE finance.claims SET status = 'approved', decided_by = %(pat)s",
        "ck_claims_decided",
    ),
    "sent, yet decided": (
        "UPDATE finance.claims SET decided_by = %(pat)s, decided_at = now()",
        "ck_claims_sent",
    ),
    "sent back with no note": (
        "UPDATE finance.claims SET status = 'sent_back', decided_by = %(pat)s, decided_at = now()",
        "ck_claims_sent_back",
    ),
    "sent back with a blank note": (
        "UPDATE finance.claims SET status = 'sent_back', decided_by = %(pat)s, "
        "decided_at = now(), send_back_note = '  '",
        "ck_claims_sent_back",
    ),
    "paid with no pay date": (
        "UPDATE finance.claims SET status = 'paid', decided_by = %(pat)s, decided_at = now()",
        "ck_claims_paid",
    ),
    "paid by nobody": (
        "UPDATE finance.claims SET status = 'paid', decided_by = %(pat)s, decided_at = now(), "
        "paid_on = '2026-12-05', paid_at = now()",
        "ck_claims_paid",
    ),
    "a pay date on a claim that isn't paid": (
        f"UPDATE finance.claims SET {APPROVED}, paid_on = '2026-12-05', paid_by = %(pat)s, "
        "paid_at = now()",
        "ck_claims_paid",
    ),
    "paid before the day of the spend": (
        "UPDATE finance.claims SET status = 'paid', decided_by = %(pat)s, decided_at = now(), "
        "paid_on = '2026-11-30', paid_by = %(pat)s, paid_at = now()",
        "ck_claims_paid_on",
    ),
    # The client job: a kind with its id and label, or none of the three.
    "a job kind nobody knows": (
        "UPDATE finance.claims SET job_kind = 'deal', job_id = '301', job_label = 'Northwind'",
        "ck_claims_job_kind",
    ),
    "a job with no id": ("UPDATE finance.claims SET job_kind = 'ops_job'", "ck_claims_job"),
    "a job with no label": (
        "UPDATE finance.claims SET job_kind = 'hubspot_company', job_id = '301'",
        "ck_claims_job",
    ),
    "no job, yet an id": ("UPDATE finance.claims SET job_id = '301'", "ck_claims_job"),
    "nothing it was for": ("UPDATE finance.claims SET what_for = ' '", "ck_claims_what_for"),
    "a category that isn't one": (
        "UPDATE finance.claims SET category = 'yachts'",
        "fk_claims_category_categories",
    ),
    # The receipt.
    "a size that isn't the file's": (
        "UPDATE finance.receipts SET size_bytes = 5",
        "ck_receipts_size",
    ),
    "a type that isn't allowed": (
        "UPDATE finance.receipts SET content_type = 'text/html'",
        "ck_receipts_content_type",
    ),
    "a hash that isn't one": ("UPDATE finance.receipts SET sha256 = 'abc'", "ck_receipts_sha256"),
    # A claim keeps its person, and a category its claims.
    "deleting a person who has a claim": (
        "DELETE FROM core.users WHERE id = %(jo)s",
        "fk_claims_person_id_users",
    ),
    "deleting a category that a claim uses": (
        "DELETE FROM finance.categories WHERE key = 'travel'",
        "fk_claims_category_categories",
    ),
    "a category with no name": ("UPDATE finance.categories SET name = ' '", "ck_categories_name"),
    "a category key with a space": (
        "INSERT INTO finance.categories (key, name) VALUES ('new one', 'New')",
        "ck_categories_key",
    ),
}


@pytest.mark.parametrize("what", sorted(REFUSED))
def test_the_database_refuses_an_impossible_row(
    filled: tuple[str, str, dict[str, uuid.UUID]], what: str
) -> None:
    _, conninfo, ids = filled
    statement, constraint = REFUSED[what]
    with (
        psycopg.connect(conninfo, autocommit=True) as connection,
        pytest.raises(psycopg.errors.IntegrityError) as refused,
    ):
        connection.execute(statement, ids)
    assert refused.value.diag.constraint_name == constraint, what


def test_the_database_takes_each_real_step(
    filled: tuple[str, str, dict[str, uuid.UUID]],
) -> None:
    _, conninfo, ids = filled
    steps = (
        f"UPDATE finance.claims SET {APPROVED}",
        "UPDATE finance.claims SET status = 'paid', paid_on = '2026-12-01', paid_by = %(pat)s, "
        "paid_at = now()",  # the pay date may be the day of the spend itself
        "UPDATE finance.claims SET status = 'sent', decided_by = NULL, decided_at = NULL, "
        "paid_on = NULL, paid_by = NULL, paid_at = NULL",
        "UPDATE finance.claims SET status = 'sent_back', decided_by = %(pat)s, "
        "decided_at = now(), send_back_note = 'Add the receipt.'",
        # Sent again after a fix: the decision goes, the note stays.
        "UPDATE finance.claims SET status = 'sent', decided_by = NULL, decided_at = NULL",
        "UPDATE finance.claims SET status = 'withdrawn'",
        "UPDATE finance.claims SET job_kind = 'hubspot_company', job_id = '301', "
        "job_label = 'Northwind'",
        "UPDATE finance.claims SET gst_cents = amount_cents",  # all of it GST is the edge
        "UPDATE finance.claims SET gst_cents = 0",
    )
    with psycopg.connect(conninfo, autocommit=True) as connection:
        for step in steps:
            connection.execute(step, ids)
        note = connection.execute("SELECT send_back_note FROM finance.claims").fetchone()
    assert note == ("Add the receipt.",)


def test_one_receipt_a_claim_and_it_goes_with_its_claim(
    filled: tuple[str, str, dict[str, uuid.UUID]],
) -> None:
    _, conninfo, ids = filled
    second = (uuid.uuid4(), ids["claim"], JPEG, "image/jpeg", len(JPEG), "a" * 64)
    with psycopg.connect(conninfo, autocommit=True) as connection:
        with pytest.raises(psycopg.errors.UniqueViolation):
            connection.execute(RECEIPT, second)
        # The same file on another claim is allowed, and its hash finds both.
        other = uuid.uuid4()
        connection.execute(CLAIM, (other, ids["pat"], 990, 90))
        digest = hashlib.sha256(JPEG).hexdigest()
        connection.execute(RECEIPT, (uuid.uuid4(), other, JPEG, "image/jpeg", len(JPEG), digest))
        same = connection.execute(
            "SELECT count(*) FROM finance.receipts WHERE sha256 = %s", (digest,)
        ).fetchone()
        assert same == (2,)
        connection.execute("DELETE FROM finance.claims WHERE id = %s", (other,))
        assert connection.execute("SELECT count(*) FROM finance.receipts").fetchone() == (1,)


def test_a_file_over_2_mb_is_refused_by_the_table_too(
    filled: tuple[str, str, dict[str, uuid.UUID]],
) -> None:
    _, conninfo, ids = filled
    big = b"\xff\xd8\xff" + b"0" * RECEIPT_MAX_BYTES
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute("DELETE FROM finance.receipts")
        with pytest.raises(psycopg.errors.CheckViolation):
            connection.execute(
                RECEIPT,
                (uuid.uuid4(), ids["claim"], big, "image/jpeg", len(big), "a" * 64),
            )
        with pytest.raises(psycopg.errors.CheckViolation):  # and an empty one
            connection.execute(
                RECEIPT, (uuid.uuid4(), ids["claim"], b"", "image/jpeg", 0, "a" * 64)
            )


def test_the_indexes_for_my_claims_the_approvers_list_and_the_hash_are_there(
    filled: tuple[str, str, dict[str, uuid.UUID]],
) -> None:
    _, conninfo, _ = filled
    with psycopg.connect(conninfo, autocommit=True) as connection:
        found: dict[str, str] = dict(
            connection.execute(
                "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'finance'"
            ).fetchall()
        )
    assert (
        "(person_id, sent_at DESC) WHERE (deleted_at IS NULL)" in found["ix_claims_person_sent_at"]
    )
    assert "(status, sent_at) WHERE (deleted_at IS NULL)" in found["ix_claims_status_sent_at"]
    assert "(paid_on)" in found["ix_claims_paid_on"]
    assert "(sha256)" in found["ix_receipts_sha256"]
    assert "UNIQUE" in found["uq_receipts_claim_id"]
