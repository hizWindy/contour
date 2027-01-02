"""A big fake database for timing the website and the API (PLAN-V7 A2, PLAN-V41 T1-5).

    uv run --no-sync python -m tests.e2e.perf_seed                # 10,000 leads, 50 runs, 9 people
    uv run --no-sync python -m tests.e2e.perf_seed --leads 2000   # a smaller one
    uv run --no-sync python -m tests.e2e.serve --perf             # then serve it (API_PORT)

It makes `leadfinder_perf`, never `leadfinder` (the dev database) and never `leadfinder_e2e`. It
is made from nothing each time: migrated, the HubSpot export loaded, the one "Sample Headcount"
lead researched with the fake Claude and Signal Hire (the same start as the fake backend), and
then that lead's card is copied into 10,000 "Sample ..." leads and 50 runs by plain SQL, so it
takes seconds and no Claude call is made. The numbers are fixed by `setseed`, so every database
is the same.

What the leads look like (close to the real mix, TBC): 8% Pass, 15% Director review, 45% Watch and
32% Drop; four cities; 16 industries in 5 groups; 11 signs, one or two on each lead; created over
the last 120 days; spread over the runs. Their cards are all copies of one card, so the lead
page has real content, but the company named on a card is not the lead's.

**The team's work** (PLAN-V41 T1-5), so Calendar and the Assistant have something to time: 9
made-up people ("Sample Rep 1" to 9, each with an account linked to HubSpot) and the last 26 weeks
of what they did, by plain SQL too (`WORK_SQL`):

- 3,000 companies ("Sample Client 1" on), each with an owner and two people to call.
- About 30,000 calls: 26 a person each working day, 9 am to 5 pm in Melbourne. Most aren't
  answered, and about one in five has a note, often with something the rep said they would do.
- About 3,100 meetings: 2 a person each working day, from 26 weeks back to 60 days ahead. Most of
  the past ones have notes, one in three has a pre-read, and one in four was booked in Calendar.
- About 2,300 more calls and the notes of 800 meetings, logged in Contour.
- 600 deals, and a weekly report a person for each of the 26 weeks, its four numbers counted from
  the rows above.
- A finished copy of HubSpot each morning at 6:00, for the pages that count up to our last copy.

A made-up HubSpot id has 15 digits and starts with 98, so it is never a real one. No row has a
phone number, and the only email is an account's own, at `example.test`.
"""

import argparse
import asyncio
import sys
import time
from typing import TYPE_CHECKING, Any

from tests.e2e import serve

if TYPE_CHECKING:
    import psycopg

# Fixed lists, so a test can read the same words back.
CITY_SQL = """CASE WHEN x.c < 0.45 THEN 'Melbourne' WHEN x.c < 0.65 THEN 'Sydney'
    WHEN x.c < 0.83 THEN 'Perth' ELSE 'Adelaide' END"""

RUNS_SQL = """
INSERT INTO core.runs (id, app, mode, status, params, caps, rules_version, prompt_versions,
    cost_usd, web_searches, claude_requests, counts, stop_reason, created_at, started_at,
    finished_at)
SELECT gen_random_uuid(), 'lead_finder',
    (ARRAY['discovery', 'discovery', 'watchlist'])[1 + mod(g, 3)],
    CASE WHEN mod(g, 9) = 0 THEN 'cancelled' ELSE 'done' END,
    '{}'::jsonb,
    jsonb_build_object('run_cap_usd', '20', 'max_companies', 20, 'company_cap_usd', '1',
        'discovery_cap_usd', '5'),
    t.rules_version, 'perf', round((1 + random() * 8)::numeric, 6), 12 + mod(g, 30),
    20 + mod(g, 40),
    jsonb_build_object('slices', 12, 'slices_done', 12, 'candidates', 60, 'unique', 40,
        'chosen', 20, 'researched', 20,
        'by_result', jsonb_build_object('pass', 2, 'watch', 12, 'drop', 6)),
    CASE WHEN mod(g, 9) = 0 THEN 'Stopped by a person.' END,
    x.ts, x.ts + interval '1 minute', x.ts + interval '14 minutes'
FROM generate_series(1, %(runs)s) AS g
CROSS JOIN (SELECT rules_version FROM lead_finder.leads WHERE company = 'Sample Headcount'
    LIMIT 1) AS t
CROSS JOIN LATERAL (SELECT now() - g * interval '2 days' - random() * interval '1 day' AS ts) AS x
"""

