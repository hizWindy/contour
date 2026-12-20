"""The deal's two scores (PLAN-V40 T1-2, choices 1 to 4): pure code, no database.

Done when (PLAN-V40 T1-2): tests cover each stage's checklist, an item that can't be judged, each
engagement band, the 75 and 50 edges, and a `scores.yaml` with a mistake that stops the backend
starting. Also: the field ages and their limits, the lost points' words, and that nothing here
holds a name or a deal's own text. Made-up names only (Northwind, Jo Sample).
"""

from collections.abc import Callable, Iterator
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
import yaml
from pydantic import ValidationError

from apps.companies import app as companies_app
from apps.companies.deals import scores
from apps.companies.deals.checks import DealFacts, EngagementFacts, Reached, deal_facts
from apps.companies.deals.playbook import PLAYBOOK_FILE, load_playbook
from apps.companies.deals.scores import (
    SCORES_FILE,
    Score,
    admin_score,
    band_of,
    engagement_score,
    field_ages,
    load_scores,
    read_scores,
    score_deal,
    share,
)
from core.api.app import create_app
from core.hubspot.models import HubSpotDeal

TODAY = date(2026, 12, 21)
RULES = load_scores()
PLAYBOOK = load_playbook()
# The four items every stage's checklist has after its must-haves.
EXTRA = 4


def days_ago(days: int) -> date:
    return TODAY - timedelta(days=days)


# --- A deal with its whole checklist done ------------------------------------------------------

STANDARD: dict[str, dict[str, Any]] = {
    "amount": {"amount": Decimal("250000.00")},
    "close_date": {"close_date": TODAY + timedelta(days=60)},
    "next_step": {"has_next_step": True},
    "next_activity": {"next_activity": TODAY + timedelta(days=3)},
    "owner": {"owner_id": "11"},
}


def done(pipeline: str | None, stage: str | None, *, without: str | None = None) -> DealFacts:
    """A deal in this stage with every must-have filled and every other item done: the close date
    ahead, something booked, and the next step and the overview changed last week. `without`
    leaves one field empty."""
    filled: dict[str, Any] = {
        "pipeline": pipeline,
        "stage": stage,
        "custom": {"deal_overview": "Two floors, both to refit."},
    }
    for values in STANDARD.values():
        filled.update(values)
    for name in PLAYBOOK.fields:
        if name not in STANDARD:
            filled["custom"][name] = "Yes"
    filled["field_changed"] = dict.fromkeys(
        ("next_step", "deal_overview", "amount", "close_date"), days_ago(7)
    )
    if without in STANDARD:
        (key,) = STANDARD[without]
        filled[key] = False if key == "has_next_step" else None
    elif without is not None:
        filled["custom"].pop(without)
    return DealFacts(**filled)


def every_stage() -> list[tuple[str | None, str | None]]:
    data = yaml.safe_load(PLAYBOOK_FILE.read_text(encoding="utf-8"))
    listed: list[tuple[str | None, str | None]] = [
        (pipeline, stage) for pipeline, stages in data["pipelines"].items() for stage in stages
    ]
    return [*listed, ("Sales Pipeline", "A stage the playbook doesn't list"), (None, None)]


def lost(score: Score) -> list[tuple[str, str | None]]:
    return [(point.kind, point.field) for point in score.lost]


# --- The Admin score: each stage's checklist ---------------------------------------------------


@pytest.mark.parametrize(("pipeline", "stage"), every_stage())
def test_each_stages_checklist_is_its_must_haves_and_four_more_items(
    pipeline: str | None, stage: str | None
) -> None:
    must_have = PLAYBOOK.play(pipeline, stage).must_have
    whole = admin_score(done(pipeline, stage), today=TODAY)

    # The close date and the two ages count only when the deal has them, so a full deal has all.
    assert (whole.value, whole.band, whole.lost) == (100, "strong", ())
    assert (whole.got, whole.of) == (len(must_have) + EXTRA, len(must_have) + EXTRA)

    # Each must-have, left empty in turn, is one lost point by its own name.
    for name in must_have:
        score = admin_score(done(pipeline, stage, without=name), today=TODAY)
        assert ("missing", name) in lost(score), name
        assert score.value is not None and score.value < 100
        assert score.value == share(score.got, score.of)
        point = next(p for p in score.lost if p.field == name and p.kind == "missing")
        assert point.words == f"Missing: {PLAYBOOK.fields[name]}"
        assert (point.got, point.of, point.detail) == (0, 1, "empty")
        assert point.label[0].isupper()


