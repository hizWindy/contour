# Dashboards and Core Signal: plan, version 30

This plan builds two things. **Core Signal** goes live: first as a trigger that finds growing companies for the Lead Finder, then as a supplement that tracks the growth of companies we already follow, with a row on Admin's Health tab. **Dashboards** becomes a tab of its own, first in the menu, with six dashboards: Overview, BD pipeline, Sales pipeline, Claims, Card coding and Ops. Claims, Card coding and Ops replace three tools a manager built on Cloudflare and ChatGPT sites. One Claude Code session on the web builds it from top to bottom, on `plan-v30`, like PLAN-V29. Paid checks, real-data checks, merging and deploying wait for Al-khair at the laptop.

**TBC** means to be confirmed.

- **Status:** drafted on 2 Dec 2026 at the laptop, from Al-khair's chat of 2 Dec and the design canvas of the same day, and checked against the code on `master` (`ecb7675d`). Parts 1 to 4 built in a cloud session on 2 Dec 2026, on `plan-v30`, then joined into `master` and pushed the same day on Al-khair's word (a push to `master` deploys; the deploy check waits for the laptop). Parts 5 and 6 wait for S2.
- **Built by:** one Claude Code session on the web (claude.ai/code), for Al-khair Pama. **Signed off by:** Al-khair, for the code and every screen. Levi confirms what is marked **TBC with Levi**. The manager who built the three tools confirms what is marked **TBC with her**.
- **Last updated:** 2 Dec 2026.
- **Progress:** Before the build: 1 of 3 (S0). Parts 1 to 6: 8 of 25 done (T1-3, T2-1 to T2-5, T3-1, T3-2); 6 more built and waiting for a look (T1-1, T1-2, T3-3, T4-1 to T4-3); 3 wait for the laptop (T1-4, T4-4, and T2-6's Sydney run: Core Signal is on since 4 Dec); 8 wait for S2 (Parts 5 and 6). M1 to M4: 2 of 4 (M1, M4), and M2 in part (pushed; its deploy check waits for the laptop).
- **Sources:**
  - Al-khair's chat of 2 Dec 2026: Levi's ask for BD and Sales dashboards, the manager's message about her three tools, and every design choice (see "Decided in chat").
  - The design canvas, page 3 ("Draft 3: each dashboard answers one question"): https://claude.ai/artifact/V9P3hGZSqe3ve4z4gLJjH9. It is private. Al-khair can open it; a cloud session can't, so this plan writes down everything the build needs from it.
  - Core Signal's public API docs at docs.coresignal.com, 23 pages read on 2 Dec 2026 (see "Core Signal: what its docs say"), and PLAN-V29's Log of 30 Nov.
  - The code on `master` (`ecb7675d`), read on 2 Dec (see "What exists already").
  - DigitalOcean's deploy list for `contour-hq`, read on 2 Dec: the live app runs `ecb7675`.
- **Comes after:** [PLAN-V29](PLAN-V29.md) (better leads, Research and Deals). It joined `master` on 1 Dec, and that push deployed it. Its own open steps stay with it (its M2 tick, the three laptop checks and M3). The command voice ("hold V, talk, let go") is not in this plan, and has no plan yet (PLAN-V31 and PLAN-V32 took Al-khair's changes of 4 Dec).

## What it does

**Core Signal (Parts 1 and 2).** Core Signal sells company data: headcount by month, job ads, new senior people, offices and funding.
- **A trigger.** A free search finds companies in the run's city that are growing. We pay to read only the best few. Each one enters the Lead Finder with its growth sign already proven, and the normal research adds the office and lease story. This is Levi's "trigger first, then cross referencing with lease data" (23 Nov).
- **A supplement.** Once a month we read again the companies we follow (open leads, My accounts picks, active deals) and keep each month's numbers. A big move becomes "Jump on this now".
- **Signs that help the team.** A new senior leader, hiring for the office itself, growth in Australia, a new office or city, a capital raise, and a shrinking company.
- **Health.** Admin's Health tab gets a Core Signal row: key set, working, credits left, credits used this month.

**Dashboards (Parts 3 to 6).** One tab, first in the menu. Each dashboard answers one question and says today's answer at the top. Each number has a target, a trend and a one-line meaning. Each chart can be clicked to see the list behind it, and each list row has a one-click next step.

## Why

- **Levi (through Al-khair, 2 Dec):** a dashboard for the BD team and one for the Sales team, working "with no more clicks".
- **The manager, 2 Dec:** "See below other dashboards which I have set up that would be good to get transferred to the main Contour hub over the next couple of weeks". The three: Finance reimbursement dashboard (Cloudflare), Contour Ops Dashboard (ChatGPT sites), CC Transaction coder (Cloudflare). We have not seen them yet.
- **Al-khair, 2 Dec, on Core Signal:** "the coresignal is just the trigger … and also as a supplementary to track the growth", with data that helps the team, inside the Lead Finder, and a health check in Admin.
- **Al-khair, 2 Dec, on design:** the design comes first, and "the data or KPIs must make sense". So each dashboard starts from one question.
- **From the code:** Core Signal was built in PLAN-V29 but is off, and nothing shows its numbers yet. "Dashboards" sits in the menu's "To be developed" list with "Not planned yet".

## Go signals

| Say | Where | What it does |
|---|---|---|
| `implement v30` | a cloud session | S0, then Parts 1 to 6 in order, from the first step that isn't ticked |
| `merge v30` | the laptop | the checks the cloud can't run, the `merge-check` skill, then `master` moves to `plan-v30` |
| `deploy v30` | the laptop | pushes `master`, which deploys (see below), then checks live (M2 and M3) |

- Saying `implement v30` is Al-khair's word for S0, and for pushing `plan-v30` to GitHub after each step. Never `master`.
- **Since 1 Dec 2026 a push to `master` deploys the live site.** DigitalOcean's deploy list shows "commit … pushed" as the cause. So `merge v30` merges and checks at the laptop but does not push. The push is `deploy v30`. (Al-khair may turn auto-deploy off in the dashboard. Then the deploy is a button again, A4.)
- Paid steps, real-data checks and HubSpot writes wait for his own words, at the laptop.
- Each screen waits for his look. The session marks it "built, waiting for a look" and carries on.

## Decided in chat (2 Dec)

1. **One Dashboards tab, first in the menu,** above Home. It holds modules: Overview, BD pipeline, Sales pipeline, Claims, Card coding and Ops.
2. **Access ticks decide what each person sees.** One module means no switcher: the tab opens straight on it. Two or more get a switcher with Overview first. Each person stars the one that opens first. No drag-and-drop widgets.
3. **Each dashboard answers one question,** written at the top with today's answer, like "Not yet. 12 of 16 first meetings booked."
4. **KPI cards** carry the value, a target line (and a pace line when time matters), the change since last period, an 8-week trend and a one-line meaning. Status words: On track, Watch, Behind, Needs you. Amber only for Behind and Needs you, never colour alone.
5. **Charts are clickable.** A step, stage, age group or job filters the list below. Each row has one-click actions. Drafts go to the Assistant. Nothing is sent on its own.
6. **The look** is the light glass of the canvas's page 3: white frosted cards over soft colour fields and contour lines, Titillium Web, DESIGN.md's tokens. DESIGN.md's glass rule is updated to allow it on Dashboards.
7. **The manager's three tools move in as modules:** Finance reimbursement becomes Claims, CC Transaction coder becomes Card coding, Contour Ops Dashboard becomes Ops. Each runs beside her old tool for a week. She says when the old one goes off.
8. **New claim** stays on Home and the V command, not inside a Finance dashboard.
9. **Core Signal is a trigger first** and a supplement second. Claude's research still decides the lead. Admin's Health tab shows Core Signal.
10. **One plan** for the dashboards and Core Signal.

## Words used here

- **Module:** one dashboard inside the Dashboards tab.
- **KPI:** a number that answers part of the dashboard's question, like "First meetings booked".
- **Target:** where the number should be by the end of the period. **Pace:** where it should be today. Example: $1.5M target for the quarter, 62 of 92 days gone, so the pace is $1.01M.
- **Trigger:** a fresh sign that a company may need a new office soon. Here, growth found by Core Signal.
- **Tracked company:** one we read again each month: an open lead, a My accounts pick or a company with an active deal.
- **Credit:** Core Signal's unit of payment. Reading one company with its growth numbers costs 14 credits.
- **Snapshot:** one month's numbers for one company, kept so the trend builds over time.

## Core Signal: what its docs say (read 2 Dec 2026)

From docs.coresignal.com. "Not in the docs" means the 23 pages read don't say.

- **Address and key:** `https://api.coresignal.com/cdapi/v2/...`, HTTPS only, with the key in an `apikey` header (`/api-introduction/authorization`).
- **Find a company, free:** `POST /v2/company_multi_source/search/filter` (named filters) or `POST /v2/company_multi_source/search/es_dsl` (Elasticsearch queries). Searches cost nothing and return ids. Filters include `hq_country`, `hq_country_iso2`, `hq_state`, `hq_city`, and `last_updated_at_gte` (`/company-data/api/search-filters`).
- **Read a company, paid:** `GET /v2/company_multi_source/enrich?website=...` by website, or `GET /v2/company_multi_source/collect/{id}` by id. `bundle=` and `fields=` choose what comes back. The core record is 10 credits, the first bundle 4 more, each extra bundle 2 more. Our read (core plus Growth Signals) is 14.
- **Growth Signals bundle** (`bundle=growth_signals`):
  - headcount now (`employees_count_change.current`) and its change monthly, quarterly and yearly, in number and per cent;
  - headcount by month for 3 years (`employees_count_by_month`), and by department, seniority, region and country by month (one region is `employees_count_australia_new_zealand`);
  - job ads open by month (`active_job_postings_count_by_month`) and their change;
  - departures and attrition by month;
  - new and departed senior people (`key_executive_arrivals`, `key_executive_departures`);
  - website visits and followers by month.
- **Other fields on the record:** HQ (`hq_city`, `hq_country`), every office (`company_locations_full`), funding (`funding_rounds`, `last_funding_round`).
- **Jobs:** `POST /v2/job_multi_source/search/es_dsl` is free. Reading one job ad is 1 credit. Fields include `title`, `city`, `country`, `date_posted`, `department`, `seniority`, `company_domain`.
- **Credits left:** each paid answer has an `x-credits-remaining` header. There is no balance endpoint and no health endpoint (not in the docs).
- **Limits and errors:** 5 requests a second on the trial, Mini and Starter plans. 401 is a bad key, 402 "Insufficient credits", 403 the key can't use this, 404 not found, 422 a bad request, 429 too fast, 503 busy or a search over 10 seconds (honour `Retry-After`). Only a 200 answer is charged.
- **Change alerts (webhooks):** daily. `POST /v2/subscriptions/company_multi_source/ids` with our address, the ids and the fields to watch. It can watch `employees_count`, `active_job_postings`, `key_executive_arrivals`, `company_locations_full`, `hq_city` and `funding_rounds`, but not the change per cent fields. A subscription lasts 91 days (from the docs' summary, TBC). Whether alerts cost credits: not in the docs. How to check an alert really came from Core Signal (a signature): not in the docs.
- **Plans a month:** a 7-day trial with 2,000 credits; Mini US$49 (2,500 credits); Starter US$199 (12,000); Pro US$499 (35,000). Credits last 30 days.
- **Australia:** the filters accept AU. How many Australian companies have growth data: not in the docs. T1-4 measures it.
- **Careful:** headcount is the people a professional network lists at the company, not its payroll.

## What exists already (so nothing is built twice)

Read on 2 Dec 2026 on `master` (`ecb7675d`). Backend paths are from `engine/backend/`, website paths (marked F) from `engine/frontend/src/`.

**Core Signal** (PLAN-V29 T2-3, built but off)
- `core/coresignal/client.py`: `company_by_website()` calls Enrich with the Growth Signals bundle. It has typed errors (`CoreSignalOutOfCredits`, `CoreSignalTimeout`), reads `x-credits-remaining`, and `get_coresignal()` is None without a key.
- `apps/lead_finder/coresignal_company.py` and `research.py` (`_growth_step`, about line 1414): research reads growth for a company with a known website that didn't come from HubSpot. It adds `growth` to the card and `fast_growth` at +20% in 12 months or 10 job ads (`criteria.yaml` `size.growth_numbers`).
- Saved for a month in `lead_finder.coresignal_details` (migration `0032_v29_coresignal`). One credit meter per run: `CORESIGNAL_MAX_CREDITS_PER_RUN` = 280 (20 companies).
- Settings in `core/config.py:429-437`: `coresignal_api_key`, `coresignal_timeout_seconds`, `coresignal_max_credits_per_run`, `coresignal_details_fresh_days` (30).
- **Off** because `size.growth_sources: []` in `criteria.yaml:86`, and no `CORESIGNAL_API_KEY`.
- **Not done (PLAN-V29's Log):** the website doesn't show `growth`; My accounts' free pass doesn't read the saved numbers; no Health row; no sample in the e2e fake backend; `rejudge` keeps an old sign when the numbers change.

**Health** (Admin's Health tab)
- Checks are listed in `core/health/checks.py:789-802` (`all_checks`), and named in `SystemId` in `core/api/health.py:38-49`. Signal Hire's check (`check_signalhire`, line 367) is the pattern: "off" with no key, a credits probe, and a finding in words. The page is F `apps/lead-finder/admin/health.tsx`.

**Ticks, menu and settings**
- Ticks are fixed in core: `core/auth/features.py` (ten now, with PLAN-V29's `companies.research` and `companies.deals`), mirrored in F `auth/can.ts`.
- F `modules.ts` lists `dashboards` in `PLANNED` ("Not planned yet"). A module in `MODULES` shows in the menu in list order.
- Only the Platform admin changes settings (`core.settings`, the Admin settings page). Per-person choices live in `core/prefs`.

**Data the dashboards can count** (copies, never a live HubSpot call)
- `core.hubspot_calls`: `called_at`, `owner_id`, `outcome`, `hubspot_company_id`. PLAN-V29 found calls and contacts may be thin (the key lacked the contacts scope on 15 Nov). T4-4 checks this on real data.
- `core.hubspot_meetings`: `owner_id`, `starts_at`, `outcome`, `hubspot_company_id`, `attendee_owner_ids`.
- `core.hubspot_deals`, `core.hubspot_deal_stages`, `core.hubspot_deal_contacts`: stage, pipeline, amount, close date, owner, created and last contacted dates.
- `core.hubspot_owners` and `core.hubspot_owner_teams`: people and their HubSpot teams (Meetings' "My team" uses them).
- Our own: `companies.call_notes` (calls logged in Contour), `companies.meeting_forms` (pre-reads), `lead_finder.leads`, `companies.account_picks`, `companies.deal_reviews`.
- **Pipelines** (from PLAN-V29): Sales Pipeline, where "Ordered - Contract Signed" is won and "Closed lost" and "Dissolved" are lost; Whales Pipeline, where "Contract Signed - transfer to main pipeline" is won.

**Nothing exists yet for** claims, receipts, card lines, account codes, jobs on site or file storage.

**Tests and migrations:** as PLAN-V29 says (new tables join `TEST_TABLES`; every route needs an access guard; the e2e fake backend seeds by hand). The newest migration is `0035_v29_deals`, so the next is `0036`.

## Choices made for you

**Every part**
1. **Where the code goes.**
   - `apps/dashboards/` (backend) builds every dashboard from the copies and our tables. It reaches other projects only through hooks in core, like `core/company_leads.py`. It never imports them.
   - `apps/finance/` holds claims and card coding, in a new `finance` schema.
   - `apps/ops/` holds Ops, after we see hers (Part 6).
   - Core Signal stays in `core/coresignal/`, because the Lead Finder, My accounts, Today and the dashboards all use it.
   - The website gets F `apps/dashboards/`, one folder per module, and shared pieces in F `components/dashboards/`.
2. **New ticks** (in `core/auth/features.py` and F `auth/can.ts`): `dashboards.overview`, `dashboards.bd`, `dashboards.sales`, `dashboards.finance` (Claims approving and Card coding) and `dashboards.ops`. Admins get them all. Staff and Viewers get none until a Platform admin ticks them (**TBC with Levi**, L3). Sending your own claim needs no tick.
3. **One file defines every KPI:** `apps/dashboards/metrics.py`. Each KPI has its name, the meaning shown on the card, its period, its query, its target setting and its status rule. A test checks each one against fixed sample data.
4. **The answer line is written by code, not Claude.** Example: "Not yet. 12 of 16 first meetings booked. Leads stall after the first call." It's free, fast and the same each time.
5. **Targets are Admin settings,** with the defaults below, each **TBC with Levi** (L2). A KPI whose target is blank shows no target line and no status.
6. **Costs.** Core Signal credits go through one monthly meter (choice 12). Claude requests go through the caps, the daily limit and the lanes. New switches are off or low by default.
7. **Names.** Made-up names only, in code, tests, this plan and commits.
8. **No new packages.** Charts are hand-built SVG, like the canvas. Receipt photos are kept in the database (resized, at most 1 MB each), not in a new storage service. About 200 receipts a month is about 60 MB, so the 10 GiB database has room for years. Spaces (about US$5 a month) can come later.

**Part 1: Core Signal on**

9. **Turn on what PLAN-V29 built,** once the key is set (S1) and Levi agrees to a plan (L1): `growth_sources: [core_signal]`.
10. **Show growth.** The lead card, the company page and call prep get a "Growth" part:
    - headcount now and 12 months ago, and the change in per cent;
    - Australian headcount, when Core Signal has it;
    - a 36-month headcount line;
    - job ads open now, and their trend;
    - the source and the day it was read, like "Core Signal, 3 Dec".
11. **A Core Signal row on Health.**
    - **Off:** no key, or `core_signal` not listed. Says which.
    - **OK:** a free check answered. The check is a narrow free search (one city, one result), so it costs no credits.
    - **Problem**, in words: 401 "The key is wrong", 402 "Out of credits until …", 403 "The plan can't use this", 429 "Too many requests", 503 "Core Signal is busy".
    - It also shows credits left (from the last paid answer), credits used this month against the budget, and the last error. "Check again" works as for the other rows.
12. **A usage meter.** Every Core Signal call is logged with its purpose (research, trigger, tracking, check), its credits and its status. Admin shows the month's totals. `CORESIGNAL_MONTHLY_CREDITS` (a setting, **TBC**, A2) stops paid calls at the limit, and Health turns amber at 80%.
13. **Saved numbers everywhere.** My accounts' free pass reads the saved growth numbers. `rejudge` uses the newest snapshot, so a sign can go as well as come.

**Part 2: Core Signal as a trigger and a tracker**

14. **The trigger.** A new discovery source, `core_signal`, for runs:
    - A free search finds companies with HQ or an office in the run's city, staff in the Lead Finder's size range, in the target industries, and not in an excluded industry.
    - If the search can filter on growth (12-month change, job ads), it does. If not, the paid read checks it (**TBC**, T1-4 finds out with the key).
    - The run reads only the top few (`coresignal_trigger_reads_per_run`, default 10, which is 140 credits).
    - Companies already in HubSpot, or seen past the lead stage, are dropped by website before any Claude research.
    - Each one left becomes a candidate with its growth sign proven, source Core Signal. Normal research adds the office and lease story and applies the exclusions (competitors, past the lead stage).
    - The run's feed counts them: "Found by Core Signal: 6".
15. **Tracking.** A monthly job reads again the tracked companies:
    - open leads (A, B and Watch), each owner's My accounts picks, and companies with an active deal (**TBC with Levi**, L4);
    - within a share of the monthly budget (`coresignal_tracking_share`, default 50%).
    - Each read becomes a snapshot in a new `core.company_growth` table, one row per company per month, so the trend keeps building.
    - A big move becomes "Jump on this now" in My accounts, a line in Today, and an item in the Overview's "Needs you today". Examples: headcount up 15% or more since the last snapshot, a new senior leader, a new office, or a capital raise (numbers **TBC with Levi**, L5).
16. **New signs from Core Signal** (the data that helps the team). The `rules-agent` sets the points within the rules' own checks (`rule-change` skill). Strengths are **TBC with Levi** (L5).
    - `new_leader`: a new CEO, COO, CFO, or head of people or property (`key_executive_arrivals`). New leaders often review the office. Medium.
    - `office_roles_hiring`: job ads for the office itself, like workplace, facilities, office manager or property. The jobs search is free. Reading an ad is 1 credit, at most 5 a company. High.
    - **Australian growth:** `fast_growth` counts Australian headcount when Core Signal has it. Growth overseas doesn't need a Sydney office.
    - `new_location`: a new city or office in `company_locations_full`, seen between two snapshots. Medium.
    - **A capital raise** (`funding_rounds`) feeds the existing capital raise sign, and shows as "can pay" on the card.
    - **Shrinking:** headcount down 10% or more in 12 months is a new dampener (**TBC with Levi**).
17. **Change alerts (webhooks), built but off.**
    - Core Signal can post daily changes for tracked companies: headcount, job ads, new executives, offices and funding.
    - We get them at `POST /api/v1/coresignal/changes/{secret}`, where the secret is a long random setting. The docs show no signature, so the secret is the check.
    - A change saves an event and may make "Jump on this now".
    - Off until Levi agrees and we know whether alerts cost credits (**TBC**, L1).

**Part 3: the Dashboards tab**

18. **The menu.** Dashboards moves from `PLANNED` to `MODULES`, first, above Home.
19. **Two routes.**
    - `GET /api/v1/dashboards` lists the modules a person may see, each with its status word and amber count.
    - `GET /api/v1/dashboards/{module}?scope=team|me` returns the question, the answer, the KPIs, the charts' data and the "Do next" list.
20. **The switcher.** One module: no switcher. Two or more: tabs with Overview first, each with a status dot. The star is saved in `core/prefs`.
21. **Shared pieces** (F `components/dashboards/`): the question card, the KPI card, the status pill, the bar with target and pace, the 8-week trend line, the clickable chart rows, the "Do next" list and the "Whole team / Just me" switch.
22. **Speed.** One request per dashboard, built from our copies, kept for 5 minutes. No live HubSpot call.
23. **Whole team / Just me** (BD and Sales). "Just me" uses the person's HubSpot owner link (PLAN-V23). Who may see the whole team is **TBC with Levi** (L3). Until then: anyone with the tick sees both.

**Part 4: BD, Sales and Overview**

24. **BD pipeline.** The question: "Are we booking enough first meetings, and where do leads stall?" For BD reps every morning, and Levi on Mondays.

    | KPI | Meaning on the card | Default target |
    |---|---|---|
    | First meetings booked | First meetings with new leads, last 30 days | 4 a rep a month |
    | Calls made | Calls in HubSpot and Contour, last 7 days | 14 a rep a week |
    | Call to meeting rate | Of the leads we called, the share that booked a meeting, last 30 days | 40% |
    | Waiting for a follow-up | Leads called with no meeting since and no later call | none (Needs you) |

    - **Main chart:** a funnel, last 30 days: New leads, Called, Meeting booked, Pre-read sent, Deal opened. Each step shows its count, the % that went on, and how many stopped there. The biggest drop is marked. A click lists the leads stopped at that step.
    - **Side chart:** first meetings by rep against target (whole team), or week by week for 8 weeks (just me).
    - **Do next:** "Draft a follow-up" (an Assistant card), "Draft the pre-read", "Open a deal", "Call now" (opens call prep), "Set a reminder" (a HubSpot task). "Draft all" for the biggest drop.
    - **Counting rules:**
      - A first meeting is a HubSpot meeting with a company that had none before.
      - A new lead is a company that entered HubSpot as a lead, or was sent there by the Lead Finder, in the period (**TBC**, T4-4 checks this on real data).
      - The BD reps are the owners in HubSpot's BD team (`core.hubspot_owner_teams`; the team's name is **TBC**).
25. **Sales pipeline.** The question: "Will we hit this quarter's sales target, and which deals need a push?" For Sales reps every day, and Levi on Mondays.

    | KPI | Meaning on the card | Default target |
    |---|---|---|
    | Won this quarter | Deals won since the quarter started, with a pace line | $1.5M a quarter for the team |
    | Pipeline cover | Open deals weighted by stage, divided by what is left to reach the target | 1.0x or more |
    | Win rate | Won, divided by won or lost, last 90 days | 35% |
    | Deals gone quiet | Open deals with no contact for 14 days (`today_quiet_days`) | none (Needs you) |

    - **Main chart:** money won so far against the target pace, from the quarter's first day, with a "Today" line and a forecast line. The forecast is won plus the weighted open deals.
    - **Side chart:** open deals by stage, in dollars, with how much each counts in the forecast. A click lists that stage's deals, quiet ones first.
    - **Do next:** "Draft a nudge", "Draft a follow-up", "Send the proposal", "Move the date" (opens the deal in Deals), "Hand over to Ops".
    - **Counting rules:** won and lost come from the stage names above. The stage weights (default 20% early, 50% proposal, 80% negotiation) and the quarter target are **TBC with Levi** (L2).
26. **Overview.** The question: "Is the business on track, and where should I look first?" For Levi, every morning. One card per module the person can see, with its headline KPI, status, trend and one line of why, plus "Needs you today": the most urgent item from each module.
27. **Every chart has words.** Each one has a title, a line on how to read it, labels on the bars and a legend when it has two or more colours. Colours come from DESIGN.md and pass the dataviz validator. The Ops stage colours were checked on 2 Dec: `#7E4A86`, `#008A74`, `#2F5BD8`, `#6A8A10`, with amber kept for "at risk".

**Part 5: Claims and Card coding**

28. **First, see hers** (T5-0). Before any finance code, Al-khair gets her two tools' links, code and data (A3, H1 to H5). The session reads them and writes what they do into this plan, as a plan change Al-khair OKs. The choices below are the starting design and may change then.
29. **Claims.**
    - **Sending:** anyone can send a claim from Home, Claims, or the V command ("claim 27 dollars Uber to Meridian"). They drop or take a photo of the receipt.
    - **Reading:** Claude reads the shop, date, total, GST and items. It guesses the category, and the job from the person's HubSpot meetings that day. Each field shows whether it was read, guessed or taken from the calendar. The person checks it and presses Send.
    - **Approving:** approvers see two groups, "Look fine" (one key approves all) and "Need a look", with the reason. Reasons: no receipt, over the limit ($500, **TBC with her**), or the same spend on a company card.
    - **After:** Approve, or Send back with a note. Approved claims go into the pay run (day **TBC with her**), then are marked Paid. People see their own claims move from Sent to Approved to Paid.
30. **Card coding.**
    - **Loading:** each month Finance loads the card statement (a CSV from the bank, format **TBC with her**).
    - **Coding:** Claude codes each line from her chart of accounts (loaded once, **TBC with her**). It is either "sure" or asks one question, with two one-click answers.
    - **Learning:** each answer becomes a rule (`finance.code_rules`), so next month asks fewer questions.
    - **Matching:** receipts are matched from claims and uploads. A line that matches a claim is flagged "may be paid twice".
    - **Export:** a CSV for Xero or MYOB (which one **TBC with her**). Nothing is sent to accounts by itself.
31. **The two dashboards.**
    - **Claims:** "Are staff repaid quickly, and is the spending inside policy?" KPIs: money waiting, days to repay (goal 7), paid this month, problems to check. Charts: waiting by age (0 to 2, 3 to 7, 8 days or more) and spend by kind against last month.
    - **Card coding:** "Is the month's card statement coded and ready to close?" KPIs: lines ready to export, the export due date (goal: the 5th working day, **TBC with her**), the share Claude coded with no question (its learning trend), missing receipts. Charts: where the lines are, and Claude's learning by month.
32. **Moving her data.** A free script at the laptop copies her old claims and rules (H5). Both tools run beside each other for a week.

**Part 6: Ops**

33. **First, see hers** (T6-1), like T5-0. Its data source is **TBC**: her ChatGPT site's data, a sheet, or HubSpot's won deals.
34. **The starting design:**
    - The question: "Are our jobs on time and on budget, and what needs us this week?"
    - KPIs: jobs on time, jobs over budget, variations waiting for the client, handovers this month.
    - Charts: every job on a timeline (Design and approvals, Ordering, On site, Handover), with today's line and likely slips; and budget used against work done.
    - Do next: "Draft a client update", "Chase the client", "Book the defects walk".

## Words on screen

- "This dashboard answers" · "Not yet" · "Probably" · "Mostly" · "On track" · "Watch" · "Behind" · "Needs you"
- "Up 2 on the 30 days before" · "Where we should be today" · "Click a step to see who stopped there"
- "Draft a follow-up" · "Draft all 4" · "Approve the 5 that look fine" · "May be paid twice"
- "Growth: 240 staff, up 22% in 12 months (Core Signal, 3 Dec)" · "Found by Core Signal: 6" · "Jump on this now: a new COO"
- Health: "Core Signal: working. 1,840 credits left. 660 used of 2,000 this month."

The final words follow `engine/DESIGN.md` and PLAN-V15's words for errors.

## What it costs

- **To build:** time only. Every test uses fakes.
- **Core Signal** (a monthly plan, L1):
  - Reading a company: 14 credits. An extra bundle: 2 more. A job ad: 1. Searches: free.
  - An example month: the trigger reads 10 companies a run, 2 runs a week (about 80 companies, 1,120 credits); tracking 100 companies (1,400); research reads of new companies (about 50, 700). That is about 3,200 credits, so Starter (US$199, 12,000 credits).
  - On Mini (US$49, 2,500 credits) the same split is about 178 company reads a month.
  - **Recommendation:** run the laptop checks on the free 7-day trial (2,000 credits). Then one month of Mini, measure, then decide.
- **Claude** (TBC until measured): reading a receipt about US$0.01; coding a card line about US$0.002; the dashboards nothing (no Claude); the trigger's research the same as any run.
- **To check at the laptop** (paid, on Al-khair's word): about US$25 of Claude plus about 300 Core Signal credits.
- **New packages:** none.

## Who builds it

Same as PLAN-V29: one cloud session builds every step in order, hands each to the right agent, and keeps the plan, ticks and commits itself.

| Work | Agent | Skills |
|---|---|---|
| Signs, points and searches (T2-2, T2-4) | `rules-agent` | `rule-change` |
| Backend: Core Signal, routes, tables, metrics, finance | `backend-agent` | `api-change`, `db-migration` |
| Screens | `frontend-agent` | `ui-build`, `design-review`, `dataviz` |
| Each part's check | `review-agent` | `flow-trace`, `security-check` |

**Migrations, in order** (each takes the next free number; `master`'s newest is `0035_v29_deals`): `0036_v30_growth` (T1-2 and T2-3: `core.coresignal_calls`, `core.company_growth`, `core.coresignal_changes`), `0037_v30_dashboards` (T3-1: `core.user_prefs`, for the star), `0038_v30_tracking` (T2-3 and T2-5: the company and its moves on `core.coresignal_changes`), then finance (T5-1) and Ops (T6-2, only if Ops needs tables) take the next free numbers, `0039` and `0040`. (Built on 2 Dec: 0037 and 0038 took the numbers this line first gave finance and Ops.)

## How to work this plan (in a cloud session)

Same as PLAN-V29's "How to work this plan" and "Cloud set-up", with `plan-v30` for `plan-v29`. Four additions:
- **Start on `plan-v30`, not `master`.** This plan was pushed to GitHub as the branch `plan-v30` on 2 Dec, without pushing `master` (that would deploy). So at claude.ai/code pick the branch `plan-v30`, then say `implement v30`. `master` on GitHub doesn't have this plan yet.
- **Never push `master`.** A push to `master` deploys the live site.
- **No Core Signal key in the cloud.** Use the fake in `tests/`. A step that needs a real answer ships a free script for the laptop.
- **The design.** The canvas is private, so build from this plan's words. Al-khair compares each screen with page 3 when he looks.

## Before the build starts

- [x] **S0. The branch and the computer.** `plan-v30` is already on GitHub with this plan: `git fetch origin`, `git switch plan-v30`, `git pull`. Set up the computer. Run the baseline and write the counts in the Log. Check that the newest migration is still `0035_v29_deals`; if not, shift this plan's numbers.
  - **Done when:** `plan-v30` is on GitHub, the fast backend tests and the website tests pass, and the Log has the baseline.
  - **Done on 2 Dec 2026**, in the cloud session. The baseline is in the Log.
- [ ] **S1. The Core Signal key (Al-khair, at the laptop).** He gave it in chat on 2 Dec. It is not in this plan or any file in git.
  - Put it in `engine/.env` as `CORESIGNAL_API_KEY`. Git ignores that file.
  - Put it in DigitalOcean before M2. **Done on 2 Dec 2026** at Al-khair's word: an app-level setting like `SIGNALHIRE_API_KEY`, encrypted, run time only. The redeploy (same commit, `ecb7675`) went live at 07:24 UTC. Core Signal stays off until `growth_sources` lists it, so no credits are used yet.
  - It was pasted in a chat, so make a new key in Core Signal's dashboard and use that one (recommended).
  - **Done when:** the key is in `engine/.env`, and the old one is replaced or Al-khair says to keep it.
- [ ] **S2. Her three tools (Al-khair).** Links, a copy of each tool's code, where its data lives, who uses it, and the answers in H1 to H5. Needed before Part 5. Parts 1 to 4 don't wait for it.

## Part 1: Core Signal on

- [ ] **T1-1. Growth on screen.** (F the lead card, the company page and call prep; the e2e fake backend's sample.) Choice 10.
  - **Done when:** tests pass for a company with growth numbers, one without, and one whose read failed. The screens are built, waiting for a look.
  - **Built on 2 Dec 2026** (backend `0670f9b`; website `183e8c9`, `aabe091`, and `d51699a` for Australia's headcount a year ago), **waiting for a look.** The e2e fake backend seeds a company with numbers, one without and one whose read failed. See the Log.
- [ ] **T1-2. Health row and usage meter.** (`core/health/checks.py`, `core/api/health.py` `SystemId`, `core/coresignal/client.py` with a free check and the call log, migration `0036_v30_growth`, the monthly budget setting, F the Health tab and the Admin usage view.) Choices 11 and 12.
  - **Done when:** tests pass for off, OK and each problem (401, 402, 403, 429, 503). The free check costs no credits in the fake's count. Every paid call adds a log row. Paid calls stop at the monthly limit. Health turns amber at 80%.
  - **Built on 2 Dec 2026** (backend `29323fa`, `a75e3df`, and `697dd2d` for a real 402; website `ffd0d15`, `99efcec`), **waiting for a look.** Health's watch state shows as "Look soon", and Core Signal's usage is a card on the Health tab. See the Log.
- [x] **T1-3. Saved numbers everywhere.** (My accounts' free pass, `rejudge`.) Choice 13.
  - **Done when:** tests pass: My accounts reads a saved snapshot without paying, and `rejudge` drops `fast_growth` when the newest snapshot no longer shows it.
  - **Done on 2 Dec 2026** (`bde9ebb`), in the cloud. See the Log.
- [ ] **T1-4. First real answers (at the laptop, on the trial).** A free script, `lead-finder coresignal-check`, that:
  - runs the free check and one free search in Sydney;
  - reads 5 Australian companies Al-khair picks (70 credits). Their names stay out of git and the Log; the Log keeps only the counts;
  - says whether the Growth Signals bundle answers on this plan, whether search can filter on growth, how many companies have Australian headcount, and what a 404 looks like.
  - **Done when:** Al-khair runs it and the answers are in the Log. Choices 14 and 16 are adjusted to what it found.
  - **Built on 2 Dec 2026** (`9a25a2c`, `dfdefbe`), **waiting for Al-khair's run at the laptop** (after S1): `uv run lead-finder coresignal-check` (free), then with up to 5 websites and `--yes` (the paid part). See the Log.

## Part 2: Core Signal as a trigger and a tracker

- [x] **T2-1. Search and read by id.** (`core/coresignal/client.py`: a free company search, a free jobs search, Collect by id with the Growth Signals bundle, reading 1 job ad; the fake.)
  - **Done when:** tests pass for each call, its credits, its errors, and the 5-a-second limit (a 429 waits and tries once).
  - **Done on 2 Dec 2026** (`ab73eeb`), in the cloud. See the Log.
- [x] **T2-2. The trigger.** (A new discovery source `core_signal` in the run, `steps/choose.py`, the caps, the run's feed.) Choice 14.
  - **Done when:** tests pass: a run in Sydney finds growing companies through the fake search, reads only the top 10, drops those already in HubSpot before research, marks each "Found by Core Signal" with its sign, and counts them in the feed. A run with the source off is unchanged.
  - **Done on 2 Dec 2026** (`e9adbac`, `fff06f8`; website `d51699a`), in the cloud. Built but off until the rules list Core Signal. See the Log.
- [x] **T2-3. Tracking and snapshots.** (A monthly schedule in `core/schedules`, `core.company_growth`, "Jump on this now" in My accounts, a line in Today.) Choice 15.
  - **Done when:** tests pass: the monthly job reads only tracked companies, inside its share of the budget, saves one snapshot per company per month, and a big move makes "Jump on this now" and a Today line.
  - **Done on 2 Dec 2026** (`629663c`, `2f42da2`; website `99efcec`), in the cloud. Built but off until the rules list Core Signal. See the Log.
- [x] **T2-4. New signs.** (`criteria.yaml`, `scoring.py`, the jobs search for office roles.) Choice 16.
  - **Done when:** tests pass for each sign and the dampener; the rules' own checks pass; the points table is in the Log, before and after.
  - **Done on 2 Dec 2026** (`26fb5d2`; website `d51699a`. The points table is in the Log), in the cloud. Built but off until the rules list Core Signal. See the Log.
- [x] **T2-5. Change alerts, built but off.** (`POST /api/v1/coresignal/changes/{secret}`, `core.coresignal_changes`, the subscribe and renew calls, off by default.) Choice 17.
  - **Done when:** tests pass: a wrong secret gets 404 and saves nothing; a right one saves the event; a big change makes "Jump on this now"; nothing subscribes while the switch is off.
  - **Done on 2 Dec 2026** (`5097810`), in the cloud. Off until `CORESIGNAL_ALERTS_ENABLED` and a secret are set, on Levi's word (L1). See the Log.
- [ ] **T2-6. One paid run (at the laptop).** One Sydney run with the trigger on: about US$20 of Claude at most (its cap) and about 140 credits.
  - **Done when:** the Log has how many companies Core Signal found, how many were left after HubSpot and the exclusions, and how many Levi or Al-khair marked "Would call".
  - **In part on 4 Dec 2026**, on Al-khair's word, before L1 and A2: `core_signal` is listed in `growth_sources` and `trigger_sources` (see the Log). Still to do: the Sydney run.

## Part 3: the Dashboards tab

- [x] **T3-1. Ticks, menu, routes and switcher.** (`core/auth/features.py`, F `auth/can.ts`, F `modules.ts`, `apps/dashboards/` with the two routes, the star in `core/prefs`, the contract.) Choices 2, 18 to 20.
  - **Done when:** tests pass: each tick shows only its module; one module opens with no switcher; two or more show Overview first; the star is kept; a person with no tick sees no Dashboards item; every route has its access guard.
  - **Done on 2 Dec 2026** (backend `487d68b`, `3808422`; website `a1c25ae`, `c7031b7`, `b3171df`), in the cloud. See the Log.
- [x] **T3-2. The metrics file and targets.** (`apps/dashboards/metrics.py`, the answer rules, the targets in Admin settings.) Choices 3 to 5.
  - **Done when:** each KPI has a test with fixed sample data for its value, its change, its 8-week trend and its status; each answer line has a test; a blank target shows no line.
  - **Done on 2 Dec 2026** (`487d68b`, `b9aef65`), in the cloud. See the Log.
- [ ] **T3-3. Shared pieces and the look.** (F `components/dashboards/`, DESIGN.md's glass rule and a "Dashboards" section.) Choices 6, 21, 22 and 27.
  - **Done when:** component tests pass, the dataviz validator passes on the colours, and the pieces work in light and dark, at phone width and by keyboard alone. Built, waiting for a look.
  - **Built on 2 Dec 2026** (`bc5e481`, `b5fcae3`, `398602d`, on `plan-v30-c`), **waiting for a look.**

## Part 4: BD, Sales and Overview

- [ ] **T4-1. BD pipeline.** Choices 23 and 24.
  - **Done when:** tests pass for the four KPIs, the funnel and its biggest drop, the click that lists who stopped at a step, and each action. Built, waiting for a look.
  - **Built on 2 Dec 2026** (backend `487d68b`, `866ead3`; website `c7031b7`, `69b68aa`), **waiting for a look.**
- [ ] **T4-2. Sales pipeline.** Choice 25.
  - **Done when:** tests pass for won against pace, the forecast, pipeline cover, win rate, quiet deals and the stage list. Built, waiting for a look.
  - **Built on 2 Dec 2026** (backend `1fbddd7`, `b9aef65`; website `5232bb7`), **waiting for a look.**
- [ ] **T4-3. Overview.** Choice 26.
  - **Done when:** tests pass: the Overview shows only the modules a person may see, and "Needs you today" takes the top item from each. Built, waiting for a look.
  - **Built on 2 Dec 2026** (backend `1fbddd7`, `2fba580`; website `e8f490b`), **waiting for a look.** Its "Needs you today" also ends with Core Signal's newest big move.
- [ ] **T4-4. Real numbers (at the laptop, free).** A script, `engine dashboards check`, prints last week's BD and Sales numbers from the laptop's HubSpot copy.
  - **Done when:** Al-khair compares them with HubSpot's own reports for the same week. The differences, and how a new lead is counted, are in the Log.
  - **Built on 2 Dec 2026** (`c360900`), **waiting for Al-khair's run at the laptop:** `uv run engine dashboards check`. Free, numbers only.

## Part 5: Claims and Card coding

- [ ] **T5-0. Read her two tools.** Needs S2. Choice 28.
  - **Not started** (2 Dec 2026): Parts 5 and 6 wait for S2, as the plan says.
  - **Done when:** this plan has what her tools do, their data and their rules. Choices 29 to 32 are updated, and Al-khair OKs the change.
- [ ] **T5-1. Finance tables and receipts.** (`apps/finance/`, migration `0039_v30_finance`: claims, receipts, card statements, card lines, account codes, code rules; receipts resized and kept in the database.) Choice 8.
  - **Done when:** tests pass for each table, the size limit, and that only the owner or a `dashboards.finance` person can open a receipt.
- [ ] **T5-2. Claims.** (Sending from Home and Claims, the V command, Claude reading the receipt, the job from the calendar, the checks, approving, sending back, paid.) Choice 29.
  - **Done when:** tests pass with sample receipts through the fake Claude, for each check and each status. Built, waiting for a look.
- [ ] **T5-3. Card coding.** (Loading the statement, coding, the questions, rules from answers, matching receipts, "may be paid twice", the export.) Choice 30.
  - **Done when:** tests pass with a sample statement: sure lines, questions, a rule made from an answer and used next month, a match, a duplicate, and the export's columns. Built, waiting for a look.
- [ ] **T5-4. The Claims and Card coding dashboards.** Choice 31.
  - **Done when:** tests pass for their KPIs, charts and lists. Built, waiting for a look.
- [ ] **T5-5. Her data, and a week side by side (at the laptop).** Choice 32.
  - **Done when:** her old data is in, and she says Claims and Card coding do what her tools did.

## Part 6: Ops

- [ ] **T6-1. Read her Ops dashboard.** Needs S2. Choice 33.
  - **Done when:** this plan has what it shows, where its data comes from, and the updated Ops design. Al-khair OKs the change.
- [ ] **T6-2. Ops.** (`apps/ops/`, `0040_v30_ops` if needed.) Choice 34.
  - **Done when:** tests pass for its KPIs, the timeline and the budget chart. Built, waiting for a look. She says it does what hers did.

## Merge, checks and going live

- [x] **M1. Merge** (`merge v30`, at the laptop). The checks the cloud can't run, the `merge-check` skill, then `master` moves to `plan-v30`. **No push**: a push deploys.
  - **Done on 2 Dec 2026**, in the cloud on Al-khair's word ("merge it to the master or the main branch please"): the merge check said Ready with notes, then `master` moved to `plan-v30` by fast-forward (see the Log). The checks the cloud can't run were not run; they wait for the laptop.
- [ ] **M2. Deploy** (`deploy v30`), after S1, A2 and L1. Put the key and the new settings in DigitalOcean, then push `master`. Check the deploy is active and the migrations ran.
  - **In part on 2 Dec 2026:** `master` pushed in the cloud on Al-khair's word, before A2 and L1 (see the Log for why that is safe). The key was already in DigitalOcean (S1), and every new setting has a safe default. Still to do at the laptop: check the deploy is active and the migrations ran (`0038_v30_tracking`).
- [ ] **M3. Live check.** Health's Core Signal row is OK. One run uses the trigger. BD and Sales numbers match HubSpot for a week. She tries Claims and Card coding. Levi tries the Overview and says what's wrong.
- [x] **M4. The docs.** DESIGN.md (Dashboards), AGENTS.md's map, the run book's keys (`CORESIGNAL_API_KEY`, the new settings), and the `digitalocean` skill (deploy on push since 1 Dec).
  - **Done on 2 Dec 2026**, in the cloud: DESIGN.md's Dashboards section, the engine guide's map and notes, the run book's Core Signal keys and settings, `.do/app.yaml`'s key notes, and the `digitalocean`, `git-workflow` and `github` skills (a push to `master` deploys since 1 Dec). After the deploy, check the skill's "What is live" facts again.

## Waiting on

**Al-khair (A)**
- A1. The key (S1), and a new key since this one was pasted in chat.
- A2. The numbers: `CORESIGNAL_MONTHLY_CREDITS`, the trigger's reads per run (10), the tracking share (50%), and Claude's caps for receipts and card coding.
- A3. Her three tools (S2).
- A4. Is deploy on push wanted? If not, turn it off in DigitalOcean's dashboard.

**Levi (L)**
- L1. Core Signal's plan: the trial, then Mini (US$49) or Starter (US$199). Change alerts on or off. (PLAN-V29's L5.)
- L2. Every target: 4 first meetings a rep a month, 14 calls a rep a week, 40% call to meeting, $1.5M a quarter, the stage weights (20%, 50%, 80%), 35% win rate.
- L3. Who gets which tick, and who may see the whole team's numbers.
- L4. Which companies are tracked each month.
- L5. The growth numbers: +20% in 12 months, 10 job ads, a big move of +15% in a month, and the new signs' strengths.

**Her (H)**
- H1. The claim limit ($500?) and who approves.
- H2. The pay run day, and how claims are paid.
- H3. The card statement's format, and which bank.
- H4. The chart of accounts, and Xero or MYOB.
- H5. Her old data to copy, and when the old tools go off.

## Risks

- **Headcount isn't staff.** Core Signal counts people a professional network lists at the company. Small Australian firms may have few or none (T1-4 measures it).
- **Credits run out mid-month.** The monthly meter stops paid calls, and Health says so. The Lead Finder carries on without growth numbers.
- **Calls may be thin in our HubSpot copy** (PLAN-V29). BD's "Calls made" then counts Contour's call logs only, and says so on the card.
- **Finance data is private.** Receipts show card numbers and names. Only the owner and `dashboards.finance` can open them, and every view and change goes in the audit log.
- **We haven't seen her tools.** Parts 5 and 6 may change at T5-0 and T6-1. Her two-week wish is about 16 Dec. Parts 5 and 6 can't start before S2.
- **A push deploys.** A push to `master` by mistake goes live.

## Not in this plan

- The command voice ("hold V, talk, let go"): no plan yet.
- Paying staff, or a live bank feed. Claims are marked paid; the payment happens outside.
- Writing to Xero or MYOB by their APIs. The export is a file.
- Drag-and-drop dashboards, or dashboards a person builds.
- Core Signal's employee data about people (names, profiles). Only company numbers are read.

## Log

- 2 Dec 2026, drafted at the laptop from Al-khair's chat. Core Signal's docs read the same day by a web agent (23 pages; see "Core Signal: what its docs say"). The key was given in chat; it is not in this plan or in git. `master` and the live app were both at `ecb7675` (DigitalOcean's deploy list: active since 1 Dec 09:52 UTC, caused by the push).
- 2 Dec 2026, S1 in part: `CORESIGNAL_API_KEY` added to the live app with doctl, on Al-khair's word. The live spec was read and changed in memory and the temporary file deleted; no value was printed. It sits at app level beside the other keys (the live app keeps every key at app level, not on the backend). The redeploy is active, and `/api/v1/health` answers 200. Still to do: the key in `engine/.env`, and a new key, since this one was pasted in chat.
- 2 Dec 2026, **S0, the cloud session** (Al-khair's `implement v30`, with "merged properly to the main branch" in the same message; see the Log's last entry for what that meant here).
  - `plan-v30` was already on GitHub (`31ccd22`). The session's own branch, `claude/elegant-lovelace-58cbmg`, is kept at the same commits as `plan-v30`.
  - **The computer:** uv's Python 3.12.13 (the system's 3.12.3 can't load the tests, as in PLAN-V29). The database is the computer's PostgreSQL 16 with pgvector, on port 5433 (Docker wasn't tried: PLAN-V29 found Docker Hub refuses the image). `engine/.env` holds the `POSTGRES_*` lines only.
  - **Baseline:** backend ruff and the format check clean (632 files), mypy clean (586 files), fast tests 4,323 passed and 45 skipped (3 min 24 s). Website lint and types clean, 3,955 tests passed in 252 files. The integration tests weren't run for the baseline: they run per folder at each part's check.
  - The newest migration is still `0035_v29_deals`.
  - **Keys:** no Contour key (Claude, HubSpot, Signal Hire, Core Signal, Google) is in the environment. The cloud computer's own tokens weren't used or printed.
  - **Lanes:** Parts 1 and 2 (Core Signal) are built here on `plan-v30`. The Dashboards' backend (Parts 3 and 4) is built in `../contour-v30-b` on `plan-v30-b`, and its screens in `../contour-v30-c` on `plan-v30-c`. They join `plan-v30` after Part 2. Lane B's migration starts after `0035` and is moved after `0036` at the join. Lane B has its own test database (`LEADFINDER_TEST_DB_SUFFIX=_b`).
  - **Parts 5 and 6 wait for S2** (her three tools), as the plan says. They are not started.
- 2 Dec 2026, **T2-1 done, T1-2's backend and the snapshot store built** (`ab73eeb`, `ecd5ff2`, `29323fa`, `379d1e8`), by the backend-agent. Core Signal was never called; no key was used.
  - **The client** (`core/coresignal/`: `client.py`, `record.py`, `ledger.py`, `calls.py`, `usage.py`, `growth.py`, `models.py`, `errors.py`): a free company search, collect by id (14 credits), a free jobs search and reading one job ad (1 credit), at most 5 requests a second. Only a 429 or a 503 is tried again, once, after `Retry-After`. A 500, 502 or 504 is no longer retried (this settles PLAN-V29's review note 3).
  - **Migration `0036_v30_growth`:** `core.coresignal_calls` (one row per call, with its purpose, kind, status, credits and the balance Core Signal said), `core.company_growth` (one snapshot per website per month) and `core.coresignal_changes` (T2-5's table; its code comes later). All three are in the test lists and Admin's Data tab.
  - **The month's budget:** `CORESIGNAL_MONTHLY_CREDITS`, 2,000 by default (TBC, A2), on the server only, so a change needs a restart. Months are Melbourne months. A paid call books its credits before it is sent, under a database lock, so two calls can't both take the last room.
  - **The snapshot store:** every paid read keeps a snapshot, the research's included.
  - **T1-2's backend:** the Health row (`check_coresignal`) and `GET /api/v1/coresignal/usage` for the Platform admin. Core Signal is off with no key, or while no project lists it (a new hook, `AppSpec.uses_coresignal`, which the Lead Finder fills from `growth_sources`). The free check is one search for Hobart.
  - **Checks:** fast tests 4,397 passed; 182 Core Signal tests pass, database ones included; contract gate 3 passed; one migration head.
  - **Guesses about Core Signal's real answers, for T1-4:** the new field names (`id`, `hq_city`, counts by country and region, `active_job_postings_count_by_month`, `key_executive_arrivals` and `_departures`, `company_locations_full`, `funding_rounds`), the keys inside each part, the search answer's shape (a list of ids), the job ad read path, and whether a 500, 502 or 504 is charged. If Core Signal refuses the field list (400 or 422, not charged), the read asks once more with PLAN-V29's fields. The job ads trend is now against 3 months before (TBC with Levi).
  - **Older, not from this plan:** the other Health rows name settings and commands on screen (like Signal Hire's key), against PLAN-V15's words. The words scan doesn't read Health rows.
- 2 Dec 2026, **T1-3 done; T1-1's and T1-2's backend, T1-4's script and Health's watch state built** (`0670f9b`, `bde9ebb`, `9a25a2c`, `a75e3df`, `9fd040c`, `dfdefbe`), by the backend-agent. Core Signal was never called.
  - **T1-1's backend:** the lead card's growth gets the day it was read, the headcount in Australia, a 36-month line, the job ads' line and trend, and its words ("240 staff, up 22% in 12 months (Core Signal, 3 Dec)"). The company page and call prep get a Growth part (numbers, none or failed), read free from the newest snapshot by website or HubSpot id. The e2e fake backend seeds "Sample Scaling" (full numbers), "Sample Steady" (none), "Sample Unread" (a read that timed out) and a snapshot for the made-up HubSpot company "Sample Freight".
  - **T1-3:** My accounts' free pass makes a growth reason of a snapshot read in the last 92 days (20 points, TBC with Levi, L5). `rejudge` uses each lead's newest snapshot when it is newer than the card's own read, so `fast_growth` can go as well as come: only while the rules list Core Signal, and never for a lead from HubSpot. A new hook, `AppSpec.growth_marks`, gives My accounts the rules' growth marks. The research now uses a snapshot under 30 days old first (free), then the old saved copy, then pays.
  - **T1-4's script:** `lead-finder coresignal-check` is free without `--yes`. With it, it reads up to 5 websites (14 credits each), a made-up one for the 404 (free) and one job ad (1 credit): 71 credits at most. It prints counts and shapes only (the websites show as "company 1" and so on) and saves no snapshot.
  - **Health's watch state:** a Health row is ok, watch, problem or off. Core Signal is watch from 80% of the month's budget until paid reads stop, then a problem. Watch never counts as a problem.
  - **Logs** (`76f153f`): the HTTP library logged each request's full address, and a Core Signal read's address holds the company's website. It is quiet now (`core/logs.py`).
  - **Checks:** ruff, the format check and mypy clean (605 files); fast tests 4,433 passed, 45 skipped. Integration, by folder: companies 653 passed, 1 failed (a speed test that fails the same on `efeb228` under this computer's load); e2e 5 passed, 1 failed; core 752 passed, 20 failed; lead_finder 367 passed, 115 failed. Every other failure needs the memory model, which can't load here (Hugging Face is blocked), and 10 of core's also need `COMPANIES.xlsx`.
  - **TBC:** the growth reason's 20 points and 92 days (L5). Call prep shows growth but doesn't send it to Claude. The script's guesses wait for T1-4.
- 2 Dec 2026, **T1-1's and T1-2's screens built, waiting for a look** (`183e8c9`, `ffd0d15`, `aabe091`, on `plan-v30-d`), by the frontend-agent.
  - **The Growth part** (F `components/growth/`): in the lead card's Overview after Size, on the company page after About, and last in call prep's quick look. With numbers: the backend's line, a 36-month line (hand-built SVG; the arrow keys move its dot), the headcount 12 months ago and in Australia, the job ads and their trend, a note that a headcount isn't payroll, and "Show the months" as a table. With none: "No growth numbers from Core Signal for this company." Failed: an icon, the same words and the reason.
  - **Health:** watch shows as "Look soon" in Ochre with an icon, because "Watch" is already a lead result. Core Signal's usage is a card on the Health tab, under Systems, for the Platform admin only. It shows the month's credits against the budget (muted, Ochre from 80%, Terracotta once paid reads stop), the calls and credits by purpose, Core Signal's own count, the last error and the months before.
  - **Checks:** website tests 4,016 passed in 256 files (61 new); lint and types clean; `npx vite build` passes; the first visit is unchanged (251 kB of JavaScript, gzip); the design tests pass (269).
  - **The look:** the e2e fake backend can't start here (its memory model comes from Hugging Face), so the pages were seen on the dev server with made-up answers: 1440, 1280 and 390 wide, light and dark, by keyboard. Not seen on real data, on a phone or with a screen reader.
  - **For Al-khair (TBC, in DESIGN.md's "Ideas waiting for a decision"):** "Look soon" in Ochre; the usage card on Health (or on Runs and cost); the Growth line's look; and "No numbers from Core Signal" in every call prep (or hidden when there are none).
- 2 Dec 2026, **T2-2 and T2-4 done** (`e9adbac`, `26fb5d2`, `fff06f8`, on `plan-v30-e`), by the rules-agent. Both stay off until the rules list Core Signal: a key alone changes no run, and tests prove it.
  - **T2-2, the trigger** (`apps/lead_finder/coresignal_trigger.py`, in the run's plan step). The switch is `trigger_sources: []` in `criteria.yaml`; the backend won't start if it lists `core_signal` while `size.growth_sources` doesn't. With no key, the feed says once "Core Signal isn't connected yet, so it found no companies for this run."
    - The free search is built from the rules and the run's places only: HQ or an office in the city (all of Australia for the national choice), a headcount of 25 to 300 (the rules' 50 to 600 staff, halved, as a LinkedIn-style count is about half the staff), Core Signal's industry names for each priority sector, and the exclusions (`core_signal` in `queries.yaml`). All TBC until T1-4. The growth filter is off (`growth_filter: false`), so each paid read checks growth itself.
    - It pays for at most `CORESIGNAL_TRIGGER_READS_PER_RUN` reads (10, 140 credits; TBC, A2), by Core Signal's id, within the run's meter and the month's budget. Each read is saved as a snapshot. A company read in the last 30 days is reused free. An id an older snapshot ties to HubSpot, or to a known lead, isn't read.
    - Left out before research, each counted in the feed: no growth; no usable name or website; a lead from the last 30 days; a lead from the last 18 months that was past the lead stage; and HubSpot companies, by website (the existing rule).
    - What's left is a company with `fast_growth` proven, "Found by Core Signal", and the feed says "Found by Core Signal: N".
  - **T2-4, new signs** (`apps/lead_finder/coresignal_signs.py`, `core_signal_signs` in `criteria.yaml`; every number TBC with Levi, L5). Made by code only: Claude's prompts and the discovery searches are unchanged.
    - `office_roles_hiring`: a free search for Australian job ads from the last 90 days with workplace, facilities, office manager or property in the title, then up to 5 ads read (1 credit each).
    - Fast growth counts Australia's headcount first, when Core Signal has it now and 12 months ago.
    - A capital raise from Core Signal's funding rounds (Series B or later, private equity, IPO or debt, in the last 18 months), with "can pay" on the card. "Major" and "with growth plans" can't be checked from Core Signal, so any debt raise counts (TBC).
    - `new_leader` and `new_location` use `core/coresignal/moves.py`, so they mean the same as the monthly tracking's moves. A leader counts for 180 days.
    - Shrinking, a new dampener: headcount down 10% or more in 12 months (Australia first). A merger or an office consolidation waives it.
    - `rejudge` works out growth, the capital raise, the new leader and "can pay" again from the newest snapshot, and keeps the office roles and new location signs.
  - **The points, before and after:**

    | Sign or dampener | Before | After |
    |---|---|---|
    | Hiring for the office itself | none | High: 18 if strongest, else 8. Not a growth sign |
    | A new leader | none | Medium: 10, else 8. Not a growth sign |
    | A new office or city | none | Medium: 10, else 8. Not a growth sign |
    | Capital raise | High 18/8, from Claude and the web | Same points; Core Signal's rounds add it too, plus "can pay" (0 points) |
    | Fast growth | Very high 25/8, the whole company's headcount | Same points; Australia's headcount first |
    | Shrinking (dampener) | none | Moderate: 10 off; waived by a merger or an office consolidation |

    No new point values: the parts stay Fit 30, Change 50, Access 20, and the rules' own checks pass.
  - **Checks:** fast tests 4,579 passed; contract gates 3 passed; the Lead Finder's integration folder and the Core Signal files 403 passed, 115 failed (114 need the memory model; 1 was an older test, fixed at the join, see below). `rejudge` wasn't run on data, and the test set wasn't run (no keys; it costs money).
  - **Cost to watch (A2):** the office-role ads share the run's 280-credit meter, so one company can cost up to 19 credits: about 14 companies a run.
- 2 Dec 2026, **T2-3 and T2-5 done** (`629663c`, `2f42da2`, `5097810`), by the backend-agent.
  - **`core/coresignal/moves.py`:** what changed between two reads: a headcount jump (15% or more, and at least 5 people, the second the agent's own guess), a new senior leader (`leader_role`: a Managing Director counts as a CEO and a Finance Director as a CFO), a new office in Australia, and a new funding round. A leader or round older than 180 days doesn't count. A move stays "Jump on this now" for 31 days. All TBC with Levi (L5).
  - **T2-3, the monthly tracking:** a core job, `core.coresignal_tracking`, Mondays 6:30 am, **off by default**. It reads nothing unless there is a key and a project lists Core Signal (the live app has the key since 2 Dec, so a key alone must do nothing; a test proves it). A company is read at most once a month, inside `coresignal_tracking_share` of the month's credits (0.5, on the Settings page; TBC, A2). It reads A, B and Watch leads first (a new hook, `AppSpec.coresignal_tracked`), then each owner's My accounts picks, then companies with an active deal (which ones is TBC with Levi, L4). Moves are kept in `core.coresignal_changes` (migration `0038_v30_tracking`), the one place My accounts (a 30-point "Jump on this now" reason, TBC), Today (`Today.moves`) and the Overview read.
  - **Privacy:** one rule, `core/coresignal/privacy.py`. While `CORESIGNAL_HUBSPOT_OK` is off (the default, until Levi answers PLAN-V29's L5), no company in our HubSpot copy goes to Core Signal: no pick, no deal, no watchlist lead, and no lead whose website is a HubSpot company's.
  - **T2-5, change alerts, built but off:** `POST /api/v1/coresignal/changes/{secret}`. While `CORESIGNAL_ALERTS_ENABLED` is off, the secret unset or wrong, every call is a 404, no body is read and nothing is saved. The secret is compared in constant time and never reaches a log. The body is capped (256 KB, 500 companies) and only company numbers are kept. Subscribing and renewing (at 84 days of 91) happen only while alerts are on. The subscribe body's keys, and whether alerts cost credits, are TBC (L1, T1-4).
  - **Checks:** ruff, the format check and mypy clean (616 files); the fast tests passed in every commit's hook; core's integration tests 2,813 passed, 20 failed (10 need the memory model, 10 need `COMPANIES.xlsx`; the same 20 failed before); companies' 1,209 passed.
- 2 Dec 2026, **the first review** (review-agent, on `a6d0858`: T2-1 and Part 1's backend): ready with notes. T2-1's and T1-3's "Done when" are met. Its five fixes are in `697dd2d`:
  - **Money:** a 500, 502 or 504, or a connection lost after sending, was booked at 0 credits. Now any of them keeps its price (it may have been charged), in the month's budget, the run's meter and the tracking, until T1-4 shows what is charged.
  - **Health:** a real 402 comes from a paid read, while the row runs only the free check, so it showed OK. Now the row says the 402's words while this month's newest paid call got one, or the last balance was 0.
  - **The check script:** it refuses a HubSpot company's website, and prints Core Signal's own credit count before and after the free part, so T1-4 can show that searches are free. At most 71 credits.
  - **The logs:** request addresses (with a company's website) are kept out (`76f153f`).
- 2 Dec 2026, **the Dashboards built: T3-1 and T3-2 done; T3-3 and T4-1 to T4-3 built, waiting for a look; T4-4's script built** (backend on `plan-v30-b`: `487d68b`, `1fbddd7`, `c360900`, `eeee3be`, `866ead3`; website on `plan-v30-c`: `bc5e481`, `b5fcae3`, `398602d`, `a1c25ae`, `db28026`, `c7031b7`, `5232bb7`, `e8f490b`, `69b68aa`), by the backend-agent and the frontend-agent.
  - **Ticks:** `dashboards.overview`, `dashboards.bd` and `dashboards.sales`, opt-in (Admins have them; Staff and Viewers when a Platform admin ticks them; TBC with Levi, L3). `dashboards.finance` and `dashboards.ops` come with Parts 5 and 6, so no tick opens nothing.
  - **Routes:** `GET /dashboards`, `GET /dashboards/{module}?scope=team|me` and `PUT /dashboards/star`. One request a dashboard, from our copies, kept 5 minutes. No live HubSpot call and no Claude request. The star is each person's own (`core.user_prefs`, migration `0037_v30_dashboards`).
  - **The metrics file** (`apps/dashboards/metrics.py`) defines each KPI with its period, query, target setting and status rule. Watch means less than 15% short of target. A rate needs 5 or more to get a status. The answer line is written by code. The targets are Admin settings, each TBC with Levi (L2); a blank target shows no line and no status.
  - **The tab:** first in the menu, above Home. One request a page. Overview first in the tabs with a status dot. The shared pieces (`components/dashboards/`) and their look (frosted glass on the Dashboards tab only, the four series colours, a new "Dashboards" section in DESIGN.md).
  - **BD pipeline:** first meetings, calls (HubSpot's and Contour's, each once), call to meeting, waiting for a follow-up; the funnel with its biggest drop and "Draft all"; first meetings by rep, with your own bar lit and each bar's meetings a click away.
  - **Sales pipeline:** won this quarter against the pace ($1.01M of $1.5M on 2 Dec), pipeline cover, win rate, deals gone quiet; money won day by day with the forecast; open deals by stage. How a stage counts is TBC with Levi (L2): won is "contract signed" on its close date; lost is Closed lost or Dissolved; On Hold counts nothing; Design Engagement and LOI are negotiation (80%); Proposal Submitted is proposal (50%); every other stage is early (20%), Handed Over to Client Relations too (the Companies page counts that one as won, PLAN-V29's L7).
  - **Overview:** each dashboard the person may see, by its headline KPI and answer line, the one to look at first first; Needs you today takes each one's top row.
  - **Buttons** open flows the site has; nothing sends on its own. "Draft a follow-up" and "Draft a nudge" are Assistant task cards (the Assistant has no client email draft); "Draft the pre-read", "Call now", "Move the date" (the deal on the Deals tab), "Open a deal" (in HubSpot), "Hand over to Ops" (a HubSpot task).
  - **T4-4's script:** `uv run engine dashboards check` prints last week's BD and Sales numbers and the copy's thin spots. Numbers only, never a name.
  - **Checks:** the backend's dashboards tests 135; fast 4,451 passed; contract gate 3 passed. The website 4,282 tests passed in 266 files on its lane; lint, types and `npx vite build` clean; the first visit's JavaScript 252.7 kB (gzip; the Dashboards load later, 18.7 kB). The dataviz validator passes in light and dark.
- 2 Dec 2026, **the second review** (review-agent, on `866ead3`: the Dashboards' backend): ready with notes, no blockers. Access, the cache, the counting, the hooks and the migration hold; T3-1's backend, T3-2 and T4-1 to T4-3's backends are met. Fixed after it (`plan-v30-join`): Viewers no longer get "Call now", "Open a deal" or "Move the date"; a quarter's first day gives Won no status (it read "Mostly" at $0); a won deal with no dates is counted in the notices and the check's thin spots; Just me's Sales notices count only the person's deals; the Overview shows its oldest module's time; people with no HubSpot user don't get "Open a deal" or "Set a reminder"; the server writes money as the site does ("A$900K"). And Core Signal's newest big move ends the Overview's "Needs you today", for what each person may see. Not changed (TBC): a lost deal with no close date and no stage day still isn't read, so the win rate can miss it; and "Hand over to Ops" stays for people with no HubSpot user, as its card asks them to pick a teammate.
- 2 Dec 2026, **Part 2's screens built, waiting for a look** (`d51699a`, `99efcec`, on `plan-v30-d`), by the frontend-agent.
  - **The run page:** "Where the leads came from" ends with "Core Signal 3" when it found any.
  - **The lead card:** a sign, "can pay" or the shrinking dampener from Core Signal says "Core Signal" as its source, with no link (Core Signal has no page for each company). Boosters, like "can pay", are listed under "In its favour" on the Signs tab. The Growth part adds Australia's headcount a year ago.
  - **Today:** a "Jump on this now" part, first after the tasks, only while there is a move, with the company, the move ("A new COO") and its source and day. My accounts shows moves with its existing badge.
  - **Admin:** the tracking's share sits under Money on the Settings page, and the two server switches read as off ("HubSpot companies may go to Core Signal: No. Levi's approval, still open."). Health's usage card says how much of its share the monthly tracking has used. On Schedules, the tracking job says it spends Core Signal credits, and switching it on or running it asks first (new, TBC).
  - **Checks:** website tests 4,046 passed in 259 files; lint, types and `npx vite build` clean; the design tests pass (269).
  - **For Al-khair (TBC):** the rules' own words for "can pay" ("Profitable, growing or recently raised money"); the ask before the tracking job starts; the feed's "Found by Core Signal: 6" arrives as a problem line, with the amber triangle, like the older "past the lead stage" counts (a plain info line would need a new event type).
- 2 Dec 2026, **the first review's notes on the Lead Finder, fixed** (`69528c8`, `2e0a1fe`, `81f4f0d`, `d7f9116`, `f60f7e6`, on `plan-v30-f`), by the backend-agent.
  - **Privacy:** the research sent a company's website to Core Signal when only its origin was checked, so a typed company HubSpot already had, or an unsure match, could go. Now the research, the trigger and the check script all ask the one rule (`core/coresignal/privacy.py`): a company that came from HubSpot, has a HubSpot id, or whose website is a HubSpot company's in our copy, goes only while `CORESIGNAL_HUBSPOT_OK` is on. Its saved numbers still show. An unsure match whose website isn't in our copy still goes (TBC with Al-khair).
  - **`rejudge`** uses only a snapshot read in the last 92 days (`REGROW_DAYS`, as My accounts; TBC with Levi, L5): an older one changes nothing. Reading a snapshot sends nothing, so it now works for a lead from HubSpot too.
  - The "another company" line is kept, and every sign from a read is dated the Melbourne day the card shows.
  - **Checks:** fast tests 4,727 passed; a full run 6,576 passed, 135 failed (125 need the memory model, 10 need `COMPANIES.xlsx`).
- 2 Dec 2026, **the lanes joined** on `plan-v30-join` (made from `plan-v30` at `629663c`), in this order: the growth screens (`plan-v30-d`), the Dashboards (`plan-v30-c`, which holds `plan-v30-b`), the trigger and signs (`plan-v30-e`), `plan-v30` again for the tracking (T2-3), the fixes (`plan-v30-f`), and the screens again with `plan-v30`'s last commits.
  - **Migrations:** one chain, 0035 → `0036_v30_growth` → `0037_v30_dashboards` → `0038_v30_tracking`. The two later ones had been written after 0036 on their own branches, so their `down_revision` moved at the join, and `SCHEMA-0037.md` and `SCHEMA-0038.md` were drawn again on the joined chain (`schema_map.py --check` passes). The migration tests now check for one head.
  - **Twice-built:** the check script's refusal of a HubSpot company's website had been built on two branches. `plan-v30`'s version stays (it also says Core Signal's credits around the free part); the other copy went, with its test for that copy.
  - **The contract** (`openapi.json`) and the website's types were made again after each merge, and every route and schema from each side is there: 156 addresses, 5 more than `master`'s 151 (the Dashboards' three, Core Signal's usage and its change alerts).
  - **An older test fixed** (`73bb5ae`): `test_the_run_options_have_everything_the_start_page_draws` said the run options have no `top_up`, but PLAN-V28 kept it on purpose, always off. It failed on `master` too.
  - **The docs** (M4): a push to `master` deploys since 1 Dec, now said in the run book, the engine guide and the `digitalocean`, `git-workflow` and `github` skills (they said it didn't). `.do/app.yaml` no longer says to leave the Core Signal key out, and the run book names `CORESIGNAL_TRIGGER_READS_PER_RUN`.
- 2 Dec 2026, **polish** (backend `bbfa1d6`, `e766c8f`, `254ac60`; website `3e12d40`, `251139a`, `0598c91`, `45345c3`, `21e24d7`, `750e9a6`, `6dd4bf1`), from the screen agents' notes.
  - A HubSpot company held back from Core Signal now reads as no numbers, with its reason in muted words ("The company is in HubSpot, so its numbers were not read. HubSpot companies go to Core Signal only after Levi's OK."), not as a failed read with a warning icon. The lead card gets `growth_state` for it.
  - The shrinking dampener's label is "Headcount down 10% or more in 12 months", and My accounts' Core Signal reasons say their source once ("A new COO.").
  - The Overview's big move has its own group, "Jump on this now", and a lead's name on a dashboard row opens its own page (an app path only).
  - The dashboards' test data uses the server's money words.
- 2 Dec 2026, **the final review** (review-agent, on `8c90717`: Part 2, the website and the joins): the code is ready, with no blocker. Its record notes were already done in the plan's ticks and Log above, and its Overview notes in the polish. Fixed after it:
  - A failed Core Signal read that may have been charged (a 5xx, a timeout or a lost connection) keeps its credits in the trigger and the office-role job ad reads; only a refusal gives them back (`ec8420d`).
  - A web page can't fake a sign only the code adds (`eb02ca1`). `coresignal.com` is blocked for Claude, in a new `code_only` list, and the backend won't start if a `code_only` site isn't blocked. The code's own Core Signal link keeps its kind (other news), so no score changes. Discovery and the research's search signs take only the signs a search may report, and the source check drops a sign Claude's instructions don't list, whatever its link.
  - An unsure HubSpot match (a maybe) is held back from Core Signal too while `CORESIGNAL_HUBSPOT_OK` is off, and the monthly tracking holds back a saved lead whose match is still a maybe (`c8b6ea1`, TBC with Al-khair). The card says "The company may be in HubSpot, so its numbers were not read."
  - On the website: the dashboards say AI drafts the pre-reads, Today's big move opens only a page of this app, and the lead card's growth state comes from the website's types (`8632ce4`, `9e98c64`, `6f4027e`, `d902da6`).
  - **Notes kept for later:**
    - A company that is always a maybe (the same name as a HubSpot company in another city, say) is never read by the research while the switch is off, even after someone clicks "It's new", because the research matches again from scratch. Only the monthly tracking then reads it. TBC with Al-khair.
    - A long-tenure or in-market sign from Claude (scoring already ignored both) now shows a "Removed" line on the card, as an unknown sign does.
    - The trigger can't tell a HubSpot company apart before reading it, so an early run pays 14 credits for each search hit already in HubSpot (1 of 10 in the Sydney test). Later runs skip it free, from its snapshot. Only Core Signal's own id goes out. For Levi's L1.
    - Change alert subscriptions are counted at 0 credits until L1 says what they cost.
    - Before the alerts go on: App Platform's own request logs may hold the full address with the secret. Check them, and change the secret if those logs are shared.
    - An alert's move at a lead with no earlier tracking move is saved with no HubSpot id and no project, so no screen shows it (it fails closed).
    - The run feed's "Found by Core Signal: 6" comes as a problem line, in the warning tone, like the older "past the lead stage" counts. A plain info line would need a new event type.
    - With the Overview tick alone, the whole-team view shows the newest big move at any HubSpot company, by design until Levi answers L3.
- 2 Dec 2026, **the last checks**, on `plan-v30`.
  - **Backend:** ruff and the format check clean, mypy clean; the fast tests pass in every commit's hook, and on the final branch (`c8b6ea1`): 4,814 passed, 45 skipped. The whole suite on the joined branch (`8c90717`): 6,648 passed, 88 skipped, 136 failed, and every failure is one this cloud computer can't run: 125 need the memory model (Hugging Face is blocked here; 4 of them fail inside a run whose research needs it), 10 need `COMPANIES.xlsx` (kept off GitHub), and 1 is the Companies speed test under this computer's load. One migration head (`0038_v30_tracking`); `schema_map.py --check` passes; the contract gate passes; the contract and the website's types are the same as a fresh run.
  - **Website:** lint and types clean; the website tests pass on the final branch (4,405 in 273 files); `npx vite build` passes; on the joined branch the first visit was 253 kB of JavaScript (gzip, 60 files) and 26 kB of CSS, and the Dashboards page adds about 40 kB when opened. The design tests pass.
  - **Not run here:** `npm run build` (its first step downloads a speech model from Hugging Face), the e2e fake backend (the same model), the memory-model and `COMPANIES.xlsx` tests, and every look in a browser on real data. These are M1's laptop checks.
- 2 Dec 2026, **what "merged properly to the main branch" meant here.** Al-khair's message asked for the work to be pushed to GitHub cleanly and merged into the main branch. Every lane is merged into `plan-v30`, which is pushed to GitHub (and the session's own branch is at the same commit). `master` was **not** moved or pushed: since 1 Dec a push to `master` deploys the live site, this plan says never to push it from the cloud, and its deploy waits for S1, A2 and L1. So the main-branch step is M1 (`merge v30`, at the laptop, with the checks the cloud can't run), then M2 (`deploy v30`, the push).
  - **At the laptop, in order:**
    1. S1's rest: the key in `engine/.env`, and a new key (this one was pasted in chat).
    2. M1's checks: the full backend suite with the memory model and `COMPANIES.xlsx`, `npm run build`, `uv run lead-finder rejudge` on the saved leads (free; the rules version changed with `coresignal.com` blocked, and no result should change, since the rules don't list Core Signal yet), and the e2e fake backend (`uv run python -m tests.e2e.serve`) for a look at each screen: the Growth part (Sample Scaling, Steady and Unread, and Sample Freight's page and call prep), Health's Core Signal row and usage card, Today's "Jump on this now", the Settings page's new groups, and the Dashboards (BD, Sales, Overview; with `--auth` for Just me).
    3. T1-4: `uv run lead-finder coresignal-check` (free), then with up to 5 websites of companies **not in HubSpot** and `--yes` (71 credits at most). Fix the guessed field names from its answers.
    4. T4-4: `uv run engine dashboards check`, against HubSpot's own reports for last week.
    5. T2-6, on Al-khair's word (about US$20 of Claude and 140 credits): list `core_signal` in `growth_sources` and `trigger_sources`, then one Sydney run.
    6. `merge v30`, then `deploy v30` after A2 and L1.
  - **Decisions waiting (TBC):** Levi's L1 (Core Signal's plan, and the alerts), L2 (every target and the stage weights), L3 (who gets which tick, and who sees the whole team), L4 (which companies are tracked) and L5 (the growth numbers, the new signs' strengths, the 15% jump and its 5-person minimum, 180 and 31 days, the 92-day snapshot age); PLAN-V29's L5 (`CORESIGNAL_HUBSPOT_OK`); Al-khair's A2 (the monthly credits, 10 trigger reads a run, the 50% tracking share) and A4 (keep deploy on push?), and whether a maybe stays held back from Core Signal, with the card's "may be" words. And the looks marked TBC in DESIGN.md: the Dashboards' glass and colours, "Look soon" in Ochre, the usage card on Health, the Growth line, the boosters under "In its favour", Today's moves, and the ask before the tracking job starts.
- 2 Dec 2026, **M1, and M2 in part**, on Al-khair's word ("merge it to the master or the main branch please"), after he read the entry above.
  - **The merge check** (in the cloud): Ready with notes.
    - **The plan:** Parts 1 to 4 are ticked, or built and waiting for a look. T1-4, T2-6 and T4-4 wait for the laptop, and Parts 5 and 6 wait for S2.
    - **The branches:** every lane is in `plan-v30`, and every worktree is clean. There are no new packages (the lock files match `master`'s), and nothing that must stay off GitHub.
    - **The joins:** one migration head, the route list test passes, and the contract and the website's types match a fresh run.
    - **The checks:** as in "the last checks" above. Not run here: `npm run build`, the bundle report, the full suite with the memory model and `COMPANIES.xlsx`, and the looks in a browser.
    - **Notes:** five merge commits made in the lanes have git's own message, with no plan step, and one (`8dbb7e6`) kept its conflict notes. They stay, because pushed history isn't rewritten.
  - **Why the push was safe before A2 and L1.** Nothing new turns on by itself, so the live app spends no Core Signal credits until someone turns it on:
    - Core Signal stays off until the rules list it (`growth_sources` and `trigger_sources` are empty).
    - The monthly tracking job is off, and so are the change alerts and `CORESIGNAL_HUBSPOT_OK`.
    - The three migrations only add tables and columns: 0036 (Core Signal's calls, snapshots and changes), 0037 (each person's saved choices) and 0038 (columns on the changes table, which is new and empty).
    - The Dashboards tab shows to Admins, and to Staff and Viewers only once a Platform admin ticks it (L3).
  - `master` moved from `ecb7675` to the commit that adds this entry, by fast-forward, and was pushed with `plan-v30`. A push to `master` deploys, and a deploy restarts the backend, so a run in progress at that moment is marked interrupted.
  - **Still to do at the laptop:** M2's deploy check (the deploy is active, and the migrations ran), then steps 1 to 5 of the list above, then M3. This entry replaces that list's step 6.
- 4 Dec 2026, **Core Signal on** (T2-6 in part), on Al-khair's word ("TURN IT ON": his key is enough, and Levi's OK isn't needed), before L1 and A2.
  - `criteria.yaml` lists `core_signal` in `size.growth_sources` and `trigger_sources`. The research reads a company's growth numbers (14 credits, once a month), and each discovery run reads up to 10 companies for the trigger (140 credits). The month's budget stays at its default, 2,000 credits (`CORESIGNAL_MONTHLY_CREDITS`, TBC, A2).
  - Still off, each with its own switch: the monthly tracking (Admin, Schedules), the change alerts, and `CORESIGNAL_HUBSPOT_OK` (no company in our HubSpot copy goes to Core Signal).
  - Not run first: the free check (T1-4), because the laptop's `engine/.env` has no key. So Core Signal's real answers are untested until the first runs. Every card now lists the shrinking dampener, "not checked" when Core Signal has no numbers.
  - Tests: the ones that read the shipped rules as "off" now build that state (`rules_without_coresignal`), and `rules_with_coresignal` lists the research only. 538 Core Signal and research tests ran with the database (5 failed on the old "off" and were fixed after). The full suite was stopped on Al-khair's word, so the commit hook's fast tests are the last check. The Rules page's label drops "off" (its 13 website tests pass).
  - Made on `coresignal-on` in `../contour-coresignal`. `master` moved by fast-forward and was pushed, which deploys.