LEADS_SQL = f"""
WITH t AS (SELECT * FROM lead_finder.leads WHERE company = 'Sample Headcount' LIMIT 1),
     r AS (SELECT id, row_number() OVER (ORDER BY created_at) AS n FROM core.runs
           WHERE app = 'lead_finder'),
     words AS (SELECT ARRAY['Atlas', 'Harbour', 'Summit', 'Meridian', 'Cobalt', 'Willow', 'Ember',
        'Granite', 'Lantern', 'Orchard', 'Quartz', 'Tidal', 'Vertex', 'Beacon', 'Cedar',
        'Delta', 'Fern', 'Glacier', 'Horizon', 'Indigo', 'Juniper', 'Kestrel', 'Lumen',
        'Maple'] AS first,
        ARRAY['Logistics', 'Software', 'Partners', 'Group', 'Health', 'Energy', 'Capital',
        'Systems', 'Legal', 'Mining', 'Analytics', 'Insurance'] AS second,
        ARRAY['lease_ending', 'merger_or_takeover', 'big_new_contract', 'fast_growth',
        'office_consolidation', 'return_to_office', 'restructure', 'new_ceo',
        'new_business_unit', 'new_facility', 'underperforming_workplace'] AS triggers,
        ARRAY['Software', 'Banking', 'Insurance', 'Law', 'Accounting', 'Consulting', 'Marketing',
        'Mining services', 'Energy', 'Hospital and health care', 'Aged care', 'Retail',
        'Government', 'Education', 'Logistics', 'Engineering'] AS industries,
        ARRAY['Technology', 'Finance', 'Finance', 'Professional services',
        'Professional services', 'Professional services', 'Professional services',
        'Resources', 'Resources', 'Health', 'Health', 'Retail', 'Government', 'Other',
        'Other', 'Professional services'] AS groups)
INSERT INTO lead_finder.leads (id, run_id, origin, is_test, company, company_key, domain, city,
    suburb, industry, industry_group, staff_in_city, office_m2, office_m2_estimated, result,
    score, score_checked, trigger_id, trigger_ids, trigger_date, contact_role, status,
    hubspot_status, card, cost_usd, web_searches, rules_version, prompt_version, created_at,
    updated_at)
SELECT gen_random_uuid(), r.id,
    CASE WHEN x.o < 0.05 THEN 'typed' WHEN x.o < 0.15 THEN 'hubspot' ELSE 'web' END,
    false,
    'Sample ' || w.first[1 + mod(g, 24)] || ' ' || w.second[1 + mod(g / 24, 12)] || ' ' || g,
    'sample-' || g, 'sample-' || g || '.com.au',
    {CITY_SQL},
    t.suburb, w.industries[ind.i], w.groups[ind.i],
    staff.n, staff.n * 10, x.e < 0.5,
    res.result,
    CASE res.result
        WHEN 'pass' THEN 70 + floor(x.b * 26)
        WHEN 'director_review' THEN 60 + floor(x.b * 26)
        WHEN 'watch' THEN 35 + floor(x.b * 35)
        ELSE floor(x.b * 40) END::int,
    CASE WHEN res.result = 'drop' THEN NULL ELSE t.score_checked END,
    w.triggers[trig.i],
    CASE WHEN x.e < 0.6 THEN ARRAY[w.triggers[trig.i]]
         ELSE ARRAY[w.triggers[trig.i], w.triggers[1 + mod(trig.i, 11)]] END,
    current_date - floor(x.f * 100)::int,
    t.contact_role,
    CASE WHEN x.s < 0.80 THEN 'new' WHEN x.s < 0.88 THEN 'watching'
         WHEN x.s < 0.98 THEN 'rejected' ELSE 'sent' END,
    CASE WHEN x.h < 0.50 THEN 'new' WHEN x.h < 0.70 THEN 'in_hubspot'
         WHEN x.h < 0.80 THEN 'open_deal' WHEN x.h < 0.85 THEN 'dissolved_deal'
         ELSE 'possible_match' END,
    t.card, t.cost_usd, t.web_searches, t.rules_version, t.prompt_version,
    now() - x.f * interval '120 days',
    now() - x.f * interval '120 days'
FROM generate_series(1, %(leads)s) AS g
CROSS JOIN t
CROSS JOIN words AS w
JOIN r ON r.n = 1 + mod(g, %(runs)s)
CROSS JOIN LATERAL (SELECT random() AS a, random() AS b, random() AS c, random() AS d,
    random() AS e, random() AS f, random() AS o, random() AS s, random() AS h) AS x
CROSS JOIN LATERAL (SELECT CASE WHEN x.a < 0.08 THEN 'pass' WHEN x.a < 0.23 THEN 'director_review'
    WHEN x.a < 0.68 THEN 'watch' ELSE 'drop' END AS result) AS res
CROSS JOIN LATERAL (SELECT 1 + floor(x.d * 16)::int AS i) AS ind
CROSS JOIN LATERAL (SELECT 1 + floor(x.d * 11)::int AS i) AS trig
CROSS JOIN LATERAL (SELECT 20 + floor(x.c * 780)::int AS n) AS staff
"""


# --- The team's work (PLAN-V41 T1-5) --------------------------------------------------------------

PEOPLE = 9
COMPANIES = 3_000
WEEKS = 26
AHEAD_DAYS = 60  # as far ahead as our copy of HubSpot's meetings goes
CALLS_A_DAY = 26  # a person, each working day
MEETINGS_A_DAY = 2

OUR_IDS = "^98[0-6][0-9]{12}$"  # every HubSpot id made here
OUR_EMAILS = "sample-rep-%%@example.test"


