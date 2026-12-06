"""ABN Lookup's pure code and its client (PLAN-V34 T6-2): no database, no network.

The client is tested against a fake ABR (`httpx2.MockTransport`) that answers as the JSON services
are documented to: JSONP, `callback({...})`. The field names are TBC at the laptop, so these
tests pin what the client reads, not what the ABR sends. Every name is made up, and so is every
ABN but one: the ABR's own worked example of the checksum, 51 824 753 556.
"""

import contextlib
import json
import logging
import traceback
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import date
from typing import Any

import httpx2
import pytest

from core.abn.client import (
    MAX_NAMES,
    NAME_MAX_CHARS,
    RETRY_WAIT_SECONDS,
    AbnLookupError,
    AbnLookupRefused,
    AbnRecord,
    HttpAbnLookup,
    NameHit,
    get_abn_lookup,
)
from core.abn.lookup import whole_years
from core.abn.models import ASKED_MAX_CHARS
from core.abn.numbers import (
    abns_in,
    name_key,
    on_site,
    own_site_abns,
    site_of,
    state_of,
    valid_abn,
)
from core.abn.store import name_asked
from core.config import Settings
from core.logs import REDACTED, JsonFormatter, redact
from tests.core.abn_fake import NORTHWIND_ABN, OLD_ABN, OTHER_ABN, make_abn

GUID = "0f1e2d3c-4b5a-4978-8796-a5b4c3d2e1f0"  # made up, in the shape of the ABR's GUIDs
EXAMPLE_ABN = "51824753556"  # the ABR's worked example of the checksum
SITE = "northwindpartners.com.au"


def spaced(abn: str) -> str:
    """An ABN as people write it, like 51 824 753 556."""
    return f"{abn[:2]} {abn[2:5]} {abn[5:8]} {abn[8:]}"


def broken(abn: str) -> str:
    """`abn` with its last digit changed: the checksum no longer fits."""
    return f"{abn[:-1]}{(int(abn[-1]) + 1) % 10}"


# --- The checksum ---------------------------------------------------------------------------------


def test_the_checksum_takes_the_abrs_example_and_refuses_a_changed_digit() -> None:
    assert valid_abn(EXAMPLE_ABN)
    assert not valid_abn(broken(EXAMPLE_ABN))
    for position in range(11):  # any one digit changed breaks it
        digit = (int(EXAMPLE_ABN[position]) + 1) % 10
        changed = f"{EXAMPLE_ABN[:position]}{digit}{EXAMPLE_ABN[position + 1 :]}"
        assert not valid_abn(changed), changed


def test_the_checksum_wants_11_plain_digits_and_no_leading_zero() -> None:
    assert valid_abn(NORTHWIND_ABN) and valid_abn(OTHER_ABN)
    for wrong in ("", "5182475355", "518247535560", "51 824 753 556", "5182475355a", "٥١٨٢٤٧٥٣٥٥٦"):
        assert not valid_abn(wrong), wrong
    assert not valid_abn("04000000005")  # it passes the sum, but an ABN never starts with 0
    assert make_abn("824753556")[2:] == "824753556"


# --- An ABN in a page's text ----------------------------------------------------------------------


def test_an_abn_is_read_after_the_word_abn_in_any_usual_form() -> None:
    for text in (
        f"Northwind Partners Pty Ltd ABN {spaced(EXAMPLE_ABN)}",
        "A.B.N. 51-824-753-556",
        "abn: 51824753556.",
        "ABN No. 51 824 753 556",
        "ABN number 51 824 753 556",
        "(ABN#51824753556)",
    ):
        assert abns_in(text) == [EXAMPLE_ABN], text


def test_only_a_labelled_abn_that_fits_the_checksum_is_read() -> None:
    assert abns_in("Call 51 824 753 556 for a quote") == []  # no word ABN: maybe a phone number
    assert abns_in("+61 3 9123 4567 8") == []
    assert abns_in(f"ABN {spaced(broken(EXAMPLE_ABN))}") == []  # a typo: not asked about
    assert abns_in("ACN 824 753 556") == []  # a company number is not an ABN
    assert abns_in("ABN 51 824 753 5561") == []  # a longer number is something else
    assert abns_in("CABN 51824753556") == []  # the word must stand alone


