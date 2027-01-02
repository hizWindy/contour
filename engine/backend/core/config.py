"""The one settings object. It reads engine/.env. Nothing else reads environment variables.

Two kinds of setting:
- **Env-only:** the HubSpot approval switches, the hard ceilings, the daily cap, the database
  pool, the allowed web origins, the API address, the sign-in settings (on or off, the session
  times), the Signal Hire key and every HubSpot setting (the key, the version, the write switch,
  the pace and the sync times), for Property Daily and Arealytics (PLAN-V16) their logins,
  whether their facts may go to Claude, and the pause between pages, for call notes and the
  pre-meeting form (PLAN-V17) the call notes' shared model, the caps and the limits, the switch
  that writes a pre-read on the meeting itself, and the internal email domains, for the mic
  (PLAN-V18) the OK for the browser's own speech service, and for live voice (PLAN-V28) the Gemini
  key, the server switch, the OK for names, the service, the month's ceiling and the talks'
  limits. They change only in engine/.env, then a restart. The website can't change them.
- **Editable:** caps, concurrency, models and thresholds (the keys in EDITABLE_KEYS), and each
  AI task's own model, effort, Think first and output limit (PLAN-V31 choice 11, Admin's AI
  tasks; the pre-read's model has been editable since then), and who gets the run email (PLAN-V37
  choice 20, a list of emails that starts from .env). The `core.prefs` package stores
  overrides in the database, checks each against its min and max here, and then clamps the result
  to the ceilings with `clamp_to_ceilings`.
"""

import ipaddress
import json
import re
from datetime import date
from decimal import ROUND_DOWN, Decimal
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Any, Final, Literal, get_args
from urllib.parse import quote, urlsplit

from annotated_types import Ge, Le
from psycopg.conninfo import make_conninfo
from pydantic import Field, SecretStr, StrictBool, ValidationError, field_validator, model_validator
from pydantic_core import InitErrorDetails, PydanticCustomError
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
ENGINE_DIR = BACKEND_DIR.parent
# The demo site's own code (PLAN-V39 choice 6): its runner, its start-up checks and its wiring of
# the fakes. Live's image leaves the folder out (`.dockerignore`), as it leaves `tests/` out.
DEMO_DIR = BACKEND_DIR / "demo"

CONNECT_TIMEOUT_SECONDS = 5
LOOPBACK_HOSTS = ("localhost", "127.0.0.1", "::1")  # for the web origins in cors_origins
API_HOSTS = ("localhost", "127.0.0.1")  # for api_host: the host check in core/api accepts these
# Headers a visitor can write themselves, so none of them can say who the visitor is.
FORGEABLE_ADDRESS_HEADERS = frozenset(
    {"x-forwarded-for", "forwarded", "x-real-ip", "host", "cookie", "authorization", "user-agent"}
)
# Schemas that belong to something else. The run checkpoints may not live in any of them.
RESERVED_SCHEMAS = frozenset({"public", "core", "lead_finder", "information_schema"})
_DOMAIN_LABEL = r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?"
PLAIN_DOMAIN = re.compile(rf"{_DOMAIN_LABEL}(?:\.{_DOMAIN_LABEL})+")  # like contourinteriors.com.au

