"""Draws the database schema from the live database into engine/schema/SCHEMA-<migration>.md.

From engine/backend, after every migration:

    uv run --no-sync python scripts/schema_map.py

The file is named after the migration the database is at, like SCHEMA-0008.md, so the same
name always means the same schema. The newest number is the current one. Each file has a
diagram (Mermaid, which GitHub, Obsidian and Notion draw), every table with its columns, keys,
indexes and checks, and what changed since the file before it.

It reads the shape of the database only: never a row, and no counts, so a file changes only when
the schema does. The connection is read only. `--check` writes nothing: it fails when the saved
file for this migration is missing or no longer matches the database, which means a table was
changed outside a migration.
"""

import argparse
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import psycopg

from core.config import ENGINE_DIR, get_settings

OUT_DIR = ENGINE_DIR / "schema"
SCHEMA_ORDER = ("core", "lead_finder", "langgraph")
DIAGRAM_SKIP = frozenset({"langgraph"})  # the library's own tables, not ours to draw
DELETE_RULES = {"a": "", "r": "restrict", "c": "cascade", "n": "set null", "d": "set default"}

SCHEMA_NOTES = {
    "core": "Shared by every project.",
    "lead_finder": "The Lead Finder only.",
    "finance": (
        "Finance only: claims, their receipts and their categories; and card coding: the account "
        "list, card statements, their lines, receipts and exports."
    ),
    "strategy_meeting": (
        "The Strategy meeting only (PLAN-V38): the key projects list and its history, status "
        "updates, meetings with their copies of the list, notes, actions, agreed changes, what "
        "was sent, Remind, what AI found, and the AI text written ahead."
    ),
    "langgraph": (
        "LangGraph's own checkpoint tables. LangGraph creates and updates them, not our migrations."
    ),
}

