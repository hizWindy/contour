# No waiting, new leads only, and clearer screens: plan, version 36

This plan builds Al-khair's exploratory list of 8 Dec 2026 (8 asks), with the risks and fixes worked out in the chat of 8 to 9 Dec:
1. **No AI task blocks another.** A Research starts while a Lead Finder run is going, and a second run starts while the first is still going.
2. **New leads only.** The Lead Finder leaves out every company already in HubSpot.
3. **Done is done.** A finished run opens finished, with no replay of the progress animation.
4. **A shorter Run page.** Keep the bento, but each box shows its short version first.
5. **Kinder result words.** "Drop" shows as "Not now", and the Discard tier as "D".
6. **A clear "Research this company" button.**
7. **One company search.** "Search companies" is the page's search, and "Prep a call" becomes a button.
8. **One "Running" sign for every background task,** AI or not, like a scheduled job, with the same access rules as today.

It also fixes things the screenshots showed that weren't on the list (A1): Run page numbers that don't agree, a company outside the run's cities, companies researched only to score 0, and one company with 4 rows in Research.

One Claude Code session on the web builds it, in five parts in order, on `plan-v36`. Real-data checks, live settings, merging and deploying wait for Al-khair at the laptop.

**TBC** means to be confirmed.

- **Status:** written on 9 Dec 2026 at the laptop. Checked against the code on `master` (`e0db5e24`). Built from top to bottom on 8 Dec 2026 by one Claude Code session on the web, in five lanes joined as merge commits, and pushed to `plan-v36`. Joined into `master` and pushed on 9 Dec 2026, on Al-khair's word, which deploys it (the deploy check waits for the laptop).
- **Built by:** one Claude Code session on the web (claude.ai/code), for Al-khair Pama, like PLAN-V35. **Signed off by:** Al-khair, for the code and every screen.
- **Last updated:** 9 Dec 2026 (the cloud computer's date): M3's first look (the run page fits one laptop screen, and the companies' panel shows every column), the merge check, cut short on Al-khair's word, and `master` takes PLAN-V36, with the Log.
- **Progress:** Before the build: 1 of 2 (S1 waits for Al-khair). Parts 1 to 5: 23 of 23. M1 to M4: 0 of 4 (joined into `master` and pushed from the cloud on 9 Dec, on Al-khair's word; each step's laptop half is still open, see the Log).
- **Sources:**
  - Al-khair's exploratory list of 8 Dec: 8 asks, with 6 screenshots of run `e3ea2abb` (Find new leads, Sydney), the Research list and Companies (`exploratory/explore-1.docx`). It stays off GitHub, because its screenshots show client names. Its words are copied below, so the cloud doesn't need it.
  - The chat of 8 to 9 Dec at the laptop: the decisions in "Decided in chat", and each change's risks and fixes. Al-khair: "we already decided and already have ideate properly so please create a plan for this properly. and then push it to the github after creating."
  - The code on `master` (`e0db5e24`), read on 8 and 9 Dec (see "What exists already").
- **Comes after:** [PLAN-V35](PLAN-V35.md) (Finance, Ops, AI helpers and Calendar), built and pushed on 7 Dec. Its laptop checks (M1) and deploy check (M2) are still open. S1 does them first.
- **What this plan changes in earlier plans:**
  - **PLAN-V26 and PLAN-V29:** "one run at a time" (`max_concurrent_runs` 1) ends. PLAN-V26's Log flagged it for Al-khair: "a Research again on a lead is refused while a run is going". PLAN-V29 kept it: "While any run is going, a Research start gets 'A run is already going'".
  - **PLAN-V27 A2:** answered. Every HubSpot company is left out (`hubspot_quiet_months` 0), as in Al-khair's first ask. The 12-month "quiet" rule (choice 3) ends, and so does the badge "In HubSpot, quiet since March 2025" on new runs.
  - **PLAN-V31 choice 19:** the top bar's sign lists more than the person's own AI work, and becomes "Running" (Part 5).
  - **PLAN-V9 D2:** a good lead stays a Pass or a Director review. Only the words that call it "Tier A or B" change.
  - **The criteria docs** keep their rules. Only the words on screen change (choice 10).

## Al-khair's list (8 Dec), in his words

1. "When I wanted to run a research but the current lead finder research is running I can't run it. This is bad, AI task shouldn't block each other no matter what, it's a non-negotiable."
2. "The 'research this company' in the company card is kind of small, please make it visible and easy to see."
3. "In lead finder, if the lead is present in the hubspot please do not include. Lead finder is all about finding new leads, not being redundant."
4. "Please remove the sort of historical animation whenever I'm done with a run. The run is already done, but whenever I click on it after I switch to different pages, it shows the progress and animation, which I don't like. When it's done it's done."
5. "In the research tab, the 'result' column, let's not be too strict with it. Let's not have a negative thing about leads, like saying 'drop' it. Let's have better wording."
6. "A redesign for the run page. I love the bento box idea, but most of the boxes are too long and users don't even bother to search in them. Especially What it looked for and What happened. The design must be good and follow UI/UX psychology."
7. "Add a 'search for company here', because the prep call search is misleading. Apply the UX psychology of familiarity, so it won't mislead the user about whether this is a search for a company or a prep call."
8. "Add a collector of background tasks, not just AI tasks. For example, when a scheduler is running, or any background task is running. Or what's the best decision here."

## Go signals

| Say | Where | What it does |
|---|---|---|
| `implement v36` | a cloud session | S0, then Parts 1 to 5 in order, from the first step that isn't ticked |
| `merge v36` | the laptop | the checks the cloud can't run, the real-data checks, the `merge-check` skill, then `master` moves to `plan-v36`. No push |
| `deploy v36` | the laptop | pushes `master`, which deploys, then checks live (M2) |

- Saying `implement v36` is Al-khair's word for S0, and for pushing `plan-v36` to GitHub after each step. Never `master`.
- **A push to `master` deploys the live site** (since 1 Dec 2026). So a merge never pushes. The push is the deploy. If Al-khair says in the cloud to merge and push, as for PLAN-V31 to PLAN-V35, follow his words and write them in the Log.
- Real-data checks, HubSpot calls with the real key, and changes to live settings wait for Al-khair's own words, at the laptop.
- Each screen waits for Al-khair's look. The session marks it "built, waiting for a look" and carries on.

## Decided in chat (8 to 9 Dec)

1. **No AI task blocks another.** A Research starts during a run. A second run starts during a first. Nothing says "A run is already going" again.
2. **New leads only.** Every company already in HubSpot is left out: `hubspot_quiet_months` goes to 0. A near-match stays out of the new leads until someone clicks "It's new".
3. **Done is done.** A finished run opens in its end state, with no motion.
4. **Keep the bento, shorten the boxes.** Each box answers its question in one line, and "Show all" opens the rest. "What it looked for" and "What happened" first.
5. **Kinder words.** "Drop" becomes "Not now", and the Discard tier becomes "D", next to A, B and C. The same words everywhere they show.
6. **A clear "Research this company" button,** in the company view and everywhere the link shows today.
7. **One company search.** "Search companies" is the page's main search and takes the / key, because that's what / does on most sites. "Prep a call" becomes a button by "Sync with HubSpot" that opens "Who are you calling?". Each row keeps its Prep button.
8. **"Running" for every background task.** "AI working" becomes "Running", because some jobs aren't AI, like "Copy HubSpot". One sign, not a second tray. Its list has "Yours" and "Running for everyone". Access follows today's roles and ticks (choice 17).
9. **Risks first.** Each change's risks and fixes, from the chat of 9 Dec, are built into the steps below.
10. **Order.** Part 1 comes before the bigger Research button (Part 4), so the button never leads to a refusal. Items 3, 4 and 5 change the same Run page files, so Part 3 builds them together.

## Words used here

- **Run:** one piece of AI work the run engine looks after, like a Lead Finder run or a Research.
- **Run cap:** how many runs may go at once (`max_concurrent_runs`, 1 today).
- **Lane:** a group of Claude requests with its own number of places (PLAN-V26): People, Runs and Jobs.
- **Daily cap:** the most all Claude work may spend in 24 hours (`daily_cap_usd`).
- **Company claim:** a run's mark on a company while it researches it, so no other run researches it at the same time.
- **Near-match:** a company HubSpot may have, by a similar name or the same name in another city ("possible match" in the code).
- **Shared job:** a scheduled job, like "Copy HubSpot". It runs for everyone, not for one person.
- **Running sign:** the top bar's sign, "AI working" today.

## What exists already (so nothing is built twice)

Read on 8 and 9 Dec 2026 on `master` (`e0db5e24`). Backend paths are from `engine/backend/`, website paths (marked F) from `engine/frontend/src/`.

**Runs and Claude** (Part 1)
- **The run cap:** `max_concurrent_runs` is 1 (`core/config.py:744`, 1 to 4). Its ceiling is tied to `hard_concurrency` (`core/config.py:312`). The run engine checks it when a run starts and when one resumes (`core/runs/manager.py:527` and `:1083`). Every kind of run counts, Research included.
- **The refusal:** 409 `run_already_active`, with "A run is already going. Wait for it to finish, or stop it, then start this one." (`core/runs/manager.py`, and the schedule's own words in `apps/lead_finder/jobs.py`). Tests expect it, like `tests/lead_finder/test_assistant_runs.py:89`.
- **One backend runs every run.** It holds the run engine's lock, so there is only ever one per database (`core/schedules/runner.py`).
- **Lanes:** People 4, Runs 2, Jobs 1 (`core/config.py:572-574`, each 1 to 4). `hard_concurrency` 4 is the ceiling (`:550`, up to 16 in `.env`). A run someone watches waits in People, others in Runs (`core/runs/manager.py:687`). A run researches 2 companies at once (`run_company_concurrency`, `:742`). The limiter is `core/claude/limiter.py`.
- **Caps:** the daily cap is US$150 (`daily_cap_usd`, `:557`), up to `hard_daily_cap_usd` US$300 in `.env` (`:554`). It covers every lane together (`core/claude/daily.py`). A run's own cap is `hard_run_cap_usd`, US$50 (`:548`).

**HubSpot and the Lead Finder** (Part 2)
- **The leave-out:** `apps/lead_finder/steps/choose.py` leaves out a company HubSpot surely has (its HubSpot id, its domain, or the exact name in the same city). Today that's only with an open deal, a deal dissolved in the last 12 months, or activity in the last `hubspot_quiet_months` (12, `core/config.py:750`, 0 to 60, in Admin settings' runs group, F `apps/lead-finder/admin/settings-groups.ts:173`). 0 leaves out every HubSpot company. The feed says "Left out 12 companies already in HubSpot."
- **Quiet and near-matches:** `apps/lead_finder/quiet.py` and `hubspot_pick.py`. Results shows new, quiet and near-match leads by default. The "In HubSpot" chip (`show_in_hubspot`, F `apps/lead-finder/results/filter-bar.tsx:636`) shows the rest. "Same company" and "It's new" settle a near-match on the lead card.
- **Relabel:** `apps/lead_finder/relabel.py` judges saved leads again after a HubSpot copy.
- **The HubSpot copy** comes from the "Copy HubSpot" job (`core/schedules/core_jobs.py:99`). Companies said "HubSpot copy updated 18 hours ago" on 8 Dec. The HubSpot client is in `core/hubspot/`.
- **Sweeps:** a run sweeps the web up to `discovery_max_sweeps` times (4, `core/config.py:717`, 1 to 4), while discovery's share of the money lasts (`apps/lead_finder/runs.py:433`). On PLAN-V27's laptop runs, 29 of the 52 companies the web found were already in HubSpot, and 6 more were near-matches.

**The Run page** (Part 3)
- F `apps/lead-finder/run/index.tsx`: the Progress box (Companies found, Researched, Skipped, Failed, `:314-319`) and "What happened" (`:358`).
- F `apps/lead-finder/run/details.tsx`: "What it looked for" (`:67`), and the cost breakdown, which reads only the first 200 Claude requests (`LOG_LIMIT`, `:45`; "From the first 200 of 329 requests.", `:118`). Also the ranked leads: "Tier A and B, best first: the good leads." (`:339`).
- **A good lead** is a Pass or a Director review (F `apps/lead-finder/good-leads-data.ts`, PLAN-V9 D2). The Cost box calls them "Tier A or B" (F `apps/lead-finder/run/goal-data.ts:6`), but a Tier A lead can be a Watch. On 8 Dec the Cost box said 8 good leads, and the ranked list showed 20.
- **The replay:** F `hooks/useRunEvents.ts` opens the run's event stream from the first event (`?after=`, `:187`). Until the stream ends, the status comes from the events (`:72`). So a finished run plays back as if live.
- **The feed line**, like "Northwind: Drop, score 9", is written on the website from the label list (F `hooks/run-events.ts:412`). So old runs get new words too.

**Words** (Part 3)
- F `lib/labels.ts`: `TIER_LABELS` (`:26`, "Discard"), `TIER_ACTIONS` (`:34-39`, "Do not list", in Levi's words) and `RESULT_LABELS` (`:86-91`, "Drop"). F `components/result-badge.tsx` shows a result. The Research list uses it (F `apps/research/box.tsx:208`).
- The backend writes "Discard" itself in `apps/lead_finder/output.py:176`.
- The stored values are `pass`, `director_review`, `watch`, `drop` and `discard`.
- F `test/screen-words.test.ts` checks the words on screen.

**Research and Companies** (Part 4)
- **The Research link:** F `apps/research/link-words.ts` ("Research this company", `:17`). It shows in the company view (F `apps/companies/company-view.tsx`, used by the company dialog, the full company page, the first line and the prep card), in the call prep panel and on the lead card. While a report is fresh, it says "Research: 3 days ago · Open".
- **Research needs a tick** people get by hand (`companies.research`, `core/auth/features.py`).
- **Companies' two boxes:** "Prep a call" (F `apps/companies/prep-box.tsx`, which takes the / key, `:52`) and "Filter companies" (F `apps/companies/filter-bar.tsx:79-80`). Call logs already uses / for its own search (F `apps/companies/call-logs/history.tsx:518`).

**The AI work sign and the schedules** (Part 5)
- **The sign:** `GET /api/v1/ai/work` (`core/api/ai_work.py`, `core/ai_work.py`) lists the person's own AI tasks, in 8 kinds, running or ended in the last 10 minutes (`FINISHED_MINUTES`), at most 20 (`MOST`). Each project hands its kinds over in `AppSpec.ai_work`, each with its ticks (`apps/companies/ai_work.py:446-456`, `apps/lead_finder/ai_work.py:119`, `apps/finance/ai_work.py:98`). Signed in, no scheduled job's work ever shows.
- **The website:** F `shell/top-bar.tsx`, F `shell/ai-work.tsx`, F `api/hooks/ai-work.ts` (asks every 5 seconds while something runs, `AI_WORK_POLL_MS`, `:27`) and F `components/ai-working/words.ts`. The "done" toast is PLAN-V31 choice 20.
- **Jobs:** `JobSpec` (`core/schedules/jobs.py`) has an optional `running` hook, which the Schedules page shows (`core/api/schedules.py:134`). There are 18 jobs, plus one "Find new leads" job per city. All have the hook except "Ops: jobs from won deals" (`apps/ops/from_deals.py:300`) and "Old sign-in records" (`core/auth/records.py:68`).
- **Who sees schedules:** anyone signed in may read the list (`core/api/schedules.py:166`). Only the Platform admin may change one or press Run now (`:200`, `:224`). The Schedules page is in Admin.
- **Roles:** Platform admin, Admin, Staff and Viewer, with 20 ticks (`core/auth/features.py:29`). An Admin has every tick.
- **Stop:** anyone who isn't a Viewer and has "Start a run" may stop a Lead Finder run. Other runs need write access to their project, and a test-set run needs the Platform admin (`core/api/runs.py:217`).

**Database:** the newest migration is `0051_v35_calendar`. This plan plans none.

## How each part touches the other tabs

- **Part 1:** the Lead Finder's Start page and Runs list, the Research box, the Assistant's "Research Northwind", Admin settings (the run cap, the lanes and the daily cap), and the schedules (a scheduled run no longer skips because another run is going).
- **Part 2:** Results (near-matches move under "In HubSpot"), Companies (a "New sign" mark) and Admin settings (`hubspot_quiet_months`, the sweeps).
- **Part 3:** the Run page, and the result words everywhere: Results, the lead card, the Research list and report, and the Assistant's research card. T3-2 finds every other place.
- **Part 4:** Companies, the company dialog and page, the call prep panel, the lead card, and the phone layout.
- **Part 5:** the top bar on every page, Admin → Schedules (the "See all schedules" link), and every project's jobs (each gets its ticks).

## Choices made for you

**Part 1: No waiting**
1. **The run cap stays only as a safety net.** `max_concurrent_runs` goes from 1 to 20, with its own ceiling of 20, not `hard_concurrency`'s. Runs at once and Claude requests at once are different things. The cap only stops a runaway bug. Every normal run and Research starts at once.
2. **A company claim, in memory.** Before a Lead Finder run researches a company, it claims it by its domain (or its name and city, with no domain). A second run that picks the same company doesn't research it again: it waits for the first one's lead and links to it. One backend runs every run, so no table is needed. A Research report is different work and isn't claimed.
3. **More Claude places.** The Runs lane goes from 2 to 4 places. Each lane's ceiling follows `hard_concurrency`, which goes from 4 to 8. M1 counts Anthropic's "busy" answers (HTTP 429) with 3 runs at once, and settles the numbers.
4. **People's own work always has room.** Runs and jobs may use 80% of the daily cap. People's own work, like a call prep or a Research someone waits on, may use all of it. The daily cap goes from US$150 to US$500, and its ceiling (`hard_daily_cap_usd`, in `.env` and App Platform) from US$300 to US$1,000. It only stops a runaway bug.

**Part 2: New leads only**
5. **Every HubSpot company is left out.** `hubspot_quiet_months` defaults to 0. Admin settings still allows 0 to 60.
6. **A live HubSpot check before research.** Each chosen company is looked up in HubSpot by its domain, live, just before its research. A hit is left out and counted. If HubSpot can't be reached, the run uses the copy and says so in its feed. Read only: nothing is written to HubSpot.
7. **Near-matches wait.** A near-match is still researched, but Results shows it under the "In HubSpot" chip until someone clicks "It's new". New leads show by default.
8. **Sweep until the target is met.** `discovery_max_sweeps` goes from 4 to 8 (default and ceiling). A run stops sweeping once it has its target of new companies.
9. **A left-out company keeps its sign.** A HubSpot company left out with a fresh sign isn't lost. Its sign and news link are saved on the company, and Companies shows "New sign" on its row. Its owner sees it in "Worth a call" (TBC: how My accounts' monthly scan ranks it, T2-4).

**Part 3: The Run page**
10. **Words.** "Drop" shows as "Not now". The Discard tier shows as "D", and its action ("Do not list") as "Not now". The stored values don't change: `drop` and `discard` stay, so filters, old runs and HubSpot are untouched.
11. **Done is done.** An ended run loads its end state in one go, with no motion. Only a running run opens the live stream.
12. **One meaning for "good lead":** a Pass or a Director review (PLAN-V9 D2). The Cost box says "Good leads (Pass or Director review)". The ranked list says "Tier A and B, best first".
13. **The bento, short first.** The boxes, in order: Progress, Companies from this run, Cost, What it looked for, What happened. Each answers its question in one line, and "Show all" opens the rest in a side panel.
    - **Progress** has one line that adds up: Found, Left out, Researched, Good leads. Example: "Found 60 · Left out 18 · Researched 42 · Good leads 7".
    - **What it looked for** is one line, like "Perth · 4 signs · 3 industries".
    - **What happened** shows the last 5 events, then "Show the full log", with the filters "Leads only" and "Problems only".
14. **The cost breakdown counts every request,** summed by the server, not the first 200.

**Part 4: Research and Companies**
15. **One Research button,** the same everywhere it shows: in the company view (at the top, by the company's name), the call prep panel and the lead card, sized to its place. While a report is fresh, it opens it, with "Research again" beside it, as today. People without the Research tick don't see it, as today.
16. **One company search.** "Filter companies" becomes "Search companies", at the top of the list, full width, with the / key (like Call logs). "Prep a call" becomes a button by "Sync with HubSpot" that opens "Who are you calling?" in a dialog. On a phone it's a full-width button under the title. A one-time hint says "Prep a call moved here". A search that finds no company but matches a person offers "Prep a call with Jo Sample?".

**Part 5: Running**
17. **Who sees what,** with the same roles and ticks as today:
    - **Your own work:** always.
    - **A shared job:** only with the tick its kind of work uses (choice 18). An Admin has every tick, so sees every shared job.
    - **A job with no tick,** like "Old sign-in records": only the Platform admin.
    - **Other people's own work:** only the Platform admin, as on the Activity page.
    - **Stop:** today's rules. A Viewer never gets it.
18. **Each job's tick:**
    - **Companies:** Copy HubSpot.
    - **A Lead Finder tick:** Find new leads (each city), Read Property Daily's daily email, Read Property Daily's leases that end soon, and Read the newsletters.
    - **Companies or a Lead Finder tick:** Core Signal: the monthly tracking.
    - **Call logs:** the three Weekly report jobs (Friday's draft, Monday's reminder, Monday's email), Call logs: calls not sent yet, and First calls: who to call today.
    - **One tick each:** Call prep: search ahead (Call prep), Meetings: morning pre-reads (Meetings), Deals: morning reviews (Deals), My accounts: the monthly scan (Research), and Ops: jobs from won deals (Ops).
    - **A Reporting tick:** What changed, and Leads that worked.
    - **None, so the Platform admin only:** Old sign-in records.
19. **The sign.** "Running" with a number counts only your own work. When only shared jobs run, it says "Running" with no number. A click opens the list: "Yours", then "Running for everyone", then, for the Platform admin, "Everyone's work".
20. **Rows.** Your rows show what's happening now, when it started, a link, and Stop where it exists. Shared rows show the job's title, "Started by the schedule at 6:30 am" and a link, never a person's name or a number. A finished task stays 10 minutes, as today.
21. **Asking.** Every 5 seconds while your own work runs, every 30 seconds when only shared jobs run, and not at all when nothing runs. The "done" toast is for your own work only.
22. **The route.** `GET /api/v1/running` returns the lists. `GET /api/v1/ai/work` keeps answering for one release, so a page open from before the deploy doesn't break.

**Every part**
23. **No migration.** If a step finds it needs one, it's `0052_v36_<what>`.
24. **Made-up names only,** like "Northwind", "ABC Logistics" and "Jo Sample", in code, tests, this plan and commits. The 8 Dec screenshots show real clients, so they never go to GitHub.

## Words on screen

- **Part 1:** "Northwind: researched by another run a moment ago." · "Too many runs are going at once (20). Try again in a few minutes." · "Runs have used their part of today's AI limit. Your own work still runs." (TBC at the look). Gone: "A run is already going. Wait for it to finish, or stop it, then start this one."
- **Part 2:** "Left out 12 companies already in HubSpot." (as today) · "Checked HubSpot live: 2 more left out." · "HubSpot couldn't be reached, so this run used the copy from 18 hours ago." · "Sweep 5 of 8: looking for 6 more new companies." · "New sign"
- **Part 3:** "Not now" · "D" · "Good leads (Pass or Director review)" · "Tier A and B, best first" · "Found 60 · Left out 18 · Researched 42 · Good leads 7" · "Show all" · "Show the full log" · "Leads only" · "Problems only"
- **Part 4:** "Research this company" · "Research: 3 days ago · Open" · "Research again" · "Search companies" · "Prep a call" · "Prep a call moved here" · "No company matches "Jo Sample". Prep a call with Jo Sample?"
- **Part 5:** "Running" · "Running: 2" · "Yours" · "Running for everyone" · "Everyone's work" · "Started by the schedule at 6:30 am" · "Nothing is running now." · "See all schedules"
- Errors follow PLAN-V15's words. No setting names or file names on screen (F `test/screen-words.test.ts`).

## Who builds it

One session builds every step in order. It hands each step to the right agent and keeps the plan, the ticks and the commits itself.

| Work | Agent | Skills |
|---|---|---|
| Backend: the run cap, the claim, lanes and caps, the live HubSpot check, the Running route, the jobs' ticks, the contract | `backend-agent` | `api-change` |
| The Lead Finder's judgement: the leave-out, near-matches, sweeps, the city check, research that ends at 0 | `rules-agent` | `rule-change` |
| Screens: the Run page, the words, the Research button, Companies, the Running sign | `frontend-agent` | `ui-build`, `design-review`, `speed-check` |
| Each part's check | `review-agent` | `flow-trace`, `security-check`, `user-sim` |

## How to work this plan (in a cloud session)

Same as PLAN-V35's "How to work this plan", with `plan-v36` for `plan-v35`:
- **Start on `plan-v36`, not `master`.** At claude.ai/code, pick the branch `plan-v36`, then say `implement v36`. The branch is on GitHub with this plan (pushed on 9 Dec).
- **Never push `master`.** A push to `master` deploys the live site.
- **No keys in the cloud.** Use the fakes (Claude and HubSpot). Anything that needs real data is "at the laptop".
- **Parts in order, Part 1 first.** After Part 1 is joined, lanes are allowed, each in its own worktree and branch, joined into `plan-v36` as merge commits:
  - L (`plan-v36-l`): Part 2.
  - R (`plan-v36-r`): Parts 3 and 4.
  - W (`plan-v36-w`): Part 5.
- **Files more than one lane touches,** joined one at a time and fixed by hand: `core/config.py` and F `apps/lead-finder/admin/settings-groups.ts` (every lane), and F `test/screen-words.test.ts` (R and W). Generated files are made again after each join: `uv run engine openapi`, then `npm run types`.
- **Nothing that works today may break.** The full fast suites pass after every join. Each part's check runs `user-sim` on the tabs it touches, not only its own.
- **Tick each step when it's done,** with its commits, and push `plan-v36`. Save to the AI Brain when usage runs low.

## Before the build starts

- [x] **S0. The branch and the computer** (the cloud session).
  - `plan-v36` is on GitHub with this plan: `git fetch origin`, `git switch plan-v36`, `git pull`.
  - Set up the computer, as in PLAN-V29.
  - Run the baseline and write the counts in the Log.
  - Check that the newest migration is still `0051_v35_calendar`.
  - **Done when:** the fast backend tests and the website tests pass, and the Log has the baseline.
- [ ] **S1. At the laptop (Al-khair).** The build doesn't wait for these.
  - First, PLAN-V35's laptop checks (its M1) and deploy check (its M2), so a problem traces back to one plan.
  - On live, today: set `hubspot_quiet_months` to 0 in Admin settings (the runs group). That gives item 2 at once, with no code. Part 2 builds the rest on it.
  - Send Levi the message below. It tells him. Nothing waits on his answer.
  - **Done when:** the Log has each one.

**The message to Levi (draft):**

> Hi Levi, two small Lead Finder changes, so you're not surprised:
> 1. The Lead Finder now leaves out every company already in HubSpot, even ones nobody has worked for a year. It shows new companies only. Soon, if a HubSpot company has a fresh sign, its owner will see "New sign" on it in Companies.
> 2. Soon, "Drop" will show as "Not now", and the Discard tier as "D". The rules behind them don't change.
>
> Tell me if you'd rather keep either one as it was.
> Al-khair

## Part 1: No waiting

- [x] **T1-1. Every run starts.** (`core/config.py:312` and `:744`, `core/runs/manager.py:527` and `:1083`, `apps/lead_finder/jobs.py`, `core/prefs/service.py`, F `apps/lead-finder/admin/settings-groups.ts`, and the tests that expect 409 `run_already_active`.) Choice 1.
  - `max_concurrent_runs` defaults to 20, with its own ceiling of 20.
  - The words "A run is already going…" go, from the backend and the website.
  - A scheduled run no longer skips because another run is going. It still skips when its own last start is still running (the Schedules page's "Still running").
  - **Done when:** tests show a Research starts while a Lead Finder run goes; a second Lead Finder run starts while the first goes; a scheduled run starts while a person's run goes; a 21st run at once gets plain words; and nothing on screen says "A run is already going".
- [x] **T1-2. One research a company.** (`core/runs/manager.py`, `apps/lead_finder/research.py`.) Choice 2.
  - The run engine keeps the claims. A claim ends when its research ends, fails or stops.
  - The second run waits for the first one's lead, then links to it in its own list and feed: "Northwind: researched by another run a moment ago."
  - **Done when:** a test with two fake runs that pick the same company makes one research; both runs list the lead; and a failed or stopped research frees the claim.
- [x] **T1-3. Claude places and the daily cap.** (`core/config.py:550`, `:554`, `:557` and `:572-574`, `core/claude/limiter.py`, `core/claude/daily.py`, `core/prefs/service.py`, F `settings-groups.ts`.) Choices 3 and 4.
  - The Runs lane defaults to 4. Each lane's ceiling follows `hard_concurrency`, which defaults to 8.
  - Runs and jobs stop taking new Claude requests at 80% of the daily cap. People's own work may use all of it. The cap defaults to US$500, and its ceiling to US$1,000.
  - A run that meets the 80% line does what today's daily cap does (A3).
  - **Done when:** tests show 4 Runs requests at once; a lane set above `hard_concurrency` is refused; at 80%, a run's next request waits while a call prep still runs; and Admin settings shows the new numbers.
- [x] **T1-4. The screens.** (The Lead Finder's Start page and Runs list, F `apps/research/`, the Assistant's research card.) Choice 1.
  - The Start page and the Research box start at once while a run goes. The Runs list shows several running runs.
  - **Done when:** the website tests cover starting a Research and a second run while a run goes, at 1440 and 390 px. Built, waiting for a look.
- [x] **T1-5. The check of Part 1.** The `review-agent` runs `flow-trace` on starting a run, a Research and a scheduled run at once, and `security-check` on the claim and the caps.
  - **Done when:** the findings are fixed or in the Log. Then Part 1 is joined, and the lanes may start.

## Part 2: New leads only

- [x] **T2-1. Leave out every HubSpot company.** (`core/config.py:750`, `apps/lead_finder/steps/choose.py`, `apps/lead_finder/quiet.py`, and the tests that pin 12.) Choice 5.
  - `hubspot_quiet_months` defaults to 0. Admin settings still allows 0 to 60.
  - New runs no longer mark a lead "quiet". Saved leads keep their label until T2-4's relabel.
  - **Done when:** tests show a HubSpot company with no activity for years is left out before research, and the feed counts it.
- [x] **T2-2. Check HubSpot live before research.** (`core/hubspot/`, `apps/lead_finder/steps/choose.py`, the fake HubSpot.) Choice 6.
  - Look each chosen company up by its domain, just before its research. A hit is left out and counted: "Checked HubSpot live: 2 more left out."
  - If HubSpot can't be reached, the run carries on with the copy and says so in its feed.
  - **Done when:** tests with the fake HubSpot show a company added since the last copy is left out; a HubSpot outage doesn't stop the run; and nothing is written to HubSpot.
- [x] **T2-3. Near-matches wait, and the sweeps go on.** (`apps/lead_finder/hubspot_pick.py`, F `apps/lead-finder/results/filter-bar.tsx`, `core/config.py:717`, `apps/lead_finder/runs.py:433`.) Choices 7 and 8.
  - Results shows new leads by default. Near-matches show under the "In HubSpot" chip, and "It's new" brings one back.
  - `discovery_max_sweeps` goes to 8 (default and ceiling). The run stops sweeping once it has its target of new companies. The feed says why it sweeps on: "Sweep 5 of 8: looking for 6 more new companies."
  - **Done when:** a fake run where 6 in 10 companies are in HubSpot reaches its target within 8 sweeps, and a near-match moves to the new leads after "It's new".
- [x] **T2-4. Saved leads, and a left-out company's sign.** (`apps/lead_finder/relabel.py`, the Companies list, F `apps/companies/`.) Choice 9.
  - After the next "Copy HubSpot", relabel judges saved leads with the new setting. Check that it does. If not, run it once.
  - A left-out HubSpot company with a fresh sign keeps it: its sign and news link are saved where Companies already reads signs (TBC: the build finds it). Companies shows "New sign" on its row, with a filter.
  - Find out how My accounts' monthly scan ranks a company with a new sign, and write it in the Log.
  - **Done when:** tests show a quiet lead leaves Results' default view after a relabel, and a left-out company's sign shows on its Companies row. Built, waiting for a look.
- [x] **T2-5. Two things the screenshots showed** (A1).
  - **A company outside the run's cities.** On 8 Dec a Sydney-only run listed a company whose city was Brisbane. Find out why. If the city check lets companies through, fix it. If the company also has a Sydney office, show which office the run matched.
  - **Research that ends at 0.** Three companies were fully researched, then scored 0. Find out why the choose step picked them. If the rules rule out such companies before research could (like a government body, if the criteria leave those out: TBC), leave them out before research.
  - **Done when:** the Log has each cause, and each fix has a test. A rule change goes through the `rule-change` skill.
- [x] **T2-6. The check of Part 2.** The `review-agent` runs `flow-trace` on a run from start to Results, and `security-check` on the live HubSpot calls (read only, and the key is never logged).
  - **Done when:** the findings are fixed or in the Log.

## Part 3: The Run page

- [x] **T3-1. Done is done.** (F `hooks/useRunEvents.ts`, F `hooks/run-events.ts`, F `apps/lead-finder/run/index.tsx`.) Choice 11.
  - Ask for the run first. If it has ended, read its events in one go and show the end state: the bar full, the numbers final and "Finished…", with no motion.
  - Only a running run opens the live stream, as today.
  - **Done when:** tests open a running, a finished, a stopped, a failed and an interrupted run. Only the running one moves. The finished one never shows "Researching…" first. Resume still works.
- [x] **T3-2. Kinder words.** (F `lib/labels.ts:26`, `:38` and `:91`; `apps/lead_finder/output.py:176`; every other place the backend writes these words for people; F `test/screen-words.test.ts`.) Choice 10.
  - One word list on each side. The stored values stay.
  - **Done when:** a test fails on "Drop", "Discard" or "Do not list" on screen; an old run's feed line says "Not now"; and the Research list shows "Not now · D". Built, waiting for a look.
- [x] **T3-3. Numbers that agree** (A1 for the cost and "Skipped" parts). (F `apps/lead-finder/run/details.tsx:45`, `:118` and `:339`; F `apps/lead-finder/run/goal-data.ts`; the route behind the cost breakdown.) Choices 12 and 14.
  - "Good leads (Pass or Director review)" in the Cost box, and "Tier A and B, best first" on the ranked list.
  - The server sums the cost breakdown over every request.
  - Find out what "Skipped" counts today. On 8 Dec it said Found 72, Researched 51, Skipped 33, which doesn't add up. Name each step so Progress's line adds up.
  - **Done when:** tests with a made-up run show the Progress line adds up, the breakdown covers all 329 of 329 made-up requests, and the two "good lead" labels agree.
- [x] **T3-4. The bento, short first.** (F `apps/lead-finder/run/index.tsx`, `details.tsx`, `goal.tsx`, `found-by.ts`, `list.tsx`.) Choice 13.
  - Each box answers its question in one line, and "Show all" opens the rest in a side panel.
  - Design it running and ended, at 1440 and 390 px, by keyboard alone. DESIGN.md's rules hold: no new motion.
  - **Done when:** the website tests cover each box's line and its panel, in both states and both widths, and `design-review` passes. Built, waiting for a look.
- [x] **T3-5. The check of Part 3.** The `review-agent` runs `design-review` and `user-sim` on the Run page, Results, the lead card and the Research list.
  - **Done when:** the findings are fixed or in the Log.

## Part 4: Research and Companies

- [x] **T4-1. One clear Research button.** (F `apps/research/link-words.ts`, F `apps/companies/company-view.tsx`, the call prep panel, the lead card.) Choice 15.
  - The link becomes a button with an icon. In the company view it sits at the top, by the company's name.
  - **Done when:** tests show the button in the company view, the call prep panel and the lead card; "Open" while a report is fresh, with "Research again" beside it; and no button without the Research tick. Built, waiting for a look.
- [x] **T4-2. One company, one row** (A1). On 8 Dec one company had 4 rows in the Research list, 2 of them "Didn't finish". Find out why. If they are retries, the company shows as one row, with its earlier tries inside.
  - **Done when:** the Log has the cause, and a test covers the fix.
- [x] **T4-3. One company search.** (F `apps/companies/filter-bar.tsx`, F `apps/companies/prep-box.tsx`, the Companies page, the phone layout.) Choice 16.
  - "Search companies" at the top, full width, with /. "Prep a call" as a header button that opens the prep box in a dialog. The one-time hint. The empty result's offer.
  - **Done when:** tests show / puts the cursor in "Search companies"; the Prep a call dialog finds a person and a company; a person's name in the company search offers "Prep a call with …"; and the phone shows the full-width button. `user-sim` runs at 1440 and 390 px, and by keyboard alone. Built, waiting for a look.
- [x] **T4-4. The check of Part 4.** The `review-agent` runs `user-sim` on Companies, the company dialog, the call prep panel and the lead card.
  - **Done when:** the findings are fixed or in the Log.

## Part 5: Running

- [x] **T5-1. The route and the jobs' ticks.** (`core/ai_work.py`, `core/api/ai_work.py`, `core/schedules/jobs.py`, every `JobSpec`, `apps/ops/from_deals.py:300`, `core/auth/records.py:68`.) Choices 17, 18, 20 and 22.
  - `JobSpec` gets `ticks`, like `AiWorkPart`. No ticks means the Platform admin only.
  - The two jobs without a `running` hook get one.
  - `GET /api/v1/running` returns your own work, the shared jobs you may see, and, for the Platform admin, everyone's work. Shared rows carry the title, the start time and a link only.
  - `GET /api/v1/ai/work` keeps answering for one release.
  - **Done when:** tests show a Staff user without Deals never sees "Deals: morning reviews"; an Admin sees every shared job but no one else's own work; the Platform admin sees it all; shared rows carry no person's name; and the contract and the website's types are made again.
- [x] **T5-2. The sign.** (F `shell/top-bar.tsx`, F `shell/ai-work.tsx`, F `api/hooks/ai-work.ts`, F `components/ai-working/words.ts`.) Choices 19 to 21.
  - "Running" with your number, or "Running" alone when only shared jobs run. The three groups. Stop where it exists. The toast for your own work only. "See all schedules" for the Platform admin.
  - Ask every 5 seconds for your own work, and every 30 seconds for shared jobs only.
  - **Done when:** the website tests cover each group, each role (Platform admin, Admin, Staff and Viewer), the two speeds and the toast. Built, waiting for a look.
- [x] **T5-3. The check of Part 5.** The `review-agent` runs `security-check` on who sees what, and `user-sim` with each role.
  - **Done when:** the findings are fixed or in the Log.

## Merge, checks and going live

- [ ] **M1. Merge** (`merge v36`, at the laptop).
  - Run `npm ci` in `engine/frontend`, then the checks the cloud can't run: the full suite with the memory model, and `npm run build`.
  - **The load check:** 3 Lead Finder runs at once, plus a Research and a call prep, with real Claude. Count Anthropic's "busy" answers (HTTP 429) and the backend's peak memory. Set the lane sizes from the count (choice 3). Size the DigitalOcean app from the memory (the `digitalocean` skill).
  - **One real run:** Find new leads in Sydney. Check there are no HubSpot companies, the target is met, and the Run page is right while running and after.
  - Run the `merge-check` skill. Then `master` moves to `plan-v36`. **No push.**
- [ ] **M2. Deploy** (`deploy v36`).
  - Set `HARD_DAILY_CAP_USD` to 1,000 in App Platform and `engine/.env` (choice 4).
  - Push `master`, which deploys. Check the deploy is active, then open the Run page, Results, Research, Companies and the Running sign.
  - **Before a rollback:** `0052_v36_new_signs` adds one index only, so it can stay if the code rolls back. Set `max_concurrent_runs` back to 1 only if the server can't take the load.
- [ ] **M3. Look** (at the laptop). Al-khair looks at each screen marked "waiting for a look". Each fix goes in the Log.
- [ ] **M4. The docs.**
  - DESIGN.md: the Running sign, the Run page's "short first" boxes, and Companies' one search.
  - `engine/AGENTS.md`: the run cap as a safety net only, the company claim, the lanes and the daily cap's 80% line, the live HubSpot check, and `GET /api/v1/running`.
  - The root `AGENTS.md`, and the AI Brain.
  - `projects/leads/criteria/Criteria_v3.md`: one line: "On screen, Drop shows as 'Not now' and Discard as 'D' (PLAN-V36). The rules don't change."

## Waiting on

The build doesn't wait for these. Each step uses the answer that's there when it starts, or the plan's choice.

**Al-khair (A)**
- A1. The fixes from the screenshots that weren't on the 8 Dec list: T2-5, T3-3's cost and "Skipped" parts, and T4-2. Planned: keep them.
- A2. The Research button in all three places (choice 15), or the company view only. Planned: all three, settled at the look.
- A3. What a run does at the daily cap's 80% line: wait or stop. Planned: what today's daily cap does.

**Levi (L)**
- S1's message tells him about items 2 and 5. Nothing waits on his answer. If he wants either back, it's one setting or one word list.

## Risks

- **More work at once.** Several runs, a Research and the morning jobs can run together. Anthropic may answer "busy" (HTTP 429), and the server needs more memory. M1 measures both before the deploy.
- **Fewer leads per run, and longer runs.** Leaving out every HubSpot company means more sweeping. Choice 8 lets a run sweep up to 8 times, and the feed says why.
- **A dormant HubSpot company with a real sign gets missed.** Choice 9 keeps its sign on Companies.
- **HubSpot is down.** The live check falls back to the copy, and the run says so.
- **The team's words.** Levi and the criteria docs say "Drop". S1's message and the line in `Criteria_v3.md` cover it.
- **Habit on Companies.** Reps know the big box and its / key. The hint helps, and / already means search on Call logs.
- **Noise and privacy in Running.** The number counts only your own work. Shared rows show titles only.
- **Unchecked work underneath.** PLAN-V35's laptop checks and deploy check are still open. S1 does them first.
- **A push deploys.** A push to `master` by mistake goes live.

## Not in this plan

- **Other background work in Running,** like a "Sync with HubSpot" click, a bulk "Add to HubSpot" or an export. It can join later through the same route.
- **Rule changes beyond the HubSpot leave-out,** except what T2-5 finds.
- **The market list, more data, and tenders and permits** (PLAN-V34's "Not in this plan"): a later plan.

## Log

- 9 Dec 2026, written at the laptop from Al-khair's exploratory list of 8 Dec and the chat of 8 to 9 Dec.
  - **GitHub was checked first:** `master` and `origin/master` were both `e0db5e24`.
  - **The code** was read on 8 and 9 Dec, with spot checks (see "What exists already").
  - **The branch:** `plan-v36` was made from `master` in `../contour-v36` and pushed with this plan, so the cloud session can start on it. `master` has the plan commit too, but isn't pushed, because a push to `master` deploys.
- 8 Dec 2026 (the cloud computer's date), **S0, the cloud session** (Al-khair: "Implement plan-v36 from top to bottom. After implementing push it to the github. I trust you with getting this done I dont need to intervene. Implement -> review -> push to the github." He didn't say to merge into `master`, so `master` doesn't move: a push to `master` deploys. `plan-v36` is pushed.)
  - `plan-v36` was on GitHub (`3b01c1dc`). The session's own branch, `claude/gallant-ride-9yq4o5`, is kept at the same commits as `plan-v36`.
  - **The computer:** uv's Python 3.12.13. The database is the computer's PostgreSQL 16 with pgvector (installed with apt), on port 5433. `engine/.env` holds the `POSTGRES_*` lines only.
  - **Baseline:**
    - Backend: ruff and the format check clean (1,030 files), mypy clean (961 files), fast tests 6,302 passed and 45 skipped (5 min 17 s).
    - Website: lint and types clean; 6,774 of 6,775 tests passed in 387 files. The one failure (`src/apps/assistant/links.test.tsx`, "Log a call") was a timeout under load and passes alone.
  - The newest migration is still `0051_v35_calendar`.
  - **Keys:** no Contour key (Claude, HubSpot, Microsoft, Signal Hire or Core Signal) is in the environment.
  - **How it was built (a change from "How to work this plan"):** five lanes at once, each in its own worktree and branch: P (`plan-v36-p`, Part 1), L (`plan-v36-l`, Part 2), R (`plan-v36-r`, Part 3), C (`plan-v36-c`, Part 4) and W (`plan-v36-w`, Part 5). R, C and W share no files with Part 1, and L only `core/config.py`'s other settings, so they didn't wait for Part 1. Each part was checked by its own review, then joined into `plan-v36` as a merge commit, Part 1 first.
  - **S1** waits for Al-khair.
- 8 Dec 2026, **Part 1, joined into `plan-v36`** (`2e8aeb9c`; lane commits `bd22fc97`, `2b86e6cf`, `31cbe437` and the review's fixes `df4728c5`).
  - **T1-1:** `max_concurrent_runs` defaults to 20, with its own ceiling of 20 (no longer `hard_concurrency`'s). Past 20, a start gets 409 `too_many_runs` ("Runs are busy": "Too many runs are going at once (20). Try again in a few minutes."). `run_already_active` and "A run is already going…" are gone from the backend, the website, the contract and the docs. A scheduled run starts while another run goes; it still skips while its own last start goes, and past 20 it says "Too many runs were going at once (20), so this time was skipped." Research and the Assistant's "Research Northwind" pass the engine's words through. Found and fixed: a resume dropped who started the run (`_reopen` keeps `started_by`, now with a test).
  - **T1-2:** the claims are kept in memory (`core/runs/claims.py`), used in `apps/lead_finder/steps/company.py`. The key is the website's domain and the task's city (else the name and city), so a Sydney run never lists a Melbourne run's lead. A second run gives back its research place, waits, then links to the first run's lead at US$0: a `company_done` event with `by_run`, and the feed line "Northwind: researched by another run a moment ago." `tables.of_run` makes the run's list, counts, sources, Results' run filter, the run email and a resume count the linked lead with its own. A claim ends when its research ends, fails or stops; if it made no lead, or the wait passes `claim_wait_seconds` (6 × `claude_timeout_seconds`, 30 minutes, TBC at M1), the waiting run researches the company itself. The round's goal counts only each run's own research. No migration: the link is in `run_events`.
  - **T1-3:** lanes People 4, Runs 4, Jobs 1, each up to `hard_concurrency`, now 8. `daily_cap_usd` US$500, `hard_daily_cap_usd` US$1,000. Runs and jobs stop at 80% (`RunsShareReached`): a run then stops its research with "Runs have used their part of today's AI limit. Your own work still runs." People's own work may use all of it. The run estimate, the Start page, the AI helpers' gate and every job's estimate on the Schedules page use their lane's share; between 80% and 100% a job says "Scheduled jobs have used their part of today's AI limit. People's own work still runs." A person's Card coding (load or Suggest codes) runs in the People lane, behind other work, 2 places at most. `.env.example`, `deploy/.env.example` and `.do/app.yaml`'s comment say the new numbers.
  - **T1-4:** no screen blocked a second start, so this step is tests: a second run from the Start page, a Research while another goes, a second Assistant research card, and a Runs list with 3 running runs, at 1440 and 390 px. Built, waiting for a look.
  - **Decided in the lane (TBC):** the 80% line refuses a request, as the daily cap does (A3; the "Done when" said "waits"). The command line counts as Jobs. The Settings page's "left today" shows the whole cap. A linked lead counts as researched but not against the run's company limit. No claim for the test set, Research again, Research reports, the Assistant's research, HubSpot names that may not be researched, or a run already stopped.
  - **T1-5, the review** (`flow-trace` on a run, a Research, the Assistant's research and a scheduled run at once; `security-check` on the claim and the caps): no blockers. Fixed: the jobs' estimates read the whole cap; Card coding's start and batch disagreed at the 80% line; a claim linked leads across cities; a claim's wait had no limit; a linked lead counted twice in the round's goal; the resume fix had no test. Left as is: a claim covers only the same moment (a company with a fresh lead is already researched again only for a new sign).
  - **For M1 and M2 (the laptop):**
    - **Saved settings beat the new defaults.** If live has a saved "Runs at once" (the old range was 1 to 4), a saved Runs lane, or a saved "Cap for one day" of US$150 (runs would get 80% of it, US$120, less than today), Part 1 won't show live. Check Admin settings' rows for `max_concurrent_runs`, `claude_runs_concurrency` and `daily_cap_usd` at M2, and set them to the new numbers.
    - The live app has 4 database connections for pages and 4 for run checkpoints: with several runs at once, pages could get 503 busy. M1's load check should watch it, with the backend's memory (2 GiB in `.do/app.yaml`).
  - **Found, not fixed:** resetting or deleting the first run also changes what a run that linked its lead shows; after a restart, a resume can research again a company it had linked under another name; the error page's "Open the run" link is now unused (no problem carries a `run_id`); `finance/card/card.test.tsx` leaves a timer that fires after its test ends.
  - **Checks (the lane):** backend fast tests 6,315 passed and 45 skipped; ruff, format and mypy clean; website 6,782 passed, with 2 timeouts under load that pass alone. Integration tests in the touched folders passed, but for the tests that need the memory model.
- 8 Dec 2026, **Part 3, joined into `plan-v36`** (`628edeb3`; lane commits `c549f3b9`, `81e03c50`, `a7064d5f`, `aacc8694`, `ec7ead5d`, the review's fixes `ad1f8892`, and Part 1 joined into the lane first, `cb516543`).
  - **T3-1:** an ended run (finished, stopped, failed or interrupted) reads its log once and opens at its end: the bar full, the final numbers, no motion, no live stream. Only a running run opens the stream. Resume goes live. While the log loads, "What happened" holds 5 placeholder rows, so nothing jumps. A run that ends while you watch keeps its live numbers until the ended run's row is in hand.
  - **T3-2:** one word list on each side: the website's `src/lib/labels.ts` and the backend's new `core/lead_words.py` (the emails, the run feed, the Assistant's card, the Data tab, "What changed" and the lead card's "Why this result"). A Drop shows as "Not now", the Discard tier as "D", and its action as "Not now". The Research verdict for a Drop reads "Not a fit for now" (was "Not a lead"). Old saved cards keep "Result: Drop." in the database, and a helper swaps only that exact sentence when it is read out. Stored values (`drop`, `discard`), the CSV's `result` and `tier` cells, HubSpot's values and the command line's words don't change. `src/test/kind-words.test.tsx` fails on the old words on screen. Built, waiting for a look.
  - **T3-3:** three new run counts (`found`, `left_out`, `failed_saved`), so Progress's line adds up: "Found 60 · Left out 18 · Researched 42 · Good leads 7", plus "Waiting" or "Not researched" for what's left. A lead linked from another run (Part 1) counts as researched. "Found" means after the merge; what search set aside shows apart, under "Set aside while searching". **Why "Skipped" didn't add up:** besides the companies left out, it also counted the finds that search set aside before the merge (no usable name, old news), which aren't companies yet, while "Found" counted after the merge. A new route, `GET /searches/totals?run_id=`, sums every request by step on the server (329 of 329 in the test), with the same project access as `/searches`. The Cost box says "Good leads (Pass or Director review): 3, US$6.48 each" and the ranked list "Tier A and B, best first".
  - **T3-4:** the bento, short first: Progress, Companies from this run, Cost, What it looked for ("Perth · 4 signs · 3 industries") and What happened (the last 5 events, then "Show the full log" with All, Leads only and Problems only). Each "Show all" opens a side panel (576px, 768px for Companies), or a sheet from the bottom on a phone; Esc returns the focus. New `scripts/run-page.js` (free, Chromium, made-up data) checks 1440 by 900 and 390 by 844, running and ended. Built, waiting for a look.
  - **Decided in the lane (TBC):** the buttons are named "Show all, <box>"; "Show the full log" shows only past 5 events; two boxes a row from 1024px; the panels are modal; the bar is full only when the run is done; a failed company still saved as a lead counts once, as failed; a run from before PLAN-V36 that is resumed keeps an empty Left out and its page works it out.
  - **T3-5, the review** (`design-review` and `user-sim` on the Run page, Results, the lead card and the Research list; `security-check` on the totals route): two blockers, both fixed: the lead card still said "Result: Drop.", and a run that ended while the page was open showed zeros for a moment. Also fixed: "This run has no events to show." while the log loaded; a kept "Interrupted" copy of a run someone else resumed; a resumed pre-PLAN-V36 run's Left out; "good leads" said twice.
  - **Found, not fixed:** the feed keeps 1,000 lines, so a huge run's full log and left-out reasons are partial; on a laptop the Companies box stretches to Progress's height; on a phone each box's title sits 9px above "Show all" (for the look); `reset-delete/runs-tabs.test.tsx` once gave a teardown error under load.
  - **Checks (the lane):** website 6,815 tests passed in 389 files before the fixes; `npx tsc -b && npx vite build` passes; `run-page.js` passes. Backend fast tests 6,305 passed, with one pinned list updated. On the joined tree, the touched backend tests: 371 passed, 1 failed (needs the memory model).
- 8 Dec 2026, **Part 5, joined into `plan-v36`** (`74a4f329`; lane commits `e05ef36c`, `113c88c8` and the review's fixes `b52e37bb`). The one conflict was an import in `apps/lead_finder/jobs.py`, fixed by hand.
  - **T5-1:** `JobSpec` has `ticks` (no ticks: the Platform admin only) and `pages` (each a path and the ticks that open it). Every job has choice 18's ticks, checked against a table. "Ops: jobs from won deals" and "Old sign-in records" get a `running` hook, so the scheduler now skips an overlapping start of either. `GET /api/v1/running` (`core/api/running.py`, `core/schedules/shared.py`) returns `yours` (with `can_stop`), `shared` (title, start, status, by hand or not, and a link the person's ticks open, else none; never a name or a number) and, for the Platform admin only, `everyone`. A finished shared job stays 10 minutes. The per-city "Find new leads" checks are read in one query. `GET /api/v1/ai/work` still answers as before, for one release.
  - **T5-2:** the top bar's sign says "Running: 2" for your own work, "Running" alone while only shared jobs run, and nothing when nothing runs. Its list: "Yours", "Running for everyone", then "Everyone's work" for the Platform admin, with "Nothing is running now." and "See all schedules". Shared rows say "Started by the schedule at 6:30 am" (or "Started by hand at …"). Stop shows on your own Lead Finder run, never for a Viewer. It asks every 5 seconds while your own work runs, every 30 seconds while only shared jobs run, and not at all otherwise. The "done" toast is for your own work only. Built, waiting for a look.
  - **Decided in the lane (TBC):** Stop only on "Yours" rows; an Admin doesn't see "Old sign-in records" (no tick); with sign-in off, every shared job shows and "Everyone's work" is empty; an ended shared row says "Finished"; "Everyone's work" rows start "By Jo Sample"; the sign keeps the Cpu icon; a row with no page the person can open shows as words only; Property Daily and the newsletters link to Results only. Words not in "Words on screen": "Started by hand at …", "Started by the schedule on <date>", "Finished", "By Jo Sample", "Stop" and "Stopping…".
  - **T5-3, the review** (`security-check` on who sees what with each role; `user-sim` at 1440 and 390 px and by keyboard; `flow-trace` from a job's start to its row leaving): no blockers. Fixed: opening the list put the focus on Stop, so Enter, Enter stopped your own run; the sign was 38px wide on a phone with no number; some rows linked to pages the person can't open; each ask opened a database session per city; a Run now during a running job lost the row's start time; "Started by hand" had no test through the real scheduler.
  - **For Al-khair's look (TBC):** a shared job that starts while nothing runs shows only at the next focus, reload or save (choice 21 asks nothing while nothing runs); the 10-minute "Finished" row is rarely seen, because the sign hides once nothing runs; a finished job sits under "Running for everyone".
  - **Found, not fixed:** the other jobs' `running` checks (Core Signal, the newsletters, the weekly report, search ahead, First calls, My accounts) still each open a session per ask; they can use `running_many` later. The "by hand" mark, the last start and the 10-minute memory are in the server's memory only, so a restart forgets them.
  - **Checks (the lane):** backend fast tests 6,309 passed; `test_v36_running.py` 22 passed; website lint and types clean; `ai-work.test.tsx` 46 passed; `phone-home.js` passes (the sign is 44 by 44px on each phone page). On the joined tree: mypy clean; the running, jobs, schedules, claims and contract tests 233 passed, 1 failed (needs the memory model).
- 8 Dec 2026, **Part 4, joined into `plan-v36`** (`plan-v36-c`; lane commits `89a9c000`, `f6d27269`, `ab04b724`, `48cf081f`, Part 1 joined into the lane first (`956df394`), and the review's fixes `6d43f2b1`, `3197cbc4`, `c19433fb`). No conflict.
  - **T4-1:** one outlined button with the Research tab's icon, the same in each place: "Research this company", or "Research: 3 days ago · Open" with "Research again" beside it while a report is fresh. In the company dialog and the full company page it sits at the top with the header's buttons; in call prep under the quick look; on the lead card it shows the card's own report, else the company's current one, else "Research this company". Nothing for someone without the Research tick; a Viewer sees only "Open". Built, waiting for a look.
  - **T4-2, why one company had 4 rows:** the Research list gave one row per research start, and nothing grouped them. Three things start a second one: "Research this company" is still offered after a failure (a failed research never counts as a current report), "Research again" starts one on purpose, and the Assistant's "Research Northwind" didn't check for one already going. "Didn't finish" rows are researches that failed: a restart mid-research (every push to `master` restarts the backend since 1 Dec), Stop, a limit, or a problem. A 409 refusal never made a row. Not confirmed on the 8 Dec rows yet: at the laptop, read `name_key`, `city_key`, `status` and `created_at` of that company's rows in `companies.research_reports` (read only). **The fix:** `GET /companies/research/reports` gives one row per company (the name and city first asked), the newest try, with `tries` and up to 10 `earlier`; `total` counts companies. The list shows "3 earlier tries", each opening its own report, with "Perth · No website · In HubSpot" on a try that differs from the newest, and "And 2 older tries." past 10.
  - **One research at a time (from the review, with Part 1):** the Research box and the Assistant share `going_or_start` (`research/service.py`): if a research of the company is going, it gives that one back and starts nothing. A lock per company in memory makes the check, the start and the row one step, so two clicks at the same moment start one research.
  - **T4-3:** "Search companies" is full width at the top of the list and takes /, the page's only / handler. "Prep a call" is the page's one Navy button, by "Sync with HubSpot"; it opens "Who are you calling?" in a dialog (full screen on a phone, where Back closes it), and on a phone it's a full-width button under the title. Rows keep their Prep buttons. "Prep a call moved here" shows until the header button is used or the hint is hidden. A search with no company but a matching person offers "Prep a call with Jo Sample?" (with the Call prep tick). Closing a prep returns the focus to the button that opened it. New `scripts/companies-search.js` (free, Chromium, made-up data) checks 1440 and 390 px and the keyboard. Built, waiting for a look.
  - **Decided in the lane (TBC):** the grouping key (two companies with the same cleaned name and city share a row; the same company asked with and without a city stays two rows); call prep leaves out its own "Research again", because the panel's "Research again" at the top remakes call prep; the search's full name is "Search companies by name, website or industry"; the hint's button is "Hide this hint"; the dialog says "Type a person or a company, then pick one to prep the call."; on a phone the search keeps the Filters button beside it; the Assistant's route answers 201 when it gives back a research already going; the lock is keyed by the company's name.
  - **T4-4, the review** (`user-sim` on Companies, the company dialog, the call prep panel and the lead card, at 1440 and 390 px, by keyboard, with each role; `security-check` on the grouped list): no blockers. Fixed: closing a prep could drop the focus to the page; the Assistant could start a second research of a company already being researched; earlier tries couldn't be told apart; the people search sent one wasted request; "And 1 older try." opened the newest report; Back on a phone left Companies; the lead card didn't know the company's current report.
  - **For the look:** on a phone the company dialog's header buttons take 3 rows.
  - **Checks (the lane):** backend fast tests 6,302 passed; website lint and types clean; the touched website tests 1,331 passed; `companies-search.js` passes. The research and Assistant research tests 41 passed; 3 related tests need the memory model.
- 8 Dec 2026, **Part 2, joined into `plan-v36`** (`26e3618a`; lane commits `b3e414a9`, `46883b87`, `13db70df`, `9602e343`, `641f1977`, `a8580ed0`, `1271b3d9`, the review's fixes `a3a266da`, `fe813242`, `5c42dcc7`, `a7373cb8`, and Parts 1 and 3 joined into the lane first, `f0e4465b`). The join's two conflicts were import lines in Companies' `filter-bar.tsx` and `index.tsx` (Part 4's search and Part 2's "New sign"), fixed by hand.
  - **T2-1:** `hubspot_quiet_months` defaults to 0 (Admin settings still allows 0 to 60): every HubSpot company is left out before research and counted. New runs mark nothing "quiet".
  - **T2-2:** just before each web-found company's research (inside Part 1's claim, so a hit frees it), one read-only HubSpot search by domain (`company_by_domain` in `core/hubspot/live.py`, reached through the core's provider, 5 seconds in all). A hit is left out, counted in Left out, and said once at the end: "Checked HubSpot live: 2 more left out." If HubSpot is down or slow: "HubSpot couldn't be reached, so this run used the copy from 18 hours ago." No key: no lookup and no line. The key is never logged, and nothing is written to HubSpot.
  - **T2-3:** `discovery_max_sweeps` is 8 (default and ceiling); sweeps 5 to 8 are new (each sector, each place, by industry, press releases). The feed says "Sweep 5 of 8: looking for 6 more new companies." A run stops sweeping at its target. Near-matches wait behind Results' "In HubSpot" chip until "It's new". The plan's test: 6 in 10 companies in HubSpot, the target of 10 met in 5 sweeps.
  - **T2-4:** the relabel judges saved leads again after each finished "Copy HubSpot" (the schedule or the button; a new `hubspot_synced` hook in `AppSpec`), never changing a lead a person settled or sent. It doesn't run after `engine hubspot-sync` or an export file: run `lead-finder relabel --yes` after those. A left-out HubSpot company's fresh signs (from the last 30 days) are saved as memory notes under its HubSpot name, with `new_sign_for`; Companies shows "New sign" on its row (and phone card), with a "New sign" chip. **Migration `0052_v36_new_signs`:** a partial index on `core.memory` for those notes, so Companies' list doesn't read the whole memory table (the review timed 104 to 154 ms at 200,000 notes without it). A plain build: it blocks writes to `core.memory` while it builds (0.07 s for 200,000 notes here; a few seconds live, not confirmed yet). **How My accounts ranks a company with a new sign:** it doesn't. The monthly scan ranks from lease ends, fresh research reports, its own news pass and Core Signal; it doesn't read memory notes. Such a company reaches "Worth a call" only for another reason, or if the paid news pass finds the same news. Recommended (a rule change, TBC with Levi): make a new sign a reason in the scan. Built, waiting for a look.
  - **T2-5 (a), the Brisbane company in a Sydney run:** discovery kept a company whose page said Brisbane: `clean_city` blanked the city but kept the company, its research then had no city hint, and `extract.md`'s office rule ignored the run's city. Scoring's city check passes any listed place, whatever the run's cities. **Fixed:** discovery leaves out a company a page puts in a known city the run doesn't search (a suburb the rules don't list is kept); a company no page placed is researched with its search's city; `extract.md` picks the office in the run's city first. Which path the 8 Dec company took isn't confirmed yet (no live data here).
  - **T2-5 (b), research that ended at 0:** a score of 0 always means a Drop from a failed check. The choose step sees only the name, website, city and sign, and the exclusions were judged only after research. **Fixed:** `discover.md` asks discovery to skip government bodies, grant-funded not-for-profits, law firms and big banks (the criteria's exclusions 1 to 4), and a company whose own website is on gov.au is left out before research, but not when the news link is on that same site, and not with the rule's `unless` words (a `domains` field on the government exclusion in `criteria.yaml`; the line is in `Criteria_v3.md` section 3). Which cause the 3 companies hit isn't confirmed yet: check each card's failed check at the laptop.
  - **Decided in the lane (TBC):** the live check runs only for web-found, non-test companies in Find new leads runs, and a hit doesn't bring in another company; a near-match counts toward the target; the wording of sweeps 5 to 8 is a first draft; a "fresh" sign's date is in the last 30 days; everyone with the Companies tick sees "New sign"; Gold Coast is outside a Brisbane run; `extract.md`'s city preference also applies to typed-company and watchlist research; the gov.au leave-out waits for Levi's word (S1).
  - **T2-6, the review** (`flow-trace` from a run's start to Results; `security-check` on the live HubSpot calls; the `rule-change` eye on the prompts and rules): one blocker, fixed (the contract files were out of date). Also fixed: the gov.au leave-out could drop a business named in a government media release, and ignored the rule's `unless` words; the live check called HubSpot from the project instead of the core; Companies' "New sign" lookup read the whole memory table; a live hit didn't count in Part 3's Left out.
  - **For M1 and M2 (the laptop):** the paid test set (`lead-finder testset --yes`) for `discover.md`, `extract.md` and `criteria.yaml`, on Al-khair's word; `lead-finder relabel` without `--yes` (free) to count the saved leads that leave Results' default view; `lead-finder rejudge` (free) should change nothing; count `core.memory` before the deploy (free: `SELECT count(*), pg_size_pretty(pg_total_relation_size('core.memory')) FROM core.memory`); and a saved `hubspot_quiet_months` of 12 or `discovery_max_sweeps` of 4 in Admin settings beats the new defaults (M2).
  - **Found, not fixed:** a company no page placed, with no office in the run's city, can still be listed with its other city (a "check the city" flag would help); companies from newsletters and the tools' feeds aren't checked against the run's cities; under many runs at once, a HubSpot 429 counts as "couldn't be reached" for that run's live checks; the relabel runs inside the sync's task.
  - **Checks (the lane):** backend fast tests 6,322 passed and 45 skipped; website 6,782 passed in 388 files; after the fixes and the join, 350 targeted backend tests and the contract gate passed, and 1,902 website tests in 128 files. 21 run tests need the memory model (they pass with a stand-in model).
- 8 Dec 2026, **the final review** (`review-agent` on the whole of `plan-v36` at `9b03358c`, after the five joins): ready with notes, no blockers. Its checks passed: the contract files match `uv run engine openapi`, one migration head (`0052_v36_new_signs`, down and up clean), ruff, mypy, the words on screen and the secrets check.
  - **Fixed after it:**
    - The plan's header, and M2's rollback line: `0052` is an index only, so it can stay if the code rolls back.
    - **A stopped run's Left out list adds up.** The live HubSpot check's line ("Checked HubSpot live: 2 more left out.") is said only when a run ends, so a stopped run's list summed to less than Progress's Left out. The list now ends with "No reason in the log" for the rest, which also covers a run past the log's 1,000 lines (`run/details-data.ts`).
    - **"New sign" counts the sign's own date** (its page date, else the day it was saved), not only the day it was saved, so a sign 29 days old when saved no longer shows for another 30 (`apps/companies/store.py`). One test re-dates its saved note to today, because the tests' runs start on 26 Oct.
    - **One research at a time, even with two names for one website.** The start's lock was by name only, but `same_company` also matches on the domain or the HubSpot id. A start now holds a lock for each part it has, taken in one order (`research/service.py`). The new test failed 1 time in 3 without the fix, and passed 5 of 5 with it.
    - `SCHEMA-0052.md` names the database `leadfinder`. DESIGN.md's "Last updated" names each PLAN-V36 screen.
  - **Left open (TBC):**
    - T1-3's "Done when" says a run's next request waits at the 80% line. The build refuses it and the run stops its research (A3, decided in the lane).
    - T2-5's and T4-2's causes come from the code. Which one hit the 8 Dec companies is not confirmed yet: a read-only check at the laptop.
    - T2-3's "It's new" is covered by two tests (Results' default view, and the button setting the lead to new), with no single test from end to end.
    - The old `/ai/work` route's description in the contract still says "AI working: 2". It isn't on screen.
    - Two flaky tests: `test_sweeps.py`'s resume in the middle of sweep 3 (it fails 3 times in 8 on the base too), and `test_runs_manager.py`'s storm of cancels under load (4 of 4 alone).
  - **Checks:** the website's full suite, 6,873 passed in 390 files (before the review's 2 new tests, which pass with their file's other 35). The touched backend tests: 22 passed in `test_new_leads_only.py` and `test_companies_speed.py`, and 88 in the research tests; ruff, format and mypy clean. The backend's full suite is in the next entry.
- 8 Dec 2026, **the backend's full suite** (integration tests too, with no memory model on this computer; on the tree before the final review's fixes): 9,132 passed, 91 skipped and 140 failed, in 1 hour 20 minutes.
  - **136 fail on the base too.** The same tests on `3b01c1dc` (`plan-v36` before the build), in a worktree of their own: 136 of the 139 that exist there fail the same way. The memory model can't download here (91 "Could not load model" errors, and research that fails because of them), and `COMPANIES.xlsx` stays off GitHub (10).
  - **1 new test needs the memory model:** `test_sweeps.py`'s thin run to sweep 8.
  - **2 were PLAN-V36's, fixed.** The lanes' fast runs leave out integration tests, so these weren't seen:
    - `test_coresignal_trigger_runs.py`: its sample company sat in Melbourne in a Sydney run, and T2-5's city check now leaves it out, as meant. It is in Sydney now.
    - `test_jobs_api.py`: the Jobs page said US$400 left today, not US$150. That is right: a scheduled run's part of the US$500 limit is 80% (T1-3).
  - **1 failed once in the full run, and passes alone and with its file:** `test_health_api.py`'s "Core Signal at 80%" (Claude and the database were marked as problems, probably from other tests' rows). Not confirmed yet: M1's full suite at the laptop shows it.
- 9 Dec 2026, **M3, a first look** (Al-khair, from two screenshots of the live site, which still runs `master` without PLAN-V36): "it is still drop", and the bento on every run page should have "minimal scroll and fits with the screen".
  - **"Drop" on the live site:** live doesn't have PLAN-V36 yet. On `plan-v36` every screen maps the stored values when it shows them (T3-2), so old runs and old Research rows read "Not now" and "D" once it is deployed. Nothing is saved again.
  - **Already in PLAN-V36, from the same screenshots:** "Skipped" is "Left out", and Progress's line adds up (T3-3); the tables and the long list of signs are behind "Show all" (T3-4); a company researched twice is one row in Research (T4-2).
  - **Fixed: the run page fits one laptop screen** (`run/index.tsx`, `run/feed.tsx`, `styles/index.css`).
    - From 1280 by 700 pixels (Reporting's one-screen size, now also a CSS variant, `one-screen:`), the page doesn't scroll.
    - Two columns, 7 to 5: Progress over What happened, and Companies, Cost and What it looked for beside them. The columns end level.
    - The run's state moved onto the bar's line. What happened takes the room left: on a short screen its events scroll inside the box, and a keyboard can reach them.
    - Below 1280px nothing changes: two boxes to a row from 1024px, and one column on a phone, in the same order.
  - **Fixed: the companies' panel shows every column** (`run/details.tsx`). A long name pushed Cost past the panel's edge, as City was in the screenshot. The name now wraps.
  - **Checks:** `scripts/run-page.js` passes. At 1440 by 900 and 1280 by 800 the page ends at 660px, with no scroll. At 1280 by 720, with long events, it fits (720 of 720) and the events scroll inside. On the phone it is one column. The companies' panel, with a long name, has no sideways scroll and shows every column. The run page's and Reporting's 416 website tests pass, with `tsc -b`, eslint, prettier and the build.
  - **Open (TBC):** Al-khair's look at the new layout, at the laptop. What "I observed ?" in the same message meant is not confirmed yet: asked in chat.

- 9 Dec 2026, **the merge check, cut short on Al-khair's word** ("I think we dont need to be strict for this only time"; the `merge-check` skill, in the cloud, at `91b4de4e`): ready with notes, and no blocker in what ran.
  - **Passed:** Ruff, format and mypy (972 files); one migration head (`0052_v36_new_signs`); the contract files match a fresh run; `SCHEMA-0052.md` matches a fresh database (once the run checkpoints' tables were made, as the app makes them on its first run); the gates (3 passed); the backend's fast tests (6,353 passed, 45 skipped); the run page's, Reporting's and the table's website tests (429), the design tests (281), lint, the type check and `npx tsc -b && npx vite build`; `scripts/run-page.js` and `scripts/one-screen.js`. No new package, no key in the diff, every commit names its step, and the lanes' worktrees have no uncommitted work.
  - **Since the final review:** no new route, call, input or secret (the one query change is a bound expression), and the design review of the run page change found nothing to fix.
  - **Not finished, on his word:** the database tests of the 48 test files PLAN-V36 changed, and the website's whole suite. Both ran on 8 Dec (see the entries above). They keep running here, and a failure goes in the Log.
  - **Notes:** the schema map warns that four tables older than this plan have no description (`companies.script_styles`, `core.admin_edits`, `core.hubspot_calls` and `core.hubspot_contacts`).
- 9 Dec 2026, **`master` takes PLAN-V36, on Al-khair's word** ("Merge and deploy now"): `master` moves forward from `e0db5e24` to the build (a fast-forward) and is pushed. A push to `master` deploys.
  - **M1:** the cloud's half is done (the entry above). The laptop's half is open: `npm ci`, the full suite with the memory model, `npm run build`, the load check with 3 runs at once, one real run, and the paid test set on his word.
  - **M2:** the push is the deploy. Open: the deploy is active and `0052` ran; `HARD_DAILY_CAP_USD` to 1,000 in App Platform (until then, a lower value there keeps the day's cap lower, and runs stop at 80% of it, which is the safe side); and in Admin → Settings, `hubspot_quiet_months` at 0 for new leads only and `discovery_max_sweeps` at 8 (a saved 12 or 4 beats the new defaults).
  - **M3:** open: his look at each screen marked "waiting for a look".
  - **M4:** DESIGN.md, `engine/AGENTS.md`, the root `AGENTS.md` and `Criteria_v3.md` are done. The AI Brain's note waits for the laptop.
- 9 Dec 2026, **the deploy, seen from the cloud** (M2's first half; this session's network moved to the "contour" environment, which allows the live site):
  - The live site served the new build about 7 minutes after the push (the front page's `last-modified` is 05:22:57 UTC), and its run page is the one-screen bento. The health check says ok, with the database.
  - **Open at the laptop:** the deploy is active in App Platform, `0052` ran, and M2's settings.
  - **The checks that were cut short finished after the push.** The website's whole suite: 6,875 passed in 390 files. The database tests of the 48 changed test files: 501 passed and 31 failed, and every one of the 31 fails on the memory model this computer can't load ("Could not load model"), as on 8 Dec. The first visit is still 272 kB gzip of JavaScript and 29 kB of CSS.
