"""Migration 0043 (PLAN-V34 T3-2): the newsletters' items, and newsletter records.

`core.newsletter_items` keeps each item once by its link, with its limits checked by the database.
`core.property_records` takes the source `newsletter` and the way in `rss`. Going down deletes the
newsletter records and puts the older lists back. Made-up names only (Northwind Robotics).
"""

import uuid
from collections.abc import Iterator

import psycopg
import pytest
from alembic import command
from alembic.script import ScriptDirectory
from psycopg import sql

from core.config import get_settings
from tests.conftest import alembic_config, server_conninfo

MIGRATION = "0043_v34_newsletters"
BEFORE = "0042_v34_found_by"
COLUMNS = {
    "id": ("uuid", "NO"),
    "outlet": ("character varying", "NO"),
    "title": ("text", "NO"),
    "link": ("text", "NO"),
    "published_at": ("timestamp with time zone", "YES"),
    "summary": ("text", "NO"),
    "read_at": ("timestamp with time zone", "NO"),
    "checked_at": ("timestamp with time zone", "YES"),
}
ITEM = (
    "INSERT INTO core.newsletter_items (id, outlet, title, link, summary) "
    "VALUES (%s, 'sample_news', %s, %s, %s)"
)
RECORD = (
    "INSERT INTO core.property_records (id, source, kind, via, company, company_key, summary, "
    "url, record_key, read_at) VALUES (%s, %s, 'news', %s, 'Northwind Robotics', "
    "'northwind robotics', 'Northwind Robotics will create 200 jobs in Perth.', "
    "'https://news.example.test/northwind', %s, now())"
)


@pytest.fixture
def scratch(database_url: str) -> Iterator[tuple[str, str]]:
    """A throwaway database to move up and down: (Alembic's url, psycopg's conninfo). The shared
    test database is never rolled back."""
    settings = get_settings()
    name = f"{settings.postgres_db}_newsletters"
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


def item_columns(conninfo: str) -> dict[str, tuple[str, str]]:
    with psycopg.connect(conninfo, autocommit=True) as connection:
        found = connection.execute(
            "SELECT column_name, data_type, is_nullable FROM information_schema.columns "
            "WHERE table_schema = 'core' AND table_name = 'newsletter_items'"
        ).fetchall()
    return {row[0]: (row[1], row[2]) for row in found}


def add_record(connection: psycopg.Connection[tuple[object, ...]], source: str, via: str) -> None:
    connection.execute(RECORD, (uuid.uuid4(), source, via, uuid.uuid4().hex))


@pytest.mark.integration
def test_0043_adds_the_items_and_newsletter_records_after_0042_and_runs_down(
    scratch: tuple[str, str],
) -> None:
    url, conninfo = scratch
    config = alembic_config(url)
    script = ScriptDirectory.from_config(config)
    assert script.get_revision(MIGRATION).down_revision == BEFORE

    command.upgrade(config, BEFORE)
    assert item_columns(conninfo) == {}
    with psycopg.connect(conninfo, autocommit=True) as connection:
        add_record(connection, "property_daily", "feed")  # a tool's record stays throughout
        with pytest.raises(psycopg.errors.CheckViolation):
            add_record(connection, "newsletter", "rss")  # not before 0043

    command.upgrade(config, MIGRATION)
    assert item_columns(conninfo) == COLUMNS
    with psycopg.connect(conninfo, autocommit=True) as connection:
        link = "https://news.example.test/northwind"
        connection.execute(ITEM, (uuid.uuid4(), "Northwind Robotics to grow", link, ""))
        with pytest.raises(psycopg.errors.UniqueViolation):  # each item once, by its link
            connection.execute(ITEM, (uuid.uuid4(), "The same item", link, ""))
        for title, address, summary in (
            ("", "https://news.example.test/1", ""),  # a title is needed
            ("x" * 301, "https://news.example.test/2", ""),  # at most 300 characters
            ("Fine", "https://news.example.test/3", "y" * 501),  # a summary of at most 500
            ("Fine", "javascript:alert(1)", ""),  # a web link only
            ("Fine", "https://news.example.test/" + "z" * 2000, ""),  # at most 2,000
        ):
            with pytest.raises(psycopg.errors.CheckViolation):
                connection.execute(ITEM, (uuid.uuid4(), title, address, summary))
        saved = connection.execute(
            "SELECT summary, read_at IS NOT NULL, checked_at FROM core.newsletter_items"
        ).fetchall()
        assert saved == [("", True, None)]
        add_record(connection, "newsletter", "rss")
        add_record(connection, "property_daily", "lookup")
        with pytest.raises(psycopg.errors.CheckViolation):
            add_record(connection, "a_blog", "rss")

    command.upgrade(config, "head")
    command.check(config)  # the models declare the same table, columns and indexes

    command.downgrade(config, BEFORE)
    assert item_columns(conninfo) == {}
    with psycopg.connect(conninfo, autocommit=True) as connection:
        kept = connection.execute(
            "SELECT source, via FROM core.property_records ORDER BY via"
        ).fetchall()
        assert kept == [("property_daily", "feed"), ("property_daily", "lookup")]
        with pytest.raises(psycopg.errors.CheckViolation):
            add_record(connection, "newsletter", "rss")  # the older lists are back
    command.upgrade(config, "head")
    assert item_columns(conninfo) == COLUMNS
