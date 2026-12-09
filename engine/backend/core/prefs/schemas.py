"""What the Settings page reads and writes.

`SettingsOut` lists every setting the page shows: the ones a person can change, and the
env-only ones (the HubSpot approval switch, the hard ceilings) as read-only rows. A value is a
plain JSON value, and its JSON type follows the setting's `type`, always:
- `int`: a JSON number, like 20.
- `decimal` (money and shares): ALWAYS a string, like "2.50" or "0.40". Never a number, so no
  cent is lost on the way. The website turns it into a number only to show it.
- `bool`: true or false. `choice` and `choice_or_null`: a string, or null for "use the default".
- `text` (PLAN-V30, like the BD team's name): a string on one line, or null.
- `emails` (PLAN-V37 choice 21, who gets the run email): a list of email addresses, each in lower
  case and once, `max` of them at most (20). An empty list is allowed: then no one gets it.
`min`, `max`, `default` and `value` follow the same rule. A setting with `nullable` true may also
be null: blank, like a dashboard target nobody set (PLAN-V30 choice 5). A change (`SettingsPatch`)
is sent the same way (null, or an empty string, makes it blank), and its errors come back as
`body.values.<key>`.
"""

from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from core.api.models import OutModel, optional_in_types

SettingType = Literal["int", "decimal", "bool", "choice", "choice_or_null", "text", "emails"]
# An int is a number, a decimal is a string, a bool is true or false, a choice is a string or null,
# a text is a string, and emails are a list of strings. Money and shares (like 0.40) are "decimal",
# so they are always strings.
type SettingValue = int | float | str | bool | list[str] | None


class SettingField(OutModel):
    """One row on the Settings page."""

    # `nullable` came with PLAN-V30: the website's test data from before it still type-checks.
    model_config = ConfigDict(json_schema_extra=optional_in_types("nullable"))

    key: str = Field(examples=["run_cap_usd"])
    label: str = Field(examples=["Cap for one run (US$)"])
    description: str = Field(description="What it does, in plain words")
    type: SettingType = Field(
        description=(
            "int: `value` is a JSON number. decimal (money and shares): `value` is ALWAYS a "
            'string like "2.50", never a number. bool: true or false. choice and '
            "choice_or_null: a string from `choices`, or null for the default. text: a string "
            "on one line. emails: a list of email addresses, each in lower case and once, `max` "
            "of them at most; an empty list is allowed. Any of them may be null when `nullable` "
            "is true."
        )
    )
    nullable: bool = Field(
        False,
        description=(
            "True when the setting may be blank (null), like a dashboard target nobody set: "
            "send null or an empty string to make it blank. Then `value` may be null"
        ),
    )
    min: SettingValue = Field(
        None,
        description="The lowest allowed value, for numbers (a string for a decimal)",
    )
    max: SettingValue = Field(
        None,
        description=(
            "The highest allowed value, for numbers (a string for a decimal). For text: the most "
            "characters. For emails: the most addresses"
        ),
    )
    choices: list[str] | None = Field(None, description="The allowed values, for choices")
    default: SettingValue = Field(
        description="The value used when nothing is overridden (a string for a decimal)"
    )
    value: SettingValue = Field(
        description="The value in use now (a string for a decimal, a number for an int)"
    )
    overridden: bool = Field(description="True when a person changed it from the default")
    editable: bool = Field(description="False for env-only settings, which show as read-only")


class SettingsOut(BaseModel):
    fields: list[SettingField]
    daily_left_usd: Decimal = Field(
        description="What is left of today's limit across every run and request"
    )


class SettingsPatch(BaseModel):
    """Changes some settings. Settings that are not listed stay as they are."""

    model_config = ConfigDict(extra="forbid")  # a typo next to `values` is a 422, not ignored

    values: dict[str, SettingValue] = Field(
        min_length=1,
        max_length=50,
        description=(
            "Setting key to new value. Send a decimal (money or a share) as a string like "
            '"15.00", an int as a number and emails as a list of addresses. A bad value comes '
            "back as a 422 whose error field is body.values.<key>."
        ),
        examples=[
            {
                "run_cap_usd": "15.00",
                "run_max_companies": 10,
                "lead_finder_notify_emails": ["jo.sample@contourinteriors.com.au"],
            }
        ],
    )


class RunEmailTestOut(OutModel):
    """A test of the run email went (PLAN-V37 T4-1, choice 23)."""

    sent_to: int = Field(examples=[3], description="How many addresses the test went to")
    logged_only: bool = Field(
        description=(
            "True when this server writes emails to its log instead of sending them (the "
            "laptop): then nothing left it"
        )
    )