def _id(kind: int, number: str) -> str:
    """A made-up HubSpot id in SQL: 98, then what it is (0 a person, 1 a company, 2 a contact, 3 a
    call, 4 a meeting, 5 a deal, 6 a team), then its number in 12 digits."""
    return f"'98{kind}' || lpad(({number})::text, 12, '0')"


def _pick(words: tuple[str, ...], chance: str) -> str:
    """One of these words in SQL, by a number from 0 up to 1."""
    listed = ", ".join("'" + word.replace("'", "''") + "'" for word in words)
    return f"(ARRAY[{listed}])[1 + floor({chance} * {len(words)})::int]"


def _melbourne(day: str, clock: str) -> str:
    """A moment in SQL, from a day and a time in Melbourne."""
    return f"(({day})::date + {clock}) AT TIME ZONE 'Australia/Melbourne'"


TODAY_SQL = "(now() AT TIME ZONE 'Australia/Melbourne')::date"
CALL_NOTES = (
    "They picked up. The lease ends next winter and nobody has started on it. I said I would "
    "send two floor plan examples by Friday.",
    "Good chat about how many desks they need now. I promised to send the cost guide this week.",
    "They are happy where they are for now. Ring again after the new year.",
    "The office manager looks after it. I will call her on Tuesday with two options.",
    "They asked who we have worked with nearby. I said I would email three case studies tomorrow.",
    "Not the right person. She gave me the name of the head of operations.",
    "They want to see the space plan before they decide. I will bring it to the next meeting.",
    "Short call. They are between two leases and will know more next month.",
)
MEETING_NOTES = (
    "We walked the floor and talked about who sits where. They want quieter rooms and fewer "
    "desks. We agreed to send a first test fit by the end of next week.",
    "They showed us the new lease. The move has to be done before winter. I said I would put a "
    "price range together by Thursday.",
    "We met the head of people. Staff are in three days a week. She will send us the seat numbers.",
    "They liked the look of the last project. We will send the photos and a short program.",
    "We talked about cost first. They need a number for the board. I promised it by Monday.",
)
NEXT_STEPS = (
    "Send the test fit",
    "Ring about the lease dates",
    "Book the site visit",
    "Send the price range",
    "Meet the head of operations",
)
JOBS = (
    "Office Manager",
    "Operations Manager",
    "Chief Financial Officer",
    "Facilities Manager",
    "Head of People",
)
STAGES = (  # (id, label, closed, order): most of a pipeline is open
    ("980000000701", "Qualified Deal", False, 3),
    ("980000000702", "Strategy Proposal Request", False, 4),
    ("980000000703", "Proposal Submitted - 50%", False, 8),
    ("980000000704", "Design Engagement", False, 10),
    ("980000000705", "On Hold", False, 15),
    ("980000000706", "Ordered - Contract Signed", True, 12),
    ("980000000707", "Dissolved", True, 14),
)
PIPELINE = ("980000000700", "Sales Pipeline")
ANSWERS = (  # to the weekly report's three questions
    ("wins", "I booked a first meeting with Sample Client 12.\nSample Client 40 rang back."),
    ("help", "I need a price guide for Sample Client 7 before I ring them again."),
    ("focus", "Send Sample Client 12 their pre-read.\nFollow up Sample Client 7."),
)

# What an earlier fill left. The HubSpot tables stay between two fills (`serve.WIPED_TABLES`).
CLEAR_SQL = (
    f"DELETE FROM companies.call_notes WHERE company_key ~ '{OUR_IDS}'",
    f"DELETE FROM companies.meeting_forms WHERE company_key ~ '{OUR_IDS}'",
    f"DELETE FROM calendar.bookings WHERE hubspot_company_id ~ '{OUR_IDS}'",
    f"DELETE FROM core.users WHERE email LIKE '{OUR_EMAILS}'",  # their weekly reports go too
    f"DELETE FROM core.hubspot_calls WHERE hubspot_id ~ '{OUR_IDS}'",
    f"DELETE FROM core.hubspot_meetings WHERE hubspot_id ~ '{OUR_IDS}'",
    f"DELETE FROM core.hubspot_contacts WHERE hubspot_id ~ '{OUR_IDS}'",
    f"DELETE FROM core.hubspot_companies WHERE hubspot_id ~ '{OUR_IDS}'",  # and their deals
    f"DELETE FROM core.hubspot_owner_teams WHERE owner_id ~ '{OUR_IDS}'",
    f"DELETE FROM core.hubspot_owners WHERE owner_id ~ '{OUR_IDS}'",
    f"DELETE FROM core.hubspot_deal_stages WHERE pipeline_id = '{PIPELINE[0]}'",
    "DELETE FROM core.hubspot_syncs",  # nothing else writes these two in this database
    "DELETE FROM core.hubspot_meeting_reads",
)

OWNERS_SQL = f"""
INSERT INTO core.hubspot_owners (owner_id, name)
SELECT {_id(0, "p")}, 'Sample Rep ' || p FROM generate_series(1, %(people)s) AS p
"""

# Two teams, so "My team" has someone to leave out.
TEAMS_SQL = f"""
INSERT INTO core.hubspot_owner_teams (owner_id, team_id, team_name, is_primary)
SELECT {_id(0, "p")}, {_id(6, "1 + mod(p, 2)")}, 'Sample Team ' || 1 + mod(p, 2), true
FROM generate_series(1, %(people)s) AS p
"""