def test_each_abn_is_read_once_in_the_order_shown() -> None:
    text = f"ABN {spaced(OTHER_ABN)}. Also ABN {OTHER_ABN} and ABN {spaced(NORTHWIND_ABN)}."
    assert abns_in(text) == [OTHER_ABN, NORTHWIND_ABN]


# --- The company's own website --------------------------------------------------------------------


def test_the_site_is_a_bare_host() -> None:
    assert site_of(f"https://www.{SITE}/about-us") == SITE
    assert site_of(f"{SITE}") == SITE
    assert site_of(f"  WWW.{SITE.upper()}  ") == SITE
    for nothing in (None, "", "   ", "com.au", "https://com.au", "localhost", "https://"):
        assert site_of(nothing) is None, nothing


def test_a_page_is_on_the_site_only_on_its_own_host_or_under_it() -> None:
    assert on_site(f"https://{SITE}/contact", SITE)
    assert on_site(f"http://www.{SITE}/", SITE)
    assert on_site(f"https://careers.{SITE}/jobs", SITE)
    assert not on_site(f"https://{SITE}.example.net/contact", SITE)  # a look-alike
    assert not on_site(f"https://not{SITE}/", SITE)
    assert not on_site(f"ftp://{SITE}/terms", SITE)
    assert not on_site("https://news.example.com.au/northwind-partners", SITE)
    assert not on_site(f"https://{SITE}/", None)


def test_only_the_own_sites_abns_count_each_with_its_first_page() -> None:
    pages = [
        ("https://directory.example.com.au/northwind", f"ABN {spaced(OTHER_ABN)}"),
        (f"https://{SITE}/privacy", "No number here."),
        (f"https://www.{SITE}/terms", f"Northwind Partners Pty Ltd ABN {spaced(NORTHWIND_ABN)}"),
        (f"https://{SITE}/contact", f"ABN {NORTHWIND_ABN}"),
    ]
    assert own_site_abns(pages, f"https://{SITE}") == {NORTHWIND_ABN: f"https://www.{SITE}/terms"}
    assert own_site_abns(pages, None) == {}
    assert own_site_abns(pages, "com.au") == {}


# --- Names and states -----------------------------------------------------------------------------


def test_two_names_are_the_same_whatever_their_form_words_case_and_punctuation() -> None:
    key = name_key("Northwind Partners")
    for same in (
        "NORTHWIND PARTNERS PTY. LTD.",
        "Northwind Partners Limited",
        "northwind partners proprietary limited",
        "Northwind-Partners Pty Ltd",
        "  Northwind  Partners, Inc. ",
    ):
        assert name_key(same) == key, same
    assert name_key("Northwind Partners Group") != key
    assert name_key("Northwind") != key
    assert name_key("Northwind & Co") == name_key("NORTHWIND AND CO PTY LTD")
    assert name_key("Café Northwind") == name_key("CAFE NORTHWIND")
    assert name_key("Pty Ltd") == ""


def test_a_lead_place_gives_its_state() -> None:
    assert state_of("Melbourne") == "VIC"
    assert state_of(" perth ") == "WA"
    assert state_of("Canberra") == "ACT"
    assert state_of("Gold Coast") == "QLD"
    assert state_of("Geelong") == "VIC"
    assert state_of("Cremorne VIC") == "VIC"
    assert state_of("Fremantle, Western Australia") == "WA"
    for unknown in (None, "", "Australia", "Cremorne", "Sydney NSW or Melbourne VIC"):
        assert state_of(unknown) is None, unknown


def test_a_name_search_is_kept_under_its_name_and_state_within_the_column() -> None:
    assert name_asked("northwindpartners", "VIC") == "northwindpartners|VIC"
    assert len(name_asked("n" * 400, "NSW")) <= ASKED_MAX_CHARS


def test_years_trading_are_whole_years() -> None:
    assert whole_years(date(2009, 11, 2), date(2026, 12, 6)) == 17
    assert whole_years(date(2009, 12, 7), date(2026, 12, 6)) == 16
    assert whole_years(date(2026, 12, 6), date(2026, 12, 6)) == 0
    assert whole_years(date(2027, 1, 1), date(2026, 12, 6)) is None


# --- The client, against a fake ABR ---------------------------------------------------------------

