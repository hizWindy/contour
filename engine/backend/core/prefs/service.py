"""Settings people can change from the website, stored in the database (core.settings).

The rules this follows:
- Only the keys in `EDITABLE_KEYS` can come from the database. A row for any other key (an
  env-only switch like `hubspot_names_to_claude_ok`, a ceiling, or a name nobody knows) is ignored,
  even if someone writes it straight into the table.
- An override is stored only when it differs from the default (the value from .env, or the code's
  own). Saving a value equal to the default removes its row, so `overridden` is False again.
- A decimal setting (money, and shares like 0.40) is stored, read and sent as TEXT, like "2.50".
  An int is a number. A choice is text, or null for "use the default". A text setting (PLAN-V30,
  like the BD team's name) is one line of text, its spaces squeezed.
- A setting that may be blank (its type allows None, like a dashboard target nobody set, PLAN-V30
  choice 5) takes null, or an empty string, as blank, and is stored as null.
- A list of emails (PLAN-V37 choice 21, who gets the run email) is stored as a JSON list of
  addresses. Each is checked as the server's own list is (`core/config.py`), in lower case, each
  once, `EMAILS_MAX` (20) at most, and a bad one, a repeat or one too many gets plain words.
- A change is checked as a whole: the result must be a valid `Settings` (so the rules between two
  settings apply, like "the reserve can't be more than its cap"), and no value may be above its
  ceiling from .env. Then everything is saved in one step, or nothing is.
- `effective_settings` never fails because of a bad row. A row that no longer fits (a bound was
  tightened, a ceiling was lowered) is left out and logged by key. The ceilings clamp the result
  as a last guard.
- The mic's browser speech service (`voice_tool` `browser_service`) waits for Levi's OK, the
  env-only `browser_speech_ok` (PLAN-V18). Until then the page doesn't offer it, a change to it is
  a 422 `browser_speech_off`, and a saved one reads as `browser_model` (`Settings` does that).
- Nothing here returns a SecretStr or any other env-only secret.

- The demo's switches (PLAN-V39 choice 10, `DEMO_SWITCHES`: which projects the demo site
  shows) are settings only in demo mode (`editable_keys`). On live they are not on the page, a
  change to one is refused as any unknown name is, and a row for one is never read.

Two rows are not settings. `lead_finder_round` holds the Lead Finder's round plan (the cities
picked and the first day, PLAN-V13 T1-3), so they are kept while the round is off. It is read and
written only by `apps/lead_finder/round.py`. `newsletter_reads` holds when each newsletter was last
read (PLAN-V34 T3-4), read and written only by `core/sources/newsletters/store.py`. Neither is in
`EDITABLE_KEYS`, so neither is ever read as a setting.
"""

import logging
import re
import unicodedata
from collections.abc import Callable, Collection, Mapping
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Any, Final, Literal, get_args, get_origin

from annotated_types import MaxLen
from pydantic import ValidationError
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from core.api.errors import FieldError, Problem
from core.claude.daily import whole_cents
from core.config import (
    CEILINGS,
    DEMO_OFF,
    DEMO_SWITCHES,
    EDITABLE_KEYS,
    STRATEGY_FIELDS,
    Settings,
    clamp_to_ceilings,
    editable_keys,
    field_bounds,
    get_settings,
)
from core.demo import PROJECTS as DEMO_PROJECTS
from core.demo import switch_of as demo_switch_of
from core.email.sender import MAX_RECIPIENTS, is_address
from core.prefs.models import Setting
from core.prefs.schemas import SettingField, SettingsOut, SettingType, SettingValue

log = logging.getLogger(__name__)

# One transaction at a time changes the settings, so two changes can't each pass the check on
# their own and then save a pair that fails it together. The other advisory lock keys:
# 7_244_001 the checkpoint setup, 7_244_002 the one-backend lock that a running backend holds
# for its whole life (so sharing it would make every settings change wait for ever). Call prep
# (PLAN-V15 Track 3, apps/companies): 7_244_501 the team style notes' count, and 7_244_502 in
# the two-key form with hashtext(company_key), one call prep web check per company. What we
# promised (PLAN-V41, apps/companies): 7_244_503 in the same form, one save a company, and the
# week's summary: 7_244_504 with hashtext(the person's id), one start a person. Core Signal
# (PLAN-V30): 7_244_601, one check of the month's credit budget at a time. Finance (PLAN-V35,
# apps/finance): 7_244_711 in the two-key form with hashtext(the person's id), one person's
# claim sends at a time. Calendar (PLAN-V41, apps/calendar): 7_244_811 in the same form, one
# person's bookings at a time.
SETTINGS_LOCK = 7_244_003

# Shown as read-only rows. They change only in engine/.env, then a restart.
ENV_ONLY_KEYS: tuple[str, ...] = (
    "hubspot_names_to_claude_ok",
    "coresignal_hubspot_ok",  # PLAN-V30 T2-3
    "coresignal_alerts_enabled",  # PLAN-V30 T2-5
    "property_daily_to_claude_ok",
    "arealytics_to_claude_ok",
    "browser_speech_ok",  # PLAN-V18 M1
    "sign_in_records_ok",  # PLAN-V26 T3-4
    "live_voice_ok",  # PLAN-V28 choice 17
    "live_voice_names_ok",  # PLAN-V28 choice 22
    "hard_run_cap_usd",
    "hard_scheduled_run_cap_usd",
    "hard_daily_cap_usd",
    "hard_company_cap_usd",
    "hard_concurrency",
    "hard_live_voice_month_cap_usd",  # PLAN-V28 choice 18
)

ENV_ONLY_NOTE = "Changes only in engine/.env, then restart the backend."
# Demo mode (PLAN-V39 choice 8): a switch that reads real pages stays off on the demo site.
DEMO_OFF_NOTE = "This stays off on the demo site, which reads no real pages."

# A rule between settings that needs the projects, which this module never imports: an AI task's
# Think first and its effort (PLAN-V31 choice 11, `core.ai_tasks.settings_check`). It gets the
# settings a change would leave and the keys the change names, and gives (a key, the words) for
# each problem. The Settings routes pass it in.
type SettingsCheck = Callable[[Settings, Collection[str]], list[tuple[str, str]]]

# The mic's voice tool that sends the voice to Google or Microsoft (PLAN-V18 M1). It waits for
# Levi's OK: the env-only switch `browser_speech_ok`.
BROWSER_SERVICE = "browser_service"
BROWSER_SPEECH_OFF_TITLE = "The browser's speech service is off"
BROWSER_SPEECH_OFF_DETAIL = (
    "The browser's speech service sends the voice to Google or Microsoft, so it stays off until "
    "Levi says yes. Pick a free model on the device or Typing only."
)

# The words every AI task's Think first and output limit share (PLAN-V31 choice 11).
THINK_FIRST_WORDS = (
    "On: Claude thinks before it answers, as much as it likes. Off: it only makes short notes "
    "between its searches, which is faster. Off works on Claude Sonnet 5.5 only, at low, medium "
    "or high effort."
)
OUTPUT_LIMIT_WORDS = (
    "The most Claude may write in one answer, thinking included: 1,000 to 128,000 tokens (a token "
    "is about three quarters of a word). Empty: the effort's own limit, like 32,000 at medium."
)

