# Better leads, Research and Deals: plan, version 29

This plan builds four things from Levi's 23 Nov meeting. The Lead Finder finds more leads the team would call. A new Research tab keeps one report per company. My accounts picks, each month, the 50 or so of an owner's HubSpot companies worth a call. And a new Deals tab gives each active deal a rating, its gaps and a next step, which also fill Today. One Claude Code session on the web builds it from top to bottom, on `plan-v29`. It needs no keys: every test uses fakes. Paid checks, real-data checks, merging and deploying wait for Al-khair at the laptop.

**TBC** means to be confirmed.

- **Status:** drafted on 30 Nov 2026 from Al-khair's chat (26 to 30 Nov) and Levi's 23 Nov meeting, and checked against the code on `master` (`eded4f04`) the same day. Pushed to GitHub on Al-khair's word, so a cloud session can start it. Built in the cloud on 30 Nov and 1 Dec 2026 (`implement v29`), on `plan-v29`: every step that doesn't need Al-khair is done. On GitHub since 1 Dec 2026, as `plan-v29`. Joined into `master` on 1 Dec 2026, in the cloud on Al-khair's word, and not deployed.
- **Built by:** one Claude Code session on the web (claude.ai/code), for Al-khair Pama. **Signed off by:** Al-khair, for the code and every screen. Levi confirms what is marked **TBC with Levi**.
- **Last updated:** 1 Dec 2026.
- **Progress:** started 30 Nov 2026. Before the build: 1 of 1. Parts 1 to 5: 18 of 27 (T1-2, T1-3, T1-6, T2-1 to T2-4, T3-1, T3-2, T3-4, T3-5, T4-1, T4-4, T5-1 to T5-4, T5-6). Built and waiting (9): T1-1 (A6); T1-4, T3-3, T4-2 and T5-5 (a look); T1-5, T3-6, T4-3 and T5-7 (the laptop's free or paid checks). M1 to M4: 1 of 4 (M1, in the cloud; its three laptop checks wait until before M2).
- **Sources:**
  - Levi's weekly meeting with Al-khair on 23 Nov 2026, and the 18 Nov meeting (Gemini's notes and transcripts, kept off GitHub in `minutes of meeting/`);
  - Al-khair's chat of 26 to 30 Nov (see "Decided in chat");
  - [PROJECTS.md](../PROJECTS.md), part 3 (Deal review: its checks and output);
  - the code on `master` (`eded4f04`), read on 30 Nov (see "What exists already");
  - Claude Code's docs on cloud sessions and environments (code.claude.com), read on 30 Nov;
  - Core Signal's own API docs and pricing page (docs.coresignal.com and coresignal.com), read on 30 Nov for T2-3 (see the Log). The first draft took its prices from third-party listings.
- **Comes after:** [PLAN-V28](PLAN-V28.md) (live voice), joined `master` and pushed on 26 Nov, not deployed. Its open steps stay with it, and so do PLAN-V27's, including T5-2 (the paid deep research test).

## What it does

**Better leads (Parts 1 and 2).** The goal is more callable leads per run: leads a rep would really call.
- **Out:** companies past the lead stage (a lease signed, a move announced, a fitout under way), and competitors (fitout, interior design and architecture firms).
- **Growth first:** a lead needs a growth sign to rank high. Lease and office news only add to it.
- **More:** an automatic run's first look at a city goes back 6 months, then 30 days. Searches per target industry, with the roles each hires when it grows. Core Signal's headcount history and job ads, off until Levi agrees to its cost.
- **Measured:** "Would call" and "Wouldn't call" on every lead.

**Research (Part 3).** A tab of its own. Search any company and get a report with sources. Each company keeps one current report. The company page, call prep, the lead card, Deals and the Assistant all open it.

**My accounts (Part 4).** Once a month, from each owner's HubSpot companies (about 500), the 50 or so worth a call, each with its reason. "Jump on this now" marks a big change. They show in Companies, Research and Today.

**Deals (Part 5).** A tab of its own. Pick an owner and see their active deals. Each deal gets a rating (green, amber or red), its flags, what's missing, who hasn't been contacted, a next step and a suggested email. A missing deal field can be filled from call notes, after a yes. Today lists the week's suggested deal tasks.

## Why

Levi on 23 Nov, looking at a run's leads (company names left out):
- "There are some really good leads in there, but the majority are still not ones that we would be talking to."
- **Too late:** the top lead was about to move into its new head office, and its fitout was "likely already built or nearly done". Another had "just signed a new lease … plans to move in early 27. So, that's no." His rule: "we want publications about major growth but not where it's yet translated to physical office changes."
- **Upside-down scores:** "the lower scored ones … scoring in the 60s are better value than the ones … at 92, 87". Those scored high "because it's found that they're actually moving".
- **A competitor:** a company buying an architecture firm, "basically a competitor of us".
- **Trigger first:** look "for the trigger first, then cross referencing with lease data", not "lifting the Property Daily leads as the reason to connect".
- **More:** "triggers over the last six months to start with … then going forward it's anything that's happened in the last four weeks". And "our top five industries … make sure it picks up every trigger in those industries", like the roles a company hires when its pipeline grows.
- **Growth data:** Signal Hire has no headcount history. Al-khair suggested Core Signal's company, employee and jobs APIs.
- **The owner's list:** "about 500 companies … filter out of those 500 which ones have had changes … narrows it down to say 50 companies that you need to get on to that month".
- **Deals:** "customise to the owner … all the deals that I'm currently the owner … deals being active projects separate to companies … the thing you should be doing on this deal this week … these bits of information are missing … where possible, it might autofill them … the CFO hasn't been contacted for 3 months. I would suggest you send them an email". And merge it with Today, "prefilled with suggested things that should happen to the deals on that day or that week".

And from the code:
- **The rules reward the wrong thing.** A signed lease or an announced move scores as `lease_ending`, the strongest sign: 25 points, plus 9 for "office constrained", so 34 of Change's 50. Discovery even searches for "office lease signed" and "tenant relocating". A Property Daily "future office" becomes the same sign. Growth (`fast_growth`) earns 18.
- **Research has no home.** Each research adds a Lead Finder lead row, seen only with the Lead Finder tick. Call prep researches on its own.
- **Deal data is thin.** Our copy has each deal's stage, amount, close date, owner, last contact and next step. It has no time in stage and no contacts on the deal, and nothing writes to deals.

## Go signals

| Say | Where | What it does |
|---|---|---|
| `implement v29` | a cloud session | S0, then Parts 1 to 5 in order, from the first step that isn't ticked |
| `merge v29` | the laptop | the checks the cloud can't run, the `merge-check` skill, then `master` moves to `plan-v29` |
| `deploy v29` | the laptop | pushes `master`, deploys and checks live (M2 and M3) |

- Saying `implement v29` is Al-khair's word for S0, and for pushing `plan-v29` to GitHub after each step. Never `master`.
- Paid steps, real-data checks and HubSpot writes wait for his own words, at the laptop.
- Each screen waits for his look. The session marks it "built, waiting for a look" and carries on.
- The choices below stand unless he changes them before that step starts.

## Decided in chat (26 to 30 Nov)