def test_a_qualified_deal_has_ten_items_and_seven_done_is_admin_70() -> None:
    """The plan's own example (choice 1)."""
    assert len(PLAYBOOK.play("Sales Pipeline", "Qualified Deal").must_have) == 6
    facts = done("Sales Pipeline", "Qualified Deal").model_copy(
        update={
            "amount": None,  # a must-have, missing
            "next_activity": None,  # nothing booked ahead
            "field_changed": {"next_step": days_ago(70), "deal_overview": days_ago(7)},
        }
    )
    score = admin_score(facts, today=TODAY)

    assert (score.value, score.band, score.got, score.of) == (70, "fair", 7, 10)
    assert [point.words for point in score.lost] == [
        "Missing: amount",
        "Nothing booked ahead",
        "The next step hasn't changed for 2 months",
    ]
    assert [(point.label, point.detail) for point in score.lost] == [
        ("Amount", "empty"),
        ("Next activity", "none ahead"),
        ("Next step", "last changed 2 months ago"),
    ]


def test_each_of_the_four_items_is_lost_on_its_own() -> None:
    whole = done("Sales Pipeline", "Qualified Deal")

    def one(**changes: Any) -> Score:
        return admin_score(whole.model_copy(update=changes), today=TODAY)

    passed = one(close_date=days_ago(1))
    assert lost(passed) == [("close_date_passed", "close_date")]
    assert passed.lost[0].words == "The close date passed 1 day ago"
    assert (passed.got, passed.of, passed.value) == (9, 10, 90)
    assert one(close_date=TODAY).lost == ()  # today hasn't passed, as the check says

    assert lost(one(next_activity=None)) == [("nothing_booked", "next_activity")]
    assert lost(one(next_activity=days_ago(1))) == [("nothing_booked", "next_activity")]
    assert one(next_activity=TODAY).lost == ()  # today still counts as ahead

    ages = dict(whole.field_changed)
    stale_step = one(field_changed={**ages, "next_step": days_ago(31)})
    assert lost(stale_step) == [("not_updated", "next_step")]
    stale_overview = one(field_changed={**ages, "deal_overview": days_ago(91)})
    assert lost(stale_overview) == [("not_updated", "deal_overview")]
    assert stale_overview.lost[0].words == "The deal overview hasn't changed for 3 months"


# --- An item that can't be judged ----------------------------------------------------------------


def test_an_item_that_cant_be_judged_doesnt_count_either_way() -> None:
    whole = done("Sales Pipeline", "Qualified Deal")
    assert admin_score(whole, today=TODAY).of == 10

    # No age for the next step or the overview yet (the history wasn't read): 8 items, all done.
    no_ages = admin_score(whole.model_copy(update={"field_changed": {}}), today=TODAY)
    assert (no_ages.value, no_ages.got, no_ages.of, no_ages.lost) == (100, 8, 8, ())

    # One age known and old: 9 items, 8 done. The unknown one neither helps nor hurts.
    one_age = admin_score(
        whole.model_copy(update={"field_changed": {"next_step": days_ago(45)}}), today=TODAY
    )
    assert (one_age.got, one_age.of, one_age.value) == (8, 9, 89)
    assert lost(one_age) == [("not_updated", "next_step")]


def test_an_empty_field_is_missing_and_never_also_old() -> None:
    """An empty next step with an old age (it was cleared) loses one point, not two."""
    facts = done("Sales Pipeline", "Qualified Deal", without="next_step").model_copy(
        update={"field_changed": {"next_step": days_ago(200), "deal_overview": days_ago(7)}}
    )
    score = admin_score(facts, today=TODAY)

    assert lost(score) == [("missing", "next_step")]
    assert (score.got, score.of) == (8, 9)  # its age isn't judged
    (step, *_) = field_ages(facts, today=TODAY)
    assert (step.id, step.days, step.stale) == ("next_step", 200, False)