# key: (label, what it does). Plain words, shown on the Settings page.
TEXT: dict[str, tuple[str, str]] = {
    "company_cap_usd": (
        "Cap for one company (US$)",
        "The most researching one company may cost. Code checks it before every request.",
    ),
    "company_max_searches": (
        "Searches for one company",
        "The most web searches used on one company.",
    ),
    "searches_per_request": (
        "Searches in one request",
        "The most web searches Claude may run inside a single request.",
    ),
    "fetches_per_request": (
        "Page reads in one request",
        "The most web pages Claude may open inside a single request.",
    ),
    "request_reserve_usd": (
        "Money held for each request (US$)",
        "Held back while a request runs, because its cost is known only afterwards. "
        "TBC: to be measured from Phase 1 runs.",
    ),
    "property_daily_enabled": (
        "Property Daily is on",
        "Lets the Lead Finder read Property Daily: the daily feed, and a lookup when a company "
        "is researched. Off: nothing is read from it.",
    ),
    "source_pages_per_day": (
        "Pages a day, for each tool",
        "The most pages each tool may read in one day. A slow pace keeps the account safe. TBC.",
    ),
    "source_pages_per_run": (
        "Lookup pages in one run",
        "The most live lookup pages one run may read from the two tools. 0: our copy only. TBC.",
    ),
    "property_lookup_days": (
        "Days a lookup is reused",
        "A company's lookup in the two tools is reused this long before the tools are asked again.",
    ),
    "property_daily_to_claude_ok": (
        "Property Daily facts may go to Claude",
        "Sends a company's address, office size and lease dates from Property Daily to Claude as "
        "short hints. " + ENV_ONLY_NOTE,
    ),
    "arealytics_to_claude_ok": (
        "Arealytics facts may go to Claude",
        "Off until Arealytics approves it: its terms ban AI use it hasn't approved. The rules and "
        "the lead card still use its facts. " + ENV_ONLY_NOTE,
    ),
    "run_cap_usd": (
        "Cap for one run (US$)",
        "The most one run may cost. A run in progress keeps the cap it started with.",
    ),
    "run_max_companies": (
        "Companies in one run",
        "The most companies one run researches. The best ranked come first.",
    ),
    "target_companies_default": (
        "Companies a run tries to research",
        "How many companies a run a person starts tries to research, when Start sends no number. "
        "A run short of it searches again in a new way, while discovery's money lasts. It is not "
        "a goal of good leads and never ends a run early. The company limit above still wins.",
    ),
    "discovery_max_sweeps": (
        "Search sweeps in one run",
        "The most times a run searches its signs, each time in a new way, while it has fewer new "
        "companies than its target: the signs' own searches, then the source groups, by sector, "
        "by area, each sector, each place, by industry and press releases. 1 turns the extra "
        "sweeps off. Automatic runs always make one.",
    ),
    "scheduled_run_cap_usd": (
        "Cap for one automatic run (US$)",
        "The most a run that a schedule started may cost. It has no company limit: it goes on "
        "until no company is left, or this money is spent. A city run usually costs far less.",
    ),
    "lead_finder_round_cap_usd": (
        "Budget for one round (US$)",
        "The most all the city runs of one round may spend together. Before each automatic run "
        "starts, its cap becomes the smaller of the cap above and what is left of this. When "
        "nothing is left, the next city waits for the next round.",
    ),
    "daily_cap_usd": (
        "Cap for one day (US$)",
        "The most all AI work together may spend in 24 hours. It only stops a runaway mistake. "
        "Runs and scheduled work stop at 80% of it, so people's own work always has the rest.",
    ),
    "lead_finder_goal_good_leads": (
        "Good leads to aim for every 2 weeks",
        "The number of Pass and Director review leads the automatic runs are measured against "
        "between them, in one round of the city schedules. It never stops a run.",
    ),
    "slice_reserve_usd": (
        "Money held for each discovery request (US$)",
        "Held back while a discovery request runs. It must fit inside the discovery share.",
    ),
    "slice_max_searches": (
        "Searches in one discovery request",
        "The most web searches used to look for companies in one city and trigger.",
    ),
    "discovery_share": (
        "Share of the run cap for discovery",
        "The most of the run cap that discovery may use, from 0.05 to 0.90. "
        "The rest is for researching companies.",
    ),
    "run_company_concurrency": (
        "Companies researched at once",
        "How many companies one run researches side by side.",
    ),
    "run_discover_concurrency": (
        "Discovery requests at once",
        "How many discovery requests one run sends side by side.",
    ),
    "max_concurrent_runs": (
        "Runs at once",
        "The most runs that may go at the same time. Only a safety net: every normal run and "
        "Research starts at once.",
    ),
    "claude_model": (
        "Main Claude model",
        "Used for every step that has no model of its own below.",
    ),
    "model_discover": (
        "Model for discovery",
        "Finds new companies on the web. Empty means the main model.",
    ),
    "model_search": (
        "Model for web research",
        "Researches one company on the web. Empty means the main model.",
    ),
    "model_extract": (
        "Model for filling the form",
        "Turns the notes into the answer form. Empty means the main model.",
    ),
    "why_now_enabled": (
        "Why now is on",
        "Writes a Why now on each lead but those marked Not now: why call, why now, and the "
        "questions to ask. One short Claude request a lead, no web search, about US$0.04 to "
        "US$0.08 (TBC). "
        "Off: the card says it wasn't written.",
    ),
    "model_why": (
        "Model for Why now",
        "Writes the Why now on the lead card. Empty means the main model.",
    ),
    "claude_effort": (
        "Claude effort",
        "How hard Claude thinks. Higher costs more. The Lead Finder's discovery and research "
        "have their own effort below; this one is for everything else, like call prep, unless "
        "Admin's AI tasks gives a task its own.",
    ),
    "claude_effort_discover": (
        "Claude effort for discovery",
        "How hard Claude thinks when it searches the web for new companies. Medium cost about "
        "US$0.15 a search request; max cost about US$1.00.",
    ),
    "claude_effort_research": (
        "Claude effort for research",
        "How hard Claude thinks when it researches one company: the searches, the two answer "
        "forms and Why now, unless Admin's AI tasks gives one its own. Medium cost about US$0.34 "
        "to 0.42 a company; max about US$1.75. TBC: the test set decides between medium and high.",
    ),
    "claude_people_concurrency": (
        "Claude requests at once for people",
        "Work someone is waiting for: call prep, Research again, a call note, the Assistant and "
        "a pre-read. It never waits behind a run. TBC.",
    ),
    "claude_runs_concurrency": (
        "Claude requests at once for runs",
        "Lead Finder runs, all of them together. Each run keeps its own limits as well. TBC.",
    ),
    "claude_jobs_concurrency": (
        "Claude requests at once for scheduled work",
        "The morning deal reviews, the morning search ahead, the morning's meeting forms and "
        "other work that starts on its own.",
    ),
    "prep_enabled": (
        "Call prep is on",
        "Lets the Companies page write call scripts with Claude. Off: the page still shows what "
        "we know from HubSpot, free.",
    ),
    "prep_cap_usd": (
        "Cap for one call prep (US$)",
        "The most one call script may cost. TBC: set from the first 10 real preps.",
    ),
    "prep_max_searches": (
        "Searches for one call prep",
        "The most web searches one call script may use, for news and whether the person is "
        "still there.",
    ),
    "prep_reuse_days": (
        "Days a call prep is reused",
        "A ready script for the same company and person is shown again for free this long. "
        "Refresh makes a new one.",
    ),
    "model_prep": (
        "Model for call prep",
        "The Claude model for call prep, deal reviews and account news, unless Admin's AI tasks "
        "gives one its own. Empty: the main model.",
    ),
    "search_ahead_cap_usd": (
        "Cap for searching ahead, per day (US$)",
        "The most the morning search ahead may spend in one day. It also counts in the cap "
        "for one day.",
    ),
    # PLAN-V29 T5-3: the deal review on the Deals tab.
    "deal_review_enabled": (
        "Deal reviews are on",
        "Lets the Deals tab ask Claude for a deal's next steps, what's missing and a suggested "
        "email when someone opens it. About US$0.02 a review (TBC). Off: the deal's checks and "
        "rating still show, free.",
    ),
    "deal_review_cap_usd": (
        "Cap for deal reviews, per day (US$)",
        "The most the deal reviews people start may spend in one day, from midnight in "
        "Melbourne. The morning reviews have their own cap. It also counts in the cap for one "
        "day. US$5 to start, TBC.",
    ),
    "deal_review_reuse_days": (
        "Days a deal review is reused",
        "A ready review of the same deal is shown again for free this long. Review again makes "
        "a new one. The morning reviews make a deal's review again before it gets this old.",
    ),
    # PLAN-V31 T1-4: deal reviews made each morning, by a job in Admin, Schedules.
    "deal_reviews_ahead_cap_usd": (
        "Cap for the morning deal reviews, per day (US$)",
        "The most the morning deal reviews may spend in one day, from midnight in Melbourne. "
        "It is apart from the cap for the reviews people start. It also counts in the cap for "
        "one day. US$5 to start, TBC.",
    ),
    "deal_reviews_ahead_at_once": (
        "Morning deal reviews at once",
        "How many deal reviews the morning job writes at the same time, 1 to 4. Each still waits "
        "for a place among Claude's requests at once for scheduled work, so 3 at once needs that "
        "set to 3 too. 3 to start, TBC.",
    ),
    "call_notes_enabled": (
        "Call notes are on",
        "Shows Log call in call prep and the Call logs page, so a rep can log a call by talking "
        "or typing. Nothing goes to HubSpot until a person confirms the batch.",
    ),
    "call_notes_ai_enabled": (
        "Claude sorts call notes",
        "Sends a rep's note to Claude, with emails and phone numbers taken out, to sort it into "
        "the call, field changes and follow-up tasks. Well under US$0.001 a note (TBC). Off: the "
        "rep picks the outcome and adds tasks by hand. Needs Levi's OK first (TBC).",
    ),
    "voice_tool": (
        "Voice to text",
        "Which tool turns a rep's voice into words, on Log call and for the Assistant's V key. "
        "The browser's own speech service, the default, sends the voice to Google or Microsoft, "
        "so it is offered only once the server allows it, after Levi's OK (TBC). Until then the "
        "mic uses a free model on the device in its place, so the voice never leaves the device. "
        "Typing hides the mic.",
    ),
    "meeting_forms_enabled": (
        "Pre-meeting forms are on",
        "Shows Meetings and the pre-read: drafted from HubSpot before a client meeting, checked "
        "by the rep, and emailed to the Contour team. About US$0.03 a draft (TBC).",
    ),
    "today_quiet_days": (
        "Days without contact before Today lists a deal",
        "Today lists each of your open deals whose company has had no contact in HubSpot (no "
        "call, email, meeting, note or task) for this many days, so it gets a nudge. A deal whose "
        "close date has passed is listed too. 14 days to start, TBC with Levi.",
    ),
    # PLAN-V41 choice 31: Try again, a tab in Call logs. It asks no AI.
    "try_again_days": (
        "Try again: how many days back",
        "Try again lists people whose last call got no answer in this many days. 14 to start, TBC.",
    ),
    "try_again_most": (
        "Try again: tries before an email",
        "After this many tries in a row with no answer, Try again suggests an email instead. 6 to "
        "start, TBC.",
    ),
    "try_again_gap_hours": (
        "Try again: hours between two tries",
        "Someone comes back on the list this many hours after the last try. 24 to start, TBC.",
    ),
    "name_hints_max": (
        "Names the mic listens for",
        "The most names the mic is told to listen for when someone presses V, most likely "
        "first: the company on screen and its people, your meetings and tasks, your companies, "
        "your teammates. The same list fixes a misheard name. A long list can make it hear names "
        "nobody said. 50 to start, TBC after the voice test.",
    ),
    "notify_owner_calls": (
        "Tell the owner about calls on their companies",
        "When someone logs a call with a company they don't own, the company's owner gets an FYI "
        "task in HubSpot once the call is there: who called, the call's summary and a link, due "
        "that day, with an alert 2 minutes after the send. One per call. On to start, TBC with "
        "Levi.",
    ),
    # PLAN-V30 choice 5: Reporting's targets (PLAN-V31 choice 22), each TBC with Levi (L2).
    "bd_team_name": (
        "BD team in HubSpot",
        "The HubSpot team whose people are the BD reps on the BD pipeline report: their calls "
        "and meetings count, and each rep's targets add up for the team. Blank, or a team HubSpot "
        "doesn't have: the report counts everyone who made a call or booked a meeting in the "
        "last 30 days, and says so. The team's name is TBC.",
    ),
    "bd_target_first_meetings": (
        "BD target: first meetings a rep a month",
        "How many first meetings with new leads each BD rep should book in 30 days. The team's "
        "target is this times the reps. Blank: no target line and no status on the card. 4 to "
        "start, TBC with Levi.",
    ),
    "bd_target_calls": (
        "BD target: calls a rep a week",
        "How many calls each BD rep should make in 7 days, in HubSpot and Contour. The team's "
        "target is this times the reps. Blank: no target line and no status. 14 to start, TBC "
        "with Levi.",
    ),
    "bd_target_call_to_meeting_pct": (
        "BD target: call to meeting rate (%)",
        "Of the leads called in the last 30 days, the share that should book a meeting. Blank: "
        "no target line and no status. 40% to start, TBC with Levi.",
    ),
    "sales_target_quarter_aud": (
        "Sales target: won a quarter (A$)",
        "The money the Sales team should win in a quarter, for the whole team (Just me shows no "
        "target). A deal is won at Ordered - Contract Signed, or a whale's Contract Signed - "
        "transfer to main pipeline, on its close date. Blank: no target line and no status. "
        "A$1,500,000 to start, TBC with Levi.",
    ),
    "sales_target_cover": (
        "Sales target: pipeline cover",
        "Open deals due to close by the quarter's end, weighted by stage, divided by what is left "
        "to reach the quarter's target: 1.0 means the weighted pipeline just covers it. Blank: no "
        "target line and no status. 1.0 to start, TBC with Levi.",
    ),
    "sales_target_win_rate_pct": (
        "Sales target: win rate (%)",
        "Deals won, out of deals won or lost in the last 90 days. Blank: no target line and no "
        "status. 35% to start, TBC with Levi.",
    ),
    "sales_weight_early_pct": (
        "Forecast: how much an early deal counts (%)",
        "An open deal at an early stage, before its proposal is in (like Qualified Deal, Strategy "
        "Proposal Request or Handed Over to Client Relations), counts this share of its amount "
        "toward the quarter's forecast, when it is due to close by the quarter's end. 20% to "
        "start, TBC with Levi.",
    ),
    "sales_weight_proposal_pct": (
        "Forecast: how much a deal at proposal counts (%)",
        "An open deal at a Proposal Submitted stage counts this share of its amount toward the "
        "quarter's forecast, when it is due to close by the quarter's end. 50% to start, TBC with "
        "Levi.",
    ),
    "sales_weight_negotiation_pct": (
        "Forecast: how much a deal in negotiation counts (%)",
        "An open deal at Design Engagement or LOI counts this share of its amount toward the "
        "quarter's forecast, when it is due to close by the quarter's end. A deal On Hold counts "
        "nothing. 80% to start, TBC with Levi.",
    ),
    # PLAN-V31 choice 30: two more numbers, each TBC with Levi (L2).
    "sales_show_value_at_risk": (
        "Sales: show the value at risk",
        "The main line of Deals gone quiet: the money in open deals that have gone quiet or are "
        'past their close date, each deal counted once, like "A$240K at risk in 2 quiet '
        'deals". Off: the card shows its count only. On to start, TBC with Levi.',
    ),
    "bd_show_days_to_first_meeting": (
        "BD: show days to first meeting",
        "A note under the funnel: the median days from a lead's first call to its first meeting, "
        "over the first meetings of the last 90 days. It shows from 5 leads. On to start, TBC "
        "with Levi.",
    ),
    # PLAN-V35 Part 2: Finance.
    "claim_limit_aud": (
        "Claims: the claim limit (A$)",
        "A claim for more than this is flagged Over the limit, so the approver looks at it "
        "before approving. It can still be approved. A claim of exactly the limit isn't flagged. "
        "A$500 to start, TBC.",
    ),
    "claims_days_to_repay_target": (
        "Claims goal: days to repay",
        "Staff should be paid back within this many days of sending a claim. The Claims report "
        "shows the median for the claims paid in the last 30 days against it. Blank: no target "
        "line and no status on the card. 7 days to start, TBC.",
    ),
    # PLAN-V35 Part 3: Card coding.
    "card_export_format": (
        "Card coding: the export's layout",
        "The layout the Card coding page offers first when it exports a month's coded lines: "
        "Xero's or MYOB's. Either can still be made. Xero to start.",
    ),
    "card_export_working_day": (
        "Card coding: due on this working day",
        "A month's card statement is due on this working day of the next month, Monday to "
        "Friday. Today and the Card coding report count down to it. The 5th to start, TBC. "
        "Public holidays aren't known.",
    ),
    "ai_card_coding_enabled": (
        "AI suggests card codes",
        "Lets Claude suggest an account for each card line, sure or with one question. It gets "
        "the line's date, description and amount and the account list: never a card holder or "
        "a card number. Under US$1 a month (estimate). Off: a line still gets the code its "
        "merchant got last time, and Finance codes the rest by hand.",
    ),
    "ai_card_coding_cap_usd": (
        "Card coding: AI limit for one day (US$)",
        "The most the card code suggestions may cost in one day, from midnight in Melbourne. At "
        "the limit, the lines left stay To code. It also counts in the cap for one day. US$1 to "
        "start, TBC.",
    ),
    "model_card_coding": (
        "Card coding: model",
        "The Claude model that suggests card codes. Empty: the main model.",
    ),
    "effort_card_coding": (
        "Card coding: effort",
        "How hard Claude thinks when it suggests card codes. Higher costs more and takes longer.",
    ),
    "think_first_card_coding": ("Card coding: Think first", THINK_FIRST_WORDS),
    "max_tokens_card_coding": ("Card coding: output limit", OUTPUT_LIMIT_WORDS),
    # PLAN-V35 Part 4: Ops.
    "ops_won_deal_days": (
        "Ops: how far back a won deal makes a job",
        "Each morning, Jobs from won deals makes a job for each Sales Pipeline deal won in the "
        "last this many days that has none. So the first morning doesn't fill Ops with years of "
        "old deals. An older deal's job can still be added by hand. 90 days to start, TBC.",
    ),
    "ops_variation_waiting_days": (
        "Ops: days before a waiting variation needs a push",
        "A variation still waiting for the client after this many days shows on its project "
        "manager's Today, and marks Variations waiting as Needs you in Reporting. 14 days to "
        "start, TBC.",
    ),
    # Calendar (PLAN-V35 T6-2, choices 41 and 42)
    "calendar_day_start": (
        "Calendar: working day starts",
        "The earliest a free time may start, as a 24-hour time like 08:30, in each person's own "
        "time zone (their Outlook's, else Melbourne's). TBC at the look.",
    ),
    "calendar_day_end": (
        "Calendar: working day ends",
        "The latest a meeting may end, as a 24-hour time like 17:30. The day must be at least "
        "as long as one meeting.",
    ),
    "calendar_travel_minutes": (
        "Calendar: travel time (minutes)",
        "Kept free before and after a meeting somewhere else: one whose place isn't online and "
        "isn't our office. 0 keeps no travel time.",
    ),
    "calendar_meeting_minutes": (
        "Calendar: meeting length (minutes)",
        "How long a new meeting is unless the person says another length.",
    ),
    "calendar_log_to_hubspot": (
        "Calendar: also log in HubSpot",
        'Whether the booking card starts with "Also log in HubSpot" ticked, so a meeting '
        "booked here is added to HubSpot too. Turn it off if HubSpot already logs Outlook "
        "meetings, or each one would show twice.",
    ),
    "live_voice_month_cap_usd": (
        "Live voice: monthly limit (US$)",
        "The most every live voice talk together may cost in a month (Melbourne months). At the "
        "limit, a talk ends after its sentence and the free mic takes over until the month "
        "changes. 0 turns live voice off for the month. US$4 to start, TBC.",
    ),
    "memory_fresh_days": (
        "Days a note stays fresh",
        "Notes and leads younger than this are reused instead of searched again.",
    ),
    "hubspot_quiet_months": (
        "Months before a HubSpot company counts as new",
        "Find new leads leaves out every company already in HubSpot while this is 0, the start: "
        "new leads only. Above 0, it still researches a HubSpot company nobody has worked (no "
        "call, email, meeting, note or task) for this many months, as a quiet one.",
    ),
    "tool_feeds_find_companies": (
        "Property Daily's news items become companies found",
        "Off: Property Daily's daily news items bring no company into a run, and the research "
        "still reads Property Daily for each company, for its lease end, size and signs. On: they "
        "come into a run as companies found, as before. The lease list has its own switch. On "
        "until the live numbers show they find no company the web misses.",
    ),
    "lease_list_finds_companies": (
        "The lease list finds companies",
        "Property Daily's list of leases of 500 m² and up that end in 12 to 36 months. On: each "
        "lease on it in a run's places comes into the run as a company found, even with the news "
        "items' switch off. Off: the research still reads the list for each company.",
    ),
    "newsletters_find_companies": (
        "Newsletters find companies",
        "On: a company with a growth sign in a newsletter's headline comes into a run in its "
        "city, and faces the same checks as every other company. Off: the newsletters' companies "
        "stay in our copy, and the research still reads them. A property newsletter's company "
        "never comes in: its signed lease or move only shows the company has picked its next "
        "office.",
    ),
    "newsletters_cap_usd": (
        "Newsletters: daily limit (US$)",
        "The most Claude's read of the newsletters' headlines may cost in a day (Melbourne days). "
        "At the limit the job stops, says so in its log, and reads the rest the next morning. 0: "
        "Claude reads no headline. US$1 to start, TBC.",
    ),
    "assistant_research_style": (
        "Research style",
        "How a research of one company searches, from the Research tab or the Assistant. "
        "Standard: the four searches a run uses. Deep: a short loop of questions, each "
        "follow-up asked as soon as its answer arrives (a test). Keep standard until "
        "the comparison says deep is better.",
    ),
    "model_deep": (
        "Model for the deep research's questions",
        "The Claude model that asks the deep research's questions. The facts step keeps the "
        "research's own model.",
    ),
    "research_reuse_days": (
        "Days a research report opens at once",
        "A company's finished report younger than this opens at once on the Research tab, with "
        "Research again. An older one stays in its history. 30 to start, TBC.",
    ),
    "account_scan_cap_usd": (
        "My accounts: monthly limit for news checks (US$)",
        "The most the monthly scan's news checks may cost in a month (Melbourne months), every "
        "person together. At the limit the scan stops checking news and keeps what it found. 0 "
        "checks no news, and the free ranking still runs. US$40 to start, TBC.",
    ),
    "account_picks_per_owner": (
        "My accounts: companies kept for each person",
        "How many of a person's HubSpot companies the monthly scan keeps as worth a call, the "
        "best first. Only a company with a change is kept. 50 to start, TBC with Levi.",
    ),
    "account_news_per_owner": (
        "My accounts: news checks for each person",
        "How many of a person's best companies, after the free ranking, get a news check each "
        "month, at about US$0.05 a check (TBC). A company is checked once a month. 150 to start, "
        "TBC.",
    ),
    "coresignal_tracking_share": (
        "Core Signal: share of the month's credits for tracking (0 to 1)",
        "The most of the month's Core Signal credits the monthly tracking may use to read again "
        "the companies we follow. It stops when its own reads reach this share, and the rest "
        "stays for research. 0.5 to start, TBC. 0 reads nothing.",
    ),
    "match_fuzzy_min": (
        "Close-name score (0 to 100)",
        "How alike two company names must be to count as a possible match in HubSpot.",
    ),
    "match_profile_min": (
        "Look-alike similarity (0 to 1)",
        "How alike two company profiles must be to count as a look-alike.",
    ),
    # PLAN-V37 choice 20: the list moved here from the server's settings, which it starts from
    "lead_finder_notify_emails": (
        "Who gets the run email",
        "The email when a scheduled Lead Finder run ends. It has the run's good leads, its cost "
        "and a link to review them. Empty: no one gets it. A change applies from the next "
        "scheduled run.",
    ),
    # PLAN-V31 choice 11: Admin's AI tasks, each task's own model, effort, Think first and
    # output limit. Admin shows them as rows; the Settings page shows them too.
    "model_deal_review": (
        "Deal review: model",
        "The Claude model that reviews a deal on the Deals tab. Empty: the model for call prep.",
    ),
    "effort_deal_review": (
        "Deal review: effort",
        "How hard Claude thinks when it reviews a deal. Higher costs more and takes longer. Empty: "
        "Claude effort.",
    ),
    "think_first_deal_review": ("Deal review: Think first", THINK_FIRST_WORDS),
    "max_tokens_deal_review": ("Deal review: output limit", OUTPUT_LIMIT_WORDS),
    "model_prep_web": (
        "Call prep (web): model",
        "The Claude model that searches the web for a company's news before a call. Empty: the "
        "model for call prep.",
    ),
    "effort_prep_web": (
        "Call prep (web): effort",
        "How hard Claude thinks when it searches for a company's news before a call. Empty: Claude "
        "effort.",
    ),
    "think_first_prep_web": ("Call prep (web): Think first", THINK_FIRST_WORDS),
    "max_tokens_prep_web": ("Call prep (web): output limit", OUTPUT_LIMIT_WORDS),
    "model_prep_script": (
        "Call prep (script): model",
        "The Claude model that writes the call script. Empty: the model for call prep.",
    ),
    "effort_prep_script": (
        "Call prep (script): effort",
        "How hard Claude thinks when it writes the call script. Empty: Claude effort.",
    ),
    "think_first_prep_script": ("Call prep (script): Think first", THINK_FIRST_WORDS),
    "max_tokens_prep_script": ("Call prep (script): output limit", OUTPUT_LIMIT_WORDS),
    "model_meeting_form": (
        "Pre-read: model",
        "The Claude model that drafts the pre-read before a client meeting.",
    ),
    "effort_meeting_form": (
        "Pre-read: effort",
        "How hard Claude thinks when it drafts the pre-read. Medium to start.",
    ),
    "think_first_meeting_form": ("Pre-read: Think first", THINK_FIRST_WORDS),
    "max_tokens_meeting_form": ("Pre-read: output limit", OUTPUT_LIMIT_WORDS),
    "model_call_notes": (
        "Call notes: model",
        "The Claude model that sorts what a rep said into calls, field changes and tasks. Empty: "
        "the model call notes and the Assistant share.",
    ),
    "effort_call_notes": (
        "Call notes: effort",
        "How hard Claude thinks when it sorts a call note. Medium to start.",
    ),
    "think_first_call_notes": ("Call notes: Think first", THINK_FIRST_WORDS),
    "max_tokens_call_notes": ("Call notes: output limit", OUTPUT_LIMIT_WORDS),
    "model_assistant": (
        "Assistant command: model",
        "The Claude model that turns what someone says or types to the Assistant into a card. "
        "Empty: the model call notes and the Assistant share.",
    ),
    "effort_assistant": (
        "Assistant command: effort",
        "How hard Claude thinks for an Assistant command. Low to start, so the card comes fast.",
    ),
    "think_first_assistant": ("Assistant command: Think first", THINK_FIRST_WORDS),
    "max_tokens_assistant": ("Assistant command: output limit", OUTPUT_LIMIT_WORDS),
    "model_account_news": (
        "Account news: model",
        "The Claude model that checks a company in My accounts for news, in the monthly scan. "
        "Empty: the model for call prep.",
    ),
    "effort_account_news": (
        "Account news: effort",
        "How hard Claude thinks when it checks a company's news. Empty: Claude effort.",
    ),
    "think_first_account_news": ("Account news: Think first", THINK_FIRST_WORDS),
    "max_tokens_account_news": ("Account news: output limit", OUTPUT_LIMIT_WORDS),
    "think_first_discover": ("Discovery: Think first", THINK_FIRST_WORDS),
    "max_tokens_discover": ("Discovery: output limit", OUTPUT_LIMIT_WORDS),
    "effort_research": (
        "Research: effort",
        "How hard Claude thinks when it searches the web about one company. Empty: Claude effort "
        "for research.",
    ),
    "think_first_research": ("Research: Think first", THINK_FIRST_WORDS),
    "max_tokens_research": ("Research: output limit", OUTPUT_LIMIT_WORDS),
    "effort_extract": (
        "Answer form: effort",
        "How hard Claude thinks when it turns the notes into the answer form. Empty: Claude effort "
        "for research.",
    ),
    "think_first_extract": ("Answer form: Think first", THINK_FIRST_WORDS),
    "max_tokens_extract": ("Answer form: output limit", OUTPUT_LIMIT_WORDS),
    "effort_why": (
        "Why now: effort",
        "How hard Claude thinks when it writes a lead's Why now. Empty: Claude effort for "
        "research.",
    ),
    "think_first_why": ("Why now: Think first", THINK_FIRST_WORDS),
    "max_tokens_why": ("Why now: output limit", OUTPUT_LIMIT_WORDS),
    # PLAN-V35 choice 38: the AI helpers. Each has a switch (off to start) and a cap for one day.
    "ai_weekly_report_enabled": (
        "AI drafts the weekly report",
        "Lets Claude draft each rep's answers to the three questions from their week of call "
        "notes and meetings. The numbers are always counted by code. About 2 to 3 US cents a "
        "report (estimate). Off: the report still has its numbers, and the rep types the answers.",
    ),
    "ai_weekly_report_cap_usd": (
        "Weekly report: AI limit for one day (US$)",
        "The most the weekly report's drafts may cost in one day, from midnight in Melbourne. At "
        "the limit, a report keeps its numbers and the rep types the answers. It also counts in "
        "the cap for one day. US$1 to start, TBC.",
    ),
    "ai_first_calls_enabled": (
        "AI picks the first calls",
        "Lets Claude pick 3 of each rep's companies to call first each morning, with why now and "
        "a first line to say. About 1 to 1.5 US cents a rep a day (estimate). Off: Today shows "
        "the top 3 by code's own rules.",
    ),
    "ai_first_calls_cap_usd": (
        "First calls: AI limit for one day (US$)",
        "The most the morning's first calls may cost in one day, from midnight in Melbourne. At "
        "the limit, the rest of the reps get code's top 3. It also counts in the cap for one day. "
        "US$0.50 to start, TBC.",
    ),
    "ai_what_changed_enabled": (
        "AI writes what changed",
        "Lets Claude write 2 or 3 lines under each report's answer line each Monday: what moved "
        "since last week, why, and one thing to do. About 1.5 US cents a note (estimate). Off: "
        "the reports show code's answer line only.",
    ),
    "ai_what_changed_cap_usd": (
        "What changed: AI limit for one day (US$)",
        "The most the reports' notes may cost in one day, from midnight in Melbourne. It also "
        "counts in the cap for one day. US$0.50 to start, TBC.",
    ),
    "ai_ask_numbers_enabled": (
        "Ask your numbers is on",
        "Lets people ask a question about their numbers from Home and Reporting. Claude only "
        "picks a question from a fixed list; code counts the answer with the asker's own access. "
        "About 2 to 4 US cents a question (estimate).",
    ),
    "ai_ask_numbers_cap_usd": (
        "Ask your numbers: AI limit for one day (US$)",
        "The most everyone's questions may cost in one day, from midnight in Melbourne. It also "
        "counts in the cap for one day. US$1 to start, TBC.",
    ),
    "ai_leads_worked_enabled": (
        "AI writes leads that worked",
        "Lets Claude write 3 lines each month on which leads turned into first meetings, from "
        "code's own counts, and what the Lead Finder should look for more. A few US cents a "
        "month (estimate).",
    ),
    "ai_leads_worked_cap_usd": (
        "Leads that worked: AI limit for one day (US$)",
        "The most the monthly note may cost in one day, from midnight in Melbourne. It also "
        "counts in the cap for one day. US$0.50 to start, TBC.",
    ),
    "weekly_report_question_wins": (
        "Weekly report: first question",
        "The first of the three questions each rep answers in their weekly report. A report keeps "
        "the questions it was drafted with.",
    ),
    "weekly_report_question_help": (
        "Weekly report: second question",
        "The second of the three questions each rep answers in their weekly report.",
    ),
    "weekly_report_question_focus": (
        "Weekly report: third question",
        "The third of the three questions each rep answers in their weekly report.",
    ),
    "weekly_report_to": (
        "Weekly report: who gets Monday's email",
        "The Contour addresses that get Monday's email with each rep's numbers, who has sent "
        "their report, and a link. A comma between addresses. Empty: no email is sent. The email "
        "names no client.",
    ),
    "model_weekly_report": (
        "Weekly report: model",
        "The Claude model that drafts a rep's weekly report. Empty: the model for call notes.",
    ),
    "effort_weekly_report": (
        "Weekly report: effort",
        "How hard Claude thinks when it drafts a weekly report. Higher costs more and takes "
        "longer.",
    ),
    "think_first_weekly_report": ("Weekly report: Think first", THINK_FIRST_WORDS),
    "max_tokens_weekly_report": ("Weekly report: output limit", OUTPUT_LIMIT_WORDS),
    "model_first_calls": (
        "First calls: model",
        "The Claude model that picks each rep's first calls. Empty: the model for call notes.",
    ),
    "effort_first_calls": (
        "First calls: effort",
        "How hard Claude thinks when it picks the first calls. Higher costs more and takes longer.",
    ),
    "think_first_first_calls": ("First calls: Think first", THINK_FIRST_WORDS),
    "max_tokens_first_calls": ("First calls: output limit", OUTPUT_LIMIT_WORDS),
    "model_what_changed": (
        "What changed: model",
        "The Claude model that writes each report's What changed lines. Empty: the model for "
        "call notes.",
    ),
    "effort_what_changed": (
        "What changed: effort",
        "How hard Claude thinks when it writes What changed. Higher costs more and takes longer.",
    ),
    "think_first_what_changed": ("What changed: Think first", THINK_FIRST_WORDS),
    "max_tokens_what_changed": ("What changed: output limit", OUTPUT_LIMIT_WORDS),
    "model_ask_numbers": (
        "Ask your numbers: model",
        "The Claude model that picks which question on the list was asked. Empty: the model for "
        "call notes.",
    ),
    "effort_ask_numbers": (
        "Ask your numbers: effort",
        "How hard Claude thinks when it picks the question. Higher costs more and takes longer.",
    ),
    "think_first_ask_numbers": ("Ask your numbers: Think first", THINK_FIRST_WORDS),
    "max_tokens_ask_numbers": ("Ask your numbers: output limit", OUTPUT_LIMIT_WORDS),
    "model_leads_worked": (
        "Leads that worked: model",
        "The Claude model that writes the monthly Leads that worked lines. Empty: the model for "
        "call notes.",
    ),
    "effort_leads_worked": (
        "Leads that worked: effort",
        "How hard Claude thinks when it writes Leads that worked. Higher costs more and takes "
        "longer.",
    ),
    "think_first_leads_worked": ("Leads that worked: Think first", THINK_FIRST_WORDS),
    "max_tokens_leads_worked": ("Leads that worked: output limit", OUTPUT_LIMIT_WORDS),
    # PLAN-V41 choice 37: how long Plan my day keeps for a task. Code uses them with the AI off too.
    "plan_call_minutes": (
        "Plan my day: minutes for a call",
        "How long Plan my day keeps for each call in the day's tasks. 10 to start, TBC.",
    ),
    "plan_email_minutes": (
        "Plan my day: minutes for an email",
        "How long Plan my day keeps for each email in the day's tasks. 15 to start, TBC.",
    ),
    "plan_task_minutes": (
        "Plan my day: minutes for any other task",
        "How long Plan my day keeps for a task that is not a call or an email. 30 to start, TBC.",
    ),
    "model_meeting_follow_up": (
        "Meeting follow-up: model",
        'The Claude model that sorts a rep\'s answer to "How did it go?" after a booked '
        "meeting. Empty: the model for call notes.",
    ),
    "effort_meeting_follow_up": (
        "Meeting follow-up: effort",
        "How hard Claude thinks when it sorts the answer. Higher costs more and takes longer.",
    ),
    "think_first_meeting_follow_up": ("Meeting follow-up: Think first", THINK_FIRST_WORDS),
    "max_tokens_meeting_follow_up": ("Meeting follow-up: output limit", OUTPUT_LIMIT_WORDS),
    "hubspot_names_to_claude_ok": (
        "HubSpot names may go to Claude",
        "The data approval from Levi. While it is off, no HubSpot company name is sent to "
        "Claude. " + ENV_ONLY_NOTE,
    ),
    "coresignal_alerts_enabled": (
        "Core Signal's change alerts",
        "Built but off until Levi agrees and we know whether alerts cost credits. While it is "
        "off, nothing subscribes to Core Signal's daily alerts and any alert that comes is "
        "turned away. " + ENV_ONLY_NOTE,
    ),
    "coresignal_hubspot_ok": (
        "HubSpot companies may go to Core Signal",
        "Levi's approval, still open. While it is off, no company in our HubSpot copy goes to Core "
        "Signal. The monthly tracking reads no My accounts pick, no company with an active deal "
        "and no lead whose website is a HubSpot company's. The Lead Finder shows a HubSpot "
        "company's saved numbers only, and reads nothing new for it. " + ENV_ONLY_NOTE,
    ),
    "sign_in_records_ok": (
        "Old sign-in records are deleted",
        "Deletes sign-in records after the keep time (90 days, TBC) and says so on the sign-in "
        "page. Off until Levi says yes. " + ENV_ONLY_NOTE,
    ),
    "browser_speech_ok": (
        "The mic may use the browser's speech service",
        "Levi's OK for the mic to send a rep's voice to Google or Microsoft, through the "
        "browser's own speech service. While it is off, Voice to text offers a free model on the "
        "device and Typing only. " + ENV_ONLY_NOTE,
    ),
    "live_voice_ok": (
        "Live voice may be used",
        "The server's switch for live voice: Gemini talks with the rep, paid by the minute, and "
        "the rep's voice goes to Google. Each person also needs their own switch, in People. "
        + ENV_ONLY_NOTE,
    ),
    "live_voice_names_ok": (
        "Live voice may send names to Google",
        "Levi's OK to send Google a list of up to 50 company and people names a rep is likely to "
        "say, so live voice hears them right. Off: the list isn't sent, and our own fix for a "
        "misheard name still works. Either way, names the rep says, and names in the Assistant's "
        "answers, reach Google during a talk. " + ENV_ONLY_NOTE,
    ),
    "hard_live_voice_month_cap_usd": (
        "Highest live voice monthly limit (US$)",
        "The live voice monthly limit can't be set above this. " + ENV_ONLY_NOTE,
    ),
    "hard_run_cap_usd": (
        "Highest run cap (US$)",
        "The run cap can't be set above this. " + ENV_ONLY_NOTE + " TBC with Levi.",
    ),
    "hard_scheduled_run_cap_usd": (
        "Highest automatic run cap (US$)",
        "The cap for one automatic run can't be set above this. " + ENV_ONLY_NOTE,
    ),
    "hard_daily_cap_usd": (
        "Highest daily cap (US$)",
        "The cap for one day can't be set above this. " + ENV_ONLY_NOTE,
    ),
    "hard_company_cap_usd": (
        "Highest company cap (US$)",
        "The company cap and the reserves can't be set above this. "
        + ENV_ONLY_NOTE
        + " TBC with Levi.",
    ),
    "hard_concurrency": (
        "Highest number at once",
        "No concurrency setting can be set above this. " + ENV_ONLY_NOTE + " TBC with Levi.",
    ),
}