Answer = httpx2.Response | type[httpx2.RequestError]


@dataclass
class FakeAbr:
    """The ABR's web service: each request gets the next answer (the last one repeats). An
    answer is a response, or an error the connection raises, like `httpx2.ReadTimeout`."""

    answers: list[Answer]
    requests: list[httpx2.Request] = field(default_factory=list)

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(request)
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        if isinstance(answer, httpx2.Response):  # a new copy each time, as a server sends
            return httpx2.Response(answer.status_code, content=answer.content)
        # Like the library's own errors, the text holds the address, and so the GUID
        raise answer(f"failed: {request.url}", request=request)


def jsonp(data: Any) -> httpx2.Response:
    return httpx2.Response(200, text=f"callback({json.dumps(data)})")


def record_answer(**changes: Any) -> dict[str, Any]:
    """A record as the ABR's AbnDetails service sends it (TBC at the laptop)."""
    answer = {
        "Abn": NORTHWIND_ABN,
        "AbnStatus": "Active",
        "AbnStatusEffectiveFrom": "2009-11-02",
        "Acn": NORTHWIND_ABN[2:],
        "AddressDate": "2019-05-01",
        "AddressPostcode": "3000",
        "AddressState": "VIC",
        "BusinessName": ["NORTHWIND"],
        "EntityName": "NORTHWIND PARTNERS PTY LTD",
        "EntityTypeCode": "PRV",
        "EntityTypeName": "Australian Private Company",
        "Gst": "2009-11-02",
        "Message": "",
    }
    return {**answer, **changes}


REFUSED = "The GUID entered is not recognised as a Registered Party"


@contextlib.asynccontextmanager
async def lookup_on(
    abr: FakeAbr, pauses: list[float] | None = None
) -> AsyncIterator[HttpAbnLookup]:
    async def pause(seconds: float) -> None:
        if pauses is not None:
            pauses.append(seconds)

    async with httpx2.AsyncClient(transport=httpx2.MockTransport(abr)) as http:
        yield HttpAbnLookup(GUID, client=http, pause=pause)


async def test_a_record_is_read_from_the_abrs_jsonp_answer() -> None:
    abr = FakeAbr([jsonp(record_answer(Abn=spaced(NORTHWIND_ABN)))])
    async with lookup_on(abr) as lookup:
        record = await lookup.abn_record(spaced(NORTHWIND_ABN))
    assert record == AbnRecord(
        abn=NORTHWIND_ABN,
        name="NORTHWIND PARTNERS PTY LTD",
        status="active",
        status_since=date(2009, 11, 2),
        entity_type="Australian Private Company",
        state="VIC",
    )
    (request,) = abr.requests
    assert request.url.host == "abr.business.gov.au"
    assert request.url.path == "/json/AbnDetails.aspx"
    assert dict(request.url.params) == {"abn": NORTHWIND_ABN, "callback": "callback", "guid": GUID}


async def test_a_cancelled_record_is_cancelled_and_odd_values_are_left_out() -> None:
    answer = record_answer(
        AbnStatus="Cancelled",
        AbnStatusEffectiveFrom="2021-06-30T00:00:00",
        AddressState="Somewhere",
        EntityTypeName=None,
    )
    async with lookup_on(FakeAbr([jsonp(answer)])) as lookup:
        record = await lookup.abn_record(NORTHWIND_ABN)
    assert record is not None
    assert (record.status, record.status_since) == ("cancelled", date(2021, 6, 30))
    assert record.state is None and record.entity_type is None
    empty_day = record_answer(AbnStatusEffectiveFrom="0001-01-01", AddressState="vic")
    async with lookup_on(FakeAbr([jsonp(empty_day)])) as lookup:
        record = await lookup.abn_record(NORTHWIND_ABN)
    assert record is not None and record.status_since is None and record.state == "VIC"


async def test_no_record_and_another_abns_record_are_none() -> None:
    nothing = {"Abn": "", "AbnStatus": "", "EntityName": "", "Message": "No record found"}
    async with lookup_on(FakeAbr([jsonp(nothing)])) as lookup:
        assert await lookup.abn_record(NORTHWIND_ABN) is None
    async with lookup_on(FakeAbr([jsonp(record_answer(Abn=OTHER_ABN))])) as lookup:
        assert await lookup.abn_record(NORTHWIND_ABN) is None


