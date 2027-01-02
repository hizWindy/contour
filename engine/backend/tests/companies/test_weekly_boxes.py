"""What AI may write in a weekly report's three boxes (PLAN-V41 T3-6, choice 38): the one rule
"untouched", the daily fill, the week's draft and the person's own save. Pure code, no database.
Made-up names only."""

from datetime import date

import pytest

from apps.companies.weekly_boxes import (
    ANSWER_MAX,
    KEYS,
    AnswerKey,
    Box,
    SoFar,
    add_lines,
    answers_json,
    answers_of,
    edited,
    put_draft,
    untouched,
)

MONDAY, TUESDAY, FRIDAY = date(2027, 1, 4), date(2027, 1, 5), date(2027, 1, 8)
BOOKED = "I booked a first meeting with Northwind."
RANG = "Sample Labs rang back."
PRICE = "I need a price guide for Sample Health."
NOTHING: dict[AnswerKey, str] = dict.fromkeys(KEYS, "")


def ai_wrote(*lines: str, waiting: tuple[str, ...] = ()) -> Box:
    """A box as AI left it with these lines in it."""
    return Box(lines=lines, put="\n".join(lines), waiting=waiting)


# --- The rule ------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("answer", "put", "ours", "why"),
    [
        ("", None, True, "empty, and AI never filled it"),
        ("  \n", None, True, "only spaces is empty"),
        ("My own win.", None, False, "typed by the person, before AI wrote anything"),
        (BOOKED, BOOKED, True, "AI's own last words"),
        (f" {BOOKED}\n", BOOKED, True, "spaces around the words don't count"),
        (f"{BOOKED}\n{RANG}", BOOKED, False, "the person added a line"),
        ("I booked a meeting with Northwind.", BOOKED, False, "the person took a word out"),
        ("", BOOKED, False, "cleared on purpose: it stays empty"),
        (BOOKED.upper(), BOOKED, False, "the person wrote it in capitals"),
    ],
)
def test_a_box_is_untouched_while_it_holds_ais_own_last_words(
    answer: str, put: str | None, ours: bool, why: str
) -> None:
    assert untouched(answer, put) is ours, why


# --- The daily fill ------------------------------------------------------------------------------


def test_the_first_fill_writes_in_the_empty_boxes() -> None:
    done = add_lines(NOTHING, SoFar(), {"wins": [BOOKED], "help": [PRICE]}, day=MONDAY)
    assert done.answers == {"wins": BOOKED, "help": PRICE, "focus": ""}
    assert done.so_far.box("wins") == ai_wrote(BOOKED)
    assert done.so_far.box("focus") == Box()  # nothing for it: still never filled
    assert (done.put, done.waiting) == (2, 0)
    assert done.so_far.added_today(MONDAY) == 2
    assert done.so_far.ai_wrote is True


def test_the_next_days_lines_go_under_the_ones_before() -> None:
    first = add_lines(NOTHING, SoFar(), {"wins": [BOOKED]}, day=MONDAY)
    second = add_lines(first.answers, first.so_far, {"wins": [RANG]}, day=TUESDAY)
    assert second.answers["wins"] == f"{BOOKED}\n{RANG}"
    assert second.so_far.box("wins") == ai_wrote(BOOKED, RANG)
    assert untouched(second.answers["wins"], second.so_far.box("wins").put)
    # "AI added 1 line today", and none once it is Wednesday
    assert second.so_far.added_today(TUESDAY) == 1
    assert second.so_far.added_today(date(2027, 1, 6)) == 0


def test_a_second_fill_on_one_day_counts_both() -> None:
    first = add_lines(NOTHING, SoFar(), {"wins": [BOOKED]}, day=MONDAY)
    second = add_lines(first.answers, first.so_far, {"help": [PRICE]}, day=MONDAY)
    assert second.so_far.added_today(MONDAY) == 2


@pytest.mark.parametrize("now_in_the_box", ["I typed this myself.", "", f"{BOOKED} And I rang."])
def test_lines_wait_beside_a_box_the_person_changed_or_cleared(now_in_the_box: str) -> None:
    so_far = SoFar(boxes={"wins": ai_wrote(BOOKED)})
    answers = {**NOTHING, "wins": now_in_the_box}
    done = add_lines(answers, so_far, {"wins": [RANG], "help": [PRICE]}, day=TUESDAY)
    assert done.answers == {"wins": now_in_the_box, "help": PRICE, "focus": ""}
    assert done.so_far.box("wins") == ai_wrote(BOOKED, waiting=(RANG,))
    assert (done.put, done.waiting) == (1, 1)
    assert done.so_far.added_today(TUESDAY) == 1  # a line that waits isn't in the report