1. The Lead Finder needs both volume and quality: more callable leads per run, not more rows. The number of new leads a run finds never goes down (PLAN-V27's rule 7).
2. Research gets its own tab, named Research.
3. Each company has one saved report, opened from everywhere.
4. Deals gets its own tab, named Deals. Levi's deal follow-up also fills Today.
5. The menu: Home, Companies, Research, Deals, Assistant, Lead Finder (**TBC with Levi**).
6. One plan, built top to bottom by one Claude Code session on the web.

## Words used here

- **Callable lead:** a lead someone marked "Would call".
- **Past the lead stage:** the company has already picked its next office: a lease signed, a space committed, a new office announced, or a design or fitout under way. Levi: "probably beyond a lead".
- **Growth sign:** hiring, headcount growth, a merger or takeover, a big new contract, new to Australia, a capital raise, or growth in a hot industry.
- **Report:** one company's saved research: facts with source links, signs, score, Why now and the findings.
- **My accounts:** the HubSpot companies a person owns.
- **Active deal:** a deal in a stage HubSpot doesn't mark closed.
- **Cloud session:** Claude Code on the web. A fresh Ubuntu computer that copies the repo from GitHub. It has no keys and none of the laptop's data.

## What exists already (so nothing is built twice)

Read on 30 Nov 2026 on `master` (`eded4f04`). Backend paths are from `engine/backend/`, website paths (marked F) from `engine/frontend/src/`.

**The Lead Finder** (`apps/lead_finder/`)
- **Signs and points.** Signs are in `rules/criteria.yaml:249-311`. The best sign earns `strongest_sign` points (very_high 25, high 18, medium 10, low 4). Other signs earn 8 each, at most 2 (`criteria.yaml:411-415`). `office_constrained: 9` comes with any `lease_ending` sign. The parts are fit 30, change 50 and access 20. Tiers: A from 75, B from 55, C from 40 (`criteria.yaml:427`). The code is in `scoring.py` (`_triggers` 1102, `_by_tier` 1191, `_score_parts` 1295). The rules' own checks: each part adds up, and a weaker strength never earns more (`rules.py:538-582`).
- **A decided move isn't caught.** The "too late" rules only look back: `just_moved_months: 12` and the `recent_fitout` dampener (`scoring.py:760-842, 997-1099`). A future move only writes Why now (`expected_move`, `fields.py:225`; `why.py:335-361`). `prompts/discover.md:16` asks Claude to skip a company that has already moved, with no code check.
- **Property Daily.** A "future office" becomes a `move` record (`core/sources/property_daily/parse.py:562-579`), then a confirmed `lease_ending` sign (`property.py:491-542`). The parser drops each report's category, though Property Daily has "SC space commitment", "REL relocation planning", "DT design tender", "DD design and documentation" and "FT fit-out tenders" (`tools/propertydaily.md:55`; `parse.py:536, 646-657, 695`). The feeds still find companies while `tool_feeds_find_companies` is on (`core/config.py:502-506`). PLAN-V27 T2-1 decides that, not this plan.
- **Exclusions.** They're in `criteria.yaml:144-182` (government, not-for-profit, law firm, big bank, office incidental, tender only) and apply after research (`scoring.py:347-403`). Their kinds are fixed (`rules.py:209`). There is no competitor group. A design or architecture firm may even earn the "Other corporate professional services" priority points (`criteria.yaml:135-142, 407`). `competitor_tie` is a dampener for a lead tied to a competitor, not an exclusion.
- **Look-back.** `SinceDays = Literal[7, 14, 30, 90, 180]`, with a default of 90 for a run a person starts (`params.py:39-41`). Automatic runs use 30 (`jobs.LOOK_BACK_DAYS`, `round.AUTOMATIC_LOOK_BACK`). There is no "first run" logic.
- **Searches.** `rules/queries.yaml` has discovery lists per sign, `source_groups` and `sweeps` (with `{sector}` and `{terms}`). `hot_industry_growth` lists industries ("add a line here, no code change", lines 78-83). There are no per-industry hiring roles and no `{industry}` or `{roles}` placeholder. Searches are built in `steps/plan.py:96-208` and `discover.py:153-202`.
- **The target.** `target_companies` (default 50) is capped by `run_max_companies` (20), so the real target is 20. It counts `len(chosen)` before research (`steps/graph.py:497-534`). A company dropped after research still used a place.
- **Feedback.** Reject has reasons (`too_small`, `wrong_industry`, `already_talking`, `bad_timing`, `not_a_real_sign`, `other`; `tables.py:37-44`). `leads.useful` is a thumbs up or down, shown as "Useful" and "Not useful" on the card (`tables.py:223`; F `apps/lead-finder/lead/card/actions.tsx:169-197`). Nothing adds them up.
- **Free checks.** `lead-finder rejudge` judges saved leads again; it can't show new facts that old cards lack. PLAN-V27's replay check is a test on 52 made-up companies (`tests/lead_finder/test_quiet.py:225-276`). `lead-finder forms` checks the answer forms. The paid `lead-finder testset --yes` runs 10 companies, and each must stay inside its `tier_range`.
- **Signal Hire is the template for a paid source:** `core/signalhire/client.py` (a Protocol, timeouts, no retry on a timeout, typed errors, and `get_signalhire()` is None without a key), the month's saved copy in `lead_finder.signalhire_details`, the `CreditMeter`, and the source lists in `rules.py` and `sourcing.py`. Core Signal isn't in the repo.

**Research**
- `research_company(...)` (`research.py:520-597`) returns a `LeadCard` and saves a new `lead_finder.leads` row each time. "Newest per company" is worked out when read (`company_leads.py:49-85, 173-202`). Notes go to `core.memory`.
- A run of one company: `runs.start("lead_finder", "company", {companies, from_assistant})` through the run manager (`apps/companies/assistant_research.py:540-576`). Its events are `finding` and `company_done` (`core/runs/schemas.py:340-376`).
- The hook is `core/company_leads.py` (`CompanyLeads`, and `CompanyResearch` with `mode`, `params` and `recent`). Companies never imports the Lead Finder. Hooks are filtered to the projects a person may use (`apps/companies/deps.py:11-21`).
- `assistant_research_style` (standard or deep) and `model_deep` are in `core/config.py:507-512`. Only the Platform admin changes settings.
- The lead card already has a tab called "Research" (F `apps/lead-finder/lead/lead-card-view.tsx:40`).

**Companies, call prep and Today** (`apps/companies/`)
- Call prep's facts pack is built in `facts.py:190-271`, with the stage facts always last. `leads_used` hides a prep from people without the Lead Finder tick (`api_preps.py:236-242`).
- Today (`today.py`, `GET /companies/assistant/today`) has five parts: tasks, meetings, pre-reads, calls and deals. "Deals that need a nudge" are my open deals whose close date has passed, or with no contact for `today_quiet_days` (14) (`store.py:688-746`). HubSpot tasks are read live, not copied.
- The 5-second hold with Undo is in the website only (F `lib/hold.ts`, `apps/assistant/card/hold.tsx`).
- **Ticks:** eight, fixed in core (`core/auth/features.py:24-95`, `core/api/access.py:37-43`) and mirrored in F `auth/can.ts`. A project can't add its own, and a new backend project with no ticks is closed to everyone but Admins.
- **The website:** `MODULES` and `PLANNED` are in F `modules.ts`. A one-page module shows as a plain link, in `MODULES` order (F `shell/app-sidebar.tsx:257-306`). Module tones are only `lead` and `companies` (F `shell/tone.ts:7`). `router.tsx:78-80` passes `app.id` where `app.app` is meant.

**HubSpot deals** (`core/hubspot/models.py:145-177`)
- **Copied:** name, stage and pipeline (as labels), amount, close date, owner, created date, last contacted, next step, and the one primary company. HubSpot has 8,943 deals (`HUBSPOT.md:367`).
- **Not copied:**
  - time in stage (`hs_v2_date_entered_current_stage`), the deal's last activity (`notes_last_updated`), next activity date (`notes_next_activity_date`), number of contacts (`num_associated_contacts`), and HubSpot's closed flag per stage;
  - the custom fields, such as `have_you_tagged_the_decision_maker_`, `is_there_a_strong_incumbent_`, `have_you_added_2_relevant_contacts_to_the_deal_`, `have_you_talked_to_a_second_client_contact_`, `last_connected_call`, `deal_overview` and `risks___challenges`;
  - deal-to-contact links.
- There is no index on `owner_id`. A new deal field needs four changes: `fields.yaml:128-138`, `DealColumn` in `mapping.py:80-91`, `DealRow` and the model, plus a migration.
- **"Open" is worked out two ways** in code, and both differ from HubSpot's own closed flags (`apps/companies/deals.py:17-31`; `core/hubspot/matching.py:455-462`).
- **Contacts and calls are probably empty.** The key lacked `crm.objects.contacts.read` on 15 Nov, and the laptop's copy had no contacts on 25 Nov. Contacts are copied with job titles (`models.py:315-344`). Calls are copied with notes, the company and one contact, and no deal (`models.py:347-371`).
- **Writes:** nothing writes to deals. `crm.objects.deals.write` isn't asked for anywhere (its probe answered 403 on 15 Nov). Call notes write calls, tasks and company fields (`note_batch.py:332-419`; `core/hubspot/activities.py`). The HubSpot client can update any object (`client.py:1002-1008`).
- **Owners:** `core.users.hubspot_owner_id` links a person to an owner (PLAN-V23). `GET /companies/team` lists owners.
- **Pipelines** (labels, from HubSpot on 3 Nov):
  - Sales Pipeline (16 stages): Unqualified Information Deal, Verified Information Deal, Contour Validated Deal, Qualified Deal, Strategy Proposal Request, Early Strategy Engagement, Handed Over to Client Relations, Proposal Submitted - <50%, Proposal Submitted - 50%, Proposal Submitted - 70%, Design Engagement, LOI, Ordered - Contract Signed (closed), Closed lost (closed), Dissolved (closed), On Hold.
  - Leads (1 stage): Lead.
  - Whales Pipeline (10 stages): Unqualified Deal, Validated Whale, Qualified Deal - Pre Hand Over, Handover/Active Pitching, Proposal Submitted <50%, 50% and 70%, Design Engagement, Contract Signed - transfer to main pipeline (closed), Closed lost (closed).

**Tests**
- New tables join `TEST_TABLES` and the other lists the `db-migration` skill names.
- A new answer form needs its own branch in the fake Claude (`tests/lead_finder/samples.py:515-532`).
- The e2e fake backend seeds its data by hand (`tests/e2e/serve.py`: a seed function, then its tables in `WIPED_TABLES`).
- Every route needs an access guard, and every write a write guard (`tests/core/test_v19_access_passwords.py:73-95`). New routes join `tests/core/test_contract_routes.py`.
- The newest migration is `0030_v28_live_voice`, so the next is `0031`.

## Choices made for you

**Every part**
1. **Where the code goes.** Research (with My accounts) and Deals are tabs of their own on the website (F `apps/research/`, F `apps/deals/`), each with its own routes, tables and tick. Their backend lives inside the Companies project, in folders of their own (`apps/companies/research/`, `apps/companies/accounts/`, `apps/companies/deals/`), beside Today, call prep, the owners and the HubSpot writer they use. That's how the Assistant tab works today. A new backend project would need new ticks fixed in core, and new hooks to reach Companies' data. (In chat on 26 Nov, a separate `apps/research` was suggested. The code showed this way is simpler and safer.)
2. **Two new ticks:** `companies.research` (Research and My accounts) and `companies.deals` (Deals). Admins get both. Staff and Viewers get neither until a Platform admin ticks them (**TBC with Levi**). A Viewer may read, but never start a research or update HubSpot.
3. **Costs.** Every Claude request goes through the caps, the daily limit and the lanes. The new switches and limits are Admin settings, off or low by default, and only the Platform admin changes them. Their numbers wait for Al-khair's OK (A2) before M2.
4. **Names.** Made-up names only, in code, tests, this plan and commits.

**Part 1: better leads (quality)**

5. **Past the lead stage is a fact the research finds.** `expected_move` (`fields.py:225`) gets a stage: `none`, `thinking`, `in_market` (looking for space), `committed` (a lease signed or space committed), `under_way` (design or fitout started), `moved` or `unknown`. Each stage comes with its date and source link. The prompts explain each stage, with made-up examples.
6. **What each stage does.**
   - `committed` or `under_way` makes the lead a Drop, with a reason like "Past the lead stage: signed a lease at a new address in March 2026", and its source.
   - `in_market` is a supporting sign (medium), never a main one.
   - `moved` keeps today's rules: Watch for 12 months, then the fitout dampener.
   - A rule setting chooses Drop or Watch: `past_stage: drop` (**TBC with Levi**, L1).
7. **Catch it before research where possible,** so it costs nothing and takes no place in the target.
   - Discovery's answer form says, for each company, whether its only news is a signed lease or a move (`office_news_only`). Choose leaves those out, and the run's feed counts them.
   - The searches that look for signed leases and relocations (`queries.yaml:61, 197, 198, 200`) are reworded. They look for companies thinking about space (outgrowing it, reviewing options, a lease ending, hiring), not ones that have signed.
   - The Property Daily parser keeps each report's category. SC (space commitment), DT, DD and FT (design and fitout) mark the company past the lead stage. REL (relocation planning) marks it `in_market`. A "future office" record means `committed`, no longer a `lease_ending` sign.
   - A company that research still drops is counted on the run, like "Left out after research: 2, past the lead stage". T1-5 uses that count to see whether more is needed.
8. **Competitors out.** A new exclusion group in `criteria.yaml`, kind `industry`: "Fitout, interior design, workplace design, architecture and commercial builders" (**TBC with Levi**, L2). These firms leave the "Other corporate professional services" priority group. Discovery's prompt skips them too. Levi's example, a company buying an architecture firm, is caught because the buyer is itself in the group.
9. **Growth first.**
   - A lead needs at least one growth sign to be A or B. With only office signs (lease ending, long tenure, in the market), it is C at most, which is Watch.
   - `lease_ending` becomes "Lease ending in 1 to 3 years, no new office chosen", and moves down to medium.
   - `fast_growth` and `merger_or_takeover` move up to very_high, and `hot_industry_growth` up to high.
   - `office_constrained` needs a growth sign too.
   - These are **TBC with Levi** (L3). The `rule-change` skill sets the exact points within the rules' own checks.
10. **Would call and Wouldn't call.**
    - The card's "Useful" and "Not useful" become "Would call" and "Wouldn't call". They use the same `leads.useful` column, and show on each Results row too.
    - "Wouldn't call" asks for one reason: the reject reasons, plus "Past the lead stage" and "A competitor". The reason goes in a new column, `useful_reason`.
    - Results and each run show counts, like "Would call 12 · Wouldn't call 5 · Not marked 13", and the reasons.
    - These marks are this plan's measure, and the next rule change's.

**Part 2: more leads (volume)**

11. **6 months first, then 30 days.** An automatic run looks back 180 days in a city that has had no finished automatic run in the last 60 days (TBC). After that it looks back 30 days, which is Levi's "four weeks". The Start page keeps its choices: 7, 30, 90 and 180 days, with 90 as the default. A 6-month run finds more, and its caps still hold: US$20 and 20 companies a run, and the round's US$150.
12. **Industry searches.**
    - A new list in `queries.yaml` holds Levi's top 5 industries (**TBC with Levi**, L4). Each has 3 to 6 roles it hires when it grows.
    - The starting list is `hot_industry_growth`'s energy transition, defence and critical minerals, plus two from the priority sectors.
    - New placeholders `{industry}` and `{roles}` build searches like "{city} {industry} company hiring {roles} {year}".
    - The Start page gets an optional "Industries" choice. Automatic runs use all 5. A run's search cap still holds.
13. **Open roles from public pages.** The growth searches ask how many open roles a company advertises, from its careers page or public job boards, with the link and date. Only what web search returns counts, as the "read, don't scrape" rule says.
14. **Core Signal: built, but off.**
    - A client in `core/coresignal/`, shaped like Signal Hire's. It reads a company's headcount now and 12 months ago, and its open jobs.
    - It stays off until `CORESIGNAL_API_KEY` is set and `core_signal` is in a new `size.growth_sources` list.
    - It adds two facts, `headcount_change_12m` and `open_jobs`. The code adds `fast_growth` when headcount grew 20% or more in 12 months, or there are 10 or more open jobs (**TBC with Levi**).
    - A month's saved copy goes in `lead_finder.coresignal_details`, and a credit cap per run applies (20, TBC).
    - The session reads Core Signal's public API docs first, and writes the endpoints, fields and credits in the Log.
    - Third-party listings put historical headcount on a premium plan (about US$1,200 to 1,500 a month, not confirmed). So its cost goes to Levi before any key (L5).
15. **The real target stays 20** (`run_max_companies`). Raising it is Al-khair's call on spending (A2), not part of this build.

**Part 3: Research**

16. **The report store** is `companies.research_reports`, one row per research.
    - The newest finished report for a company is its current report.
    - A company's key is its HubSpot id when known, else its website's domain, else its name and city.
    - A row holds the facts with source links, the signs, tier and score, Why now, the findings, the style (standard or deep), the cost, the run, who started it and when.
    - A report is filled when its run ends, even if nobody has the page open.
17. **The engine stays in the Lead Finder,** reached through the core hook as today.
    - `CompanyResearch` gains `report(session, lead_id)`, which turns a lead card into a report shape defined in core.
    - The Research code uses the hook without the per-person filter, because the engine runs for people without the Lead Finder tick. The `companies.research` tick gates it instead.
    - A research started here or in the Assistant is the same run of one company: the People lane, at most 2 places, findings as they arrive, and the caps and daily limit.
    - It uses the same `assistant_research_style` setting, shown on screen as "Research style".
    - A person who starts a research on a HubSpot company sends its name to Claude, as PLAN-V27's Assistant research does, because they asked for it. The monthly scan and the deal reviews follow the names switch (L6).
18. **The tab** is one page, `/research`, with two views.
    - **Reports:** every report (mine, my team's or all), searchable by company, newest first.
    - **My accounts:** Part 4.
    - At the top, a box: "Research a company" (a name, plus a city or website if known). It shows what we already know at once, for free. Then it asks "Research Northwind? About US$0.40.", its only question, because it spends money. Then each finding shows as it arrives, then the report at `/research/<id>`.
19. **Fresh for 30 days.** A report younger than `research_reuse_days` (30, TBC) opens at once, with "Research again". Older reports stay in the company's history.
20. **Links:**
    - The company page (`company-view.tsx`) and the call prep panel show "Research: 3 days ago · Open", or "Research this company".
    - Call prep adds a fresh report's facts (R1, R2 …) just before the stage facts, under the same rules: no emails or phones, and names as today. It marks the prep `report_used`, so people without the Research tick don't get it.
    - The Assistant's "Research Northwind" opens a fresh report (`open_report`). A research it starts lands in the Research tab.
    - The lead card's "Research" tab becomes "Findings", with a link to the report.
21. **Findings for people without the Lead Finder tick** come through a Research route that relays the run's `finding` and `company_done` events. The run's own feed checks Lead Finder access.
22. **Deep or standard.** Standard, until PLAN-V27's T5-2 and T5-3 decide.

**Part 4: My accounts**

23. **A monthly job,** `companies.account_scan`, off by default because each scan costs money. It runs on the first Monday of the month at 7:00 am Melbourne (TBC). It covers each person with a Contour account and a HubSpot user (PLAN-V23), and their HubSpot companies.
24. **A free pass first,** from our copy only: Property Daily's lease end in 1 to 3 years, saved headcount growth (Signal Hire or Core Signal), a fresh report's signs, and how long since the last activity. It ranks every company and costs nothing.
25. **A news pass** for the free pass's top 150 (TBC).
    - Each company gets one short Claude request, with at most 2 web searches. It looks for the last 30 days' growth signs, new top leaders, mergers and office news, each with its link.
    - It sends HubSpot company names to Claude, so it runs only while `HUBSPOT_NAMES_TO_CLAUDE_OK` is on (**TBC with Levi**, L6).
    - Until then the scan does the free pass only, and says so.
26. **The pick:** the top 50 for each owner (`account_picks_per_owner`, TBC), each with its reasons and links. "Jump on this now" marks a strong growth sign or a new top leader in the last 14 days (TBC), at the top with a badge.
27. **Where it shows:** a "Worth a call" filter on Companies, the My accounts view in Research, and a "Worth a call this month" part on Today (your top 5).
28. **Cost:** about US$0.05 a news check (TBC), so about US$7.50 an owner a month for 150 companies. A month cap, `account_scan_cap_usd`, applies (A2). T4-3 measures it.

**Part 5: Deals**

29. **More deal data from HubSpot.**
    - The sync also reads time in stage, the deal's last activity and next activity date, the number of contacts, and HubSpot's closed flag for each stage.
    - It also reads the custom fields the checks use: decision maker tagged, strong incumbent, 2 contacts added, second contact talked to, deal overview, risks and challenges, and last connected call. The final list is TBC with Levi.
    - Deal-to-contact links are stored once the contacts scope is on.
    - An index on `owner_id`.
30. **Active** means HubSpot doesn't mark the stage closed, and the Deals tab uses only that. The Companies page and the matcher keep their own rules in this plan (L7 asks Levi which stages count as won).
31. **The checks** are free, pure code, in `apps/companies/deals/rules.yaml`. Each number is **TBC with Levi** (L8).
    - No contact for `today_quiet_days` (14, the same setting Today uses).
    - In one stage for 45 days or more.
    - One contact or none.
    - No decision maker tagged.
    - No next step: it's empty, and there's no next activity date.
    - The close date has passed.
    - A strong incumbent or a competitor is named.
    - A contact with a senior title not contacted for 90 days (once contacts are copied).
    - **Rating:** red with 2 or more, amber with 1, green with none (TBC).
32. **What's missing.** Each stage's must-have fields and 3 good next steps go in `apps/companies/deals/playbook.yaml`. The first version is a draft from the stage labels in "What exists already", marked **TBC with Levi**. He will send best-practice scenarios (L9).
33. **The review** happens when a deal is opened. It's paid, and small.
    - One Claude request on `model_prep`, with the deal's facts: its fields and flags, and the last 10 call notes with emails and phones removed. Names are hidden while `HUBSPOT_NAMES_TO_CLAUDE_OK` is off, as call prep does. It also gets the company's current report if fresh, and the stage's playbook.
    - It writes "This week: …", up to 3 next steps, what's missing, the fields it can fill from call notes (each with its source call), and one suggested email (a subject and 3 to 5 lines).
    - Every line cites a fact id, or it's dropped.
    - It's saved for 7 days (`deal_review_reuse_days`), with "Review again". About US$0.02 a deal (TBC).
    - `deal_review_enabled` is off by default, and a day cap applies, `deal_review_cap_usd` (A2).
34. **Filling fields.**
    - Each suggested fill shows the field, the new value and its source call.
    - "Update HubSpot" previews first, then the 5-second hold with Undo, then the core writer: empty fields only, written once and logged.
    - It needs `crm.objects.deals.write` on the key (A4), and `HUBSPOT_WRITE_ENABLED`. Until then the card says "Updating deals isn't on yet. Ask your Platform admin.", and offers Copy.
    - Changing a filled field, or a stage, isn't in this plan.
35. **The email** shows as text with Copy, and "Make it a task" (a HubSpot task through today's task route). Contour sends no email itself.
36. **The tab.**
    - An owner picker: Me, a teammate (from `GET /companies/team`) or everyone, with Me first.
    - The list: red first, then amber, then green. Each row shows the deal, company, stage, days in stage, amount, close date, last contact, rating and top flag.
    - A deal page with "Next deal" (and J and K).
    - Who may see which deals: everyone's (**TBC with Levi**, L10).
37. **Today.** The Deals part keeps "Deals that need a nudge". It adds each deal's top check and one suggested action, like "Call the CFO: not contacted for 3 months", with "Make it a task", "Open deal" and "Not now" (which hides it for 7 days). Up to 10, red first.
38. **Voice.** "What's next on the Northwind deal?" opens the deal. It's a new command action, `open_deal`, and typing works too.

## Words on screen

- "Past the lead stage: signed a lease at a new address (March 2026)."
- "A competitor: interior design."
- "Would call" · "Wouldn't call" · "Why not?"
- "Research a company" · "Research Northwind? About US$0.40." · "Research: 3 days ago · Open"
- "Worth a call this month" · "Jump on this now"
- "This week on this deal: …" · "Missing: …" · "Not contacted for 3 months: the CFO" · "Update HubSpot" · "Make it a task" · "Next deal"

The final words follow `engine/DESIGN.md` and PLAN-V15's words for errors.

## What it costs

- **To build:** time only. Every test uses fakes.
- **To check at the laptop** (paid, on Al-khair's word), about US$26 at most:
  - the test set, about US$4;
  - one Melbourne run, at most US$20 (its cap);
  - one research, about US$0.40;
  - the account scan on 20 companies, about US$1;
  - 10 deal reviews, about US$0.20.
- **To run** (TBC until measured): a research about US$0.40 a company; the account scan about US$7.50 an owner a month; a deal review about US$0.02. Core Signal is a monthly plan, from US$49 for 2,500 credits. Reading a company costs 14 credits, so that plan covers about 178 companies a month (TBC, L5).
- **New packages:** none expected. A new one needs Al-khair's OK.

## Who builds it

One cloud session builds every step, in order. It hands each step to the right agent in `.claude/agents/`, and keeps the plan, the ticks and the commits itself.

| Work | Agent | Skills |
|---|---|---|
| Rules, prompts, scoring and searches (T1-1 to T1-3, T2-1, T2-2) | `rules-agent` | `rule-change` |
| Backend: routes, tables, the sync, Core Signal, the scan, Deals | `backend-agent` | `api-change`, `db-migration` |
| Screens | `frontend-agent` | `ui-build`, `design-review` |
| Each part's check | `review-agent` | `flow-trace`, `security-check` |

**Migrations, in order** (each takes the next free number; `master`'s newest is `0030_v28_live_voice`): `0031_v29_lead_marks` (T1-4), `0032_v29_coresignal` (T2-3), `0033_v29_research` (T3-1), `0034_v29_account_picks` (T4-1) and `0035_v29_deals` (T5-1).

## How to work this plan (in a cloud session)

**Starting**
- Al-khair starts a session at claude.ai/code on `hizWindy/contour`, branch `master`, and says `implement v29`. A later session says the same line, and carries on from the first step that isn't ticked.
- Read `AGENTS.md`, `engine/AGENTS.md`, this section, "Decided in chat" and "Choices made for you". Then read the step's own files.

**The branch**
- If `origin/plan-v29` exists: `git fetch origin`, `git switch plan-v29`, then `git pull`. If not: `git switch -c plan-v29 origin/master`.
- Push after every finished step: `git push -u origin plan-v29` the first time, then `git push`. If the session can't push that name, work on its own branch and write the name in the Log.
- Never push `master`, never force-push, never delete a branch, and never open or merge a pull request. (`gh pr` doesn't work in the cloud anyway.)

**The computer.** A fresh Ubuntu 24.04 with about 4 CPUs and 16 GB. It can be paused and rebuilt, which stops any running command.
- **Each new computer:** `uv sync --frozen` in `engine/backend`, `npm ci` in `engine/frontend`, and `uv run pre-commit install` in `engine/backend` (a fresh copy has no hook).
- **The database,** for the integration tests:
  - Write `engine/.env` with the `POSTGRES_*` lines only. Git ignores it. Never put a key in it.
  - First try Docker, as on the laptop: `docker compose up -d` in `engine/` (PostgreSQL 18 with pgvector).
  - If Docker won't start, use the computer's PostgreSQL 16: `apt-get install -y postgresql-16-pgvector` (with `sudo` if needed), `service postgresql start`, then make the user and database.
  - Write in the Log which one worked.
- **The memory model** (FastEmbed's `BAAI/bge-small-en-v1.5`) downloads from Hugging Face, which the cloud's default network blocks. Tests that need it fail. Write how many in the Log: M1 runs them on the laptop.
- **Slow commands.** A command stops after 2 minutes unless it's given a longer timeout (up to 10 minutes) or runs in the background. The commit hook runs the fast tests, which take about 4 minutes on the laptop, so commit with a 10-minute timeout. Run the integration tests one folder at a time.
- Don't run the backend tests and the website tests at the same time.

**Keys and data**
- **No keys:** no Claude, HubSpot, Signal Hire, Core Signal or Google key. If one shows up in the environment, don't use it and don't print it, and say so in the Log.
- **No real data:** no HubSpot copy, no Property Daily pages and no saved leads. A step that needs them ships a free script that Al-khair runs on the laptop (marked "at the laptop").
- **Made-up names only,** like "Northwind", "Sample Logistics Pty Ltd" and "Jo Sample". Never a real company or person, in code, tests, this plan or a commit message. The cloud can't check names against our HubSpot copy, so don't use a real brand even as an everyday word.

**Commits and ticks**
- Follow the `git-workflow` skill: small commits, the step in the message (like `PLAN-V29 T1-1: past the lead stage`), files staged by name, and the hook never skipped.
- Tick a step when its "Done when" is true, with the date and the commit. Update the Progress line and add a line to the Log. Commit the tick and push.
- **A step that needs Al-khair** (a look, a paid check, a real-data check or Levi's answer): build everything else, mark it "built, waiting for …", list it in "At the laptop", and carry on. Never stop the build for it.
- **The contract and types:** after a route change, run `uv run engine openapi`, then `npm run types`. Never edit `openapi.json` or `src/api/schema.d.ts` by hand.
- **The AI Brain isn't in the cloud.** The Log is the memory. Before the context runs low, commit, push, and write in the Log where the work stopped and what's next.
- **Stop and ask** if a step seems to need a new package, a key, a change to another plan's open work, or a change this plan doesn't describe.

## Cloud set-up (Al-khair, once, about 5 minutes)

At claude.ai/code, in the environment's settings:
- **Network:** Limited, with package managers allowed (the default). Optional: add `huggingface.co`, and the download host it sends you to (TBC), so the memory model's tests can run.
- **Environment variables:** no keys. Optional: `BASH_DEFAULT_TIMEOUT_MS=600000` and `BASH_MAX_TIMEOUT_MS=1800000`, for the long test runs.
- **Setup script** (optional; it saves time at each start):
  ```bash
  #!/bin/bash
  apt-get update -y || true
  apt-get install -y postgresql-16-pgvector || true
  ```
- **Optional:** a GitHub rule that blocks pushes to `master` from anyone but you. The cloud's proxy doesn't stop them.

## Before the build starts

- [x] **S0. The branch and the computer.**
  - Make `plan-v29` (see "The branch"), set up the computer, and push the branch.
  - Run the baseline: ruff, mypy and the fast backend tests; the website's lint, types and tests; and the integration tests if the database came up. Write the counts in the Log.
  - Check that the newest migration is still `0030_v28_live_voice`. If not, shift this plan's numbers.
  - **Done when:** `plan-v29` is on GitHub, the fast backend tests and the website tests pass, and the Log has the baseline and which database worked.
  - **Done on 1 Dec 2026** (built in `481a2f0` on 30 Nov; pushed on 1 Dec, once Al-khair reconnected GitHub). The baseline is in the Log.

## Part 1: better leads (quality)

- [ ] **T1-1. Past the lead stage.** (`fields.py` `expected_move`, the research and discovery prompts with new versions, `criteria.yaml`, `scoring.py`, `steps/choose.py`, `queries.yaml`, `core/sources/property_daily/parse.py`, `property.py`, the fake Claude.) Choices 5 to 7.
  - **Done when:** tests with saved sample answers pass:
    - a signed lease or a space commitment drops the lead, with its reason and source, and a fitout under way drops it too;
    - in the market is a medium supporting sign, and a past move keeps today's rules;
    - discovery leaves out a company whose only news is a signed lease, and that company doesn't count toward the target;
    - a Property Daily SC, DT, DD or FT record marks the company past the lead stage, REL marks it in the market, and a future office is no longer a `lease_ending` sign;
    - the reworded searches no longer ask for signed leases, and the run's feed counts what was left out;
    - `lead-finder forms` passes.
  - **Built on 30 Nov 2026** (`e3d6723`), **waiting for one OK** (A6): REL doesn't mark a company in the market yet. The rest of "Done when" passes.
- [x] **T1-2. Competitors out.** (`criteria.yaml`, the prompts.) Choice 8.
  - **Done when:** tests pass: a fitout, interior design, architecture or commercial building firm is a Drop, with "A competitor: …"; a company with "design" in its name in another industry (like "Sample Design Software") stays; and the rules' own checks pass.
  - **Done on 30 Nov 2026** (`4a8c27b`).
- [x] **T1-3. Growth first.** (`criteria.yaml` signs and points, `scoring.py`.) Choice 9.
  - **Done when:** tests pass: a lead with only office signs can't be A or B; growth plus lease news scores above growth alone; a decided move never scores; and the points table is in the Log, before and after.
  - **Done on 30 Nov 2026** (`65f254c`).
- [ ] **T1-4. Would call and Wouldn't call.** (`0031_v29_lead_marks`, `api_leads.py`, `lead_store.py`, the card's actions, the Results row, the run summary.) Choice 10.
  - **Done when:** backend and website tests pass, at 1440 and 390 px: marking from the card and from the row, the reason, the counts on Results and on a run, and a Viewer can't mark. Then Al-khair has looked.
  - **Built on 30 Nov 2026** (backend `c948c1d`, website `bd33d78`), **waiting for a look.**
- [ ] **T1-5. The proof** (at the laptop).
  - **Free:** `lead-finder rejudge` on the laptop's saved leads, with the tier counts before and after, and each lead that moved. PLAN-V27's replay test still passes.
  - **Paid, on Al-khair's word:** `lead-finder testset --yes` (about US$4), with every company inside its `tier_range`. Then one Melbourne run (at most US$20). Levi marks its leads, and the share of "Would call" is compared with his 23 Nov view.
  - **Done when:** the Log has the numbers, and the new-lead count is the same as, or higher than, the last comparable run.
- [x] **T1-6. Part 1 check.** Ruff, mypy, the fast tests, and the Lead Finder's integration tests (if the database is up). The website's lint, types, tests and build. The contract and types. The `security-check` skill, and the `flow-trace` skill on marking a lead.
  - **Done when:** all pass, and the numbers are in the Log.
  - **Done on 30 Nov 2026** (a review-agent checked `7986fb9`; fixes in `3f0d18f` and `fac6840`, see the Log).

## Part 2: more leads (volume)

- [x] **T2-1. 6 months first, then 30 days.** (`jobs.py`, `round.py`.) Choice 11.
  - **Done when:** tests pass: a city's first automatic run looks back 180 days and the next one 30; a city with a finished automatic run in the last 60 days gets 30; and a run a person starts keeps the choice they made.
  - **Done on 30 Nov 2026** (`874cd03`).
- [x] **T2-2. Industry searches and open roles.** (`queries.yaml`, the placeholders in `rules.py`, `params.py`, `steps/plan.py`, the Start page, the growth questions.) Choices 12 and 13.
  - **Done when:** tests pass: each industry makes its searches with its roles; the Start page's choice reaches the run; automatic runs use all 5; the search cap holds; and open roles come back with a link and a date.
  - **Done on 30 Nov 2026** (backend `24e65b5`, website `85b43d8`, the left-out line's words `54bf4ba`). The Start page's Industries box waits for a look.
- [x] **T2-3. Core Signal, built but off.** (New `core/coresignal/`, `apps/lead_finder/coresignal_company.py`, `0032_v29_coresignal`, the settings, the source lists, a fake in `tests/`.) Choice 14.
  - **Done when:** tests with saved sample answers pass:
    - no key means no call and no error;
    - with a key and the switch on, a company is read once a month;
    - the credit cap holds, and a timeout isn't retried;
    - the growth facts reach the card with their source, and `fast_growth` follows the numbers.
    - The Log has Core Signal's endpoints, fields and credits, from its public docs.
  - **Done on 30 Nov 2026** (`76ded5f`). It stays off: there is no key, and `size.growth_sources` is empty. It was built last, once a new environment let the session read Core Signal's docs (see the Log).
- [x] **T2-4. Part 2 check.** As T1-6, plus PLAN-V27's replay test.
  - **Done when:** all pass, and the numbers are in the Log.
  - **Done on 1 Dec 2026** (a review-agent checked the whole branch at `2186654`; two fixes in `a18ccd3`, see the Log).

## Part 3: Research

- [x] **T3-1. The report store and the hook.** (`apps/companies/research/`, `0033_v29_research`, `core/company_leads.py`, `apps/lead_finder/company_leads.py`, and the ticks in `core/auth/features.py`, `core/api/access.py` and F `auth/can.ts`.) Choices 2, 16 and 17.
  - **Done when:** tests pass:
    - a run of one company fills its report when it ends, even with nobody watching;
    - the current report is the newest finished one, and the three kinds of company key work;
    - a person with `companies.research` but without the Lead Finder tick gets a report;
    - a Viewer can't start one, and the eight old ticks still work.
  - **Done on 30 Nov 2026** (`957b35f`, on `plan-v29-b`, which joins `plan-v29` after Part 2).
- [x] **T3-2. The routes:** start (with an idempotency key), a company's current report, the list, one report, and the relayed findings. Choices 18, 19 and 21.
  - **Done when:** the API tests pass, the contract and types are made again, and every route has its guard.
  - **Done on 30 Nov 2026** (`9e85533`, on `plan-v29-b`).
- [ ] **T3-3. The tab.** (F `apps/research/`, `modules.ts` with Research out of `PLANNED`, the Home card, the menu order, the `router.tsx` fix, made-up reports in the e2e fake backend.) Choice 18.
  - **Done when:** website tests pass at 1440 and 390 px: the search box, what we know, the cost question, findings as they arrive, the report page, Reports with its filters, the menu order (Decided in chat, 5), the prefetch test and the design checks. Then Al-khair has looked.
  - **Built on 30 Nov 2026** (`8507bb9`, on `plan-v29-b`), **waiting for a look.**
- [x] **T3-4. The links:** the company page, call prep's facts (`facts.py`, `prep.py`, `api_preps.py`), the Assistant's `open_report`, and the lead card's "Findings" tab. Choice 20.
  - **Done when:** tests pass:
    - a fresh report shows on the company page and in call prep;
    - a prep made with it is hidden from someone without the Research tick;
    - "Research Northwind" opens a fresh report, and puts a new one in the tab;
    - the lead card links to its report.
  - **Done on 30 Nov 2026** (backend `c62b619`, website `6751589`, on `plan-v29-b`).
- [x] **T3-5. Part 3 check.** As T1-6, plus the `flow-trace` skill on "Research a company", from the box to the report, and the `security-check` skill on names, scrubbing and access.
  - **Done when:** all pass, and the numbers are in the Log.
  - **Done on 30 Nov 2026:** checked on `6751589`, and its must-fix and should-fix items fixed in `fddb510` (see the Log).
- [ ] **T3-6. One real research** (at the laptop, about US$0.40, on Al-khair's word), on a company of his choice.
  - **Done when:** the report's cost and time are in the Log, with no company name.

## Part 4: My accounts

- [x] **T4-1. The scan.** (`apps/companies/accounts/`, `0034_v29_account_picks`, the job, the settings.) Choices 23 to 26 and 28.
  - **Done when:** tests pass:
    - the job is off by default, and the free pass ranks with no Claude request;
    - the news pass runs only with the names switch on, stops at the month cap, and saves each reason with its link;
    - the top 50 are saved per owner and month, and "Jump on this now" follows its rule;
    - a person without a HubSpot user gets nothing.
  - **Done on 30 Nov 2026** (`5e5f042`, on `plan-v29-b`).
- [ ] **T4-2. Where it shows:** the "Worth a call" filter on Companies, My accounts in Research, and "Worth a call this month" on Today (a new Today part). Choice 27.
  - **Done when:** website tests pass at 1440 and 390 px, and Al-khair has looked.
  - **Built on 30 Nov 2026** (`65db8e0`, on `plan-v29-b`), **waiting for a look.**
- [ ] **T4-3. The real check** (at the laptop). Free: the free pass on the laptop's copy, for one owner (counts only). Paid, on Al-khair's word and after L6: the news pass on 20 companies (about US$1).
  - **Done when:** the Log has the counts, the cost per company and the time.
- [x] **T4-4. Part 4 check.** As T1-6, plus the `flow-trace` skill on a scan.
  - **Done when:** all pass, and the numbers are in the Log.
  - **Done on 30 Nov 2026:** checked on `65db8e0`, and its four should-fix items fixed in `040d5fe` (see the Log).

## Part 5: Deals

- [x] **T5-1. More deal data.** (`core/hubspot/fields.yaml`, `mapping.py`, `sync.py`, `models.py`, `0035_v29_deals`, and a free script, `scripts/deal_check.py`.) Choices 29 and 30.
  - **Done when:** tests with `FakeHubSpot` pass:
    - the new fields are read and saved, and a field HubSpot lacks only warns;
    - each stage's closed flag is saved;
    - deal-to-contact links are saved when the scope allows, and skipped when it doesn't;
    - a full sync still removes deleted deals;
    - `deal_check.py` prints counts only, never a name: the active deals, and how many have an owner, an amount, a close date, a next step, contacts, and each custom field.
  - **Done on 30 Nov 2026** (`b66f668`, on `plan-v29-c`).
- [x] **T5-2. The checks and the rating.** (`apps/companies/deals/rules.yaml`, `checks.py`, `playbook.yaml`.) Choices 31 and 32.
  - **Done when:** pure-code tests pass for each check and the rating, with made-up deals, including the edges (14 days, 45 days, and no contacts copied yet).
  - **Done on 30 Nov 2026** (`cffd0ff`, on `plan-v29-c`).
- [x] **T5-3. The review.** (`apps/companies/deals/review.py`, its prompt with a version, the fake Claude.) Choice 33.
  - **Done when:** tests pass: no email or phone reaches Claude; names are hidden while the switch is off; a line with no fact id is dropped; a review is reused for 7 days; and the day cap and `deal_review_enabled` stop it.
  - **Done on 30 Nov 2026** (`d5d1442`, on `plan-v29-c`).
- [x] **T5-4. Filling fields and tasks.** (`core/hubspot/activities.py` or `writer.py`, a list of deal fields like `note_fields.yaml`, and the scope in the Companies `AppSpec`.) Choices 34 and 35.
  - **Done when:** tests with `FakeHubSpot` pass: only empty fields are written, and only once; a field HubSpot changed since the preview is held; without the scope or the switch, nothing is sent and the card says why; and "Make it a task" makes one task.
  - **Done on 30 Nov 2026** (`ef7c228`, on `plan-v29-c`).
- [ ] **T5-5. The tab.** (F `apps/deals/`, `modules.ts` with Deal review out of `PLANNED`, made-up deals in the e2e fake backend.) Choice 36.
  - **Done when:** website tests pass at 1440 and 390 px: the owner picker, the list and its order, the deal page, the review's states, the fill preview with the hold and Undo, Next deal with J and K, the prefetch test and the design checks. Then Al-khair has looked.
  - **Built on 30 Nov 2026** (backend `b7b7d7c`, website `898cb93`, on `plan-v29-c`), **waiting for a look.**
- [x] **T5-6. Today and voice.** (`today.py`, `store.py`, F `apps/assistant/today/`, the command step.) Choices 37 and 38.
  - **Done when:** tests pass: Today's Deals part keeps its nudges and adds the top check and one action; "Not now" hides it for 7 days; and "What's next on the Northwind deal?" opens the deal, typed or said.
  - **Done on 30 Nov 2026** (backend `ebff683`, website `464329d`, on `plan-v29-c`). Its screens wait for a look with T5-5.
- [ ] **T5-7. Part 5 check.** As T1-6, plus the `flow-trace` skill on opening a deal, filling a field and making a task. At the laptop (free): `uv run engine hubspot-check` (does the key have the contacts read and deals write scopes?), and `deal_check.py` on the laptop's copy.
  - **Done when:** all pass, and the numbers are in the Log.
  - **Checked and fixed on 30 Nov 2026** (checked on `464329d`; fixes in `10a2778` and `ce21ba7`). **Waiting for the laptop:** the two free checks, `engine hubspot-check` and `deal_check.py` on the real copy.

## Merge, checks and going live

- [x] **M1. Merge** (`merge v29`, at the laptop, on Al-khair's word).
  - In `../contour-v29` on `plan-v29`, run the checks the cloud couldn't: the integration tests on PostgreSQL 18, the memory model's tests, the e2e tests, and the website's full build and page weight.
  - Then the `merge-check` skill, a fresh `review-agent`, and the `simulator-agent` as a rep, as a Staff member without the Lead Finder, and as a Viewer.
  - Then `git merge --ff-only plan-v29` in the main folder.
  - **Done on 1 Dec 2026, in the cloud** (`master` moved from `9e66833` to the head of `plan-v29` by a fast-forward, pushed, not deployed). Al-khair asked for the merge from the cloud session and chose to run the checks the cloud can run first. The merge check, a design and docs review, and a real-browser pass as three users ran; their fixes are in. **Waiting until before M2:** the three checks the cloud can't run (the memory model's tests, PostgreSQL 18, and the full build with its voice files). See the Log.
- [ ] **M2. Deploy** (`deploy v29`), after A2.
  - Push `master`, then deploy. This ships PLAN-V28's code too. Live voice stays off while `LIVE_VOICE_OK` is unset (TBC: check before the deploy).
  - On live, set the two ticks for the right people, and `deal_review_enabled` and the account scan as A2 says. Core Signal stays off without a key.
  - After the deploy, run one full HubSpot sync (Full copy), so every deal gets its pipeline and the new fields (T5-1). Until then, a deal not changed since the deploy doesn't count as active.
- [ ] **M3. Live check and Levi's try.** Levi marks a run's leads, then tries a research, his My accounts list and his deals, and says what's wrong.
- [ ] **M4. The docs.**
  - The plan list, and `engine/AGENTS.md`: the map, and "How to add a project", since the ticks live in core, so "the core doesn't change" isn't true for a project with ticks.
  - `engine/DESIGN.md`, and PROJECTS.md (Deal review and Research are built).
  - The AI Brain, and a short team note written with `/plain`, sent on Al-khair's word.

## At the laptop (for Al-khair)

In the order the build reaches them. None of them stops the build.
1. **GitHub access (S0).** Done on 1 Dec 2026: Al-khair reconnected GitHub, and `plan-v29` is on GitHub.
2. **Answers:** A6 (REL's column, T1-1) and A7 (T3-4's two choices). A2's limits come before M2.
3. **Screens to look at:** T1-4, T2-2 (the Start page's Industries box, Open roles on the card, and T2-4's note 4), T3-3, T4-2, T5-5 and T5-6 (Today's Deals part), the People tab's Research and Deals ticks (T3-1), and the research links on the company page, call prep, the Assistant and the lead card (T3-4).
4. **Free checks:** T1-5 (rejudge), T4-3 (the free pass; read its counts from the Data tab while sign-in is off) and T5-7 (`hubspot-check` and `deal_check.py`).
5. **Paid checks, on your word:** T1-5 (the test set and one run, about US$24; look at the leads that only an industry search found, T2-4's note 1), T3-6 (one research, about US$0.40) and T4-3 (20 news checks, about US$1).
6. **M1 was done in the cloud on 1 Dec,** on Al-khair's word. Before `deploy v29` (M2), run its three laptop checks: the memory model's tests, the integration tests on PostgreSQL 18, and `npm run build` with its voice files. Also look at the two core changes: T3-1's `AppSpec.run_finished`, and T4-4's `JobContext.by_hand` (see the Log). Then `deploy v29`.

## Waiting on

**Al-khair**
- **A1.** Approve this plan, or change it (`implement v29`). Done: `implement v29` on 30 Nov 2026.
- **A2.** The new limits:
  - `research_reuse_days`: 30.
  - The account scan: off, then a month cap (US$40 suggested, TBC).
  - `deal_review_enabled`: off, then a day cap (US$5 suggested, TBC).
  - Whether to raise `run_max_companies` (20), for more leads per run.
  - `automatic_look_back.new_after_days`: 60 (T2-1). An automatic run looks back 180 days in a place with no finished automatic run in this many days.
  - The industry searches' cost (T2-2): each automatic run makes 5 more discovery requests per city. At past prices, a city's typical run goes from about US$25.20 to US$31.95, or US$54.79 to US$69.47 a month. Worth a look before the round is switched on.
  - `CORESIGNAL_MAX_CREDITS_PER_RUN`: 280 credits (T2-3). The plan said "20"; one company costs 14 credits, so 280 is 20 companies. It matters only once Core Signal is on (L5).
  - The look-back's gap (T2-1, T2-4's note 2): a place whose last finished automatic run was 31 to 60 days ago gets 30 days, so the days between are never searched. Recommended: look back 90 days when the last one was 31 to 90 days ago.
  - A 6-month first run's limits (T2-1): choice 11's "US$20 and 20 companies" were read as a person's run, so an automatic run keeps its own US$150 and 100 companies, within the round's US$150. Worth a yes.
- **A3.** The paid checks: about US$26 in all.
- **A4.** HubSpot scopes, in the HubSpot app the key belongs to: `crm.objects.contacts.read` (for the contact checks) and `crm.objects.deals.write` (for filling deal fields).
- **A5.** The cloud set-up (optional). Done in part on 30 Nov 2026: on an approval card, the session made a personal environment named "contour", with the setup script from "Cloud set-up" and Core Signal's two hosts allowed. Its script is unproven until a new session starts on it. Still optional: `huggingface.co` for the memory model, and the longer timeouts.
- **A7.** Two choices from T3-4:
  - A ready call prep made before a research report is still reused for free, without the report, for `prep_reuse_days`. Recommended: make it again with the report for people with the Research tick. That costs one more prep request per new report.
  - The Assistant's "Research Northwind" start still needs `lead_finder.start_run` (PLAN-V27), while the Research tab needs only the Research tick. Recommended: let the Research tick start it too.
- **A6.** REL in the market (T1-1). A saved Property Daily record can't keep its report's category, so REL (relocation planning) can't mark a company `in_market`. It needs one new column, `category` on `core.property_records`. Recommended: add it in T1-4's migration `0031_v29_lead_marks`, so no number moves.

**Levi, on the Lead Finder**
- **L1.** Past the lead stage: leave it out (Drop), or keep it as Watch?
- **L2.** Which firms count as competitors?
- **L3.** Growth first: may a lead with only lease news never be A or B?
- **L4.** The top 5 industries, and the roles each hires when it grows. Also (T2-4's note 1): a company an industry search finds starts with the fast growth sign, a very high sign worth 25 points, even when one job ad found it. Recommended: check it in T1-5's run. `hiring_push` instead would keep such a lead at C until the research finds real growth (TBC).
- **L5.** Core Signal (T2-3, built but off).
  - May we pay, and which plan? Plans start at US$49 a month for 2,500 credits, about 178 companies. Its docs put the 12-month change and 3 years of monthly counts on every plan. Only the separate Historical Headcount API says "Contact sales", and T2-3 doesn't use it.
  - Is fast growth right at 20% more headcount in 12 months, or 10 or more job ads?
  - May a HubSpot company's website go to Core Signal? Today it never does.

**Levi, on Research, My accounts and Deals**
- **L6.** May HubSpot company names go to Claude for the monthly scan and the deal reviews? This is `HUBSPOT_NAMES_TO_CLAUDE_OK`. Call prep hides names while it's off. Whether live has it on is TBC.
- **L7.** Which stages count as won? HubSpot marks "Handed Over to Client Relations" open, but our Companies page counts it as won.
- **L8.** The deal checks' numbers: 14 days, 45 days in one stage, and 90 days for a senior contact.
- **L9.** The best-practice scenarios for each stage, and the must-have fields.
- **L10.** May every rep see every owner's deals?
- **L11.** The tab names and the menu order.

## Risks

- **Fewer new leads.** A company dropped after research still used a place in the target. Most are caught before research (choice 7), the run counts the rest, and T1-5 compares the new-lead count with the last run.
- **A good lead dropped as too late.** Only `committed` and `under_way`, each with a source, drop a lead. "Wouldn't call" reasons show mistakes, and L1 can turn Drop into Watch.
- **Cost creep.** A 6-month first run, the industry searches, the scan and the deal reviews all spend more. Each has a cap, the scan and the reviews are off by default, and the laptop checks measure first.
- **HubSpot names to Claude.** The scan's news pass and the deal review follow the names switch (L6).
- **A wrong deal update.** Only empty fields, only once, with a preview, a 5-second hold and Undo. Both the scope and the switch are needed.
- **Thin deal data.** Contacts and calls may be empty (A4). The checks that need them say "Needs HubSpot contacts" instead of guessing.
- **The cloud can't run everything.** Without PostgreSQL 18 or the memory model, some tests are skipped. M1 runs them at the laptop.
- **A long build in one session.** If the context runs out or the computer is rebuilt, the Log and a push after every step let the next session carry on.

## Not in this plan

- Research on a market or a sector (later, in the Research tab).
- Sending email from Contour.
- Changing a filled deal field, or a deal's stage.
- The deep research loop by default (PLAN-V27 T5-2 and T5-3).
- Deploying live voice (PLAN-V28 M2).
- Raising the Lead Finder's run limits (A2).

## Log

- 30 Nov 2026: drafted from Al-khair's chat (26 to 30 Nov) and Levi's 23 Nov meeting, and checked against `master` (`eded4f04`) by four read-only helpers: the Lead Finder's rules, research and Today, HubSpot deals, and Claude Code's cloud docs. Added to the plan list in `AGENTS.md`, with PLAN-V25 to V28, which were missing. Pushed to `master` on Al-khair's word ("Push the plans"), so a cloud session can start it.
- 30 Nov 2026, S0 (`481a2f0`), the cloud session.
  - `plan-v29` was made from `master` (`9e66833`). GitHub refuses the push (403: Claude has no GitHub access to `hizWindy/contour` for this organization), so the work stays on the cloud computer until At the laptop, 1, is done.
  - **The database:** Docker started, but Docker Hub refused the image (429, too many requests). So it is the computer's PostgreSQL 16 with pgvector, on port 5433.
  - **Two fixes for the cloud:**
    - The system's Python 3.12.3 couldn't load the tests (a typing error at `core/runs/types.py:315`), so the backend uses uv's Python 3.12.13.
    - mypy failed on Linux at `core/browser/worker.py` (`ProactorEventLoop`), fixed in `481a2f0`.
  - **Baseline:**
    - Backend: ruff and the format check clean; mypy clean (509 files); fast tests 3,825 passed, 45 skipped.
    - Website: lint and types clean; 3,557 tests passed.
    - Integration: core 703 passed, 20 failed; companies 515 passed; e2e 1 failed.
    - The Lead Finder's folder ran past its 50 minutes, because each test that needs the memory model waits on the blocked download. On T1-1's code with `HF_HUB_OFFLINE=1`, so the model fails fast, it gave 303 passed and 113 failed: 112 need the memory model.
    - The other failure is older: `test_runs_api.py::test_the_run_options_have_everything_the_start_page_draws` expects no `top_up`, but PLAN-V27 M1 kept it.
    - Of core's 20 failures, 10 need the memory model (Hugging Face is blocked), and 10 read `projects/leads/research/COMPANIES.xlsx`, real data kept off GitHub. e2e's failure is the memory model. M1 runs them all on the laptop.
  - The newest migration is still `0030_v28_live_voice`.
  - **Keys:** none of Contour's keys (Claude, HubSpot, Signal Hire, Core Signal, Google) are in the environment. The cloud computer has its own tokens, for GitHub, Google Cloud and AWS. They were neither used nor printed.
  - **Three lanes:** Parts 1 and 2 are built here, on `plan-v29`. Parts 3 and 4 are built in `.worktrees/v29-b`, on `plan-v29-b`. Part 5 is built in `.worktrees/v29-c`, on `plan-v29-c`, which starts from T3-1 (`957b35f`) because it needs the ticks. They join `plan-v29` in plan order after Part 2. Their migrations then become one chain: 0033 after 0032, and 0035 after 0034. Each lane has its own test database (`LEADFINDER_TEST_DB_SUFFIX`).
- 30 Nov 2026, T1-1 (`e3d6723`), built by the rules-agent.
  - `expected_move` has a stage (none, thinking, in_market, committed, under_way, moved, unknown) with its evidence. It moved to the second answer form, which had room. The first form went from 7,697 to 7,632 of 8,000 characters, the second from 4,393 to 6,116.
  - committed or under_way is a Drop, recorded like an exclusion (`reason_id: past_stage`). So the card shows the reason, the link and Override, with no website change. Example: "Past the lead stage: signed a lease at 1 Sample Street (October 2026)".
  - Discovery's `office_news_only` leaves such a company out before research. The feed says "Skipped N companies: past the lead stage (only news of a signed lease or a move)". A run counts `past_stage_before` and `past_stage_after`.
  - Six searches are reworded: the plan's four, and two more that asked for done deals (`queries.yaml:277` and `:293`).
  - **Versions:** rules 4e2de69bfb52 → 9a0e660b754f, research ddaed66e1380 → bf6e9d6e47d8, extract 7a8450ca3ba5 → 7878fcac449b, discover 32adca3bc135 → fe3e37b63ce3. Why now is unchanged.
  - **Checks:** fast tests 3,889 passed, 45 skipped; `lead-finder forms` ok; the gates 3 passed; the Lead Finder's integration tests pass, apart from the memory model and the older `top_up` test; website types clean, and the Lead Finder's 506 website tests pass.
  - **TBC with Levi (L1):**
    - news over 18 months old doesn't count;
    - a commitment for the office the company has moved into since doesn't count;
    - a Property Daily fitout given to a firm in the last 18 months now drops the lead (before, it was the strong dampener and a Watch);
    - discovery lists too-late companies last, flagged, instead of skipping them.
  - **Not done:** REL in the market (A6). rejudge waits for the laptop (T1-5).
  - **For T1-3:** `tenant_advisor` (high, a main sign) still covers "looking for space", and the `lease_ending` label still says "or a relocation".
- 30 Nov 2026, T3-1 (`957b35f`, on `plan-v29-b`), built by the backend-agent.
  - `companies.research_reports` (migration `0033_v29_research`). Its `down_revision` is 0030 for now. At the join it moves after 0032, and `SCHEMA-0033.md` is made again.
  - **A core change the plan doesn't name,** for choice 16 ("filled when its run ends, even with nobody watching"): the run engine calls each project's new `AppSpec.run_finished` after a run ends for good. Each gets a minute, and a failure is only logged. For Al-khair's look at M1.
  - The People tab shows the Research and Deals ticks (a look).
  - **Checks:** fast tests 3,859 passed; Companies' integration 529 passed (its speed test needs `ANALYZE` on a new database); core's integration fails only the baseline's 20; website 3,560 passed.
  - **Found:** the V19 test `test_every_api_route_has_an_explicit_access_guard` sees 0 routes on FastAPI 0.162, so it checks nothing. A proper walk finds all 152 routes guarded today. T3-2 fixes the test first.
  - **Next:** T1-2 and T1-3 here, and T3-2 on `plan-v29-b`.
- 30 Nov 2026, T1-2 (`4a8c27b`), built by the rules-agent.
  - A new exclusion, `competitor` (kind `industry`): "Fitout, interior design, workplace design, architecture and commercial builders". The card says "A competitor: interior design" (its industry), with the link, and a person can override it.
  - A competitor never counts as Other corporate professional services, even after an override, and never starts the rivals sweep. Discovery's prompt skips these firms. Sample Design Software stays.
  - The group now matches however Claude writes its case, commas and "and". This holds for the four older industry exclusions too, but only changes near-miss spellings. The competitor exclusion comes before "office incidental" and "tender only", so it wins when several apply.
  - **Versions:** rules 9a0e660b754f → 511f5f39d8bf, discover fe3e37b63ce3 → 777e0e87c632. The extract prompt's file is the same, but its text follows the rules (suffix 511f5f). research and why are unchanged.
  - **Checks:** fast tests 3,907 passed, 45 skipped; `lead-finder forms` ok, no form changed; the gates 3 passed; website types clean. The Lead Finder's integration tests pass, apart from the memory model and the older `top_up` test.
  - **TBC with Levi (L2):** our reading includes a commercial builder that builds or fits out offices. It leaves out a civil builder, and a company that only has "design" in its name. Is a builder of base buildings a competitor too?
  - **An idea, not in the plan (for Al-khair):** the HubSpot watchlist (`watchlist.yaml`) still sends companies in HubSpot industries like "Architecture & Planning" to research, and then they are dropped as competitors. Mapping those industries there would leave them out before research, for free.
- 30 Nov 2026, T1-3 (`65f254c`), built by the rules-agent. All of it is TBC with Levi (L3).
  - Without a growth sign, a lead is Tier C at most, a Watch, and keeps its score. The growth signs (`score.growth_signs`) are fast growth, a merger or takeover, a big new contract, new to Australia, a capital raise and growth in a hot industry. `office_constrained` adds its 9 points only beside a growth sign. `tenant_advisor` counts as an office sign, and stays high (18).
  - **The signs, before and after.** No point value changed: very high 25, high 18, medium 10, low 4; other signs 8 each, 2 at most; tiers A 75, B 55, C 40; dampeners 20 and 10.

    | Sign | Before | After |
    |---|---|---|
    | Lease ending (now "in 1 to 3 years, no new office chosen") | very high, 25 | medium, 10 |
    | Merger or takeover | high, 18 | very high, 25 |
    | Fast growth | high, 18 | very high, 25 |
    | Booming industry (`hot_industry_growth`) | medium, 10 | high, 18 |
    | Big new contract, new to Australia, capital raise | high, 18 | the same |
    | Tenant advisor, old office (`long_tenure`), in the market | high 18, very high 25, medium 10 | the same, as office signs |
    | Office constrained | 9 | 9, only beside a growth sign |
    | Tier A or B | any sign | needs a growth sign |

  - **One made-up lead (fit 22, access 18), before and after.** Change is the strongest sign, plus other signs, plus office constrained (4 is half of 9, when the office's state isn't known).

    | Signs | Before | After |
    |---|---|---|
    | Lease ending alone | 25+0+9: 74, B, Pass | 10+0+0: 50, C, Watch |
    | Old office alone | 25+0+9: 74, B, Pass | 25+0+0: 65, capped to C, Watch |
    | Tenant advisor alone | 18+0+4: 62, B, Pass | 18+0+0: 58, capped to C, Watch |
    | Big contract and lease ending | 25+8+9: 82, A, Pass | 18+8+9: 75, A, Pass |
    | Fast growth alone | 18+0+4: 62, B, Pass | 25+0+4: 69, B, Pass |
    | Booming industry alone | 10+0+4: 54, C, Watch | 18+0+4: 62, B, Pass |

  - **Versions:** rules 511f5f39d8bf → 8cf187351a3b, extract 7878fcac449b → eedcf1e3fdf5. research, discover and why are unchanged.
  - **Checks:** fast tests 3,948 passed, 45 skipped; `lead-finder forms` ok, no form changed; the gates 3 passed; the Rules page's tests pass. The Lead Finder's integration tests: 416 passed with a stand-in memory model, and the 1 failure is the older `top_up` test. With three lanes a full integration run is too slow, so the helper ran the sets that use the sample lead. The sample gets a big new contract, so it still passes: now 75, Tier A (was 74, B).
  - **TBC with Levi (L3):**
    - which signs are growth signs: the hiring push, a growth list, a new business unit and a new facility are left out;
    - the strongest sign is still picked by strength, so beside a high growth sign an old office earns 25, and the growth sign 8. Should growth lead instead?
    - Levi's 15 Nov notes say an old office alone is a lead, but the plan makes it a Watch;
    - a planned move with nothing chosen is no longer a lease sign.
  - **For T1-5:**
    - Discovery still ranks candidates without their strength (`steps/choose.py:152`), so a lease-only company can take a paid place and end as a Watch. If T1-5 shows fewer new leads, rank growth signs first.
    - The scheduled runs still search for `lease_ending` and `tenant_advisor` (`jobs.py:96`), and the Old offices run will mostly give Watch leads.
    - Growth signs now earn 7 to 8 more points, so five test-set companies with a top tier of B or C may go over their range.
    - If Levi picks Watch for L1, a lease sign that Claude still reports beside a signed lease would score. The Drop setting has no such gap.
  - The Rules page's "Waiting on Levi" list names the three keys this plan added (`rules/words.ts`).
- 30 Nov 2026, T3-2 (`9e85533`, on `plan-v29-b`), built by the backend-agent.
  - Five routes under `/api/v1/companies/research`: a company's current report, the list (all, mine or my team's, searchable, newest first), a start with an `Idempotency-Key`, one report, and its findings as they arrive. The findings route relays only the run's `finding`, `company_done`, `company_failed`, `company_skipped` and `run_finished` events.
  - The PLAN-V19 route guard test walked no route on FastAPI 0.162, so it checked nothing. It now walks all 157 routes, all guarded, and fails if it ever finds fewer than 152.
  - A new setting, `research_reuse_days` (30, TBC). The style setting's label is now "Research style".
  - **For Al-khair's look:** while a research of a company is going, a second start answers that one and starts nothing, so two people don't pay twice. This choice isn't in the plan.
  - **Choice 17, as read:** a HubSpot company picked from our copy is researched under its own name. That name goes to Claude whatever the names switch says.
  - "What we know" (choice 18) is the current report, any research going now, and the cost. HubSpot's view and Property Daily's lease end aren't in it yet.
  - **An edge:** a read fills a report whose run ended and was missed, or fails it when the run is gone. If a Lead Finder user later resumes that run, the failed report stays failed.
  - **Checks:** fast tests 3,860 passed, 45 skipped; Companies' integration 542 of 542; core's integration fails only the baseline's 20; the gates 3 passed; website 3,560 tests passed. One toast timer in `assistant/card/quick.test.tsx` fired after teardown under load, and the file passes alone.
- 30 Nov 2026, T5-1 (`b66f668`, on `plan-v29-c`), built by the backend-agent.
  - The sync reads each deal's time in stage, last and next activity, contact count, and Contour's 7 own deal fields (`deal_custom`). The own fields share one JSON column, so Levi's final list needs no migration.
  - It saves each stage's closed flag, and the deal-to-contact links when the key's scope allows. Without the scope, or on a HubSpot failure, it warns once and keeps the old links. The missing-field warning no longer names a file. Admin's Data tab lists the two new tables.
  - `core/hubspot/deals.py` has `active_deals()` (choice 30). `scripts/deal_check.py` prints counts only.
  - Migration `0035_v29_deals`. Its `down_revision` is 0033 for now, and it moves after 0034 at the join.
  - **Checks:** fast tests 3,878 passed, 45 skipped; core's integration 716 passed, 20 failed (the baseline's 20); the Lead Finder's deal tests fail only on the memory model; the contract is unchanged.
  - **TBC:**
    - the own fields' final list and their types (choice 29, Levi);
    - whether HubSpot refuses deal-to-contact links without the contacts scope (the tests act it out);
    - whether a changes sync sees a contact added to a deal (a full sync always does);
    - about 90 more free HubSpot reads per full sync, roughly 11 seconds.
  - **Found, for T5-3:** `next_step` is still saved with any email or phone number in it, as before. The new text fields are blanked. T5-3 must scrub `next_step` before it reaches Claude.
- **Found, for a part check:** Companies' speed test (`test_companies_speed`) can fail on a new database (about 600 ms against its 300 ms limit). Its `fill()` runs `ANALYZE` but never commits, so Postgres plans with an earlier test's statistics. One `await db.commit()` after the `ANALYZE` loop fixes it.
- 30 Nov 2026, T5-2 (`cffd0ff`, on `plan-v29-c`), built by the backend-agent.
  - `apps/companies/deals/` is now a package. The old `deals.py` moved into it as `stages.py` (`git mv`), and the package re-exports its names, so every import still works. The old path can go after the merge.
  - `rules.yaml` holds the 8 checks, most important first, each with its words and one suggested action. Its numbers: 14 days without contact (from `today_quiet_days`), 45 days in one stage, 90 days for a senior contact, and at most 1 contact. A deal is red from 2 flags and amber from 1.
  - `playbook.yaml` has the 22 active stages (13 in the Sales Pipeline, 1 in Leads and 8 in the Whales Pipeline), each with its must-have fields and 3 next steps, and a default for any other stage.
  - A check that needs contacts says "Needs HubSpot contacts" while none are copied, and doesn't count toward the rating. The deal facts hold no names, and only whether a next step exists, never its text. The Companies project checks both files at start-up.
  - **TBC with Levi:** every number, sentence and senior title (L8), the playbook (L9), the Whales Pipeline's three proposal labels, and the real answers in the yes/no fields.
  - **Choices for a look:**
    - a deal never contacted counts as quiet, as on Today;
    - a decision-maker field holding anything but a "no" counts as tagged;
    - the senior check names the contact quiet the longest by role, like "the CFO", never a title or a name;
    - the competitor check is a plain word match on "Risks and challenges". It ignores "no competitor", but won't catch every wording.
  - **Checks:** 72 new pure-code tests; fast tests 3,950 passed, 45 skipped; Companies' integration 530 passed; the contract is unchanged.
- 30 Nov 2026, T1-4's backend (`c948c1d`), built by the backend-agent.
  - Migration `0031_v29_lead_marks` adds `leads.useful_reason`, with two checks: one word of the list, and a reason only beside Wouldn't call.
  - The reasons, in the picker's order: Too small, Wrong industry, Already talking to them, Bad timing, Not a real sign, Past the lead stage, A competitor, Other.
  - `GET /lead-finder/leads/marks` counts Would call, Wouldn't call, Not marked and each reason, with the list's own filters, for Results or one run. A Viewer may read the counts, but a mark gets 403 `viewer_read_only`.
  - The memory line uses the new words, like "Wouldn't call: Northwind (Perth). Why not: A competitor."
  - **For Al-khair:** the API doesn't force a reason with Wouldn't call; the website asks "Why not?". Forcing it would break Undo on an older "Not useful" mark, which has no reason.
  - **Not built, as the plan doesn't name them:** marks in the CSV export, a mark filter on Results, marks in the Data tab, and sample marks in the e2e fake backend.
  - **Checks:** fast tests 3,975 passed, 45 skipped; the Lead Finder's integration tests pass apart from the memory model and the older `top_up` test; the gates 3 passed; website types clean. On this branch the old route guard test walks 0 routes, so the helper ran `plan-v29-b`'s walk here: 153 routes, all guarded.
- 30 Nov 2026, T1-4's website (`bd33d78`), built by the frontend-agent. It waits for Al-khair's look.
  - **The card:** "Would call" marks at once. "Wouldn't call" opens "Why not?" with the 8 reasons, and the button then reads "Wouldn't call: A competitor". Every change shows a toast with Undo. An older "Not useful" mark reads "no reason yet" and can be given one.
  - **Results:** a Mark column after Score, with one menu per row. On a phone, the mark sits under the company's name. A mark doesn't reload the list.
  - **The counts** show on Results (with its own filters) and on each run. Only reasons above 0 show, and "No reason given" comes last. A Viewer sees the mark in words, with no buttons.
  - **Checks:** lint, `tsc -b` and prettier clean; the full website suite ran twice, 230 files and 3,590 tests. The first visit stays the same size (64 bytes smaller, gzip). Results adds 3.8 kB, the lead page 2.2 kB and the run page 1.4 kB. `npm run build` can't run here: its first step downloads the speech model files from Hugging Face.
  - **For the look (TBC):** the icons (a phone, a crossed-out phone and a dashed circle, with no colour); taller rows on a phone; the words ("Mark", "Not marked", "Clear the mark", and toasts like "Marked Northwind as Would call."); and the reason inside the button's label.
  - **Not built, as the plan doesn't name them:** marks on the run page's own rows, a mark filter, marks in the CSV, and sample marks in the e2e fake backend.
- 30 Nov 2026, T3-3 (`8507bb9`, on `plan-v29-b`), built by the frontend-agent. It waits for Al-khair's look.
  - **The box** ("Research a company": a name, plus a city or website if known) asks `GET /current` 250 ms after the last key. It shows a research going now ("Follow it"), or the current report ("Research: 3 days ago", and "Older than 30 days." when stale), then the server's question with "Start research". A start sends one `Idempotency-Key` per company. A Viewer gets no start button.
  - **Reports:** All, Mine and My team (hidden while sign-in is off), a search, 25 a page, and why a list is empty, with "Show all reports".
  - **A report's page** shows each finding as it arrives, then the report: the result, tier, summary, Why now, signs, facts and findings, with links. It has "All reports of Northwind" and "Research again".
  - **The menu** reads Home, Companies, Research, Assistant, Lead Finder (Deals joins after Research in T5-5). There is a Home card and the prefetch. Settings has a new "Research" group: `research_reuse_days`, and "Research style", moved from the Claude group.
  - **A fix in `router.tsx`:** Home's prefetch asked by the module's id, where the backend's project was meant (`lead-finder`, not `lead_finder`). So a signed-in person's Home never fetched the Lead Finder's data early.
  - The e2e fake backend has three made-up reports: one fresh, one 45 days old and one that didn't finish. Their links use `example.com`.
  - **Checks:** 92 new website tests. The page tests run as a laptop (1440) and a phone (390); jsdom checks the media queries and the phone menu, not real widths. The full suite: 235 files, 3,654 tests. `test_serve.py` 11 passed.
  - **Size:** the first visit's JavaScript went from 244.2 to 246.0 kB gzip. Opening Research adds about 4.0 kB, plus 1.9 kB of words. `scripts/bundle-report.js` couldn't run, as before this plan: it builds in memory, but the service-worker plugin reads `dist/index.html`. M1 checks the page weight on the laptop.
  - **A flaky test, older than this plan:** in `assistant/card/quick.test.tsx` a toast timer fires after the test ends. Under load, that makes the full suite exit 1 in 2 runs of 3, and the file passes alone. A part check fixes it.
  - **For the look (TBC):** which button is Navy ("Follow it" while one is going, "Open the report" while the report is fresh, else "Start research"); Research using Companies' Heath colour; the new Settings group; and every new line of words.
  - **Not done:** the box has no HubSpot company picker, because `GET /companies/search` needs other ticks. My accounts is T4-2. No page was seen in a real browser.
  - **Given to T3-4:** "What we know" for a company with no report: HubSpot's view and Property Daily's lease end. And a fix for words that read "claude's daily limit is reached".
- 30 Nov 2026, T5-3 (`d5d1442`, on `plan-v29-c`), built by the backend-agent.
  - **The facts Claude gets:** F (the deal, its free checks and its stage's playbook), C (the company's last 10 calls) and R (its research report, only when under 30 days old and for someone with the Research tick).
  - Emails and phone numbers are blanked first, `next_step` included. With the names switch off, the company is written `{company}` and each person `{person1}`, `{person2}`.
  - A line that cites no known fact is dropped. A fill must name an empty field, cite a call, and hold no email or phone. An email under 3 lines is dropped whole.
  - A ready review from the last 7 days is free. A start joins one already running, and is refused while reviews are off or at the day cap. A review left running by a restart is failed first, so it never blocks the next one.
  - The one Claude request goes through the caps, the daily limit and the lanes, like call prep's. It is logged as step `deal_review`, with no company name.
  - Prompt `deal-review-0d43148115d9`. The table `companies.deal_reviews` went into `0035_v29_deals`, not a new number. Admin's Data tab lists it, and the Activity page names the spend "Deal reviews".
  - **Settings:** `deal_review_enabled` off, `deal_review_cap_usd` US$5 (between US$1 and 100), and `deal_review_reuse_days` 7. Only the Platform admin changes them.
  - **Checks:** fast tests 3,960 passed; Companies' integration 540 passed, 1 failed (the speed test again); core's integration fails only the baseline's 20. The contract is unchanged.
  - **TBC:** about US$0.02 a review, the US$5 cap, the 7 days, the 30-day report window (a constant for now), which fields a fill may write, and the prompt's wording.
  - **Known limits, the same as call prep's:**
    - a first name under 3 letters (like "Jo") isn't hidden alone, though the full name and the last name are;
    - names in a note, for people not in our contacts copy, can't be hidden;
    - Contour's own owners' names still go to Claude with names off. Ask Levi with L6;
    - the day cap can be passed by one review's cost.
- 30 Nov 2026, T2-1 (`874cd03`), built by the rules-agent.
  - Each automatic run works out how far back it looks when it starts. The numbers are rules values in `criteria.automatic_look_back`: 180 days first, then 30 (Levi's "four weeks"), and a place is new again after 60 days without a finished automatic run (TBC, in A2).
  - **Our readings (TBC):**
    - a schedule's saved `since_days` no longer counts, though `PATCH /schedules` still accepts it, so old schedules load;
    - a run of several places looks back 180 days while any of them is new;
    - a person's run doesn't count as a finished automatic run, and neither does one that failed, was stopped or was cut off. The national search ("Australia") keeps its own history.
  - **The caps don't change.** Choice 11's "US$20 and 20 companies" are the limits of a person's run. An automatic run keeps its own: US$150 and 100 companies, lowered to what's left of the round's US$150. A test shows a 180-day run gets exactly those caps.
  - The Schedules page now says "Searches Perth for the 8 main signs, looking back 180 days on its first run in 60 days, then 30 days." The Start page is unchanged.
  - **Versions:** rules a52d39beba5a (was 8cf187351a3b). The prompts are unchanged.
  - **Checks:** fast tests 3,982 passed, 45 skipped; `lead-finder forms` ok; the gates 3 passed; the Rules and Admin pages' tests pass. The Lead Finder's integration tests and `test_schedules`: 480 passed with a stand-in memory model, and the 1 failure is the older `top_up` test.
- 30 Nov 2026, T3-4's backend (`c62b619`, on `plan-v29-b`), built by the backend-agent.
  - **Call prep** adds a fresh report's facts as R1, R2 … just before the stage facts, under the same rules. A prep made with a report is marked `report_used`, and people without the Research tick never get one. Prompt version `prep-6`.
  - `GET /research/current` gains `known`: HubSpot's view first, then, for people with a Lead Finder tick, the lead card, the lease end and the size, as the Assistant's block shows them. A sure HubSpot match finds the company's reports too. The list filters by `lead_id`, for the lead card.
  - **The Assistant:** "Research Northwind" opens a fresh report first (`open_report`, with the Research tick), and a research it starts gets a report row.
  - **Two fixes:** a failure sentence lower-cased proper names ("claude's daily limit"), and a report's own page gave a 500 while its research was still running (a T3-2 bug that the e2e fake backend hid).
  - **For Al-khair:** A7 (an older prep's reuse, and who may start the Assistant's research).
  - **Not done:** the morning search-ahead preps and the meeting forms don't use the report, because no person's tick is there to check.
  - **Checks:** fast tests passed (the hook); Companies' integration 551 passed; the gates 3 passed; website 235 files, 3,654 tests.
- 30 Nov 2026, T2-3 waits for Core Signal's docs. The cloud's network refuses `docs.coresignal.com` and `coresignal.com`: the proxy answers 403, and the fetch tool can't find them. The plan says to read the docs first, so T2-3 is built last. Then the session asks, on an approval card, to allow those two hosts. Until 0032 exists, the lanes' join chains 0033 after 0031.
- 30 Nov 2026, T1-6, the Part 1 check, by a review-agent on `7986fb9`, in a clean worktree. **Verdict: ready with notes. Nothing must be fixed first.**
  - **Backend:** ruff and the format check clean (554 files); mypy clean (514 files); fast tests 3,975 passed, 45 skipped.
  - **The Lead Finder's integration tests:** 316 passed, 113 failed, 12 skipped. 112 failures are the memory model, 1 is the older `top_up` test, and the 12 skips need `COMPANIES.xlsx`. With a stand-in memory model: 428 passed, and only `top_up` failed. Part 1's own integration tests: 16 of 16. Companies: 515 passed.
  - **The contract:** the gates 3 passed. `schema.d.ts` matches a fresh run byte for byte. There is one migration head (0031), and the schema map matches it. `lead-finder forms` ok. A walk of its own found all 153 routes guarded.
  - **Website:** lint, types and prettier clean. The full suite: 230 files and 3,590 tests passed, but it exited 1 on a stray toast timer in `src/test/ui-parts.test.tsx`, a file Part 1 didn't touch; alone it passes 23 of 23. The build wasn't run (Hugging Face).
  - **Security check:** no blocker. No key, no HubSpot write, no new Claude request. A web page can only turn a lead into a Drop or skip a company before research, which spends less, never more. A stage needs a page the research really read, and a person can override.
  - **Flow trace, marking a lead:** the PATCH body matches, a Viewer gets 403, the lead's row is locked while it changes, and the counts use the list's own filters.
  - **Fixed in `3f0d18f`:** a double-click on the card's "Would call" marked the lead and then cleared it; and the Results row's mark button was 32 px tall on a touch screen, now 44.
  - **Fixed in `fac6840`, before T1-5's paid run** (the rules-agent, after T2-2):
    - The move stage isn't tied to the lead's city. Example: Northwind is a Melbourne lead, and a note says it signed a lease in Sydney; the Melbourne lead becomes a Drop. The fix: "its next office in that city" in `extract.md` and `research.md`, with a new prompt version. Whether another city's office counts is for Levi (L1).
    - `expected_move.evidence` isn't checked for emails or phone numbers. The fix: `without_contact_details`.
  - **Notes:**
    - `in_market` alone becomes a lead's strongest sign, at 10 points. "Never a main one" was read as "not in the `triggers.main` group". Growth first caps such a lead at C anyway. Ask with L1.
    - A lead that is both excluded (say, a competitor) and past the lead stage stays a Drop after an override, and a second override gets 409. This is by design, but the card says "overridden" while the lead is still a Drop. For Al-khair's look.
    - The Lead Finder's docs (LEVI.md, Criteria_v2.md and Criteria_v3.md) say 29 Nov, the cloud computer's UTC date. The plan says 30 Nov, Melbourne's. They get fixed with the next rules step.
    - Two toast timers fire after their tests end under load (`assistant/card/quick.test.tsx`, `src/test/ui-parts.test.tsx`). Both are older than this plan. A part check fixes them.
  - **Not checked here:** a real browser, the real memory model, the build and page weight, the e2e tests, PostgreSQL 18 and the paid checks (T1-5).
- 30 Nov 2026, T3-4's website (`6751589`, on `plan-v29-b`), built by the frontend-agent.
  - The company page and call prep show "Research: 3 days ago · Open" while a company's report is fresh, else "Research this company", which opens the box filled in. Only people with the Research tick see it, and for anyone else nothing is asked.
  - Call prep's R facts show as chips, and a script line whose first source is an R fact gets the Research tab's icon. A prep made before the report says "Written before the research report. Research again to use it." It never makes the prep again by itself (A7).
  - The Assistant's `open_report` opens the report. A research it starts offers "Open the report" at its end, as a quiet button, and refreshes the Research lists. Its progress stays on the run's own feed, because starting a research there still needs the Lead Finder tick (A7).
  - The lead card's "Research" tab is now "Findings", with a link to its report. The Research box lists what we know, with links.
  - **Checks:** 31 new website tests at 1440 and 390 px; the full suite 236 files and 3,685 tests, exit 0; lint, types and prettier clean; `test_serve.py` 11 passed.
  - **For the look (TBC):** where the links sit, and the new words.
  - **Not done:** while a research is running and no report is fresh, the company page and call prep still say "Research this company". The box shows that it is running.
- 30 Nov 2026, T5-4 (`ef7c228`, on `plan-v29-c`), built by the backend-agent.
  - **Filling a field:** `core/hubspot/fills.py`, a sibling of the core writer that shares its claim, step log and `core.hubspot_writes`. The preview marks each fill "write", "kept" (HubSpot has a value) or "refused" (no such field, not a choice, a bad date or number). The send reads the deal again and writes only the fields still empty, in one change, once. A field filled since the preview is held. Our copy of the deal is updated at once.
  - **The fields a fill may write** (`apps/companies/deals/fills.yaml`, TBC with Levi): next step, close date, amount, strong incumbent, second contact talked to, last connected call, deal overview, and risks and challenges. "Decision maker tagged" and "two contacts added" are left out, because a call note can't tell them.
  - **The scope:** `crm.objects.deals.write` is its own part of the Companies project, so only "Filling deal fields waits for crm.objects.deals.write." shows on the Admin page, and call notes keep sending without it. The connection check and `engine hubspot-check` list it (18 requests now). Until the scope and `HUBSPOT_WRITE_ENABLED` are both there, nothing is sent, and the answer is 409 `deal_updates_off`: "Updating deals isn't on yet. Ask your Platform admin."
  - **The routes** (behind the Deals tick; a Viewer reads only): `GET /companies/deals/{deal_id}/fills`, `POST …/fills/preview` and `POST …/fills`.
  - **"Make it a task"** goes through Today's task route, and links the task to the deal too. With only the Deals tick, a task needs a deal: without one it is 403 `feature_not_allowed`, "Your account can add a task only to a deal. …".
  - The deal review's runner stops at shutdown. This lane fixed the route guard test too, which overlaps T3-2's fix; the join keeps one.
  - **Checks:** fast tests 3,973 passed; Companies' integration 551 passed, 1 failed (`test_races.py`, a call prep race under load that passes alone 3 of 3); core's integration fails only the baseline's 20; the gates 3 passed; website types clean.
  - **TBC:** the 8 fields and their hints (Levi); the kinds of Contour's own fields in HubSpot; and a date-and-time field sent as midnight UTC shows about 11 am in Melbourne.
  - **For Al-khair:** A4 (`crm.objects.deals.write`). Whose deals a person sees limits nothing yet (L10).
  - **For T5-5:** the review routes, the owner picker for a Deals-only person (`GET /companies/team` needs the Meetings or Call logs tick), and placing T5-3's three settings in Settings.
- 30 Nov 2026, T3-5, the Part 3 check, by a review-agent on `6751589`, in a clean worktree. **Verdict: not yet; one must-fix.**
  - **Checks:** ruff, the format check (568 files) and mypy (528 files) clean; fast tests 3,868 passed, 45 skipped. Companies' integration: 551 passed, and the 1 failure is the speed test. Core, the files Part 3 touched: 527 passed, and the 1 failure is the memory model. `test_company_report.py` 8 of 8. With a stand-in memory model, every memory-model failure passes. The gates 3 passed. The contract matches fresh runs, and there is one migration head. Website: 236 files and 3,685 tests passed.
  - **Must-fix:** a HubSpot company researched from the Research tab goes to Signal Hire under its HubSpot name, even while `HUBSPOT_NAMES_TO_SIGNALHIRE_OK` is off. Its run is marked "typed", not "hubspot". The fix: mark it as from HubSpot in the run's params, and add a test with a fake Signal Hire that gets no call while both switches are off.
  - **Should-fix:**
    - Saved reports keep email addresses and phone numbers from the card's summary, signs, Why now and notes. Call prep's R facts are scrubbed, but the report page isn't. The fix: `without_contact_details` on every text in the report, and the docs corrected. They also say reports hold no person's name, which isn't true.
    - Names to Claude say two things. With names off, the Assistant (PLAN-V27) sends the rep's own words, like "north wind". The Research tab sends HubSpot's spelling, like "Northwind Pty Ltd". The fix: the Research tab sends the name in its box, as the Assistant does (`run_name`).
    - A wrong website can move a report to another company: the report is keyed by the domain or HubSpot match the research found. Then another company's call prep gets Northwind's R facts. The fix: change the key only when the found name matches the name asked for.
    - The Assistant misses a report saved with a city, because it looks the company up with no city. So "Research Northwind" offers to pay again.
  - **Notes:**
    - Only one run goes at a time (`max_concurrent_runs` 1). While any run is going, a Research start gets "A run is already going. Wait for it to finish, or stop it, then start this one." A Research-only person can't stop a run, so the box needs words of its own.
    - With a limit of 2 or more, two starts of one company at once could both pay, because the start has no lock.
    - Research-only people see HubSpot's view of a company (in HubSpot, an open deal, last worked), and its HubSpot name by id, without the Companies tick. For Al-khair's word.
    - `engine/AGENTS.md` still says "The core doesn't change.", which `AppSpec.run_finished` makes untrue (M4).
- 30 Nov 2026, T2-2's backend (`24e65b5`), built by the rules-agent.
  - **The industries** (`queries.yaml`, TBC with Levi, L4): energy transition, defence and critical minerals (`hot_industry_growth`'s three), then engineering and technical services, and technology and telecommunications. The last two are priority sectors that are tier 1 in the Target Customer Profile, and they hire as their project pipeline grows. Each has 4 roles, our draft.
  - **The searches** use `{industry}` and `{roles}`, like "Perth defence company hiring systems engineers, software engineers, cleared project managers or test engineers 2026". Each looks for `fast_growth`. Start-up refuses a wrong list, a wrong placeholder, or more than 5 industries.
  - **A run's industries:** each picked industry is one more discovery search in each place, in sweep 1, after the signs. When they don't fit the run's search cap, the last ones in the list are left out, and the feed and the estimate say which. Automatic runs use all 5. A person's run searches the ones they pick, and none at first.
  - **Open roles:** the research asks how many open roles a company advertises, from its careers page or public job boards, with the link and the date (`open_roles`, in the second answer form, now 6,175 characters). It changes no result or score yet. A later step could use it for Levi's hiring surge: open roles of 25% or more of the local staff.
  - **Versions:** rules 4ecd1215fd3b, research c70330255381, extract bb5a6c5f9270, discover 333fea3f2f0e. Why now is unchanged.
  - **Checks:** fast tests 4,011 passed, 45 skipped; `lead-finder forms` ok; the gates 3 passed; website types clean. The Lead Finder's integration tests, schedules, the contract routes and the e2e server: 493 passed with a stand-in memory model, and the 1 failure is the older `top_up` test.
  - **An older flaky test:** `test_sweeps.py::test_a_resume_in_the_middle_of_sweep_3_starts_at_sweep_3` fails about 1 run in 3 when its whole file runs, before this change too. It always passes alone.
  - **For Al-khair:** the industry searches' cost, in A2.
- 30 Nov 2026, T1-6's two rules fixes (`fac6840`), by the rules-agent.
  - **The move stage is the lead's city's.** The prompts ask about "its next office in that city", and say a lease signed in Sydney says nothing about its Melbourne office. A code check in `sources.py` also marks the stage unknown when its evidence names only other places from the rules, like the Property Daily path's city check. When unsure, it keeps the lead. A note that names no city still counts (TBC with Levi, L1).
  - The move's evidence goes through `without_contact_details`: an email becomes "[email left out]", a phone "[number left out]".
  - **An older gap, not changed here:** the card's other free text is never checked for emails or phones: talking points, fitout contractors, the Contour angle, a dampener's evidence and "can reverse", the summary and opening line, a sign's "what happened", a booster's evidence, and the industry and owner values. T3-5's fixes scrub the research report, which copies most of them.
  - This plan's entries in LEVI.md and the criteria docs are dated 30 Nov 2026 now.
  - **Versions:** rules 744a82796727, research 7afc736dd0b7, extract 9ea5a6bdc82a. discover and why are unchanged.
  - **Checks:** fast tests 4,019 passed, 45 skipped; `lead-finder forms` ok (the second form 6,188 characters); the gates 3 passed. The Lead Finder's integration tests: 458 passed with a stand-in memory model, and the 1 failure is the older `top_up` test.
- 30 Nov 2026, T2-2's website (`85b43d8`), built by the frontend-agent, and the left-out line's words (`54bf4ba`).
  - The Start page has an optional "Industries" box under the signs: one tick box per industry, the roles it hires as a hint, and none ticked at first. The picks go to the run in the rules' order, and a 422 on them shows under the list.
  - The estimate's "Left out …" line shows in the cost box before a start. Its names are now parted by semicolons, since a label can hold "and".
  - The run page lists the run's industries under "What it looked for". The card's Facts tab has an "Open roles" row with its link and date, "None advertised" for zero, and no row on an older card.
  - **Checks:** the full website suite 231 files and 3,618 tests; lint, types and prettier clean.
  - **For the look (TBC):** the box's words and place; tick boxes rather than chips. On a phone, the cost box with the left-out line sits below the form, so a person can start from the bottom bar without seeing it, as with every estimate note today.
- 30 Nov 2026, **Part 3 joined `plan-v29`** (`24cb148`), from `plan-v29-b` (T3-1 to T3-4).
  - The merge had no conflicts. Migration 0033 now follows 0031 (it followed 0030 on its lane), so there is one head. It moves after 0032 when T2-3 lands. SCHEMA-0033.md is drawn again, with its changes since 0031.
  - **Checks on the joined code:** the website's lint, types and 3,720 tests; the gates; and 140 integration tests where the lanes meet (research, lead marks, past the lead stage, competitors, the run watchers, the route guards and ticks).
  - `plan-v29-b` goes on with Part 4, and joins again after it. T3-5's fixes are built on `plan-v29` itself.
- 30 Nov 2026, T5-5's backend (`b7b7d7c`, on `plan-v29-c`), built by the backend-agent.
  - Five routes behind the Deals tick (a Viewer reads): the owner picker, the list of active deals, one deal, and the review's start and read.
    - The owner picker is a small route of its own (`GET /companies/deals/owners`, Me first), which is safer than opening `GET /companies/team`: that one lists every active owner with their account status, and has its own Viewer rule.
    - The list is red, then amber, then green. Within a colour, more flags come first, then the more important top flag, then the sooner close date, then the name (TBC).
    - One deal has its facts, the 8 checks, the playbook's missing fields and next steps, its review and fills, and the previous and next deal for J and K.
  - **Reading a deal never starts a paid review,** because the website fetches pages ahead when a pointer rests on a link. The page starts it with a POST once it is open, and reads it every 2 seconds until it is ready.
  - Whose deals a person may see is one check, `may_see_deal`: everyone's for now (L10).
  - The e2e fake backend has three made-up deals, red, amber and green, and two made-up owners.
  - **Checks:** fast tests 3,973 passed; Companies and e2e integration 569 passed, 1 failed (the memory model); the gates passed.
  - **TBC:** the order within a colour; the speed on the real copy (the list is worked out whole on each request), to measure at the laptop in T5-7; and a review on each J or K step costs US$0.02, so the page waits about 2 seconds before it starts one.
  - **For T5-6:** Today's nudges use the Companies page's stage rule, not HubSpot's closed flag, so T5-6 must pick one. "Not now" needs a new table. Voice's `open_deal` has only the list's word search so far.
- 30 Nov 2026, T4-1 (`5e5f042`, on `plan-v29-b`), built by the backend-agent.
  - **Who is covered:** each owner with a HubSpot user and the Research tick, so the scan doesn't pay for lists nobody can open (an addition to choice 23, recommended).
  - **The free pass** ranks with no Claude request, from our copy: a lease ending in 1 to 3 years (for owners with a Lead Finder tick, as on the Assistant's card), a fresh report's signs, and the company's own changes. Headcount growth isn't used yet: Signal Hire keeps one count with no history, and Core Signal is T2-3.
  - **The news pass** asks one short question per company, with at most 2 web searches and no page reads, only while `HUBSPOT_NAMES_TO_CLAUDE_OK` is on. It keeps a news item only when its link is a page the search returned, from the last 30 days, with no email or phone. It stops at the month's cap or the daily limit, and checks a company once a month.
  - **"Jump on this now"** is a new top leader, or a strong growth sign or merger, from the last 14 days. A pick needs at least one change. The picks are saved per owner and month.
  - **The job** `companies.account_scan` runs every Monday at 7:00, off by default, and skips a finished month, so it acts as "the first Monday". A scan cut short by the daily limit carries on the next Monday.
  - **Tables:** migration `0034_v29_account_picks` adds `companies.account_scans`, `account_news` and `account_picks`. Admin's Data tab lists them.
  - **Settings** (Platform admin only): `account_scan_cap_usd` US$40 (0 to 200), `account_picks_per_owner` 50 and `account_news_per_owner` 150.
  - **Routes:** `GET /companies/accounts/picks` (the Research tick; a Viewer may read), and a `worth_a_call` filter on the Companies list. No route starts a scan: the Platform admin's "Run now" on Schedules does.
  - **Checks:** fast tests 3,899 passed; Companies' integration 572 passed; core fails only the baseline's 20; the gates 3 passed; website 236 files and 3,685 tests.
  - **TBC:** every number (the points, 14 days, 30 days, 1 to 3 years, 150, 50, US$40, about US$0.05 a check, and US$0.20 kept free under the cap). One check runs at a time, which may take hours for several people; T4-3 measures it.
  - **For T4-4's security check:** a news page can sway the "strong" flag. That can only change the order, never take an action.
  - **Recommended:** Today's "Worth a call this month" reads `GET /companies/accounts/picks?limit=5`, not a new part of the Today answer.
- 30 Nov 2026, `plan-v29` merged into `plan-v29-b` (`eecaa9e`), so Part 4's screens are built on the latest code. No conflicts. The chain there is 0030, 0031, 0033, 0034, with one head, and SCHEMA-0034.md is drawn again with 0031's column.
- **Next:**
  - T3-5's fixes, here;
  - T4-2's screens, on `plan-v29-b`;
  - T5-5's website, on `plan-v29-c`;
  - T5-6's backend, in `.worktrees/review-b`, from `plan-v29-c`;
  - T2-3 waits for Core Signal's docs.
- 30 Nov 2026, T4-2 (`65db8e0`, on `plan-v29-b`), built by the frontend-agent. It waits for Al-khair's look.
  - **Companies:** a "Worth a call" chip, for people with the Research tick: only my picked HubSpot companies. An old link without the tick asks for the plain list. When it is the only filter and nothing is picked, the list links to My accounts.
  - **Research:** Reports and My accounts are tabs. My accounts opens with the answer ("3 companies worth a call in November 2026. 1 to jump on now."), then the scan's own words and the next scan's day. Each row has its rank, the Jump badge, the city, staff and last activity, and every reason with its source, day and link. Company names link only with the Companies tick.
  - **Today:** "Worth a call this month", my top 5, comes last, with J, K, L and V working on its rows. It hides when the list is empty or can't load.
  - **Settings:** the scan's cap goes under Money, and its two numbers under Research.
  - **Checks:** the full website suite 242 files and 3,800 tests; lint, types and prettier clean; `vite build` passes, and the new words sit in a 1.2 kB chunk that the first visit doesn't load.
  - **For the look (TBC):** My accounts at 390 px, the badge and the reason icons, the two tabs, Today's part placed last, the filter as a chip, and every new word.
  - **Not done:** there is no month picker (another month only through the address), and the e2e fake backend has no sample picks.
- 30 Nov 2026, T3-5's fixes (`fddb510`), by the backend-agent. Each new test fails without its fix.
  - **Signal Hire (the must-fix):** a run of a HubSpot company from the Research tab, or from the Assistant, which had the same leak, is now marked as from HubSpot. Signal Hire keeps to its own switch, and the company is still researched, as choice 17 asks. A recording fake Signal Hire got 4 calls before the fix and 0 after, while a typed company still reaches it.
  - **Contact details:** every text in a saved report goes through `without_contact_details`; links and dates stay. The docs no longer say a report holds no person's name.
  - **Names to Claude:** the Research tab sends the name in its box, as the Assistant does, and HubSpot's spelling only while names are on. The report keeps our copy's name and key.
  - **The key:** a found website or HubSpot match changes a report's key only when its company's name matches the name asked for. A domain's owners are the HubSpot companies in our copy with it. A research typed under another name (like "NW Logistics" for "Northwind Logistics Pty Ltd") keeps its name key, even when its website is right.
  - **A name asked with no city** opens a report saved with a city. A HubSpot company keeps its own city, so call prep never gets another city's report.
  - **Busy:** a start while another run is going says "Research is busy. Another research is running. Try again in a few minutes." (409 `run_already_active`).
  - **For Al-khair:**
    - A lead from such a research acts like a watchlist lead: on its card, Research again and Why now wait for the names switch, and Results lists it under HubSpot.
    - With names off, a HubSpot company's run still gets its city from our copy, since a city isn't a name.
  - **Checks:** fast tests 4,076 passed, 45 skipped; the gates 3 passed; the Companies research tests 114 passed; the Lead Finder's run tests pass apart from the memory model and the older `top_up` test.
  - **Found, older:** the contract gate fails when it runs in the same pytest run as `tests/companies` or `tests/e2e`, because a `confidence` list's order follows whichever model Pydantic sees first. Run the gates alone, as their conftest says.
- 30 Nov 2026, T5-5's website (`898cb93`, on `plan-v29-c`), built by the frontend-agent. It waits for Al-khair's look.
  - **The list:** an owner picker (Me first, then teammates, then Everyone, with counts). An empty Me waits for the picker, so "No active deals." never flashes. Deals are red, then amber, then green, with each one's top flag and step, and J, K and Enter.
  - **A deal's page:** its facts, the 8 checks, what's missing, the next steps and its review. The review starts once the page has been open 2 seconds (`REVIEW_DELAY_MS`, TBC), so stepping through deals doesn't pay for each. It is read every 2 seconds until it is ready.
  - **Fills and "Make it a task":** a preview, then the 5-second hold with Undo, then the send, with Copy while updating deals isn't on. J, K and Next deal replace the history entry, so Back reaches the list in one step.
  - The three deal review settings are in a Deals group in Settings. On this branch the menu is Companies, Deals, Assistant, Lead Finder; Research goes before Deals at the join.
  - **Checks:** the full website suite 236 files and 3,639 tests; lint, types and prettier clean.
  - **Size:** the first visit grew by 3.8 kB gzip (244.2 to 248.0 kB), mostly the bundler moving shared parts into files of their own. Opening the list adds 35 kB, and a deal page 18 kB. For a speed check (TBC).
  - **For the look (TBC):** the 2-second wait and the review's states, the rating colours (Terracotta, Ochre and Olive, while DESIGN.md keeps colour for results), the words, and the owner column only for Everyone.
  - **Not done:** the old `/deal-review` address now shows Not found (a redirect would be one route), and the e2e tests in a real browser.
- 30 Nov 2026, T5-6's backend (`ebff683`, on `plan-v29-c`), built by the backend-agent in a spare worktree and carried over.
  - **Today** keeps "Deals that need a nudge" and adds `deal_steps`: my active deals with a check to act on, each with its top check and one action, like "Call the CFO: not contacted for 3 months", red first, at most 10. Only with the Deals tick, never for a Viewer.
  - **The rules:** the new lines follow the Deals tab's rule (HubSpot's closed flag, choice 30), and the nudges keep the Companies page's (TBC, L7). A deal whose close date passed can show as both a nudge and a red line; the website hides the nudge then (TBC).
  - **"Not now"** hides a line, not the nudge, for 7 days, for that person, with Undo. Its table, `companies.deal_not_now`, is in `0035_v29_deals`. With sign-in off, "Not now" is shared.
  - **Voice and typing:** "What's next on the Northwind deal?" opens the deal through a new command action, `open_deal`, with no Claude request for plain words. Several deals ask which, red first. It needs the Deals tick. It never asks HubSpot's own search, so a company only HubSpot has has no deals in our copy yet. The command's prompt is `assistant-5`.
  - **Checks:** fast tests passed (the hook); Companies' integration 577 passed, and the 1 failure is the speed test on a new database; core fails only the baseline's 20; the gates 3 passed.
  - **TBC:** 7 days, 10 lines and 5 choices; which phrasings skip Claude; the call-or-to-do rule for tasks; and the words.
- 30 Nov 2026, T4-4, the Part 4 check, by a review-agent on `65db8e0`, in a clean worktree. **Verdict: ready with notes. Nothing must be fixed first,** but S1 and S2 before the scan is switched on or T4-3 runs.
  - **Checks:** ruff, the format check (592 files) and mypy (550 files) clean; fast tests 4,093 passed, 45 skipped. Companies' integration: 580 passed, 0 failed. Core, the 17 files Part 4 touched: 487 passed; 1 memory-model failure, and 1 order effect (`test_guards.py` fails only when fast and integration tests share a process). The gates 3 passed. The contract matches fresh runs byte for byte, there is one head (0034), and the schema map matches. Website: 242 files and 3,800 tests passed; `vite build` passes.
  - **Schema map:** a newly migrated database lacks the 4 `langgraph.*` tables that the run engine makes at start-up. Make them the way the backend does before drawing a map.
  - **Should-fix:**
    - **S1:** two starts at once can run two scans and pay twice, because the start checks "running" and then waits on the database before making its task. Case: Run now in two tabs, or at 7:00 as the schedule fires. Fix: a lock around the check and the start.
    - **S2:** with sign-in off, Run now counts as a start on time (every request has no user), so at the laptop it is skipped once a month is done. Fix: a `by_hand` field on the core `JobContext`, a one-field core change with a default, for Al-khair's look.
    - **S3:** a report sign's words reach the picks without the email and phone scrub. Fix: scrub them, as the news path does.
    - **S4:** an answer that doesn't fit its form is saved as "nothing found", and the paid company isn't asked again that month. Fix: retry once, then mark it unknown, as engine/AGENTS.md's "Working with Claude" says.
  - **Notes:**
    - Two Contour accounts linked to one HubSpot owner share its picks. If either has the Lead Finder tick, a lease end shapes the list for both, though the other never sees that reason. `all(...)` instead of `any(...)` would be stricter (for Al-khair).
    - The words promise "first Monday of next month" even when the daily limit cut a scan short; it carries on next Monday then.
    - News reaches the picks only when the whole news pass ends, so on a first Monday the list may show only leases and reports for hours. A lowered cap applies from the next start.
  - **Security:** HubSpot names go to Claude only in the news pass, and only while `HUBSPOT_NAMES_TO_CLAUDE_OK` is on. A web page can sway an item's words, day and "strong" flag, which changes only the order and the badge, never a write, a run or a spend. Each person sees only their own owner's picks, and only the Platform admin can start a scan.
- 30 Nov 2026, T5-6's website (`464329d`, on `plan-v29-c`), built by the frontend-agent.
  - **Today's Deals part** shows the lines before the nudges: the action in bold, then company, deal and stage, then the rating with the check's words. Its buttons are Make it a task, Open deal (the main one, on Enter) and Not now. A deal with a line isn't nudged as well (TBC).
  - **Not now** takes the line off at once, with Undo. A refusal brings it back with the server's words.
  - **Voice and typing:** "What's next on the Northwind deal?", typed or said, opens the deal when the answer is sure. Otherwise a card asks which deal: up to 5, red first, with arrow keys and Enter.
  - **A fix to T5-5:** after "Make it a task", Today is now read again. It refreshed call prep's cache instead.
  - **Checks:** the full website suite 238 files and 3,694 tests; lint, types and prettier clean. The first visit is about the same (253.9 to 254.3 kB gzip).
  - **For the look (TBC):** the Deals part's layout and buttons at both widths, the "which deal?" card, the words, and the task's body (the check's words).
  - **Ideas, not built:** "Open in HubSpot" on a line, an N key for Not now, and the deal page telling the voice bar its company.
- 30 Nov 2026, T4-4's fixes (`040d5fe`), by the backend-agent.
  - **S1:** the scanner checks for a running scan and starts its task inside one lock, so two starts at once give one scan and one spend. The test fails with the lock taken out.
  - **S2:** the core `JobContext` gains `by_hand` (default False), set only by Run now, and the scan reads it. Run now with sign-in off now runs, and a start on time still skips a finished month. A one-field core change, for Al-khair's look at M1.
  - **S3:** a report sign's words are cleaned of emails and phones inside `sign_reason`, so every caller gets it.
  - **S4:** an answer that doesn't fit is asked once more within the cap, with call prep's retry line, then saved as unknown, never as "nothing found". The list says "The news of 2 companies couldn't be read, so the next start asks again." The month isn't done then, so the next start asks only those companies and any not yet checked. New columns `account_news.answered` and `account_scans.news_unknown` went into 0034, which isn't deployed. A database already at the old 0034 needs remaking.
  - "First Monday of next month" shows only when a month is done for good.
  - **Still true:** with sign-in off, My accounts says "Nobody is signed in", so T4-3 reads its counts from the Data tab (the scans, news checks and picks tables).
  - **Checks:** fast tests 4,094 passed; Companies' integration 585 passed, and the 1 failure is the speed test on a new database; core schedules and lanes 96 passed; the gates 3 passed.
- 30 Nov 2026, **Part 4 joined `plan-v29`** (`994a2eb`), from `plan-v29-b` (T4-1, T4-2 and the fixes). No conflicts. The chain is 0030, 0031, 0033, 0034, with one head, and SCHEMA-0034.md matches a database migrated afresh. **Checks on the joined code:** the website's 3,800 tests, the gates, and 270 integration tests where the parts meet (My accounts, research, the Companies routes, schedules, route guards and ticks, fixtures and migrations).
- 30 Nov 2026, T5-7, the Part 5 check, by a review-agent on `464329d`, in a clean worktree. **Verdict: ready with notes. Nothing must be fixed before the join,** but S1 before the first paid deal reviews (M2).
  - **Checks:** ruff, the format check (593 files) and mypy (550 files) clean; fast tests 3,999 passed, 45 skipped. Companies' integration: 578 passed, 0 failed. The 37 core files Part 5 touched, with every HubSpot sync and writer test, and `test_serve.py`: 978 passed, and the 2 failures are the memory model. The gates 3 passed; the contract matches fresh runs (8 new routes, 27 new schemas); one head (0035); the schema map matches. `deal_check.py` on 3 made-up deals with names and a phone number printed counts only. Website: 238 files and 3,694 tests passed; `vite build` passes.
  - **Should-fix:**
    - **S1:** the review keeps any email address or phone number that Claude writes itself, in "This week", the next steps and the suggested email. Case: a call note says "jo [at] northwind [dot] com", which the input scrub misses. Fix: scrub the answer too, as the pre-read and call notes do.
    - **S2:** accounts marked "No HubSpot user" see "Open in HubSpot" on deals, and "Make it a task" is always refused for them with words they can't follow. Fix: hide the links, and offer only Copy.
    - **S3:** after "Update HubSpot", the list and Today show the old rating until they are read again.
    - **S4:** a review start that fails for a passing reason, like a busy database, has no Try again.
  - **Notes:**
    - The search box takes 200 characters, but the route 100.
    - **L10:** the task route doesn't ask `may_see_deal` for a deal; it needs that check once Levi answers.
    - **L6, known limits:** while contacts aren't copied (A4), only the company's names are hidden. A person's name in a call note or the next step, and our owners' names, still reach Claude, as in call prep.
    - **Speed:** every deal page, each J or K step, the prefetches and Today work out the whole list. 1,501 made-up deals took 123 to 279 ms a pass here. Measure on the laptop's copy (T5-7).
    - **For Al-khair's word:** Deals-only people see company names, contacts and what the calls say, through the review, without the Companies or Call logs tick, like T3-5's Research note.
    - An older test fixture name, "Vitera Pty Ltd", isn't a "Sample …" name, and it isn't confirmed whether it is a real company. Rename it at a tidy-up.
    - **For the look:** the rating uses the result colours, and the deal page has no Navy button (DESIGN.md's checklist, item 9).
  - **Not confirmed in real HubSpot:** whether reading deal-to-contact links needs the contacts scope, and whether linking a new task to a deal needs a deals scope.
- 30 Nov 2026, T5-7's fixes: `10a2778` (website) and `ce21ba7` (backend), by the frontend-agent and the backend-agent.
  - **S1:** the deal review's answer is scrubbed before it is cut, saved or shown, in "This week", the next steps, what's missing and the email.
  - **The input scrub,** shared by call prep, call notes, the pre-read and the review, now also blanks an email written with "[dot]" or "(dot)", like "jo [at] northwind [dot] com". Ordinary brackets and the word "dot" stay. "Meet at 10 (dot) 30" is blanked, the safe side the code chooses.
  - **S2:** an account with no HubSpot user sees no HubSpot link on a deal (the deal, its calls, the review's call chips, the task), and no "Make it a task". It gets Copy the email, with a line saying why. The server already leaves Today's Deals part out for such accounts.
  - **S3:** after "Update HubSpot", the Deals list and Today are read again.
  - **S4:** a review start that fails for a passing reason offers Try again; a 403 or 409 doesn't, and a 404 does (TBC).
  - **N1:** the search box takes 100 characters, as the route does.
  - **N7:** no Navy button on the deal page, since no action is clearly its main one. If Al-khair sees the page as a queue, "Next deal" in Navy would fit DESIGN.md's "the next step" (TBC).
  - **Not changed:** the Data tab's own masking rule (`core/data/masking.py`) takes neither "[at]" nor "[dot]".
  - **Checks:** all of `tests/companies` 1,084 passed; fast tests 4,012 passed; website 238 files and 3,704 tests.
- 30 Nov 2026, **Part 5 joined `plan-v29`** (`669c9ed`), from `plan-v29-c` (T5-1 to T5-6 and the fixes). **All five parts are on `plan-v29` now.**
  - 23 files conflicted, and every one keeps both sides' features. Most were lists both lanes added to: the table lists, the Data tab, the Companies project's checks and stops, the spend labels, the e2e fake backend, and engine/AGENTS.md.
  - **The chain:** 0030, 0031, 0033, 0034, 0035, with one head. SCHEMA-0035.md is drawn again from a database migrated afresh, and checks.
  - **The menu** is Companies, Research, Deals, Assistant, Lead Finder (TBC with Levi, L11).
  - **Today** shows the deal lines, then the nudges (without the deals that have a line), then "Worth a call this month".
  - **Settings** has a Research group (reuse days, research style, the picks and news per owner), a Deals group (the review's three), and the scan's cap under Money.
  - **The route guard test** keeps the stricter walk: every route served, never fewer than 152.
  - **Checks on the joined code:** ruff, format (624 files) and mypy (579 files) clean; fast tests 4,261 passed, 45 skipped; the gates 3 passed; Companies' integration 1,196 passed, 0 failed; core's touched files pass but for the memory model; the website's lint, types and 3,945 tests (one known toast-timer flake under load, which passes alone).
- 30 Nov 2026, the environment. Al-khair approved a new personal environment, "contour": limited network with package managers, plus `docs.coresignal.com` and `coresignal.com`, and the plan's setup script. This session moved onto its network. Its setup script didn't run here, so it is unproven until a new session starts on it. The push still gets 403.
- 30 Nov 2026, T2-3 (`76ded5f`), built by the backend-agent. **Built, but off:** it needs `core_signal` in `size.growth_sources` (the list is empty) and `CORESIGNAL_API_KEY` (not set). No key was used, and Core Signal's API was never called.
  - **Core Signal's docs** (docs.coresignal.com and its pricing page, read on 30 Nov):
    - **The address and key:** `https://api.coresignal.com/cdapi/v2/...`, HTTPS only, with the key in an `apikey` header.
    - **The call we use:** Enrich, `GET /company_multi_source/enrich?website=...`, which finds a company by its website. `bundle=` and `fields=` choose what comes back. A field outside the chosen bundles gets a 400.
    - **Not used:** Collect (by Core Signal's id or name), free searches that return ids only, the Historical Headcount API (10 credits a record, "Contact sales") and the Jobs API (1 credit a job, records from May 2025).
    - **Fields:** the headcount now (`employees_count_change.current`), its change over 12 months (`change_yearly`, and in per cent), a count for each month over 3 years (`employees_count_by_month`), and the job ads open (`active_job_postings_count_change.current`). A headcount is the people a professional network lists at the company, not its real staff.
    - **Credits:** only an answer with status 200 is charged. Searches, empty results and failures are free. Each answer gives the balance left. A company record costs 10, plus 4 for the first bundle, so our call costs 14.
    - **Plans a month:** a 7-day free trial (2,000 credits); Mini US$49 (2,500); Starter US$199 (12,000); Pro US$499 (35,000); and up to Elite US$5,000 (10 million). Credits last 30 days. Mini covers about 178 companies a month, about US$0.27 each.
    - **Limits:** 5 requests a second on the trial, Mini and Starter, with a 429 past that.
    - **L5's "premium plan":** the 12-month change and the monthly counts are in the Growth Signals bundle, on every plan from Mini. T2-3 uses that bundle, not the Historical Headcount API.
    - **Not in the docs (TBC until there's a key):** whether every plan's key returns this bundle; what Enrich answers for a website it doesn't know (the code reads a 404 as "not known"); whether a request that timed out is charged; and how many Australian companies have growth data.
  - **What it does:** for a company with a known website that didn't come from HubSpot, the research asks Enrich for the core record and the Growth Signals bundle. Only the bare domain is sent, never a name. `fields` names only what the code reads, so no phone, email or person comes back. The answer is saved for a month (`lead_finder.coresignal_details`, migration `0032_v29_coresignal`), so a company is paid for once a month. A re-fill reads saved copies only.
  - **On the card:** `growth` has the two counts, the change in per cent and the job ads open, with Core Signal as the source and the day it was read. The code adds `fast_growth` when the headcount grew 20% or more in 12 months, or there are 10 or more job ads open (`size.growth_numbers`, TBC with Levi). A record whose name isn't the company's isn't used.
  - **Brakes:** a run's companies share one credit meter of 280 credits (`CORESIGNAL_MAX_CREDITS_PER_RUN`), which is 20 companies (A2). A timeout isn't asked again, and its credits stay counted. Any other failure gives them back. A failure is a line in the card's problems, and never stops a lead or a run.
  - **Also changed:**
    - `.do/app.yaml` gets one comment line for the new key, which its test asks for. Nothing about the deploy changes.
    - The Rules page has words for the two new keys.
    - The criteria docs (version 2, item 11; version 3, question 14) and LEVI.md's L5 have the questions.
    - The rules version moves from `744a82796727` to `aef4c2e9fd23`. No prompt changed.
    - The chain is 0030, 0031, 0032, 0033, 0034, 0035, with one head. SCHEMA-0032.md is new, and 0033 to 0035 are drawn again with the new table.
  - **Checks:** ruff, format and mypy clean; fast tests 4,323 passed, 45 skipped; the 82 Core Signal tests (20 with the database) pass; the gates 3 passed, twice. The integration folders fail only as before: the memory model, `COMPANIES.xlsx`, the older `top_up` test and the speed test on a new database. The contract matches a fresh run, and the website passes its types and its 3,945 tests in 251 files.
  - **Not done (TBC, for a later plan):** the website doesn't show `growth` yet; My accounts' free pass doesn't read the saved numbers; there's no Health row and no sample in the e2e fake backend; and `rejudge` keeps a saved sign when the numbers change later.
- 1 Dec 2026, T2-4, the Part 2 check, by a review-agent on `2186654`, the whole branch (58 commits after `master`'s `9e66833`), in a clean worktree. **Verdict: ready with notes. Nothing must be fixed.** Its should-fix and one note are fixed in `a18ccd3`.
  - **Backend:** ruff, the format check (632 files) and mypy (586 files) clean; fast tests 4,323 passed, 45 skipped.
  - **Integration, one folder at a time:**
    - Lead Finder: 355 passed, 115 failed, 12 skipped. With a stand-in memory model (a scratch plugin, no change to the repo), 114 of the 115 pass; the last is the older `top_up` test. The 12 skips need `COMPANIES.xlsx` or the HubSpot export.
    - core: 728 passed, 20 failed (10 the memory model, 10 `COMPANIES.xlsx`). Companies: 643 passed, 1 failed (the speed test on a new database, 502 ms against 300). e2e: 2 passed, 1 failed (the memory model). The gates 3 passed.
  - **PLAN-V27's replay test** (`test_quiet.py`): 21 passed, with all 5 limits. `lead-finder forms` ok.
  - **Website:** lint, `tsc -b`, 3,945 tests in 251 files and `vite build` pass. The first visit is 251 kB of JavaScript and 25 kB of CSS, gzipped.
  - **The contract** matches fresh runs byte for byte. One migration head (0035), with the chain 0030 to 0035. The schema map matches a database migrated afresh.
  - **Each "Done when" of T2-1 to T2-3 has a passing test,** named in the review. T2-3's Log bullet was checked by eye.
  - **Flow trace:** no gap from the Start page's industries to the searches and the feed, in the automatic look-back, or from Core Signal's fake to the card.
  - **Security:** no key in git or in the logs. Core Signal gets only a bare domain, never for a HubSpot company, and no retry after a timeout. The industry searches take their words from the rules only. A web page can only leave a company out, or add an open-roles number with the page it read. No new package.
  - **Fixed (`a18ccd3`):** engine/AGENTS.md said a schedule's saved look-back counts, and didn't say automatic runs search all 5 industries. A new test shows no database connection is held while Core Signal answers; it fails without the code's rollback.
  - **Notes, none blocking:**
    1. **The industry searches tag each company they find with `fast_growth`** (`queries.yaml`), a very high sign worth 25 points since T1-3. A company one job ad found starts with it (L4, T1-5).
    2. **The look-back's gap (T2-1):** a place last searched 31 to 60 days ago gets 30 days, so the days between are missed (A2).
    3. **Core Signal, before it is on (L5):** it retries a 502 or 504, as Signal Hire does. If such an answer were charged, one company could cost 42 credits while the meter counts 14. The `fields` list and reading `change_yearly` as a head count aren't checked against a real answer yet: check the first real answers by hand.
    4. **For T2-2's look:** the run page lists every industry asked for, even ones the search cap left out (only the feed says which). A Start page left open across a rules change can show raw ids in an error ("Choose from: energy_transition, …").
    5. **The replay test covers PLAN-V27's rule only,** not this plan's leave-outs (past the lead stage, competitors). "New leads never go down" stays with T1-5.
  - **Names:** no real person or client. Unsure, all older than this plan: SEEK, a real job board named as a source (the industry searches use it too), "Vitera Pty Ltd" (T5-7's note) and "ABC Logistics". Test websites are made-up names on `.com.au`, and no test calls them.
  - **Not checked here:** a real browser, the real memory model, PostgreSQL 18, Core Signal for real and the paid checks. M1 runs the first three at the laptop.
- 1 Dec 2026, **where the cloud build stopped.** Every step that doesn't need Al-khair is built, checked and ticked: 18 of the 27 steps in Parts 1 to 5. The other 9 are built and wait for him (see the Progress line). The code's newest commit is `a18ccd3`, on `plan-v29`, on this cloud computer only: the push still gets 403 (S0).
  - **Still open from the checks:** the two older toast-timer flakes (T1-6's note) weren't fixed. They passed in the last two full runs.
  - **The cloud's own tokens** (GitHub, Google Cloud, AWS) were never used or printed. No Contour key showed up.
- 1 Dec 2026, **S0 done.** Al-khair reconnected GitHub, and the push worked: `plan-v29` is on GitHub at `64cfe1f`, with all 60 commits. Nothing else changed.
- 1 Dec 2026, **M1, the merge, in the cloud.** Al-khair asked for the merge from the cloud session, and chose to run the checks the cloud can run first.
  - **The merge check:** both side branches are fully in `plan-v29`; every worktree is clean; no package changed; no secret, `COMPANIES.xlsx`, `plan/shots/` or `plan/PLAN-V1.md` in any commit; every commit names PLAN-V29. One migration head (0035), the contract and the schema map match (T2-4). The first visit is 251 kB of JavaScript gzip in 55 files and 25 kB of CSS, from 244 kB in 41 files on `master` (`bundle-report.js` on both). Every step is ticked or built and waiting: a look (T1-4, T3-3, T4-2, T5-5), an answer (T1-1, A6), or the laptop's real-data and paid checks (T1-5, T3-6, T4-3, T5-7). Like PLAN-V22, they stay open after the merge.
  - **A design and docs review (review-agent): ready with notes.** Fixed in `7b4cafc`: call prep told Claude each research sign was "a sign of an office change", though most are growth now; the Deals tab's lower-case field names, its 40 px buttons on a touch screen, and "Open in HubSpot" as a small text link; the deal review's US$ cap outside Money. The docs: engine/AGENTS.md, DESIGN.md (the 5-second hold, the menu, the first visit's size), PREP.md (research in call prep) and the plan list in AGENTS.md.
  - **A real-browser pass as a rep, a Staff member without the Lead Finder, and a Viewer (simulator-agent),** at 1440 and 390 px, Today from 1024 to 1920 px, dark mode and keyboard only. Every role limit held, in the browser and on the server. Two blockers, both fixed:
    - Today's deal lines were squeezed into a column too narrow to read at laptop widths (`d96bea3`).
    - The Research box said "No research yet" for a HubSpot company that had a report, when no city was typed (`07b07d3`). For Al-khair: a report saved by name only, with no city, HubSpot id or website, no longer shows in the box, as on the company page and in call prep.
  - **Also fixed (`d96bea3`):** focus goes back to the button when a deal dialog closes; long sign names wrap on a phone; and "Not now" on Today now says "Step hidden for 7 days", since the deal can still show as a nudge.
  - **Not fixed: a HubSpot client's report says "Drop · Discard · 0" with no reason,** because the report has no field for it. The fix: `CompanyReport.reason`, filled by `card_report` as Results' reason (`reason_of`), then shown beside the verdict (TBC, a later plan). Reports already saved would have none until researched again.
  - **Checks after the fixes:** fast tests 4,323 passed; the research tests pass; the gates 3 passed; the website's lint, types and 3,955 tests in 252 files.
  - **For the look (TBC):** Today's rows now put their buttons beside the words only when their own card is wide enough (20rem for one button, 36rem for two or three), a new pattern that could become a DESIGN.md rule; two "Research again" buttons do different paid things (call prep's script, and the Research tab's new research); the deal page's sources show as bare codes ("F9", "C1"); "Contacts: 3 contacts" beside "HubSpot's contacts aren't in our copy yet"; "Update HubSpot" stays after the field is written; Home's Deals card has no numbers; on a phone the Deals list shows only Deal and Rating; report dates read "2026-09-20"; on a phone the toast after a mark covers the mark buttons; after a 503 the box and the list wait about 10 seconds, then say "Try again in a minute" twice.
  - **Speed (TBC):** the Results row's mark menu opened in 64 to 104 ms on the dev server (the Tier menu 32 to 48 ms). Measure on a production build.
  - **Older, not from this plan:** a Staff member's first run on a new database hangs, because `app_access` (`core/api/access.py`, since PLAN-V26) leaves a transaction open while the run engine sets up its tables; have the Admin start the first run at the laptop. Also a Viewer's 403 on `script-style` on the Companies page, a refusal that names "Start a run" instead of "See results", and a hidden heading read first on every page.
  - **Not covered in the cloud:** the typed Assistant commands end to end (no Claude key), My accounts with picks, open roles with a link, the mic, map tiles, a production build's speed, Safari, a real phone and a screen reader.
  - **The merge:** `master` moved from `9e66833` to the head of `plan-v29` by a fast-forward, and is pushed. Deploys are by hand only (`deploy_on_push` is false), so nothing went live.
- **Next:** before `deploy v29` (M2), at the laptop: M1's three checks (the memory model, PostgreSQL 18, the full build), then the answers (A2, A6, A7), the looks, and the free and paid checks, in the order of "At the laptop".