# What each table is for. Written by hand: a table that is missing here shows "(no description
# yet)" and the script says so, so a new table gets a line when it is added.
PURPOSE = {
    "calendar.connections": (
        "One row per person who connected their Outlook calendar (PLAN-V35 Part 6): who they "
        "are at Microsoft, their tokens (locked text, never shown), when the access token runs "
        "out, their time zone, whether it can make Teams meetings (PLAN-V41) and the last error. "
        "Also a sign-in on its way: the hash of its single-use state and of its browser's mark, "
        "for 10 minutes."
    ),
    "calendar.bookings": (
        "One row per client meeting booked here (PLAN-V35 Part 6): who booked it, from where, "
        "Outlook's event, HubSpot's meeting and write, the company, deal and contact (ids and "
        "names, never the guest's email), the times, the place, what it is about and where an "
        "online one is held (PLAN-V41), its status, the pre-read and the follow-up's state."
    ),
    "core.runs": "One row per research run: its kind, status, settings, caps and cost.",
    "core.run_events": "The ordered event log of a run, which is what the live run page shows.",
    "core.searches": "The search log: every Claude request, with its tokens, sources and cost.",
    "core.memory": "Saved notes with a vector, for finding similar companies (pgvector).",
    "core.settings": "The settings changed on the Settings page: a key and a JSON value.",
    "core.user_prefs": (
        "Each person's own choices, one row a person and key, like the dashboard that opens "
        "first for them (PLAN-V30). They go with the person."
    ),
    "core.users": (
        "The people who may sign in: the login names, the password's argon2id hash, and the "
        "count of wrong tries and the lock. Since PLAN-V37, an invite's code as a hash with an "
        "encrypted copy, and when a person was deleted and by whom (hidden, record kept)."
    ),
    "core.sessions": (
        "One row for each signed-in browser. Only a hash of the cookie's token is kept, so a "
        "copy of the database can't be used to sign in."
    ),
    "core.audit_log": (
        "The sign-in log: every sign-in, failure, lock, sign-out and password change, with the "
        "time and the IP address. Never a password or a token."
    ),
    "core.schedules": (
        "Jobs that start on their own: how often and when (in Melbourne time), whether each is "
        "on, when it runs next, and how the last start went. One row for each job."
    ),
    "core.property_records": (
        "Our copy of what Property Daily (or Arealytics) told us about a company's office: a "
        "lease, a move, a need for space or a fitout, with its link and date. Each fact is saved "
        "once. Since PLAN-V34 a record can also come from a newsletter (source newsletter, via "
        "rss)."
    ),
    "core.newsletter_items": (
        "Each item of a newsletter's RSS or Atom file (PLAN-V34): the outlet, title, link, date "
        "and a plain-text summary of at most 500 characters, kept once by its link, with when we "
        "read it and when Claude read its headline. Emails and phone numbers are hidden first."
    ),
    "core.property_lookups": (
        "When each tool was last asked about each company, what it said and how many records it "
        "gave. A lookup is reused for 30 days."
    ),
    "core.source_reads": (
        "One row for every page a tool served us: the kind of page, when, how it went and how "
        "long it took. Never the page itself. It counts the pages of a day and of a run."
    ),
    "core.source_state": (
        "One row for each tool: a 24-hour pause after a block and why, the last problem, and the "
        "last good sign-in."
    ),
    "core.coresignal_calls": (
        "Every request to Core Signal, free or paid (PLAN-V30): when, why, what kind, its answer, "
        "the credits it was charged, the credits Core Signal said were left, the error in our own "
        "words and the run that asked. The month's credit budget is counted from it."
    ),
    "core.company_growth": (
        "One snapshot of a company's Core Signal numbers each Melbourne month, by its website "
        "(PLAN-V30): headcount now, 12 months ago and in Australia, job ads, and the whole kept "
        "record. Company numbers only, never a person."
    ),
    "core.coresignal_changes": (
        "What changed at a company we follow (PLAN-V30 T2-3 and T2-5): Core Signal's change "
        "alerts as they come, and the monthly tracking's big moves. The company (website, Core "
        "Signal id, HubSpot id, or the project whose tick opens it), which fields changed, the "
        'numbers kept, and its big moves, which make "Jump on this now". Company numbers and '
        "job titles only, never a person."
    ),
    "core.contact_clicks": (
        "The click log of Get email and Get phone (PLAN-V34): who asked, when, the project and "
        "its own reference (a lead's id), the company's name, the kind, how it went and the "
        "credits. A month's credits of each kind are counted from it for its cap. Never the email, "
        "the phone or the person's name."
    ),
    "core.abn_lookups": (
        "ABN Lookup's answers (PLAN-V34 T6-2), each used again for a month: an ABN's record "
        "(kind abn: the official name, active or cancelled and since when, the entity type and "
        "the state) and a search by name in one state (kind name: the ABN it matched, or none). "
        "Public register data about a business, with no contact details."
    ),
    "core.hubspot_companies": (
        "Our copy of HubSpot's companies, from the sync (source api) or an export upload "
        "(source export)."
    ),
    "core.hubspot_offices": (
        "One row per office of a HubSpot company. In HubSpot these are company fields, one "
        "group per city, so an office is replaced with its company."
    ),
    "core.hubspot_deals": (
        "HubSpot deals: the stage label, the pipeline, amount and close date, and for the Deals "
        "tab the time in stage, the last and next activity, the count of contacts and Contour's "
        "own fields (PLAN-V29)."
    ),
    "core.hubspot_deal_stages": (
        "Every stage of every HubSpot deal pipeline, with its labels, its place and HubSpot's own "
        "closed flag. A deal is active when its stage isn't closed. The sync replaces them all "
        "each time (PLAN-V29)."
    ),
    "core.hubspot_deal_contacts": (
        "Which contacts are on each HubSpot deal: two ids, nothing else. Saved once the key may "
        "read contacts. A link goes with its deal (PLAN-V29)."
    ),
    "core.hubspot_owners": "HubSpot users who own records: the id and name only, never an email.",
    "core.hubspot_owner_teams": (
        "The HubSpot team each owner is in, for Meetings' My team: ids and the team's name only. "
        "The sync replaces them all each time (PLAN-V18)."
    ),
    "core.hubspot_syncs": (
        "One row per HubSpot sync: full or changes only, what it read and saved, and any error. "
        "Only one can be running."
    ),
    "core.hubspot_writes": (
        "Every write to HubSpot a person asked for: the plan they saw, each step's result. The "
        "id is the write's key, so it is written once only."
    ),
    "core.hubspot_meetings": (
        "Our copy of HubSpot's meetings from 90 days back to 60 days ahead (TBC): the company, "
        "the people as ids only, when, where, the outcome and the internal notes, with emails "
        "and phone numbers left out (PLAN-V17)."
    ),
    "core.hubspot_meeting_reads": (
        "One row for each read of HubSpot's meetings (the daily one, or a refresh): how it "
        "ended and how many changed. The 15-minute rule and the meetings' status read it."
    ),
    "lead_finder.leads": (
        "One row per researched company. `card` holds the whole lead card. The other columns "
        "are copies, for filtering and sorting."
    ),
    "lead_finder.rivals": (
        "Rivals of a good lead in a booming industry, to research in a later run (PLAN-V9 B5)."
    ),
    "lead_finder.signalhire_details": (
        "Signal Hire's company record, saved so a company is paid for once a month."
    ),
    "lead_finder.coresignal_details": (
        "Core Signal's growth numbers for a company, by its website (PLAN-V29 T2-3): the "
        "headcount now and 12 months before, and the job ads open, saved so a company is paid "
        "for once a month. Counts and a company name only."
    ),
    "companies.voice_sessions": (
        "One row for each live voice talk (PLAN-V28): who, when, its status and why it ended, "
        "tokens, seconds, tool calls, reconnects and the estimated US$. Counts only: no sound, no "
        "words, no names. The resume handle is cleared when the talk ends."
    ),
    "companies.research_reports": (
        "One row for each research of a company (PLAN-V29): the company as asked for and its key, "
        "the run, the style, the cost, who started it and when, and once the run ends the "
        "report (facts with sources, signs, tier and score, Why now, findings) or why it failed. "
        "No email address or phone number."
    ),
    "companies.account_scans": (
        "My accounts' monthly scan (PLAN-V29), one row a month: running, done, stopped or "
        "failed, how far its news pass got, how many people, companies and picks, and what the "
        "month's news checks cost under which cap."
    ),
    "companies.account_news": (
        "What the monthly scan's news check found for one HubSpot company in one month (PLAN-V29): "
        "each item's kind, words, day, link and strength, and what the check cost. A company is "
        "checked once a month. No email address or phone number."
    ),
    "companies.account_picks": (
        "Each HubSpot owner's companies most worth a call in a month (PLAN-V29), ranked from 1, "
        "with the score, Jump on this now, and the reasons with their sources and links."
    ),
    "companies.deal_reviews": (
        "One row for each review of a deal (PLAN-V29): reviewing, then ready with the checked "
        "review and the facts it cites, or failed with why in plain words. Its cost, whether it "
        "used the company's research report, who started it and when. One runs for a deal at a "
        "time. No email address or phone number."
    ),
    "companies.deal_not_now": (
        "One person's Not now on a deal's line in Today (PLAN-V29): the deal and when its line "
        "shows again (7 days on). One a person and deal; with sign-in off, nobody signed in has "
        "one of their own."
    ),
    "finance.categories": (
        "What a claim can be for, like Travel and parking (PLAN-V35). The first eight come with "
        "the migration. An admin renames one or switches it off in the Data tab; one that claims "
        "use is never deleted."
    ),
    "finance.claims": (
        "One row for each claim (PLAN-V35): who it is for, the day of the spend, what for, the "
        "category, the client job (a kind, an id as text and a label), the amount and GST in "
        "whole cents, and its step: sent, approved, paid, sent back or withdrawn. An approved, "
        "paid or sent-back claim says who decided and when; a paid one has its pay date and who "
        "marked it. A deleted claim stays, with deleted_at set."
    ),
    "finance.receipts": (
        "A claim's receipt, the file itself (PLAN-V35): a JPEG, PNG or PDF of 2 MB at most, its "
        "size and the SHA-256 of its bytes, to spot the same receipt twice. One a claim, in its "
        "own table so listing claims never loads a file. Only the claimant and the approvers "
        "can open one."
    ),
    "finance.accounts": (
        "Contour's account list, the chart of accounts (PLAN-V35 Part 3): each account's code, "
        "name and kind, loaded from a file exported from Xero or MYOB. A load that no longer has "
        "an account switches it off; none is deleted, because card lines point at it."
    ),
    "finance.column_maps": (
        "Which column of a bank's card statement file is the date, the description, the amount "
        "and the card holder, and whether a spend is above or below zero there (PLAN-V35). Kept "
        "by the header's hash, so next month's file loads in one step."
    ),
    "finance.statements": (
        "One loaded card statement file (PLAN-V35): its month, a label, how many lines it "
        "brought, who loaded it and when, its last export, and where Claude's suggestions stand "
        "(running, ready or failed, with one plain line and the cost). The file isn't kept."
    ),
    "finance.card_lines": (
        "One line of a card statement (PLAN-V35): the day, the description, the amount in whole "
        "cents, the card holder as a card's last 4 digits or a name, a suggestion (sure with a "
        "code, or a question with two answers) from Claude or from code's own rule, the account "
        "it is coded to with who and when, a note, and its step: to_code, coded or exported."
    ),
    "finance.card_exports": (
        "One export of a month's coded card lines, in Xero's or MYOB's layout (PLAN-V35): how "
        "many lines, their total, who made it and when. Its lines point at it, so the same "
        "export always gives the same file."
    ),
    "finance.card_receipts": (
        "A card line's receipt, the file itself (PLAN-V35): a JPEG, PNG or PDF of 2 MB at most, "
        "one a line. Only people with the Card coding tick can open one."
    ),
    "ops.jobs": (
        "One fit-out after its deal is won (PLAN-V35): the client (the HubSpot company's id as "
        "our copy keeps it, and its name), the deal (one deal makes one job, deleted or not), "
        "the site, the project manager, the stage, the start and handover dates, the budget and "
        "what is spent in whole cents, how much is done, a note, where it came from (a won "
        "deal, by hand or the old tool's file), a version that goes up at every change, and a "
        "soft delete. No email address or phone number."
    ),
    "ops.variations": (
        "A job's changes the client must approve (PLAN-V35): what, the amount in cents (a "
        "credit is below zero), the day sent, waiting, approved or declined, and the day "
        "decided."
    ),
    "ops.job_changes": (
        "A job's history (PLAN-V35): who changed what and when, with the value before and "
        "after as text. The stage's moves, the handover dates, the budget, the project manager, "
        "and when it was added, deleted or brought back."
    ),
    "ops.csv_layouts": (
        "Which column of the old tool's jobs file is which (PLAN-V35), kept by the hash of the "
        "file's header, so the same header loads in one step next time."
    ),
    "companies.weekly_reports": (
        "One weekly report a person and week (PLAN-V35): code's numbers for the week, the three "
        "questions, AI's checked draft of the answers, the person's own answers, whether it is "
        "drafting, ready, failed or sent, the cost, and when it was sent and nudged. Since "
        "PLAN-V41, what AI added to it each weekday too. Never an email or a phone number."
    ),
    "companies.call_picks": (
        "Each person's first calls for a day (PLAN-V35): code's candidates, the three picked "
        "with why now and a first line, whether AI or code wrote them, and the cost. One a "
        "person and day, written by the morning job, so Today only reads it."
    ),
    "companies.week_summaries": (
        "Calendar's summary of one person's client meetings in a week (PLAN-V41), one a person "
        "and week: a line for the week, each meeting's line and suggestion with their sources, "
        "the meetings it was written from, when they last changed, how many times it was written "
        "again that day, and the cost. It goes when the person is deleted."
    ),
    "companies.promise_reads": (
        "The notes of calls and meetings AI has read for promises (PLAN-V41), one row a note by "
        "HubSpot's own id, so none is read twice. How it ended, how many promises it gave and "
        "the cost. Never a word of the note."
    ),
    "companies.promises": (
        "One thing Contour said it would do for a client (PLAN-V41): its words and the words in "
        "the note that show it, the company, whose it is, the day it names, open, done or not a "
        "promise, and its HubSpot task with the state last seen."
    ),
    "companies.thank_yous": (
        "The draft of a meeting's thank-you email (PLAN-V41), one a meeting: whose it is, the "
        "person's name (never an address), Claude's checked lines, the subject and words as the "
        "person left them, and the cost. Contour HQ never sends it."
    ),
    "companies.day_plans": (
        "Plan my day (PLAN-V41), one a person and day: the day's tasks and meetings in order with "
        "a reason each, the tasks that didn't fit, whether AI or code chose the order, how often "
        "it was made again, and the cost. It goes when the person is deleted."
    ),
    "companies.weekly_summaries": (
        "The team's week in three short parts (PLAN-V41), one a week: the wins, where people need "
        "help and the focus, each line with the reports it comes from, which sent reports it "
        "read and how many were due, and the cost."
    ),
    "companies.call_tips": (
        "What one person's best calls share (PLAN-V41), one row a person: up to 3 tips with the "
        "calls that show each, and when they were made. Only that person can read them. It goes "
        "when the person is deleted."
    ),
    "companies.call_rests": (
        "Someone a person stopped ringing, from Try again's Stop trying (PLAN-V41): the contact, "
        "or only the company, and since when. Undo deletes the row. It stays when the person is "
        "deleted, so Restore brings it back."
    ),
    "dashboards.notes": (
        "The AI notes on Reporting (PLAN-V35), written ahead by a job: one a module, kind and "
        "period, with the facts Claude saw (counts only), its checked lines, code's own lines "
        "for when AI is off or fails, and the cost. A report only reads it."
    ),
    "strategy_meeting.projects": (
        "The key projects list (PLAN-V38): one row for each HubSpot deal ever on it, with its "
        "names as they were, its group (BD or CR), Focus follow-up, the rating, the strategy "
        "date, the Client relations rep kept here, a day to talk about it first, who added it, "
        "and a taking off that keeps the row and its history."
    ),
    "strategy_meeting.project_changes": (
        "The list's history (PLAN-V38): added, taken off, moved, and the fields kept in Contour "
        "HQ, with the value before and after, who, when and where the change was made."
    ),
    "strategy_meeting.updates": (
        "One status update a project and meeting day (PLAN-V38): AI's draft and what it is from, "
        "code's own draft, the rep's choice and next action, what was saved, by whom and when, "
        "its state, the HubSpot write it made, and the cost."
    ),
    "strategy_meeting.update_fields": (
        "A draft's suggested fills and the rep's own changes to a deal's fields (PLAN-V38): one "
        "a field, its value in its own typed column (money in whole cents), its source, and "
        "whether it is filled."
    ),
    "strategy_meeting.reminders": (
        "Each Remind email (PLAN-V38): who was reminded, by whom, the Melbourne day and the "
        "meeting. At most one a person and day."
    ),
    "strategy_meeting.meetings": (
        "One strategy meeting (PLAN-V38), from Start meeting to the minutes: the chair, the "
        "times, the step on screen, who came, AI's summary and the edited one, where a "
        "transcript came from (never the transcript), and when the minutes and the summary were "
        "sent. At most one is open."
    ),
    "strategy_meeting.meeting_projects": (
        "Each meeting's copy of the list as it stood (PLAN-V38): the section, the order, the "
        "value in whole cents, the dates, the rating, the status, the next action, the reps, the "
        "flags, ready, and discussed or nothing to discuss."
    ),
    "strategy_meeting.notes": (
        "What was said or typed in a meeting (PLAN-V38), saved as it was made, with what AI "
        "made of it. The browser's own key saves a note sent twice once."
    ),
    "strategy_meeting.actions": (
        "What a person agreed to do in a meeting (PLAN-V38): the owner, the due date, the deal "
        "and its HubSpot task, done or closed, the newer action that replaces it, and Looks done "
        "with its proof."
    ),
    "strategy_meeting.agreed_changes": (
        "The HubSpot changes a meeting agreed (PLAN-V38): a deal's field from and to, a task's "
        "new due date, or an old task closed."
    ),
    "strategy_meeting.sends": (
        "Each part the minutes send (PLAN-V38): a task, a task's change, a deal's change, a "
        "deal's note or an email, with its own key so a retry never sends it twice, its state "
        "and the HubSpot write it made. An email names its person, never an address."
    ),
    "strategy_meeting.findings": (
        "What AI found in a meeting's notes or transcript (PLAN-V38): what the live notes "
        "missed and its recommendations, each with a short quote, who said it and when. The "
        "transcript itself is never kept."
    ),
    "strategy_meeting.written_ahead": (
        "The Strategy meeting's AI text written ahead by a job (PLAN-V38), one a kind and "
        "subject: the question to ask, the win plan, the handover note, news, the monthly list "
        "check, a head start and the realistic total's Why. Claude's checked lines, code's own, "
        "the sources, the edited text and the cost. A page only reads it."
    ),
    "langgraph.checkpoints": "A saved point in a run's graph, so a stopped run can continue.",
    "langgraph.checkpoint_blobs": "Large values that belong to a checkpoint.",
    "langgraph.checkpoint_writes": "The pending writes of a checkpoint step.",
    "langgraph.checkpoint_migrations": "The version of LangGraph's own tables.",
}