# A 24-hour time of day like 08:30 (PLAN-V35: Calendar's working hours)
CLOCK_PATTERN: Final = r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$"
# Microsoft's ids (PLAN-V35 choice 39). The tenant goes into the sign-in address, so it is a GUID
# or a domain name and nothing else. The key that locks saved calendar sign-ins is long enough
# that nobody can guess it.
MS_GUID = re.compile(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")
MS_TENANT = re.compile(rf"{MS_GUID.pattern}|{_DOMAIN_LABEL}(?:\.{_DOMAIN_LABEL})+")
CALENDAR_KEY_MIN: Final = 32


def clock_minutes(clock: str) -> int:
    """Minutes after midnight of a time like 08:30."""
    hours, minutes = clock.split(":")
    return int(hours) * 60 + int(minutes)


ClaudeModel = Literal["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]
ClaudeEffort = Literal["low", "medium", "high", "xhigh", "max"]
# The mic's voice to text tool (PLAN-V18): a free model on the device (PLAN-V24), the
# browser's own speech service, or no mic.
VoiceTool = Literal["browser_model", "browser_service", "typing"]
CardExportFormat = Literal["xero", "myob"]  # PLAN-V35 choice 24
# The Strategy meeting's day and how often (PLAN-V38 choice 6), as its Meeting settings offer them.
MeetingDay = Literal["monday", "tuesday", "wednesday", "thursday", "friday"]
MeetingEvery = Literal["weekly", "every_two_weeks"]
# A day like 2026-12-15 (PLAN-V38: the week two-weekly meetings count from)
DAY_PATTERN: Final = r"^[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])$"
# A HubSpot deal field's internal name, like hs_next_step (PLAN-V38 choice 5, the field map)
HUBSPOT_FIELD_PATTERN: Final = r"^[a-z][a-z0-9_]{0,99}$"
# The deal fields the field map never names: Contour HQ never moves a deal (PLAN-V38 choice 12).
NEVER_MAPPED: Final = frozenset({"dealstage", "pipeline"})
# HubSpot's own deal fields, which Contour HQ's copy reads already (`core/hubspot/fields.yaml`,
# `deals:`): the name, the owner, the amount, the close date and the rest. The field map never
# names one either, or saving one of the tab's fields would write over it. A test keeps this
# list and fields.yaml the same.
DEAL_OWN_FIELDS: Final = frozenset(
    {
        "dealname",
        "dealstage",
        "pipeline",
        "amount",
        "closedate",
        "hubspot_owner_id",
        "createdate",
        "notes_last_contacted",
        "hs_next_step",
        "hs_lastmodifieddate",
        "hs_v2_date_entered_current_stage",
        "notes_last_updated",
        "notes_next_activity_date",
        "num_associated_contacts",
    }
)
MODEL_CHOICES: Final[tuple[str, ...]] = get_args(ClaudeModel)
EFFORT_CHOICES: Final[tuple[str, ...]] = get_args(ClaudeEffort)
# An AI task's own output limit (PLAN-V31 choice 11): blank follows the effort, else 1,000 up to
# the most Claude writes in one answer (core/claude/client.py MAX_OUTPUT_TOKENS).
TASK_LIMIT_MIN: Final = 1_000
TASK_LIMIT_MAX: Final = 128_000

# The Strategy meeting's own settings (PLAN-V38 choice 6): the only ones its Meeting settings
# change, for a person with the Run tick. The day, the time (Melbourne), how often and the week
# two-weekly meetings count from, the reminder the day before, and who also gets the minutes.
MEETING_SETTINGS: Final[tuple[str, ...]] = (
    "strategy_meeting_day",
    "strategy_meeting_time",
    "strategy_meeting_every",
    "strategy_meeting_count_from",
    "strategy_meeting_remind",
    "strategy_meeting_minutes_to",
)
# The field map (PLAN-V38 choice 5): each of the tab's fields and its setting, which names a
# HubSpot deal field, or is blank to keep the field in Contour HQ. Description and location are
# read only: blank, they show nothing.
STRATEGY_FIELDS: Final[dict[str, str]] = {
    "status": "strategy_meeting_field_status",
    "next_action": "strategy_meeting_field_next_action",
    "cr_rep": "strategy_meeting_field_cr_rep",
    "group": "strategy_meeting_field_group",
    "focus": "strategy_meeting_field_focus",
    "rating": "strategy_meeting_field_rating",
    "strategy_date": "strategy_meeting_field_strategy_date",
    "list": "strategy_meeting_field_list",  # the deal's "Strategy meeting" field (choice 8)
    "description": "strategy_meeting_field_description",
    "location": "strategy_meeting_field_location",
}
# Shown from HubSpot only, and never written (PLAN-V38 choice 5).
STRATEGY_READ_ONLY: Final = frozenset({"description", "location"})
# The deal's "Strategy meeting" field (choice 8): Key projects doesn't follow it yet (TBC: whether
# HubSpot has it), so Admin can't set it, and nothing reads it.
STRATEGY_LIST_SETTING: Final = STRATEGY_FIELDS["list"]
# The Strategy meeting's ten AI tasks (PLAN-V38 choice 43), by key: each has the settings
# ai_<key>_enabled, ai_<key>_cap_usd, model_<key>, effort_<key>, think_first_<key> and
# max_tokens_<key>.
STRATEGY_AI_TASKS: Final[tuple[str, ...]] = (
    "strategy_drafts",
    "strategy_question",
    "strategy_notes",
    "strategy_win_plan",
    "strategy_honest",
    "strategy_news",
    "strategy_list_check",
    "strategy_handover",
    "strategy_head_start",
    "strategy_total",
)
# The seven AI helpers of a rep's own week (PLAN-V41 choice 29), by key: Calendar's summary of the
# week, what we promised, the thank-you email, Plan my day, the weekly report that fills itself in,
# the team's summary, and call tips. Each has the same six settings as the ten above.
REP_AI_TASKS: Final[tuple[str, ...]] = (
    "week_summary",
    "promises",
    "thank_you",
    "day_plan",
    "weekly_fill",
    "team_summary",
    "call_tips",
)

# The settings a person can change through the website (core.prefs). Each has a min and a
# max (field_bounds), and the max is at or below its ceiling. Everything else is env-only.
EDITABLE_KEYS: Final[list[str]] = [
    "company_cap_usd",
    "company_max_searches",
    "searches_per_request",
    "fetches_per_request",
    "request_reserve_usd",
    "run_cap_usd",
    "run_max_companies",
    "scheduled_run_cap_usd",
    "lead_finder_round_cap_usd",
    "daily_cap_usd",
    "lead_finder_goal_good_leads",
    "slice_reserve_usd",
    "slice_max_searches",
    "discovery_share",
    "run_company_concurrency",
    "run_discover_concurrency",
    "max_concurrent_runs",
    "claude_model",
    "model_discover",
    "model_search",
    "model_extract",
    # Why now on the lead card (PLAN-V12 C2)
    "why_now_enabled",
    "model_why",
    "claude_effort",
    # The effort of the Lead Finder's two steps (PLAN-V21 T1-1)
    "claude_effort_discover",
    "claude_effort_research",
    # Claude's three lanes (PLAN-V26 T1-1)
    "claude_people_concurrency",
    "claude_runs_concurrency",
    "claude_jobs_concurrency",
    # How many companies a run tries to research, and its sweeps (PLAN-V21 T1-4)
    "target_companies_default",
    "discovery_max_sweeps",
    "memory_fresh_days",
    # New leads only (PLAN-V27 choices 3 and 8)
    "hubspot_quiet_months",
    "tool_feeds_find_companies",
    "lease_list_finds_companies",  # PLAN-V34 choice 20: the lease list's own switch
    # The newsletters (PLAN-V34 choice 23): their growth companies come into runs, and what
    # Claude's read of their headlines may cost in a day
    "newsletters_find_companies",
    "newsletters_cap_usd",
    # Quick Deep Research, a test (PLAN-V27 Part 5)
    "assistant_research_style",
    "model_deep",
    # Research (PLAN-V29 choice 19): how long a report opens at once
    "research_reuse_days",
    # My accounts' monthly scan (PLAN-V29 choices 25, 26 and 28)
    "account_scan_cap_usd",
    "account_picks_per_owner",
    "account_news_per_owner",
    # Core Signal's monthly tracking: its share of the month's credits (PLAN-V30 T2-3)
    "coresignal_tracking_share",
    "match_fuzzy_min",
    "match_profile_min",
    # Who gets the run email (PLAN-V37 choice 20): a list of emails (the `emails` kind). The
    # server's list (LEAD_FINDER_NOTIFY_EMAILS) is where it starts, and what Reset goes back to.
    "lead_finder_notify_emails",
    # Call prep (PLAN-V10 D3, D5)
    "prep_enabled",
    "prep_cap_usd",
    "prep_max_searches",
    "prep_reuse_days",
    "model_prep",
    "search_ahead_cap_usd",
    # Deal reviews on the Deals tab (PLAN-V29 T5-3)
    "deal_review_enabled",
    "deal_review_cap_usd",
    "deal_review_reuse_days",
    # Deal reviews made each morning (PLAN-V31 T1-4)
    "deal_reviews_ahead_cap_usd",
    "deal_reviews_ahead_at_once",
    # Property Daily (PLAN-V16)
    "property_daily_enabled",
    "source_pages_per_day",
    "source_pages_per_run",
    "property_lookup_days",
    # Call notes and the pre-meeting form (PLAN-V17)
    "call_notes_enabled",
    "call_notes_ai_enabled",
    "meeting_forms_enabled",
    "voice_tool",  # PLAN-V18
    # The Assistant's Today (PLAN-V22 T1-3)
    "today_quiet_days",
    # Try again, in Call logs (PLAN-V41 choice 31): no AI
    "try_again_days",
    "try_again_most",
    "try_again_gap_hours",
    # The mic's hint list (PLAN-V23 T1-1)
    "name_hints_max",
    # An FYI task for the company's owner when someone else's call reaches HubSpot (PLAN-V23 T2-2)
    "notify_owner_calls",
    # Live voice's monthly limit (PLAN-V28 choice 18)
    "live_voice_month_cap_usd",
    # The Dashboards' targets (PLAN-V30 choice 5), each TBC with Levi (L2)
    "bd_team_name",
    "bd_target_first_meetings",
    "bd_target_calls",
    "bd_target_call_to_meeting_pct",
    "sales_target_quarter_aud",
    "sales_target_cover",
    "sales_target_win_rate_pct",
    "sales_weight_early_pct",
    "sales_weight_proposal_pct",
    "sales_weight_negotiation_pct",
    # Two more numbers, each can be hidden (PLAN-V31 choice 30), TBC with Levi (L2)
    "sales_show_value_at_risk",
    "bd_show_days_to_first_meeting",
    # Finance (PLAN-V35 choices 17 and 37): the claim limit, and the Claims report's goal
    "claim_limit_aud",
    "claims_days_to_repay_target",
    # Card coding (PLAN-V35 Part 3, choices 23 to 25): the export's layout and due day, Claude's
    # switch and its cap for one day, and its row in Admin's AI tasks
    "card_export_format",
    "card_export_working_day",
    "ai_card_coding_enabled",
    "ai_card_coding_cap_usd",
    "model_card_coding",
    "effort_card_coding",
    "think_first_card_coding",
    "max_tokens_card_coding",
    # Ops (PLAN-V35 Part 4)
    "ops_won_deal_days",
    "ops_variation_waiting_days",
    # Calendar (PLAN-V35 T6-2, choice 41): working hours, travel time, a meeting's length, and
    # whether a booking is also logged in HubSpot (choice 42, A5)
    "calendar_day_start",
    "calendar_day_end",
    "calendar_travel_minutes",
    "calendar_meeting_minutes",
    "calendar_log_to_hubspot",
    # Admin's AI tasks (PLAN-V31 choice 11): each task's own model, effort, Think first and output
    # limit. The rows reuse the older settings that belong to one task only (model_discover,
    # claude_effort_discover, model_search, model_extract and model_why), and the pre-read's model.
    "model_deal_review",
    "effort_deal_review",
    "think_first_deal_review",
    "max_tokens_deal_review",
    "model_prep_web",
    "effort_prep_web",
    "think_first_prep_web",
    "max_tokens_prep_web",
    "model_prep_script",
    "effort_prep_script",
    "think_first_prep_script",
    "max_tokens_prep_script",
    "model_meeting_form",
    "effort_meeting_form",
    "think_first_meeting_form",
    "max_tokens_meeting_form",
    "model_call_notes",
    "effort_call_notes",
    "think_first_call_notes",
    "max_tokens_call_notes",
    "model_assistant",
    "effort_assistant",
    "think_first_assistant",
    "max_tokens_assistant",
    "model_account_news",
    "effort_account_news",
    "think_first_account_news",
    "max_tokens_account_news",
    "think_first_discover",
    "max_tokens_discover",
    "effort_research",
    "think_first_research",
    "max_tokens_research",
    "effort_extract",
    "think_first_extract",
    "max_tokens_extract",
    "effort_why",
    "think_first_why",
    "max_tokens_why",
    # The AI helpers (PLAN-V35 choice 38): each one's switch and its cap for one day, the weekly
    # report's three questions and who gets Monday's email, and the two new AI task rows
    "ai_weekly_report_enabled",
    "ai_weekly_report_cap_usd",
    "ai_first_calls_enabled",
    "ai_first_calls_cap_usd",
    "ai_what_changed_enabled",
    "ai_what_changed_cap_usd",
    "ai_ask_numbers_enabled",
    "ai_ask_numbers_cap_usd",
    "ai_leads_worked_enabled",
    "ai_leads_worked_cap_usd",
    "weekly_report_question_wins",
    "weekly_report_question_help",
    "weekly_report_question_focus",
    "weekly_report_to",
    "model_weekly_report",
    "effort_weekly_report",
    "think_first_weekly_report",
    "max_tokens_weekly_report",
    "model_first_calls",
    "effort_first_calls",
    "think_first_first_calls",
    "max_tokens_first_calls",
    # Reporting's three AI task rows (PLAN-V35 T5-7)
    "model_what_changed",
    "effort_what_changed",
    "think_first_what_changed",
    "max_tokens_what_changed",
    "model_ask_numbers",
    "effort_ask_numbers",
    "think_first_ask_numbers",
    "max_tokens_ask_numbers",
    "model_leads_worked",
    "effort_leads_worked",
    "think_first_leads_worked",
    "max_tokens_leads_worked",
    # The seven of PLAN-V41 choice 29: each one's switch and its cap for one day, all off to
    # start; how long Plan my day keeps for each kind of task (choice 37); then their rows in
    # Admin's AI tasks.
    *(f"ai_{task}{suffix}" for task in REP_AI_TASKS for suffix in ("_enabled", "_cap_usd")),
    "plan_call_minutes",
    "plan_email_minutes",
    "plan_task_minutes",
    *(
        f"{prefix}_{task}"
        for task in REP_AI_TASKS
        for prefix in ("model", "effort", "think_first", "max_tokens")
    ),
    # PLAN-V35 T6-8: Calendar's "How did it go?" has its own row in Admin's AI tasks
    "model_meeting_follow_up",
    "effort_meeting_follow_up",
    "think_first_meeting_follow_up",
    "max_tokens_meeting_follow_up",
    # The Strategy meeting (PLAN-V38 T1-3). The meeting's own six, which a person with the Run
    # tick also changes in its Meeting settings (choice 6; that route changes nothing else).
    *MEETING_SETTINGS,
    # The Platform admin's: the field map (choice 5) but the deal's "Strategy meeting" field
    # (`STRATEGY_LIST_SETTING`), the rules' numbers (choices 9 and 14) and whether emails name the
    # projects (choice 22).
    *(name for name in STRATEGY_FIELDS.values() if name != STRATEGY_LIST_SETTING),
    "strategy_meeting_min_value_aud",
    "strategy_meeting_first_cards",
    "strategy_meeting_quiet_weeks",
    "strategy_meeting_moved_times",
    "strategy_meeting_project_names_in_emails",
    # Its ten AI tasks (choice 43): each one's switch, its cap for one day and its row in Admin's
    # AI tasks (apps/strategy_meeting/ai_tasks.py), all off to start.
    *(
        f"{prefix}{task}{suffix}"
        for task in STRATEGY_AI_TASKS
        for prefix, suffix in (
            ("ai_", "_enabled"),
            ("ai_", "_cap_usd"),
            ("model_", ""),
            ("effort_", ""),
            ("think_first_", ""),
            ("max_tokens_", ""),
        )
    ),
]

# Which env-only ceiling caps each editable key.
CEILINGS: Final[dict[str, str]] = {
    "company_cap_usd": "hard_company_cap_usd",
    "request_reserve_usd": "hard_company_cap_usd",
    "slice_reserve_usd": "hard_company_cap_usd",
    "run_cap_usd": "hard_run_cap_usd",
    "scheduled_run_cap_usd": "hard_scheduled_run_cap_usd",
    "lead_finder_round_cap_usd": "hard_scheduled_run_cap_usd",
    "daily_cap_usd": "hard_daily_cap_usd",
    "prep_cap_usd": "hard_company_cap_usd",
    "search_ahead_cap_usd": "hard_daily_cap_usd",
    "newsletters_cap_usd": "hard_daily_cap_usd",  # PLAN-V34 choice 23
    "deal_review_cap_usd": "hard_daily_cap_usd",  # PLAN-V29 T5-3
    "deal_reviews_ahead_cap_usd": "hard_daily_cap_usd",  # PLAN-V31 T1-4
    "deal_reviews_ahead_at_once": "hard_concurrency",
    "run_company_concurrency": "hard_concurrency",
    "run_discover_concurrency": "hard_concurrency",
    "claude_people_concurrency": "hard_concurrency",
    "claude_runs_concurrency": "hard_concurrency",
    "claude_jobs_concurrency": "hard_concurrency",
    "live_voice_month_cap_usd": "hard_live_voice_month_cap_usd",  # PLAN-V28 choice 18
    # The AI helpers' caps for one day (PLAN-V35 choice 38)
    "ai_weekly_report_cap_usd": "hard_daily_cap_usd",
    "ai_first_calls_cap_usd": "hard_daily_cap_usd",
    "ai_what_changed_cap_usd": "hard_daily_cap_usd",
    "ai_ask_numbers_cap_usd": "hard_daily_cap_usd",
    "ai_leads_worked_cap_usd": "hard_daily_cap_usd",
    **{f"ai_{task}_cap_usd": "hard_daily_cap_usd" for task in REP_AI_TASKS},  # PLAN-V41
    "ai_card_coding_cap_usd": "hard_daily_cap_usd",  # PLAN-V35 choice 23
    # The Strategy meeting's ten AI tasks (PLAN-V38 choice 43)
    **{f"ai_{task}_cap_usd": "hard_daily_cap_usd" for task in STRATEGY_AI_TASKS},
}

# Demo mode (PLAN-V39 choice 8): what reads real pages, starts a browser or reaches a paid
# service is off on the demo site, whatever the server's settings or a saved setting says. Four
# of them are on the Settings page (`EDITABLE_KEYS`): a saved value never turns one on there.
DEMO_OFF: Final[tuple[str, ...]] = (
    "property_daily_enabled",  # the tools read real pages in a browser
    "arealytics_enabled",
    "tool_feeds_find_companies",  # real pages' companies would come into a run
    "lease_list_finds_companies",
    "newsletters_find_companies",
    "live_voice_ok",  # Gemini
    "live_voice_names_ok",
    "coresignal_alerts_enabled",  # Core Signal's change alerts
    "contacts_on_click_ok",  # Get email and Get phone
)

# The demo's switches (PLAN-V39 choice 10, Settings → Demo): one yes-or-no for each project in
# the menu, in the menu's order (the website's `MODULES`). Research and Deals go with Companies.
# Off hides the project for everyone on the demo site (`core.demo`). They are settings only in
# demo mode (`editable_keys`): with it off they are on no page, a save is refused as any unknown
# name is, a saved row is never read, and each reads as on whatever the server's settings say.
DEMO_SWITCH_PREFIX: Final = "demo_show_"
DEMO_SWITCHES: Final[tuple[str, ...]] = (
    "demo_show_dashboards",  # Reporting
    "demo_show_companies",  # with Research and Deals
    "demo_show_assistant",
    "demo_show_strategy_meeting",
    "demo_show_calendar",
    "demo_show_lead_finder",
    "demo_show_ops",
    "demo_show_finance",
)


@lru_cache(maxsize=1)
def demo_folder_there() -> bool:
    """Whether this copy of the backend holds the demo's own code. Live's image doesn't."""
    return (DEMO_DIR / "guard.py").is_file()


# Live voice (PLAN-V28): Google's two services, and the model, locked by name (choice 4). A new
# model needs its prices in apps/companies/live_voice/pricing.py first (a test checks this).
LiveVoiceService = Literal["gemini_api", "agent_platform"]
LiveVoiceModel = Literal["gemini-3.8-live"]
# A Google Cloud project id (6 to 30 characters) and a region like us-central1. Both go into
# Google's address, so nothing else may.
GCP_PROJECT = re.compile(r"[a-z][a-z0-9-]{4,28}[a-z0-9]")
GCP_LOCATION = re.compile(r"[a-z]+-[a-z]+[0-9]{1,2}")


def discovery_cap_usd(run_cap_usd: Decimal, discovery_share: float) -> Decimal:
    """The money discovery may spend in a run: its share of the run cap, in whole cents rounded
    down. `core.runs.types.make_caps` makes the run's discovery cap the same way."""
    return (run_cap_usd * Decimal(str(discovery_share))).quantize(
        Decimal("0.01"), rounding=ROUND_DOWN
    )


def _usd(value: Decimal) -> str:
    return f"${value:.2f}"


def _clean_origin(value: str) -> str:
    """One web origin like http://localhost:5173. Only the computer's own addresses pass."""
    text = value.strip()
    if "*" in text:
        raise ValueError("cors_origins can't contain '*'. List each origin.")
    parts = urlsplit(text)
    if parts.scheme not in ("http", "https"):
        raise ValueError("Each cors_origins entry must start with http:// or https://")
    if parts.username or parts.password or parts.query or parts.fragment:
        raise ValueError("A cors_origins entry is a scheme, a host and a port. Nothing else.")
    if parts.path not in ("", "/"):
        raise ValueError("A cors_origins entry can't have a path")
    host = parts.hostname
    if host not in LOOPBACK_HOSTS:
        raise ValueError("cors_origins may only list this computer: localhost or 127.0.0.1")
    try:
        port = parts.port
    except ValueError as error:
        raise ValueError("A cors_origins entry has a bad port") from error
    netloc = f"[{host}]" if ":" in host else host
    if port is not None:
        netloc += f":{port}"
    return f"{parts.scheme}://{netloc}"


def _clean_public_origin(value: str) -> str | None:
    """The one address the website has on the internet, like https://hq.contourinteriors.com.au.

    Only HTTPS, and only a scheme, a host and maybe a port: the host check and the origin guard
    compare against it, so anything more (a path, a login, a query) would never match a request.
    """
    text = value.strip()
    if not text:
        return None
    parts = urlsplit(text)
    if parts.scheme != "https":
        raise ValueError(
            "public_origin must start with https://. The engine on a server only runs behind HTTPS"
        )
    if parts.username or parts.password or parts.query or parts.fragment:
        raise ValueError("public_origin is a scheme, a host and a port. Nothing else.")
    if parts.path not in ("", "/"):
        raise ValueError("public_origin can't have a path")
    host = parts.hostname
    if not host:
        raise ValueError("public_origin needs a host name, like https://hq.contourinteriors.com.au")
    try:
        port = parts.port
    except ValueError as error:
        raise ValueError("public_origin has a bad port") from error
    netloc = f"[{host}]" if ":" in host else host
    return f"https://{netloc}" + (f":{port}" if port is not None else "")


def _clean_proxy(value: str) -> str:
    """One trusted proxy: an IP address or a network, never "everything"."""
    text = value.strip()
    if text == "*":
        raise ValueError(
            "trusted_proxies can't be *: that would trust every client's word about its address"
        )
    try:
        network = ipaddress.ip_network(text, strict=False)
    except ValueError as error:
        raise ValueError(
            f"trusted_proxies has {text!r}, which is not an IP address or a network like "
            "172.18.0.0/16"
        ) from error
    if network.prefixlen == 0:
        raise ValueError("trusted_proxies can't be every address (a /0 network)")
    return str(network)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ENGINE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # --- Database (Docker, see engine/docker-compose.yml) ------------------------------
    postgres_user: str = "leadfinder"
    postgres_password: SecretStr = SecretStr("")
    postgres_db: str = "leadfinder"
    postgres_host: str = "127.0.0.1"
    postgres_port: int = 5433
    # TLS to the database. None keeps libpq's own default (`prefer`: TLS if the server offers it). A
    # managed database (DigitalOcean) needs `require` at least, and `verify-full` with the
    # provider's CA certificate file is the safest: it also checks who answered.
    postgres_sslmode: (
        Literal["disable", "allow", "prefer", "require", "verify-ca", "verify-full"] | None
    ) = None
    postgres_sslrootcert: Path | None = None
    db_pool_size: int = Field(10, ge=1, le=50)
    db_max_overflow: int = Field(10, ge=0, le=50)
    db_pool_timeout: float = Field(10, gt=0, le=120)  # seconds to wait for a free connection
    # PLAN-V15 T1-6: limits on each of the app's database connections (not the migrations'), so
    # a stuck query, a lock wait or a forgotten transaction ends instead of holding a connection
    # for ever. 0 means no limit. The numbers are TBC. A HubSpot sync's save and a profile rebuild
    # set longer ones for themselves.
    db_statement_timeout_ms: int = Field(30_000, ge=0, le=3_600_000)
    db_lock_timeout_ms: int = Field(10_000, ge=0, le=600_000)
    db_idle_in_transaction_timeout_ms: int = Field(600_000, ge=0, le=86_400_000)
    langgraph_schema: str = "langgraph"  # Postgres schema for the run checkpoints

    # Projects to load, by folder name in apps/
    # companies: PLAN-V10. dashboards: PLAN-V30. PLAN-V35 adds "finance", "ops" and "calendar"
    # here, in that order after "dashboards", each with its own folder (its lane adds the name).
    # Their ticks and titles are in core already (core/auth/features.py, core/api/access.py).
    # finance: PLAN-V35 Part 2 (claims). ops: Part 4. calendar: Part 6. strategy_meeting:
    # PLAN-V38, right after "companies", the Assistant's project (choice 1).
    apps: list[str] = [
        "lead_finder",
        "companies",
        "strategy_meeting",
        "dashboards",
        "finance",
        "ops",
        "calendar",
    ]

    # --- API (env-only) ----------------------------------------------------------------
    api_host: str = "127.0.0.1"  # must be this computer; the engine is not for a network
    api_port: int = Field(8000, ge=1, le=65535)
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    auto_migrate: bool = True

    # --- Sign-in (PLAN-V6, env-only) ---------------------------------------------------
    # Off on this computer unless asked, so local work and the fake backend work as they did. When
    # it is on, every route except the health check and the sign-in itself needs a session.
    auth_required: StrictBool = False
    # How long a session lasts. Idle: signed out after this long without a request. Longest:
    # signed out after this long, whatever. "Keep me signed in" has no idle limit and lasts this
    # many days at most.
    session_idle_minutes: int = Field(120, ge=5, le=1440)
    session_max_hours: int = Field(12, ge=1, le=168)
    session_remember_days: int = Field(14, ge=1, le=90)
    # Over HTTPS the cookie is marked Secure and gets the __Host- prefix (the browser then keeps it
    # off every other site and every other path). Over plain http://localhost it can't be.
    session_cookie_secure: StrictBool = False
    # Guessing (PLAN-V6, security rule 2). The first `login_free_tries` wrong tries in a row cost
    # nothing. Each one after that makes the next wait longer (2 seconds, then double, up to a
    # minute). The `login_lock_tries`-th wrong try in a row locks the account for
    # `login_lock_minutes`. Tries from one IP address are limited too: after
    # `login_ip_max_failures` wrong tries in `login_ip_window_minutes`, that address waits until
    # the oldest one leaves the window.
    login_free_tries: int = Field(2, ge=0, le=10)
    login_lock_tries: int = Field(10, ge=3, le=100)
    login_lock_minutes: int = Field(15, ge=1, le=1440)
    login_ip_max_failures: int = Field(20, ge=5, le=1000)
    login_ip_window_minutes: int = Field(15, ge=1, le=1440)

    # --- Server mode (PLAN-V6 B5, env-only) ----------------------------------------------
    # On a server, behind Caddy and HTTPS. It makes the engine answer to one named domain instead of
    # this computer only. Off on this laptop, where nothing changes. When it is on:
    # - it needs `public_origin` (https only) and `trusted_proxies`, or it won't start;
    # - the host check lets that host through, and the origin guard allows that origin only;
    # - it listens on 0.0.0.0 (inside the container: only Caddy can reach it);
    # - only a connection from a trusted proxy may say what the client's IP address is;
    # - sign-in is required and the cookie is Secure (setting either off is refused);
    # - it doesn't migrate at start (the migrate step runs first; AUTO_MIGRATE=true is refused);
    # - the Swagger pages are not served.
    server_mode: StrictBool = False
    public_origin: str | None = None  # like https://hq.contourinteriors.com.au
    # The proxy's address (or its network, like Docker's 172.18.0.0/16), as the engine sees it.
    # A comma-separated list. Without it every visitor would look like the proxy.
    trusted_proxies: Annotated[list[str], NoDecode] = []
    # The other way to say whose word is taken for a client's IP address (server mode needs this
    # or TRUSTED_PROXIES, never both). Behind DigitalOcean App Platform there is no proxy of ours
    # with a fixed address: its front door writes the visitor's real address in a header of its
    # own, `do-connecting-ip`, and this is that header's name. It is only safe where nothing can
    # reach the backend except through that front door, which sets the header itself.
    client_ip_header: str | None = None

    # --- Demo mode (PLAN-V39 choice 5, env-only) ------------------------------------------
    # DEMO_MODE=true makes this backend the demo site: made-up data only, stand-ins for Claude,
    # HubSpot and Outlook, and no call to any outside service. Off by default, and never set on
    # live. Only the demo's own runner serves it (`python -m demo.serve`): with it on,
    # `engine serve` refuses, and so does a copy of the backend with no demo/ folder, like live's
    # image. It turns sign-in on, and turns off what reads real pages (`DEMO_OFF`). The website
    # can't change it. Same exact-text rule as hubspot_names_to_claude_ok.
    demo_mode: StrictBool = False
    # The demo's switches (choice 10, `DEMO_SWITCHES`): which projects the demo site shows. The
    # Platform admin changes them in Settings → Demo, and a reset keeps them. Only in demo mode.
    demo_show_dashboards: StrictBool = True  # Reporting
    demo_show_companies: StrictBool = True  # with Research and Deals
    demo_show_assistant: StrictBool = True
    demo_show_strategy_meeting: StrictBool = True
    demo_show_calendar: StrictBool = True
    demo_show_lead_finder: StrictBool = True
    demo_show_ops: StrictBool = True
    demo_show_finance: StrictBool = True

    # --- The first Admin account, made by `engine migrate` (env-only) ----------------------
    # With the email and the password both set, and no Admin yet, `engine migrate` makes the
    # account, so a deploy needs nobody at a terminal. Once an Admin exists these are ignored, and
    # the password can be removed. The password follows the same rules as one typed at
    # `create-admin`. An empty value counts as not set.
    first_admin_email: str | None = None
    first_admin_password: SecretStr | None = None
    first_admin_username: str | None = None
    first_admin_name: str | None = None

    # --- Memory (FastEmbed runs on this computer) --------------------------------------
    embedding_model: str = "BAAI/bge-small-en-v1.5"
    embedding_cache_dir: Path = BACKEND_DIR / ".cache" / "fastembed"
    embedding_threads: int | None = Field(None, ge=1, le=64)  # None: let FastEmbed choose

    # --- Safety switches and ceilings (env-only, TBC with Levi) ------------------------
    # The Levi data OK: may company names from HubSpot go to Claude? Off until Levi says yes.
    # Only the exact text true or false counts, so a stray "1" or "yes" can't turn it on.
    hubspot_names_to_claude_ok: StrictBool = False
    # The same question for Signal Hire: may the name of a company that came from HubSpot (a
    # watchlist company) be sent to Signal Hire, to count its people? Off until Levi says yes. It is
    # a switch of its own because the data goes to another company. Same exact-text rule.
    hubspot_names_to_signalhire_ok: StrictBool = False
    # The same kind of OK for the mic (PLAN-V18): may Log call use the browser's own speech
    # service (voice_tool browser_service)? It sends each rep's voice to Google or Microsoft, so it
    # is off until Levi says yes. While it is off, browser_service reads as browser_model (a free
    # model on the device), whether it is in .env or saved on the Settings page, and the Settings
    # page refuses to save it. Same exact-text rule.
    browser_speech_ok: StrictBool = False
    # Sign-in records (PLAN-V26 choices 14 and 15): Levi's OK (S3, TBC). Until it is on, nothing
    # is deleted and the sign-in page has no line about it. Same exact-text rule.
    sign_in_records_ok: StrictBool = False
    sign_in_keep_days: int = Field(90, ge=30, le=3650)  # TBC with Levi
    # A ceiling can't sit below the lowest value its editable settings allow (a test checks this
    # against CEILINGS), or a valid setting would be clamped to something its own minimum refuses.
    hard_run_cap_usd: Decimal = Field(Decimal("50"), ge=Decimal("1"), le=1000)
    hard_company_cap_usd: Decimal = Field(Decimal("5"), ge=Decimal("0.10"), le=1000)
    # Claude requests at once in each lane (PLAN-V36 choice 3): the lanes and the run's own
    # concurrency can't be set above this. 8 is TBC: M1 counts Claude's busy answers (429).
    hard_concurrency: int = Field(8, ge=1, le=16)
    # The ceilings of the two limits below. The Settings page can't go above them, so a typo there
    # (US$1,000 for US$100) is stopped. They change only in .env, then a restart. TBC with Al-khair.
    hard_scheduled_run_cap_usd: Decimal = Field(Decimal("200"), ge=Decimal("1"), le=10_000)
    hard_daily_cap_usd: Decimal = Field(Decimal("1000"), ge=Decimal("1"), le=100_000)
    # All Claude spending in 24 hours, every lane together (core/claude/daily.py). On the Settings
    # page since 9 Nov, up to hard_daily_cap_usd. US$500 (PLAN-V36 choice 4): it only stops a
    # runaway bug. Runs and jobs may use 80% of it; people's own work may use all of it.
    daily_cap_usd: Decimal = Field(Decimal("500"), ge=Decimal("1"), le=Decimal("1000"))

    # --- Claude. Prices per model are in core/claude/pricing.py. -----------------------
    anthropic_api_key: SecretStr | None = None
    claude_model: ClaudeModel = "claude-opus-5-5"
    claude_effort: ClaudeEffort = "medium"
    # The Lead Finder's own two steps (PLAN-V21 T1-1). claude_effort stays for every other request,
    # like call prep and the meeting forms. Discovery at medium cost US$0.11 to 0.16 a request from
    # 6 to 17 Nov, and US$1.00 at max. The research's medium is TBC: M2 compares it with high.
    claude_effort_discover: ClaudeEffort = "medium"
    claude_effort_research: ClaudeEffort = "medium"
    claude_timeout_seconds: float = Field(300, gt=0, le=3600)
    # Claude's lanes: requests at once in each, up to hard_concurrency (PLAN-V26 choice 1). A
    # request in one lane never waits for another. 4 for People is TBC, and so are all three until
    # the account's rate limits are checked against them (S4). Runs went from 2 to 4 with PLAN-V36
    # (choice 3, TBC: M1 counts Claude's busy answers with 3 runs at once).
    claude_people_concurrency: int = Field(4, ge=1, le=8)  # work someone waits on, like call prep
    claude_runs_concurrency: int = Field(4, ge=1, le=8)  # Lead Finder runs
    claude_jobs_concurrency: int = Field(1, ge=1, le=8)  # scheduled work and the command line
    # One model per kind of step. None means use claude_model.
    model_discover: ClaudeModel | None = None
    model_search: ClaudeModel | None = None
    model_extract: ClaudeModel | None = None
    model_why: ClaudeModel | None = None  # the lead card's Why now (PLAN-V12 C2)

    # --- Why now on the lead card (PLAN-V12 C2). Off until Al-khair switches it on (E2). ---
    # One short Claude request per lead that isn't a Drop, with no web search, paid from the
    # company's own cap: about US$0.04 to US$0.08 a lead on Opus 5.5 (TBC: E1 measures it).
    why_now_enabled: StrictBool = False

    # --- Signal Hire: company headcount, counts only (core/signalhire). None turns it off. ---
    signalhire_api_key: SecretStr | None = None
    signalhire_timeout_seconds: float = Field(30, gt=0, le=120)
    # Reading a company's details costs 1 company credit (PLAN-V4 C1). A run reads at most this
    # many (a saved copy is free, so 0 means saved copies only), and a saved copy is used for this
    # many days. The first number is our guess, TBC with Al-khair until support says what the
    # account has.
    signalhire_max_credits_per_run: int = Field(20, ge=0, le=1000)
    signalhire_details_fresh_days: int = Field(30, ge=1, le=365)

    # --- Core Signal: a company's headcount 12 months ago and its open jobs (PLAN-V29 T2-3). ---
    # core/coresignal. Off: None turns it off, and so does leaving core_signal out of
    # size.growth_sources in criteria.yaml (it is out). Its cost goes to Levi first (L5).
    coresignal_api_key: SecretStr | None = None
    coresignal_timeout_seconds: float = Field(30, gt=0, le=120)
    # Reading a company costs 14 Core Signal credits (its record and one bundle). A run spends at
    # most this many (280 is 20 companies; a saved copy is free, so 0 means saved copies only), and
    # a saved copy is used for this many days. Both TBC with Al-khair.
    coresignal_max_credits_per_run: int = Field(280, ge=0, le=14_000)
    coresignal_details_fresh_days: int = Field(30, ge=1, le=365)
    # Core Signal as a trigger (PLAN-V30 T2-2, choice 14): a discovery run pays to read at most this
    # many of the companies its free search finds (10 is 140 credits), from the run's credits above
    # and the month's budget below. A company read in the last `coresignal_details_fresh_days` is
    # read again from its snapshot, free, and doesn't count. 0 reads saved snapshots only. TBC, A2.
    coresignal_trigger_reads_per_run: int = Field(10, ge=0, le=100)
    # Every Core Signal call together, in a month (PLAN-V30 choice 12, Melbourne months): a paid
    # call that would take the month past this many credits isn't sent. 0 sends no paid call.
    # Admin's Health row is watch (amber) from 80%, and a problem only once paid reads stop.
    # 2,000 is the trial's credits (TBC, A2).
    coresignal_monthly_credits: int = Field(2000, ge=0, le=1_000_000)
    # May a company in our HubSpot copy go to Core Signal (PLAN-V30 T2-3; PLAN-V29's L5, still
    # open with Levi)? Off: nothing in our copy goes (core/coresignal/privacy.py, the one rule).
    # The monthly tracking reads no My accounts pick, no company with an active deal, and no lead
    # whose website is a HubSpot company's; the research uses a HubSpot company's saved numbers
    # only; the check script refuses its website. Same exact-text rule as
    # hubspot_names_to_claude_ok.
    coresignal_hubspot_ok: StrictBool = False
    # The monthly tracking's share of `coresignal_monthly_credits` (PLAN-V30 T2-3), on the Settings
    # page: it stops reading when its own credits this month reach the share. 0.5 to start (TBC
    # with Al-khair, A2). 0 reads nothing.
    coresignal_tracking_share: float = Field(0.5, ge=0.0, le=1.0)
    # Core Signal's change alerts (PLAN-V30 T2-5, choice 17): built but off until Levi agrees and
    # we know whether they cost credits (L1). While it is off, the alert route answers 404 and
    # saves nothing, and the monthly tracking subscribes nothing. Same exact-text rule.
    coresignal_alerts_enabled: StrictBool = False
    # The alert route's secret: Core Signal posts to /api/v1/coresignal/changes/<secret>, and its
    # docs show no signature, so this is the check. 32 to 200 letters, digits, - or _ (like
    # `python -c "import secrets; print(secrets.token_urlsafe(48))"`). Empty: every call is a 404.
    coresignal_alerts_secret: SecretStr | None = None

    # --- Contacts on a click (PLAN-V34 T5-3, choice 37; env-only, off) ------------------
    # Get email (Core Signal's Contact Enrichment, 10 credits a person) and Get phone (Signal
    # Hire's Person API) on the lead card. Off until Levi says yes (L3, LEVI.md question 17):
    # while it is off the buttons don't show and their routes answer 403. Same exact-text rule.
    # An email or a phone is never kept in our database, a log line, a Claude request or the
    # click log (core/contacts).
    contacts_on_click_ok: StrictBool = False
    # Each month's credits for each (Melbourne months). 0, the default, means off: every click
    # answers that this month's credits are used up. Al-khair sets them (A2).
    contact_email_month_credits: int = Field(0, ge=0, le=100_000)
    contact_phone_month_credits: int = Field(0, ge=0, le=100_000)
    # Get phone's callback: Signal Hire posts its answer to
    # /api/v1/signalhire/person/<secret> on the public address (PUBLIC_ORIGIN). 32 to 200
    # letters, digits, - or _, like the alerts' secret. Empty: Get phone isn't set up.
    signalhire_callback_secret: SecretStr | None = None

    # --- ABN Lookup (PLAN-V34 T6-2, choice 41; free; env-only): core/abn ----------------
    # The ABR's free web services give the lead card a company's ABN record: the official name,
    # active or cancelled, the entity type, the state and the date it became active (the years
    # trading). The GUID is free from the ABR. Empty (the default) turns it off: nothing is asked,
    # and the card says "Not known". The ABR wants it in each request's address, so no log line
    # holds an address of ours, and core/logs.py removes the GUID from any line.
    abn_lookup_guid: SecretStr | None = None

    # --- The People tab's Show password (7 Dec 2026, env-only): core/auth/shown.py ---------
    # The key that encrypts the password the Platform admin made or typed for a person, so the
    # People tab can show and copy it later. Empty (the default): a key made from POSTGRES_PASSWORD.
    # A new key makes the saved copies unreadable: the tab then says to make a new password.
    people_password_key: SecretStr | None = None

    # --- Email (PLAN-V9 C1, env-only): core/email/sender.py ---------------------------
    # log writes each email to the log and sends nothing (the laptop and the tests). resend sends
    # through Resend's web API, with EMAIL_API_KEY and EMAIL_FROM.
    email_provider: Literal["log", "resend"] = "log"
    email_api_key: SecretStr | None = None
    email_from: str | None = None  # like "Contour HQ <leads@contourinteriors.com.au>"
    # The website's address, for links in emails. Empty: the public origin, else the laptop's.
    app_url: str | None = None
    # Who gets the email when a scheduled Lead Finder run ends (PLAN-V9 C2, Levi TBC). A
    # comma-separated list. Empty: no email. Since PLAN-V37 (choice 20) it is the starting list:
    # Admin → Settings → Runs changes it (EDITABLE_KEYS), and Reset goes back to this one.
    lead_finder_notify_emails: Annotated[list[str], NoDecode] = []

    # --- HubSpot: the service key (PLAN-V5). None means no call reaches HubSpot. ---------
    hubspot_service_key: SecretStr | None = None
    # HubSpot's dated API version, like 2026-09 (the newest on 3 Nov 2026), or v3 for its older
    # paths, which still work until a date HubSpot hasn't published.
    hubspot_api_version: str = "2026-09"
    # Writing to HubSpot (PLAN-V5 rule 1). Off until the key has the write scopes and one live
    # write has been checked (F2). Only the exact text true turns it on.
    hubspot_write_enabled: StrictBool = False
    hubspot_timeout_seconds: float = Field(30, gt=0, le=120)
    # How fast we call HubSpot. Its limit headers allowed 19 requests and 5 searches a second on
    # 4 Nov 2026 (TBC with the admin); we stay well under, so other tools keep room.
    hubspot_requests_per_second: float = Field(8, gt=0, le=15)
    hubspot_searches_per_second: float = Field(4, gt=0, le=5)
    # The sync (core/hubspot/sync.py). When the backend starts and the last good sync is older
    # than this many hours, a sync starts in the background. 0 = never at start. TBC.
    hubspot_sync_max_age_hours: int = Field(24, ge=0, le=720)
    # A sync reads everything (and so finds deleted records) when the last full one is older
    # than this many days. Otherwise it reads only what changed. TBC.
    hubspot_full_sync_days: int = Field(7, ge=1, le=90)

    # --- Caps for researching one company. Code checks them before every request. ------
    company_cap_usd: Decimal = Field(Decimal("2.50"), ge=Decimal("0.10"), le=Decimal("5"))
    company_max_searches: int = Field(12, ge=1, le=40)
    searches_per_request: int = Field(3, ge=1, le=10)
    fetches_per_request: int = Field(3, ge=1, le=10)
    # Money held back for each request that is running, since its cost is known only after.
    # TBC: measure from Phase 1 runs.
    request_reserve_usd: Decimal = Field(Decimal("0.80"), ge=Decimal("0.10"), le=Decimal("5"))

    # --- Caps for one run --------------------------------------------------------------
    run_cap_usd: Decimal = Field(Decimal("20.00"), ge=Decimal("1"), le=Decimal("50"))
    run_max_companies: int = Field(20, ge=1, le=100)
    # PLAN-V21 T1-4: how many companies a run a person starts tries to research, when Start sends
    # no number (the run's company limit still wins: it is the ceiling). It is not a goal of good
    # leads and never ends a run early: a run short of it searches again in a new way (a sweep),
    # up to discovery_max_sweeps, while discovery's share of the money lasts. 50 is TBC.
    target_companies_default: int = Field(50, ge=5, le=100)
    # 1 turns the sweeps off: one search for each sign, as before PLAN-V21. Automatic runs always
    # make one sweep (they get more only if Al-khair says so after M2). 8 since PLAN-V36 (choice
    # 8): with every HubSpot company left out, a run sweeps on until it has its target.
    discovery_max_sweeps: int = Field(8, ge=1, le=8)
    # --- Automatic runs: the ones a schedule starts (9 Nov, Al-khair) ----------------------
    # They have no company limit of their own: they go on until no company is left (their share of
    # the goal below is a number to report against, never a stop: PLAN-V20). This is their money
    # limit, a brake against a fault: a normal city run costs about US$25 to US$30 (TBC). A run a
    # person starts keeps run_cap_usd and run_max_companies above.
    scheduled_run_cap_usd: Decimal = Field(Decimal("150.00"), ge=Decimal("1"), le=Decimal("200"))
    # The round budget (PLAN-V13 T1-3): the most all of one round's city runs may spend together.
    # Before an automatic run starts, its money limit becomes the smaller of scheduled_run_cap_usd
    # and what is left of this (apps/lead_finder/goal.py). It can only lower a run's limit. Under
    # the same ceiling as one automatic run. US$150 is TBC with Al-khair.
    lead_finder_round_cap_usd: Decimal = Field(
        Decimal("150.00"), ge=Decimal("1"), le=Decimal("200")
    )
    # The Lead Finder's goal: good leads (Pass or Director review) that the automatic runs find
    # together in one round of the city schedules, every 2 weeks (Levi, 5 Nov: about 100; 90 or
    # 100 is TBC with him).
    lead_finder_goal_good_leads: int = Field(100, ge=1, le=1000)
    # Held for each discovery request. 0.60 lets the default Start choice (3 cities x 4 main
    # triggers = 12 requests, US$7.20) fit discovery's share of the default run cap (US$8.00).
    # A discovery request is expected to cost about US$0.40 (TBC: measure on the first runs).
    slice_reserve_usd: Decimal = Field(Decimal("0.60"), ge=Decimal("0.10"), le=Decimal("5"))
    slice_max_searches: int = Field(6, ge=1, le=20)
    # The most of the run cap that discovery may use. The rest is for researching companies.
    discovery_share: float = Field(0.40, ge=0.05, le=0.90)
    run_company_concurrency: int = Field(2, ge=1, le=4)
    run_discover_concurrency: int = Field(3, ge=1, le=4)
    # Runs at once (PLAN-V36 choice 1): only a safety net against a runaway bug, with its own
    # ceiling, not hard_concurrency's. Runs at once and Claude requests at once are different
    # things: the lanes share Claude out. Every normal run and Research starts at once.
    max_concurrent_runs: int = Field(20, ge=1, le=20)

    # --- Memory first and matching -----------------------------------------------------
    memory_fresh_days: int = Field(30, ge=1, le=365)  # notes younger than this are reused
    # A HubSpot company nobody has worked for this many months counts as new (PLAN-V27 choice 3).
    # 0, the default since PLAN-V36 (choice 5, new leads only): every HubSpot company is left out
    # of a Find new leads run, and no lead is ever "quiet".
    hubspot_quiet_months: int = Field(0, ge=0, le=60)
    # Property Daily and Arealytics are triggers, not sources of leads (PLAN-V27 choice 8). Off: a
    # run finds companies on the web only, and the research still reads the tools for each one.
    # On (the default until S2 and A6, so no new lead is lost on deploy, decision 7): their new
    # items come in as companies found too, as before PLAN-V27. Since PLAN-V34 (choice 20) it is
    # Property Daily's news items only: the lease list has its own switch, below.
    tool_feeds_find_companies: StrictBool = True
    # Property Daily's lease list (leases that end in 12 to 36 months, read on Mondays) brings
    # companies into a run while this is on, whatever `tool_feeds_find_companies` says (PLAN-V34
    # choice 20). Off: the research still reads the list for each company.
    lease_list_finds_companies: StrictBool = True
    # The newsletters (PLAN-V34 choices 23 and 24). Claude reads the new headlines of the outlets
    # that are on, after the newsletters' read (`core/sources/newsletters/find.py`). A growth
    # company it finds comes into a run in its city while this is on, and faces the same checks as
    # every other company. A property outlet's company never comes in: the research reads its
    # record. What the headlines' read may cost in a Melbourne day: US$1 (A7). At it, the job
    # stops and says so in its log. 0: Claude reads no headline.
    newsletters_find_companies: StrictBool = True
    newsletters_cap_usd: Decimal = Field(Decimal("1"), ge=Decimal("0"), le=Decimal("20"))
    # Quick Deep Research (PLAN-V27 Part 5, a test): `deep` makes the Assistant's research search
    # with the loop of questions (apps/lead_finder/deep.py) in place of the four angles. It stays
    # `standard` until the paid comparison (T5-2) passes the keep rule and Al-khair says so (T5-3).
    # The loop's questions use `model_deep`; the facts step keeps the research's own model.
    assistant_research_style: Literal["standard", "deep"] = "standard"
    model_deep: ClaudeModel = "claude-sonnet-5-5"
    # Research (PLAN-V29 choice 19): a finished report younger than this opens at once, with
    # "Research again"; an older one stays in the company's history. 30, TBC (A2). The style above
    # is also the Research tab's (choice 17), shown as "Research style".
    research_reuse_days: int = Field(30, ge=1, le=365)
    # My accounts (PLAN-V29 Part 4). The monthly scan is a job, off until it is switched on in
    # Schedules (choice 23). Its news checks may cost at most `account_scan_cap_usd` a month,
    # every person together (Melbourne months): US$40 suggested, TBC (A2). 0 checks no news, and
    # the free ranking still runs. It keeps the best `account_picks_per_owner` of each person's
    # HubSpot companies (50, TBC), and checks the news of their best `account_news_per_owner`
    # after the free ranking (150, TBC, about US$0.05 each).
    account_scan_cap_usd: Decimal = Field(Decimal("40"), ge=Decimal("0"), le=Decimal("200"))
    account_picks_per_owner: int = Field(50, ge=5, le=200)
    account_news_per_owner: int = Field(150, ge=0, le=500)
    match_fuzzy_min: int = Field(90, ge=70, le=100)  # close-name score, 0 to 100
    match_profile_min: float = Field(0.90, ge=0.70, le=1.0)  # look-alike similarity

    # --- Call prep (PLAN-V10 D3, D5). Off until Al-khair switches it on. -----------------
    # The numbers are TBC: E3 measures 10 real preps and sets them from what they cost.
    prep_enabled: StrictBool = False
    prep_cap_usd: Decimal = Field(Decimal("0.25"), ge=Decimal("0.05"), le=Decimal("5"))
    prep_max_searches: int = Field(3, ge=1, le=10)
    prep_reuse_days: int = Field(7, ge=1, le=30)  # a ready prep is reused this long, for free
    model_prep: ClaudeModel | None = "claude-sonnet-5-5"  # None: claude_model
    search_ahead_cap_usd: Decimal = Field(Decimal("5"), ge=Decimal("1"), le=Decimal("100"))

    # --- Deal reviews (PLAN-V29 T5-3, choice 33). Off until Al-khair switches them on (A2). ---
    # One small Claude request on model_prep when a deal is opened (about US$0.02, TBC). The day
    # cap counts every deal review people start since midnight in Melbourne: US$5 to start (TBC,
    # A2).
    deal_review_enabled: StrictBool = False
    deal_review_cap_usd: Decimal = Field(Decimal("5"), ge=Decimal("1"), le=Decimal("100"))
    deal_review_reuse_days: int = Field(7, ge=1, le=30)  # a ready review is reused this long, free
    # Made ahead each morning (PLAN-V31 T1-4, choice 10): the job `companies.deal_reviews_ahead`,
    # off until a person switches it on in Schedules. Its own day cap, apart from the cap above:
    # neither counts the other's reviews. US$5 is about 100 reviews at US$0.05 (TBC, A3). It
    # writes up to `deal_reviews_ahead_at_once` reviews at a time (3, TBC, A3), but each request
    # still waits for a place in the Jobs lane (`claude_jobs_concurrency`, 1 today), so 3 at once
    # needs that lane at 3 too.
    deal_reviews_ahead_cap_usd: Decimal = Field(Decimal("5"), ge=Decimal("1"), le=Decimal("100"))
    deal_reviews_ahead_at_once: int = Field(3, ge=1, le=4)

    # --- Property Daily and Arealytics (PLAN-V16). Each is off until Al-khair switches it on. ---
    # Our connectors read each tool in a browser of their own (core/browser, core/sources), at a
    # slow pace, and stop for 24 hours at the first sign of a block.
    property_daily_enabled: StrictBool = False
    # Arealytics has no connector: its site refused automated access, and Al-khair dropped it from
    # PLAN-V16 (15 Nov). So this is env-only and off, and nothing reads Arealytics while it is.
    arealytics_enabled: StrictBool = False
    # Each tool's login (env-only secrets: engine/.env and the App Platform dashboard). Never
    # logged, and no route sends them. Empty means not set. The tests blank them.
    property_daily_username: SecretStr | None = None
    property_daily_password: SecretStr | None = None
    arealytics_username: SecretStr | None = None
    arealytics_password: SecretStr | None = None
    # May a tool's facts go to Claude, as short hints? Env-only data approvals, like
    # hubspot_names_to_claude_ok. Arealytics is off: its terms ban AI use it hasn't approved.
    property_daily_to_claude_ok: StrictBool = True
    arealytics_to_claude_ok: StrictBool = False
    # The pace (TBC). The pause between two pages of one tool is a random number of seconds
    # between these two. Env-only, like the ceilings: a faster pace puts the account at risk.
    # In engine/.env: SOURCE_PAGE_WAIT_SECONDS=4,9
    source_page_wait_seconds: Annotated[tuple[float, float], NoDecode] = (4.0, 9.0)
    # Which browser drives the tools (env-only). auto: Playwright's own Chromium, except on Windows,
    # where Application Control blocks it (this laptop, 15 Nov), so the installed Chrome is used.
    browser_channel: Literal["auto", "chromium", "chrome", "msedge"] = "auto"
    source_pages_per_day: int = Field(300, ge=1, le=1000)  # the most pages a day, for each tool
    source_pages_per_run: int = Field(60, ge=0, le=300)  # live lookup pages one run may use
    property_lookup_days: int = Field(30, ge=1, le=365)  # a company's lookup is reused this long

    # --- Call notes and the pre-meeting form (PLAN-V17). Off until Al-khair switches them on. ---
    # call_notes_enabled shows Log call and Call logs. call_notes_ai_enabled lets Claude sort a
    # note: a rep's note names clients, so it waits for Levi's OK (choice 1, TBC). It is its own
    # switch, not hubspot_names_to_claude_ok. With it off, the rep sorts a note by hand, free.
    call_notes_enabled: StrictBool = False
    call_notes_ai_enabled: StrictBool = False
    model_notes: ClaudeModel = "claude-haiku-5-5"  # the sorter's model
    notes_cap_usd: Decimal = Field(Decimal("0.01"), ge=Decimal("0.001"), le=Decimal("1"))
    notes_max_chars: int = Field(6_000, ge=500, le=60_000)  # about 6 minutes of talk (TBC)
    notes_soft_seconds: int = Field(180, ge=30, le=1_800)  # the timer turns Ochre (TBC, Levi)
    transcript_max_chars: int = Field(60_000, ge=1_000, le=200_000)  # a meeting's (TBC)
    # Which voice to text tool the mic uses (PLAN-V18, the contract's part 4). browser_service,
    # the default since PLAN-V22 (choice 10), is the browser's own speech service, which sends the
    # voice to Google or Microsoft: used only while browser_speech_ok is on (Levi's OK, TBC), and
    # browser_model until then. browser_model is a free model on the device (PLAN-V24 choice
    # 27): the voice never leaves the device. typing hides the mic.
    voice_tool: VoiceTool = "browser_service"
    meeting_forms_enabled: StrictBool = False  # shows Meetings and the pre-read
    model_meeting_form: ClaudeModel = "claude-sonnet-5-5"
    meeting_form_cap_usd: Decimal = Field(Decimal("0.10"), ge=Decimal("0.01"), le=Decimal("2"))
    meeting_form_days_ahead: int = Field(2, ge=1, le=10)  # working days before (TBC)
    # Also write the pre-read's copy on the meeting itself (choice 9). Off until a test on a
    # made-up meeting shows the client gets nothing. Env-only.
    meeting_note_on_meeting: StrictBool = False
    # Who may get a pre-read: an exact domain match, never a sub-domain (TBC with Levi). A
    # comma-separated list in engine/.env. Env-only.
    internal_email_domains: Annotated[list[str], NoDecode] = ["contourinteriors.com.au"]

    # --- The Assistant (PLAN-V22) ---------------------------------------------------------
    # Today lists an open deal of mine whose company nobody has talked to for this many days
    # (TBC with Levi, W3).
    today_quiet_days: int = Field(14, ge=1, le=365)
    # Try again (PLAN-V41 choice 31, no AI): people whose last call got no answer in this many
    # days, and the hours it waits between two tries. After this many tries in a row it suggests
    # an email instead. All three are a first guess (TBC).
    try_again_days: int = Field(14, ge=1, le=60)
    try_again_most: int = Field(6, ge=1, le=20)
    try_again_gap_hours: int = Field(24, ge=1, le=168)
    # The most names in the mic's hint list (PLAN-V23 choice 1): sent to the speech service as
    # hints, most likely first, and used to fix a misheard name. Deepgram advises 20 to 50 and
    # Microsoft takes 500 at most; a long list can make a service hear names nobody said (TBC
    # after S1, the voice test).
    name_hints_max: int = Field(50, ge=5, le=200)
    # When someone else's call on a company reaches HubSpot, the company's owner gets an FYI task
    # (PLAN-V23 choice 8, T2-2): one per call, due that day, with a reminder. On to start (TBC with
    # Levi, W4: one per call, none, or one a day).
    notify_owner_calls: StrictBool = True

    # --- The AI helpers (PLAN-V35 Part 5, choices 31 to 38; core/ai_notes.py). Five small tasks
    # whose text Claude writes ahead and code checks and saves: no page asks Claude when it opens.
    # Each has a switch, off until Al-khair switches it on, and a cap for one Melbourne day, inside
    # the daily limit. The caps are small, from the plan's "What it costs" (all estimates, TBC):
    # about 2 to 3 US cents a weekly report, 1 to 1.5 a morning call list, 1.5 a Reporting note
    # and 2 to 4 a question, for about 10 people. 0 as a cap: the helper asks Claude nothing.
    ai_weekly_report_enabled: StrictBool = False
    ai_weekly_report_cap_usd: Decimal = Field(Decimal("1"), ge=Decimal("0"), le=Decimal("20"))
    ai_first_calls_enabled: StrictBool = False
    ai_first_calls_cap_usd: Decimal = Field(Decimal("0.50"), ge=Decimal("0"), le=Decimal("20"))
    ai_what_changed_enabled: StrictBool = False
    ai_what_changed_cap_usd: Decimal = Field(Decimal("0.50"), ge=Decimal("0"), le=Decimal("20"))
    ai_ask_numbers_enabled: StrictBool = False
    ai_ask_numbers_cap_usd: Decimal = Field(Decimal("1"), ge=Decimal("0"), le=Decimal("20"))
    ai_leads_worked_enabled: StrictBool = False
    ai_leads_worked_cap_usd: Decimal = Field(Decimal("0.50"), ge=Decimal("0"), le=Decimal("20"))
    # The weekly report's three questions (choice 33), as the rep reads them. A report keeps the
    # questions it was drafted with.
    weekly_report_question_wins: str = Field(
        "What were your wins this week?", min_length=3, max_length=200
    )
    weekly_report_question_help: str = Field(
        "Where do you need help?", min_length=3, max_length=200
    )
    weekly_report_question_focus: str = Field(
        "What is your focus next week?", min_length=3, max_length=200
    )
    # Who gets Monday's email with the team's numbers (A2, set at M3): Contour addresses, with a
    # comma between them. Blank, as it starts: nothing is sent.
    weekly_report_to: str | None = Field(None, max_length=300)
    # Their rows in Admin's AI tasks. Blank model: model_notes. Efforts fixed here, like the
    # Assistant's.
    model_weekly_report: ClaudeModel | None = "claude-sonnet-5-5"
    effort_weekly_report: ClaudeEffort = "medium"
    think_first_weekly_report: StrictBool = True
    max_tokens_weekly_report: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_first_calls: ClaudeModel | None = "claude-sonnet-5-5"
    effort_first_calls: ClaudeEffort = "low"
    think_first_first_calls: StrictBool = True
    max_tokens_first_calls: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    # Reporting's helpers (T5-4 to T5-6): what changed and leads that worked write a few lines
    # from code's own numbers; ask your numbers only picks a question from the fixed list, so it
    # starts on the quickest model.
    model_what_changed: ClaudeModel | None = "claude-sonnet-5-5"
    effort_what_changed: ClaudeEffort = "low"
    think_first_what_changed: StrictBool = True
    max_tokens_what_changed: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_ask_numbers: ClaudeModel | None = "claude-haiku-5-5"
    effort_ask_numbers: ClaudeEffort = "low"
    think_first_ask_numbers: StrictBool = True
    max_tokens_ask_numbers: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_leads_worked: ClaudeModel | None = "claude-sonnet-5-5"
    effort_leads_worked: ClaudeEffort = "low"
    think_first_leads_worked: StrictBool = True
    max_tokens_leads_worked: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    # The seven helpers of a rep's own week (PLAN-V41 choice 29, `REP_AI_TASKS`). Each has a
    # switch, off until Al-khair switches it on, and a cap for one Melbourne day, inside the daily
    # limit. The caps are the plan's "What it costs": US$5 a day together, and about US$15 to
    # US$25 a month for 10 people (estimates, TBC). 0 as a cap: the helper asks Claude nothing.
    ai_week_summary_enabled: StrictBool = False
    ai_week_summary_cap_usd: Decimal = Field(Decimal("1"), ge=Decimal("0"), le=Decimal("20"))
    ai_promises_enabled: StrictBool = False
    ai_promises_cap_usd: Decimal = Field(Decimal("1"), ge=Decimal("0"), le=Decimal("20"))
    ai_thank_you_enabled: StrictBool = False
    ai_thank_you_cap_usd: Decimal = Field(Decimal("0.50"), ge=Decimal("0"), le=Decimal("20"))
    ai_day_plan_enabled: StrictBool = False
    ai_day_plan_cap_usd: Decimal = Field(Decimal("1"), ge=Decimal("0"), le=Decimal("20"))
    ai_weekly_fill_enabled: StrictBool = False
    ai_weekly_fill_cap_usd: Decimal = Field(Decimal("0.50"), ge=Decimal("0"), le=Decimal("20"))
    ai_team_summary_enabled: StrictBool = False
    ai_team_summary_cap_usd: Decimal = Field(Decimal("0.50"), ge=Decimal("0"), le=Decimal("20"))
    ai_call_tips_enabled: StrictBool = False
    ai_call_tips_cap_usd: Decimal = Field(Decimal("0.50"), ge=Decimal("0"), le=Decimal("20"))
    # How long Plan my day keeps for a call, for an email and for any other task (choice 37,
    # TBC). Code uses them with the AI off too.
    plan_call_minutes: int = Field(10, ge=5, le=120)
    plan_email_minutes: int = Field(15, ge=5, le=120)
    plan_task_minutes: int = Field(30, ge=5, le=240)
    # Their rows in Admin's AI tasks. Blank model: model_notes. The summary and the tips weigh
    # several facts against each other, so they start at medium effort, and the rest at low.
    model_week_summary: ClaudeModel | None = "claude-sonnet-5-5"
    effort_week_summary: ClaudeEffort = "medium"
    think_first_week_summary: StrictBool = True
    max_tokens_week_summary: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_promises: ClaudeModel | None = "claude-sonnet-5-5"
    effort_promises: ClaudeEffort = "low"
    think_first_promises: StrictBool = True
    max_tokens_promises: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_thank_you: ClaudeModel | None = "claude-sonnet-5-5"
    effort_thank_you: ClaudeEffort = "low"
    think_first_thank_you: StrictBool = True
    max_tokens_thank_you: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_day_plan: ClaudeModel | None = "claude-sonnet-5-5"
    effort_day_plan: ClaudeEffort = "low"
    think_first_day_plan: StrictBool = True
    max_tokens_day_plan: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_weekly_fill: ClaudeModel | None = "claude-sonnet-5-5"
    effort_weekly_fill: ClaudeEffort = "low"
    think_first_weekly_fill: StrictBool = True
    max_tokens_weekly_fill: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_team_summary: ClaudeModel | None = "claude-sonnet-5-5"
    effort_team_summary: ClaudeEffort = "low"
    think_first_team_summary: StrictBool = True
    max_tokens_team_summary: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_call_tips: ClaudeModel | None = "claude-sonnet-5-5"
    effort_call_tips: ClaudeEffort = "medium"
    think_first_call_tips: StrictBool = True
    max_tokens_call_tips: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    # PLAN-V35 T6-8: sorting a rep's answer to "How did it go?" after a booked meeting. Its row
    # in Admin's AI tasks. Blank model: model_notes, as call notes. Its switch and its cap are
    # call notes' own (call_notes_ai_enabled, notes_cap_usd).
    model_meeting_follow_up: ClaudeModel | None = None
    effort_meeting_follow_up: ClaudeEffort = "medium"
    think_first_meeting_follow_up: StrictBool = True
    max_tokens_meeting_follow_up: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)

    # --- AI tasks (PLAN-V31 choice 11): Admin's AI tasks, one row for each kind of request to
    # Claude (core/ai_tasks.py; each project lists its own rows). Each row has its own four
    # settings, so a change to one task changes no other:
    # - model_<task> and effort_<task>: blank (None) follows the shared setting the task used
    #   before PLAN-V31, named below, so a deploy changes nothing until one is set.
    # - think_first_<task>: on (the default, as before), Claude thinks before it answers as much
    #   as it likes (adaptive). Off, Claude Sonnet 5.5 answers without thinking first, only
    #   between tool calls (`between_tools`), which the API takes at high effort or below; the
    #   Settings route refuses extra high and max then (core/ai_tasks.py). Other models always
    #   think, so the switch shows for Sonnet 5.5 only.
    # - max_tokens_<task>: the output limit. Blank follows the effort (OUTPUT_LIMITS in
    #   core/claude/client.py).
    # The deal review on the Deals tab. Blank: model_prep (then claude_model), and claude_effort.
    model_deal_review: ClaudeModel | None = None
    effort_deal_review: ClaudeEffort | None = None
    think_first_deal_review: StrictBool = True
    max_tokens_deal_review: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    # Call prep with the web check (step prep:web), and without it (prep:script: no web check, and
    # the second try). The morning search ahead uses both. Blank: as the deal review.
    model_prep_web: ClaudeModel | None = None
    effort_prep_web: ClaudeEffort | None = None
    think_first_prep_web: StrictBool = True
    max_tokens_prep_web: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_prep_script: ClaudeModel | None = None
    effort_prep_script: ClaudeEffort | None = None
    think_first_prep_script: StrictBool = True
    max_tokens_prep_script: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    # The pre-read's draft (meetings:form). Its model is model_meeting_form above. Its effort was
    # fixed in code at medium.
    effort_meeting_form: ClaudeEffort = "medium"
    think_first_meeting_form: StrictBool = True
    max_tokens_meeting_form: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    # Sorting a call note (notes:sort). Blank model: model_notes. Its effort was fixed at medium.
    model_call_notes: ClaudeModel | None = None
    effort_call_notes: ClaudeEffort = "medium"
    think_first_call_notes: StrictBool = True
    max_tokens_call_notes: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    # The Assistant's command (assistant:command). Blank model: model_notes. Its effort was fixed
    # at low.
    model_assistant: ClaudeModel | None = None
    effort_assistant: ClaudeEffort = "low"
    think_first_assistant: StrictBool = True
    max_tokens_assistant: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    # My accounts' monthly news check (account_news). Blank: as the deal review.
    model_account_news: ClaudeModel | None = None
    effort_account_news: ClaudeEffort | None = None
    think_first_account_news: StrictBool = True
    max_tokens_account_news: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    # The Lead Finder's discovery and its rivals search: model_discover and
    # claude_effort_discover above.
    think_first_discover: StrictBool = True
    max_tokens_discover: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    # The research's web searches (model_search), its answer form (model_extract) and Why now
    # (model_why). Blank effort: claude_effort_research, which all three shared before.
    effort_research: ClaudeEffort | None = None
    think_first_research: StrictBool = True
    max_tokens_research: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    effort_extract: ClaudeEffort | None = None
    think_first_extract: StrictBool = True
    max_tokens_extract: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    effort_why: ClaudeEffort | None = None
    think_first_why: StrictBool = True
    max_tokens_why: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)

    # --- The Dashboards' targets (PLAN-V30 T3-2, choice 5). Each is TBC with Levi (L2). A blank
    # target (None) shows no target line and no status on its card. Money is an exact decimal.
    # BD pipeline: the HubSpot team whose people are the BD reps (its name TBC; blank or not
    # found: everyone who made a call or booked a meeting counts), and each rep's targets.
    bd_team_name: str | None = Field(None, max_length=120)
    bd_target_first_meetings: int | None = Field(4, ge=0, le=100)  # a rep a month
    bd_target_calls: int | None = Field(14, ge=0, le=500)  # a rep a week
    bd_target_call_to_meeting_pct: int | None = Field(40, ge=0, le=100)
    # Sales pipeline (T4-2): the team's quarter, pipeline cover, win rate, and how much an open
    # deal counts toward the forecast by its stage.
    sales_target_quarter_aud: Decimal | None = Field(
        Decimal("1500000"), ge=Decimal("0"), le=Decimal("100000000")
    )
    sales_target_cover: Decimal | None = Field(Decimal("1.0"), ge=Decimal("0"), le=Decimal("10"))
    sales_target_win_rate_pct: int | None = Field(35, ge=0, le=100)
    sales_weight_early_pct: int = Field(20, ge=0, le=100)
    sales_weight_proposal_pct: int = Field(50, ge=0, le=100)
    sales_weight_negotiation_pct: int = Field(80, ge=0, le=100)
    # Two more numbers (PLAN-V31 choice 30), each TBC with Levi (L2) and on to start: Sales' value
    # at risk, the main line of "Deals gone quiet"; and BD's days from a lead's first call to its
    # first meeting, a note under the funnel. Off: the number is left out.
    sales_show_value_at_risk: StrictBool = True
    bd_show_days_to_first_meeting: StrictBool = True

    # --- Finance (PLAN-V35 Part 2). ---------------------------------------------------------------
    # A claim for more than this, in A$, is flagged "Over the limit" for the approver (choice 17).
    # A claim of exactly the limit isn't. A$500 to start, TBC in the side-by-side week. Its
    # ceiling is the `le` here: a typo of A$50,000 for A$500 still saves, A$5,000,000 doesn't.
    claim_limit_aud: Decimal = Field(Decimal("500"), ge=Decimal("0"), le=Decimal("100000"))
    # The Claims report's goal (T2-5): staff are paid back within this many days of sending a
    # claim. Blank: no target line and no status on the card. 7 to start, TBC.
    claims_days_to_repay_target: int | None = Field(7, ge=1, le=90)

    # --- Card coding (PLAN-V35 Part 3). -----------------------------------------------------------
    # The layout the export starts on (choice 24): Xero's or MYOB's. Both are built; the page can
    # make either.
    card_export_format: CardExportFormat = "xero"
    # A month's card statement is due on this working day (Monday to Friday) of the next month
    # (choice 25). The 5th to start, TBC in the side-by-side week. Public holidays aren't known.
    card_export_working_day: int = Field(5, ge=1, le=20)
    # Claude suggests an account code for each card line (choice 23). Off until Al-khair switches
    # it on; code's own rule (the same merchant as before) works either way. The cap is for one
    # Melbourne day, inside the daily limit: about US$0.25 a statement of 200 lines (estimate).
    ai_card_coding_enabled: StrictBool = False
    ai_card_coding_cap_usd: Decimal = Field(Decimal("1"), ge=Decimal("0"), le=Decimal("20"))
    # Its row in Admin's AI tasks. Blank model: the main model.
    model_card_coding: ClaudeModel | None = "claude-sonnet-5-5"
    effort_card_coding: ClaudeEffort = "low"
    think_first_card_coding: StrictBool = True
    max_tokens_card_coding: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)

    # --- Ops (PLAN-V35 Part 4). Both TBC in the side-by-side week. -----------------------------
    # "Jobs from won deals" makes a job for each Sales Pipeline deal won in the last this many
    # days that has none, so the first run doesn't fill Ops with years of old deals (choice 26).
    ops_won_deal_days: int = Field(90, ge=1, le=3650)
    # A variation waiting this many days or more is on its project manager's Today, and marks
    # Reporting's "Variations waiting" as Needs you.
    ops_variation_waiting_days: int = Field(14, ge=1, le=365)

    # --- Live voice (PLAN-V28). Off until Levi's OK and Al-khair's switch. ----------------------
    # Gemini 3.8 Live talks with the rep; our server carries the sound, so the key never leaves
    # it (choice 1). The key is a secret: never logged, never sent to the website. Empty: off.
    gemini_api_key: SecretStr | None = None
    # The server switch (choice 17), like browser_speech_ok: with it off, or with no key, live
    # voice is off for everyone. Same exact-text rule.
    live_voice_ok: StrictBool = False
    # May this person's likely names (company and people names) go to Google, as transcript hints
    # and in the instruction (choice 22, Levi's L2)? Off until he says yes. Same exact-text rule.
    live_voice_names_ok: StrictBool = False
    live_voice_model: LiveVoiceModel = "gemini-3.8-live"
    # Which Google service (choice 2, A2). agent_platform needs the project and the region.
    live_voice_service: LiveVoiceService = "gemini_api"
    live_voice_project: str | None = None  # a Google Cloud project id, for agent_platform
    live_voice_location: str | None = None  # its region, like us-central1
    # The month's limit can't be set above this on the Settings page (choice 18). US$5 while the
    # test key is in use. Env-only.
    hard_live_voice_month_cap_usd: Decimal = Field(
        Decimal("5"), ge=Decimal("0"), le=Decimal("1000")
    )
    # The month's limit (Melbourne months, TBC), on the Settings page: every talk together. US$4
    # to start (TBC). 0 turns live voice off for the month.
    live_voice_month_cap_usd: Decimal = Field(Decimal("4"), ge=Decimal("0"), le=Decimal("5"))
    # The limits (choice 20, all TBC). Env-only.
    live_voice_max_talks: int = Field(10, ge=1, le=50)  # talks at once on this backend
    live_voice_talk_minutes: int = Field(30, ge=1, le=120)  # one talk, from V to its end
    live_voice_tool_timeout_seconds: int = Field(20, ge=5, le=120)  # a tool call's answer
    # A backstop: nothing at all from the browser for this long ends the talk. The browser's own
    # quiet stop (2 minutes) normally comes first.
    live_voice_idle_minutes: int = Field(5, ge=1, le=60)
    # Whether Google's usage counts are running totals for a connection (true) or each message's
    # own (false, the default: each is added, which over-counts if they are totals, the safe
    # side). TBC at S1.
    live_voice_usage_totals: StrictBool = False

    # --- Calendar (PLAN-V35 Part 6, choices 39 to 44): apps/calendar ----------------------
    # One Microsoft app in Contour's Microsoft 365, with delegated permissions only
    # (Calendars.ReadWrite, User.Read and offline_access). Its three keys, and the key that
    # locks each person's saved sign-in (Fernet, at least 32 characters, with no fallback:
    # without it nobody can connect). Calendar is off until all four are set. Env-only.
    ms_tenant_id: str | None = None  # the directory (tenant) id: a GUID, or a domain name
    ms_client_id: str | None = None  # the application (client) id: a GUID
    ms_client_secret: SecretStr | None = None
    calendar_token_key: SecretStr | None = None
    # A person's working day, in their own time zone (their Outlook's, else Melbourne's), as
    # 24-hour times like 08:30. Free times fall inside it (choice 41). On the Settings page.
    calendar_day_start: str = Field("08:30", pattern=CLOCK_PATTERN, max_length=5)
    calendar_day_end: str = Field("17:30", pattern=CLOCK_PATTERN, max_length=5)
    # Minutes kept free before and after a meeting somewhere else (not online, not our office).
    calendar_travel_minutes: int = Field(30, ge=0, le=120)
    calendar_meeting_minutes: int = Field(60, ge=15, le=240)  # a new meeting's length
    # Whether a meeting booked here is also logged in HubSpot: the tick's starting value on the
    # booking card (choice 42). A5: off if HubSpot already logs Outlook meetings.
    calendar_log_to_hubspot: StrictBool = True
    # Our own office, as an event's place may name it: a meeting there needs no travel time.
    # A comma-separated list of words, matched in any case. TBC with Al-khair. Env-only.
    calendar_office_words: Annotated[list[str], NoDecode] = ["Contour"]

    # --- The Strategy meeting (PLAN-V38): apps/strategy_meeting ------------------------
    # The meeting's own (choice 6), also changed in its Meeting settings by a person with the
    # Run tick. They drive only the reminders, the drafts and Today: a meeting starts when
    # someone presses Start meeting (choice 7). The day and the time are Melbourne's, like the
    # schedules. Every two weeks: the meetings fall in the weeks an even number of weeks from
    # the week of `strategy_meeting_count_from` (weeks start on Monday). Blank: from the week
    # of 5 Jan 2026 (`cycle.COUNT_FROM`).
    strategy_meeting_day: MeetingDay = "tuesday"
    strategy_meeting_time: str = Field("09:00", pattern=CLOCK_PATTERN, max_length=5)
    strategy_meeting_every: MeetingEvery = "weekly"
    strategy_meeting_count_from: str | None = Field(None, pattern=DAY_PATTERN, max_length=10)
    # "Remind everyone the day before": Today's reminder to anyone with a project not ready.
    strategy_meeting_remind: StrictBool = True
    # Who also gets the minutes (picked by name in Meeting settings): their Contour addresses.
    # The minutes go only to an address that is a person's on the team, and only to Contour's.
    strategy_meeting_minutes_to: Annotated[list[str], NoDecode] = []
    # The field map (choice 5): a HubSpot deal field's internal name, or blank to keep the field
    # in Contour HQ. Every field starts kept in Contour HQ until S2 gives HubSpot's names. A deal's
    # stage and pipeline are never a field here (`_strategy_fields`).
    strategy_meeting_field_status: str | None = Field(
        None, pattern=HUBSPOT_FIELD_PATTERN, max_length=100
    )
    strategy_meeting_field_next_action: str | None = Field(
        None, pattern=HUBSPOT_FIELD_PATTERN, max_length=100
    )
    strategy_meeting_field_cr_rep: str | None = Field(
        None, pattern=HUBSPOT_FIELD_PATTERN, max_length=100
    )
    strategy_meeting_field_group: str | None = Field(
        None, pattern=HUBSPOT_FIELD_PATTERN, max_length=100
    )
    strategy_meeting_field_focus: str | None = Field(
        None, pattern=HUBSPOT_FIELD_PATTERN, max_length=100
    )
    strategy_meeting_field_rating: str | None = Field(
        None, pattern=HUBSPOT_FIELD_PATTERN, max_length=100
    )
    strategy_meeting_field_strategy_date: str | None = Field(
        None, pattern=HUBSPOT_FIELD_PATTERN, max_length=100
    )
    strategy_meeting_field_list: str | None = Field(
        None, pattern=HUBSPOT_FIELD_PATTERN, max_length=100
    )
    strategy_meeting_field_description: str | None = Field(
        None, pattern=HUBSPOT_FIELD_PATTERN, max_length=100
    )
    strategy_meeting_field_location: str | None = Field(
        None, pattern=HUBSPOT_FIELD_PATTERN, max_length=100
    )
    # The rules (choices 9 and 14), each TBC with Levi. "Set up Key projects" suggests open deals
    # of this value or more (A$2M). "Talk about these first" shows this many cards at most, for a
    # date that passed, a date that moved this many times, this many weeks with no activity, no
    # next action, or a late action.
    strategy_meeting_min_value_aud: Decimal = Field(
        Decimal("2000000"), ge=Decimal("0"), le=Decimal("1000000000")
    )
    strategy_meeting_first_cards: int = Field(4, ge=1, le=12)
    strategy_meeting_quiet_weeks: int = Field(3, ge=1, le=26)
    strategy_meeting_moved_times: int = Field(2, ge=2, le=10)
    # The minutes and the reminders name the projects, as today's team email does (choice 22).
    # Off: they give counts and a link instead.
    strategy_meeting_project_names_in_emails: StrictBool = True
    # The ten AI tasks (choice 43): each one's switch, off until Al-khair switches it on, and its
    # cap for one Melbourne day, inside the daily limit (all estimates, TBC at M1). Every screen
    # works with them off. 1 the drafts, 2 the question to ask, 3 the meeting's notes, minutes and
    # transcript, 4 the win plan, 5 keep Actions honest, 6 news (web search: the lowest cap),
    # 7 keep the list right, 8 the handover note, 9 a head start, 10 the realistic total.
    ai_strategy_drafts_enabled: StrictBool = False
    ai_strategy_drafts_cap_usd: Decimal = Field(Decimal("1"), ge=Decimal("0"), le=Decimal("20"))
    ai_strategy_question_enabled: StrictBool = False
    ai_strategy_question_cap_usd: Decimal = Field(
        Decimal("0.50"), ge=Decimal("0"), le=Decimal("20")
    )
    ai_strategy_notes_enabled: StrictBool = False
    ai_strategy_notes_cap_usd: Decimal = Field(Decimal("2"), ge=Decimal("0"), le=Decimal("20"))
    ai_strategy_win_plan_enabled: StrictBool = False
    ai_strategy_win_plan_cap_usd: Decimal = Field(Decimal("1"), ge=Decimal("0"), le=Decimal("20"))
    ai_strategy_honest_enabled: StrictBool = False
    ai_strategy_honest_cap_usd: Decimal = Field(Decimal("0.50"), ge=Decimal("0"), le=Decimal("20"))
    ai_strategy_news_enabled: StrictBool = False
    ai_strategy_news_cap_usd: Decimal = Field(Decimal("0.25"), ge=Decimal("0"), le=Decimal("20"))
    ai_strategy_list_check_enabled: StrictBool = False
    ai_strategy_list_check_cap_usd: Decimal = Field(Decimal("1"), ge=Decimal("0"), le=Decimal("20"))
    ai_strategy_handover_enabled: StrictBool = False
    ai_strategy_handover_cap_usd: Decimal = Field(
        Decimal("0.50"), ge=Decimal("0"), le=Decimal("20")
    )
    ai_strategy_head_start_enabled: StrictBool = False
    ai_strategy_head_start_cap_usd: Decimal = Field(
        Decimal("0.50"), ge=Decimal("0"), le=Decimal("20")
    )
    ai_strategy_total_enabled: StrictBool = False
    ai_strategy_total_cap_usd: Decimal = Field(Decimal("0.50"), ge=Decimal("0"), le=Decimal("20"))
    # Their rows in Admin's AI tasks. Blank model: model_notes. Each on Claude Sonnet 5.5 to
    # start, at medium effort where the text is longer and low where it is a line or two.
    model_strategy_drafts: ClaudeModel | None = "claude-sonnet-5-5"
    effort_strategy_drafts: ClaudeEffort = "medium"
    think_first_strategy_drafts: StrictBool = True
    max_tokens_strategy_drafts: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_strategy_question: ClaudeModel | None = "claude-sonnet-5-5"
    effort_strategy_question: ClaudeEffort = "low"
    think_first_strategy_question: StrictBool = True
    max_tokens_strategy_question: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_strategy_notes: ClaudeModel | None = "claude-sonnet-5-5"
    effort_strategy_notes: ClaudeEffort = "medium"
    think_first_strategy_notes: StrictBool = True
    max_tokens_strategy_notes: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_strategy_win_plan: ClaudeModel | None = "claude-sonnet-5-5"
    effort_strategy_win_plan: ClaudeEffort = "medium"
    think_first_strategy_win_plan: StrictBool = True
    max_tokens_strategy_win_plan: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_strategy_honest: ClaudeModel | None = "claude-sonnet-5-5"
    effort_strategy_honest: ClaudeEffort = "low"
    think_first_strategy_honest: StrictBool = True
    max_tokens_strategy_honest: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_strategy_news: ClaudeModel | None = "claude-sonnet-5-5"
    effort_strategy_news: ClaudeEffort = "low"
    think_first_strategy_news: StrictBool = True
    max_tokens_strategy_news: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_strategy_list_check: ClaudeModel | None = "claude-sonnet-5-5"
    effort_strategy_list_check: ClaudeEffort = "medium"
    think_first_strategy_list_check: StrictBool = True
    max_tokens_strategy_list_check: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_strategy_handover: ClaudeModel | None = "claude-sonnet-5-5"
    effort_strategy_handover: ClaudeEffort = "medium"
    think_first_strategy_handover: StrictBool = True
    max_tokens_strategy_handover: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_strategy_head_start: ClaudeModel | None = "claude-sonnet-5-5"
    effort_strategy_head_start: ClaudeEffort = "low"
    think_first_strategy_head_start: StrictBool = True
    max_tokens_strategy_head_start: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)
    model_strategy_total: ClaudeModel | None = "claude-sonnet-5-5"
    effort_strategy_total: ClaudeEffort = "low"
    think_first_strategy_total: StrictBool = True
    max_tokens_strategy_total: int | None = Field(None, ge=TASK_LIMIT_MIN, le=TASK_LIMIT_MAX)

    # --- Validators --------------------------------------------------------------------

    @field_validator(
        "hubspot_names_to_claude_ok",
        "hubspot_names_to_signalhire_ok",
        "coresignal_hubspot_ok",
        "coresignal_alerts_enabled",
        "contacts_on_click_ok",
        "browser_speech_ok",
        "sign_in_records_ok",
        "hubspot_write_enabled",
        "auth_required",
        "session_cookie_secure",
        "server_mode",
        "demo_mode",  # PLAN-V39 choice 5
        *DEMO_SWITCHES,  # PLAN-V39 choice 10
        "property_daily_enabled",
        "arealytics_enabled",
        "property_daily_to_claude_ok",
        "arealytics_to_claude_ok",
        "call_notes_enabled",
        "call_notes_ai_enabled",
        "meeting_forms_enabled",
        "meeting_note_on_meeting",
        "notify_owner_calls",
        "live_voice_ok",
        "live_voice_names_ok",
        "live_voice_usage_totals",
        "calendar_log_to_hubspot",
        # PLAN-V31 choice 11: each AI task's Think first
        "think_first_deal_review",
        "think_first_prep_web",
        "think_first_prep_script",
        "think_first_meeting_form",
        "think_first_call_notes",
        "think_first_assistant",
        "think_first_account_news",
        "think_first_discover",
        "think_first_research",
        "think_first_extract",
        "think_first_why",
        # PLAN-V35 choice 38: the AI helpers' switches, and their two AI task rows
        "ai_weekly_report_enabled",
        "ai_first_calls_enabled",
        "ai_what_changed_enabled",
        "ai_ask_numbers_enabled",
        "ai_leads_worked_enabled",
        "think_first_weekly_report",
        "think_first_first_calls",
        "think_first_what_changed",
        "think_first_ask_numbers",
        "think_first_leads_worked",
        # PLAN-V41 choice 29: the seven helpers' switches and their AI task rows
        *(f"ai_{task}_enabled" for task in REP_AI_TASKS),
        *(f"think_first_{task}" for task in REP_AI_TASKS),
        "think_first_meeting_follow_up",
        "ai_card_coding_enabled",  # PLAN-V35 choice 23
        "think_first_card_coding",
        # PLAN-V39 T4-3: the demo's runner starts these three on. Without this the server's
        # own text for one stopped the backend at its start, so no server could hold one.
        "why_now_enabled",
        "prep_enabled",
        "deal_review_enabled",
        mode="before",
    )
    @classmethod
    def _exact_bool(cls, value: Any) -> Any:
        """The env gives text. Only 'true' and 'false' become a bool. StrictBool checks the rest."""
        if isinstance(value, str):
            text = value.strip().lower()
            if text in ("true", "false"):
                return text == "true"
        return value

    @field_validator("hubspot_api_version")
    @classmethod
    def _hubspot_version(cls, value: str) -> str:
        # It goes into every request path, so it must be a date version or v3.
        version = value.strip()
        if version != "v3" and not re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])", version):
            raise ValueError("hubspot_api_version must be a date version like 2026-09, or v3")
        return version

    @field_validator("public_origin")
    @classmethod
    def _public_origin(cls, value: str | None) -> str | None:
        return None if value is None else _clean_public_origin(value)

    @field_validator(
        "coresignal_alerts_secret",
        "signalhire_callback_secret",
        "abn_lookup_guid",
        "people_password_key",
        "ms_client_secret",
        "calendar_token_key",
        mode="before",
    )
    @classmethod
    def _blank_secret_is_not_set(cls, value: Any) -> Any:
        """Empty is none. A secret's shape is checked where it is used (core/coresignal/alerts.py),
        or not at all (ABN Lookup's GUID: the ABR says whether it knows it), so no settings error
        can ever repeat it: one too short or with other characters opens nothing."""
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("trusted_proxies", mode="before")
    @classmethod
    def _split_proxies(cls, value: Any) -> Any:
        """The env gives text: a comma-separated list (or a JSON list, as other list settings)."""
        if isinstance(value, str):
            text = value.strip()
            if text.startswith("["):
                try:
                    return json.loads(text)
                except json.JSONDecodeError as error:
                    raise ValueError("trusted_proxies isn't a valid list") from error
            return [part for part in re.split(r"[,\s]+", text) if part]
        return value

    @field_validator("lead_finder_notify_emails", mode="before")
    @classmethod
    def _split_emails(cls, value: Any) -> Any:
        """A comma-separated list (or a JSON list), like trusted_proxies."""
        if isinstance(value, str):
            text = value.strip()
            if text.startswith("["):
                try:
                    return json.loads(text)
                except json.JSONDecodeError as error:
                    raise ValueError("lead_finder_notify_emails isn't a valid list") from error
            return [part for part in re.split(r"[,;\s]+", text) if part]
        return value

    @field_validator("lead_finder_notify_emails")
    @classmethod
    def _emails(cls, value: list[str]) -> list[str]:
        cleaned = list(dict.fromkeys(address.strip().lower() for address in value if address))
        for address in cleaned:
            if not re.fullmatch(r"[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+", address):
                raise ValueError("lead_finder_notify_emails has something that isn't an address")
        return cleaned

    @field_validator("internal_email_domains", mode="before")
    @classmethod
    def _split_domains(cls, value: Any) -> Any:
        """A comma-separated list (or a JSON list), like lead_finder_notify_emails."""
        if isinstance(value, str):
            text = value.strip()
            if text.startswith("["):
                try:
                    return json.loads(text)
                except json.JSONDecodeError as error:
                    raise ValueError("internal_email_domains isn't a valid list") from error
            return [part for part in re.split(r"[,;\s]+", text) if part]
        return value

    @field_validator("internal_email_domains")
    @classmethod
    def _domains(cls, value: list[str]) -> list[str]:
        """Plain domains, like contourinteriors.com.au: lower case, no @, no dot at either end."""
        cleaned = list(dict.fromkeys(item.strip().lower().removeprefix("@") for item in value))
        for domain in cleaned:
            if not PLAIN_DOMAIN.fullmatch(domain):
                raise ValueError("internal_email_domains has something that isn't a plain domain")
        return cleaned

    @field_validator("email_from", "app_url")
    @classmethod
    def _blank_is_none(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None

    @field_validator("weekly_report_to")
    @classmethod
    def _weekly_report_addresses(cls, value: str | None) -> str | None:
        """Plain addresses with a comma between them, each once, or blank. Whether each is a
        Contour address is checked when the email goes (`only_internal`)."""
        if value is None or not value.strip():
            return None
        parts = [part.strip() for part in re.split(r"[,;\s]+", value) if part.strip()]
        for address in parts:
            if not re.fullmatch(r"[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+", address):
                raise ValueError("Give email addresses with a comma between them.")
        return ", ".join(dict.fromkeys(parts))

    @field_validator(
        "weekly_report_question_wins",
        "weekly_report_question_help",
        "weekly_report_question_focus",
    )
    @classmethod
    def _one_line_question(cls, value: str) -> str:
        return " ".join(value.split())

    @field_validator("trusted_proxies")
    @classmethod
    def _proxy_addresses(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(_clean_proxy(entry) for entry in value))

    @field_validator("client_ip_header")
    @classmethod
    def _client_ip_header_name(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        name = value.strip().lower()
        if name in FORGEABLE_ADDRESS_HEADERS:
            raise ValueError(
                f"client_ip_header can't be {name}: a visitor can write it. Behind a proxy of your "
                "own with a fixed address, use TRUSTED_PROXIES instead"
            )
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,62}", name):
            raise ValueError("client_ip_header must be a header name, like do-connecting-ip")
        return name

    @field_validator("first_admin_email", "first_admin_username", "first_admin_name")
    @classmethod
    def _blank_is_not_set(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None

    @field_validator("first_admin_password", mode="before")
    @classmethod
    def _blank_password_is_not_set(cls, value: Any) -> Any:
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator(
        "property_daily_username",
        "property_daily_password",
        "arealytics_username",
        "arealytics_password",
        mode="before",
    )
    @classmethod
    def _blank_login_is_not_set(cls, value: Any) -> Any:
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("gemini_api_key", mode="before")
    @classmethod
    def _blank_key_is_not_set(cls, value: Any) -> Any:
        """An empty key is no key (the tests blank it). Spaces around a pasted key are dropped."""
        if isinstance(value, str):
            return value.strip() or None
        return value

    @field_validator("live_voice_project", "live_voice_location", mode="before")
    @classmethod
    def _blank_place_is_not_set(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.strip().lower() or None
        return value

    @field_validator("live_voice_project")
    @classmethod
    def _gcp_project(cls, value: str | None) -> str | None:
        if value is not None and not GCP_PROJECT.fullmatch(value):
            raise ValueError(
                "live_voice_project must be a Google Cloud project id: 6 to 30 lower case "
                "letters, digits and dashes, starting with a letter"
            )
        return value

    @field_validator("live_voice_location")
    @classmethod
    def _gcp_location(cls, value: str | None) -> str | None:
        if value is not None and not GCP_LOCATION.fullmatch(value):
            raise ValueError("live_voice_location must be a Google Cloud region, like us-central1")
        return value

    @field_validator("source_page_wait_seconds", mode="before")
    @classmethod
    def _split_wait(cls, value: Any) -> Any:
        """The env gives text: two numbers, like 4,9 (or a JSON list, like [4, 9])."""
        if isinstance(value, str):
            return [part for part in re.split(r"[,\s\[\]]+", value.strip()) if part]
        return value

    @field_validator("source_page_wait_seconds")
    @classmethod
    def _wait_is_a_slow_range(cls, value: tuple[float, float]) -> tuple[float, float]:
        shortest, longest = value
        if not 1 <= shortest <= longest <= 120:
            raise ValueError(
                "source_page_wait_seconds is two numbers of seconds, like 4,9: the shortest "
                "first, at least 1, and at most 120"
            )
        return value

    @field_validator("cors_origins")
    @classmethod
    def _loopback_origins(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(_clean_origin(origin) for origin in value))

    @field_validator("api_host")
    @classmethod
    def _loopback_host(cls, value: str) -> str:
        host = value.strip().lower()
        if host not in API_HOSTS:
            raise ValueError("api_host must be 127.0.0.1 or localhost. It is not for a network.")
        return host

    @field_validator("langgraph_schema")
    @classmethod
    def _schema_name(cls, value: str) -> str:
        # It goes into SQL and into a connection option, so it must be a plain name.
        name = value.strip()
        if not re.fullmatch(r"[a-z][a-z0-9_]{0,62}", name):
            raise ValueError(
                "langgraph_schema must be lowercase letters, digits and underscores, "
                "starting with a letter, at most 63 characters"
            )
        # LangGraph makes its own tables here, so the schema must be one nothing else uses.
        if name in RESERVED_SCHEMAS or name.startswith("pg_"):
            raise ValueError(
                "langgraph_schema needs a schema of its own. It can't be public, core, "
                "lead_finder, information_schema, or a name that starts with pg_"
            )
        return name

    @model_validator(mode="after")
    def _demo_mode_needs_its_folder(self) -> "Settings":
        """Live's image can't run the demo (PLAN-V39 choice 6): the demo's runner, its start-up
        checks and its stand-ins live in the demo/ folder, which that image leaves out. So
        DEMO_MODE where the folder is missing refuses to start, rather than serve a "demo" with
        the real Claude and HubSpot behind it."""
        if self.demo_mode and not demo_folder_there():
            raise ValidationError.from_exception_data(
                "Settings",
                [
                    InitErrorDetails(
                        type=PydanticCustomError(
                            "demo_mode",
                            "{message}",
                            {
                                "message": "DEMO_MODE is on, but this image has no demo/ "
                                "folder: it is not the demo site's image. Remove DEMO_MODE."
                            },
                        ),
                        loc=("demo_mode",),
                        input=self.demo_mode,
                    )
                ],
            )
        return self

    @model_validator(mode="after")
    def _demo_mode_sets_what_keeps_it_safe(self) -> "Settings":
        """On the demo site nothing reads a real page or reaches a paid service (PLAN-V39 choice
        8): each switch in `DEMO_OFF` reads as off, from the server's settings or saved on the
        Settings page. The Settings page also refuses to switch one on (core.prefs.service).

        And sign-in is on (choice 13): the demo site is on the internet, so it is never served
        without it, whatever AUTH_REQUIRED says."""
        if self.demo_mode:
            for name in DEMO_OFF:
                setattr(self, name, False)
            self.auth_required = True
        return self

    @model_validator(mode="after")
    def _the_demos_switches_are_the_demos_only(self) -> "Settings":
        """Without demo mode no project is ever hidden (PLAN-V39 choice 10): each of the demo's
        switches reads as on, whatever the server's settings say."""
        if not self.demo_mode:
            for name in DEMO_SWITCHES:
                setattr(self, name, True)
        return self

    @model_validator(mode="after")
    def _server_mode_is_whole(self) -> "Settings":
        """Server mode refuses to start with a missing or unsafe piece, and turns on what it needs.

        What it needs must not be contradicted: AUTH_REQUIRED=false, SESSION_COOKIE_SECURE=false
        or AUTO_MIGRATE=true in .env is refused rather than quietly overruled, so nobody believes
        a setting they wrote is in force. (The origin is already known to be https if it is there.)
        """
        if not self.server_mode and self.client_ip_header is not None:
            raise ValidationError.from_exception_data(
                "Settings",
                [
                    InitErrorDetails(
                        type=PydanticCustomError(
                            "server_mode",
                            "{message}",
                            {
                                "message": "CLIENT_IP_HEADER only works with SERVER_MODE=true: it "
                                "says whose word is taken for a visitor's address on a server."
                            },
                        ),
                        loc=("client_ip_header",),
                        input=self.client_ip_header,
                    )
                ],
            )
        if not self.server_mode:
            return self
        asked = self.model_fields_set
        problems: list[tuple[str, str]] = []
        if self.public_origin is None:
            problems.append(
                (
                    "public_origin",
                    "SERVER_MODE needs PUBLIC_ORIGIN: the https address of the website, like "
                    "https://hq.contourinteriors.com.au",
                )
            )
        if self.trusted_proxies and self.client_ip_header:
            problems.append(
                (
                    "client_ip_header",
                    "Use TRUSTED_PROXIES (behind a proxy with a fixed address, like Caddy) or "
                    "CLIENT_IP_HEADER (behind App Platform), not both.",
                )
            )
        elif not self.trusted_proxies and not self.client_ip_header:
            problems.append(
                (
                    "trusted_proxies",
                    "SERVER_MODE needs TRUSTED_PROXIES: the address of the proxy that passes on "
                    "the client's IP address, like 172.18.0.0/16. Without it every visitor looks "
                    "like the proxy, and the limit on tries from one IP address would lock "
                    "everyone out together. Behind DigitalOcean App Platform, set "
                    "CLIENT_IP_HEADER=do-connecting-ip instead.",
                )
            )
        if "auth_required" in asked and not self.auth_required:
            problems.append(
                ("auth_required", "SERVER_MODE always requires sign-in. Remove AUTH_REQUIRED=false")
            )
        if "session_cookie_secure" in asked and not self.session_cookie_secure:
            problems.append(
                (
                    "session_cookie_secure",
                    "SERVER_MODE always uses a Secure cookie. Remove SESSION_COOKIE_SECURE=false",
                )
            )
        if "auto_migrate" in asked and self.auto_migrate:
            problems.append(
                (
                    "auto_migrate",
                    "SERVER_MODE doesn't change the database at start: the migrate step runs "
                    "first. Remove AUTO_MIGRATE=true",
                )
            )
        if problems:
            raise ValidationError.from_exception_data(
                "Settings",
                [
                    InitErrorDetails(
                        type=PydanticCustomError("server_mode", "{message}", {"message": text}),
                        loc=(field,),
                        input=getattr(self, field),
                    )
                    for field, text in problems
                ],
            )
        self.auth_required = True
        self.session_cookie_secure = True
        self.auto_migrate = False
        return self

    @model_validator(mode="after")
    def _a_verifying_sslmode_has_its_certificate(self) -> "Settings":
        if (
            self.postgres_sslmode in ("verify-ca", "verify-full")
            and self.postgres_sslrootcert is None
        ):
            raise ValueError(
                f"POSTGRES_SSLMODE={self.postgres_sslmode} needs POSTGRES_SSLROOTCERT: the path of "
                "the database's CA certificate file"
            )
        return self

    @model_validator(mode="after")
    def _the_agent_platform_has_its_place(self) -> "Settings":
        """Live voice on the Agent Platform needs the project and its region (PLAN-V28 T1-1): its
        address and the model's name are made from them. One missing stops the backend from
        starting, with the reason, rather than failing at the first talk."""
        if self.live_voice_service != "agent_platform":
            return self
        missing = [
            name
            for name, value in (
                ("live_voice_project", self.live_voice_project),
                ("live_voice_location", self.live_voice_location),
            )
            if value is None
        ]
        if missing:
            raise ValidationError.from_exception_data(
                "Settings",
                [
                    InitErrorDetails(
                        type=PydanticCustomError(
                            "live_voice_service",
                            "{message}",
                            {
                                "message": "LIVE_VOICE_SERVICE=agent_platform needs "
                                "LIVE_VOICE_PROJECT (the Google Cloud project id) and "
                                "LIVE_VOICE_LOCATION (its region, like us-central1). Set both, "
                                "or use LIVE_VOICE_SERVICE=gemini_api."
                            },
                        ),
                        loc=(name,),
                        input=None,
                    )
                    for name in missing
                ],
            )
        return self

    @model_validator(mode="after")
    def _the_waits_come_before_the_lock(self) -> "Settings":
        if self.login_free_tries >= self.login_lock_tries:
            raise ValueError(
                "login_free_tries must be below login_lock_tries, or the waits would never start"
            )
        return self

    @model_validator(mode="after")
    def _browser_speech_waits_for_its_ok(self) -> "Settings":
        """The browser's own speech service sends each rep's voice to Google or Microsoft, so the
        mic uses it only while browser_speech_ok is on (Levi's OK, PLAN-V18). Until then
        voice_tool browser_service, from .env or saved on the Settings page, reads as
        browser_model: a free model on the device, where the voice never leaves it. Every reader
        gets the safe value. The Settings page refuses to save it (core.prefs.service)."""
        if self.voice_tool == "browser_service" and not self.browser_speech_ok:
            self.voice_tool = "browser_model"
        return self

    @field_validator("ms_tenant_id", "ms_client_id", mode="before")
    @classmethod
    def _blank_microsoft_id_is_not_set(cls, value: Any) -> Any:
        return value.strip() or None if isinstance(value, str) else value

    @field_validator("ms_tenant_id")
    @classmethod
    def _microsoft_tenant(cls, value: str | None) -> str | None:
        """It goes into Microsoft's sign-in address, so nothing but a GUID or a domain may."""
        if value is not None and not MS_TENANT.fullmatch(value):
            raise ValueError(
                "ms_tenant_id must be the directory (tenant) id from Microsoft Entra: a GUID, or "
                "a domain like contourinteriors.onmicrosoft.com"
            )
        return value

    @field_validator("ms_client_id")
    @classmethod
    def _microsoft_client(cls, value: str | None) -> str | None:
        if value is not None and not MS_GUID.fullmatch(value):
            raise ValueError("ms_client_id must be the application (client) id: a GUID")
        return value.lower() if value is not None else None

    @field_validator("calendar_office_words", mode="before")
    @classmethod
    def _split_office_words(cls, value: Any) -> Any:
        """A comma-separated list (or a JSON list). A word may hold spaces, like "Level 5"."""
        if isinstance(value, str):
            text = value.strip()
            if text.startswith("["):
                try:
                    return json.loads(text)
                except json.JSONDecodeError as error:
                    raise ValueError("calendar_office_words isn't a valid list") from error
            return [part.strip() for part in text.split(",") if part.strip()]
        return value

    @field_validator("calendar_office_words")
    @classmethod
    def _office_words(cls, value: list[str]) -> list[str]:
        cleaned = list(dict.fromkeys(" ".join(word.split()) for word in value if word.strip()))
        if len(cleaned) > 10 or any(len(word) > 60 for word in cleaned):
            raise ValueError("calendar_office_words takes up to 10 words of 60 characters each")
        return cleaned

    @model_validator(mode="after")
    def _the_working_day_ends_after_it_starts(self) -> "Settings":
        """Calendar's working hours (PLAN-V35 choice 41): the day must have room for a meeting of
        the set length, or no free time could ever be found. Both settings are named, so the
        Settings page shows the words beside the one a person changed."""
        keys = ("calendar_day_start", "calendar_day_end", "calendar_meeting_minutes")
        room = clock_minutes(self.calendar_day_end) - clock_minutes(self.calendar_day_start)
        if room < self.calendar_meeting_minutes:
            text = (
                f"The working day ({self.calendar_day_start} to {self.calendar_day_end}) must be "
                f"at least as long as a meeting ({self.calendar_meeting_minutes} minutes)."
            )
            raise ValidationError.from_exception_data(
                "Settings",
                [
                    InitErrorDetails(
                        type=PydanticCustomError("day_too_short", "{message}", {"message": text}),
                        loc=(key,),
                        input=getattr(self, key),
                    )
                    for key in keys
                ],
            )
        return self

    @field_validator("strategy_meeting_minutes_to", mode="before")
    @classmethod
    def _split_minutes_to(cls, value: Any) -> Any:
        """A comma-separated list (or a JSON list), like lead_finder_notify_emails."""
        if isinstance(value, str):
            text = value.strip()
            if text.startswith("["):
                try:
                    return json.loads(text)
                except json.JSONDecodeError as error:
                    raise ValueError("This isn't a list of addresses.") from error
            return [part for part in re.split(r"[,;\s]+", text) if part]
        return value

    @field_validator("strategy_meeting_minutes_to")
    @classmethod
    def _minutes_to(cls, value: list[str]) -> list[str]:
        cleaned = list(dict.fromkeys(address.strip().lower() for address in value if address))
        for address in cleaned:
            if not re.fullmatch(r"[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+", address):
                raise ValueError("Something here isn't an email address.")
        if len(cleaned) > 20:
            raise ValueError("Use 20 addresses at most.")
        return cleaned

    @field_validator("strategy_meeting_count_from")
    @classmethod
    def _a_real_day(cls, value: str | None) -> str | None:
        """2026-02-31 fits the pattern but is no day."""
        if value is not None:
            try:
                date.fromisoformat(value)
            except ValueError:
                raise ValueError("This isn't a real day. Use a day like 2026-12-15.") from None
        return value

    @model_validator(mode="after")
    def _strategy_fields(self) -> "Settings":
        """The Strategy meeting's field map (PLAN-V38 choice 5): it never names a deal's stage or
        pipeline (choice 12: Contour HQ never moves a deal), nor another of the deal's own fields
        (`DEAL_OWN_FIELDS`), and two of the tab's fields never share one HubSpot field, or saving
        one would write over the other. Each field in a problem is named, so the Settings page
        shows the words beside it."""
        problems: list[tuple[str, str]] = []
        seen: dict[str, str] = {}
        for setting in STRATEGY_FIELDS.values():
            name = getattr(self, setting)
            if name is None:
                continue
            if name in NEVER_MAPPED:
                problems.append((setting, f"{name} is the deal's stage or pipeline: never mapped."))
            elif name in DEAL_OWN_FIELDS:
                text = (
                    f"{name} is one of the deal's own fields, like its name, owner, amount or "
                    "close date: never mapped."
                )
                problems.append((setting, text))
            elif name in seen:
                text = f"{name} is mapped twice. Each HubSpot field holds one of the tab's fields."
                problems += [(seen[name], text), (setting, text)]
            else:
                seen[name] = setting
        if problems:
            raise ValidationError.from_exception_data(
                "Settings",
                [
                    InitErrorDetails(
                        type=PydanticCustomError("field_map", "{message}", {"message": text}),
                        loc=(setting,),
                        input=getattr(self, setting),
                    )
                    for setting, text in problems
                ],
            )
        return self

    @model_validator(mode="after")
    def _reserves_fit_their_caps(self) -> "Settings":
        """A reserve bigger than the cap it is held from would make every request fail.

        Each error names every setting involved, so the Settings page can show it beside the
        one a person just changed: a lone lower `company_cap_usd` is refused here, not
        accepted and then failing at the first request. Both rules are checked together, so
        one answer lists every problem.
        """
        problems: list[tuple[str, tuple[str, ...]]] = []
        if self.request_reserve_usd > self.company_cap_usd:
            message = (
                f"request_reserve_usd ({_usd(self.request_reserve_usd)}) is more than "
                f"company_cap_usd ({_usd(self.company_cap_usd)}), so no request could start. "
                "Lower the reserve or raise the cap."
            )
            problems.append((message, ("request_reserve_usd", "company_cap_usd")))
        room = discovery_cap_usd(self.run_cap_usd, self.discovery_share)
        if self.slice_reserve_usd > room:
            message = (
                f"slice_reserve_usd ({_usd(self.slice_reserve_usd)}) is more than discovery may "
                f"spend in a run ({_usd(room)}: discovery_share {self.discovery_share:g} of "
                f"run_cap_usd {_usd(self.run_cap_usd)}), so no discovery request could start. "
                "Lower the reserve, or raise the run cap or the discovery share."
            )
            problems.append((message, ("slice_reserve_usd", "run_cap_usd", "discovery_share")))
        if problems:
            raise ValidationError.from_exception_data(
                "Settings",
                [
                    InitErrorDetails(
                        type=PydanticCustomError("reserve_too_big", "{message}", {"message": text}),
                        loc=(field,),
                        input=getattr(self, field),
                    )
                    for text, fields in problems
                    for field in fields
                ],
            )
        return self

    # --- Helpers -----------------------------------------------------------------------

    @property
    def listen_host(self) -> str:
        """Where the backend listens: this computer only, unless it is a server (inside its
        container, where only the proxy can reach it)."""
        return "0.0.0.0" if self.server_mode else self.api_host

    @property
    def public_host(self) -> str | None:
        """The host name of `public_origin`, in lower case, or None."""
        return urlsplit(self.public_origin).hostname if self.public_origin else None

    @property
    def calendar_missing(self) -> tuple[str, ...]:
        """Which of Calendar's four keys aren't set (PLAN-V35 choice 39), by their names in the
        server's settings, for Admin's Health row. A locking key under 32 characters counts as
        not set: it never falls back to a key someone could guess."""
        key = self.calendar_token_key
        secret = self.ms_client_secret
        found = (
            ("MS_TENANT_ID", bool(self.ms_tenant_id)),
            ("MS_CLIENT_ID", bool(self.ms_client_id)),
            ("MS_CLIENT_SECRET", secret is not None and bool(secret.get_secret_value().strip())),
            (
                "CALENDAR_TOKEN_KEY",
                key is not None and len(key.get_secret_value().strip()) >= CALENDAR_KEY_MIN,
            ),
        )
        return tuple(name for name, there in found if not there)

    @property
    def calendar_ready(self) -> bool:
        """Calendar is set up on this server: the Microsoft app's three keys and the locking key
        are set, and the Calendar project is loaded. Each person still connects their own."""
        return not self.calendar_missing and "calendar" in self.apps

    @property
    def live_voice_ready(self) -> bool:
        """Live voice may run on this server (PLAN-V28 choice 17): the switch is on, the key is
        there, and the Companies project (whose Assistant it is) is loaded. A person also needs
        their own switch and V's tick."""
        return self.live_voice_ok and self.gemini_api_key is not None and "companies" in self.apps

    def database_url(self, database: str | None = None) -> str:
        """The SQLAlchemy address for psycopg 3. Works for both sync and async engines."""
        password = quote(self.postgres_password.get_secret_value(), safe="")
        name = database or self.postgres_db
        address = (
            f"postgresql+psycopg://{self.postgres_user}:{password}"
            f"@{self.postgres_host}:{self.postgres_port}/{name}"
        )
        options: list[str] = []
        if self.postgres_sslmode is not None:
            options.append(f"sslmode={self.postgres_sslmode}")
        if self.postgres_sslrootcert is not None:
            options.append(f"sslrootcert={quote(str(self.postgres_sslrootcert), safe='/')}")
        return f"{address}?{'&'.join(options)}" if options else address

    def psycopg_conninfo(self, database: str | None = None, **options: str | int | None) -> str:
        """A libpq connection string for psycopg (the checkpoint pool, the advisory lock).

        Built in keyword form, so a password with spaces or quotes is escaped correctly. It
        holds the password: never log it, and never put it in an error or an event.
        """
        params: dict[str, str | int | None] = {
            "host": self.postgres_host,
            "port": self.postgres_port,
            "user": self.postgres_user,
            "password": self.postgres_password.get_secret_value(),
            "dbname": database or self.postgres_db,
            "connect_timeout": CONNECT_TIMEOUT_SECONDS,
            "sslmode": self.postgres_sslmode,
            "sslrootcert": str(self.postgres_sslrootcert) if self.postgres_sslrootcert else None,
        }
        params.update(options)
        # mypy reads a possible "conninfo" key in params as the first argument.
        return make_conninfo(**params)  # type: ignore[arg-type]

    def model_for(self, step: Literal["discover", "search", "extract", "why"]) -> str:
        """The model for one kind of step: its own setting, or claude_model."""
        own: str | None = {
            "discover": self.model_discover,
            "search": self.model_search,
            "extract": self.model_extract,
            "why": self.model_why,
        }[step]
        return own or self.claude_model


def editable_keys(settings: Settings) -> list[str]:
    """The settings a person can change on this backend: `EDITABLE_KEYS`, and on the demo site
    its switches too (PLAN-V39 choice 10). `settings` is the server's own (`get_settings()`)."""
    return [*EDITABLE_KEYS, *DEMO_SWITCHES] if settings.demo_mode else EDITABLE_KEYS


def field_bounds(key: str) -> tuple[Any | None, Any | None]:
    """The (min, max) of an editable number setting, from its field definition."""
    low: Any | None = None
    high: Any | None = None
    for item in Settings.model_fields[key].metadata:
        if isinstance(item, Ge):
            low = item.ge
        elif isinstance(item, Le):
            high = item.le
    return low, high


def clamp_to_ceilings(settings: Settings) -> Settings:
    """A copy with every capped setting at or below its ceiling (see CEILINGS).

    Overrides can't go above a ceiling, and a ceiling lowered in .env pulls the values down
    with it. Values already within bounds pass through unchanged.

    A reserve follows its cap down, so the copy keeps the rule `Settings` checks: the request
    reserve is at most the company cap, and the slice reserve is at most what discovery may
    spend (`discovery_cap_usd`). The one case that can't be kept whole: a run ceiling so low
    that discovery gets less than $0.10, the slice reserve's own minimum (a $1 ceiling with a
    discovery share under 0.10). Then the reserve is cut to what discovery has, below that
    minimum, so a request can still start.
    """
    update: dict[str, Any] = {}
    for key, ceiling in CEILINGS.items():
        value = getattr(settings, key)
        limit = getattr(settings, ceiling)
        if value > limit:
            update[key] = limit

    def now(key: str) -> Any:
        return update.get(key, getattr(settings, key))

    if now("request_reserve_usd") > now("company_cap_usd"):
        update["request_reserve_usd"] = now("company_cap_usd")
    room = discovery_cap_usd(now("run_cap_usd"), settings.discovery_share)
    if now("slice_reserve_usd") > room:
        update["slice_reserve_usd"] = room
    return settings.model_copy(update=update) if update else settings


@lru_cache
def get_settings() -> Settings:
    return clamp_to_ceilings(Settings())