def test_a_line_that_is_there_already_or_was_taken_out_does_not_come_again() -> None:
    so_far = SoFar(boxes={"wins": ai_wrote(BOOKED, waiting=(RANG,)), "help": ai_wrote(PRICE)})
    answers = {**NOTHING, "wins": "", "help": PRICE, "focus": "ring sample labs."}
    done = add_lines(
        answers,
        so_far,
        {
            "wins": [f"  {BOOKED.upper()} ", RANG],  # cleared by the person, and waiting already
            "help": [PRICE, PRICE],
            "focus": ["Ring Sample Labs."],
        },
        day=TUESDAY,
    )
    assert done.answers == answers and done.so_far == so_far
    assert (done.put, done.waiting) == (0, 0)


def test_a_box_never_grows_longer_than_it_may_be() -> None:
    """The website and the server refuse an answer over 4,000 letters, so a longer one could never
    be saved again. The line isn't lost: it waits."""
    long = "a" * (ANSWER_MAX - 10)
    so_far = SoFar(boxes={"wins": ai_wrote(long)})
    done = add_lines(
        {**NOTHING, "wins": long}, so_far, {"wins": ["Sam rang back.", "Yes."]}, day=TUESDAY
    )
    assert done.answers["wins"] == f"{long}\nYes."
    assert done.so_far.box("wins").waiting == ("Sam rang back.",)
    assert len(done.answers["wins"]) <= ANSWER_MAX
    assert untouched(done.answers["wins"], done.so_far.box("wins").put)


# --- The week's draft ----------------------------------------------------------------------------


def test_the_weeks_draft_takes_the_place_of_the_daily_lines() -> None:
    so_far = SoFar(
        boxes={"wins": ai_wrote(BOOKED, RANG), "help": ai_wrote(PRICE)}, added_on=FRIDAY, added=3
    )
    answers: dict[AnswerKey, str] = {"wins": f"{BOOKED}\n{RANG}", "help": PRICE, "focus": ""}
    drafted: dict[AnswerKey, list[str]] = {
        "wins": ["Northwind is booked and Sample Labs rang back."],
        "focus": ["Ring Sam."],
    }
    done = put_draft(answers, so_far, drafted, may_wait=True)
    assert done.answers == {
        "wins": "Northwind is booked and Sample Labs rang back.",
        "help": PRICE,  # the draft had nothing for it: the daily line stays
        "focus": "Ring Sam.",
    }
    assert done.so_far.box("wins") == ai_wrote("Northwind is booked and Sample Labs rang back.")
    assert done.so_far.box("help") == ai_wrote(PRICE)
    assert done.so_far.added_today(FRIDAY) == 0  # the lines it counted are gone


def test_the_weeks_draft_never_writes_over_the_person() -> None:
    so_far = SoFar(boxes={"wins": ai_wrote(BOOKED, waiting=(RANG,)), "help": ai_wrote(PRICE)})
    answers: dict[AnswerKey, str] = {"wins": "", "help": "My own words.", "focus": "Mine too."}
    drafted: dict[AnswerKey, list[str]] = {
        "wins": ["A good week."],
        "help": ["Ask Priya."],
        "focus": ["Mine too.", "Ring."],
    }
    done = put_draft(answers, so_far, drafted, may_wait=True)
    assert done.answers == answers  # the cleared box stays empty, and the typed ones stay
    assert done.so_far.box("wins").waiting == ("A good week.",)  # in place of Tuesday's line
    assert done.so_far.box("help").waiting == ("Ask Priya.",)
    assert done.so_far.box("focus").waiting == ("Ring.",)  # the other one is there already
    assert (done.put, done.waiting) == (0, 3)


def test_with_the_daily_fill_off_nothing_waits_beside_a_box() -> None:
    """Choice 29: with its switch off, Friday's draft works as it did before."""
    answers = {**NOTHING, "wins": "My own win."}
    done = put_draft(answers, SoFar(), {"wins": [BOOKED], "help": [PRICE]}, may_wait=False)
    assert done.answers == {"wins": "My own win.", "help": PRICE, "focus": ""}
    assert done.so_far.box("wins") == Box()
    assert done.waiting == 0