# Short notes on columns whose name doesn't say enough.
COLUMN_NOTES = {
    "core.runs.schedule_id": "The schedule that started the run. Empty when a person started it.",
    "core.schedules.job": "The job's name, like lead_finder.discovery. One schedule for each.",
    "core.schedules.at_time": "The wall clock in `timezone`: 7:00 stays 7:00 all year.",
    "core.schedules.weekday": "0 Monday to 6 Sunday. Set for a schedule in weeks, empty in days.",
    "core.schedules.next_run_at": "Set while the schedule is on, empty while it is off.",
    "core.schedules.last_ref": "The run id or sync id the last start made, as text.",
    "core.schedules.last_error": "Why the last start didn't happen, in plain words.",
    "core.users.email": "Saved in lower case, so it is compared in lower case.",
    "core.users.username": "Lower case, no @, or empty. A second way to sign in.",
    "core.users.password_hash": "argon2id, with its own settings in the text. Never the password.",
    "core.users.failed_attempts": "Wrong tries in a row. A right password sets it back to 0.",
    "core.users.locked_until": "No sign-in before this time: a growing wait, then 15 minutes.",
    "core.sessions.token_hash": "SHA-256 (hex) of the random token in the cookie. Never the token.",
    "core.sessions.expires_at": "The longest it lasts: 12 hours, or 14 days if kept signed in.",
    "core.sessions.remember": "Keep me signed in. Such a session has no idle limit.",
    "core.audit_log.details": "Facts about the entry. Never a password, a token or a typed login.",
    "lead_finder.leads.card": "Everything on the lead card: facts, sources and rule checks.",
    "lead_finder.leads.found_by": (
        "What found the lead (PLAN-V34): the way in, the sign or industry, the place and the "
        "search log's job id. Empty for an older lead."
    ),
    "core.newsletter_items.outlet": "The outlet's id in core/sources/newsletters/outlets.yaml.",
    "core.newsletter_items.checked_at": (
        "When Claude read its headline for companies. Empty until then, so a missed item is read "
        "the next time."
    ),
    "core.contact_clicks.user_id": "Who asked. Empty where sign-in is off, or once removed.",
    "core.contact_clicks.ref": "The project's own reference, like the lead's id.",
    "core.contact_clicks.status": (
        "asked (a phone's answer not in yet), found, none (nothing found) or failed."
    ),
    "core.contact_clicks.credits": (
        "What it cost: its price while asked, when found, or when it may have been charged; else 0."
    ),
    "core.abn_lookups.asked": (
        'An ABN\'s 11 digits (kind abn), or a name as compared and a state, like "northwind|VIC" '
        "(kind name)."
    ),
    "core.abn_lookups.abn": (
        "The ABN the answer is about. Empty: the ABR has no such ABN, or the name search found no "
        "sure match."
    ),
    "core.abn_lookups.status_since": (
        "When the status began: for an active ABN, when it became active (the years trading)."
    ),
    "core.hubspot_companies.source": '"api" from the sync, "export" from an upload.',
    "core.hubspot_deals.stage": "The stage's label from its pipeline, never guessed from the id.",
    "core.hubspot_writes.subject": 'What the write is about, like "lead:<id>".',
    "core.hubspot_companies.state_raw": "The state as typed in HubSpot.",
    "core.hubspot_meetings.hubspot_company_id": "The first company linked. See more_companies.",
    "core.hubspot_meetings.attendee_owner_ids": "Contour's other people on it, as owner ids.",
    "core.hubspot_companies.last_activity": (
        "HubSpot's Last activity date. Never moves back; a call that lands moves it at once."
    ),
    "core.hubspot_deals.pipeline_id": "With stage_id, finds the stage and its closed flag.",
    "core.hubspot_deals.stage_entered_at": "When it entered its stage: its time in stage.",
    "core.hubspot_deals.custom_fields": (
        "Contour's own deal fields by our name, as HubSpot shows them. No email or phone number."
    ),
    "core.hubspot_deals.field_changed_at": (
        "When HubSpot last changed the next step, overview, amount and close date. Times only."
    ),
    "calendar.connections.teams_ok": "It can make Teams meetings. Empty: not known yet.",
    "calendar.bookings.about_in_invite": "What it's about went in the Outlook invite too.",
    "calendar.bookings.online_with": "teams, zoom or meet. Empty: not online, or not said.",
    "calendar.bookings.join_url": "The link to join. Only the person who booked it is shown it.",
    "companies.weekly_reports.so_far": (
        "What AI added this week, by box, its own last words in each, and the notes it has read."
    ),
    "companies.week_summaries.fingerprint": "Of the meetings it was written from.",
    "companies.week_summaries.changed_at": (
        "When those meetings last changed. Empty once it is written again."
    ),
    "companies.week_summaries.rewrites_on": "The Melbourne day the two counts are for.",
    "companies.promise_reads.source_id": (
        "HubSpot's own id, or contour: and our id for a note that never reached HubSpot."
    ),
    "companies.promises.quote": "The words in the note that show it.",
    "companies.promises.due_on": "The day it names, worked out by code. Empty: it names none.",
    "companies.promises.task_link": "made (from it, or from its note) or matched (by its words).",
    "companies.promises.task_state": "open, done or gone in HubSpot, as last asked.",
    "companies.thank_yous.user_id": "Who sent the notes or answered How did it go. It's theirs.",
    "companies.thank_yous.draft": "Claude's checked lines as they came. subject and body show.",
    "companies.day_plans.items": "The day in order: tasks, meetings, busy times and gaps.",
    "companies.day_plans.planned_from": "The moment it plans from.",
    "companies.weekly_summaries.report_ids": "The sent reports it read. Another one came late.",
    "companies.call_tips.best_calls": "How many of the person's calls count as best.",
    "finance.claims.amount_cents": "What was paid, GST included, in whole cents: A$84.50 is 8450.",
    "finance.claims.sent_at": "When it was last sent: the first time, or again after a fix.",
    "finance.claims.job_label": "The job's or company's name as it was when the claim was sent.",
    "finance.claims.send_back_note": "What needs fixing. It stays after the claim is sent again.",
    "finance.card_lines.amount_cents": "Whole cents. A spend is above zero, a refund below.",
    "finance.card_lines.card_holder": "A card's last 4 digits, or a name. Never a card number.",
    "finance.card_lines.line_key": "Unique: the same line of a statement never loads twice.",
    "finance.card_lines.version": "Goes up with every change: an old copy can't overwrite.",
    "finance.statements.month": "The statement's month, as the month's first day.",
    "strategy_meeting.projects.group_key": "bd (Business development) or cr (Client relations).",
    "strategy_meeting.projects.removed_at": "Taken off the list. The row and its history stay.",
    "strategy_meeting.updates.meeting_on": "The meeting day the update is for (Melbourne).",
    "strategy_meeting.updates.choice": (
        "draft (AI's, else code's), own (the rep's words) or keep_old (HubSpot left as it is)."
    ),
    "strategy_meeting.update_fields.fill": "False after Don't fill: the value isn't written.",
    "strategy_meeting.meeting_projects.ready": "Ready when the meeting started (the Ready rule).",
    "strategy_meeting.notes.client_key": "The browser's own key: a note sent twice saves once.",
    "strategy_meeting.sends.key": "The part's own key in its meeting: never sent twice.",
    "strategy_meeting.findings.quote": "The words AI heard, 300 characters at most.",
    "strategy_meeting.written_ahead.subject": (
        "What it is about: a project's or an action's id, or a period like 2027-Q1."
    ),
}