def test_no_close_date_is_judged_once_as_a_must_have_or_not_at_all() -> None:
    # Where the stage needs it, it is missing (once). The "not passed" item isn't judged.
    needed = admin_score(
        done("Sales Pipeline", "Qualified Deal", without="close_date"), today=TODAY
    )
    assert lost(needed) == [("missing", "close_date")]
    assert (needed.got, needed.of) == (8, 9)
    # Where the stage doesn't need it, it doesn't count at all.
    stage = "Unqualified Information Deal"
    assert "close_date" not in PLAYBOOK.play("Sales Pipeline", stage).must_have
    spare = admin_score(done("Sales Pipeline", stage, without="close_date"), today=TODAY)
    assert (spare.value, spare.lost) == (100, ())
    assert spare.of == admin_score(done("Sales Pipeline", stage), today=TODAY).of - 1


def test_a_bare_deal_still_gets_a_score_from_what_can_be_judged() -> None:
    """Nothing filled and nothing known: the must-haves and "something booked" are judged."""
    score = admin_score(DealFacts(), today=TODAY)
    assert lost(score) == [
        ("missing", "owner"),
        ("missing", "next_step"),
        ("nothing_booked", "next_activity"),
    ]
    assert (score.value, score.band, score.got, score.of) == (0, "weak", 0, 3)


# --- Field ages: not updated for a while ---------------------------------------------------------


def test_the_next_step_is_old_after_30_days_and_the_overview_after_90() -> None:
    assert RULES.admin.stale_after_days == {"next_step": 30, "deal_overview": 90}
    whole = done("Sales Pipeline", "Qualified Deal")

    def ages(**changed: date) -> dict[str, tuple[int | None, int | None, bool]]:
        facts = whole.model_copy(update={"field_changed": changed})
        return {
            age.id: (age.days, age.limit_days, age.stale) for age in field_ages(facts, today=TODAY)
        }

    on_the_edge = ages(next_step=days_ago(30), deal_overview=days_ago(90))
    assert on_the_edge["next_step"] == (30, 30, False)
    assert on_the_edge["deal_overview"] == (90, 90, False)
    past_it = ages(next_step=days_ago(31), deal_overview=days_ago(91))
    assert past_it["next_step"] == (31, 30, True)
    assert past_it["deal_overview"] == (91, 90, True)


def test_the_amount_and_the_close_date_have_an_age_but_no_limit() -> None:
    facts = done("Sales Pipeline", "Qualified Deal").model_copy(
        update={"field_changed": {"amount": days_ago(400), "close_date": days_ago(300)}}
    )
    found = {age.id: age for age in field_ages(facts, today=TODAY)}

    assert list(found) == ["next_step", "deal_overview", "amount", "close_date"]  # a fixed order
    assert (found["amount"].changed_on, found["amount"].days) == (days_ago(400), 400)
    assert (found["amount"].limit_days, found["amount"].stale) == (None, False)
    assert (found["close_date"].days, found["close_date"].stale) == (300, False)
    assert (found["next_step"].changed_on, found["next_step"].days) == (None, None)  # no age yet
    assert [age.label for age in found.values()] == [
        "Next step",
        "Deal overview",
        "Amount",
        "Close date",
    ]
    assert admin_score(facts, today=TODAY).value == 100  # an old amount costs nothing


def test_the_facts_read_the_field_ages_from_the_deal_as_melbourne_days() -> None:
    deal = HubSpotDeal(
        hubspot_deal_id="501",
        hubspot_company_id="101",
        name="Northwind - Fitout",
        next_step="Call Jo Sample about the second floor",
        field_changed_at={
            # 14:30 UTC on 11 Oct is 12 Oct in Melbourne.
            "next_step": datetime(2026, 10, 11, 14, 30, tzinfo=UTC).isoformat(),
            "amount": "not a time",
        },
    )
    facts = deal_facts(deal, company=None, contacts=None)
    assert facts.field_changed == {"next_step": date(2026, 10, 12)}
    assert facts.engagement is None
    said = repr(score_deal(facts, today=TODAY).model_dump())
    for words in ("Northwind", "Jo Sample", "second floor"):
        assert words not in said  # no name, and never the next step's text
    # A deal not saved yet has no ages at all.
    bare = HubSpotDeal(hubspot_deal_id="502", hubspot_company_id="101", name="Northwind")
    assert deal_facts(bare, company=None, contacts=None).field_changed == {}