# An account each. Nobody can sign in to it: what it keeps as its password is no password.
USERS_SQL = f"""
INSERT INTO core.users (id, email, username, name, role, password_hash, apps, features,
    hubspot_owner_id, hubspot_owner_matched_by)
SELECT gen_random_uuid(), 'sample-rep-' || p || '@example.test', 'sample.rep.' || p,
    'Sample Rep ' || p, 'staff', 'made by the perf seed: nobody signs in with this',
    %(apps)s, %(features)s, {_id(0, "p")}, 'person'
FROM generate_series(1, %(people)s) AS p
"""

# A company's owner is the person at 1 + mod(g - 1, people), so a person's own are every 9th.
COMPANIES_SQL = f"""
INSERT INTO core.hubspot_companies (hubspot_id, name, domain, city, state, country, industry,
    employees, lifecycle_stage, owner, owner_id, created_in_hubspot, contacts_count,
    last_activity, source)
SELECT {_id(1, "g")}, 'Sample Client ' || g, 'sample-client-' || g || '.example',
    (ARRAY['Melbourne', 'Sydney', 'Perth', 'Adelaide'])[1 + mod(g, 4)],
    (ARRAY['VIC', 'NSW', 'WA', 'SA'])[1 + mod(g, 4)], 'Australia',
    (ARRAY['Computer Software', 'Banking', 'Law Practice', 'Mining & Metals'])[1 + mod(g, 4)],
    20 + mod(g * 37, 780), CASE WHEN mod(g, 5) = 0 THEN 'Opportunity' ELSE 'Lead' END,
    'Sample Rep ' || o.p, {_id(0, "o.p")}, {TODAY_SQL} - 200 - mod(g, 900), 2,
    now() - mod(g, 120) * interval '1 day', 'api'
FROM generate_series(1, %(companies)s) AS g
CROSS JOIN LATERAL (SELECT 1 + mod(g - 1, %(people)s) AS p) AS o
"""

CONTACTS_SQL = f"""
INSERT INTO core.hubspot_contacts (hubspot_id, hubspot_company_id, first_name, last_name, name,
    job_title)
SELECT {_id(2, "n.n")}, {_id(1, "g")}, 'Sample', 'Person ' || n.n, 'Sample Person ' || n.n,
    {_pick(JOBS, "(mod(n.n, 5) / 5.0)")}
FROM generate_series(1, %(companies)s) AS g
CROSS JOIN LATERAL (SELECT generate_series(g * 2 - 1, g * 2) AS n) AS n
"""

# `tries` is made once, in order, so the numbers are the same each time. A person's calls go to
# their own companies; the second person there is called less often.
CALLS_SQL = f"""
WITH tries AS MATERIALIZED (
    SELECT d::date AS day, p, random() AS at, random() AS company, random() AS person,
        random() AS went, random() AS words, random() AS long
    FROM generate_series({TODAY_SQL} - 7 * %(weeks)s, {TODAY_SQL}, interval '1 day') AS d
    CROSS JOIN generate_series(1, %(people)s) AS p
    CROSS JOIN generate_series(1, %(calls_a_day)s) AS k
    WHERE extract(isodow FROM d) < 6
), calls AS (
    SELECT row_number() OVER (ORDER BY day, p, at) AS n, p, long, words,
        {_melbourne("day", "time '09:00' + at * interval '8 hours'")} AS called_at,
        p + %(people)s * floor(company * (%(companies)s / %(people)s))::int AS g,
        CASE WHEN person < 0.35 THEN 0 ELSE 1 END AS first,
        CASE WHEN went < 0.52 THEN 'No answer' WHEN went < 0.72 THEN 'Left voicemail'
            WHEN went < 0.77 THEN 'Busy' WHEN went < 0.79 THEN 'Wrong number'
            WHEN went < 0.82 THEN 'Left live message' ELSE 'Connected' END AS outcome
    FROM tries
)
INSERT INTO core.hubspot_calls (hubspot_id, hubspot_company_id, hubspot_contact_id, called_at,
    duration_seconds, outcome, title, note, owner, owner_id)
SELECT {_id(3, "n")}, {_id(1, "g")}, {_id(2, "g * 2 - first")}, called_at,
    CASE WHEN outcome = 'Connected' THEN 60 + floor(long * 900) ELSE 5 + floor(long * 40) END::int,
    outcome, 'Call with Sample Person ' || g * 2 - first,
    CASE WHEN outcome = 'Connected' THEN {_pick(CALL_NOTES, "words")} END,
    'Sample Rep ' || p, {_id(0, "p")}
FROM calls WHERE called_at <= now()
"""