# Columns that hold another table's key but have no foreign key, so nothing in the database
# enforces them. Written by hand, because the database can't tell us. (child, parent, why)
SOFT_LINKS = (
    (
        "lead_finder.leads.hubspot_id",
        "core.hubspot_companies.hubspot_id",
        "by design: a HubSpot record can be merged or deleted in HubSpot",
    ),
    ("core.searches.run_id", "core.runs.id", ""),
    (
        "core.hubspot_companies.owner_id",
        "core.hubspot_owners.owner_id",
        "HubSpot's owner list may lack an id, and one bad row must not stop a sync",
    ),
    ("core.hubspot_deals.owner_id", "core.hubspot_owners.owner_id", "the same reason"),
    (
        "core.hubspot_meetings.hubspot_company_id",
        "core.hubspot_companies.hubspot_id",
        "a meeting's company may not be in our copy, and one must not stop a read",
    ),
    ("core.hubspot_owner_teams.owner_id", "core.hubspot_owners.owner_id", "the same reason"),
    (
        "core.hubspot_deals.stage_id",
        "core.hubspot_deal_stages.stage_id",
        "with pipeline_id: a stage HubSpot removes must not stop a sync",
    ),
    (
        "core.hubspot_deal_contacts.hubspot_contact_id",
        "core.hubspot_contacts.hubspot_id",
        "our copy of contacts is replaced at each sync, and needs the contacts scope",
    ),
    (
        "companies.deal_reviews.hubspot_deal_id",
        "core.hubspot_deals.hubspot_deal_id",
        "a deal HubSpot removes leaves our copy, and its old reviews simply aren't shown",
    ),
    (
        "companies.deal_not_now.hubspot_deal_id",
        "core.hubspot_deals.hubspot_deal_id",
        "a deal HubSpot removes leaves our copy, and its Not now is simply never read",
    ),
    (
        "companies.research_reports.lead_id",
        "lead_finder.leads.id",
        "by design: Companies never depends on another project's tables",
    ),
    (
        "companies.research_reports.hubspot_id",
        "core.hubspot_companies.hubspot_id",
        "a HubSpot record can be merged or deleted in HubSpot",
    ),
    ("companies.account_news.hubspot_id", "core.hubspot_companies.hubspot_id", "the same reason"),
    ("companies.account_picks.hubspot_id", "core.hubspot_companies.hubspot_id", "the same reason"),
    ("companies.account_picks.owner_id", "core.hubspot_owners.owner_id", "the same reason"),
    (
        "companies.promises.owner_id",
        "core.hubspot_owners.owner_id",
        "a promise outlives its owner in HubSpot",
    ),
    (
        "companies.thank_yous.booking_id",
        "calendar.bookings.id",
        "by design: Companies never depends on another project's tables",
    ),
    (
        "companies.thank_yous.meeting_id",
        "core.hubspot_meetings.hubspot_id",
        "a meeting leaves our copy, and its draft stays",
    ),
    (
        "companies.thank_yous.contact_id",
        "core.hubspot_contacts.hubspot_id",
        "our copy of contacts is replaced at each sync, and needs the contacts scope",
    ),
    ("companies.call_rests.contact_id", "core.hubspot_contacts.hubspot_id", "the same reason"),
    ("core.coresignal_calls.run_id", "core.runs.id", "a log row outlives its run"),
    (
        "core.company_growth.hubspot_company_id",
        "core.hubspot_companies.hubspot_id",
        "a HubSpot record can be merged or deleted in HubSpot",
    ),
    (
        "core.coresignal_changes.hubspot_company_id",
        "core.hubspot_companies.hubspot_id",
        "the same reason",
    ),
    (
        "finance.claims.job_id",
        "core.hubspot_companies.hubspot_id",
        "by design: the id of a HubSpot company or of an Ops job (job_kind says which), and a "
        "claim keeps its label when either is gone",
    ),
    (
        "strategy_meeting.projects.hubspot_deal_id",
        "core.hubspot_deals.hubspot_deal_id",
        "a deal HubSpot removes leaves our copy, and the list keeps its history",
    ),
    (
        "strategy_meeting.meeting_projects.hubspot_deal_id",
        "core.hubspot_deals.hubspot_deal_id",
        "a meeting's copy keeps the deal as it stood that day",
    ),
    (
        "strategy_meeting.actions.hubspot_deal_id",
        "core.hubspot_deals.hubspot_deal_id",
        "the same reason",
    ),
    (
        "strategy_meeting.agreed_changes.hubspot_deal_id",
        "core.hubspot_deals.hubspot_deal_id",
        "the same reason",
    ),
    (
        "strategy_meeting.sends.hubspot_deal_id",
        "core.hubspot_deals.hubspot_deal_id",
        "the same reason",
    ),
)

