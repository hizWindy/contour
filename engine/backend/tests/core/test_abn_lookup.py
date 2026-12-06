"""ABN Lookup's rule and its saved answers (PLAN-V34 T6-2, choice 41, and the Risks line "A wrong
ABN"), with a fake ABN Lookup (tests/core/abn_fake.py) and the test database.

What it proves (the step's "Done when"):
- an ABN from the company's own site is used first, with no name search;
- a name match needs the same name and the same state;
- anything else is "Not known", a failure too, with one plain line and never an error;
- a saved answer, "no match" too, is reused for a month.
Every name and number is made up.
"""

import dataclasses
import logging
import traceback
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx2
import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.abn import lookup as abn_lookup
from core.abn.client import AbnLookupError, AbnLookupRefused, AbnRecord, HttpAbnLookup, NameHit
from core.abn.lookup import FAILED, FRESH_DAYS, TOO_SLOW, AbnAsk, AbnOutcome, look_up_abn
from core.abn.models import AbnAnswer
from core.config import Settings
from core.logs import JsonFormatter
from tests.core.abn_fake import (
    NORTHWIND_ABN,
    NORTHWIND_RECORD,
    OLD_ABN,
    OTHER_ABN,
    TWIN_ABN,
    FakeAbnLookup,
    northwind_register,
)

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 6, 1, 0, tzinfo=UTC)
TODAY = date(2026, 12, 6)
SITE = "northwindpartners.com.au"
OWN_PAGE = f"https://www.{SITE}/terms"
NEWS_PAGE = "https://news.example.com.au/northwind-partners-moves"
GUID = "0f1e2d3c-4b5a-4978-8796-a5b4c3d2e1f0"  # made up, in the shape of the ABR's GUIDs


def spaced(abn: str) -> str:
    return f"{abn[:2]} {abn[2:5]} {abn[5:8]} {abn[8:]}"


def ask(**changes: Any) -> AbnAsk:
    """Northwind Partners in Victoria, with its own website and no page read yet."""
    usual = AbnAsk(names=("Northwind Partners",), state="VIC", website=f"https://{SITE}")
    return dataclasses.replace(usual, **changes)


def pages(*shown: tuple[str, str]) -> tuple[tuple[str, str], ...]:
    """Pages the research read, each a link and its note, like (OWN_PAGE, "ABN 76 824 ...")."""
    return shown


async def look(
    fake: Any, session: AsyncSession, asked: AbnAsk | None = None, *, days_later: int = 0
) -> AbnOutcome:
    when = NOW + timedelta(days=days_later)
    return await look_up_abn(fake, session, asked or ask(), now=when, today=when.date())


def register(*records: AbnRecord) -> FakeAbnLookup:
    """A register with these records, each found by its own name and state."""
    return FakeAbnLookup(
        records={record.abn: record for record in records},
        names=[NameHit(record.abn, record.name, record.state, True) for record in records],
    )


def northwind(abn: str, **changes: Any) -> AbnRecord:
    """Another record with Northwind Partners' name, like an old company's."""
    return dataclasses.replace(NORTHWIND_RECORD, abn=abn, **changes)


async def saved_rows(session_factory: async_sessionmaker[AsyncSession]) -> list[AbnAnswer]:
    async with session_factory() as fresh:
        return list(await fresh.scalars(select(AbnAnswer).order_by(AbnAnswer.kind)))


# --- The company's own site first -----------------------------------------------------------------


async def test_an_abn_on_the_companys_own_site_is_used_first(session: AsyncSession) -> None:
    fake = northwind_register()
    shown = pages(
        (NEWS_PAGE, f"A directory lists ABN {spaced(OTHER_ABN)}."),
        (OWN_PAGE, f"Northwind Partners Pty Ltd ABN {spaced(NORTHWIND_ABN)}"),
    )
    outcome = await look(fake, session, ask(pages=shown))

    assert outcome.problem is None and outcome.facts is not None
    facts = outcome.facts
    assert fake.calls == [("record", NORTHWIND_ABN)]  # no name search, and not the news page's
    assert (facts.how_found, facts.source_url) == ("own_site", OWN_PAGE)
    assert facts.number == NORTHWIND_ABN
    assert facts.official_name == "NORTHWIND PARTNERS PTY LTD"
    assert (facts.status, facts.status_since) == ("active", date(2009, 11, 2))
    assert facts.years_trading == 17  # 2 Nov 2009 to 6 Dec 2026
    assert (facts.entity_type, facts.state) == ("Australian Private Company", "VIC")
    assert facts.name_differs is False and facts.read_at == NOW