MEETINGS_SQL = f"""
WITH tries AS MATERIALIZED (
    SELECT d::date AS day, p, random() AS at, random() AS company, random() AS place,
        random() AS words, random() AS other, random() AS long
    FROM generate_series({TODAY_SQL} - 7 * %(weeks)s, {TODAY_SQL} + %(ahead_days)s,
        interval '1 day') AS d
    CROSS JOIN generate_series(1, %(people)s) AS p
    CROSS JOIN generate_series(1, %(meetings_a_day)s) AS k
    WHERE extract(isodow FROM d) < 6
), meetings AS (
    SELECT row_number() OVER (ORDER BY day, p, at) AS n, p, place, words, other, long,
        {_melbourne("day", "time '09:00' + floor(at * 16) * interval '30 minutes'")} AS starts_at,
        p + %(people)s * floor(company * (%(companies)s / %(people)s))::int AS g
    FROM tries
)
INSERT INTO core.hubspot_meetings (hubspot_id, hubspot_company_id, contact_ids, owner_id,
    attendee_owner_ids, title, starts_at, ends_at, "where", location, outcome, notes)
SELECT {_id(4, "n")}, {_id(1, "g")},
    CASE WHEN words < 0.5 THEN ARRAY[{_id(2, "g * 2 - 1")}]
        ELSE ARRAY[{_id(2, "g * 2 - 1")}, {_id(2, "g * 2")}] END,
    {_id(0, "p")},
    CASE WHEN other < 0.3 AND %(people)s > 1 THEN ARRAY[{_id(0, "1 + mod(p, %(people)s)")}]
        ELSE ARRAY[]::varchar[] END,
    CASE WHEN row_number() OVER (PARTITION BY g ORDER BY starts_at, n) = 1 THEN 'First meeting'
        ELSE 'Catch up' END || ' with Sample Client ' || g,
    starts_at, starts_at + (CASE WHEN long < 0.6 THEN 30 ELSE 60 END) * interval '1 minute',
    CASE WHEN place < 0.45 THEN 'online' WHEN place < 0.9 THEN 'in_person' ELSE 'unknown' END,
    CASE WHEN place < 0.45 THEN 'Microsoft Teams'
        WHEN place < 0.9 THEN 'Level 3, 1 Sample Street, Melbourne' END,
    CASE WHEN other > 0.92 THEN 'CANCELED' WHEN starts_at > now() THEN 'SCHEDULED'
        WHEN other > 0.89 THEN 'NO_SHOW' WHEN other > 0.7 THEN NULL ELSE 'COMPLETED' END,
    CASE WHEN starts_at <= now() AND other <= 0.7 THEN {_pick(MEETING_NOTES, "words")} END
FROM meetings
"""

# The people's own notes: 2 calls a working day logged in Contour and not yet back from HubSpot,
# and the notes of one in three meetings.
NOTES_SQL = f"""
WITH tries AS MATERIALIZED (
    SELECT d::date AS day, p, random() AS at, random() AS company, random() AS words
    FROM generate_series({TODAY_SQL} - 7 * %(weeks)s, {TODAY_SQL}, interval '1 day') AS d
    CROSS JOIN generate_series(1, %(people)s) AS p
    CROSS JOIN generate_series(1, 2) AS k
    WHERE extract(isodow FROM d) < 6
), calls AS (
    SELECT p, words, {_melbourne("day", "time '09:00' + at * interval '8 hours'")} AS called_at,
        p + %(people)s * floor(company * (%(companies)s / %(people)s))::int AS g
    FROM tries
), notes AS (
    SELECT p, called_at, {_id(1, "g")} AS company, {_id(2, "g * 2 - 1")} AS contact, g,
        {_pick(CALL_NOTES, "words")} AS said, 'mic' AS source, NULL AS meeting
    FROM calls
    UNION ALL
    SELECT right(owner_id, 12)::int, starts_at, hubspot_company_id, contact_ids[1],
        right(hubspot_company_id, 12)::int, notes, 'transcript', hubspot_id
    FROM core.hubspot_meetings
    WHERE hubspot_id ~ '{OUR_IDS}' AND notes IS NOT NULL AND mod(right(hubspot_id, 12)::int, 2) = 0
)
INSERT INTO companies.call_notes (id, made_by, company_key, company_name, contact_id, person_name,
    text, source, called_at, status, sorted_by, card, meeting_id, created_at, updated_at,
    confirmed_at, finished_at)
SELECT gen_random_uuid(), u.id, n.company, 'Sample Client ' || n.g, n.contact,
    'Sample Person ' || n.g * 2 - 1, n.said, n.source, n.called_at, 'logged', 'person',
    jsonb_build_object('summary', n.said, 'outcome', 'Connected'), n.meeting,
    n.called_at, n.called_at, n.called_at, n.called_at
FROM notes AS n
JOIN core.users AS u ON u.hubspot_owner_id = {_id(0, "n.p")}
WHERE n.called_at <= now()
"""