# --- The Engagement score ------------------------------------------------------------------------


def talk(
    *, call: int | None = None, meetings: tuple[int, ...] = (), people: tuple[Any, ...] = ()
) -> EngagementFacts:
    """Engagement facts, each as days ago. `people` are days, or (days, role) for a senior one."""
    reached = [
        Reached(last=days_ago(item[0]), senior=item[1])
        if isinstance(item, tuple)
        else Reached(last=days_ago(item))
        for item in people
    ]
    return EngagementFacts(
        last_call=days_ago(call) if call is not None else None,
        meetings=tuple(days_ago(days) for days in sorted(meetings)),
        people=tuple(reached),
    )


def engaged(facts: EngagementFacts | None) -> Score:
    return engagement_score(facts, today=TODAY)


def parts(score: Score) -> dict[str, tuple[int, int]]:
    return {point.kind: (point.got, point.of) for point in score.lost}


def test_a_client_who_talks_to_us_gets_100_and_strong() -> None:
    score = engaged(talk(call=2, meetings=(5, 40), people=(2, (5, "the CFO"))))
    assert (score.value, score.band, score.got, score.of, score.lost) == (
        100,
        "strong",
        100,
        100,
        (),
    )


def test_the_plans_example_is_engagement_30_and_weak() -> None:
    """One person picked up 22 days ago, and nothing else (the plan's deal page)."""
    score = engaged(talk(call=22, people=(22,)))

    assert (score.value, score.band) == (30, "weak")
    assert [(p.label, p.detail, p.got, p.of) for p in score.lost] == [
        ("Last real contact", "22 days ago", 20, 40),
        ("Meetings, 90 days", "none", 0, 25),
        ("People reached", "1", 10, 20),
        ("A senior person", "none", 0, 15),
    ]
    assert [p.words for p in score.lost] == [
        "The last real contact was 22 days ago",
        "No meeting in 90 days",
        "Only one person reached in 90 days",
        "No senior person reached in 90 days",
    ]


@pytest.mark.parametrize(
    ("facts", "value", "band"),
    [
        # Strong: at 75 exactly (40 + 25 + 10), and above it.
        (talk(call=14, meetings=(20, 30), people=(14,)), 75, "strong"),
        (talk(call=1, meetings=(20, 30), people=(1, 20)), 85, "strong"),
        # Fair: at 50 exactly (40 + 10), and at 74's side of the edge (40 + 15 + 10 = 65).
        (talk(call=3, people=(3,)), 50, "fair"),
        (talk(meetings=(10,), people=(10,)), 65, "fair"),
        # Weak: just under 50 (20 + 15 + 10), and nothing at all.
        (talk(meetings=(20,), people=(20,)), 45, "weak"),
        (talk(), 0, "weak"),
    ],
)
def test_each_engagement_band_and_the_75_and_50_edges(
    facts: EngagementFacts, value: int, band: str
) -> None:
    score = engaged(facts)
    assert (score.value, score.band) == (value, band)
    assert score.value == 100 - sum(point.of - point.got for point in score.lost)


def test_the_bands_edges_are_75_and_50() -> None:
    assert (RULES.bands.strong_from, RULES.bands.fair_from) == (75, 50)
    assert [band_of(value) for value in (100, 75, 74, 50, 49, 0)] == [
        "strong",
        "strong",
        "fair",
        "fair",
        "weak",
        "weak",
    ]
    # The Admin score's bands are the same: 3 of 4 is 75, 1 of 2 is 50.
    assert (share(3, 4), band_of(share(3, 4))) == (75, "strong")
    assert (share(1, 2), band_of(share(1, 2))) == (50, "fair")
    assert (share(2, 3), share(1, 3), share(1, 8), share(0, 0)) == (67, 33, 13, 0)