async def test_an_own_site_abn_needs_no_state_and_no_name_check(session: AsyncSession) -> None:
    """The company's own page is the surest source, so its ABN is read even when the lead's state
    isn't known, or its names may not go out: an ABN alone always may. When the official name
    isn't the lead's, the card's Check says so."""
    fake = northwind_register()
    shown = pages((f"https://{SITE}/contact", f"ABN: {OTHER_ABN}"))
    outcome = await look(fake, session, ask(pages=shown, state=None, may_search=False))

    assert outcome.facts is not None and fake.calls == [("record", OTHER_ABN)]
    assert outcome.facts.official_name == "NORTHWIND LOGISTICS PTY LTD"
    assert outcome.facts.name_differs is True


async def test_an_abn_on_another_site_is_not_the_companys(session: AsyncSession) -> None:
    fake = northwind_register()
    shown = pages((NEWS_PAGE, f"Northwind Partners (ABN {spaced(OTHER_ABN)}) is moving."))
    outcome = await look(fake, session, ask(pages=shown))

    assert outcome.facts is not None
    assert (outcome.facts.number, outcome.facts.how_found) == (NORTHWIND_ABN, "name_search")
    assert outcome.facts.source_url is None
    assert ("record", OTHER_ABN) not in fake.calls


async def test_two_abns_on_its_own_site_say_nothing_for_sure(session: AsyncSession) -> None:
    """Two different ABNs on its own pages (a group and its trading company, say): neither is
    taken from the site, and the name search decides."""
    fake = northwind_register()
    shown = pages(
        (OWN_PAGE, f"ABN {spaced(OTHER_ABN)}"),
        (f"https://{SITE}/privacy", f"ABN {spaced(NORTHWIND_ABN)}"),
    )
    outcome = await look(fake, session, ask(pages=shown))

    assert fake.calls[0] == ("names", "Northwind Partners")
    assert outcome.facts is not None and outcome.facts.how_found == "name_search"
    assert ("record", OTHER_ABN) not in fake.calls


async def test_an_own_site_abn_with_no_record_falls_back_to_the_name_search(
    session: AsyncSession,
) -> None:
    fake = northwind_register()
    outcome = await look(fake, session, ask(pages=pages((OWN_PAGE, f"ABN {spaced(OLD_ABN)}"))))

    assert fake.calls == [
        ("record", OLD_ABN),
        ("names", "Northwind Partners"),
        ("record", NORTHWIND_ABN),
    ]
    assert outcome.facts is not None and outcome.facts.number == NORTHWIND_ABN


# --- A name match: the same name and the same state -----------------------------------------------


async def test_a_name_match_needs_the_same_name_and_state(session: AsyncSession) -> None:
    for names, state in (
        (("Northwind Partners",), "NSW"),  # the same name in another state
        (("Northwind",), "VIC"),  # a shorter name
        (("Northwind Partners Group",), "VIC"),  # a longer one
    ):
        outcome = await look(northwind_register(), session, ask(names=names, state=state))
        assert outcome == AbnOutcome(), (names, state)

    fake = northwind_register()
    outcome = await look(fake, session, ask(names=("NORTHWIND PARTNERS PTY. LTD.",)))
    assert outcome.facts is not None and outcome.facts.number == NORTHWIND_ABN
    assert outcome.facts.name_differs is False  # "Pty Ltd", case and punctuation aside
    assert fake.calls == [("names", "NORTHWIND PARTNERS PTY. LTD."), ("record", NORTHWIND_ABN)]


async def test_no_state_or_no_names_allowed_means_no_name_search(session: AsyncSession) -> None:
    for asked in (ask(state=None), ask(may_search=False), ask(names=("Pty Ltd",))):
        fake = northwind_register()
        assert await look(fake, session, asked) == AbnOutcome()
        assert fake.calls == []


async def test_the_lead_s_second_name_is_tried_when_its_first_has_no_match(
    session: AsyncSession,
) -> None:
    fake = northwind_register()
    outcome = await look(fake, session, ask(names=("Northwind", "Northwind Partners Pty Ltd")))

    assert [call for call in fake.calls if call[0] == "names"] == [
        ("names", "Northwind"),
        ("names", "Northwind Partners Pty Ltd"),
    ]
    assert outcome.facts is not None and outcome.facts.number == NORTHWIND_ABN
    assert outcome.facts.name_differs is True  # the card's first name is "Northwind"