# A pre-read for one in three meetings, up to a week ahead. The ones to come are still drafts.
PRE_READS_SQL = f"""
INSERT INTO companies.meeting_forms (id, meeting_id, company_key, company_name, title, starts_at,
    ends_at, "where", status, facts, summaries, sent_at, sent_by, made_by, trigger, created_at,
    updated_at, drafted_at)
SELECT gen_random_uuid(), m.hubspot_id, m.hubspot_company_id,
    'Sample Client ' || right(m.hubspot_company_id, 12)::int, m.title, m.starts_at, m.ends_at,
    m."where", CASE WHEN m.starts_at <= now() THEN 'sent' ELSE 'draft' END,
    jsonb_build_array(jsonb_build_object('label', 'Staff', 'value', '120', 'source', 'HubSpot')),
    jsonb_build_object('what_they_do', jsonb_build_object('text', 'They make sample things.',
        'by', 'ai', 'sources', '[]'::jsonb)),
    CASE WHEN m.starts_at <= now() THEN m.starts_at - interval '1 day' END,
    CASE WHEN m.starts_at <= now() THEN u.id END, u.id, 'person', m.starts_at - interval '2 days',
    m.starts_at - interval '2 days', m.starts_at - interval '2 days'
FROM core.hubspot_meetings AS m
JOIN core.users AS u ON u.hubspot_owner_id = m.owner_id
WHERE m.hubspot_id ~ '{OUR_IDS}' AND mod(right(m.hubspot_id, 12)::int, 3) = 0
    AND m.starts_at < now() + interval '7 days'
"""

# One in four meetings was booked in Calendar: the online ones with a platform and its link.
BOOKINGS_SQL = f"""
INSERT INTO calendar.bookings (id, user_id, source, send_key, status, title, starts_at, ends_at,
    time_zone, place_kind, place, hubspot_company_id, hubspot_contact_id, company_name,
    hubspot_state, hubspot_meeting_id, about, online_with, join_url, created_at, updated_at,
    cancelled_at)
SELECT gen_random_uuid(), u.id, 'calendar', 'perf-' || m.hubspot_id,
    CASE WHEN m.outcome = 'CANCELED' THEN 'cancelled' ELSE 'booked' END, m.title, m.starts_at,
    m.ends_at, 'Australia/Melbourne', CASE WHEN m."where" = 'online' THEN 'online'
        ELSE 'their_office' END, m.location, m.hubspot_company_id, m.contact_ids[1],
    'Sample Client ' || right(m.hubspot_company_id, 12)::int, 'done', m.hubspot_id,
    'How many desks they need, and when the lease ends.',
    CASE WHEN m."where" = 'online' THEN 'teams' END,
    CASE WHEN m."where" = 'online' THEN 'https://meet.example/' || m.hubspot_id END,
    m.starts_at - interval '5 days', m.starts_at - interval '5 days',
    CASE WHEN m.outcome = 'CANCELED' THEN m.starts_at - interval '1 day' END
FROM core.hubspot_meetings AS m
JOIN core.users AS u ON u.hubspot_owner_id = m.owner_id
WHERE m.hubspot_id ~ '{OUR_IDS}' AND mod(right(m.hubspot_id, 12)::int, 4) = 0
"""

STAGES_SQL = """
INSERT INTO core.hubspot_deal_stages (pipeline_id, stage_id, pipeline, label, display_order, closed)
VALUES (%s, %s, %s, %s, %s, %s)
"""

# A deal for every 5th company, made in these weeks. It moved to its stage at some time since.
DEALS_SQL = f"""
WITH picked AS MATERIALIZED (
    SELECT g, 1 + mod(g - 1, %(people)s) AS p, random() AS made, random() AS moved,
        random() AS worth, random() AS words, random() AS stage
    FROM generate_series(5, %(companies)s, 5) AS g
), deals AS (
    SELECT g, p, worth, words, 1 + floor(stage * cardinality(%(stage_ids)s::text[]))::int AS s,
        now() - made * 7 * %(weeks)s * interval '1 day' AS created_at,
        now() - made * moved * 7 * %(weeks)s * interval '1 day' AS moved_at
    FROM picked
)
INSERT INTO core.hubspot_deals (hubspot_deal_id, hubspot_company_id, name, stage, stage_id,
    pipeline, pipeline_id, amount_aud, close_date, owner, owner_id, created_in_hubspot, next_step,
    stage_entered_at, last_activity, contacts_count, source)
SELECT {_id(5, "g")}, {_id(1, "g")}, 'Sample Client ' || g || ' fit-out',
    (%(stage_labels)s::text[])[s], (%(stage_ids)s::text[])[s], '{PIPELINE[1]}', '{PIPELINE[0]}',
    CASE WHEN worth < 0.9 THEN 50000 + floor(worth * 2000) * 1000 END,
    {TODAY_SQL} + floor(words * 150)::int - 30, 'Sample Rep ' || p, {_id(0, "p")},
    (created_at AT TIME ZONE 'Australia/Melbourne')::date,
    CASE WHEN words < 0.7 THEN {_pick(NEXT_STEPS, "words")} END, moved_at, moved_at, 2, 'api'
FROM deals
"""