async def test_a_number_that_fails_the_checksum_is_never_asked_about() -> None:
    abr = FakeAbr([jsonp(record_answer())])
    async with lookup_on(abr) as lookup:
        assert await lookup.abn_record(broken(NORTHWIND_ABN)) is None
        assert await lookup.abn_record("not a number") is None
    assert abr.requests == []


async def test_a_refused_guid_is_its_own_error() -> None:
    async with lookup_on(FakeAbr([jsonp({"Abn": "", "Message": REFUSED})])) as lookup:
        with pytest.raises(AbnLookupRefused) as caught:
            await lookup.abn_record(NORTHWIND_ABN)
    assert caught.value.title == "ABN Lookup refused the key"
    async with lookup_on(FakeAbr([jsonp({"Message": REFUSED, "Names": []})])) as lookup:
        with pytest.raises(AbnLookupRefused):
            await lookup.search_names("Northwind Partners")


@pytest.mark.parametrize(
    "answer",
    [
        httpx2.Response(200, text="<html>Service unavailable</html>"),
        httpx2.Response(200, text="callback(not json)"),
        jsonp(["a list"]),
        jsonp(record_answer(AbnStatus="Suspended")),
        jsonp(record_answer(EntityName="")),
    ],
)
async def test_an_answer_that_cant_be_read_is_an_error(answer: httpx2.Response) -> None:
    async with lookup_on(FakeAbr([answer])) as lookup:
        with pytest.raises(AbnLookupError) as caught:
            await lookup.abn_record(NORTHWIND_ABN)
    assert caught.value.title == "ABN Lookup sent an answer we couldn't read"


async def test_a_busy_or_failing_abr_is_asked_once_more_after_a_pause() -> None:
    pauses: list[float] = []
    abr = FakeAbr([httpx2.Response(503), jsonp(record_answer())])
    async with lookup_on(abr, pauses) as lookup:
        assert await lookup.abn_record(NORTHWIND_ABN) is not None
    assert len(abr.requests) == 2 and pauses == [RETRY_WAIT_SECONDS]

    pauses.clear()
    abr = FakeAbr([httpx2.Response(500)])
    async with lookup_on(abr, pauses) as lookup:
        with pytest.raises(AbnLookupError) as caught:
            await lookup.abn_record(NORTHWIND_ABN)
    assert caught.value.detail == "It answered with error 500."
    assert len(abr.requests) == 2 and pauses == [RETRY_WAIT_SECONDS]


async def test_other_errors_and_a_slow_answer_are_not_asked_again() -> None:
    abr = FakeAbr([httpx2.Response(404)])
    async with lookup_on(abr) as lookup:
        with pytest.raises(AbnLookupError) as caught:
            await lookup.abn_record(NORTHWIND_ABN)
    assert caught.value.detail == "It answered with error 404." and len(abr.requests) == 1

    abr = FakeAbr([httpx2.ReadTimeout])
    async with lookup_on(abr) as lookup:
        with pytest.raises(AbnLookupError) as caught:
            await lookup.abn_record(NORTHWIND_ABN)
    assert caught.value.title == "ABN Lookup took too long" and len(abr.requests) == 1

    abr = FakeAbr([httpx2.ConnectError])
    async with lookup_on(abr) as lookup:
        with pytest.raises(AbnLookupError) as caught:
            await lookup.search_names("Northwind Partners")
    assert caught.value.title == "ABN Lookup can't be reached" and len(abr.requests) == 1