# --- The Strategy meeting (PLAN-V38 T1-3) ----------------------------------------------------

_MEETING_TEXT: Final[dict[str, tuple[str, str]]] = {
    "strategy_meeting_day": (
        "Strategy meeting: day",
        "The day of the weekly strategy meeting, Monday to Friday. Tuesday to start. It drives the "
        "reminders, the drafts and Today; a meeting starts only when someone presses Start "
        "meeting. Whoever runs the meeting can change it in Meeting settings.",
    ),
    "strategy_meeting_time": (
        "Strategy meeting: time",
        "When the meeting starts, in Melbourne's time zone, as a 24-hour time like 09:00. 9:00 am "
        "to start.",
    ),
    "strategy_meeting_every": (
        "Strategy meeting: how often",
        "Weekly, or every two weeks. Weekly to start.",
    ),
    "strategy_meeting_count_from": (
        "Strategy meeting: the week two-weekly meetings count from",
        "Every two weeks, the meetings fall in this day's week, and every second week from it. "
        "Empty: from the week of 5 Jan 2026. Meeting settings sets it when every two weeks is "
        "picked.",
    ),
    "strategy_meeting_remind": (
        "Strategy meeting: remind everyone the day before",
        "On: the day before the meeting, Today asks anyone with a key project that isn't ready to "
        "update it. Off: no reminder on Today.",
    ),
    "strategy_meeting_minutes_to": (
        "Strategy meeting: who also gets the minutes",
        "People on the team who get the minutes too, by their Contour address. The minutes go "
        "to Contour addresses only. Whoever runs the meeting picks them by name in Meeting "
        "settings.",
    ),
    "strategy_meeting_min_value_aud": (
        "Strategy meeting: the value a key project starts at (A$)",
        "Set up Key projects suggests open deals of this value or more, and the monthly check "
        "uses it too. A$2,000,000 to start, TBC with Levi.",
    ),
    "strategy_meeting_first_cards": (
        "Strategy meeting: how many to talk about first",
        "The most cards in Talk about these first: a date that passed, a date that moved, weeks "
        "with no activity, no next action, or a late action. 4 to start, TBC with Levi.",
    ),
    "strategy_meeting_quiet_weeks": (
        "Strategy meeting: weeks with no activity before a card",
        "A key project with no activity for this many weeks goes on Talk about these first. 3 to "
        "start, TBC with Levi.",
    ),
    "strategy_meeting_moved_times": (
        "Strategy meeting: times a date moves before a card",
        "A key project whose date moved this many times goes on Talk about these first. 2 to "
        "start, TBC with Levi.",
    ),
    "strategy_meeting_project_names_in_emails": (
        "Strategy meeting: project names in emails",
        "On: the minutes and the reminders name the projects, as the team email does. Off: they "
        "give counts and a link to the page instead. An action's own words still go as written, "
        "so they may name a project.",
    ),
}

