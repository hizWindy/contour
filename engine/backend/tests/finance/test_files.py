"""A receipt's file rules, with no database (PLAN-V35 choices 8 and 18): its kind by its first
bytes, 2 MB at most, and the pay run's rows. Every name is made up."""

import uuid
from datetime import date
from decimal import Decimal

import pytest

from apps.finance import files, pay_run
from apps.finance.claim_store import PAY_RUN_MAX, PayLine
from apps.finance.schemas import to_cents, to_dollars, usual_gst
from apps.finance.tables import RECEIPT_MAX_BYTES
from core.api.errors import Problem
from tests.finance.helpers import JPEG, PAGE, PDF, PNG


@pytest.mark.parametrize(
    ("content", "kind"),
    [(JPEG, "image/jpeg"), (PNG, "image/png"), (PDF, "application/pdf")],
)
def test_the_three_kinds_are_known_by_their_first_bytes(content: bytes, kind: str) -> None:
    assert files.type_of(content) == kind
    made = files.checked(content)
    assert (made.content_type, made.size, len(made.sha256)) == (kind, len(content), 64)


@pytest.mark.parametrize(
    "content",
    [
        PAGE,
        b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>",
        b"GIF89a" + b"0" * 20,
        b"RIFF0000WEBP",
        b"PK\x03\x04",  # a zip, a Word file
        b" %PDF-1.7",  # not at the very start
        b"\x89PNG",  # half a PNG's start
        b"\xff\xd8",  # half a JPEG's start
        b"MZ\x90\x00",  # a program
    ],
)
def test_anything_else_is_refused_in_plain_words(content: bytes) -> None:
    assert files.type_of(content) is None
    with pytest.raises(Problem) as refused:
        files.checked(content)
    assert (refused.value.status, refused.value.code) == (422, "receipt_type")
    assert refused.value.detail == "Send a photo (JPEG or PNG) or a PDF."


def test_2_mb_is_taken_one_byte_more_is_not_and_nor_is_nothing() -> None:
    assert RECEIPT_MAX_BYTES == 2 * 1024 * 1024
    most = JPEG[:4] + b"0" * (RECEIPT_MAX_BYTES - 4)
    assert files.checked(most).size == RECEIPT_MAX_BYTES
    with pytest.raises(Problem) as big:
        files.checked(most + b"0")
    assert (big.value.status, big.value.code) == (413, "receipt_too_big")
    assert big.value.detail == (
        "A receipt can be up to 2 MB. Take a smaller photo, or send a smaller file."
    )
    with pytest.raises(Problem) as empty:
        files.checked(b"")
    assert empty.value.code == "receipt_empty"


def test_no_refusal_names_a_file_a_setting_or_a_command() -> None:
    for made in (files.too_big(), files.wrong_type(), files.empty()):
        words = f"{made.title} {made.detail}"
        for bad in ("RECEIPT_", "files.py", "bytes", "MIME", "multipart", "http", "_"):
            assert bad not in words, words


def test_money_is_exact_and_gst_is_the_amount_over_11() -> None:
    assert to_cents(Decimal("84.50")) == 8450 and to_dollars(8450) == Decimal("84.50")
    assert str(to_dollars(5)) == "0.05" and str(to_dollars(100000)) == "1000.00"
    assert usual_gst(Decimal("110.00")) == Decimal("10.00")
    assert usual_gst(Decimal("27.40")) == Decimal("2.49")
    assert usual_gst(Decimal("0.05")) == Decimal("0.00")


def line(person_id: uuid.UUID, person: str, cents: int, gst: int = 0) -> PayLine:
    return PayLine(
        person_id=person_id,
        person=person,
        spent_on=date(2026, 12, 1),
        category="travel",
        amount_cents=cents,
        gst_cents=gst,
        job_label=None,
    )


def test_two_people_with_the_same_name_each_get_their_own_total() -> None:
    first, second = uuid.uuid4(), uuid.uuid4()
    rows = pay_run.rows(
        [
            line(first, "Jo Sample", 1000, 91),
            line(first, "Jo Sample", 5),
            line(second, "Jo Sample", 250),
        ],
        {"travel": "Travel and parking"},
    )
    totals = [row for row in rows if row[1] == "Total"]
    assert [(row[0], row[3], row[4]) for row in totals] == [
        ("Jo Sample", Decimal("10.05"), Decimal("0.91")),
        ("Jo Sample", Decimal("2.50"), Decimal("0.00")),
        ("Everyone", Decimal("12.55"), Decimal("0.91")),
    ]
    assert rows[1][2] == "Travel and parking" and rows[1][5] == "No client (office cost)"


def test_a_pay_run_too_long_for_one_file_says_so_and_totals_only_its_lines() -> None:
    person = uuid.uuid4()
    rows = pay_run.rows([line(person, "Jo Sample", 100)] * (PAY_RUN_MAX + 1), {})
    assert len(rows) == 1 + PAY_RUN_MAX + 2 + 1
    assert "download the pay run again" in str(rows[-1][0])
    assert rows[-2][3] == to_dollars(100 * PAY_RUN_MAX)
