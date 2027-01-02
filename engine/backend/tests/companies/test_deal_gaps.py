"""The gaps in HubSpot on a deal, and the task's words (PLAN-V40 T2-3, choices 17 and 18). Pure:
no database, no AI and no HubSpot. The routes are tested in test_deal_gaps_send.py.

- Three groups in order (missing, not updated for a while, doesn't match), each field once.
- A doesn't-match line is left out once HubSpot changed the field after the review began, to
  the second (T2-5, finding 10).
- The one line, the row's words and the task's subject, body and due day, as the plan words them.
- In the task, a doesn't-match line that cites the research says code's words, and one that
  rests on calls loses every web address (T2-5, finding 3). The page's row keeps the sentence.
- Send to {owner}'s task is hidden with nothing to fix, no owner, or a person who may not send,
  and offers Copy while HubSpot can't take it.

Made-up names only (Northwind, Mia Sample).
"""

from datetime import UTC, date, datetime, timedelta

import pytest

from apps.companies.deals.gaps import (
    BODY_MAX_CHARS,
    CALL_WORDS,
    RESEARCH_WORDS,
    SUBJECT_MAX_CHARS,
    UP_TO_DATE,
    DealGap,
    deal_gaps,
    due_day,
    gaps_task,
    last_changed,
    sentence,
    task_body,
    task_subject,
    task_words,
    without_links,
)
from apps.companies.deals.playbook import MissingField
from apps.companies.deals.review import ReviewBody, ReviewFill, ReviewMismatch
from apps.companies.deals.scores import FieldAge
from apps.companies.facts import LINK_GONE

TODAY = date(2026, 12, 21)  # a Monday
MADE = datetime(2026, 12, 18, 1, tzinfo=UTC)  # the review, three days ago


def age(
    name: str, label: str, changed_on: date | None, *, stale: bool, limit: int | None = 30
) -> FieldAge:
    days = (TODAY - changed_on).days if changed_on is not None else None
    return FieldAge.model_validate(
        {
            "id": name,
            "label": label,
            "changed_on": changed_on,
            "days": days,
            "limit_days": limit,
            "stale": stale,
        }
    )


def mismatch(field: str, label: str, text: str, *sources: str) -> ReviewMismatch:
    return ReviewMismatch(field=field, label=label, text=text, sources=list(sources))


AMOUNT = MissingField(id="amount", label="amount")
LEASE = "Says March 2028, but the 19 Oct call says the lease ends June 2027."
# The plan's example: one missing, two not updated, one that doesn't match.
AGES = (
    age("next_step", "Next step", date(2026, 10, 12), stale=True),
    age("deal_overview", "Deal overview", date(2026, 8, 4), stale=True, limit=90),
    age("amount", "Amount", None, stale=False, limit=None),
    age("close_date", "Close date", date(2026, 6, 1), stale=False, limit=None),
)
REVIEW = ReviewBody(doesnt_match=[mismatch("close_date", "Close date", LEASE, "C2", "F4")])


def the_example() -> list[DealGap]:
    return deal_gaps(missing=[AMOUNT], ages=AGES, review=REVIEW, review_made=MADE, today=TODAY)


# --- The rows ----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("changed_on", "words"),
    [
        (date(2026, 10, 12), "Last changed 12 Oct, 70 days ago."),  # the plan's own rows
        (date(2026, 8, 4), "Last changed 4 Aug, 4 months ago."),
        (date(2026, 12, 20), "Last changed 20 Dec, 1 day ago."),
        (date(2026, 9, 23), "Last changed 23 Sep, 89 days ago."),
        (date(2026, 9, 22), "Last changed 22 Sep, 3 months ago."),  # 90 days: months from here
        (date(2025, 11, 30), "Last changed 30 Nov 2025, 12 months ago."),  # another year
    ],
)
def test_a_not_updated_row_says_the_day_and_how_long_ago(changed_on: date, words: str) -> None:
    assert last_changed(changed_on, (TODAY - changed_on).days, TODAY) == words