async def test_a_name_search_reads_each_usable_name() -> None:
    names = [
        {
            "Abn": NORTHWIND_ABN,
            "AbnStatus": "0000000001",
            "IsCurrent": True,
            "Name": "NORTHWIND PARTNERS PTY LTD",
            "NameType": "Entity Name",
            "Postcode": "3000",
            "Score": 100,
            "State": "VIC",
        },
        {"Abn": OTHER_ABN, "Name": "NORTHWIND LOGISTICS", "State": "nsw", "IsCurrent": False},
        {"Abn": OLD_ABN, "Name": "NORTHWIND", "State": "Somewhere"},
        {"Abn": broken(NORTHWIND_ABN), "Name": "NORTHWIND TYPO", "State": "VIC"},
        {"Abn": OTHER_ABN, "Name": "", "State": "VIC"},
        {"Name": "NO NUMBER", "State": "VIC"},
        "not a name",
    ]
    abr = FakeAbr([jsonp({"Message": "", "Names": names})])
    async with lookup_on(abr) as lookup:
        hits = await lookup.search_names("  Northwind   Partners ")
    assert hits == [
        NameHit(NORTHWIND_ABN, "NORTHWIND PARTNERS PTY LTD", "VIC", True),
        NameHit(OTHER_ABN, "NORTHWIND LOGISTICS", "NSW", False),
        NameHit(OLD_ABN, "NORTHWIND", None, True),
    ]
    (request,) = abr.requests
    assert request.url.path == "/json/MatchingNames.aspx"
    assert dict(request.url.params) == {
        "name": "Northwind Partners",
        "maxResults": str(MAX_NAMES),
        "callback": "callback",
        "guid": GUID,
    }


async def test_a_name_search_sends_a_short_name_and_nothing_for_no_name() -> None:
    abr = FakeAbr([jsonp({"Message": "", "Names": None})])
    async with lookup_on(abr) as lookup:
        assert await lookup.search_names("   ") == []
        assert abr.requests == []
        assert await lookup.search_names("N" * 500) == []
    assert len(abr.requests[0].url.params["name"]) == NAME_MAX_CHARS


# --- The key: off without it, and never shown ----------------------------------------------------


async def test_no_guid_means_no_client(monkeypatch: pytest.MonkeyPatch) -> None:
    for blank in (None, "", "   "):
        assert get_abn_lookup(Settings(_env_file=None, abn_lookup_guid=blank)) is None
    monkeypatch.setenv("ABN_LOOKUP_GUID", "  ")
    assert Settings(_env_file=None).abn_lookup_guid is None
    client = get_abn_lookup(Settings(_env_file=None, abn_lookup_guid=GUID))
    assert isinstance(client, HttpAbnLookup)
    await client.aclose()


async def test_the_guid_never_reaches_a_log_line_or_an_error(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """The ABR wants the GUID in each request's address. The client's errors and log lines never
    hold it, and the app's log removes it from any other line, like the library's own."""
    monkeypatch.setattr(
        "core.logs.get_settings", lambda: Settings(_env_file=None, abn_lookup_guid=GUID)
    )
    caplog.set_level(logging.DEBUG)
    caplog.set_level(logging.DEBUG, logger="httpx2")
    failures: list[Answer] = [
        httpx2.ReadTimeout,
        httpx2.ConnectError,
        httpx2.Response(500),
        httpx2.Response(403, text=f"denied for guid={GUID}"),
        jsonp({"Abn": "", "Message": f"{REFUSED}: {GUID}"}),
        httpx2.Response(200, text=f"guid={GUID} is not JSON"),
    ]
    errors: list[AbnLookupError] = []
    for failure in failures:
        abr = FakeAbr([failure])
        async with lookup_on(abr) as lookup:
            with pytest.raises(AbnLookupError) as caught:
                await lookup.abn_record(NORTHWIND_ABN)
        assert abr.requests[0].url.params["guid"] == GUID  # the address did hold it
        errors.append(caught.value)
    async with lookup_on(FakeAbr([jsonp(record_answer())])) as lookup:
        assert await lookup.abn_record(NORTHWIND_ABN) is not None

    for error in errors:
        shown = [str(error), repr(error), error.title, error.detail]
        assert not any(GUID in text for text in [*shown, *traceback.format_exception(error)])

    ours = [record for record in caplog.records if record.name.startswith("core.abn")]
    assert len(ours) >= len(failures)  # one line a call
    assert not any(GUID in f"{record.getMessage()} {record.__dict__}" for record in ours)

    library = [record for record in caplog.records if record.name == "httpx2"]
    assert any(GUID in record.getMessage() for record in library)  # the library's line has it
    written = [JsonFormatter().format(record) for record in caplog.records]
    assert written and not any(GUID in line for line in written)  # no line the app writes does
    assert redact(f"/json/AbnDetails.aspx?guid={GUID}") == f"/json/AbnDetails.aspx?guid={REDACTED}"