# --- The person's own save -----------------------------------------------------------------------


def test_a_waiting_line_stops_waiting_once_it_is_in_the_box() -> None:
    box = ai_wrote(BOOKED, waiting=(RANG, PRICE))
    added = edited("", box, f"My own words.\n{RANG}", based_on="")
    assert added.waiting == (PRICE,)
    assert added.put == BOOKED  # the box is the person's now: later lines wait
    assert not untouched(f"My own words.\n{RANG}", added.put)
    # A part of a longer line isn't the line
    assert edited("", box, f"Good: {RANG}", based_on="").waiting == (RANG, PRICE)


def test_a_line_ai_wrote_after_the_page_was_opened_is_never_lost() -> None:
    """At 5:00 pm the fill adds a line to the box Jo has open. Jo saves her own words over it: they
    stay, and the line waits beside the box."""
    box = ai_wrote(BOOKED, RANG)
    now = f"{BOOKED}\n{RANG}"
    saved = edited(now, box, f"{BOOKED} In person.", based_on=BOOKED)
    assert saved.waiting == (RANG,)
    # She had seen it, and took it out: it doesn't come back
    assert edited(now, box, f"{BOOKED} In person.", based_on=now).waiting == ()
    # A page that doesn't say what it showed (the one before this plan): nothing is guessed
    assert edited(now, box, "Mine.").waiting == ()
    # The box was hers already: AI wrote nothing in it that she could have missed
    assert edited("Hers.", box, "Hers, changed.", based_on="Old.").waiting == ()


# --- As a row keeps it ---------------------------------------------------------------------------


def test_what_a_row_keeps_reads_back_the_same() -> None:
    so_far = SoFar(
        boxes={"wins": ai_wrote(BOOKED, waiting=(RANG,)), "help": Box(), "focus": Box()},
        read=("call:1", "contour:2"),
        added_on=TUESDAY,
        added=2,
        prompt="weekly-fill-1",
    )
    saved = so_far.as_json()
    assert saved == {
        "boxes": {
            "wins": {"lines": [BOOKED], "put": BOOKED, "waiting": [RANG]},
            "help": {"lines": [], "put": None, "waiting": []},
            "focus": {"lines": [], "put": None, "waiting": []},
        },
        "read": ["call:1", "contour:2"],
        "added": {"day": "2027-01-05", "lines": 2},
        "prompt": "weekly-fill-1",
    }
    assert SoFar.of(saved) == so_far


@pytest.mark.parametrize("saved", [None, {}, {"boxes": None, "read": None, "added": None}])
def test_a_row_with_nothing_in_it_reads_as_nothing(saved: dict[str, object] | None) -> None:
    so_far = SoFar.of(saved)
    assert (so_far.ai_wrote, so_far.read, so_far.added_today(MONDAY)) == (False, (), 0)
    assert "added" not in so_far.as_json() and "prompt" not in so_far.as_json()


def test_a_report_drafted_before_the_boxes_were_kept_has_ais_words_from_its_draft() -> None:
    draft = [{"key": "wins", "lines": [BOOKED]}, {"key": "help", "lines": []}]
    so_far = SoFar.of({}, draft)
    assert so_far.box("wins") == ai_wrote(BOOKED)
    assert so_far.box("help") == Box()
    # Once the boxes are kept, they are the record, whatever the draft said
    assert SoFar.of(SoFar(boxes={"help": ai_wrote(PRICE)}).as_json(), draft).box("wins") == Box()


def test_a_note_is_kept_as_read_once() -> None:
    assert SoFar(read=("a", "b")).having_read(["b", "c", "c"]).read == ("a", "b", "c")


def test_the_answers_of_a_row_are_always_three() -> None:
    assert answers_of(None) == NOTHING
    saved = [{"key": "help", "text": PRICE}, {"key": "else", "text": "?"}, "no"]
    assert answers_of(saved) == {**NOTHING, "help": PRICE}
    assert answers_json({"help": PRICE}) == [
        {"key": "wins", "text": ""},
        {"key": "help", "text": PRICE},
        {"key": "focus", "text": ""},
    ]