INTERNAL = "('pg_catalog', 'information_schema', 'pg_toast', 'public')"
COLUMNS_SQL = f"""
select n.nspname, c.relname, a.attname::text, format_type(a.atttypid, a.atttypmod), not a.attnotnull
from pg_attribute a
join pg_class c on c.oid = a.attrelid and c.relkind in ('r', 'p')
join pg_namespace n on n.oid = c.relnamespace
where a.attnum > 0 and not a.attisdropped and n.nspname not in {INTERNAL}
order by n.nspname, c.relname, a.attnum
"""
PRIMARY_KEYS_SQL = f"""
select n.nspname, c.relname, a.attname::text
from pg_index i
join pg_class c on c.oid = i.indrelid
join pg_namespace n on n.oid = c.relnamespace
join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
where i.indisprimary and n.nspname not in {INTERNAL}
"""
FOREIGN_KEYS_SQL = f"""
select cn.nspname, cc.relname, rn.nspname, rc.relname,
       array_agg(a.attname::text order by k.ord), array_agg(ra.attname::text order by k.ord),
       bool_and(a.attnotnull), con.confdeltype::text
from pg_constraint con
join pg_class cc on cc.oid = con.conrelid
join pg_namespace cn on cn.oid = cc.relnamespace
join pg_class rc on rc.oid = con.confrelid
join pg_namespace rn on rn.oid = rc.relnamespace
cross join lateral unnest(con.conkey, con.confkey) with ordinality as k(attnum, fattnum, ord)
join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum
join pg_attribute ra on ra.attrelid = con.confrelid and ra.attnum = k.fattnum
where con.contype = 'f' and cn.nspname not in {INTERNAL}
group by con.oid, cn.nspname, cc.relname, rn.nspname, rc.relname, con.confdeltype
"""
INDEXES_SQL = f"""
select n.nspname, c.relname, ic.relname, pg_get_indexdef(i.indexrelid), i.indisunique
from pg_index i
join pg_class c on c.oid = i.indrelid
join pg_namespace n on n.oid = c.relnamespace
join pg_class ic on ic.oid = i.indexrelid
where not i.indisprimary and n.nspname not in {INTERNAL}
order by 1, 2, 3
"""
CHECKS_SQL = f"""
select n.nspname, c.relname, con.conname, pg_get_constraintdef(con.oid)
from pg_constraint con
join pg_class c on c.oid = con.conrelid
join pg_namespace n on n.oid = c.relnamespace
where con.contype = 'c' and n.nspname not in {INTERNAL}
order by 1, 2, 3
"""