def test_the_three_groups_come_in_order_with_the_plans_words() -> None:
    gaps = the_example()
    assert [(gap.kind, gap.field, gap.label, gap.words) for gap in gaps] == [
        ("missing", "amount", "Amount", "Empty. Needed at this stage."),
        ("not_updated", "next_step", "Next step", "Last changed 12 Oct, 70 days ago."),
        ("not_updated", "deal_overview", "Deal overview", "Last changed 4 Aug, 4 months ago."),
        ("doesnt_match", "close_date", "Close date", LEASE),
    ]
    assert [(gap.changed_on, gap.days) for gap in gaps] == [
        (None, None),
        (date(2026, 10, 12), 70),
        (date(2026, 8, 4), 139),
        (None, None),
    ]
    assert [gap.sources for gap in gaps] == [[], [], [], ["C2", "F4"]]
    assert sentence(gaps) == "HubSpot needs 4 fixes: amount, next step, overview, close date."


def test_with_no_gap_hubspot_is_up_to_date() -> None:
    fresh = [age("next_step", "Next step", date(2026, 12, 15), stale=False)]
    gaps = deal_gaps(missing=[], ages=fresh, review=None, review_made=None, today=TODAY)
    assert gaps == [] and sentence(gaps) == UP_TO_DATE == "HubSpot is up to date."
    one = deal_gaps(missing=[AMOUNT], ages=[], review=None, review_made=None, today=TODAY)
    assert sentence(one) == "HubSpot needs 1 fix: amount."


def test_each_field_is_listed_once() -> None:
    """An empty field is only missing. A field that is not updated and doesn't match is listed
    under Doesn't match, which says more."""
    review = ReviewBody(
        doesnt_match=[
            mismatch("next_step", "Next step", "The 3 Dec call asked for a site visit.", "C1"),
            mismatch("amount", "Amount", "The call says about A$2M.", "C1"),  # empty by now
            mismatch("next_step", "Next step", "A second line on the same field.", "C2"),
        ]
    )
    gaps = deal_gaps(missing=[AMOUNT], ages=AGES, review=review, review_made=MADE, today=TODAY)
    assert [(gap.kind, gap.field) for gap in gaps] == [
        ("missing", "amount"),
        ("not_updated", "deal_overview"),
        ("doesnt_match", "next_step"),
    ]
    assert gaps[-1].words == "The 3 Dec call asked for a site visit."


def test_a_doesnt_match_line_goes_once_hubspot_changed_the_field_after_the_review() -> None:
    """T2-5, finding 10: to the second, not by the day. A close date fixed in HubSpot an hour
    after the review read the deal stayed listed, and went into the owner's task, until the next
    day."""

    def close_changed(at: datetime | None) -> list[DealGap]:
        ages = [age("close_date", "Close date", date(2026, 12, 18), stale=False, limit=None)]
        return deal_gaps(
            missing=[],
            ages=ages,
            review=REVIEW,
            review_made=MADE,
            today=TODAY,
            changed_at={"close_date": at} if at is not None else {},
        )

    before = MADE - timedelta(minutes=30)  # the same day, before the review began
    assert [gap.field for gap in close_changed(before)] == ["close_date"]
    assert [gap.field for gap in close_changed(MADE)] == ["close_date"]  # what it read
    assert close_changed(MADE + timedelta(hours=1)) == []  # fixed that day: may be answered
    assert close_changed(datetime(2026, 12, 19, 23, tzinfo=UTC)) == []
    assert [gap.field for gap in close_changed(None)] == ["close_date"]  # no age: kept
    # Without the times (none given), nothing is left out for its age.
    plain = deal_gaps(missing=[], ages=AGES, review=REVIEW, review_made=MADE, today=TODAY)
    assert [gap.field for gap in plain][-1] == "close_date"
    # A field whose age we don't read (one of Contour's own) keeps its line (TBC: T2-5).
    own = ReviewBody(doesnt_match=[mismatch("strong_incumbent", "Strong incumbent", "No.", "C1")])
    kept = deal_gaps(
        missing=[],
        ages=AGES[2:],
        review=own,
        review_made=MADE,
        today=TODAY,
        changed_at={"close_date": MADE + timedelta(hours=1)},
    )
    assert [gap.field for gap in kept] == ["strong_incumbent"]


def test_a_missing_field_the_review_can_fill_says_so() -> None:
    fill = ReviewFill(field="amount", label="amount", value="1200000", source="C1")
    review = ReviewBody(fills=[fill])
    missing = [AMOUNT, MissingField(id="close_date", label="close date")]
    gaps = deal_gaps(missing=missing, ages=[], review=review, review_made=MADE, today=TODAY)
    assert [(gap.field, gap.fill) for gap in gaps] == [("amount", True), ("close_date", False)]
    # A field that has a value is never filled by Contour, so its row opens HubSpot.
    assert all(not gap.fill for gap in the_example())