async def test_two_active_abns_with_the_same_name_and_state_say_nothing(
    session: AsyncSession,
) -> None:
    fake = register(NORTHWIND_RECORD, northwind(TWIN_ABN, status_since=date(2018, 1, 9)))
    assert await look(fake, session) == AbnOutcome()


async def test_one_active_abn_wins_over_a_cancelled_one_of_the_same_name(
    session: AsyncSession,
) -> None:
    old = northwind(OLD_ABN, status="cancelled", status_since=date(2008, 6, 30))
    outcome = await look(register(old, NORTHWIND_RECORD), session)
    assert outcome.facts is not None and outcome.facts.number == NORTHWIND_ABN


async def test_a_cancelled_abn_shows_as_cancelled_not_trading(session: AsyncSession) -> None:
    old = northwind(OLD_ABN, status="cancelled", status_since=date(2021, 6, 30))
    outcome = await look(register(old), session)

    assert outcome.facts is not None
    assert (outcome.facts.status, outcome.facts.status_since) == ("cancelled", date(2021, 6, 30))
    assert outcome.facts.years_trading is None


async def test_a_record_in_another_state_is_not_taken(session: AsyncSession) -> None:
    """The search's state may be a business name's: the record's own state must agree too."""
    moved = FakeAbnLookup(
        records={NORTHWIND_ABN: dataclasses.replace(NORTHWIND_RECORD, state="NSW")},
        names=[NameHit(NORTHWIND_ABN, NORTHWIND_RECORD.name, "VIC", True)],
    )
    assert await look(moved, session) == AbnOutcome()


async def test_a_name_the_abn_no_longer_uses_is_not_taken(session: AsyncSession) -> None:
    former = FakeAbnLookup(
        records={NORTHWIND_ABN: NORTHWIND_RECORD},
        names=[NameHit(NORTHWIND_ABN, NORTHWIND_RECORD.name, "VIC", False)],
    )
    assert await look(former, session) == AbnOutcome()
    assert former.calls == [("names", "Northwind Partners")]  # no record read


async def test_too_many_with_the_same_name_say_nothing_and_read_no_record(
    session: AsyncSession,
) -> None:
    many = [northwind(abn) for abn in (NORTHWIND_ABN, OTHER_ABN, OLD_ABN, TWIN_ABN)]
    fake = register(*many)
    assert await look(fake, session) == AbnOutcome()
    assert fake.calls == [("names", "Northwind Partners")]


# --- Saved for a month ------------------------------------------------------------------------