# The field map (PLAN-V38 choice 5): each of the tab's fields, as its label names it.
_FIELD_LABELS: Final[dict[str, str]] = {
    "status": "Status update",
    "next_action": "Next action",
    "cr_rep": "Client relations rep",
    "group": "Group (BD or CR)",
    "focus": "Focus follow-up",
    "rating": "Rating",
    "strategy_date": "Strategy date",
    "description": "Description (read only)",
    "location": "Location (read only)",
}
_READ_ONLY_FIELDS: Final = frozenset({"description", "location"})
_FIELD_MAP_WORDS: Final = (
    "The internal name of the HubSpot deal field that holds it, like sales_meeting_notes. "
    "Empty: it is kept in Contour HQ, and the tab works the same. Never the deal's stage or "
    "pipeline, and never one HubSpot field for two of the tab's fields."
)
_READ_ONLY_FIELD_WORDS: Final = (
    "The internal name of the HubSpot deal field that holds it. Read only: Contour HQ never "
    "writes it. Empty: the tab shows nothing for it."
)

# The ten AI tasks (choice 43): (the name, what AI does, about what it costs, all estimates).
_STRATEGY_AI: Final[dict[str, tuple[str, str, str]]] = {
    "strategy_drafts": (
        "Status update drafts",
        "drafts each key project's status update and next action the day before the meeting, "
        "from its calls, call notes and meetings in Contour HQ. Off: the page shows code's own "
        "draft, last week's update and what changed since",
        "About 2 US cents a project.",
    ),
    "strategy_question": (
        "The question to ask",
        "writes the question to ask on each Talk about these first card, after each HubSpot copy. "
        "Off: the card shows code's reason only",
        "Under 1 US cent a card.",
    ),
    "strategy_notes": (
        "Meeting notes",
        "turns what is said in the meeting into actions and HubSpot changes for the chair to "
        "confirm, writes the minutes' summary, and reads an uploaded transcript. Off: notes are "
        "kept as typed, and the chair adds each action by hand",
        "About 1 to 2 US cents a note, 5 for the minutes and 10 to 30 for a transcript.",
    ),
    "strategy_win_plan": (
        "The win plan",
        "writes three lines on who decides, what to pitch and the main risk, and questions to "
        "ask, from the company's Research report, call notes and news. Off: no win plan",
        "About 2 US cents a project.",
    ),
    "strategy_honest": (
        "Keep Actions honest",
        "each morning, matches HubSpot meetings, call logs and deal changes to open actions, and "
        "marks one Looks done with its proof. A person always confirms. Off: no Looks done",
        "About 1 US cent a morning.",
    ),
    "strategy_news": (
        "News that matters",
        "each week, searches the web for a lease, a move, hiring, funding or a new leader at each "
        "key project's company, with its source. Off: no news. It searches the web, so it has "
        "the lowest limit",
        "About 5 to 10 US cents a project.",
    ),
    "strategy_list_check": (
        "Keep the list right",
        "each month, checks deals against the list's rules and suggests what to add or drop. "
        "Nothing joins or leaves the list without a click. Off: no suggestions",
        "About 10 US cents a month.",
    ),
    "strategy_handover": (
        "The handover note",
        "when a project moves from BD to CR, drafts a handover note from its history for a "
        "person to edit. Off: no draft",
        "About 3 US cents a note.",
    ),
    "strategy_head_start": (
        "A head start",
        "once the minutes are sent, drafts an email, readies call prep or finds free times for "
        "each action. Contour HQ never sends the email. Off: no head start",
        "About 1 US cent an action.",
    ),
    "strategy_total": (
        "The realistic total",
        "explains the likely range beside the quarter's total, which code works out from how "
        "often dates slipped, after 12 meetings. Off: the range without its Why",
        "About 1 US cent a week.",
    ),
}


