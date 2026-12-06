"""The newsletters' outlets file (`outlets.yaml`, PLAN-V34 T3-2, choice 21), checked as it is read.

A wrong file is refused with a clear message, as a wrong rules file is: an address that isn't
https, an outlet switched on before its RSS address and terms page are known, or two outlets with
the same id. A test reads the file in the repo, so a wrong one can't be committed (the commit hook
runs it).

YAML 1.1 reads a bare `on:` as the word true, so `on: false` arrives as `{True: False}`. The
reader puts the key back to `on` before the check.
"""

from functools import cache
from pathlib import Path
from typing import Any, Literal, Self
from urllib.parse import urlsplit

import yaml
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

OUTLETS_FILE = Path(__file__).with_name("outlets.yaml")
OutletKind = Literal["national", "city", "growth", "trade", "property"]
ADDRESS_MAX = 500
COVERS_MAX = 80  # what an outlet covers: a city or an industry


def is_https(address: str) -> bool:
    """An https address with a host, and nothing that could hide another address in it."""
    parts = urlsplit(address)
    return (
        parts.scheme == "https"
        and bool(parts.hostname)
        and parts.username is None
        and parts.password is None
        and not any(character.isspace() for character in address)
    )


class Outlet(BaseModel):
    """One newsletter: what it is, where its RSS file is, and whether we read it."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    # At most 30 characters, so "outlet:sign" fits a record's `ref` (64, `find.py`)
    id: str = Field(pattern=r"^[a-z][a-z0-9_]{1,29}$", description="Our own short name")
    name: str = Field(min_length=1, max_length=80, description="As the outlet writes it")
    kind: OutletKind
    covers: str | None = Field(
        None,
        min_length=1,
        max_length=COVERS_MAX,
        description="The city or industry. None: Australia",
    )
    rss: str | None = Field(None, max_length=ADDRESS_MAX, description="https only. None: TBC")
    terms: str | None = Field(None, max_length=ADDRESS_MAX, description="Its terms of use page")
    on: bool = False

    @field_validator("rss")
    @classmethod
    def _rss_is_https(cls, value: str | None) -> str | None:
        if value is not None and not is_https(value):
            raise ValueError("rss must be an https address")
        return value

    @field_validator("terms")
    @classmethod
    def _terms_is_a_web_page(cls, value: str | None) -> str | None:
        if value is not None and not (is_https(value) or value.startswith("http://")):
            raise ValueError("terms must be a web address")
        return value

    @model_validator(mode="after")
    def _ready_before_it_is_on(self) -> Self:
        if self.on and (self.rss is None or self.terms is None):
            raise ValueError(f"{self.id} is on, so it needs its rss address and its terms page")
        if self.kind in ("city", "trade") and self.covers is None:
            raise ValueError(f"{self.id} is a {self.kind} outlet, so it needs what it covers")
        return self


class OutletsFile(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    outlets: list[Outlet]

    @model_validator(mode="after")
    def _each_once(self) -> Self:
        for label, values in (
            ("id", [outlet.id for outlet in self.outlets]),
            ("name", [outlet.name.casefold() for outlet in self.outlets]),
            ("rss", [outlet.rss for outlet in self.outlets if outlet.rss is not None]),
        ):
            twice = sorted({value for value in values if values.count(value) > 1})
            if twice:
                raise ValueError(f"two outlets have the same {label}: {', '.join(twice)}")
        return self

    @property
    def on(self) -> list[Outlet]:
        """The outlets that are switched on, in the file's order."""
        return [outlet for outlet in self.outlets if outlet.on]


def _on_key(outlet: Any) -> Any:
    """`on:` as YAML 1.1 reads it (the key True) becomes the key "on" again."""
    if isinstance(outlet, dict) and True in outlet:
        if "on" in outlet:
            raise ValueError("an outlet says on twice")
        outlet = {("on" if key is True else key): value for key, value in outlet.items()}
    return outlet


def read_outlets(path: Path = OUTLETS_FILE) -> OutletsFile:
    found = yaml.safe_load(path.read_text(encoding="utf-8"))
    if isinstance(found, dict) and isinstance(found.get("outlets"), list):
        found = {**found, "outlets": [_on_key(outlet) for outlet in found["outlets"]]}
    return OutletsFile.model_validate(found)


@cache
def newsletter_outlets() -> OutletsFile:
    """The outlets file in the repo, read once."""
    return read_outlets()