# The last finished week and the ones before it, each sent on its Friday at 4:30 pm. Its four
# numbers are counted as the weekly report counts them (apps/companies/weekly_week.py): a test
# keeps the two the same.
REPORTS_SQL = f"""
WITH weeks AS (
    SELECT (date_trunc('week', {TODAY_SQL}::timestamp) - back * interval '7 days')::date AS monday
    FROM generate_series(1, %(weeks)s) AS back
), spans AS (
    SELECT monday, {_melbourne("monday", "time '00:00'")} AS since,
        {_melbourne("monday + 7", "time '00:00'")} AS until,
        {_melbourne("monday + 4", "time '16:30'")} AS sent_at
    FROM weeks
), firsts AS MATERIALIZED (
    SELECT DISTINCT ON (hubspot_company_id) hubspot_company_id, owner_id, starts_at
    FROM core.hubspot_meetings WHERE outcome IS DISTINCT FROM 'CANCELED'
    ORDER BY hubspot_company_id, starts_at, hubspot_id
), new_leads AS MATERIALIZED (
    SELECT f.owner_id, f.starts_at FROM firsts AS f
    WHERE NOT EXISTS (SELECT FROM core.hubspot_deals AS d
        WHERE d.hubspot_company_id = f.hubspot_company_id
            AND d.created_in_hubspot < (f.starts_at AT TIME ZONE 'Australia/Melbourne')::date)
)
INSERT INTO companies.weekly_reports (id, user_id, week_start, status, trigger, stage, numbers,
    counted_at, questions, facts, answers, draft, ai_written, draft_started_at, drafted_at, sent_at,
    created_at, updated_at)
SELECT gen_random_uuid(), u.id, s.monday, 'sent', 'job', 2, jsonb_build_object(
        'calls', (SELECT count(*) FROM core.hubspot_calls AS c WHERE c.owner_id = u.hubspot_owner_id
                AND c.called_at >= s.since AND c.called_at < s.until)
            + (SELECT count(*) FROM companies.call_notes AS n WHERE n.made_by = u.id
                AND n.meeting_id IS NULL AND n.called_at >= s.since AND n.called_at < s.until),
        'first_meetings', (SELECT count(*) FROM new_leads AS m
            WHERE m.owner_id = u.hubspot_owner_id AND m.starts_at >= s.since
                AND m.starts_at < s.until),
        'pre_reads_sent', (SELECT count(*) FROM companies.meeting_forms AS f
            WHERE f.sent_by = u.id AND f.sent_at >= s.since AND f.sent_at < s.until),
        'deals_moved', (SELECT count(*) FROM core.hubspot_deals AS d
            JOIN core.hubspot_deal_stages AS g USING (pipeline_id, stage_id)
            WHERE d.owner_id = u.hubspot_owner_id AND NOT g.closed
                AND d.stage_entered_at >= s.since AND d.stage_entered_at < s.until)),
    s.sent_at - interval '90 minutes', %(questions)s, '{{"sample": true}}'::jsonb, %(answers)s,
    %(draft)s, true, s.sent_at - interval '2 hours', s.sent_at - interval '90 minutes', s.sent_at,
    s.sent_at - interval '2 hours', s.sent_at
FROM spans AS s
CROSS JOIN core.users AS u
WHERE u.email LIKE '{OUR_EMAILS}'
"""

# Each morning's copy of HubSpot, and the meetings read with it: 6:00 to 6:08 am in Melbourne.
MORNINGS_SQL = f"""
SELECT {_melbourne("d", "time '06:00'")} AS began, {_melbourne("d", "time '06:08'")} AS ended
FROM generate_series({TODAY_SQL} - 7 * %(weeks)s, {TODAY_SQL}, interval '1 day') AS d
"""
COPIES_SQL = f"""
INSERT INTO core.hubspot_syncs (mode, trigger, status, companies_read, deals_read, companies_saved,
    deals_saved, people_saved, started_at, finished_at)
SELECT 'full', 'schedule', 'done', %(companies)s, %(companies)s / 5, %(companies)s,
    %(companies)s / 5, 0, began, ended
FROM ({MORNINGS_SQL}) AS mornings WHERE ended <= now()
"""
READS_SQL = f"""
INSERT INTO core.hubspot_meeting_reads (kind, state, started_at, finished_at)
SELECT 'full', 'done', began, ended FROM ({MORNINGS_SQL}) AS mornings WHERE ended <= now()
"""

# In this order: each one needs the rows above it.
WORK_SQL = (
    COPIES_SQL,
    READS_SQL,
    OWNERS_SQL,
    TEAMS_SQL,
    USERS_SQL,
    COMPANIES_SQL,
    CONTACTS_SQL,
    CALLS_SQL,
    MEETINGS_SQL,
    NOTES_SQL,
    PRE_READS_SQL,
    BOOKINGS_SQL,
    DEALS_SQL,
)
WORK_TABLES = (
    "core.hubspot_companies",
    "core.hubspot_contacts",
    "core.hubspot_calls",
    "core.hubspot_meetings",
    "core.hubspot_deals",
    "companies.call_notes",
    "companies.meeting_forms",
    "calendar.bookings",
)


def _conninfo(database: str) -> str:
    from psycopg.conninfo import make_conninfo

    from core.config import get_settings

    settings = get_settings()
    return make_conninfo(
        host=settings.postgres_host,
        port=settings.postgres_port,
        user=settings.postgres_user,
        password=settings.postgres_password.get_secret_value(),
        dbname=database,
        connect_timeout=5,
    )


