# Fast AI, Reporting and a new Deals list: plan, version 31

This plan builds the five changes Al-khair asked for on 4 Dec 2026:
1. **AI is never a bottleneck.** AI tasks answer fast and never come back empty.
2. **AI work you can see.** AI work shows the same way on every page.
3. **Reporting, with Home first.** The Dashboards tab becomes Reporting, and Home goes first in the menu.
4. **Reporting at a glance.** Each report fits one laptop screen and has quick actions.
5. **A new Deals list.** Each deal takes two lines, and the newest deals come first.

Part 1 fixes a live failure, so it ships first, on its own. One Claude Code session builds the plan from top to bottom, on `plan-v31`. Paid checks, real-data checks, merging and deploying wait for Al-khair at the laptop.

**TBC** means to be confirmed.

- **Status:** drafted on 4 Dec 2026 at the laptop. It comes from the five AI Brain notes of 4 Dec (Al-khair's chat) and was checked against the code on `master` (`c99b5ad1`). Built the same day by one Claude Code session on the web, then joined into `master` and pushed on Al-khair's word (see the Log).
- **Built by:** one Claude Code session on the web (claude.ai/code), for Al-khair Pama, like PLAN-V30 (A1). **Signed off by:** Al-khair, for the code and every screen. Levi confirms what is marked **TBC with Levi**.
- **Last updated:** 4 Dec 2026.
- **Progress:** Before the build: 1 of 2 (S0; S1 waits for Al-khair). Parts 1 to 5: 21 of 23 (T1-6's script is built, and its paid run waits for Al-khair; T5-5's phone is built, and its improvements wait for A6). M1 to M6: 1 of 6 (M6). `master` took the whole plan on 4 Dec, on Al-khair's word, and was pushed, which deploys; M1 to M4's laptop checks are still open (see the Log). Part 1 ends at `b012521`.
- **Sources:**
  - The AI Brain's notes of 4 Dec 2026, in `ideas/`. One note for each change:
    - `ai-never-a-bottleneck-fast-answers-never-empty`
    - `show-clearly-when-ai-is-working`
    - `rename-dashboards-to-reporting-and-put-home-first`
    - `reporting-at-a-glance-with-quick-actions-and-ux-psychology`
    - `deals-list-redesign-grouped-two-lines-newest-first`
  - Two mockups. Both are private, so a cloud session can't open them; this plan writes down what the build needs from them.
    - The Deals list (Now and Proposed screens): https://claude.ai/artifact/JBi1Xm3bgoNbMGrn4nq8rk
    - Admin's AI tasks: https://claude.ai/artifact/LEFh3gbBLxavZDPtUvCSzK
  - The code on `master` (`c99b5ad1`), read on 4 Dec (see "What exists already").
  - The Claude API guide (the `claude-api` skill), read on 4 Dec. It covers output limits, streaming, effort and thinking for Opus 5.5 and Sonnet 5.5.
- **Comes after:** [PLAN-V30](PLAN-V30.md) (Dashboards and Core Signal). Its open steps stay with it.
- **What this plan changes in PLAN-V30:**
  - **Choices 1 and 18:** Dashboards is no longer first in the menu, and is named Reporting.
  - **Choice 26 and T4-3:** "Needs you today" moves from the Overview to Home, and the Overview shows numbers only.
  - **T3-3 and T4-1 to T4-3:** these screens are built and waiting for Al-khair's look. Part 4 changes them, so the look is best done once on Part 4's version.
- **The command voice** ("hold V, talk, let go") has no plan yet. PLAN-V30 had named it PLAN-V31, and PLAN-V32 became Research and Deals.

## What it does

**Part 1: AI is never a bottleneck.**
- **Room to answer.** Claude gets more room, and a cut-off answer is tried again a different way, not the same way.
- **No blank waits.** Each page shows an answer without AI at once, and Claude's answer replaces it.
- **Made ahead.** Deal reviews are made each morning, before anyone asks.
- **AI tasks in Admin.** Admin's settings get one row for each AI task.
- **A quality test** picks each task's model and effort.

**Part 2: AI work you can see.**
- **One shared "AI is working" piece** says what AI is doing now, its steps, about how long it takes, and whether you can leave.
- **A sign in the top bar** shows AI work that is still running.
- **A notice** says when a task is done.
- **An AI-made mark** labels what AI wrote, to check before it is sent.

**Part 3: Reporting, with Home first.**
- **Dashboards becomes Reporting.** Home is "my day" and comes first in the menu. Reporting is "how are we doing".

**Part 4: Reporting at a glance.**
- **One laptop screen.** Each report fits one screen, with up to three quick actions at the top and two more numbers.
- **UX psychology.** A few proven nudges lead the eye to the one thing that needs action. Example: "$240K at risk in 2 quiet deals".

**Part 5: A new Deals list.**
- **Two lines a deal,** newest first by default, or grouped by rating.
- **A next-step button** on each row.
- **Dates in words,** like "Overdue 19 days".
- **Counts on the rating filter.**

## Why

- **3 Dec 2026, 20:55 UTC:** a live deal review hit Claude's 16,000-token limit twice. Each try took about 1 minute 55 seconds, because thinking counts toward the limit. It failed after about 4 minutes with "Claude's answer came back incomplete". Call prep fails the same way.
- **The second try can't work.** Today a cut-off answer is thrown away and tried again with the same settings, so it fails again.
- **No fallback.** Only call notes works without AI. The request log saves tokens and cost, but not how long a request took.
- **Al-khair, 4 Dec:** "Contour is an AI product, so the AI must never be the bottleneck." Cost is no concern.
- **Al-khair, 4 Dec, on AI work:** AI tasks take seconds to minutes. If the screen doesn't say what's happening, people think it's stuck. Then they click again or leave, and paid work gets repeated.
- **Al-khair, 4 Dec, on the name:** Home and the Dashboards Overview both answered "where do I look first?", so people would mix them up.
  - "Reporting" is the word the team already knows from HubSpot (Reporting > Dashboards). Familiar labels are found fastest (NN/g).
  - Names ruled out: Reports (Research saves a report per company), Overview (the lead card's tab), Today (the Assistant's tab) and Performance (no tool uses it as a menu label).
- **Al-khair, 4 Dec, on Reporting:** "people don't want to scroll". At a glance they should see everything and act from there.
- **Al-khair, 4 Dec, on Deals:** the list is "not so modern". 7 or 8 columns read like a spreadsheet, and he wants the latest deals first, not last year's. He loves the mockup and wants a few more improvements (not named yet, A6).

## Go signals

| Say | Where | What it does |
|---|---|---|
| `implement v31` | a cloud session | S0, then Parts 1 to 5 in order, from the first step that isn't ticked |
| `merge v31 ai` | the laptop | Part 1 only: the checks the cloud can't run, the `merge-check` skill, then `master` moves to Part 1's last commit. No push |
| `deploy v31 ai` | the laptop | pushes `master`, which deploys Part 1, then checks live (M2) |
| `merge v31` | the laptop | Parts 2 to 5: the same checks, then `master` moves to `plan-v31`. No push |
| `deploy v31` | the laptop | pushes `master`, which deploys the rest, then checks live (M4 and M5) |

- Saying `implement v31` is Al-khair's word for S0, and for pushing `plan-v31` to GitHub after each step. Never `master`.
- **A push to `master` deploys the live site** (since 1 Dec 2026). So a merge never pushes. The push is the deploy.
- Paid steps, real-data checks, HubSpot writes and changes to live settings wait for his own words, at the laptop.
- Each screen waits for his look. The session marks it "built, waiting for a look" and carries on.

## Decided in chat (4 Dec)

1. **AI never blocks.** Every AI task answers fast and never comes back empty. Cost is no concern.
   - Aim: an answer on the page in under a second, and Claude's answer in 10 to 30 seconds (TBC).
2. **One way to show AI work, everywhere.** Use the same words everywhere: Researching, Reviewing, Writing, Checking. Never just "Loading" for AI work.
3. **Dashboards becomes Reporting.** The menu: Home, Reporting, Companies, Research, Deals, Assistant, Lead Finder, Admin.
   - Home is "my day". Reporting is "how are we doing".
   - Typing "dashboard" in Ctrl+K still finds it.
   - The address becomes `/reporting`, and `/dashboards` sends people there.
   - The access-tick keys stay `dashboards.*`.
4. **Reporting fits one laptop screen** (about 1280 by 800) with little or no scrolling. Detail opens on a click, not below the fold.
5. **Quick actions on each report:** one main button and at most two others. They use flows the site already has.
6. **UX psychology helps people act.** Never dark patterns: no fake urgency, and no shaming a rep in front of the team.
7. **The Deals list follows the mockup:** two lines a deal, newest first, a next step on each row, dates in words, and counts on the rating filter.
   - Kept from today: J and K, Enter, filters in the address, flat rows, 10px corners and no pills.

## Words used here

- **AI task:** one kind of request to Claude, like a deal review or a call prep script. The request log names each one in its `step` column.
- **Output limit (`max_tokens`):** the most Claude may write in one answer, thinking included. A **cut-off** is an answer that hit it (`stop_reason` is `max_tokens`).
- **Effort:** how hard Claude thinks: low, medium, high, xhigh or max. Lower effort is faster and shorter.
- **Quick answer:** what a page shows at once, without AI, before Claude's answer arrives. Example: the deal's own checks.
- **Made ahead:** AI work done by a morning job, so the answer is ready when someone opens the page.
- **Lit number:** the one number on a report shown in the accent colour, so the eye lands on it first.

## What exists already (so nothing is built twice)

Read on 4 Dec 2026 on `master` (`c99b5ad1`). Backend paths are from `engine/backend/`, website paths (marked F) from `engine/frontend/src/`.

**Claude's client** (`core/claude/client.py`)
- `MAX_TOKENS = 16_000` (line 38) goes on every request (line 227). No caller can change it.
- Thinking is always adaptive (line 230). Effort is `effort or self._effort`, from `claude_effort` (lines 156, 171 and 232).
- Requests are not streamed (`messages.create`, line 296). The timeout is `claude_timeout_seconds`, 300 (`core/config.py:414`).
- On a cut-off, `build_reply` raises nothing. It logs `claude_stopped_early` (lines 398-399) and returns `parsed=None`.
- When the daily cap fills during a paused turn, the loop stops (lines 250-252). The answer then comes back incomplete.
- Model ids: `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5` (`core/config.py:49`).

**The second try** (in `apps/companies/`). None of the four tasks looks at `stop_reason`. Each makes one more try with the same model, effort and limit, adding "Your last answer didn't fit the form."
- **Deal review:** `deals/review.py` `_run` (line 1049), retry at lines 1088-1096. Model `model_prep` (Sonnet 5.5), effort `claude_effort`. No fallback without AI.
- **Call prep:** `prep.py` `_run` (line 770), retry at lines 819-829 (it drops the web). Model `model_prep`. No fallback.
- **Pre-read:** `meeting_form.py`, retry at lines 662-663. Model `model_meeting_form` (Sonnet), fixed `EFFORT = "medium"` (line 82). The facts are saved before Claude is asked, so they still show if the draft fails.
- **Call notes:** `notes.py`, retry at lines 806-807. Model `model_notes` (Haiku), fixed `EFFORT = "medium"` (line 79). It has a full fallback: the note goes to the rep's batch to sort by hand.
- The user words are "Claude's answer came back incomplete. Review it again." (`deals/review.py:120`), and "… Try again." in `prep.py:107` and `meeting_form.py:98`.

**Settings** (`core/config.py`; editable keys at lines 77-91; labels in `core/prefs/service.py:237-250`)
- Effort: `claude_effort` (medium; "Claude effort" in Admin), `claude_effort_discover` and `claude_effort_research` (both medium). Effort is fixed in code for the pre-read and notes (medium) and the Assistant (low, `assistant.py:74`).
- Models: `claude_model` (Opus 5.5), `model_prep` (Sonnet 5.5; also deal review and account news), `model_notes` (Haiku 5.5; also the Assistant), `model_meeting_form` (Sonnet), `model_deep` (Sonnet), and `model_discover/search/extract/why` (none means `claude_model`).
- No per-task output limit or thinking setting.

**Spending limits**
- The daily cap is `daily_cap_usd`, US$150 (ceiling 300), with a US$0.80 hold for each request (`core/claude/daily.py`). It is checked before a request starts.
- The task caps are in `core/claude/budget.py`, also checked before each request:
  - `deal_review_cap_usd`: US$5 a day for all reviews together (`config.py:607`).
  - `prep_cap_usd`: US$0.25 a company. `search_ahead_cap_usd`: US$5.
  - `meeting_form_cap_usd`: US$0.10. `notes_cap_usd`: US$0.01.
- The lanes are People 4, Runs 2 and Jobs 1 (`config.py:418-420`). A request waits for a place, then is never stopped.

**The request log** (`core/searches/models.py`, table `core.searches`)
- `step` is the task name. It has model, tokens, cost, `stop_reason` and `answer_ok`.
- It has no time taken and no effort.

**Morning jobs**
- The HubSpot sync runs at 6:00, on by default (`core/schedules/core_jobs.py:93-106`).
- Call prep's search ahead (`companies.search_ahead`) runs at 6:30 on weekdays (`apps/companies/jobs.py:66`, spec at 338-350). It is off by default, and covers companies with an open deal, then the Lead Finder's good leads. Whether it is on live: TBC (S1).
- Pre-reads (`meeting_job.py:380`) run at 6:40, off by default.
- No job makes deal reviews ahead.
- Jobs run one at a time, in the Jobs lane (`runner.py:132`).

**Every AI task** (the log's `step`, its file, and how the page shows it today)

| Task | Step and file | On screen today | Progress from the server |
|---|---|---|---|
| Lead Finder run | `discover`, `rivals`, `search:*`, `extract`, `why` (`apps/lead_finder/`) | Progress card, bar and "3 of 10 companies", still "Live" dot (F `apps/lead-finder/run/index.tsx:252-266`) | events stream (`core/api/runs.py:156-205`) |
| Research tab report | the run's research steps | "Researching {name}", findings as they arrive (F `apps/research/running.tsx`) | events stream |
| Deal review | `deal_review` (`deals/review.py:1028`) | "Reviewing this deal." over grey lines (F `apps/deals/review.tsx:195-198`) | polls every 2 s, no stage |
| Call prep | `prep:web`, `prep:script` (`prep.py:742`) | its own `Searching` bar: "Facts from HubSpot / Web check / Script" (F `apps/companies/script-header.tsx:35-64`) | polls `prep.stage` 0 to 3 |
| Pre-read | `meetings:form` (`meeting_form.py:697`) | `StepTrail`: "Reading HubSpot / Writing the summaries / Ready for you to check" (F `.../pre-read/draft-progress.tsx:63`) | polls every 2 s |
| Call notes | `notes:sort` (`notes.py:838`) | "Sorting the note." (F `apps/companies/call-logs/note-card.tsx:125-137`) | polls every 2 s |
| Assistant command | `assistant:command` (`assistant.py:302`) | "Working it out", "Checking HubSpot." (F `apps/assistant/voice/bar.tsx:300-302`) | one request |
| Assistant research | the run's research steps | a corner panel on every page (F `apps/assistant/card/research-tray.tsx`); a reload forgets it | events stream |
| Account news | `account_news` (`accounts/news.py:104`) | monthly scan, no screen | none |

- **Pieces to reuse:**
  - `StepTrail` (F `components/motion/step-trail.tsx`) fills a step only when the server says it arrived. Only the pre-read uses it.
  - `SpinOnce` (F `components/motion/spin-once.tsx`) is used only by Meetings' Sync.
  - `WaitingForClaude` (F `components/waiting-for-claude.tsx`) says "Waiting for Claude: N ahead of you."
- **No "done" notices yet.** Toasts are Sonner (F `components/ui/sonner.tsx`, mounted at F `App.tsx:32`), but no task uses them to say "done".
- **The top bar takes a project's button** through `AppModule.topBar` (F `shell/top-bar.tsx:22-36`).
- **AI-made marks today:**
  - The pre-read has "Written by AI" with a Cpu icon, and "Edited by you" (F `.../pre-read/summaries.tsx:57-70`).
  - The deal review shows only "Reviewed {date}." (F `apps/deals/review.tsx:187`).
- **DESIGN.md's motion rules:** "Nothing pulses, spins or loops, ever." (lines 178, 317 and 334). "Always show status." (line 20).
- **DESIGN.md's word rules:** sparkle icons, robot mascots and "AI-powered" are banned (lines 285 and 315).

**Dashboards, menu and Home**
- **The menu:** F `modules.ts:23-30` lists Dashboards, Companies, Research, Deals, Assistant and Lead Finder. Dashboards has `aboveHome: true` (F `apps/dashboards/module.tsx:47-63`). Home is `{ to: '/', label: 'Home' }` (F `shell/nav.ts:194`). The menu is drawn in F `shell/app-sidebar.tsx:270-300`.
- **Routes:**
  - Website: `dashboards` and `dashboards/:module` (F `apps/dashboards/module.tsx:64-83`), with `BUILT_MODULES = ['overview','bd','sales']`.
  - Backend: `route_prefix="/dashboards"` (`apps/dashboards/app.py:17`), with `GET ""`, `PUT /star` and `GET /{module}` (`apps/dashboards/api.py`).
  - **An old address sending to a new one:** `MovedAddress` keeps the query and hash (F `apps/assistant/old-route.tsx`, table in `old-addresses.ts:18-24`).
- **Words users see:**
  - Website: F `apps/dashboards/names.ts:7` (the menu, crumb, Ctrl+K and page title), `params.ts:74-75`, `states.tsx:146`, `apps/dashboards/words.ts:19-20`, F `components/dashboards/words.ts:36`, F `auth/can.ts:83` and F `apps/lead-finder/admin/settings-groups.ts:41` ("Dashboards targets").
  - Backend: `apps/dashboards/service.py:68`, `core/api/access.py:47` ("You don't have access to Dashboards.") and `apps/dashboards/app.py:16`.
  - Ctrl+K keywords: F `apps/dashboards/names.ts:15`.
- **Ticks:** `dashboards.overview`, `dashboards.bd` and `dashboards.sales` (`core/auth/features.py:48-50` and 64-66; F `auth/can.ts:21-23`).
- **Home today** (F `shell/home.tsx`):
  - the greeting (lines 137-172);
  - a card grid (lines 188-207): the Lead Finder's wide card, then the Dashboards, Deals, Companies and Research cards, then Runs and cost, then the Assistant card;
  - "To be developed" (lines 289-312).
  - No "Needs you today". "Start a run" is on the Lead Finder card (F `apps/lead-finder/home-card.tsx:309`), and "Find a company" on the Companies card (F `apps/companies/home-card.tsx:81-86`). "New claim" doesn't exist yet (PLAN-V30 Part 5).
- **Today:** `GET /companies/assistant/today` (`apps/companies/api_assistant.py:228`) gets the list from `build_today` (`apps/companies/today.py`). It is shown at F `apps/assistant/today/index.tsx`.
- **The reports:**
  - BD and Sales: a question card, 4 KPI cards, a main chart and a side chart side by side, then "Do next" (F `apps/dashboards/standard-view.tsx:187-249` and `sales-view.tsx:131-185`).
  - Overview: a question card, one card per module, then "Needs you today" (F `overview-view.tsx:59-109`).
  - The server sends up to 8 "Do next" rows (`DO_NEXT_MAX`), and all 8 show. There is no "See all".
- **KPIs** (`apps/dashboards/metrics.py`):
  - BD: First meetings booked, Calls made, Call to meeting rate, Waiting for a follow-up.
  - Sales: Won this quarter, Pipeline cover, Win rate, Deals gone quiet.
- **"Do next" actions** (F `apps/dashboards/actions.ts:96-129`, `use-row-actions.ts`, `drafts.ts`, `draft-queue.ts`):
  - Links: `call_now` opens call prep (`prepHref`), and `open_deal` and `move_date` open the deal.
  - Assistant cards: `draft_follow_up`, `draft_nudge`, `send_proposal`, `set_reminder` and `hand_over`.
  - "Draft all".
- DESIGN.md's Dashboards section is at lines 208-244. Nothing yet says a page should fit one screen.

**The Deals list**
- **Website:** F `apps/deals/index.tsx`, `columns.tsx`, `params.ts`, `words.ts` and `rating.tsx`.
  - **7 columns** (`columns.tsx:120-121`): Deal (the company under it), Rating, Top flag (with its action), Stage (with days in stage), Amount, Close date and Last contact. Owner makes an 8th column in the Everyone view. Dates are shown as dates, not in words.
  - **Filters:** owner, a rating switch (All, Red, Amber, Green; no counts) and search.
  - **The counts sentence** is `countsSentence` (`words.ts:47-55`), like "You have 20 active deals: 3 red, 5 amber and 12 green."
  - **J, K and Enter** come from the shared F `components/data-table.tsx`.
  - **Address params:** `owner`, `rating`, `q` and `page`, with 50 a page (`params.ts:46-63`).
  - **On a phone,** columns just hide.
- **Backend:** `GET /api/v1/companies/deals` (`apps/companies/api_deals.py:101-129`, `deals/service.py:231-293`).
  - **The order** (`_order`, `service.py:166-183`) is rating, then flags, then the top flag, then the close date, then the name. The whole list is rated and sorted in memory, then cut into pages.
  - **`DealRow`** (`deals/schemas.py:49-70`) has no created date.
  - **`HubSpotDeal`** already stores `created_in_hubspot` (`core/hubspot/models.py:175`, from HubSpot's `createdate`), `stage_entered_at` and `last_contacted`.
  - **Only active deals are listed.**
- **Flags and rating** (`deals/checks.py`, `deals/rules.yaml`):
  - The flags, in order: close_date_passed, no_next_step, no_contact (14 days), stuck_in_stage (45 days), senior_not_contacted (90 days), no_decision_maker, incumbent_or_competitor and few_contacts.
  - 2 flags make red, 1 makes amber, and none makes green. Each flag has one suggested `action`.
- **Flows a row can use:**
  - Call prep (`/companies/:id?prep=1`).
  - The task dialog (F `apps/deals/task-dialog.tsx`).
  - "Update HubSpot" (F `apps/deals/fills.tsx`, backend `deals/update.py`). It fills `next_step`, `close_date` and `amount` only when the field is empty.
  - There is no flow to change a close date that is already set, and none to add a contact.
- **A helper for dates in words** exists: F `apps/companies/dates.ts:44` ("5 days ago", "4 months ago").

**Tests and migrations.** The newest migration is `0038_v30_tracking`. PLAN-V30 named `0039` and `0040` for finance and Ops, but neither is built. Each plan takes the next free number when it builds, so this plan's first migration is `0039` if it comes first.

## Choices made for you

**Every part**
1. **Where the code goes.**
   - The client's changes stay in `core/claude/`.
   - The deal review's changes stay in `apps/companies/deals/`, and call prep's in `apps/companies/`.
   - The running-work list (Part 2) is a hook in core that each project fills, like `core/company_leads.py`.
   - The website gets F `components/ai-working/` and F `components/next-step/`.
2. **Today's behaviour is the default.** Every new setting starts at today's value, so a deploy changes nothing until a setting is changed. There are three exceptions, each on Al-khair's word of 4 Dec:
   - the bigger output limit;
   - the different second try;
   - the daily cap no longer stopping a started answer.
3. **Spending limits stay Al-khair's.** New caps and new values are his to set (A3). The plan proposes numbers. Cost is no concern, but the caps still guard against a loop that spends by mistake.
4. **Names.** Made-up names only, like "Northwind", in code, tests, this plan and commits.
5. **No new packages.**

**Part 1: AI is never a bottleneck**

6. **More room, streamed.**
   - **The limit.** The output limit follows the effort: low 16,000, medium 32,000, high 48,000, xhigh and max 64,000 (TBC, A3). Each task can override it in Admin (choice 11).
   - **Streaming.** The Claude API guide says a request that isn't streamed should stay near 16,000, to keep under the SDK's HTTP timeouts. So the client streams and reads the final message (`stream` with `get_final_message`), with the same structured form, fallbacks and caching.
   - **First check.** The installed SDK must support `fallbacks` on a streamed request. If it doesn't, stop and ask.
   - **Also gained.** Streaming makes a live "Writing" stage possible later.
7. **A different second try.** The client returns `stop_reason`.
   - **A cut-off** (`max_tokens`) is tried once more at low effort, with the same output limit.
   - **A form miss** (finished, but not in the form) keeps today's second try.
   - **The log** keeps both tries, with their settings.
   - **Order:** the deal review and call prep first, then the pre-read and notes.
8. **Limits never stop a started answer.**
   - The daily cap and the task caps still refuse a request before it starts.
   - Once a request has started, its paused turns finish even if the cap fills meanwhile (`client.py:250-252`). The spend is counted after.
9. **Quick answers.**
   - **The deal page** shows a quick review at once: the deal's flags in words, the stage's next steps (from `playbook.yaml`) and what's missing. It is marked "From the deal's checks. Claude's review is on its way." Claude's review replaces it. If Claude fails, the quick review stays, with the error words and "Review again".
   - **Call prep** already opens on the quick facts (PLAN-V18) and says "Written from our HubSpot copy until the new one is ready." This step checks that nothing on the prep page waits blank for Claude, and fixes what does.
10. **Made ahead each morning.**
    - **The job.** A new job, `companies.deal_reviews_ahead`, runs at 6:15 on weekdays, after the 6:00 sync (TBC). It reviews each open deal whose saved review is older than the deal's last change, or older than 7 days (TBC). The most recently changed go first.
    - **Its limits.** It has its own cap, `deal_reviews_ahead_cap_usd`, outside the US$5 daily review cap. Its value is TBC (A3).
    - **Speed.** It runs up to 3 reviews at once (a setting), so it finishes before 8:00 (TBC). T1-6 measures the time.
    - **Off by default.** Al-khair turns it on after A3.
    - **Call prep's search ahead** covers more companies: open deals, then good leads, then each owner's My accounts picks. Its cap stays US$5 until A3. Turning it on live is Al-khair's word (S1).
11. **Admin, Settings, "AI tasks".** One row per task:
    - **Rows:** deal review, call prep (web and script), pre-read, call notes, Assistant command, account news, and the Lead Finder's discover, research, extract and Why now.
    - **What a row has:** the model, the effort, a "Think first" switch, the output limit (shown, following the effort, with an override), the usual time (the median of the last 30 days), the failures in the last 30 days, and Reset.
    - **The "Think first" switch** shows for Sonnet 5.5 only. Off, it sends thinking only between tools (`between_tools`), which the API accepts only at high effort or below. Opus 5.5 can't turn thinking off, so its rows have no switch.
    - **Settings.** Existing settings are reused: `claude_effort_discover`, `claude_effort_research` and the `model_*` keys. New keys follow their names, and the efforts fixed in code (pre-read, notes, Assistant) become settings with today's values.
    - **Who changes them.** Only the Platform admin.
12. **The request log saves time and effort.** It gets two new columns, `duration_ms` and `effort` (migration `0039_v31_ai_tasks`, or the next free number). The usual time and the failures come from them.
13. **The quality test picks each default** (T1-6, at the laptop).
    - **The tasks:** deal review and call prep, on 10 open deals and 10 companies from the laptop's HubSpot copy. Their names stay out of git and the Log.
    - **Four setups:** Sonnet 5.5 at low and at medium, with no up-front thinking; and Opus 5.5 at low and at medium.
    - **Grading:** the script saves time, tokens, cost and cut-offs. It prints the answers side by side with the setup hidden, and Al-khair grades each 1 to 5.
    - **The pick:** each task keeps the best setup that is still fast (Claude's answer in 30 seconds or less, TBC).

**Part 2: AI work you can see**

14. **One "AI is working" piece** (F `components/ai-working/`). It shows, top to bottom:
    - a verb and the subject: "Reviewing Northwind's deal";
    - what AI is doing now, from the server: "Reading 12 news items";
    - the steps, with `StepTrail`;
    - about how long it takes: "Usually about 20 seconds", from the log's median (choice 12). With fewer than 5 past requests, it says nothing about time;
    - whether you can leave: "You can leave this page. We'll tell you when it's done.";
    - the wait line, when there is a queue (`WaitingForClaude`).
15. **The words.** The verbs are Researching, Reviewing, Writing, Checking and Reading. "Loading" stays for plain data only.
    - The server sends the stage and its numbers. The words live in one file, F `components/ai-working/words.ts`, like the run's `describeEvent`.
    - Fix "Researching..." to "Researching…" (call prep).
16. **No new motion.** DESIGN.md says nothing pulses, spins or loops. So the piece moves only by `StepTrail` filling, and by the words changing as the server reports. Al-khair may allow one quiet motion for AI work only (A5). Until then, none.
17. **The server's stage.** The deal review, pre-read and call notes get a `stage` like call prep's. Each task names its steps:
    - **Deal review:** Reading the deal, Checking HubSpot, Writing the review.
    - **Pre-read:** as today.
    - **Call notes:** Reading the note, Sorting it.
18. **Where it goes.** The deal review, call prep (it replaces call prep's own `Searching` bar), the pre-read, call notes, the Research report's header, the Assistant's research panel, and the Lead Finder run's header. The run keeps its progress bar and feed.
19. **The top-bar sign.**
    - **The route.** `GET /api/v1/ai/work` lists the person's own running AI tasks: its kind, subject, stage, start time and link. Each project fills it through a hook in core.
    - **The sign.** It is still: "AI working: 2". A click opens the list.
    - **When it polls.** Every 5 seconds while something runs, and not at all when nothing does. It also checks again after you start a task.
    - **A reload** keeps the sign, unlike today's research panel.
20. **The "done" notice.** When a task you started finishes while you're on another page, a toast says "Deal review ready: Northwind" with "Open". A failure says so in the plain error words.
21. **The AI-made mark.** One shared label, built from the pre-read's: the Cpu icon and "Written by AI. Check it before you send it."
    - It goes on the deal review, the call prep script, the Research report and the Assistant's drafts.
    - Where people can edit the text, an edit changes it to "Edited by you".
    - No sparkles and no "AI-powered" (DESIGN.md).

**Part 3: Reporting, with Home first**

22. **The name.** "Reporting" replaces "Dashboards" in every word users see (the list in "What exists already"), in the website and the backend.
    - **Ctrl+K** keeps "dashboard" and "dashboards" as keywords.
    - **Admin's settings group** becomes "Reporting targets".
23. **The address.**
    - The website uses `/reporting` and `/reporting/:module`.
    - `/dashboards` and `/dashboards/:module` send people there with `MovedAddress`, keeping `?scope=` and the rest of the query.
    - The API paths (`/api/v1/dashboards`) and the tick keys (`dashboards.*`) stay as they are. Users never see them, and renaming them would change the contract for no gain.
24. **The menu.** Home, Reporting, Companies, Research, Deals, Assistant, Lead Finder, Admin. Reporting loses `aboveHome`.
25. **Home is "my day"**, top to bottom:
    - the greeting;
    - the top 3 of "Needs you today", with "See all in Today" (from `build_today`). The full list stays in the Assistant's Today;
    - quick actions: Start a run and Find a company. New claim joins them once PLAN-V30 Part 5 ships;
    - the Lead Finder and Companies cards;
    - a slim Reporting card: one line per module with its status word and headline number, linking in;
    - the other cards as today.
26. **The Overview shows numbers only.** Its "Needs you today" moves to Home, including Core Signal's newest big move. This changes PLAN-V30 choice 26 and T4-3.
27. **Claims and Card coding:** in Reporting or a Finance tab of their own. This waits for PLAN-V30's S2 (L3).

**Part 4: Reporting at a glance**

28. **One screen at 1280 by 800.** Top to bottom:
    - the question and today's answer on one line;
    - the quick actions (choice 29);
    - 4 compact KPI cards;
    - one main chart;
    - the top 3 "Do next" rows, with "See all 8", which opens a side panel.
    - The side chart opens on a click, as a tab beside the main chart. On a phone the page scrolls, as today.
    - The server still sends up to 8 rows.
29. **Quick actions.** One main button and at most two others. Each uses a flow that exists:
    - **BD:** "Call the next lead" (main; call prep for the top lead waiting for a follow-up) and "Draft all follow-ups" (Draft all).
    - **Sales:** "Nudge quiet deals" (main; Draft all nudges) and "Fix close dates".
    - **"Fix close dates"** opens Deals filtered to overdue close dates. For that, the Deals list gets a `flag` filter in this part.
    - **The Overview** gets no quick actions. Its cards link into each report.
30. **Two more numbers,** both **TBC with Levi** (L2). They are built in `metrics.py` with tests, and each can be hidden by a setting.
    - **Value at risk** (Sales): the open dollars in quiet or overdue deals. It is the main line of the "Deals gone quiet" card: "$240K at risk in 2 quiet deals".
    - **Days to first meeting** (BD): the median days from a lead's first call to its first meeting, in the last 90 days. It is a note under the funnel.
31. **Nudges that help people act**, each with its place:
    - **Progress to a target:** a bar that says "4 to go" on each KPI with a target.
    - **Open loops:** "3 follow-ups waiting" in the "Do next" heading.
    - **Loss framing:** "$240K at risk" on Sales.
    - **One lit number:** the KPI furthest behind its target is shown in the accent. None is lit when all are on track.
    - **Few choices:** at most 3 quick actions and 3 rows.
    - **The target as the anchor:** "12 of 16" beside each number.
    - **A small win:** "Target hit" with the On track mark, once, with no animation.
    - **The guard rails:** no fake urgency, and no countdowns that aren't real. The "by rep" chart is ordered by name, never ranked, and no single rep is shown in red.

**Part 5: A new Deals list**

32. **Two sorts.** The address param is `sort`, and the default is left out.
    - **Newest first** (the default): by HubSpot's created date, newest first, with deals that have no date last. Each row says "Created 3 days ago" and shows its rating mark.
    - **By rating:** Red, Amber and Green groups, each with its count and open value, newest first inside each. A group folds shut with a click. The counts and values are for the whole list, not the page.
33. **Two lines a deal.**
    - **Line 1:** the deal, the company, "Created 3 days ago", the rating mark, the top flag's words, and "Last contact 3 months ago".
    - **Line 2:** the stage, its days in stage, the amount, the close date in words, the next-step button, and the owner's initials (Everyone view).
34. **Dates in words,** with the exact date on hover.
    - "Overdue 19 days" is a Terracotta badge, and "Closes in 8 days" is plain words.
    - Days in stage get an Ochre badge from 45 days (the `stuck_in_stage` rule).
    - They reuse F `apps/companies/dates.ts`.
35. **A next-step button on each row,** from the top flag. Reporting's "Do next" and Deals share one module, F `components/next-step/` (it takes over `placeOf` from F `apps/dashboards/actions.ts`).
    - `no_contact` and `stuck_in_stage`: "Call now" (call prep).
    - `no_next_step`: "Set a next step" (the existing fill, since the field is empty).
    - `close_date_passed`: "Fix the close date". This changes a close date that is already set, which is a new HubSpot write. It shows a review card first, like the fills, and waits for A7. Until then it opens the deal.
    - `few_contacts`, `no_decision_maker` and `senior_not_contacted`: "Add a contact". No flow exists, so it opens the deal in HubSpot (A8).
    - No flag: "Open".
36. **Counts on the rating filter.** It reads "All 12, Red 3, Amber 4, Green 5", and replaces the counts sentence. A screen reader still hears the sentence.
37. **Kept as today:** J and K, Enter, filters in the address, 50 a page, flat rows, 10px corners and no pills.
38. **The phone (390px)** isn't drawn yet. The two lines stack. It is built, waiting for a look.
39. **Old deals** are only sorted lower, not hidden (A9). Newest first moves an old red deal down, and the Red filter still finds it.

## Words on screen

- "Reviewing Northwind's deal" · "Reading 12 news items" · "Usually about 20 seconds" · "You can leave this page. We'll tell you when it's done."
- "AI working: 2" · "Deal review ready: Northwind" · "Written by AI. Check it before you send it." · "Edited by you"
- "From the deal's checks. Claude's review is on its way."
- "Reporting" · "Needs you today" · "See all in Today" · "See all 8"
- "Call the next lead" · "Draft all follow-ups" · "Nudge quiet deals" · "Fix close dates"
- "4 to go" · "3 follow-ups waiting" · "$240K at risk in 2 quiet deals" · "Target hit"
- "Newest first" · "By rating" · "Created 3 days ago" · "Overdue 19 days" · "Closes in 8 days" · "Last contact 3 months ago" · "All 12" · "Red 3"
- Admin: "AI tasks" · "Think first" · "Usual time" · "Failures, last 30 days" · "Reset"

The final words follow `engine/DESIGN.md` and PLAN-V15's words for errors.

## What it costs

- **To build:** time only. Every test uses the fake Claude.
- **Bigger answers:** a cut-off answer could cost more. At Opus 5.5's US$20 per million output tokens, 32,000 tokens is at most about US$0.64, and 64,000 about US$1.28. Sonnet 5.5 costs half that. Most answers stay well below the limit.
- **Deal reviews made ahead:** the number of open deals times the cost of a review. Neither number is known yet (TBC). T1-6 measures one review's cost, and the job reviews only deals that changed.
- **The quality test (T1-6):** 2 tasks × 4 setups × 10 samples is 80 requests. That is about US$30 at most (TBC), on Al-khair's word at the laptop.
- **New packages:** none.

## Who builds it

One session builds every step in order. It hands each step to the right agent and keeps the plan, the ticks and the commits itself.

| Work | Agent | Skills |
|---|---|---|
| Backend: the client, the log, the jobs, the routes, Deals and the metrics | `backend-agent` | `api-change`, `db-migration` |
| Screens | `frontend-agent` | `ui-build`, `design-review`, `dataviz` |
| Each part's check | `review-agent` | `flow-trace`, `security-check`, `user-sim` |

**Migrations:** `0039_v31_ai_tasks` (T1-2: `duration_ms` and `effort` on `core.searches`), or the next free number if PLAN-V30's finance joins `master` first. Part 2's running-work list and Part 5 need no new table (TBC at the build).

## How to work this plan (in a cloud session)

Same as PLAN-V29's "How to work this plan" and "Cloud set-up", with `plan-v31` for `plan-v29`. Five additions:
- **Start on `plan-v31`, not `master`.** At claude.ai/code pick the branch `plan-v31`, then say `implement v31`.
- **Never push `master`.** A push to `master` deploys the live site.
- **No keys in the cloud.** Use the fake Claude in `tests/`. A step that needs a real answer ships a free script for the laptop.
- **Part 1 first, and mark its end.** When T1-5 is done, write Part 1's last commit in the Log. `merge v31 ai` moves `master` there. T1-6 runs at the laptop, so it doesn't hold up `deploy v31 ai`.
- **The mockups are private.** Build from this plan's words. Al-khair compares each screen with the mockups when he looks.

## Before the build starts

- [x] **S0. The branch and the computer.**
  - `plan-v31` is already on GitHub with this plan (pushed on 4 Dec): `git fetch origin`, `git switch plan-v31`, `git pull`.
  - Set up the computer, as in PLAN-V29.
  - Run the baseline and write the counts in the Log.
  - Check that the newest migration is still `0038_v30_tracking`. If not, shift this plan's number.
  - **Done when:** `plan-v31` is on GitHub, the fast backend tests and the website tests pass, and the Log has the baseline.
  - **Done on 4 Dec 2026**, in the cloud session. The baseline is in the Log.
- [ ] **S1. Two live settings (Al-khair, at the laptop, about 2 minutes).** Neither waits for the build.
  - Admin → Settings → Claude → "Claude effort". If it is High, Extra high or Max, set it to Medium. The deal review and call prep both use it.
  - Note whether call prep's search ahead (`companies.search_ahead`) is on, under Admin → Schedules.
  - **Done when:** both answers are in the Log.
  - Waits for Al-khair at the laptop. The build doesn't wait for it.

## Part 1: AI is never a bottleneck (ships first)

- [x] **T1-1. More room, and a different second try.** (`core/claude/client.py`: streaming, the output limit by effort, `stop_reason` on the reply, and paused turns that finish; `deals/review.py` and `prep.py`, then `meeting_form.py` and `notes.py`.) Choices 6 to 8.
  - **Done when** tests with the fake Claude pass for each of these:
    - A cut-off first answer gets a second try at low effort, and the answer is saved.
    - A form miss keeps today's second try.
    - The log has both tries and their settings.
    - A started answer finishes even when the daily cap fills during it.
    - A request that can't start still gets the cap's words.
    - Every existing Claude test passes.
  - **Done on 4 Dec 2026** (`295dbdb` to `6bc23d3`, and `ace7f4f` after the review). See the Log.
- [x] **T1-2. Time and effort in the request log.** (Migration `0039_v31_ai_tasks`; `core/searches/service.py`.) Choice 12.
  - **Done when:** every logged request has its time and effort, the migration runs up and down, and the tests pass.
  - **Done on 4 Dec 2026** (`619f093` and `c080e83`). See the Log.
- [x] **T1-3. No blank waits.** (The quick deal review in `deals/`; F `apps/deals/review.tsx`; the call prep check.) Choice 9.
  - **Done when** tests pass for each of these:
    - The deal page shows the quick review at once, with no Claude request.
    - Claude's review replaces it.
    - If Claude fails, the quick review stays, with the error words and "Review again".
    - No part of call prep waits blank for Claude.
  - Built, waiting for a look.
  - **Done on 4 Dec 2026** (`2d33b4f` and `bc515b5`), built, waiting for a look. See the Log.
- [x] **T1-4. Made ahead each morning.** (A new job in `apps/companies/jobs.py`, its cap, and search ahead's wider list.) Choice 10.
  - **Done when** tests pass for each of these:
    - Only open deals with a stale review are reviewed, most recently changed first.
    - The job stops at its cap.
    - It runs up to 3 at once.
    - A deal opened after the job shows the saved review at once.
    - The job is off by default.
  - **Done on 4 Dec 2026** (`ab5ab55` to `b9d0838`, and `ac2748a`). The job is off. See the Log.
- [x] **T1-5. Admin, Settings, "AI tasks".** (New setting keys; F the Admin settings page.) Choice 11.
  - **Done when** tests pass for each of these:
    - Each row changes only its own task, and Reset goes back to the default.
    - "Think first" shows only for Sonnet 5.5, and it limits effort to high or below.
    - The usual time and the failures come from the log.
    - Only the Platform admin can change a row.
  - Built, waiting for a look.
  - **Done on 4 Dec 2026** (`0b4c1ef` and `3f74985`, then the website `2655ee1` to `f211af1`), built, waiting for a look. See the Log.
- [ ] **T1-6. The quality test (at the laptop, paid).** A script, `engine ai-check`. Its free part builds the samples, and its paid part needs `--yes`. Choice 13.
  - **Done when:**
    - Al-khair has run it and graded the answers.
    - The Log has each setup's grades, median time, cost and cut-offs, with no company names.
    - Each task's default in Admin is set to the setup picked.
  - **The script is built** (`e173d84`, 4 Dec 2026). The paid run and the grades wait for Al-khair at the laptop. See the Log.

## Part 2: AI work you can see

- [x] **T2-1. The "AI is working" piece and its words.** (F `components/ai-working/`.) Choices 14 to 16.
  - **Done when:**
    - Component tests pass for waiting, working, done and failed.
    - A screen reader hears one line per change.
    - The design-rules test finds no new motion.
  - Built, waiting for a look.
  - **Done on 4 Dec 2026** (`d1557ae` and `d05aa85`), built, waiting for a look. See the Log.
- [x] **T2-2. A stage for each task.** (`stage` on the deal review, pre-read and call notes; the numbers in "what it's doing now"; the usual seconds.) Choice 17.
  - **Done when:** tests pass for each task's stages in order, and for a failed stage.
  - **Done on 4 Dec 2026** (`91256b7` to `f335e7b`, and `728db76`). See the Log.
- [x] **T2-3. Used everywhere.** (Each page in choice 18.)
  - **Done when:**
    - Each page's tests pass with the shared piece.
    - Call prep's own `Searching` bar is gone.
    - No AI task says "Loading".
    - The `design-review` skill passes.
  - Built, waiting for a look.
  - **Done on 4 Dec 2026** (`4953abb` to `cfa621c`, and `a5beba1`), built, waiting for a look. The `design-review` check was from the code only, in the review of 4 Dec; its look in a browser is still owed (TBC). See the Log.
- [x] **T2-4. The top-bar sign and the "done" notice.** (`GET /api/v1/ai/work` and its hook; F the top bar; the toast.) Choices 19 and 20.
  - **Done when** tests pass for each of these:
    - A person sees only their own tasks.
    - The sign survives a reload.
    - Nothing polls when nothing runs.
    - The notice shows only when you're on another page.
    - The route has its access guard.
  - **Done on 4 Dec 2026** (`9ae89d4` and `b4e7796`, the website `15689ee` to `25724d8`, then `1e9008d` and `cbe8aab`, and `666d9b4`, `1931e9f` and `3925fe6` after the review). See the Log.
- [x] **T2-5. The AI-made mark.** Choice 21.
  - **Done when:** tests pass for each place, and for "Edited by you" after an edit. Built, waiting for a look.
  - **Done on 4 Dec 2026** (`7e798aa` to `f98fa81`), built, waiting for a look. See the Log.

## Part 3: Reporting, with Home first

- [x] **T3-1. The name, the address and the menu.** Choices 22 to 24.
  - **Done when** tests pass for each of these:
    - `/dashboards/bd?scope=me` lands on `/reporting/bd?scope=me`.
    - Ctrl+K finds Reporting by "dashboard".
    - The menu order is Home, Reporting, Companies, Research, Deals, Assistant, Lead Finder, Admin.
    - No word users see says "Dashboards".
    - The ticks and the API still work.
  - **Done on 4 Dec 2026** (`bc40795`, `fc0dbd0`, `0e5f0f5` and `5fcae5c`). See the Log.
- [x] **T3-2. Home is "my day".** Choice 25.
  - **Done when** tests pass for each of these:
    - Home shows the top 3 of Today, and "See all in Today" opens Today.
    - The quick actions work.
    - The Reporting card shows only the modules the person may see.
  - Built, waiting for a look.
  - **Done on 4 Dec 2026** (`6b3a013`, `be6c67d` and `d1196da`), built, waiting for a look. See the Log.
- [x] **T3-3. The Overview, numbers only.** Choice 26.
  - **Done when:** tests pass: the Overview has no "Needs you today", and Home has its items, Core Signal's included. Built, waiting for a look.
  - **Done on 4 Dec 2026** (`8ef7932`), built, waiting for a look. See the Log.

## Part 4: Reporting at a glance

- [x] **T4-1. One screen.** Choice 28.
  - **Done when:**
    - A browser test with sample data and long names shows no vertical scroll at 1280 by 800 and at 1440 by 900.
    - "See all 8" opens the side panel, and the side chart opens on a click.
    - The phone scrolls.
  - Built, waiting for a look.
  - **Done on 4 Dec 2026** (`97c1619`), built, waiting for a look. See the Log.
- [x] **T4-2. Quick actions, and the shared next step.** (F `components/next-step/`; the Deals list's `flag` filter, backend and address.) Choice 29.
  - **Done when:**
    - Each quick action's tests pass.
    - "Fix close dates" opens Deals filtered to overdue close dates.
    - "Do next" works as before, through the shared module.
  - **Done on 4 Dec 2026** (`d504738`). See the Log.
- [x] **T4-3. Two more numbers.** (`apps/dashboards/metrics.py`.) Choice 30.
  - **Done when:** each has a test with fixed sample data, and each hides when its setting is off.
  - **Done on 4 Dec 2026** (`2855869`). See the Log.
- [x] **T4-4. Nudges that help.** Choice 31.
  - **Done when** tests pass for each of these:
    - Exactly one number is lit, the furthest behind, and none when all are on track.
    - Each "to go" line is right.
    - "Target hit" shows once.
    - The by-rep chart is ordered by name.
  - The `dataviz` validator passes on the colours. Built, waiting for a look.
  - **Done on 4 Dec 2026** (`1ae2a7e`, `3762d79` and `415f00b`, then `c8d5502` for the validator), built, waiting for a look. See the Log.

## Part 5: A new Deals list

- [x] **T5-1. The backend.** (`created_in_hubspot` and the next step's id on `DealRow`; `sort=newest|rating` in `_order`; each rating group's count and open value on `DealPage`; the contract and types.) Choice 32.
  - **Done when:** tests pass for both sorts, deals with no created date, the group totals across pages, and paging.
  - **Done on 4 Dec 2026** (`a4044ea`). See the Log.
- [x] **T5-2. Two lines a deal, with dates in words.** Choices 33 and 34.
  - **Done when:** tests pass at 1440px and 390px for each date case (overdue, closes soon, no date) and the stale badge. J, K and Enter still work. Built, waiting for a look.
  - **Done on 4 Dec 2026** (`316cf90` and `1c7478b`), built, waiting for a look. See the Log.
- [x] **T5-3. The sort switch, the groups and the counts.** Choices 32 and 36.
  - **Done when:** tests pass: the sort is kept in the address, a group folds, the filter shows its counts, and a screen reader hears the sentence. Built, waiting for a look.
  - **Done on 4 Dec 2026** (`1c7478b`), built, waiting for a look. See the Log.
- [x] **T5-4. The next-step button.** Choice 35.
  - **Done when:**
    - Each flag's button opens its flow.
    - "Fix the close date" opens the deal until A7.
    - "Add a contact" opens HubSpot until A8.
  - **Done on 4 Dec 2026** (`8a141a3`). See the Log.
- [ ] **T5-5. The phone and Al-khair's improvements.** Choices 38 and 39, and A6.
  - **Done when:** the 390px screen is built and Al-khair's improvements are in. Waiting for a look.
  - **The phone is built** (`1c7478b`, 4 Dec 2026), waiting for a look. Al-khair's improvements wait for A6, so this step stays open.
  - **A6 answered on 4 Dec:** the improvements are the deal page and plain sources. They moved to [PLAN-V32](PLAN-V32.md), so this step waits only for the phone's look.

## Merge, checks and going live

- [ ] **M1. Merge Part 1** (`merge v31 ai`, at the laptop).
  - Run the checks the cloud can't run: the full suite with the memory model, and `npm run build`.
  - Run the `merge-check` skill.
  - Then `master` moves to Part 1's last commit. **No push.**
  - **4 Dec 2026:** on Al-khair's word, `master` took the whole plan in the cloud session, with M3, so Part 1 didn't go alone. The checks the cloud can't run are still open. See the Log.
- [ ] **M2. Deploy Part 1** (`deploy v31 ai`), after A3.
  - Push `master`, which deploys. Check that the deploy is active and the migration ran.
  - Then review the deal that failed on 3 Dec again. It is named at the laptop, not in git.
  - **Done when:** that review finishes, and the logs show no "incomplete" for 3 days.
  - **4 Dec 2026:** pushed with M4, on Al-khair's word, before A3. The deploy check and the review of that deal wait for the laptop.
- [ ] **M3. Merge the rest** (`merge v31`). The same checks as M1, then `master` moves to `plan-v31`. No push.
  - **4 Dec 2026:** `master` moved in the cloud session, on Al-khair's word, with M1. The checks the cloud can't run are still open.
- [ ] **M4. Deploy the rest** (`deploy v31`). Push `master`, then check that the deploy is active and `/reporting` loads.
  - **4 Dec 2026:** `master` was pushed from the cloud session, on Al-khair's word. The deploy check waits for the laptop.
- [ ] **M5. Live check.**
  - Al-khair looks at each screen marked "waiting for a look".
  - Levi tries Home and Reporting (L1).
  - The morning job ran, and each deal page opens on a saved review.
- [x] **M6. The docs.**
  - DESIGN.md: the Reporting section, the one-screen rule, the "AI is working" rule and its words, and the AI-made mark.
  - `AGENTS.md`'s map, `engine/AGENTS.md`, and the run book's new settings.
  - **Done on 4 Dec 2026** (`523cc4d`, `7d7ece3`, `f609c55` and `c8d5502`, and the root `AGENTS.md` with the Log's last entry). DESIGN.md's PLAN-V31 rules are TBC until Al-khair's look.

## Waiting on

**Al-khair (A)**
- A1. Where it's built: the cloud, like PLAN-V30 (recommended), or the laptop in `../contour-v31`.
- A2. S1's two live settings.
- A3. The numbers:
  - the output limit for each effort (16,000, 32,000, 48,000 and 64,000);
  - the morning reviews' cap, start time and "stale" rule (7 days);
  - search ahead's cap (US$5);
  - the hold before each request (`request_reserve_usd`, US$0.80): at high effort an answer on Opus 5.5 may cost more than it (see the Log of 4 Dec).
- A4. The quality test's spend (about US$30), and the time aim (30 seconds).
- A5. One quiet motion for AI work only: yes or no. The plan assumes no.
- A6. The Deals list's "few improvements". Answered on 4 Dec: the deal page and plain sources, now [PLAN-V32](PLAN-V32.md).
- A7. Changing a close date that is already set in HubSpot, from the row (a HubSpot write).
- A8. "Add a contact": open HubSpot for now, or build a flow later.
- A9. Old deals: sorted lower (planned) or hidden.

**Levi (L)**
- L1. Home first and Reporting second: a 1-minute check.
- L2. The two new numbers: value at risk, and days to first meeting.
- L3. Claims and Card coding: in Reporting, or in a Finance tab (with PLAN-V30's S2).

## Risks

- **The client is shared by every AI task.** Streaming and the new limits touch them all. The full suite runs before M1, and M2 checks a real review.
- **One job at a time.** Jobs run one at a time, so the morning reviews could delay search ahead (6:30) and the pre-reads (6:40). T1-4 runs up to 3 reviews at once inside its job, and T1-6's timing shows whether 6:15 is early enough.
- **One screen may not hold with real data,** such as long names, or 4 KPIs plus a chart at 1280 by 800. The test uses long sample names, and Al-khair's look uses real data.
- **Bookmarks to `/dashboards`** keep working through the redirect.
- **HubSpot writes.** "Fix the close date" changes a filled field, which PLAN-V29 left out. It waits for A7.
- **A push deploys.** A push to `master` by mistake goes live.

## Not in this plan

- **The command voice:** no plan yet.
- **Claims, Card coding and Ops:** PLAN-V30 Parts 5 and 6.
- **A flow to add a contact** (A8).
- **New models.** The test compares Sonnet 5.5 and Opus 5.5 only, as asked.

## Log

- 4 Dec 2026, drafted at the laptop from the AI Brain's five notes of 4 Dec (Al-khair's chat).
  - **GitHub was checked first:** `master` and `origin/master` were both `c99b5ad1`, so there was nothing to pull.
  - **The code** was read the same day by four read-only agents. Spot checks: `client.py:220-240`, `deals/review.py:1085-1100` and `core/config.py`.
  - **The two mockups** are private claude.ai pages this session couldn't open. This plan copies what the AI Brain notes say about them.
- 4 Dec 2026, **pushed to GitHub as the branch `plan-v31` only**, on Al-khair's word, for a cloud session (`implement v31`). `origin/master` stays `c99b5ad1`, so nothing deployed. The laptop's `master` holds the plan commit, ahead of `origin/master`.
- 4 Dec 2026, **S0, the cloud session** (Al-khair's `implement v31`, with "merge it with main branch and push it to the github" in the same message; see the Log's last entry for what that meant here).
  - `plan-v31` was on GitHub (`1ff4729`). The session's own branch, `claude/determined-maxwell-akgwik`, is kept at the same commits as `plan-v31`.
  - **The computer:** uv's Python 3.12.13 (the system's 3.12.3 can't load the tests, as in PLAN-V29). The database is the computer's PostgreSQL 16 with pgvector, on port 5433. `engine/.env` holds the `POSTGRES_*` lines only.
  - **Baseline:** backend ruff and the format check clean (706 files), mypy clean (657 files), fast tests 4,814 passed and 45 skipped (2 min 46 s). Website lint and types clean, 4,405 tests passed in 273 files (3 min).
  - The newest migration is still `0038_v30_tracking`, so this plan's is `0039_v31_ai_tasks`.
  - **Keys:** no Contour key (Claude, HubSpot, Signal Hire, Core Signal, Google) is in the environment. The cloud computer's own tokens weren't used or printed.
  - **S1** waits for Al-khair at the laptop.
- 4 Dec 2026, **T1-1 and T1-2**, in the cloud session.
  - **First check passed:** the installed SDK (anthropic 2.3.0) takes `fallbacks` on a streamed request.
  - **Streamed:** every request is streamed and read whole (`stream`, then `get_final_message`), with the same form, fallbacks and caching.
  - **The output limit** follows the effort: 16,000, 32,000, 48,000 and 64,000 (TBC, A3). A caller can set its own.
  - **The deadline** grows above 32,000 tokens, so a long answer can finish: 450 seconds at high, 600 at xhigh and max (TBC, A3). At 139 tokens a second, 48,000 tokens take about 345 seconds. A stream that goes quiet still ends at 300 seconds.
  - **A cut-off** is tried once more at low effort, with the same limit. A first try already at low effort gets the next limit up instead (32,000, TBC, A3). A form miss keeps each task's own second try. The deal review, call prep, the pre-read and call notes all do this.
  - **The log:** the `claude_second_try` log line keeps both tries' settings, and the request log keeps each try's effort and time.
  - **Limits never stop a started answer:** it finishes even when the daily cap fills during it. The caps still refuse a request before it starts.
  - **Fixed on the way:** a refusal's log line raised an error inside the request (`claude_declined` logged under `request_id`), so a refused review failed as our fault.
  - **Migration `0039_v31_ai_tasks`** adds `duration_ms` and `effort` to `core.searches`, with `engine/schema/SCHEMA-0039.md`. `step_times` reads each step's usual time (the median, once there are 5 timed requests) and its failures over 30 days.
  - **Checks:**
    - ruff and the format check clean (708 files), mypy clean (658), fast tests 4,855 passed and 45 skipped.
    - Integration: core 788, companies 667, lead_finder 400, dashboards 26 and e2e 7 passed.
    - 136 failed, none from this plan. 125 need the memory model, whose download is blocked in the cloud. 10 need `COMPANIES.xlsx`, which is kept off GitHub. `test_rejudge_growth`'s snapshots have failed since `c99b5ad` turned Core Signal on (TBC, at the laptop).
  - **For A3:** a stream that times out may still be billed, but it isn't counted toward the daily cap.
- 4 Dec 2026, **T1-3**, in the cloud session. Built, waiting for a look.
  - **The deal page** opens on a quick review made only from what the page already has: the deal's checks, the playbook's next steps and the empty must-have fields. It sends no request and uses no Claude.
    - "This week" is the top flag's action, or else the stage's first next step. Then come up to 3 next steps, then what's missing.
    - It says "From the deal's checks. Claude's review is on its way." while a review runs or is about to start. It says "From the deal's checks." when none will come, and keeps today's note on why.
    - Claude's review replaces it. If Claude fails, the quick review stays, with the error words and "Review again".
  - **Call prep:** Still there? and News showed grey boxes for the whole web check. They now say "Checking the web" and show what we already know in the meantime. With names off, both say "Not checked". Nothing else waited blank.
  - **Checks:** website lint and types clean, 4,428 tests passed.
  - **The build:** `npm run build` stops at its first step in the cloud, because `scripts/voice-files.js` downloads the speech model from Hugging Face. `tsc -b` and `npx vite build` pass.
  - **TBC, for the look:**
    - The source line sits in the review card's description line.
    - The quick lines have no sources.
    - The quick review repeats the top action and the missing fields that the page's summary shows.
    - The new words: "Checking the web", "The checks found nothing to act on." and "Claude hasn't reviewed this deal.".
- 4 Dec 2026, **T1-4**, in the cloud session.
  - **The job:** `companies.deal_reviews_ahead` runs at 6:15 on weekdays, off by default (TBC). It reviews each open deal whose review is out of date. The most recently changed deals go first.
    - Out of date means no review, a review older than the deal's last change in HubSpot, or one older than 7 days by tonight (`deal_review_reuse_days`).
    - The last change is `hubspot_updated_at`, HubSpot's "Last modified date".
    - It uses the deal review's own code, so the deal page shows the saved review at once.
  - **Its own cap:** `deal_reviews_ahead_cap_usd`, US$5 a day (TBC, A3), apart from the US$5 for the reviews people start. Both still count toward the daily cap.
  - **How many at once:** `deal_reviews_ahead_at_once`, 3. Each request still waits for a place in Claude's Jobs lane (`claude_jobs_concurrency`, 1 today). So 3 at once needs that lane at 3 too (TBC, A3). With the lane at 1, the morning reviews may delay search ahead (6:30) and the pre-reads (6:40).
  - **Search ahead** also preps each owner's My accounts picks, after open deals and good leads. Its company limit goes from 60 to 250, so the picks are reached over a week (TBC). Its cap stays US$5.
  - **Admin:** the cap sits under Money, and how many at once under Deals.
  - **Checks:**
    - ruff, the format check and mypy clean (660 files).
    - Fast tests: 4,857 passed.
    - The integration tests of the folders it touches: 583 passed.
  - **TBC:**
    - If HubSpot moves "Last modified date" every day for calculated fields, every deal is out of date each morning. The cap limits the spend.
    - A call logged only on the company doesn't change the deal's date.
    - Until the day has an average, the job guesses US$0.05 a review. T1-6 measures it.
- 4 Dec 2026, **T1-5 and T1-6's script**, in the cloud session. T1-5 is built, waiting for a look.
  - **AI tasks:** Admin, Settings has an "AI tasks" group, for the Platform admin only, right after Claude. It has one row for each kind of request to Claude:
    - the deal review, call prep with and without the web, the pre-read, call notes, the Assistant's command and account news;
    - the Lead Finder's discover, research, extract and Why now.
  - **Each row** has its own model, effort, Think first (Sonnet 5.5 only) and output limit. It shows its usual time and its failures in the last 30 days, from the request log.
  - **Nothing changes until someone sets a row.** An empty key follows the shared setting the task read before. The efforts that were fixed in code are settings now, with the same values: pre-read medium, call notes medium, the Assistant low.
  - **Saving:** each change saves at once, with Undo. Reset puts the row back to its defaults. The settings routes refuse Think first off at Extra high or Max, and the row says why.
  - **The routes:** `GET /api/v1/ai/tasks` and `POST /api/v1/ai/tasks/{key}/reset`, for the Platform admin only. Anyone else gets a 403, on the settings too.
  - **Moved:** `model_discover`, `claude_effort_discover`, `model_search`, `model_extract` and `model_why` moved from the Claude and Why now groups into their rows. Why now's group now holds only its switch. Models and efforts read as words on the whole page, like "Claude Sonnet 5.5" and "Extra high".
  - **`engine ai-check` (T1-6's script):**
    - Its free part builds 10 deal review and 10 call prep samples from the local HubSpot copy, into `backend/ai-check/`. Git ignores that folder, because the samples hold company names. It says how many requests there are and the most they could cost, and sends nothing.
    - `--yes` sends them through the usual client, so the daily cap and the request log apply. The four setups are Sonnet 5.5 at low and at medium (Think first off), and Opus 5.5 at low and at medium, hidden behind A to D.
    - `--score` gives each setup's mean grade, median time, cost and cut-offs for each task, with no names.
    - The paid run and the grades wait for Al-khair at the laptop.
  - **Checks:** backend ruff, the format check and mypy clean (672 files). The deal review, AI task and Claude tests: 410 passed. Website lint and types clean, and its full tests on the plan branch passed: 4,457 in 275 files.
  - **TBC, for the look:**
    - Each change in AI tasks saves at once, while the rest of Settings waits for Save.
    - On rows that aren't Sonnet 5.5, Think first's place stays empty so the columns line up. A changed row shows a "Changed" label next to Reset.
    - After "Follow the effort", the output limit shows the old number for a moment, until the server answers.
- 4 Dec 2026, **Part 1 is built.** Its last commit is `b012521`, the merge of T1-5's website. The plan commit right after it only ticks this plan, so `merge v31 ai` can move `master` to either. T1-6's paid run doesn't hold it up. Parts 2 to 5 join after this commit.
- 4 Dec 2026, **Part 2: AI work you can see** (T2-1 to T2-5), in the cloud session. T2-1, T2-3 and T2-5 are built, waiting for a look.
  - **The piece** (T2-1, F `components/ai-working/`): the verb and the subject, what AI is doing now, the steps (`StepTrail`), the usual time, "You can leave this page. We'll tell you when it's done." and the wait for Claude. Done fills the trail. Failed stops it at its step, with why in plain words and the page's retry button.
    - All its words are in `components/ai-working/words.ts`: the five verbs (never "Loading"), one title rule for each state, and each task's steps.
    - No new motion: only the trail fills and the words change. One polite live line says one sentence for each change.
    - Call prep's button says "Researching…" with one ellipsis.
  - **The stage** (T2-2): migration `0040_v31_stages` adds `stage` to the deal review and call notes, with `engine/schema/SCHEMA-0040.md`. Each counts the steps done, and a failed task keeps the step it failed at.
    - Call prep's stage now counts the same way: 1 during the web check, 2 while the script is written.
    - While a task runs, its answer adds what it reads now ("Reading 2 calls", "Reading 12 news items") and its step's usual time (`core/searches/usual.py`, the median once 5 requests have a time).
    - The pre-read keeps its steps, read from its status, with no new column.
  - **Used everywhere** (T2-3): the deal review, call prep (its own `Searching` bar is gone), the pre-read, call notes, the Research report, the Assistant's research panel and a Lead Finder run's progress. A test reads every page and fails on "Loading" for AI work.
  - **The top bar** (T2-4): `GET /api/v1/ai/work` lists the person's own AI tasks running now, and those that ended in the last 10 minutes. Each project hands over its kinds through `AppSpec.ai_work`. Each kind needs a tick that opens its page. A schedule's run and a morning job's work never show. One exception, with sign-in off only (on a laptop): the morning deal reviews show, since a review keeps no trigger (TBC).
    - "AI working: 2" shows only while something runs, and doesn't move. A click opens the list.
    - The website asks once at the start, on window focus, every 5 seconds only while something runs, and after any write the server took (one hook in the API client).
    - A task you started that ends while you're on another page gets a notice: "Deal review ready: Northwind" with Open, or the failure in its error words. Once per task, even after a reload.
    - The sign loads late, in its own file: the first visit grows by 0.5 kB gzip.
  - **The AI-made mark** (T2-5): the Cpu icon and "Written by AI. Check it before you send it." on the deal review, call prep's script, the pre-read's summaries ("Written by AI"), the Research report and the Assistant's drafts. An edit turns it into "Edited by you".
  - **Fixed on the way:**
    - A run over all of Australia said "the rest of Australia" in the top bar. It now says "all of Australia" when that is the run's only place.
    - The deal review's piece now sits under the quick review, so the review doesn't jump down while the piece grows. This changes T1-3's order (TBC, for the look).
  - **TBC, for the look:**
    - The words not in this plan: the list's "AI work", "Running now", "Nothing is running now." and "Ended in the last 10 minutes"; "Started 3 minutes ago" and "Step 2 of 3: Checking HubSpot"; "Research report" and "Lead Finder run".
    - Notices stay 10 seconds when ready and 15 when failed. A phone shows only the icon and the count.
    - The running Research card's heading is now the piece's 14px title, not the 18px section title.
    - Call prep's piece grows a line when the server sends the news count, the usual time or the queue, so the script moves down.
    - "Check it before you send it." also shows on the call script and the Research report, where nothing is sent. "Check it before you use it" may fit there better.
    - "Searching the web" is now "Checking the web" on the Research page and the panel.
    - A research drops out of the list between its run's end and its report, so the website asks for it every 5 seconds for 2 minutes at most.
    - A research started in the Assistant gets two notices: the panel's and the top bar's.
- 4 Dec 2026, **Part 3: Reporting, with Home first** (T3-1 to T3-3), in the cloud session. T3-2 and T3-3 are built, waiting for a look.
  - **The name** (T3-1): Reporting in every word people see, on the website and from the backend, and each module is a report. Admin's group is "Reporting targets". The API paths, the `dashboards.*` ticks, the folder and `engine dashboards check` keep their names.
  - **The address:** `/reporting` and `/reporting/:module`. The old `/dashboards` addresses send people on, with the query.
  - **The menu:** Home, Reporting, Companies, Research, Deals, Assistant, Lead Finder, Admin. Ctrl+K still finds Reporting by "dashboard".
  - **Home is "my day"** (T3-2): the greeting, the top 3 of "Needs you today" with "See all in Today" (Core Signal's newest big move kept among them), the quick actions this person may use, then the Lead Finder, Companies and a slim Reporting card. That card has one line per report the person may open, with its status and headline number (`headline_name` and `headline_value` on `GET /dashboards`).
  - **The Overview** (T3-3) shows numbers only. Its "Needs you today" is on Home now.
  - **The first visit:** 255 kB of JavaScript gzip in 63 files, from 253 kB in 60.
- 4 Dec 2026, **Part 4: Reporting at a glance** (T4-1 to T4-4), in the cloud session. T4-1 and T4-4 are built, waiting for a look.
  - **One screen** (T4-1): from 1280 by 700 up, BD and Sales fill the screen and don't scroll. The question and answer share a strip with the quick actions, 4 compact KPI cards sit in a row, then the main chart (the side chart is a tab beside it) and the top 3 of Do next. "See all 8" opens a side panel. A phone scrolls. `scripts/one-screen.js` checks it in Chromium at 1280 by 800, 1440 by 900 and on a phone.
  - **Quick actions** (T4-2): BD has Call the next lead and Draft all follow-ups. Sales has Nudge quiet deals and Fix close dates, which opens `/deals?flag=close_date_passed`. The Overview has none. `components/next-step/` is the next step Do next and the Deals list share.
  - **Two more numbers** (T4-3), each with its switch in Reporting targets, on to start (TBC with Levi, L2):
    - Value at risk leads "Deals gone quiet": "A$3.85M at risk in 4 quiet or overdue deals". The card's own "Worth … in all." note gives way to it, so the card shows one sum.
    - Days to first meeting: the median days from a lead's first call to its first meeting over 90 days, as a note under the BD funnel.
  - **Nudges** (T4-4): "6 to go" and "3 of 8" on each KPI with a target, with a still bar. One number lit in the accent: the furthest behind, none when all are on track. "Target hit" once per number. "2 follow-ups waiting" beside Do next. The BD reps' bars by name, never ranked.
  - **TBC, for the look and the docs:**
    - The lit number uses the accent on a number, which DESIGN.md doesn't have yet (M6 adds it).
    - In dark mode, the bar's target tick is ringed in the card's colour so it passes 3:1.
- 4 Dec 2026, **Part 5: A new Deals list** (T5-1 to T5-5), in the cloud session. T5-2, T5-3 and T5-5 are built, waiting for a look.
  - **The backend** (T5-1): newest first by HubSpot's created date (none last), or `sort=rating`, newest first inside each group. Each row has its created date, its flags, the day it entered its stage and its next step. The page has each rating group's count and open value for the whole list. `flag=<check id>` keeps only that check's deals; any other is a 422 in plain words. Today and the Assistant keep the most urgent order.
  - **Two lines a deal** (T5-2): the deal, the company, "Created 3 days ago", the rating, the top flag and "Last contact 3 months ago"; then the stage and its days (Ochre once `stuck_in_stage` flags it), the amount, the close date in words ("Overdue 19 days" in Terracotta) and the owner's initials in the Everyone view. Each date shows its exact date on hover.
  - **The sort switch and the groups** (T5-3): "Newest first" or "By rating", kept in the address. A group folds with a click. The rating switch shows each count, and the counts sentence stays for a screen reader. A `flag` filter says so and offers "Show all deals".
  - **The next-step button** (T5-4): Call now opens call prep. Set a next step and Open open the deal. Fix the close date opens the deal until A7. Add a contact opens the deal in HubSpot until A8. A step this person can't take opens the deal. Every button is a link: a click sends nothing.
  - **The phone** (T5-5): the two halves of each line stack. Al-khair's improvements (A6) aren't named yet.
- 4 Dec 2026, **Parts 2 to 5 are joined, and `master` moved and was pushed,** in the cloud session, on Al-khair's word ("merge it with main branch and please push it to the github"). So Part 1 didn't ship on its own: `master` took the whole plan at once, and the push deploys it.
  - **The joins:**
    - The lanes joined each other as their pieces were needed, each as a merge commit.
    - Then `plan-v31` went into lane C (`675c3fd`), lane F into C (`3d8f3b0`), and C into `plan-v31` (`1afae26`). DESIGN.md joined last (`229d158`).
    - Where both sides added a line, both were kept: the AppSpec hooks (`ai_tasks`, `ai_checks` and `ai_work`), both routers, the setting keys and their tests, and Admin's group names ("Reporting targets").
    - The generated API files were made again from the code each time, never edited by hand. One migration chain: `0038_v30_tracking`, `0039_v31_ai_tasks`, `0040_v31_stages`.
  - **Fixed on the join:**
    - Admin's AI tasks said "Loading the AI tasks.", which T2-3's words test refuses. It now says "Loading the task settings." (`a5beba1`).
    - The `dataviz` validator found the KPI bar's track at 1.1 to 1.2:1 on the card. It also found BD's bar chart tick at 2.0 to 2.7:1 where it crosses a bar. The track has a 1px outline now (3.1 to 3.3:1), and the tick a ring (`c8d5502`). The validator's lightness band and chroma floor still fail. They are meant for a chart's series colours, so DESIGN.md marks them as not applying (TBC).
  - **The review** (the `review-agent`, on `a5beba1`): Ready with fixes, no blockers. Fixed the same day:
    - "We'll tell you when it's done" showed on every running task, though the top bar follows only the person's own. It now shows only for a task in the top bar's list (`666d9b4`), with a test on each of the five pages. Two tests that drew call prep's header with no query client now use the app's providers (`3925fe6`).
    - At high effort a web check may run past the 5 minutes call prep treated as busy, so a second prep could pay for its own. A check now counts while the runner still runs it (`ace7f4f`).
    - With sign-in off, the morning deal reviews show in the top bar, since a review keeps no trigger. Signed in, as live, they never do. The notes say so (`1931e9f`, TBC).
    - **Left for A3:** an answer at high effort on Opus 5.5 may cost more than the US$0.80 hold before it (48,000 tokens of output is up to US$0.96; 64,000, at xhigh and max, up to US$1.28). So a company's cap can be passed by more than before. When A3 sets the limits, the hold could follow the output limit.
  - **Checks on the joined branch:**
    - Backend: ruff, the format check and mypy clean (682 files). The fast tests: 4,928 passed, 45 skipped, and they passed again in each later commit's hook.
    - The plan's backend tests on a fresh database: 1,063 passed, 25 skipped and 2 failed. Both failures want the memory model, which the cloud can't download: the contract test's research, and the e2e Signal Hire sample. The second fails the same way on lane E, from before the joins.
    - Website: lint and types clean. Its full tests passed: 4,691 in 285 files.
    - `npx vite build` built. `node scripts/one-screen.js` passed at 1280 by 800, 1440 by 900 and on a phone.
    - The first visit: 257 kB of JavaScript gzip in 65 files, from 253 kB in 60 before this plan.
  - **Not run in the cloud** (each waits for the laptop):
    - the memory model tests: the model's download is blocked here;
    - the tests that read `COMPANIES.xlsx`, which is kept off GitHub;
    - the full `npm run build`: its speech model download is blocked here, so the cloud ran `npx tsc -b` and `npx vite build`;
    - the deploy check: that the deploy is active, the migrations 0039 and 0040 ran, and `/reporting` loads;
    - any screen seen by a person in a browser.
  - **Known failures that aren't this plan's:**
    - `test_rejudge_growth`, failing on `master` since `c99b5ad`.
    - The sweeps test, which fails now and then.
    - `test_companies_speed` failed once on a test database used for 36 minutes (320 ms against 300), and passed on a fresh one.
  - **In the cloud, `CLAUDE_EFFORT` is set to max,** so the new tests pin their effort.
  - **TBC, for the look:**
    - The Deals list's dates use the checks' own spans (`apps/deals/words.ts`), not `apps/companies/dates.ts` as choice 34 says.
    - DESIGN.md's open questions: the lit number as a second "accent as text", the one-screen size (1280 by 700 in the code) and whether the Overview fits too, the AI words ("Reading", and "Check it before you use it" where nothing is sent), and the new Banned item on dark patterns.
  - **What waits for Al-khair:**
    - S1, and T1-6's paid run (about US$30, A4).
    - A look at each screen marked "waiting for a look".
    - M1 to M4's laptop checks, then M5.
    - A3 to A9, and Levi's L1 to L3.
    - The morning reviews (`companies.deal_reviews_ahead`) stay off until he turns them on.
- 4 Dec 2026, at the laptop: **A6 answered.** Al-khair's improvements are the deal page and plain sources. They are [PLAN-V32](PLAN-V32.md), with the Research report. PLAN-V32 is the name PLAN-V30 and this plan had kept for the command voice, which has no plan yet.