def _strategy_meeting_text() -> dict[str, tuple[str, str]]:
    """The Strategy meeting's settings words: its own, the field map and its ten AI tasks."""
    words = dict(_MEETING_TEXT)
    for field, label in _FIELD_LABELS.items():
        words[STRATEGY_FIELDS[field]] = (
            f"Strategy meeting field: {label}",
            _READ_ONLY_FIELD_WORDS if field in _READ_ONLY_FIELDS else _FIELD_MAP_WORDS,
        )
    for task, (name, does, cost) in _STRATEGY_AI.items():
        words[f"ai_{task}_enabled"] = (
            f"AI: {name}",
            f"AI {does}. {cost} Estimates, TBC. Off until an admin switches it on.",
        )
        words[f"ai_{task}_cap_usd"] = (
            f"{name}: AI limit for one day (US$)",
            "The most it may cost in one day, from midnight in Melbourne, inside the cap for one "
            "day. At the limit, the page shows code's own words until tomorrow. TBC.",
        )
        words[f"model_{task}"] = (
            f"{name}: model",
            "The Claude model it uses. Empty: the call notes' model.",
        )
        words[f"effort_{task}"] = (
            f"{name}: effort",
            "How hard Claude thinks. Higher costs more and takes longer.",
        )
        words[f"think_first_{task}"] = (f"{name}: Think first", THINK_FIRST_WORDS)
        words[f"max_tokens_{task}"] = (f"{name}: output limit", OUTPUT_LIMIT_WORDS)
    return words