@dataclass
class Column:
    type: str
    null: bool
    key: str = ""  # "PK", "FK -> core.runs.id (cascade)", "soft -> core.runs.id"
    note: str = ""
    pk: bool = False
    fk: bool = False
    soft: bool = False


@dataclass
class Table:
    purpose: str = ""
    columns: dict[str, Column] = field(default_factory=dict)
    indexes: dict[str, str] = field(default_factory=dict)
    checks: dict[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class Link:
    child: str  # "core.run_events"
    child_columns: tuple[str, ...]
    parent: str
    parent_columns: tuple[str, ...]
    soft: bool  # no foreign key, nothing enforces it
    optional: bool  # the child column can be empty
    on_delete: str


@dataclass
class Snapshot:
    revision: str
    database: str
    extensions: list[str]
    tables: dict[str, Table]
    links: list[Link]
    warnings: list[str] = field(default_factory=list)


# --- Reading the database -----------------------------------------------------------------


def query(conn: psycopg.Connection[tuple[Any, ...]], sql: str) -> list[tuple[Any, ...]]:
    with conn.cursor() as cur:
        cur.execute(sql)
        return cur.fetchall()


def pretty_type(raw: str) -> str:
    return (
        raw.replace("character varying", "varchar")
        .replace("timestamp with time zone", "timestamptz")
        .replace("timestamp without time zone", "timestamp")
        .replace("double precision", "float8")
    )


def short_index(definition: str, unique: bool) -> str:
    """'CREATE INDEX x ON s.t USING btree (a)' becomes 'btree (a)', with 'unique ' in front."""
    text = definition.partition(" USING ")[2] or definition
    return f"unique {text}" if unique else text


def short_check(definition: str) -> str:
    """Drops the type casts Postgres adds, like ::text, so the rule reads as it was written."""
    text = re.sub(r"::[a-z]+(?: [a-z]+)*(?:\[\])?", "", definition)
    return text.removeprefix("CHECK ").strip()


def read_database() -> Snapshot:
    settings = get_settings()
    with psycopg.connect(settings.psycopg_conninfo()) as conn:
        conn.read_only = True
        try:
            revision = str(query(conn, "select version_num from public.alembic_version")[0][0])
        except (psycopg.errors.UndefinedTable, IndexError) as error:
            raise SystemExit(
                "The database has no migration yet. Run `uv run engine migrate`."
            ) from error
        columns = query(conn, COLUMNS_SQL)
        primary_keys = query(conn, PRIMARY_KEYS_SQL)
        foreign_keys = query(conn, FOREIGN_KEYS_SQL)
        indexes = query(conn, INDEXES_SQL)
        checks = query(conn, CHECKS_SQL)
        extensions = [
            row[0]
            for row in query(
                conn, "select extname from pg_extension where extname <> 'plpgsql' order by 1"
            )
        ]

    tables: dict[str, Table] = {}
    for schema, table, name, kind, nullable in columns:
        full = f"{schema}.{table}"
        entry = tables.setdefault(full, Table(purpose=PURPOSE.get(full, "")))
        entry.columns[name] = Column(
            type=pretty_type(kind), null=bool(nullable), note=COLUMN_NOTES.get(f"{full}.{name}", "")
        )
    for schema, table, name in primary_keys:
        tables[f"{schema}.{table}"].columns[name].pk = True
    for schema, table, name, definition, unique in indexes:
        tables[f"{schema}.{table}"].indexes[name] = short_index(definition, bool(unique))
    for schema, table, name, definition in checks:
        tables[f"{schema}.{table}"].checks[name] = short_check(definition)

    links: list[Link] = []
    for (
        child_schema,
        child,
        parent_schema,
        parent,
        child_cols,
        parent_cols,
        not_null,
        rule,
    ) in foreign_keys:
        link = Link(
            child=f"{child_schema}.{child}",
            child_columns=tuple(child_cols),
            parent=f"{parent_schema}.{parent}",
            parent_columns=tuple(parent_cols),
            soft=False,
            optional=not not_null,
            on_delete=DELETE_RULES.get(rule, ""),
        )
        links.append(link)
        for child_col, parent_col in zip(link.child_columns, link.parent_columns, strict=True):
            column = tables[link.child].columns[child_col]
            column.fk = True
            target = f"{link.parent}.{parent_col}"
            column.key = (
                f"FK -> {target} ({link.on_delete})" if link.on_delete else f"FK -> {target}"
            )

    warnings: list[str] = []
    for child_path, parent_path, why in SOFT_LINKS:
        child_table, _, child_col = child_path.rpartition(".")
        parent_table, _, parent_col = parent_path.rpartition(".")
        if (
            child_col not in tables.get(child_table, Table()).columns
            or parent_col not in tables.get(parent_table, Table()).columns
        ):
            warnings.append(
                f"The soft link {child_path} -> {parent_path} no longer matches a column."
            )
            continue
        links.append(Link(child_table, (child_col,), parent_table, (parent_col,), True, True, ""))
        column = tables[child_table].columns[child_col]
        column.soft = True
        column.key = f"soft -> {parent_path}"
        if why:
            column.note = why

    for full, table in tables.items():
        for name, column in table.columns.items():
            marks = ["PK"] if column.pk else []
            if column.key:
                marks.append(column.key)
            column.key = ", ".join(marks)
            if not name:
                warnings.append(f"{full} has an unnamed column.")
        if not table.purpose:
            table.purpose = "(no description yet)"
            warnings.append(f"{full} has no description. Add it to PURPOSE in this script.")
    return Snapshot(revision, settings.postgres_db, extensions, tables, links, warnings)


# --- Writing the file ---------------------------------------------------------------------


def schema_of(name: str) -> str:
    return name.partition(".")[0]


def ordered(names: list[str]) -> list[str]:
    def rank(name: str) -> tuple[int, str]:
        schema = schema_of(name)
        return (SCHEMA_ORDER.index(schema) if schema in SCHEMA_ORDER else len(SCHEMA_ORDER), name)

    return sorted(names, key=rank)


def diagram_name(full: str) -> str:
    return full.replace(".", "_")


def diagram_type(raw: str) -> str:
    return re.sub(r"\s+", "_", re.sub(r"\(.*?\)", "", raw).strip())


MERMAID_THEME = (
    '%%{init: {"theme": "base", "themeVariables": {'
    '"primaryColor": "#E5E8DB", "primaryTextColor": "#26231B", "primaryBorderColor": "#233A56", '
    '"lineColor": "#6F829C", "secondaryColor": "#F4F5EE", "tertiaryColor": "#FFFFFF", '
    '"attributeBackgroundColorOdd": "#FFFFFF", "attributeBackgroundColorEven": "#F4F5EE"}}}%%'
)


def mermaid(snapshot: Snapshot) -> list[str]:
    drawn = [name for name in ordered(list(snapshot.tables)) if schema_of(name) not in DIAGRAM_SKIP]
    lines = ["```mermaid", MERMAID_THEME, "erDiagram"]
    for link in snapshot.links:
        if link.child not in drawn or link.parent not in drawn:
            continue
        label = ", ".join(link.child_columns) + (" (soft)" if link.soft else "")
        optional_shape = "|o--o{" if link.optional else "||--o{"
        shape = "|o..o{" if link.soft else optional_shape
        lines.append(
            f'    {diagram_name(link.parent)} {shape} {diagram_name(link.child)} : "{label}"'
        )
    for name in drawn:
        lines.append(f"    {diagram_name(name)} {{")
        for column_name, column in snapshot.tables[name].columns.items():
            parts = [diagram_type(column.type), column_name]
            marks = [mark for mark, on in (("PK", column.pk), ("FK", column.fk)) if on]
            if marks:
                parts.append(", ".join(marks))
            if column.soft:
                parts.append('"soft link"')
            lines.append("        " + " ".join(parts))
        lines.append("    }")
    lines.append("```")
    return lines


def render(snapshot: Snapshot, changes: list[str] | None, earlier: str | None) -> str:
    number = revision_number(snapshot.revision)
    schemas = ordered(list({schema_of(name) for name in snapshot.tables}))
    hard = sum(1 for link in snapshot.links if not link.soft)
    soft = len(snapshot.links) - hard
    extensions = ", ".join(f"`{name}`" for name in snapshot.extensions) or "none"
    out = [
        f"# Database schema {number}",
        "",
        f"Migration `{snapshot.revision}`, the newest one applied to the database "
        f"`{snapshot.database}`.",
        "",
        f"- **Tables:** {len(snapshot.tables)} in {len(schemas)} schemas "
        f"({', '.join(f'`{name}`' for name in schemas)}).",
        f"- **Links:** {hard} foreign keys and {soft} soft links.",
        f"- **Extensions:** {extensions}.",
        "- **Made by** `engine/backend/scripts/schema_map.py` from the live database. "
        "Don't edit it by hand. Run the script after every migration. "
        "`--check` says whether this file is out of date.",
        "",
        f"## Changes since {earlier}" if earlier else "## Changes",
        "",
    ]
    if earlier is None:
        out.append(
            "First saved schema. Earlier migrations are in `backend/core/db/migrations/versions/`, "
            "but their schemas were not saved."
        )
    elif not changes:
        out.append(f"No change since {earlier}.")
    else:
        out += [f"- {change}" for change in changes]
    out += [
        "",
        "## Diagram",
        "",
        *mermaid(snapshot),
        "",
        "How to read it:",
        "",
        "- A **solid line** is a foreign key. The database enforces it. `cascade` means the child "
        "row is deleted with its parent row.",
        "- A **dotted line** is a soft link. A column holds another table's key, but there is no "
        "foreign key, so nothing enforces it.",
        "- The end with three prongs is the *many* side. A circle on an end means *optional*.",
        "- Every column is drawn with its type. `PK` is the primary key and `FK` a foreign key. "
        "LangGraph's own tables are left out. The lists below add the notes, indexes and checks.",
    ]
    last_schema = ""
    for name in ordered(list(snapshot.tables)):
        table = snapshot.tables[name]
        if schema_of(name) != last_schema:
            last_schema = schema_of(name)
            out += ["", f"## Tables in {last_schema}", "", SCHEMA_NOTES.get(last_schema, "")]
        out += ["", f"### {name}", "", table.purpose, ""]
        out += ["| Column | Type | Null | Key | Note |", "|---|---|---|---|---|"]
        for column_name, column in table.columns.items():
            out.append(
                f"| `{column_name}` | {column.type} | {'yes' if column.null else 'no'} "
                f"| {column.key} | {column.note} |"
            )
        if table.indexes:
            out += ["", "**Indexes**", ""]
            out += [f"- `{index}`: {text}" for index, text in table.indexes.items()]
        if table.checks:
            out += ["", "**Checks**", ""]
            out += [f"- `{check}`: {text}" for check, text in table.checks.items()]
    return "\n".join(out) + "\n"


# --- Comparing with a saved file ------------------------------------------------------------


def parse(text: str) -> dict[str, Table]:
    """Reads the tables back from a saved file, so two versions can be compared."""
    tables: dict[str, Table] = {}
    current: Table | None = None
    section = "columns"
    for line in text.splitlines():
        heading = re.fullmatch(r"### (\S+)", line)
        if heading:
            current = tables.setdefault(heading.group(1), Table())
            section = "columns"
        elif line.startswith("## "):
            current = None
        elif current is None:
            continue
        elif line.startswith("**Indexes**"):
            section = "indexes"
        elif line.startswith("**Checks**"):
            section = "checks"
        elif section == "columns" and line.startswith("| `"):
            cells = [cell.strip() for cell in line.strip().strip("|").split("|")]
            current.columns[cells[0].strip("`")] = Column(cells[1], cells[2] == "yes", cells[3])
        elif section != "columns" and line.startswith("- `"):
            name, _, text_ = line[3:].partition("`: ")
            (current.indexes if section == "indexes" else current.checks)[name] = text_
    return tables


def changes_between(old: dict[str, Table], new: dict[str, Table]) -> list[str]:
    out: list[str] = []
    for name in ordered(list(new.keys() - old.keys())):
        out.append(f"New table `{name}` ({len(new[name].columns)} columns).")
    for name in ordered(list(old.keys() - new.keys())):
        out.append(f"Removed table `{name}`.")
    for name in ordered(list(old.keys() & new.keys())):
        before, after = old[name], new[name]
        for column in after.columns.keys() - before.columns.keys():
            out.append(f"`{name}`: new column `{column}` ({after.columns[column].type}).")
        for column in before.columns.keys() - after.columns.keys():
            out.append(f"`{name}`: removed column `{column}`.")
        for column in before.columns.keys() & after.columns.keys():
            was, now = before.columns[column], after.columns[column]
            if was.type != now.type:
                out.append(f"`{name}.{column}`: type changed from {was.type} to {now.type}.")
            if was.null != now.null:
                result = "can now be empty" if now.null else "can no longer be empty"
                out.append(f"`{name}.{column}`: {result}.")
            if was.key != now.key:
                out.append(f"`{name}.{column}`: key changed from '{was.key}' to '{now.key}'.")
        for label, was_map, now_map in (
            ("index", before.indexes, after.indexes),
            ("check", before.checks, after.checks),
        ):
            for item in now_map.keys() - was_map.keys():
                out.append(f"`{name}`: new {label} `{item}`.")
            for item in was_map.keys() - now_map.keys():
                out.append(f"`{name}`: removed {label} `{item}`.")
            for item in now_map.keys() & was_map.keys():
                if now_map[item] != was_map[item]:
                    out.append(f"`{name}`: {label} `{item}` changed.")
    return sorted(out)


def revision_number(revision: str) -> str:
    match = re.match(r"\d+", revision)
    return match.group() if match else revision


def number_of(path: Path) -> str:
    return path.stem.removeprefix("SCHEMA-")


def earlier_file(number: str) -> Path | None:
    """The newest saved file for a migration before this one."""
    if not number.isdigit():
        return None
    older = [
        path
        for path in OUT_DIR.glob("SCHEMA-*.md")
        if number_of(path).isdigit() and int(number_of(path)) < int(number)
    ]
    return max(older, key=lambda path: int(number_of(path)), default=None)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n\n")[0])
    parser.add_argument(
        "--check",
        action="store_true",
        help="Write nothing. Exit 1 if this migration's saved file is missing or out of date.",
    )
    args = parser.parse_args(argv)

    try:
        snapshot = read_database()
    except psycopg.OperationalError:
        print("Can't reach the database. Is `docker compose up -d` running in engine/?")
        return 1
    number = revision_number(snapshot.revision)
    path = OUT_DIR / f"SCHEMA-{number}.md"
    for warning in snapshot.warnings:
        print(f"Warning: {warning}")

    saved = parse(path.read_text(encoding="utf-8")) if path.exists() else None
    drift = changes_between(saved, snapshot.tables) if saved is not None else None
    if args.check:
        if saved is None:
            print(f"{path.name} is missing. Run the script to make it.")
            return 1
        if drift:
            print(f"{path.name} no longer matches the database:")
            print("\n".join(f"  {line}" for line in drift))
            return 1
        print(f"{path.name} matches the database.")
        return 0

    earlier = earlier_file(number)
    changes = None
    if earlier is not None:
        changes = changes_between(parse(earlier.read_text(encoding="utf-8")), snapshot.tables)
    OUT_DIR.mkdir(exist_ok=True)
    path.write_text(
        render(snapshot, changes, number_of(earlier) if earlier else None),
        encoding="utf-8",
        newline="\n",
    )
    print(f"Saved {path}")
    columns = sum(len(table.columns) for table in snapshot.tables.values())
    print(f"  {len(snapshot.tables)} tables, {columns} columns")
    if drift:
        print(f"Warning: the database no longer matches the old {path.name}. Was a table changed")
        print("outside a migration? The file now shows the database as it is. What differed:")
        print("\n".join(f"  {line}" for line in drift))
    return 0


if __name__ == "__main__":
    sys.exit(main())