def fill_work(
    connection: "psycopg.Connection[Any]",
    *,
    people: int = PEOPLE,
    companies: int = COMPANIES,
    weeks: int = WEEKS,
) -> str:
    """Makes the team's work (see the module text) in this database, and says how much there is
    now. What an earlier fill made goes first. `companies` is at least `people`, so each person
    has one of their own."""
    from psycopg.types.json import Jsonb

    from apps.companies.weekly_report import questions_of
    from core.auth.features import APPS_ORDER, FEATURES
    from core.config import Settings

    draft = [{"key": key, "lines": text.split("\n")} for key, text in ANSWERS]
    numbers: dict[str, Any] = {
        "people": people,
        "companies": companies,
        "weeks": weeks,
        "ahead_days": AHEAD_DAYS,
        "calls_a_day": CALLS_A_DAY,
        "meetings_a_day": MEETINGS_A_DAY,
        "apps": list(APPS_ORDER),
        "features": list(FEATURES),
        "stage_ids": [stage for stage, _, _, _ in STAGES],
        "stage_labels": [label for _, label, _, _ in STAGES],
        "questions": Jsonb(questions_of(Settings(_env_file=None))),
        "answers": Jsonb([{"key": key, "text": text} for key, text in ANSWERS]),
        "draft": Jsonb(draft),
    }
    for statement in CLEAR_SQL:
        connection.execute(statement)
    connection.execute("SELECT setseed(0.42)")
    for stage, label, closed, order in STAGES:
        connection.execute(STAGES_SQL, (PIPELINE[0], stage, PIPELINE[1], label, order, closed))
    for statement in WORK_SQL:
        connection.execute(statement, numbers)
    # The reports count the rows above, so the database has to know how many there are first.
    connection.execute(f"ANALYZE {', '.join(WORK_TABLES)}")
    connection.execute(REPORTS_SQL, numbers)
    found = connection.execute(
        f"SELECT (SELECT count(*) FROM core.hubspot_calls WHERE hubspot_id ~ '{OUR_IDS}'),"
        f" (SELECT count(*) FROM core.hubspot_meetings WHERE hubspot_id ~ '{OUR_IDS}'),"
        f" (SELECT count(*) FROM core.hubspot_deals WHERE hubspot_deal_id ~ '{OUR_IDS}'),"
        " (SELECT count(*) FROM companies.weekly_reports)"
    ).fetchone()
    if found is None:
        raise SystemExit("Could not count what was made.")
    return (
        f"{people} people with {weeks} weeks of work: {found[0]} calls, {found[1]} meetings, "
        f"{found[2]} deals and {found[3]} weekly reports."
    )


def fill(leads: int, runs: int) -> str:
    """Copies the "Sample Headcount" lead into `leads` leads and `runs` runs, then makes the
    team's work. One database only: `serve.PERF_DATABASE`."""
    import psycopg

    counts: dict[str, Any] = {"leads": leads, "runs": runs}
    with psycopg.connect(_conninfo(serve.PERF_DATABASE), autocommit=True) as connection:
        if connection.execute(
            "SELECT count(*) FROM lead_finder.leads WHERE company = 'Sample Headcount'"
        ).fetchone() != (1,):
            raise SystemExit("The 'Sample Headcount' lead is missing: nothing to copy.")
        connection.execute("SELECT setseed(0.42)")
        connection.execute(RUNS_SQL, counts)
        connection.execute(LEADS_SQL, counts)
        connection.execute("VACUUM (ANALYZE) lead_finder.leads")
        connection.execute("ANALYZE core.runs")
        work = fill_work(connection)
        connection.execute(f"VACUUM (ANALYZE) {', '.join(WORK_TABLES)}")
        found = connection.execute(
            "SELECT (SELECT count(*) FROM lead_finder.leads),"
            " (SELECT count(*) FROM core.runs WHERE app = 'lead_finder'),"
            " pg_size_pretty(pg_database_size(current_database()))"
        ).fetchone()
    if found is None:
        raise SystemExit("Could not count what was made.")
    return (
        f"{serve.PERF_DATABASE} now has {found[0]} leads and {found[1]} runs ({found[2]}).\n"
        f"It also has {work}"
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Make the big fake database (PLAN-V7 A2).")
    parser.add_argument("--leads", type=int, default=10_000, help="How many leads (10,000).")
    parser.add_argument("--runs", type=int, default=50, help="How many runs (50).")
    args = parser.parse_args(argv)
    if args.leads < 1 or args.runs < 1:
        raise SystemExit("--leads and --runs must be 1 or more.")

    started = time.perf_counter()
    serve.use_e2e_database(database=serve.PERF_DATABASE)

    from core.runtime import loop_factory

    serve.prepare_database(serve.PERF_DATABASE)
    print(asyncio.run(serve.load_hubspot(), loop_factory=loop_factory()), file=sys.stderr)
    asyncio.run(serve.add_samples(only=("signalhire",)), loop_factory=loop_factory())
    print(fill(args.leads, args.runs))
    print(f"It took {time.perf_counter() - started:.0f} seconds.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