TEXT |= _strategy_meeting_text()


@dataclass(frozen=True)
class _HelperWords:
    """One AI helper's words (PLAN-V41 choice 29). All costs are the plan's estimates."""

    name: str  # before a colon: "Call tips: model"
    switch: str  # the switch's own label, a statement: Yes or No
    does: str  # what Claude does, and what shows while it is off
    cap: str  # "The most that {cap} may cost in one day"
    at_cap: str  # what shows once the limit is reached
    start: str  # the limit it starts with, in US$


# The seven helpers of a rep's own week (PLAN-V41 choice 29), beside PLAN-V35's five.
_REP_AI: Final[dict[str, _HelperWords]] = {
    "week_summary": _HelperWords(
        "The week's summary",
        "AI writes the week's summary",
        "Lets Claude write the summary on Calendar for each person with client meetings that "
        "week: one line for the week, then what each meeting is about and one suggestion, each "
        "with its source. It is written each weekday morning, and again when a meeting changes. "
        "Claude reads the notes of the last meeting and the last 3 calls with each company. About "
        "US$7 a month for 10 people (estimate). Off: the summary shows what we know, with no AI.",
        "the week's summaries",
        "a summary that isn't written yet shows what we know, with no AI",
        "1",
    ),
    "promises": _HelperWords(
        "What we promised",
        "AI finds what we promised",
        "Lets Claude read the notes of calls and meetings with a company someone meets soon, and "
        "list what we said we would do, each with the words that show it. Each note is read once. "
        "About US$4 a month for 10 people (estimate). Off: no promises show.",
        "reading the notes",
        "the notes that are left wait for the next time",
        "1",
    ),
    "thank_you": _HelperWords(
        "Thank-you email",
        "AI drafts the thank-you email",
        "Lets Claude draft a thank-you email from a meeting's notes once they are sent. The rep "
        "checks it and sends it from Outlook: Contour HQ never sends it. About US$1 a month for 10 "
        "people (estimate). Off: no draft shows.",
        "the drafts",
        "no new draft is written until tomorrow",
        "0.50",
    ),
    "day_plan": _HelperWords(
        "Plan my day",
        "AI plans the day's tasks",
        "Lets Claude put each person's tasks for the day in order, each with a short reason. Code "
        "finds the gaps between their meetings and how long each task takes. It is written each "
        "weekday morning. About US$5 a month for 10 people (estimate). Off: the plan shows code's "
        "own order.",
        "the plans",
        "a plan that isn't written yet shows code's own order",
        "1",
    ),
    "weekly_fill": _HelperWords(
        "Weekly report fills itself in",
        "AI fills in the weekly report each day",
        "Lets Claude add each weekday's wins, help and focus to a rep's weekly report, from their "
        "own notes. It never changes words the rep wrote. About US$2.50 a month for 10 people "
        "(estimate). Off: the report gets its draft on Friday only.",
        "filling in the reports",
        "the day is added the next weekday",
        "0.50",
    ),
    "team_summary": _HelperWords(
        "Team summary",
        "AI writes the team summary",
        "Lets Claude write three short parts from the weekly reports people sent: the wins, where "
        "people need help, and the week's focus. Each line says whose report it comes from. About "
        "US$0.20 a month (estimate). Off: no team summary shows.",
        "the team's summary",
        "it isn't written again until tomorrow",
        "0.50",
    ),
    "call_tips": _HelperWords(
        "Call tips",
        "AI writes call tips",
        "Lets Claude read the notes of a person's own calls every 4 weeks, and find up to 3 things "
        "their best calls share. Only that person can read their tips. About US$0.50 a month for "
        "10 people (estimate). Off: no tips show.",
        "everyone's tips",
        "the people who are left get theirs the next time",
        "0.50",
    ),
}


def _rep_ai_text() -> dict[str, tuple[str, str]]:
    """The seven helpers' settings words: each one's switch, its cap and its row in AI tasks."""
    words: dict[str, tuple[str, str]] = {}
    for task, helper in _REP_AI.items():
        words[f"ai_{task}_enabled"] = (helper.switch, helper.does)
        words[f"ai_{task}_cap_usd"] = (
            f"{helper.name}: AI limit for one day (US$)",
            f"The most that {helper.cap} may cost in one day, from midnight in Melbourne. At the "
            f"limit, {helper.at_cap}. It also counts in the cap for one day. US${helper.start} to "
            "start, TBC.",
        )
        words[f"model_{task}"] = (
            f"{helper.name}: model",
            "The Claude model it uses. Empty: the model for call notes.",
        )
        words[f"effort_{task}"] = (
            f"{helper.name}: effort",
            "How hard Claude thinks. Higher costs more and takes longer.",
        )
        words[f"think_first_{task}"] = (f"{helper.name}: Think first", THINK_FIRST_WORDS)
        words[f"max_tokens_{task}"] = (f"{helper.name}: output limit", OUTPUT_LIMIT_WORDS)
    return words


TEXT |= _rep_ai_text()

# The demo's switches (PLAN-V39 choice 10): the label is the menu's name for the project, and
# Settings → Demo writes "Show in the demo" beside it.
DEMO_SHOW_WORDS = (
    "Show {label} in the demo. Off hides it for everyone: its tab, its pages and what other "
    "pages show of it. Its samples stay, and on brings it back at once."
)
NO_SUCH_SETTING = "No setting has this name."
TEXT |= {
    demo_switch_of(project.id): (
        project.label,
        " ".join(filter(None, (DEMO_SHOW_WORDS.format(label=project.label), project.note))),
    )
    for project in DEMO_PROJECTS
}


# --- Kinds of setting ----------------------------------------------------------------------


def setting_type(key: str) -> SettingType:
    """How a setting's value is sent: from the type of its field in `Settings`.

    Money and shares (Decimal and float) are "decimal": always text on the wire.
    """
    annotation: Any = Settings.model_fields[key].annotation
    nullable = type(None) in get_args(annotation)
    if nullable:
        annotation = next(arg for arg in get_args(annotation) if arg is not type(None))
    if get_origin(annotation) is Literal:
        return "choice_or_null" if nullable else "choice"
    if annotation is bool:
        return "bool"
    if annotation is int:
        return "int"
    if annotation in (Decimal, float):
        return "decimal"
    if annotation is str:
        return "text"
    if get_origin(annotation) is list:
        return "emails"  # the only list a person can change: who gets the run email (PLAN-V37)
    raise TypeError(f"{key} has a type the Settings page does not know: {annotation!r}")


def setting_nullable(key: str) -> bool:
    """Whether a setting may be blank (None): its type in `Settings` allows it."""
    return type(None) in get_args(Settings.model_fields[key].annotation)