def test_the_last_real_contact_is_a_connected_call_or_a_held_meeting_whichever_is_newer() -> None:
    def points(facts: EngagementFacts) -> tuple[int, int]:
        return parts(engaged(facts)).get("last_contact", (40, 40))

    assert points(talk(call=14)) == (40, 40)  # 14 days or less
    assert points(talk(call=15)) == (20, 40)  # 15 to 30 days
    assert points(talk(call=30)) == (20, 40)
    assert points(talk(call=31)) == (0, 40)  # older
    assert points(talk()) == (0, 40)  # never
    assert points(talk(call=60, meetings=(10,))) == (40, 40)  # the meeting is newer
    assert points(talk(call=10, meetings=(60,))) == (40, 40)  # the call is newer
    none = next(p for p in engaged(talk()).lost if p.kind == "last_contact")
    assert (none.detail, none.words) == (
        "none on record",
        "No connected call or held meeting on record",
    )


def test_meetings_people_and_a_senior_person_count_inside_90_days_only() -> None:
    def got(facts: EngagementFacts, kind: str, full: int) -> int:
        return parts(engaged(facts)).get(kind, (full, full))[0]

    assert [got(talk(meetings=held), "meetings", 25) for held in ((), (5,), (5, 6), (5, 6, 7))] == [
        0,
        15,
        25,
        25,
    ]
    assert got(talk(meetings=(90,)), "meetings", 25) == 15  # day 90 is still inside
    assert got(talk(meetings=(91,)), "meetings", 25) == 0  # day 91 isn't
    assert [got(talk(people=reached), "people", 20) for reached in ((), (5,), (5, 6))] == [
        0,
        10,
        20,
    ]
    assert got(talk(people=(90, 91)), "people", 20) == 10  # the second was reached too long ago
    assert got(talk(people=((5, "the CFO"),)), "senior", 15) == 15
    assert got(talk(people=(5,)), "senior", 15) == 0  # nobody senior
    assert got(talk(people=((91, "the CEO"), 5)), "senior", 15) == 0  # the senior one: too long ago
    one = next(p for p in engaged(talk(meetings=(5,))).lost if p.kind == "meetings")
    assert (one.detail, one.words) == ("1", "Only one meeting in 90 days")


def test_with_no_calls_and_no_meetings_copied_the_score_says_so_and_never_guesses() -> None:
    score = engaged(None)
    assert (score.value, score.band, score.lost) == (None, None, ())
    assert score.note == "Not known yet. Our HubSpot copy has no calls or meetings."
    both = score_deal(done("Sales Pipeline", "Qualified Deal"), today=TODAY)
    assert (both.admin.value, both.engagement.value) == (100, None)
    assert [age.id for age in both.stale] == ["next_step", "deal_overview", "amount", "close_date"]


# --- A scores.yaml with a mistake stops the backend starting -------------------------------------


def shipped() -> dict[str, Any]:
    data: dict[str, Any] = yaml.safe_load(SCORES_FILE.read_text(encoding="utf-8"))
    return data


def write(tmp_path: Path, data: dict[str, Any]) -> Path:
    path = tmp_path / "scores.yaml"
    path.write_text(yaml.safe_dump(data), encoding="utf-8")
    return path


def not_100(data: dict[str, Any]) -> None:
    data["engagement"]["senior"]["points"] = 20  # the parts now add up to 105


def bands_backwards(data: dict[str, Any]) -> None:
    data["bands"] = {"strong_from": 50, "fair_from": 75}


def steps_backwards(data: dict[str, Any]) -> None:
    data["engagement"]["meetings"]["steps"].reverse()


def days_backwards(data: dict[str, Any]) -> None:
    data["engagement"]["last_contact"]["steps"][1]["within_days"] = 7


def wrong_blank(data: dict[str, Any]) -> None:
    data["engagement"]["meetings"]["words_none"] = "No meeting with {name} in {days} days"


def unknown_field(data: dict[str, Any]) -> None:
    data["admin"]["stale_after_days"]["deal_name"] = 30


def no_limit_days(data: dict[str, Any]) -> None:
    data["admin"]["stale_after_days"]["next_step"] = 0


def no_connected_word(data: dict[str, Any]) -> None:
    data["engagement"]["connected_outcomes"] = []


def a_bare_yes(data: dict[str, Any]) -> None:
    data["engagement"]["connected_outcomes"] = [True]  # what YAML reads from an unquoted yes


def a_key_nobody_reads(data: dict[str, Any]) -> None:
    data["engagement"]["emails"] = {"points": 10}


def no_words(data: dict[str, Any]) -> None:
    data["admin"]["words"].pop("missing")