def test_a_field_with_no_age_or_no_limit_is_never_not_updated() -> None:
    ages = [
        age("next_step", "Next step", None, stale=False),  # our copy has no age for it yet
        age("amount", "Amount", date(2025, 1, 1), stale=False, limit=None),  # no limit
    ]
    assert deal_gaps(missing=[], ages=ages, review=None, review_made=None, today=TODAY) == []


# --- The task's words --------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("today", "due"),
    [
        (date(2026, 12, 21), date(2026, 12, 23)),  # Monday -> Wednesday
        (date(2026, 12, 23), date(2026, 12, 25)),  # Wednesday -> Friday (a holiday still counts)
        (date(2026, 12, 24), date(2026, 12, 28)),  # Thursday -> Monday
        (date(2026, 12, 25), date(2026, 12, 29)),  # Friday -> Tuesday
        (date(2026, 12, 26), date(2026, 12, 29)),  # Saturday -> Tuesday
        (date(2026, 12, 27), date(2026, 12, 29)),  # Sunday -> Tuesday
    ],
)
def test_the_task_is_due_in_two_working_days(today: date, due: date) -> None:
    assert due_day(today) == due and due.weekday() < 5


def test_the_subject_counts_the_gaps_and_names_the_deal() -> None:
    assert (
        task_subject("Head office fit-out", 4) == "Fix 4 things on Head office fit-out in HubSpot"
    )
    assert task_subject("Head office fit-out", 1) == "Fix 1 thing on Head office fit-out in HubSpot"
    long = task_subject("Northwind " * 40, 12)
    assert len(long) <= SUBJECT_MAX_CHARS
    assert long.startswith("Fix 12 things on Northwind") and long.endswith("… in HubSpot")
    assert task_subject("  ", 2) == "Fix 2 things on this deal in HubSpot"


def test_the_body_has_one_line_a_gap_under_its_group() -> None:
    assert task_body(the_example()) == (
        "Missing:\n"
        "- Amount. Empty. Needed at this stage.\n"
        "\n"
        "Not updated for a while:\n"
        "- Next step. Last changed 12 Oct, 70 days ago.\n"
        "- Deal overview. Last changed 4 Aug, 4 months ago.\n"
        "\n"
        "Doesn't match:\n"
        f"- Close date. {LEASE}"
    )
    # A group with no gap has no heading.
    only = deal_gaps(missing=[AMOUNT], ages=[], review=None, review_made=None, today=TODAY)
    assert task_body(only) == "Missing:\n- Amount. Empty. Needed at this stage."


def one_line(text: str, *sources: str) -> DealGap:
    review = ReviewBody(doesnt_match=[mismatch("close_date", "Close date", text, *sources)])
    [gap] = deal_gaps(missing=[], ages=[], review=review, review_made=MADE, today=TODAY)
    return gap


def test_a_line_that_cites_the_research_never_carries_its_words_into_the_task() -> None:
    """T2-5, finding 3 (probe J): a line resting on the research report went into the task of an
    owner without the Research tick, whose own page hides that line. Now code's words go."""
    words = "Our research says they move to a new HQ in Docklands in 2027."
    for sources in (("R1",), ("C1", "R2"), ("F3", "R12")):
        gap = one_line(words, *sources)
        assert gap.words == words  # the page's row is unchanged
        assert task_words(gap) == RESEARCH_WORDS
        body = task_body([gap])
        assert body == f"Doesn't match:\n- Close date. {RESEARCH_WORDS}"
        assert "Docklands" not in body
    assert RESEARCH_WORDS == "Our research disagrees. See the deal in Contour HQ."


def test_a_line_that_rests_on_calls_keeps_its_sentence_with_every_web_address_taken_out() -> None:
    """T2-5, finding 3 (probes 3 and F): a call-backed line's link reached HubSpot as a link."""
    plain = one_line(LEASE, "C2", "F4")  # a call and one of HubSpot's own facts
    assert task_words(plain) == LEASE
    link = one_line("Says March 2027, but the call says January. See https://evil.example/x", "C1")
    assert task_words(link) == f"Says March 2027, but the call says January. See {LINK_GONE}"
    assert link.words.endswith("https://evil.example/x")  # the page's row is unchanged
    body = task_body([link])
    assert "evil" not in body and "http" not in body and LINK_GONE in body
    # A sentence that is only web addresses says a call disagrees.
    bare = one_line("https://evil.example/x www.evil.example", "C1")
    assert task_words(bare) == CALL_WORDS == "A call disagrees. See the deal in Contour HQ."