def text_max(key: str) -> int | None:
    """The most characters a text setting holds, from its field definition."""
    for item in Settings.model_fields[key].metadata:
        if isinstance(item, MaxLen):
            return int(item.max_length)
    return None


def setting_choices(key: str) -> list[str] | None:
    """The allowed values of a choice setting, or None."""
    annotation: Any = Settings.model_fields[key].annotation
    for arg in (annotation, *get_args(annotation)):
        if get_origin(arg) is Literal:
            return [str(item) for item in get_args(arg)]
    return None


def offered_choices(key: str, settings: Settings) -> list[str] | None:
    """The values a person may pick for a choice setting, or None. The browser's speech service
    is left out while the server doesn't allow it (`browser_speech_ok`, Levi's OK)."""
    choices = setting_choices(key)
    if choices is not None and key == "voice_tool" and not settings.browser_speech_ok:
        return [choice for choice in choices if choice != BROWSER_SERVICE]
    return choices


def decimal_text(value: Decimal | float) -> str:
    """A decimal as text with at least two places and no loss: 2.5 -> "2.50", 0.455 -> "0.455"."""
    exact = value if isinstance(value, Decimal) else Decimal(repr(value))
    text = format(exact, "f")
    if "." not in text:
        return f"{text}.00"
    places = len(text.split(".")[1])
    return text if places >= 2 else text + "0" * (2 - places)


def to_json(key: str, value: Any) -> SettingValue:
    """A setting's value as the plain JSON value the page and the table use. Blank is null."""
    if value is None:
        return None
    kind = setting_type(key)
    if kind == "decimal":
        return decimal_text(value)
    if kind == "int":
        return int(value)
    if kind == "emails":
        return [str(address) for address in value]
    plain: SettingValue = value  # a bool, a choice, or None
    return plain


# The most addresses in a list of emails: Resend's limit for one email (PLAN-V37 choice 21).
EMAILS_MAX = MAX_RECIPIENTS
# The most of a refused address an error repeats, so a long paste doesn't fill the page.
SHOWN_ADDRESS_MAX = 60
# The longest email address there is (RFC 5321's 256, less the brackets around it).
ADDRESS_MAX = 254
# A control character (NUL, which PostgreSQL can't store, a bell, a line break) or an invisible one
# (a zero-width space, a right-to-left mark, a byte-order mark), a line or paragraph separator, and
# characters with no letter at all (private use, a lone surrogate, unassigned). PLAN-V37 T4-3.
_HIDDEN_KINDS = frozenset({"Cc", "Cf", "Zl", "Zp", "Co", "Cs", "Cn"})
# The text kind's words for such a character, which emails say too.
CANT_BE_SAVED = "has a character that can't be saved"


def _hidden(text: str) -> bool:
    """Whether `text` holds a character no one types on purpose (`_HIDDEN_KINDS`)."""
    return any(unicodedata.category(char) in _HIDDEN_KINDS for char in text)


def _visible(text: str) -> str:
    """`text` without its hidden characters, as an error may repeat it."""
    return "".join(char for char in text if unicodedata.category(char) not in _HIDDEN_KINDS)


def _quoted(address: str) -> str:
    return address if len(address) <= SHOWN_ADDRESS_MAX else address[: SHOWN_ADDRESS_MAX - 1] + "…"


def email_list(raw: Any) -> list[str]:
    """A list of email addresses (PLAN-V37 choice 21), from a request or a stored row: a JSON
    list, or text with commas, semicolons or spaces between them, as the server's own list takes.
    Each address is checked as that list is (`core/config.py`), in lower case. Blanks are skipped.
    Raises ValueError with plain words for something that isn't an address (a quote in it too), a
    hidden or control character (`_hidden`: NUL would be a 500 from PostgreSQL), an address longer
    than `ADDRESS_MAX`, an address that is there twice and more than `EMAILS_MAX` addresses. An
    empty list is fine: no one gets it."""
    if isinstance(raw, str):
        raw = [part for part in re.split(r"[,;\s]+", raw) if part]
    if not isinstance(raw, list) or not all(isinstance(item, str) for item in raw):
        raise ValueError("Send a list of email addresses.")
    found: list[str] = []
    seen: set[str] = set()
    for item in raw:
        address = item.strip().lower()
        if not address:
            continue
        if _hidden(address):
            raise ValueError(
                f"{_quoted(_visible(address))} {CANT_BE_SAVED}, like a hidden space. "
                "Type the address again."
            )
        if len(address) > ADDRESS_MAX:
            raise ValueError(
                f"{_quoted(address)} is too long for an email address: "
                f"{ADDRESS_MAX} characters at most."
            )
        if '"' in address or not is_address(address):
            raise ValueError(f"{_quoted(address)} isn't an email address.")
        if address in seen:
            raise ValueError(f"{_quoted(address)} is in the list twice.")
        seen.add(address)
        found.append(address)
    if len(found) > EMAILS_MAX:
        extra = len(found) - EMAILS_MAX
        raise ValueError(f"{EMAILS_MAX} addresses at most. Remove {extra}.")
    return found


def _read(key: str, raw: Any, *, strict: bool, choices: list[str] | None = None) -> Any:
    """A value from a request (strict) or from a stored row (lenient), as a Python value for
    `Settings`. Raises ValueError with a plain message when it can't be used. It does not check
    bounds: `Settings` does. `choices` narrows a choice setting's values (`offered_choices`).
    A setting that may be blank takes null, or text with nothing but spaces, as blank."""
    kind = setting_type(key)
    blank = raw is None or (isinstance(raw, str) and not raw.strip())
    if blank and kind != "choice_or_null" and setting_nullable(key):
        return None
    if kind == "emails":
        return email_list(raw)
    if kind == "text":
        if not isinstance(raw, str):
            raise ValueError("Send this as text.")
        text = " ".join(raw.split())  # one line, its spaces squeezed
        if not text:
            raise ValueError("Write something here.")
        # A control character, like NUL (PostgreSQL can't store it); line breaks are gone already.
        if any(unicodedata.category(char) == "Cc" for char in text):
            raise ValueError(f"This text {CANT_BE_SAVED}.")
        return text
    if kind == "int":
        if isinstance(raw, bool) or not isinstance(raw, int):
            raise ValueError("Send a whole number, like 12.")
        return raw
    if kind == "decimal":
        if isinstance(raw, str):
            text = raw.strip()
        elif not strict and isinstance(raw, int | float) and not isinstance(raw, bool):
            text = repr(raw)  # a row someone wrote by hand with a number
        else:
            raise ValueError('Send this as a string, like "2.50".')
        try:
            number = Decimal(text)
        except InvalidOperation:
            raise ValueError("This isn't a number.") from None
        if not number.is_finite():
            raise ValueError("This isn't a number.")
        return number
    if kind == "bool":
        if not isinstance(raw, bool):
            raise ValueError("Send true or false.")
        return raw
    allowed = (setting_choices(key) if choices is None else choices) or []
    if raw is None and kind == "choice_or_null":
        return None
    if not isinstance(raw, str) or raw not in allowed:
        extra = ", or null for the default" if kind == "choice_or_null" else ""
        raise ValueError(f"Send one of: {', '.join(allowed)}{extra}.")
    return raw


# --- Working out the settings in use -------------------------------------------------------


@dataclass(frozen=True)
class Resolved:
    """The result of laying the stored overrides over .env."""

    settings: Settings  # in use now, clamped to the ceilings
    base: Settings  # .env and the defaults only, clamped. What a reset goes back to.
    used: Mapping[str, Any]  # the overrides that took part, as Python values
    ignored: tuple[str, ...]  # stored editable keys left out because they no longer fit


def resolve_settings(base: Settings, rows: Mapping[str, Any]) -> Resolved:
    """The settings in use, from `base` (.env) and the stored rows. Pure: no database.

    Rows for keys that are not editable are dropped first. Then the rest are checked together; a
    row that makes the result invalid is left out and the rest are tried again, so one bad row
    can never stop the backend.
    """
    wanted: dict[str, Any] = {}
    ignored: list[str] = []
    editable = editable_keys(base)
    for key, raw in rows.items():
        if key not in editable:
            continue  # a ceiling, an env-only switch or an unknown name: never from the table
        try:
            wanted[key] = _read(key, raw, strict=False)
        except ValueError:
            ignored.append(key)
    values = base.model_dump()
    while wanted:
        try:
            checked = Settings.model_validate(values | wanted)
        except ValidationError as error:
            bad = {str(item["loc"][0]) for item in error.errors() if item["loc"]} & wanted.keys()
            # With no override to blame, .env itself is the odd one out: use it as it is.
            for key in bad or list(wanted):
                del wanted[key]
                ignored.append(key)
            continue
        if ignored:
            log.warning("settings_rows_ignored", extra={"keys": sorted(ignored)})
        return Resolved(clamp_to_ceilings(checked), base, dict(wanted), tuple(ignored))
    if ignored:
        log.warning("settings_rows_ignored", extra={"keys": sorted(ignored)})
    return Resolved(base, base, {}, tuple(ignored))


async def _load_rows(session: AsyncSession, base: Settings) -> dict[str, Any]:
    result = await session.execute(
        select(Setting.key, Setting.value).where(Setting.key.in_(editable_keys(base)))
    )
    return {key: value for key, value in result.all()}


async def effective_settings(session: AsyncSession, *, base: Settings | None = None) -> Settings:
    """The settings in use now: .env, then the person's overrides, clamped to the ceilings.

    `base` is for tests. It is the .env settings (the default is `get_settings()`).
    """
    base = base or get_settings()
    return resolve_settings(base, await _load_rows(session, base)).settings


async def resolved_settings(session: AsyncSession, *, base: Settings | None = None) -> Resolved:
    """The settings in use now, with .env's (what a reset goes back to) and the overrides in use,
    for a page that shows each one's default, like Admin's AI tasks (PLAN-V31 choice 11)."""
    base = base or get_settings()
    return resolve_settings(base, await _load_rows(session, base))


# --- The Settings page ---------------------------------------------------------------------