def further_than_the_meetings_copy(data: dict[str, Any]) -> None:
    data["engagement"]["days"] = 91  # our copy of HubSpot's meetings keeps 90 (T1-5, finding 10)


SPOILS = [
    not_100,
    bands_backwards,
    steps_backwards,
    days_backwards,
    wrong_blank,
    unknown_field,
    no_limit_days,
    no_connected_word,
    a_bare_yes,
    a_key_nobody_reads,
    no_words,
    further_than_the_meetings_copy,
]


def test_a_part_whose_table_isnt_copied_leaves_both_sides_of_the_share() -> None:
    """PLAN-V40 T1-5, finding 2: with calls copied and meetings not, "no meeting" cost every
    deal 25 points. The meetings part is now left out: the score is a share of the 75 points
    that can be judged, and its note says so."""
    busy = talk(call=2, people=((2, "the CFO"), 9))  # a call 2 days ago, two people, one senior
    whole = engaged(busy)
    assert (whole.value, whole.got, whole.of, whole.note) == (75, 75, 100, None)
    assert [lost.kind for lost in whole.lost] == ["meetings"]

    calls_only = engaged(busy.model_copy(update={"meetings_known": False}))
    assert (calls_only.value, calls_only.band) == (100, "strong")
    assert (calls_only.got, calls_only.of, calls_only.lost) == (75, 75, ())
    assert calls_only.note == (
        "Our HubSpot copy has no meetings yet, so this score leaves meetings out."
    )

    # A weaker deal: 20 + 10 + 0 of the 75 points that can be judged is 40.
    weak = engaged(talk(call=22, people=(22,)).model_copy(update={"meetings_known": False}))
    assert (weak.value, weak.band, weak.got, weak.of) == (40, "weak", 30, 75)
    assert [lost.kind for lost in weak.lost] == ["last_contact", "people", "senior"]

    # Meetings copied and calls not: every part is judged, from the meetings alone.
    meetings_only = engaged(
        talk(meetings=(5, 20), people=(5,)).model_copy(update={"calls_known": False})
    )
    assert (meetings_only.got, meetings_only.of) == (40 + 25 + 10, 100)
    assert meetings_only.note == (
        "Our HubSpot copy has no calls yet, so this score counts meetings only."
    )


@pytest.mark.parametrize("spoil", SPOILS)
def test_a_wrong_scores_file_is_refused(
    spoil: Callable[[dict[str, Any]], None], tmp_path: Path
) -> None:
    data = shipped()
    spoil(data)
    with pytest.raises(ValidationError):
        read_scores(write(tmp_path, data))


@pytest.fixture
def fresh_scores() -> Iterator[None]:
    """The file is read once and kept. This test reads it again, and leaves none of its own."""
    load_scores.cache_clear()
    yield
    load_scores.cache_clear()


@pytest.mark.usefixtures("fresh_scores")
def test_a_scores_file_with_a_mistake_stops_the_backend_from_starting(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    data = shipped()
    not_100(data)
    monkeypatch.setattr(scores, "SCORES_FILE", write(tmp_path, data))

    with pytest.raises(ValueError, match="add up to 105 points, and must add up to 100"):
        companies_app.check_rules()
    with pytest.raises(ValueError, match="must add up to 100"):
        create_app()  # the core runs each project's check before it builds the app


def test_the_engagement_look_back_stays_inside_our_copy_of_meetings(tmp_path: Path) -> None:
    """PLAN-V40 T1-5, finding 10: the file allowed 730 days while the meetings copy keeps 90.
    A longer look-back is refused in plain words; a shorter one is fine."""
    data = shipped()
    further_than_the_meetings_copy(data)
    with pytest.raises(ValidationError, match="keeps only the last 90 days"):
        read_scores(write(tmp_path, data))
    data["engagement"]["days"] = 60
    assert read_scores(write(tmp_path, data)).engagement.days == 60


def test_the_shipped_scores_load_and_the_start_up_check_reads_them() -> None:
    companies_app.check_rules()
    assert read_scores(SCORES_FILE) == RULES
    assert RULES.engagement.days == 90
    assert RULES.engagement.connected_outcomes == ("connected",)
    assert "no_show" in RULES.engagement.not_held_outcomes
    assert RULES.engagement.most == 100