async def test_a_saved_answer_is_reused_for_a_month_then_asked_again(
    session: AsyncSession, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    fake = northwind_register()
    first = await look(fake, session)
    asked = [("names", "Northwind Partners"), ("record", NORTHWIND_ABN)]
    assert fake.calls == asked

    again = await look(fake, session, days_later=FRESH_DAYS - 1)
    assert fake.calls == asked  # nothing asked
    assert again.facts is not None and first.facts is not None
    assert again.facts.number == NORTHWIND_ABN and again.facts.read_at == NOW  # its own day

    later = await look(fake, session, days_later=FRESH_DAYS + 1)
    assert fake.calls == asked * 2
    assert later.facts is not None and later.facts.read_at == NOW + timedelta(days=FRESH_DAYS + 1)

    rows = {(row.kind, row.asked): row for row in await saved_rows(session_factory)}
    assert set(rows) == {("abn", NORTHWIND_ABN), ("name", "northwindpartners|VIC")}
    assert rows["name", "northwindpartners|VIC"].abn == NORTHWIND_ABN
    record = rows["abn", NORTHWIND_ABN]
    assert (record.name, record.status, record.state) == (NORTHWIND_RECORD.name, "active", "VIC")


async def test_no_match_and_no_record_are_saved_too(
    session: AsyncSession, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    fake = northwind_register()
    shown = pages((OWN_PAGE, f"ABN {spaced(OLD_ABN)}"))
    assert await look(fake, session, ask(pages=shown, state="NSW")) == AbnOutcome()
    assert fake.calls == [("record", OLD_ABN), ("names", "Northwind Partners")]

    assert await look(fake, session, ask(pages=shown, state="NSW"), days_later=10) == AbnOutcome()
    assert len(fake.calls) == 2  # both answers were saved

    rows = {(row.kind, row.asked): row.abn for row in await saved_rows(session_factory)}
    assert rows == {("abn", OLD_ABN): None, ("name", "northwindpartners|NSW"): None}


async def test_the_own_site_record_is_saved_and_reused(session: AsyncSession) -> None:
    fake = northwind_register()
    asked = ask(pages=pages((OWN_PAGE, f"ABN {spaced(NORTHWIND_ABN)}")))
    await look(fake, session, asked)
    outcome = await look(fake, session, asked, days_later=3)

    assert fake.calls == [("record", NORTHWIND_ABN)]
    assert outcome.facts is not None and outcome.facts.how_found == "own_site"


# --- A failure is "Not known", never an error ---------------------------------------------------


async def test_a_failure_is_not_known_with_one_plain_line(session: AsyncSession) -> None:
    fake = northwind_register()
    fake.error = AbnLookupError(
        "ABN Lookup can't be reached", "The connection to the ABR didn't work."
    )
    outcome = await look(fake, session)
    assert outcome.facts is None
    assert outcome.problem == (
        "ABN Lookup can't be reached. The connection to the ABR didn't work. "
        "The company's ABN record is not known."
    )

    fake.error = AbnLookupRefused(
        "ABN Lookup refused the key", "An admin needs to check the ABN Lookup key."
    )
    outcome = await look(fake, session)
    assert outcome.problem == (
        "ABN Lookup refused the key. The company's ABN record is not known. "
        "An admin needs to check the ABN Lookup key."
    )

    fake.error = None  # nothing was saved from the failures, so it is asked now
    outcome = await look(fake, session)
    assert outcome.facts is not None and outcome.problem is None
    assert await session.scalar(text("SELECT 1")) == 1  # the session is still usable


class BrokenLookup(FakeAbnLookup):
    """A fake whose name search has a bug."""

    async def search_names(self, name: str) -> list[NameHit]:
        raise ValueError(f"a bug while searching {name}")


async def test_a_bug_is_not_known_and_logged_without_its_text(
    session: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO, logger="core.abn.lookup")
    outcome = await look(BrokenLookup(), session)

    assert outcome == AbnOutcome(problem=FAILED)
    [line] = [record for record in caplog.records if record.message == "abn_lookup_failed"]
    assert line.__dict__["reason"] == "ValueError"
    assert "Northwind" not in caplog.text  # the name it searched isn't logged


async def test_a_slow_abn_lookup_is_cut_short(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(abn_lookup, "STEP_SECONDS", 0.05)
    fake = northwind_register()
    fake.delay_seconds = 2
    assert await look(fake, session) == AbnOutcome(problem=TOO_SLOW)


# --- The GUID, end to end ---------------------------------------------------------------------


def failing_abr(
    answers: Sequence[httpx2.Response | type[httpx2.RequestError]],
) -> httpx2.MockTransport:
    """The ABR's web service, answering each request with the next of `answers`."""
    left = list(answers)

    def answer(request: httpx2.Request) -> httpx2.Response:
        now = left.pop(0) if len(left) > 1 else left[0]
        if isinstance(now, httpx2.Response):
            return httpx2.Response(now.status_code, content=now.content)
        raise now(f"failed: {request.url}", request=request)

    return httpx2.MockTransport(answer)


async def test_the_guid_never_reaches_the_cards_problems_or_the_log(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(
        "core.logs.get_settings", lambda: Settings(_env_file=None, abn_lookup_guid=GUID)
    )
    caplog.set_level(logging.DEBUG)
    caplog.set_level(logging.DEBUG, logger="httpx2")
    problems: list[str] = []
    for answer in (
        httpx2.ReadTimeout,
        httpx2.ConnectError,
        httpx2.Response(502),
        httpx2.Response(200, text=f'callback({{"Message": "GUID {GUID} is not recognised"}})'),
    ):
        async with httpx2.AsyncClient(transport=failing_abr([answer])) as http:
            outcome = await look(HttpAbnLookup(GUID, client=http, pause=_no_pause), session)
        assert outcome.facts is None and outcome.problem is not None
        problems.append(outcome.problem)

    assert not any(GUID in problem for problem in problems)
    assert any("refused the key" in problem for problem in problems)
    written = [JsonFormatter().format(record) for record in caplog.records]
    assert written and not any(GUID in line for line in written)
    for record in caplog.records:
        if record.exc_info and record.exc_info[1] is not None:
            assert GUID not in "".join(traceback.format_exception(record.exc_info[1]))


async def _no_pause(seconds: float) -> None:
    return None