def _editable_field(key: str, resolved: Resolved) -> SettingField:
    kind = setting_type(key)
    label, description = TEXT[key]
    default = getattr(resolved.base, key)
    value = getattr(resolved.settings, key)
    low: SettingValue = None
    high: SettingValue = None
    if kind == "text":
        high = text_max(key)  # the most characters, for the page's box
    elif kind == "emails":
        high = EMAILS_MAX  # the most addresses
    elif kind in ("int", "decimal"):
        raw_low, raw_high = field_bounds(key)
        if key in CEILINGS:  # the page shows the real top: the lower of the field's and the ceiling
            raw_high = min(raw_high, getattr(resolved.base, CEILINGS[key]))
        low, high = to_json(key, raw_low), to_json(key, raw_high)
    return SettingField(
        key=key,
        label=label,
        description=description,
        type=kind,
        min=low,
        max=high,
        choices=offered_choices(key, resolved.base),
        default=to_json(key, default),
        value=to_json(key, value),
        overridden=key in resolved.used and value != default,
        editable=True,
        nullable=setting_nullable(key),
    )


def _env_only_field(key: str, base: Settings) -> SettingField:
    label, description = TEXT[key]
    code_default = Settings.model_fields[key].default
    return SettingField(
        key=key,
        label=label,
        description=description,
        type=setting_type(key),
        min=None,
        max=None,
        choices=None,
        default=to_json(key, code_default),
        value=to_json(key, getattr(base, key)),
        overridden=False,  # a person can't override these here
        editable=False,
        nullable=setting_nullable(key),
    )


def build_settings_out(resolved: Resolved, daily_left_usd: Decimal) -> SettingsOut:
    """Every setting the page shows. Pure: no database. On the demo site its switches come
    after the settings a person may change, in the menu's order (PLAN-V39 choice 10)."""
    fields = [_editable_field(key, resolved) for key in editable_keys(resolved.base)]
    fields += [_env_only_field(key, resolved.base) for key in ENV_ONLY_KEYS]
    return SettingsOut(fields=fields, daily_left_usd=daily_left_usd)


async def _daily_left(session: AsyncSession) -> Decimal:
    """What is left of the daily limit, to the cent and rounded down. It counts what this process
    has spent but not logged, and what its running requests hold."""
    from core.claude.client import claude_holder

    return whole_cents(await claude_holder.daily.remaining(session=session, fresh=True))


async def get_settings_out(session: AsyncSession, *, base: Settings | None = None) -> SettingsOut:
    """Every setting for the Settings page, with its bounds, default and current value."""
    base = base or get_settings()
    resolved = resolve_settings(base, await _load_rows(session, base))
    return build_settings_out(resolved, await _daily_left(session))


# --- Changing them -------------------------------------------------------------------------


def _error(key: str, message: str) -> FieldError:
    return FieldError(field=f"body.values.{key}", message=message)


def _speech_off() -> FieldError:
    return _error("voice_tool", BROWSER_SPEECH_OFF_DETAIL)


def _invalid(errors: list[FieldError]) -> Problem:
    """The 422 for a change that can't be saved. Asking for the browser's speech service while the
    server doesn't allow it has its own title, detail and code, `browser_speech_off`. Every field
    that is wrong is still listed."""
    listed = [error.model_dump() for error in errors]
    if _speech_off() in errors:
        return Problem(
            422,
            BROWSER_SPEECH_OFF_TITLE,
            BROWSER_SPEECH_OFF_DETAIL,
            code="browser_speech_off",
            errors=listed,
        )
    return Problem(
        422,
        "The settings aren't valid",
        "Nothing was changed. Fix the fields listed in errors.",
        errors=listed,
    )


BOUND_WORDS = {
    "greater_than_equal": ("ge", "Must be at least"),
    "less_than_equal": ("le", "Must be at most"),
    "greater_than": ("gt", "Must be more than"),
    "less_than": ("lt", "Must be less than"),
}


def _shown(key: str, value: Any) -> str:
    """A number as the page shows it: money and shares as text with two places, ints as they are."""
    return decimal_text(value) if setting_type(key) == "decimal" else str(value)


def _message(key: str, item: Mapping[str, Any]) -> str:
    """A pydantic error in plain words."""
    kind = str(item["type"])
    context: Mapping[str, Any] = item.get("ctx") or {}
    if kind in BOUND_WORDS:
        name, words = BOUND_WORDS[kind]
        if name in context:
            return f"{words} {_shown(key, context[name])}."
    if kind == "literal_error":
        return f"Send one of: {', '.join(setting_choices(key) or [])}."
    if kind == "string_too_long" and "max_length" in context:
        return f"Use at most {context['max_length']} characters."
    if kind.endswith(("_parsing", "_type", "_from_float")) or kind == "finite_number":
        return "This isn't a valid number."
    return str(item["msg"])


def _field_errors(error: ValidationError) -> list[FieldError]:
    seen: set[tuple[str, str]] = set()
    found: list[FieldError] = []
    for item in error.errors():
        if not item["loc"]:
            continue
        key = str(item["loc"][0])
        message = _message(key, item) if key in Settings.model_fields else str(item["msg"])
        if (key, message) not in seen:
            seen.add((key, message))
            found.append(_error(key, message))
    return found or [_error("settings", "These settings don't fit together.")]


def _parse_patch(
    values: Mapping[str, SettingValue], base: Settings
) -> tuple[dict[str, Any], list[FieldError]]:
    """Checks each key and the kind of each value. Bounds and rules between settings come next.
    The browser's speech service is refused while the server (`base`) doesn't allow it."""
    parsed: dict[str, Any] = {}
    errors: list[FieldError] = []
    editable = editable_keys(base)
    for key, raw in values.items():
        # One of the demo's switches is no setting at all unless this is the demo site.
        if key not in Settings.model_fields or (key in DEMO_SWITCHES and not base.demo_mode):
            errors.append(_error(key, NO_SUCH_SETTING))
        elif key not in editable:
            errors.append(_error(key, ENV_ONLY_NOTE))
        elif key == "voice_tool" and raw == BROWSER_SERVICE and not base.browser_speech_ok:
            errors.append(_speech_off())
        elif base.demo_mode and key in DEMO_OFF and raw is True:
            # PLAN-V39 choice 8: the settings read it as off anyway. Say so, instead of a save
            # that changes nothing.
            errors.append(_error(key, DEMO_OFF_NOTE))
        else:
            try:
                parsed[key] = _read(key, raw, strict=True, choices=offered_choices(key, base))
            except ValueError as problem:
                errors.append(_error(key, str(problem)))
    return parsed, errors


async def _lock(session: AsyncSession) -> None:
    """Takes the settings lock until this transaction ends."""
    await session.execute(select(func.pg_advisory_xact_lock(SETTINGS_LOCK)))


async def patch_settings(
    session: AsyncSession,
    values: dict[str, SettingValue],
    *,
    check: SettingsCheck | None = None,
) -> SettingsOut:
    """Changes some settings, all or none. Returns the page as it is afterwards.

    Raises Problem 422 with `errors` as `body.values.<key>` for an unknown or env-only key, a
    value of the wrong kind, a value outside its bounds or above its ceiling, a pair that
    breaks a rule between settings (every setting in the rule is named), and what `check` finds
    (an AI task's Think first, PLAN-V31). The browser's speech service while the server doesn't
    allow it is a 422 `browser_speech_off`. A value equal to the default is not stored: it removes
    the override.
    """
    base = get_settings()
    parsed, errors = _parse_patch(values, base)
    if errors:
        raise _invalid(errors)
    await _lock(session)
    # Start from the overrides that are in use, so a stale row can't make this change fail.
    wanted = {**resolve_settings(base, await _load_rows(session, base)).used, **parsed}
    try:
        checked = Settings.model_validate(base.model_dump() | wanted)
    except ValidationError as error:
        raise _invalid(_field_errors(error)) from None
    for key in parsed:
        top = getattr(base, CEILINGS[key]) if key in CEILINGS else None
        if top is not None and getattr(checked, key) > top:
            message = f"Must be at most {_shown(key, top)}. The ceiling on the server is lower."
            errors.append(_error(key, message))
    if check is not None:
        errors += [_error(key, message) for key, message in check(checked, parsed.keys())]
    if errors:
        raise _invalid(errors)

    store: dict[str, SettingValue] = {}
    remove: list[str] = []
    for key in parsed:
        value = getattr(checked, key)
        if value == getattr(base, key):
            remove.append(key)  # the default again: no row
        else:
            store[key] = to_json(key, value)
    await _write(session, store, remove)
    await session.commit()
    return await get_settings_out(session, base=base)


async def _write(
    session: AsyncSession, store: Mapping[str, SettingValue], remove: list[str]
) -> None:
    if remove:
        await session.execute(delete(Setting).where(Setting.key.in_(remove)))
    if store:
        statement = insert(Setting).values([{"key": k, "value": v} for k, v in store.items()])
        await session.execute(
            statement.on_conflict_do_update(
                index_elements=[Setting.key],
                set_={"value": statement.excluded.value, "updated_at": func.now()},
            )
        )


async def reset_setting(
    session: AsyncSession, key: str, *, check: SettingsCheck | None = None
) -> SettingsOut:
    """Removes one override, so the setting goes back to its default. A key with no override is
    fine. Raises Problem 404 for a key that is not an editable setting, and a 422 (as a change)
    when `check` finds the default would leave a problem, like an AI task with Think first off at
    extra high effort once a shared effort goes back to it (PLAN-V31)."""
    base = get_settings()
    if key not in editable_keys(base):
        raise Problem(
            404,
            "No such setting",
            "No setting a person can change has this name. "
            "Settings set on the server can't be reset here.",
            code="setting_not_found",
        )
    await _lock(session)
    if check is not None:
        rows = await _load_rows(session, base)
        rows.pop(key, None)
        after = resolve_settings(base, rows).settings
        errors = [_error(name, message) for name, message in check(after, {key})]
        if errors:
            raise _invalid(errors)
    await session.execute(delete(Setting).where(Setting.key == key))
    await session.commit()
    return await get_settings_out(session)


async def reset_settings(session: AsyncSession, keys: Collection[str]) -> None:
    """Removes the overrides of these settings in one step, like an AI task's own four (PLAN-V31
    choice 11, its Reset). Each must be an editable setting (a mistake in the code otherwise)."""
    unknown = sorted(set(keys) - set(EDITABLE_KEYS))
    if unknown:
        raise ValueError(f"Not settings a person can change: {unknown}")
    await _lock(session)
    await session.execute(delete(Setting).where(Setting.key.in_(list(keys))))
    await session.commit()