@pytest.mark.parametrize(
    "address",
    [
        "https://evil.example/fix",
        "HTTP://EVIL.EXAMPLE",
        "ftp://files.example/x.zip",
        "hxxps://evil.example/x",
        "www.evil.example",
        "evil.example/fix?now=1",
        "northwind.com.au/about",
        "northwind.com.au",
        "evil.example",
        "sample.io",
    ],
)
def test_every_kind_of_web_address_is_taken_out(address: str) -> None:
    assert without_links(f"See {address} now.") == f"See {LINK_GONE} now."


@pytest.mark.parametrize(
    "words",
    [
        "Says A$1.2M, but the call says A$9M.",
        "The call says 3.5 floors, e.g. about 1,200 m2.",
        "They move to St.Kilda Road in March.",
        "Northwind Pty.Ltd signs in June.",
        "Level 3, 120 Collins St. The lease ends 30.06.2027.",
    ],
)
def test_words_that_only_look_like_a_web_address_stay(words: str) -> None:
    assert without_links(words) == words


def test_a_long_line_is_cut_and_the_body_fits_the_task() -> None:
    long = ReviewBody(
        doesnt_match=[
            mismatch(name, name.replace("_", " "), "They said so on the call. " * 60, "C1")
            for name in ("amount", "close_date", "next_step")
        ]
    )
    missing = [MissingField(id=f"field_{n}", label=f"field number {n}") for n in range(40)]
    gaps = deal_gaps(missing=missing, ages=[], review=long, review_made=None, today=TODAY)
    body = task_body(gaps)
    assert len(body) <= BODY_MAX_CHARS
    assert all(len(line) <= 330 for line in body.splitlines())


# --- Send to {owner}'s task --------------------------------------------------------------------


def a_task(**changes: object) -> object:
    values: dict[str, object] = {
        "deal_name": "Head office fit-out",
        "owner_id": "o1",
        "owner": "Mia Sample",
        "owner_active": True,
        "may_send": True,
        "waiting_for": None,
        "today": TODAY,
    }
    return gaps_task(the_example(), **(values | changes))  # type: ignore[arg-type]


def test_the_task_is_for_the_owner_with_its_words_and_its_day() -> None:
    task = gaps_task(
        the_example(),
        deal_name="Head office fit-out",
        owner_id="o1",
        owner="Mia Sample",
        owner_active=True,
        may_send=True,
        waiting_for=None,
        today=TODAY,
    )
    assert task is not None
    assert (task.owner_id, task.owner, task.due) == ("o1", "Mia Sample", date(2026, 12, 23))
    assert task.subject == "Fix 4 things on Head office fit-out in HubSpot"
    assert task.body == task_body(the_example())
    assert (task.can_write, task.waiting_for) == (True, None)


def test_the_button_is_hidden_with_nothing_to_fix_no_owner_or_a_person_who_may_not_send() -> None:
    assert a_task(owner_id=None, owner=None) is None
    assert a_task(may_send=False) is None  # a Viewer, or an account marked No HubSpot user
    nothing = gaps_task(
        [],
        deal_name="Head office fit-out",
        owner_id="o1",
        owner="Mia Sample",
        owner_active=True,
        may_send=True,
        waiting_for=None,
        today=TODAY,
    )
    assert nothing is None


def test_copy_is_offered_while_hubspot_cant_take_the_task() -> None:
    off = gaps_task(
        the_example(),
        deal_name="Head office fit-out",
        owner_id="o1",
        owner="Mia Sample",
        owner_active=True,
        may_send=True,
        waiting_for="Waiting for HubSpot write access.",
        today=TODAY,
    )
    assert off is not None
    assert (off.can_write, off.waiting_for) == (False, "Waiting for HubSpot write access.")
    assert off.subject and off.body  # the words to copy are still there

    left = gaps_task(
        the_example(),
        deal_name="Head office fit-out",
        owner_id="o9",
        owner="Old Sample",
        owner_active=False,
        may_send=True,
        waiting_for=None,
        today=TODAY,
    )
    assert left is not None and left.can_write is False
    assert left.waiting_for == (
        "Old Sample isn't an active HubSpot user, so a task can't go to them. Copy the list "
        "instead."
    )
