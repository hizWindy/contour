"""Each deal stage's must-have fields and good next steps (PLAN-V29 T5-2, choice 32), and what's
missing on a deal. Pure code: no AI, no database and no HubSpot call.

- **The playbook** is data, in `playbook.yaml`: a first draft from Contour's stage labels, TBC
  with Levi, who will send each stage's best-practice scenarios (L9). The backend checks the file
  when it starts (`load_playbook`, through the project's `check_rules`): a must-have it can't
  check, a field that isn't one of ours, or a stage listed twice stops the start.
- **A deal's stage** is found by its pipeline's and its stage's labels, compared without case,
  spaces or dashes (`label_key`). A stage the playbook doesn't list gets its `default`, and says
  so (`StagePlay.listed`).
- **What's missing** is each must-have the deal has empty in our copy, in the playbook's order.
  A yes/no field answered "No" isn't missing: it is answered, and the checks judge it.

The deal review (T5-3) gets the stage's playbook too.
"""

import re
from collections.abc import Mapping, Sequence
from functools import lru_cache
from pathlib import Path
from typing import Final, Self

import yaml
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from apps.companies.deals.checks import DealFacts
from core.hubspot.mapping import FieldMap, load_field_map

PLAYBOOK_FILE: Final = Path(__file__).with_name("playbook.yaml")
# Our own deal columns a must-have may name. The rest are Contour's own deal fields, by our names
# in the HubSpot field map (deal_custom).
STANDARD_FIELDS: Final = ("amount", "close_date", "next_step", "next_activity", "owner")
MOST_NEXT_STEPS: Final = 5


def label_key(label: str | None) -> str:
    """A pipeline's or a stage's label as the playbook compares it: lower case, with only letters,
    digits, < > and %, and single spaces. "Proposal Submitted - <50%" reads as "proposal
    submitted <50%"."""
    return " ".join(re.sub(r"[^\w<>%]+", " ", (label or "").casefold()).split())


class _Stage(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    must_have: tuple[str, ...] = ()
    next_steps: tuple[str, ...] = Field(min_length=1, max_length=MOST_NEXT_STEPS)

    @field_validator("must_have")
    @classmethod
    def _once(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        twice = sorted({item for item in value if value.count(item) > 1})
        if twice:
            raise ValueError(f"{twice[0]} is a must-have twice")
        return value

    @field_validator("next_steps")
    @classmethod
    def _steps(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        steps = tuple(" ".join(step.split()) for step in value)
        if any(not step or len(step) > 160 for step in steps):
            raise ValueError("a next step is empty or longer than 160 characters")
        return steps


class _PlaybookFile(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    fields: dict[str, str] = Field(min_length=1)  # our field name -> the words on screen
    default: _Stage
    pipelines: dict[str, dict[str, _Stage]] = Field(min_length=1)

    @model_validator(mode="after")
    def _consistent(self) -> Self:
        for label in self.fields.values():
            if not label.strip() or len(label) > 60:
                raise ValueError("a field's words are empty or longer than 60 characters")
        pipelines = [label_key(name) for name in self.pipelines]
        if len(set(pipelines)) != len(pipelines):
            raise ValueError("two pipelines have the same label")
        stages: list[tuple[str, _Stage]] = [("default", self.default)]
        for pipeline, listed in self.pipelines.items():
            keys = [label_key(stage) for stage in listed]
            twice = sorted({key for key in keys if keys.count(key) > 1})
            if twice or "" in keys:
                raise ValueError(f"{pipeline} lists a stage twice, or one with no label")
            stages += [(f"{pipeline}: {stage}", play) for stage, play in listed.items()]
        for where, play in stages:
            unknown = [name for name in play.must_have if name not in self.fields]
            if unknown:
                raise ValueError(f"{where} needs {unknown[0]!r}, which `fields` doesn't list")
        return self


class StagePlay(BaseModel):
    """One stage's part of the playbook: its must-haves (our field names) and its next steps.
    `listed` is False when the playbook doesn't list the stage and its default applies."""

    model_config = ConfigDict(frozen=True)

    pipeline: str | None
    stage: str | None
    listed: bool
    must_have: tuple[str, ...]
    next_steps: tuple[str, ...]


class MissingField(BaseModel):
    """A must-have the deal has empty: our field name, and the words on screen."""

    model_config = ConfigDict(frozen=True)

    id: str
    label: str


class Playbook:
    """playbook.yaml, checked, with its stages found by their labels."""

    def __init__(self, data: _PlaybookFile) -> None:
        self.fields: Mapping[str, str] = dict(data.fields)
        self._default = data.default
        self._stages: dict[tuple[str, str], tuple[str, str, _Stage]] = {
            (label_key(pipeline), label_key(stage)): (pipeline, stage, play)
            for pipeline, listed in data.pipelines.items()
            for stage, play in listed.items()
        }

    def play(self, pipeline: str | None, stage: str | None) -> StagePlay:
        """The stage's part of the playbook, or the default for a stage it doesn't list."""
        found = self._stages.get((label_key(pipeline), label_key(stage)))
        if found is None:
            return StagePlay(
                pipeline=pipeline,
                stage=stage,
                listed=False,
                must_have=self._default.must_have,
                next_steps=self._default.next_steps,
            )
        pipeline_label, stage_label, play = found
        return StagePlay(
            pipeline=pipeline_label,
            stage=stage_label,
            listed=True,
            must_have=play.must_have,
            next_steps=play.next_steps,
        )

    def missing(self, facts: DealFacts, play: StagePlay) -> list[MissingField]:
        """The stage's must-haves the deal has empty, in the playbook's order."""
        return [
            MissingField(id=name, label=self.fields[name])
            for name in play.must_have
            if not filled(facts, name)
        ]


def filled(facts: DealFacts, name: str) -> bool:
    """Whether the deal has this field filled in our copy: one of our columns, or one of
    Contour's own fields (any answer counts, a "No" too)."""
    standard = {
        "amount": facts.amount is not None,
        "close_date": facts.close_date is not None,
        "next_step": facts.has_next_step,
        "next_activity": facts.next_activity is not None,
        "owner": facts.owner_id is not None,
    }
    if name in standard:
        return standard[name]
    return bool((facts.custom.get(name) or "").strip())


def missing_words(missing: Sequence[MissingField]) -> str | None:
    """What a person reads, like "Missing: amount, close date". None when nothing is missing."""
    return f"Missing: {', '.join(field.label for field in missing)}" if missing else None


def read_playbook(path: Path, field_map: FieldMap) -> Playbook:
    """Reads and checks a playbook. Raises ValueError (Pydantic's, or naming the field) when it is
    wrong, or names a field that is neither one of our deal columns nor one of Contour's own deal
    fields in the HubSpot field map."""
    data = _PlaybookFile.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))
    ours = set(STANDARD_FIELDS) | set(field_map.deal_custom)
    for name in data.fields:
        if name not in ours:
            raise ValueError(
                f"The playbook names the field {name!r}, which is neither one of our deal "
                "columns nor one of Contour's own deal fields in the HubSpot field map."
            )
    return Playbook(data)


@lru_cache
def load_playbook() -> Playbook:
    """The playbook in use, read once and checked. Restart the backend after editing it."""
    return read_playbook(PLAYBOOK_FILE, load_field_map())


def stage_play(pipeline: str | None, stage: str | None) -> StagePlay:
    return load_playbook().play(pipeline, stage)
