# Finance, Ops, AI helpers and Calendar: plan, version 35

This plan builds Al-khair's three lists of 7 Dec 2026, basic first:
1. **Finance: Claims and Card coding.** Staff send claims with a receipt photo, an approver approves them, and Finance marks them paid. Each month the card statement is loaded, Claude suggests an account code for each line, Finance confirms, and the month goes to the accounts as one file.
2. **Ops.** Every fit-out job after the deal is won: its stage, its handover date, its budget and its variations.
3. **AI on Home and Reporting.** Five helpers, written ahead by Claude and saved: a weekly report, who to call today, what changed and why, ask your numbers, and leads that worked.
4. **Calendar.** Book a meeting in one sentence, from the rep's own Outlook, with free times on the call, meetings from call notes, a brief before and a follow-up after.

Each of Claims, Card coding and Ops also gets a dashboard in Reporting. They replace a manager's three tools: the Finance reimbursement dashboard, the CC Transaction coder and the Contour Ops Dashboard.

**Basic first, extras later** (Al-khair, 7 Dec). The basic shows all the information and does each tool's main job. The extras (Claude reading receipts, rules that learn, the voice command for claims and more) are Part 7. Part 7 starts only on its own go signal, after the basics are in use.

**Not one direction** (Al-khair, 7 Dec). A new tab changes other tabs too: Admin → People gets new access ticks, Home and Today get new items, the Assistant gets new commands. "How each part touches the other tabs" lists every one, and each step names its own.

One Claude Code session on the web builds it from top to bottom, on `plan-v35`. Paid checks, real-data checks, the Microsoft set-up, live switches, merging and deploying wait for Al-khair at the laptop.

**TBC** means to be confirmed.

- **Status:** written on 7 Dec 2026 at the laptop, from the AI Brain's notes of 7 Dec. Checked against the code on `master` (`0d8c5570`, PLAN-V34 built and the Deals list's table). Not started.
- **Built by:** one Claude Code session on the web (claude.ai/code), for Al-khair Pama, like PLAN-V34. **Signed off by:** Al-khair, for the code and every screen. The manager tries Finance and Ops beside the old tools for a week.
- **Last updated:** 7 Dec 2026.
- **Progress:** Before the build: 1 of 2. Parts 1 to 6: 39 of 39. Part 7 (extras): 0 of 6, waits for its go signal. M1 to M4: 0 of 4 (joined into `master` and pushed from the cloud on 7 Dec, on Al-khair's word; each step's laptop half is still open, see the Log).
- **Sources:**
  - The AI Brain's decisions of 7 Dec 2026. Their words are copied here, so the cloud doesn't need them:
    - "Claims, Card coding and Ops: basic first (7 Dec)", saved at 14:48 (UTC+8);
    - "AI on Home and Reporting: five AI tasks (7 Dec)", saved at 15:34;
    - "Calendar: features and the AI in them (7 Dec)", saved at 15:54;
    - "Ideas and plans: working defaults, no 'ask Levi' steps" (7 Dec, 15:34).
  - The idea "Campaigns tab and weekly report, replacing Smartsheet for BD" (7 Dec): the weekly report half is built here.
  - [PLAN-V30](PLAN-V30.md)'s Parts 5 and 6, choices 28 to 34: the starting design for Claims, Card coding and Ops. This plan replaces them (see below).
  - Al-khair's chat of 7 Dec at the laptop: "make an implementation plan for it, push it to the github since I wanted to run it on claude code cloud", and "don't be one directional if one of the features or projects affects other tab".
  - The code on `master` (`0d8c5570`), read on 7 Dec by three read-only agents, with spot checks (see "What exists already").
- **Comes after:** [PLAN-V34](PLAN-V34.md) (more leads and a clearer lead card), built and pushed on 6 Dec. Its deploy check (M2) is still open.
- **What this plan changes in earlier plans:**
  - **PLAN-V30 Parts 5 and 6** (T5-0 to T6-x, choices 28 to 34) are replaced by Parts 2 to 4 and 7 here. **PLAN-V30 S2** (the manager's links and code) is dropped: Al-khair said on 7 Dec there's no need to see the tools. Three files are still needed, for going live only (A3).
  - **PLAN-V30 choice 2:** Claims and Card coding don't share `dashboards.finance`. Each dashboard gets its own tick, so `canOpenDashboard` keeps its one rule (`dashboards.<key>`). Its planned migrations `0039_v30_finance` and `0040_v30_ops` are taken; this plan's chain starts at `0047`.
  - **PLAN-V31 L3** (Claims and Card coding in Reporting or a Finance tab): decided here. The work happens in a Finance tab; the dashboards are Reporting modules.
  - **"No Claude when Reporting or Today opens"** (PLAN-V30 choice 4, PLAN-V33 choice 5, `engine/AGENTS.md`'s Dashboards section): kept. The AI text is written ahead by jobs and saved, and pages read it as plain data. Ask your numbers runs only when someone asks. The answer line stays code's.
  - **PLAN-V34's "Not in this plan"** said the market list, more data, and tenders and permits were PLAN-V35. They move to a later plan (PLAN-V36 or after).
  - **Home's "To be developed"** loses Calendar (`modules.ts` `PLANNED`). Company hub stays.
  - **The Smartsheet idea:** the weekly report is built here. Campaigns stays paused.

## What it does

**Part 1: The new tabs' groundwork.** Seven new access ticks in three new groups (Finance, Ops, Calendar) and three new Reporting ticks. Admin → People shows them. A tab can have a page that needs no tick (My claims). Today gets one hook that every project can add items to.

**Part 2: Claims.** Anyone signed in sends a claim with a receipt photo. An approver approves it or sends it back, then marks it paid. Everyone sees their own claims go from Sent to Approved to Paid. The Claims dashboard answers "Are staff paid back quickly, and is the spending within policy?"

**Part 3: Card coding.** Finance loads the month's card statement (a CSV file) and the account list. Claude suggests a code for each line, "sure" or with one question and two one-click answers. Finance confirms, attaches receipts, and exports a file for Xero or MYOB. The dashboard answers "Is this month's card statement coded and ready to close?"

**Part 4: Ops.** Each won deal becomes a job. A job has a stage (Design and approvals, Ordering, On site, Handover), a project manager, a handover date, a budget, what's spent, how much is done and its variations. The dashboard answers "Are our jobs on time and on budget, and what needs us this week?"

**Part 5: AI on Home and Reporting.** In build order: a weekly report written by AI that the rep checks and sends; who to call today, and what to say; what changed and why, under Reporting's answer lines; ask your numbers; and leads that worked.

**Part 6: Calendar.** Each person connects their own Outlook calendar. Then: book a meeting in one sentence; free times while on the call; meetings booked from call notes; ready before the meeting; followed up after. A Calendar tab shows the person's week.

**Part 7: Extras (later, on its own go signal).** Claude reads receipts, claims by voice, approve-all for claims that look fine, rules that learn for card coding, the "may be paid twice" check, and Ops' timeline with likely delays.

## Why

- **The manager asked (2 Dec):** "See below other dashboards which I have set up that would be good to get transferred to the main Contour hub over the next couple of weeks." So about 16 Dec. Three tools in one place, probably with no more looking after them alone.
- **Basic first (Al-khair, 7 Dec):** the KPIs are lean, four numbers each. The extras are the heavy part, and the manager's tools probably don't have most of them.
- **The weekly report helps most (Al-khair, 7 Dec):** reps call, so the report and the call list save them time every week and every day. Levi asked on 1 Dec to move Smartsheet's weekly report forms into Contour HQ.
- **Calendar (Levi, 30 Oct):** "the platform will integrate with Outlook calendars to streamline meeting scheduling". Booking a meeting probably takes three steps today: HubSpot for the email, Outlook for the time and invite, then HubSpot again to log it.
- **Working defaults (Al-khair, 7 Dec):** helpful ideas shouldn't wait on "ask Levi" steps. This plan picks a default for every open point, keeps it changeable, and designs around what isn't known.

## Go signals

| Say | Where | What it does |
|---|---|---|
| `implement v35` | a cloud session | S0, then Parts 1 to 6 in order, from the first step that isn't ticked |
| `implement v35 extras` | a cloud session | Part 7, from its first step that isn't ticked. Only after Al-khair says the basics are in use |
| `merge v35` | the laptop | the checks the cloud can't run (the full suite with the memory model, `npm run build` and the free real-data scripts), the `merge-check` skill, then `master` moves to `plan-v35`. No push |
| `deploy v35` | the laptop | pushes `master`, which deploys, then checks live (M2 and M3) |

- Saying `implement v35` is Al-khair's word for S0, and for pushing `plan-v35` to GitHub after each step. Never `master`.
- **A push to `master` deploys the live site** (since 1 Dec 2026). So a merge never pushes. The push is the deploy. If Al-khair says in the cloud to merge and push, as for PLAN-V31 to PLAN-V34, follow his words and write them in the Log.
- Paid steps, real-data checks, HubSpot writes, the Microsoft set-up and changes to live settings wait for Al-khair's own words, at the laptop.
- Each screen waits for Al-khair's look. The session marks it "built, waiting for a look" and carries on.

## Decided in chat (7 Dec)

1. **Basic first, extras later.** The basic must make sense and be full of information. Basic: all the information, plus each tool's main job. Extras: the smart helpers on top (Part 7).
2. **Makes sense:** each dashboard answers one question at the top. Its 4 KPIs answer it, a click on any number opens the list behind it, and every chart has a title and a line on how to read it.
3. **No need to see the manager's tools or code.** Three files are needed to go live, because they are data, not features: one sample card statement (a few lines is enough), an export of the account list (it also shows Xero or MYOB), and where the Ops job data lives now. The rest is guessed and fixed in the week both run side by side: the claim limit ($500), who approves, the pay day and which old data to copy. Low risk: the tool never pays anyone or writes to the accounts. It marks claims paid and makes a file.
4. **Side by side for a week.** Each new module runs beside its old tool for a week, and the manager says when the old one goes off (PLAN-V30 choice 7).
5. **AI on Home and Reporting, five tasks, in this order:** the weekly report, who to call today, what changed and why, ask your numbers, leads that worked. A background job writes and saves the text, so pages open at once, and code's line shows if it isn't ready. Claude gets only our own numbers; a check throws out any line with a number we don't have. Emails carry numbers and a link, never client names. Each task has a switch in Admin and stays inside the daily spending limit. About US$5 to US$10 a month for 10 people (estimate).
6. **Calendar, five features:** book in one sentence; free times while on the call; booked from call notes; ready before the meeting; followed up after. Start with the first three: they share one booking card. A plain week view sits under them.
7. **Calendar's defaults:** everything shows on the Assistant's review card first, with the 5-second hold and Undo. Invites go from each person's own Outlook, so the client sees the rep's name and replies reach the rep. Private notes never go in the invite. Calendar access only for the staff who use it. One Microsoft app with calendar permission only, approved once in Contour's Microsoft 365.
8. **Working defaults, no "ask Levi" steps.** Choices stay changeable, mostly in Admin.
9. **Not one direction.** Every part lists what it changes in other tabs, starting with Admin → People.

## Words used here

- **Claim:** a request to be paid back for a work cost paid with your own money.
- **Approver:** a person with the "Approve claims" tick.
- **Card statement:** the company credit card's monthly list of spends, as a CSV file from the bank.
- **Coding:** giving each card line an account from the account list, so the books record it right. Example: "TAXI TRIP $27.40" becomes Travel.
- **Account list:** Contour's chart of accounts, exported from Xero or MYOB.
- **Job:** one fit-out after its deal is won.
- **Variation:** a change to a job that the client must approve.
- **Handover:** the day the finished office is handed to the client.
- **AI helper:** one of Part 5's five tasks.
- **Written ahead:** a job writes the AI text early and saves it, so the page only reads it.
- **Connected calendar:** a person who has let Contour HQ read and write their own Outlook calendar.
- **Booking card:** the Assistant's review card for a meeting.

## What exists already (so nothing is built twice)

Read on 7 Dec 2026 on `master` (`0d8c5570`). Backend paths are from `engine/backend/`, website paths (marked F) from `engine/frontend/src/`.

**Access and People** (Part 1)
- **Ticks:** `core/auth/features.py`: `Feature` (37-51), `FEATURES`, `FEATURE_LABELS` (71-85), `APPS_ORDER` (87), `DASHBOARD_FEATURES` (90-94), `APP_FEATURES` (96-112), `OPT_IN_FEATURES` (117-121), `ROLE_DEFAULT_FEATURES` (125-143). 13 ticks today. Admins get every tick (`effective_features`, 200-204).
- **Stored** in `core.users.features` (`varchar(64)[]`, no check). An opt-in tick needs no migration. A tick Staff get by default needs a data migration.
- **Also listing ticks:** `core/api/access.py` (`APP_TITLES`, `APP_DEFAULT_FEATURES`, `REFUSED_BY_NAME`); `core/api/people.py` (the `features` list has `max_length=20`, at 209-211 and 263); `core/config.py:366` (`apps`).
- **Website:** F `auth/can.ts`: `ALL_FEATURES`, `DASHBOARD_FEATURES`, `canOpenDashboard` (43), `OPT_IN_FEATURES`, `FeatureApp`, `FEATURE_GROUPS` (89-143), `DEFAULT_FEATURES_BY_ROLE`, `appOf` (221: anything not `lead_finder.*` or `dashboards.*` goes to `companies`), `canSeeModule` (226: a project shows only if the person has one of its ticks).
- **Admin → People:** F `apps/lead-finder/admin/people.tsx`: `FeatureGroups` (183-230, one fieldset per group), `accessOf` (233-248, the Access column), Edit person (531-764), Add a person (1039+, `startingTicks` 281-285). API: `core/api/people.py`.
- **Tests that pin ticks:** `tests/core/test_v29_ticks.py` (13), F `auth/can.test.ts`, F `shell/v19-access-passwords.test.tsx`, and the fake backend's users (`tests/e2e/serve.py:1444`).

**Tabs, Home and the menu** (every part)
- F `modules.ts`: `MODULES` (menu and Ctrl+K order), `HOME_ORDER`, `PHONE_ORDER`, `PLANNED` (Calendar at 70-81, Company hub).
- F `shell/nav.ts`: `AppModule` (76-180, with `homeCards`, `homeToday`, `homeActions`, `phoneActions`, `commands`, `accountItems`, `pages`, `routes`), `ADMIN_TABS` (315-395).
- Read by F `router.tsx`, `shell/menu-list.ts` (side and bottom menu), `shell/command-menu.tsx`, `shell/visible-modules.ts`, `shell/home.tsx`, `shell/phone-home.tsx`, `main.tsx` and `shell/prefetch.ts`.
- **How to add a project:** `engine/AGENTS.md`, "How to add a project" (343-357): `apps/<name>/app.py` with an `AppSpec` (`core/apps.py:54-134`), the name in `config.py` `apps`, a schema and migration, F `apps/<name>/module.tsx`, `MODULES`, `HOME_ORDER`, and prefetch tests like F `apps/deals/prefetch.test.tsx`.
- **Tests that pin the order:** F `shell/command-order.test.ts:17`, each `apps/*/module.test.tsx`, `menu-list.test.tsx`, `home.test.tsx`, `phone-home.test.tsx`, and `test/first-visit.test.ts` (a `module.tsx` stays small).
- F `shell/tone.ts`: only the Lead Finder and Companies have a colour. Reporting is Stone.
- F `test/screen-words.test.ts` bans "Dashboard" on screen. So "Ops Dashboard" can never show.

**Reporting** (Parts 2 to 5)
- `apps/dashboards/`: `modules.py` (`ORDER` :39, `ModuleSpec` :62-73, `TITLES` :99, `MODULES` :179, `check_modules` :191, which wants a `dashboards.*` tick), `schemas.py` (`ModuleKey` :30; `DashboardOut` :603 with `answer`, `kpis`, `charts`, `do_next`, `notices`), `api.py`, `service.py`, `cache.py` (5 minutes), `metrics.py`, `bd.py`, `sales.py`, `overview.py`, `actions.py` (Sales' "Hand over to Ops", :19, :65).
- Facts from other projects come only through `core/dashboard_facts.py` (`DashboardFacts`, :80), implemented in `apps/companies/dashboard_facts.py` and `apps/lead_finder/dashboard_facts.py`. Shared counts: `core/bd_counts.py`.
- `tests/dashboards/test_api.py:158` expects `finance` and `ops` to give 404; :174 pins an admin's modules to three.
- F `apps/dashboards/`: `params.ts` (`BUILT_MODULES` :31, `MODULE_NAMES` :71), `views.tsx` (`VIEWS` :31), `module.tsx`, `home-card.tsx`, `home-lines.tsx`, `module-switcher.tsx`; F `components/dashboards/question-card.tsx` already has room for notes under the answer.

**Home and Today** (Parts 1, 2 to 6)
- Today: `apps/companies/today.py` (`my_meetings` :485, `build_today` :798), `today_tiles.py` ("code's rules only: no AI, and no HubSpot request"), `today_store.py`, route in `api_assistant.py:257`. F `apps/assistant/today/`: tiles `next-up`, `your-day`, `tasks-tile`, `waiting`, `my-week`, `worth-a-call`; `tile.tsx:14` `TileName`; `rows.ts` (`nextUpList` :21, `NextUpAction` :371).
- Home's "Needs you today" is the top 3 of Today (F `apps/assistant/needs-you.tsx`).
- DESIGN.md:129 already promises a Home "New claim" quick action.

**AI, jobs and email** (Parts 3, 5, 6)
- AI tasks: `core/ai_tasks.py` (`AITask` :62), registered by `AppSpec.ai_tasks`. Top-bar AI work: `core/ai_work.py` (`AiKind` :44). Paid quality checks: `core/ai_check.py`.
- Claude: `core/claude/client.py` `ask(...)` (:147) takes text only. Lanes: `core/claude/limiter.py`, `core/work.py:27` (people, runs, jobs). Daily limit: `core/claude/daily.py` (`daily_cap_usd` 150, `hard_daily_cap_usd` 300). Prices: `core/claude/pricing.py` (Sonnet 5.5 US$2 in and US$10 out per million tokens; Haiku 5.5 US$0.10 and US$0.50).
- **The pattern for saved AI text:** `apps/companies/deals/models.py:64` `DealReview` (status, facts without names, the checked answer, cost, plain error words, a unique index so two clicks don't pay twice, every line citing a fact) and `deals/review.py` (a quick code-made answer first, then Claude's). F `components/ai-working/` (`AiWorking`, `AiMadeMark`: "Written by AI. Check it before you send it.").
- Names go to Claude only if `HUBSPOT_NAMES_TO_CLAUDE_OK` (`config.py:439`). Emails and phones are scrubbed.
- Schedules: `core/schedules/jobs.py` (`JobSpec` :90, `DefaultSchedule` :76), `calc.py` (`Cadence`: days or weeks, a time and a weekday, Melbourne time; no minutes), `AppSpec.jobs`. Examples: `apps/companies/jobs.py:375`. Every job starts off; Admin → Schedules switches it on.
- Email: `core/email/sender.py` (`EMAIL_PROVIDER` log or resend), `core/email/internal.py` `only_internal` (Contour addresses only). Examples: `apps/companies/calls_nudge.py` ("the email names no client"), `team_email.py`.

**Files** (Parts 2, 3)
- One upload exists: `core/api/hubspot.py:221` (an .xlsx, 20 MB, Platform admin). `python-multipart` is installed.
- No object storage, no image package (no Pillow) and no Claude image or PDF reading.

**The Assistant** (Parts 5, 6, 7)
- `POST /assistant/command` (`apps/companies/api_assistant.py:197-254`), `assistant.py:231` `read_command` (free shortcuts first, then one Claude request, `PROMPT_VERSION = "assistant-6"` at :73).
- Actions: `assistant_schemas.py:39-52` `AssistantAction`. The answer form `assistant_form.py` `CommandAnswer` (44-75) has a date (`when`) but **no time of day and no money**. `assistant_card.py:197` `settle` sends each action to its builder.
- F `apps/assistant/voice/hand-over.ts:236-275`, F `apps/assistant/card/` (`card.tsx`, `layouts.tsx`, `draft.ts`, `send.ts`, `hold.tsx`; `HOLD_MS = 5000` in F `lib/hold.ts`).
- Tests: `tests/companies/test_assistant*.py` (the form-size test at `test_assistant.py:93`), F `card/*.test.tsx`, F `voice/*.test.ts`.

**Meetings, call prep and call notes** (Part 6)
- `core.hubspot_meetings` (`core/hubspot/models.py:439`; 90 days back to 60 ahead), `core/hubspot/meetings.py` (`MeetingsRefresher` :970, every 15 minutes), `apps/companies/api_meetings.py`, `meeting_store.py`.
- Pre-reads: `meeting_forms` (`apps/companies/tables.py:372`), `meeting_form.py` `start_form` (:792; works for a typed meeting).
- Contacts with emails: `core.hubspot_contacts` (`core/hubspot/models.py:376`; the email is never sent to Claude).
- Call prep: F `apps/companies/prep-sheet.tsx` (`CallingRow` 545-571, `LastTalk` 618), F `before-you-dial.tsx`.
- Call notes: `apps/companies/notes.py` (`NoteAnswer` 142-162, with no meeting part; `NoteCard` 237-275), F `call-logs/note-card.tsx:250`.
- HubSpot writes: `core/hubspot/client.py` (`ObjectType` includes `meetings`; links meeting to contacts, companies and deals; `create_object` :1013; `probe_write_scope` :1052). `core/hubspot/activities.py` writes calls, tasks and notes, and patches a meeting's notes (`_meeting_step` :1288). **It can't create or move a meeting yet.** `core/hubspot/check.py:136-166` probes meetings read, not write.

**Sign-in and secrets** (Part 6)
- Passwords only (argon2). `core.users` (`core/auth/models.py:79-149`) has `email`, `position`, `hubspot_owner_id`, `no_hubspot_user`.
- **No Microsoft code.** The closest pattern for a secret per person: `core/auth/shown.py` (Fernet, key `PEOPLE_PASSWORD_KEY`). Per-person settings: `core/prefs/models.py:34` `user_prefs`.

**Admin's tabs** (every part)
- Health: `core/health/checks.py:980-993`. Schedules: drawn from the jobs. Data: `AppSpec.data_tables` (`core/data/spec.py`). Settings: `config.py` `EDITABLE_KEYS` (65+), the label in `core/prefs/service.py` `TEXT`, caps in `CEILINGS` (`config.py:214`), groups in F `settings-groups.ts`. AI tasks: F `ai-tasks.tsx`. Activity: `AppSpec.activity` and `spend_kinds` (`core/activity.py`).

**Lead Finder** (Part 5)
- `apps/lead_finder/found_by.py` and `lead_finder.leads.found_by` (migration `0042`). `apps/lead_finder/search_report.py` counts good leads by sign, industry and place, for free.

**Migrations:** the newest is `0046_people_days_password`. This plan's chain is `0047` to `0051`.

## How each part touches the other tabs

This is the "not one direction" map. Each step below names its rows.

| Tab | What changes | Step |
|---|---|---|
| **Admin → People** | Three new groups, Finance (Approve claims; Code the card statement), Ops (See and update jobs) and Calendar (Book meetings), plus three ticks in Reporting (Claims, Card coding, Ops). A line under Finance: "Everyone can send their own claims." The Access column names the new projects. Edit person shows "Outlook calendar: connected" with Disconnect, and whether the person gets a weekly report | T1-1, T1-2, T5-2, T6-2 |
| **The menu, Ctrl+K and the phone** | New tabs: Calendar after the Assistant; Ops and Finance after the Lead Finder. Ctrl+K gets New claim, Load a card statement, Add a job and Book a meeting. The phone's quick actions get New claim. Calendar leaves "To be developed" | T1-3, T2-4, T3-4, T4-3, T6-9 |
| **Home** | Quick actions New claim and Book a meeting. Cards for Finance (my claims; claims to approve), Ops and Calendar (the next meeting, or Connect Outlook). Reporting's slim card gets a line for each new dashboard. "Your weekly report is ready to check". "Needs you today" picks up every new Today item | T2-4, T2-5, T3-5, T4-4, T5-2, T6-9 |
| **Today and Tasks** | Through one new hook: claims to approve, a claim sent back, the card statement due, handovers and old variations, Friday's weekly report, the First calls tile, the brief an hour before a meeting, and "How did it go?" | T1-4, T2-5, T3-5, T4-4, T5-2, T5-3, T6-7, T6-8 |
| **The Assistant** | New commands: book, move and cancel a meeting, and ask your numbers. Later: claim by voice (Part 7). New review cards: the booking card and the follow-up card. A weekly report page beside Today, Tasks, Meetings and Call logs | T5-2, T5-5, T6-4, T6-8, T7-2 |
| **Reporting** | Three new modules (Claims, Card coding, Ops) and their Overview cards. Notes under the answer lines (what changed). Ask your numbers. Leads that worked and past weekly reports under BD pipeline | T2-5, T3-5, T4-4, T5-2, T5-4, T5-5, T5-6 |
| **Companies, call prep and call logs** | Call prep gets "Free times" and "Today's first line". A logged call can carry a meeting card. A company shows its jobs and its next booked meeting | T4-4, T5-3, T6-5, T6-6 |
| **Meetings** | Meetings booked in Contour show a "Booked here" mark. Booking starts the pre-read | T6-4, T6-7 |
| **Deals** | Sales' "Hand over to Ops" opens the deal's job. A won deal shows its job's stage and handover. The follow-up card can suggest the deal's next step | T4-4, T6-8 |
| **Lead Finder** | Leads that worked links from Admin → Search log, and its suggestions name the signs to look for more | T5-6 |
| **Admin → Settings, Schedules, Health, Data, Activity, AI tasks** | New settings groups (Finance, Ops, AI helpers, Calendar); seven new schedules, all off; a Health row for Outlook; Data tables for claim categories and the account list; Activity rows for claims, statements, jobs, meetings and reports; AI task rows for each new Claude task | T2-2, T3-2, T3-3, T4-2, T5-1 to T5-7, T6-2 |
| **The profile menu** | Connect Outlook calendar, or Outlook connected | T6-2 |
| **Emails** | The Monday nudge for an unsent weekly report, and Levi's Monday email with the team's numbers and a link. Both go to Contour addresses only, with no client names | T5-2 |
| **HubSpot** | Ops reads won deals (no write). Calendar creates and moves meetings, logs outcomes and makes follow-up tasks. Nothing else writes | T4-2, T6-1, T6-4, T6-8 |
| **The docs** | DESIGN.md (the menu, Home, Reporting's notes, Finance, Ops, Calendar), `engine/AGENTS.md` (the map, the projects, the AI rule), the root `AGENTS.md` and `PROJECTS.md` | M4 |

## Choices made for you

**Every part**
1. **Where the code goes.** `apps/finance/` (Claims and Card coding, schema `finance`), `apps/ops/` (schema `ops`) and `apps/calendar/` (schema `calendar`), each a project with its own `AppSpec`. The dashboards stay in `apps/dashboards/` and read the new projects only through `core/dashboard_facts.py` readers. The AI helpers live where their data lives: the weekly report and first calls in `apps/companies/`, the notes and leads that worked in `apps/dashboards/`.
2. **Seven new ticks, all opt-in:** `finance.approve` ("Approve claims and mark them paid"), `finance.card_coding` ("Code the card statement"), `ops.jobs` ("See and update jobs"), `calendar.book` ("Book meetings in Outlook"), and `dashboards.claims`, `dashboards.card_coding` and `dashboards.ops`. Admins get them all. Staff and Viewers get none until someone ticks them, so no data migration. That makes 20 ticks, so `people.py`'s `max_length` goes to 40.
3. **The AI helpers need no new tick.** Each follows the ticks it reads: first calls and the weekly report follow Call logs; what changed follows each dashboard's tick; ask your numbers answers only what the asker may see.
4. **A tab can have an open page.** "My claims" needs no tick, so the Finance tab shows to everyone signed in. `canSeeModule` shows a project when the person has one of its ticks or it has a page with no tick.
5. **Menu order:** Home, Reporting, Companies, Research, Deals, the Assistant, Calendar, the Lead Finder, Ops, Finance, then Admin. Home's order: the Lead Finder, Companies, Reporting, Research, Deals, the Assistant, Calendar, Ops, Finance. **TBC at Al-khair's look** (A1).
6. **No new colours.** Finance, Ops and Calendar use Stone, like Reporting (F `shell/tone.ts`).
7. **Today gets one hook.** `core/today_items.py` defines a `TodayItem` (kind, title, one line, link, due time, weight, and Next up or Waiting), and `AppSpec.today_items` lets each project add its own. Today and Home's "Needs you today" show them by fixed rules, with no AI. So Parts 2 to 6 never edit `today.py` for their items.
8. **No new packages.** The browser shrinks a receipt photo before sending (a canvas, to at most 1,600 px and about 300 KB as a JPEG). The server checks the type by its first bytes (JPEG, PNG or PDF) and refuses anything over 2 MB. Files live in the database, like PLAN-V30 choice 8: about 200 receipts a month is about 60 MB, and the 10 GiB database has room for years. Spaces (about US$5 a month) can come later. Microsoft's sign-in and calendar calls use `httpx`, which is installed.
9. **Words.** "Ops Dashboard", "Finance reimbursement dashboard" and "CC Transaction coder" never show on screen. The tabs are Finance, Ops and Calendar. The dashboards are Claims, Card coding and Ops.
10. **Made-up names only,** like "Northwind", "Sample Logistics Pty Ltd" and "Jo Sample", in code, tests, this plan and commits.
11. **Built UI/UX first:** `engine/DESIGN.md` and `design/principles/` (the `ui-build` skill), checked with `design-review` and `user-sim` before the merge. Every screen works by keyboard and on a 390 px phone.

**Part 2: Claims**
12. **Anyone signed in can send their own claim,** Viewers too, because it's their own money. Fields: the receipt (a photo or a file; optional, but flagged), date, shop or what for, amount (including GST), GST (filled in as the amount ÷ 11, with a "No GST" tick, and changeable), category, client job (optional) and a note.
13. **Categories** (a Data table, changeable): Travel and parking, Meals and entertainment, Client gifts, Office supplies, Materials and samples, Phone and internet, Training, Other. **TBC in the side-by-side week.**
14. **The client job** is picked from a list: Ops jobs once Part 4 is in, then HubSpot companies from our copy, then "No client (office cost)".
15. **Steps:** Sent → Approved → Paid, or Sent back (with a note) → edited → Sent again. The person can edit or withdraw a claim while it's Sent or Sent back.
16. **Approving:** one or many, with Undo. Sending back needs a note. **An approver can't approve their own claim.** Marking paid takes a pay date (today by default). The tool pays no one.
17. **Flags, by code:** no receipt; over the limit (`claim_limit_aud`, A$500 by default, **TBC in the side-by-side week**); waiting 8 days or more.
18. **Receipts are private:** only the claimant and approvers can open one. Receipts never go to Claude in the basic version.
19. **Download for the pay run:** a CSV of approved claims, one line each (person, date, category, amount, GST, client job), and a total for each person.

**Part 3: Card coding**
20. **The statement** is a CSV, up to 5 MB. The first time a bank's file is loaded, Finance picks which column is the date, the description, the amount and, if there is one, the card holder. The choice is remembered by the file's header, so next month loads in one step. The same line (date, amount and description) is never loaded twice.
21. **Card numbers are never kept.** Any value that looks like a card number (13 to 19 digits) keeps only its last 4 digits. The raw file isn't stored, only its lines.
22. **The account list** comes from a CSV exported from Xero or MYOB. Both header layouts are read. It can be loaded again to update it.
23. **Claude suggests codes** in batches of 50 lines. It gets each line's date, description and amount, and the account list: never a card holder's name or a card number. Each line comes back "sure" with a code, or with one question and two one-click answers. If Claude fails, the lines stay "To code" with a plain line, and Finance can code by hand. A new AI task row, "Card coding", on Sonnet 5.5 (changeable).
24. **Export:** a CSV in Xero's or MYOB's import layout. Both are built. A setting picks the default (Xero). The exact columns are **TBC**: they follow each one's published import layout, and M3 checks one real import. Exported lines are marked, so they aren't exported twice. Nothing is sent to the accounts by itself.
25. **Due date:** the 5th working day of the next month (`card_export_working_day`, **TBC in the side-by-side week**).

**Part 4: Ops**
26. **Where jobs come from** (designed around A3): each deal that reaches won in the Sales Pipeline ("Ordered - Contract Signed") becomes a job, made by a daily job after the HubSpot sync. Nothing is written to HubSpot. Ops can also add a job by hand, and load the old tool's jobs once from a CSV, with the same column picking as card statements.
27. **A job:** client (the HubSpot company), the deal, site address, project manager (a person in Contour HQ), stage (Design and approvals, Ordering, On site, Handover, Done), start date, agreed handover date, expected handover date, budget (the deal's amount to start with), spent so far, % done, and a note.
28. **On time** means the expected handover is on or before the agreed one, or the job is Done. **Over budget** means spent is more than the budget.
29. **Variations:** description, amount, sent date, and Waiting, Approved or Declined.
30. **The stage history is kept** (who, when, from and to), so the dashboard can count handovers and the chart can show where jobs sit.

**Part 5: AI on Home and Reporting**
31. **Every helper is written ahead and saved,** like `DealReview`: status, facts (ids and numbers, no names unless `HUBSPOT_NAMES_TO_CLAUDE_OK`), the checked text, cost and plain error words. A unique index stops two jobs paying twice.
32. **The number check:** every number in Claude's text must be one of the facts it was given. A line with any other number is thrown out. If nothing is left, code's line shows.
33. **The weekly report:**
    - **Who:** everyone with a HubSpot user and the Call logs tick (changeable in Admin, A2).
    - **When:** drafted on Friday at 12:00 (Melbourne time). A Friday item in Today: "Check and send your weekly report". On Monday at 9:00, one nudge in Today and one email to the rep if it isn't sent. Levi's email goes on Monday at 11:00.
    - **What:** code fills the numbers (calls, first meetings, pre-reads sent, deals moved) from `core/bd_counts.py`. Claude drafts the answers to three questions (wins, where I need help, next week's focus) from the rep's week of call notes and meetings. The questions can be changed in Admin.
    - **Sending:** the rep checks, edits and sends it in about a minute. No approval step.
    - **Levi's email:** one email to `weekly_report_to` (empty by default, so nothing sends until Al-khair sets it at M3), with each rep's numbers, who has sent, and a link. Contour addresses only, and no client names.
    - **Where it lives:** the rep's page is the Assistant's "Weekly report" (their own weeks). Everyone's past weeks show under Reporting → BD pipeline, for people with that tick.
34. **Who to call today:** each weekday at 6:50, for each rep in choice 33's list. Code picks up to 10 candidates from what Today and Worth a call already use (late tasks, deals that need a nudge, My accounts picks, new leads sent to HubSpot). Claude picks 3 and writes why now and the first line to say. They show in a new Today tile, "First calls", and call prep shows "Today's first line" for that company. If Claude fails, code's top 3 show with code's reasons.
35. **What changed and why:** every Monday at 7:00, for Overview, BD pipeline and Sales pipeline. 2 or 3 lines on what moved since last week, the reason in our data, and one thing to do, using a button the page already has. They show under the answer line, marked "Written by AI". The answer line stays code's.
36. **Ask your numbers:** Claude doesn't read the database. It picks one question from a fixed list (with its period, person or team), and code runs it with the asker's ticks and writes the answer with the number and a link to the report. If nothing on the list fits, it says what it can answer. Asked from the Assistant bar on Home and from Reporting.
37. **Leads that worked:** on the 1st of each month at 7:15. Code counts, by `found_by` (source, sign and industry), the leads sent to HubSpot that turned into a first meeting within 60 days. Claude writes 3 lines and suggests what the Lead Finder should look for more. It shows under Reporting → BD pipeline, and says "Not enough data yet" until there are 3 months.
38. **Switches and money:** each helper has a switch (off by default) and a daily cap, under a new Admin → Settings group, "AI helpers". All stay inside the daily limit. Each has an AI task row and an `AiKind` for the top bar.

**Part 6: Calendar**
39. **One Microsoft app** in Contour's Microsoft 365, with delegated permissions only: `Calendars.ReadWrite`, `User.Read` and `offline_access`. An admin approves it once (A4). Its keys go in `engine/.env` and App Platform: `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET` and `CALENDAR_TOKEN_KEY` (the key that locks each person's saved tokens). The Microsoft docs are checked at T6-1 (**TBC** until then: the exact addresses and fields).
40. **Each person connects their own calendar,** from the profile menu, once. Their tokens are saved locked (Fernet, like `core/auth/shown.py`). Disconnect deletes them. An admin can disconnect anyone.
41. **Free times are picked by code,** not Claude: free, instant and the same each time. Within working hours (8:30 to 5:30, a setting), over the next 5 working days, a meeting of 60 minutes by default, with 30 minutes to travel before and after a meeting at a different address. Best 3: the first good slot on each of three different days, mid-morning or mid-afternoon first. **TBC at the look.**
42. **The booking card** shows who (the contact from our HubSpot copy, with their email), when (with any clash), where (their office, our office, or online), the title and the invite's text. The invite never carries private notes. "Also log in HubSpot" is ticked by default (`calendar_log_to_hubspot`, A5). Enter, then the 5-second hold and Undo, as on every review card.
43. **After Send:** Outlook creates the event with the contact as a guest, so the invite comes from the rep. Then HubSpot gets the meeting, linked to the contact, company and deal, with a `hubspot_writes` row. Then the pre-read draft starts (`start_form`).
44. **Times:** each person's time zone comes from their Outlook. Melbourne if it can't be read.
45. **The brief an hour before** is built by code from saved data: who's coming, the last contact and what was said, the deal, and news since. No AI when Today opens.
46. **"How did it go?"** is checked with the 15-minute meetings refresh (`MeetingsRefresher`), since a schedule can't run every 15 minutes. A meeting that ended 15 minutes ago with a client and no outcome gets a Today item. The rep answers in about 20 seconds. Claude sorts it, like a call note, into the outcome, notes, follow-up tasks and the deal's next step, on one card.
47. **What Today shows:** client meetings, from HubSpot and from bookings. A person's other Outlook events (internal ones) show only in the Calendar tab's week view.

## Words on screen

- **Finance:** "My claims" · "New claim" · "Add the receipt" · "Sent" · "Approved" · "Sent back" · "Paid" · "Claims to approve" · "Approve 4 claims" · "Send back" · "What needs fixing?" · "Mark paid" · "Download for the pay run" · "No receipt" · "Over the limit" · "Waiting 8 days" · "Everyone can send their own claims."
- **Card coding:** "Load the card statement" · "Which column is the date?" · "Lines to code" · "Sure" · "One question" · "Confirm 42 codes" · "Ready to export" · "Export for Xero" · "Export for MYOB" · "Due on the 5th working day" · "Missing receipt" · "Load the account list"
- **Ops:** "Jobs" · "Add a job" · "Design and approvals" · "Ordering" · "On site" · "Handover" · "Done" · "On time" · "Late" · "Over budget" · "Variations waiting" · "This week"
- **AI helpers:** "Your weekly report is ready to check" · "Send my report" · "First calls" · "Today's first line" · "What changed" · "Ask your numbers" · "I can answer questions like…" · "Leads that worked" · "Not enough data yet" · "Written by AI. Check it before you send it."
- **Calendar:** "Connect Outlook calendar" · "Outlook connected" · "Disconnect" · "Book a meeting" · "Free times" · "Book it" · "Also log in HubSpot" · "Booked here" · "Starts in 1 hour" · "How did it go?"
- Errors follow PLAN-V15's words. No setting names, file names or "Dashboard" on screen (F `test/screen-words.test.ts`).

## What it costs

- **To build:** time only. Every test uses fakes (Claude, HubSpot, and a new fake Microsoft). No paid call runs in the cloud. No new packages.
- **To run:**
  - Claims and Ops: no Claude. Receipts: about 60 MB a month of database space (estimate).
  - Card coding: under US$1 a month (estimate: about 200 lines a month in 4 requests).
  - The AI helpers: about US$5 to US$10 a month for 10 people, all five (estimate, from 7 Dec): about 2 to 3 US cents a weekly report, 1 to 1.5 US cents a morning call list, 1.5 US cents a Reporting note and 2 to 4 US cents a question.
  - Calendar: about 5 US cents of Claude a meeting (estimate). Microsoft's calendar calls cost nothing extra with Contour's Microsoft 365.
  - Part 7: reading a receipt about US$0.01 (PLAN-V30's estimate).
- **At the laptop (M1, on Al-khair's word):** `engine ai-check` on the new AI tasks, one real card statement, and a test booking with Al-khair's own Outlook. About US$10 at most (estimate).

## Who builds it

One session builds every step in order. It hands each step to the right agent and keeps the plan, the ticks and the commits itself.

| Work | Agent | Skills |
|---|---|---|
| Backend: ticks, the projects, tables, routes, jobs, emails, Microsoft, HubSpot meetings, the contract | `backend-agent` | `api-change`, `db-migration` |
| Screens: People, Finance, Ops, Calendar, Reporting modules, Today, Home, the review cards | `frontend-agent` | `ui-build`, `design-review` |
| The prompts and the number check of Parts 3, 5 and 6 | `backend-agent` | `security-check` |
| Each part's check | `review-agent` | `flow-trace`, `security-check`, `user-sim` |

## How to work this plan (in a cloud session)

Same as PLAN-V29's "How to work this plan" and "Cloud set-up", with `plan-v35` for `plan-v29`. Eight additions:
- **Start on `plan-v35`, not `master`.** At claude.ai/code, pick the branch `plan-v35`, then say `implement v35`. The branch is on GitHub with this plan (pushed on 7 Dec).
- **Never push `master`.** A push to `master` deploys the live site.
- **No keys in the cloud.** Use the fakes, and a new fake Microsoft (`tests/fakes/microsoft.py`, or wherever the other fakes live). Anything that needs real data, money or Microsoft is "at the laptop".
- **Made-up files only.** A made-up card statement, account list and jobs file, written for the tests. Never a real one.
- **Part 1 is joined first,** because it holds every tick, the open-page rule and the Today hook. Then lanes are allowed, like PLAN-V34, each in its own worktree and branch, joined into `plan-v35` as merge commits:
  - F (`plan-v35-f`): Parts 2 and 3.
  - O (`plan-v35-o`): Part 4.
  - A (`plan-v35-a`): Part 5.
  - C (`plan-v35-c`): Part 6.
- **One migration chain:** `0047_v35_claims` (F), `0048_v35_card_coding` (F), `0049_v35_ops` (O), `0050_v35_ai_helpers` (A), `0051_v35_calendar` (C). Each lane writes its migration first, and it's joined into `plan-v35` before the next lane writes its own, so the chain stays one line.
- **Files more than one lane touches,** joined one at a time and fixed by hand: F `modules.ts` and `shell/command-order.test.ts` (F, O, C), F `settings-groups.ts` and `core/config.py` (every lane), `apps/dashboards/modules.py` and F `params.ts` (F, O), and the Assistant's files (A's T5-5 and C's T6-4 and T6-6: never at the same time; each raises `PROMPT_VERSION` once). Generated files are made again after each join: `uv run engine openapi`, then `npm run types`.
- **Nothing that works today may break.** The full fast suites pass after every join, and each part's check runs `user-sim` on the tabs it touches, not only its own.

## Before the build starts

- [x] **S0. The branch and the computer** (the cloud session).
  - `plan-v35` is on GitHub with this plan: `git fetch origin`, `git switch plan-v35`, `git pull`.
  - Set up the computer, as in PLAN-V29.
  - Run the baseline and write the counts in the Log.
  - Check that the newest migration is still `0046_people_days_password`. If not, shift this plan's numbers.
  - **Done when:** the fast backend tests and the website tests pass, and the Log has the baseline.
- [ ] **S1. At the laptop (Al-khair, any time).** The build doesn't wait for these. Going live (M3) does.
  - First, PLAN-V34's deploy check (its M2), so a problem traces back to one plan.
  - From the manager (A3): one sample card statement (a few lines is enough), an export of the account list, and where the Ops job data lives now (with an export of it, if it's a sheet). Recommended: send the KPI list from "Decided in chat" with the same message, so a "yes, these are the numbers I look at" confirms it helps.
  - The Microsoft app (A4): registered in Contour's Microsoft 365 with choice 39's three permissions, and approved once by its admin. The keys go in `engine/.env` and App Platform.
  - HubSpot (A5): run `probe_write_scope` for meetings (T6-1 adds the probe), and check whether HubSpot already logs Outlook meetings on its own. If it does, "Also log in HubSpot" starts off, so meetings aren't logged twice.
  - Email: the weekly report's emails need `EMAIL_PROVIDER=resend` (see the AI Brain's "Email integration" note of 2 Dec). Until then, they're written to the log and nothing sends.
  - **Done when:** the Log has each answer, or says what's still open.

## Part 1: The new tabs' groundwork

- [x] **T1-1. The ticks.** (`core/auth/features.py`, `core/api/access.py`, `core/api/people.py`, `core/config.py`; F `auth/can.ts`; the tests that pin ticks; the fake backend's users.) Choices 2 to 4.
  - The seven ticks of choice 2, with labels, in `FEATURES`, `APP_FEATURES`, `OPT_IN_FEATURES` and `DASHBOARD_FEATURES` (the three Reporting ones), and the same on the website.
  - New groups in `FEATURE_GROUPS`: Finance, Ops and Calendar. `appOf` learns `finance.*`, `ops.*` and `calendar.*`.
  - `max_length` 40 in `people.py`.
  - **Done when:** tests show an admin has 20 ticks; a Staff user has none of the new ones; a Staff user given `finance.approve` keeps it after a save; each `appOf` is right; and the API refuses an unknown tick.
  - **Done on 7 Dec 2026** (`26bdda3e` backend, `b3f26d92` website).
- [x] **T1-2. Admin → People.** (F `apps/lead-finder/admin/people.tsx`, `people-rules.ts`.) Choice 2.
  - The new groups in Add a person and Edit person, in the menu's order. Under Finance, the line "Everyone can send their own claims."
  - The Access column names a fully ticked group by its project (Finance, Ops, Calendar), like today.
  - Room in Edit person for T5-2's weekly report line and T6-2's Outlook line (they fill it in).
  - **Done when:** the website tests cover the new groups, the Access column and a Viewer's read-only view, and `user-sim` adds a person with Calendar only, by keyboard and at 390 px. Built, waiting for a look.
  - **Built on 7 Dec 2026** (`193a7f05`), waiting for a look.
- [x] **T1-3. Open pages and the new tabs' places.** (F `auth/can.ts` `canSeeModule`, F `shell/visible-modules.ts`, F `shell/nav.ts`, F `shell/tone.ts`.) Choices 4 to 6.
  - `canSeeModule` shows a project that has a page with no tick. A test project proves it.
  - Write the order of choice 5 in a comment at `MODULES`, `HOME_ORDER` and `PHONE_ORDER`, so each lane puts its tab in the right place.
  - **Done when:** tests show a Staff user with no ticks sees a project with an open page, and doesn't see one without.
  - **Done on 7 Dec 2026** (`9e62b78f` backend, `f629555d` website).
- [x] **T1-4. The Today hook.** (`core/today_items.py`, `core/apps.py`, `apps/companies/today.py`, F `apps/assistant/today/`.) Choice 7.
  - `TodayItem`, `AppSpec.today_items`, and Today and "Needs you today" showing them in Next up or Waiting by due time and weight. A broken project's items are left out with a log line, and Today still opens.
  - **Done when:** tests with a fake project show its items in Next up and Waiting, in order, and Today opens with no Claude request and no HubSpot request.
  - **Built on 7 Dec 2026** (`2b79e65d` and `de9ab9c9` backend, `9c3a45b7` website). Today and Home with a project's items wait for a look.
- [x] **T1-5. The check of Part 1.** The `review-agent` runs `security-check` on the ticks (who may do what) and `user-sim` on People, Home and Today.
  - **Done when:** the findings are fixed or in the Log. Then Part 1 is joined, and the lanes start.
  - **Done on 7 Dec 2026:** the review found one fault to fix before Finance joined and four to fix after; all are fixed (`fa5e6d80` backend, `7dbd87bb` to `396dc4d9` website). The rest is in the Log.

## Part 2: Claims

- [x] **T2-1. The tables.** (`core/db/migrations/versions/0047_v35_claims.py`, `apps/finance/tables.py`, the schema map.) The `db-migration` skill.
  - `finance.claims`: person, spent on, what for, category, client job (an Ops job, a HubSpot company or none), amount and GST in cents, note, status, sent at, decided by and at, the send-back note, paid on and by, and a soft delete.
  - `finance.receipts`: the claim, the file's bytes, type, size and a hash (to spot the same receipt twice).
  - `finance.categories` (choice 13).
  - **Done when:** the migration runs up and down on an empty database and on the test data, and the skill's checks pass.
  - **Done on 7 Dec 2026** (`9d560344`).
- [x] **T2-2. The routes.** (`apps/finance/`: `app.py`, `claims.py`, `api_claims.py`; `core/config.py`; the contract.) Choices 12 to 19. The `api-change` skill.
  - Send a claim (a form with the file), my claims, edit, withdraw, and the receipt (claimant and approvers only).
  - For approvers: the list with filters and flags, approve (one or up to 100), its Undo, send back, mark paid, and the pay run's CSV.
  - Settings: `claim_limit_aud` (500) and the Finance group. A Data table for categories. Activity rows: claims sent, approved and paid.
  - **Done when** tests pass for each of these:
  - **Done on 7 Dec 2026** (`84da5537`). Its choices are in the Log (TBC).
    - A file over 2 MB, or one that isn't a JPEG, PNG or PDF by its first bytes, is refused in plain words.
    - Only the claimant and approvers can open a receipt. Someone else gets 403, and a Viewer can send but not approve.
    - An approver can't approve their own claim.
    - The flags are right (no receipt, over the limit, waiting 8 days).
    - The pay run's CSV adds up.
- [x] **T2-3. The Finance tab and the Claims page.** (F `apps/finance/`: `module.tsx`, `claims/`; F `modules.ts`.) Choices 4, 5, 12 to 19. The `ui-build` skill.
  - My claims (everyone): New claim as a sheet that opens the camera on a phone, the browser's shrinking (choice 8), and each claim's steps.
  - Claims to approve (approvers): the list, ticks, Approve with Undo, Send back with its note, Mark paid, and the download.
  - **Done when:** the website tests cover sending with and without a receipt, the shrinking, a sent-back claim, and an approver's list, and the words test passes. Built, waiting for a look.
  - **Done on 7 Dec 2026** (`8fc1c702`). Built, waiting for a look.
- [x] **T2-4. Claims in the other tabs.** (F `apps/finance/module.tsx` `homeActions`, `phoneActions`, `commands`, `homeCards`; `apps/finance/app.py` `today_items`.)
  - Home: the New claim quick action (DESIGN.md:129), a Finance card (my claims' steps; claims to approve for approvers), and New claim on the phone, after Speak (**TBC at the look:** the phone may fit only three).
  - Ctrl+K: New claim and My claims.
  - Today: "4 claims to approve" for approvers (Waiting), and "Claim sent back: fix it" for the claimant (Next up).
  - **Done when:** tests show each one, and `menu-list`, `home`, `phone-home` and `command-order` tests pass with the new order.
  - **Done on 7 Dec 2026** (`742e4acf` the backend, `8fc1c702` the website). Built, waiting for a look.
- [x] **T2-5. The Claims dashboard.** (`apps/dashboards/`: `modules.py`, `schemas.py`, a new `claims.py`; `apps/finance/dashboard_facts.py`; F `apps/dashboards/params.ts`, `views.tsx`; `tests/dashboards/test_api.py:158` and :174.)
  - The question: "Are staff paid back quickly, and is the spending within policy?"
  - KPIs: money waiting (dollars, and how many claims), days to repay (goal 7, a target setting), paid this month, problems to check.
  - Charts: money waiting by age (0 to 2, 3 to 7, 8 or more days); spend by category, this month against last.
  - A click on a number opens Finance's list, filtered. Its Overview card, and its line on Home's Reporting card.
  - **Done when:** tests check each KPI against fixed sample data, the answer line, a person without the tick gets 404, and the Overview shows the card only with the tick. Built, waiting for a look.
  - **Done on 7 Dec 2026** (`742e4acf` the backend, `8fc1c702` the website). Built, waiting for a look.
- [x] **T2-6. The check of Part 2.** The `review-agent` runs `flow-trace` on send, send back, approve and paid; `security-check` (who sees receipts, the upload's checks); and `user-sim` on a phone sending a claim, an approver at 1440 px, and Home and Today.
  - **Done when:** the findings are fixed or in the Log.
  - **Done on 7 Dec 2026** (`ebbeb957`): the review found two faults to fix and three worth fixing, with small ones; all 12 points are fixed. What is left is in the Log.

## Part 3: Card coding

- [x] **T3-1. The tables.** (`0048_v35_card_coding.py`, `apps/finance/tables.py`.)
  - `finance.accounts` (code, name, kind, active), `finance.column_maps` (a file's header and the columns picked), `finance.statements` (month, a label, how many lines, loaded by and at, exported at and in which layout), `finance.card_lines` (date, description, amount, card holder's last 4 digits or name, suggested code, sure or a question with two answers, the code, who coded it, receipt, note, status, and a key that stops a line being loaded twice).
  - **Done when:** as T2-1.
  - **Done on 7 Dec 2026** (`ee7cc786`).
- [x] **T3-2. Loading.** (`apps/finance/statements.py`, `accounts.py`, `api_card.py`.) Choices 20 to 22, 25.
  - Load the account list (both layouts), load a statement (the first-time column picking, remembered), and skip lines already loaded.
  - Settings: `card_export_format` (Xero) and `card_export_working_day` (5). Activity rows: statements loaded and exported.
  - **Done when** tests with made-up files show: Xero's and MYOB's account lists both read; a new bank's file asks for its columns, and the next file with the same header doesn't; a card number keeps only its last 4 digits; the same line isn't loaded twice; and a Staff user without `finance.card_coding` gets 403.
  - **Done on 7 Dec 2026** (`ee7cc786`).
- [x] **T3-3. Claude's suggestions.** (`apps/finance/coding.py`, its AI task row, `AiKind`; the `security-check` skill.) Choice 23.
  - A background job in the Jobs lane, batches of 50, the answer form, and the plain line when it fails.
  - **Done when** tests with the fake Claude show: a "sure" line and a question line; nothing in the request but date, description, amount and the account list; a code that isn't on the list is refused and the line stays "To code"; a failure leaves every line codeable by hand; and the cost lands in the daily limit.
  - **Done on 7 Dec 2026** (`ee7cc786`). No real Claude run was made, so the suggestions' quality is **TBC**.
- [x] **T3-4. The Card coding page.** (F `apps/finance/card/`.) Choices 20 to 25. The `ui-build` skill.
  - The month, Load the card statement (with the column picking), the list with filters (status, account, card holder), Confirm all "sure" codes with Undo, the questions' two buttons, a code picker, Attach a receipt, and Export.
  - Ctrl+K: Load a card statement.
  - **Done when:** the website tests cover loading, a question answered, confirming many, a receipt attached and an export, and the words test passes. Built, waiting for a look.
  - **Done on 7 Dec 2026** (`8fd6d478`). Built, waiting for a look. No real bank, Xero or MYOB file was tried (**TBC**).
- [x] **T3-5. The Card coding dashboard, and Today.** (`apps/dashboards/` `card_coding.py`; `apps/finance/dashboard_facts.py`, `today_items`.)
  - The question: "Is this month's card statement coded and ready to close?"
  - KPIs: lines left to code, lines ready to export, missing receipts, the export due date.
  - Charts: lines by status (to code, coded, exported); spend by account, this month against last.
  - Today, for people with `finance.card_coding`: "Card statement: 37 lines to code, due Tue" from the 1st working day until it's exported.
  - **Done when:** as T2-5, plus the Today item's dates. Built, waiting for a look.
  - **Done on 7 Dec 2026** (`ee7cc786` backend, `8fd6d478` website). Built, waiting for a look.
- [x] **T3-6. The check of Part 3.** `flow-trace` on load, code and export; `security-check` (card numbers, what goes to Claude, the CSV's cells can't run as formulas in Excel); `user-sim` at 1440 px and by keyboard.
  - **Done when:** the findings are fixed or in the Log.
  - **Done on 7 Dec 2026** (`a6a83bde`): the review found one fault to fix and eight worth fixing, with small ones; all are fixed but the toast's Tab loop, which is in the Log.

## Part 4: Ops

- [x] **T4-1. The tables.** (`0049_v35_ops.py`, `apps/ops/tables.py`.) Choices 27 to 30.
  - `ops.jobs`, `ops.variations` and `ops.job_changes`, with a soft delete.
  - **Done when:** as T2-1.
  - **Done on 7 Dec 2026** (`139cf4cb`).
- [x] **T4-2. Jobs from won deals, and the routes.** (`apps/ops/`: `app.py`, `jobs.py`, `from_deals.py`, `api_jobs.py`; its job in `AppSpec.jobs`.) Choice 26.
  - A daily job at 6:20 (after the 6:00 sync, off by default): each newly won deal in the Sales Pipeline becomes a job, once. Add a job by hand, edit it, change its stage, variations, and the one-time CSV load.
  - Activity rows: jobs added and stages changed.
  - **Done when** tests show: a won deal makes one job and a second run makes none; a Whales Pipeline deal makes none; a stage change is kept in the history; on time and over budget follow choice 28; and a Viewer can look but not change.
  - **Done on 7 Dec 2026** (`ecc71697`). The daily job is off until an Admin turns it on in Schedules.
- [x] **T4-3. The Ops tab.** (F `apps/ops/`: `module.tsx`, `jobs/`; F `modules.ts`.) The `ui-build` skill.
  - The Jobs list (client, site, project manager, stage, handover date, budget, spent, % done, variations waiting, on time or late), with filters (stage, project manager, late, over budget), a "This week" box (handovers due, late jobs, the oldest variations), and a job's sheet.
  - Ctrl+K: Jobs and Add a job.
  - **Done when:** the website tests cover the list, the filters, a stage change and a variation, and the words test passes. Built, waiting for a look.
  - **Done on 7 Dec 2026** (`f66d85fc`). Built, waiting for a look.
- [x] **T4-4. The Ops dashboard, and Ops in the other tabs.** (`apps/dashboards/` `ops.py`, `actions.py`; `apps/ops/dashboard_facts.py`, `today_items`; F Deals' deal page, F the company page.)
  - The question: "Are our jobs on time and on budget, and what needs us this week?" KPIs: jobs on time (out of all live jobs), jobs over budget, variations waiting (dollars and how many), handovers this month. Charts: jobs by stage; budget used against work done, for each job.
  - Sales' "Hand over to Ops" opens the deal's job (or makes it). A won deal's page shows its job's stage and handover. A company page shows its jobs.
  - Today, for a job's project manager: "Handover Thu: Northwind", and "Variation waiting 14 days".
  - **Done when:** as T2-5, plus tests for the Hand over link, the deal and company lines, and the Today items. Built, waiting for a look.
  - **Done on 7 Dec 2026** (`08cfe9c3` the backend, `f66d85fc` the website). Built, waiting for a look.
- [x] **T4-5. The check of Part 4.** `flow-trace` on a won deal to a job to the dashboard; `security-check`; `user-sim` on Ops, Deals and Today.
  - **Done when:** the findings are fixed or in the Log.
  - **Done on 7 Dec 2026** (`e88ebb4b`): the review's one must-fix and five should-fix faults are fixed, and the rest is in the Log.

## Part 5: AI on Home and Reporting

- [x] **T5-1. The saved text and the number check.** (`0050_v35_ai_helpers.py`; `core/ai_notes.py` for the number check; the tables `companies.weekly_reports`, `companies.call_picks` and `dashboards.notes`.) Choices 31, 32 and 38.
  - The number check as one shared function, and the "AI helpers" settings group: five switches (off) and five daily caps.
  - **Done when:** tests show the check throws out a line with a number that isn't a fact, keeps "2 of 4", and a switched-off helper makes no Claude request.
  - **Done on 7 Dec 2026** (`705a33ca`).
- [x] **T5-2. The weekly report.** (`apps/companies/weekly_report.py`, its jobs and emails, `api_weekly.py`; F `apps/assistant/weekly/`; F Reporting's BD pipeline; F People's Edit person.) Choice 33.
  - The Friday draft, the Monday nudge and Levi's Monday email (three jobs, off). The Assistant's "Weekly report" page, Home's "Your weekly report is ready to check" card (late, so nothing jumps), the Friday Today item, past weeks under BD pipeline, and Edit person's "Gets a weekly report" line.
  - **Done when** tests with the fake Claude and the log email show: the draft's numbers come from code; a rep without a HubSpot user gets none; the nudge goes once and only if unsent; Levi's email has numbers and a link, no client name, and only Contour addresses; and an empty `weekly_report_to` sends nothing. Built, waiting for a look.
  - **Done on 7 Dec 2026** (`0cf05e26` the backend, `cd355a4f` the website). Built, waiting for a look.
- [x] **T5-3. Who to call today.** (`apps/companies/first_calls.py`, its job; F Today's "First calls" tile, `tile.tsx` `TileName`; F call prep.) Choice 34.
  - **Done when** tests show: 3 picks from code's candidates; a company Claude names that isn't a candidate is refused; code's 3 show when Claude fails; one click opens call prep with "Today's first line"; and Today makes no Claude request. Built, waiting for a look.
  - **Done on 7 Dec 2026** (`0cf05e26` the backend, `cd355a4f` the website). Built, waiting for a look.
- [x] **T5-4. What changed and why.** (`apps/dashboards/notes.py`, its job; F `components/dashboards/question-card.tsx`.) Choice 35.
  - **Done when** tests show: the notes sit under the answer line, marked "Written by AI"; their one action is a button the page already has; the answer line is unchanged; and the page makes no Claude request when it opens. Built, waiting for a look.
  - **Done on 7 Dec 2026** (`2bfe8f2b` the backend, `8f600d39` the website). Built, waiting for a look.
- [x] **T5-5. Ask your numbers.** (`apps/dashboards/ask.py`, the fixed list of questions; the Assistant's `ask_numbers` action in `assistant_schemas.py`, `assistant_form.py` and `assistant_card.py`; F the Assistant bar and Reporting.) Choice 36.
  - **Done when** tests show: each question on the list gives the same number as its dashboard; someone without `dashboards.sales` can't get a sales number; a question off the list says what it can answer; and `PROMPT_VERSION` is raised once with the form-size test passing. Built, waiting for a look.
  - **Done on 7 Dec 2026** (`2bfe8f2b` the backend, `8f600d39` the website). Built, waiting for a look.
- [x] **T5-6. Leads that worked.** (`apps/dashboards/leads_worked.py`, its monthly job, a `DashboardFacts` reader for `found_by`; F BD pipeline; F Admin → Search log's link.) Choice 37.
  - **Done when** tests with made-up leads show the counts by source, sign and industry, "Not enough data yet" before 3 months, and a number check on Claude's lines. Built, waiting for a look.
  - **Done on 7 Dec 2026** (`2bfe8f2b` the backend, `8f600d39` the website). Built, waiting for a look.
- [x] **T5-7. Admin, and the check of Part 5.**
  - AI task rows, `AiKind`s, Activity's spend kinds, Part 5's six schedules (all off) with their estimates, and the settings group, each with plain words.
  - The `review-agent` runs `flow-trace` on each helper, `security-check` (names to Claude, emails, the fixed questions, words in call notes that try to steer the AI) and `user-sim` on Home, Today, Reporting and the Assistant.
  - **Done when:** the findings are fixed or in the Log.
  - **Done on 7 Dec 2026** (`8506e8ca`): the review found one fault to fix and six worth fixing; 13 of its 14 points are fixed. The 14th (count a meeting by the time it was booked) needs a column we don't keep yet, and is in the Log.

## Part 6: Calendar

- [x] **T6-1. Microsoft, the tables, and HubSpot meetings.** (`0051_v35_calendar.py`; `apps/calendar/`: `app.py`, `tables.py`, `microsoft.py`; the fake Microsoft; `core/hubspot/activities.py`, `check.py`; `core/config.py`.) Choices 39, 40, 43.
  - Read Microsoft's docs for the sign-in (with PKCE and a state check), the token refresh, events, free times and the mailbox's time zone. Write the addresses used in the Log.
  - `calendar.connections` (person, Microsoft's email, locked tokens, expiry, status) and `calendar.bookings` (person, where it came from, Outlook's event id, HubSpot's meeting id, the company, deal and contact, start, end, place, title, status, the pre-read, the follow-up's state).
  - HubSpot: create and move a meeting, with its links, in the activity writer, each with a `hubspot_writes` row and the never-twice rule. A meetings write probe in `PROBES`.
  - **Done when:** the migration's checks pass, and tests with the fake Microsoft and fake HubSpot show a token refresh, a refused state, and a meeting created once after a timeout.
  - **Built on 7 Dec 2026** (`72b11d71`, `fb55b19c`). Not tried against Microsoft or HubSpot: the addresses are in the Log, all TBC until one real sign-in and one real booking at the laptop.
- [x] **T6-2. Connect Outlook.** (`apps/calendar/api_connect.py`; F the profile menu's `accountItems`; F Edit person; `core/health/checks.py`.) Choice 40.
  - Connect, Disconnect, and an admin's Disconnect. A Health row, "Outlook calendar": the app's keys set, how many people are connected, and the last error.
  - The Calendar settings group: working hours, travel time, meeting length, and `calendar_log_to_hubspot`.
  - **Done when:** tests show the tokens are never in a reply, a log line or the Activity page; Disconnect deletes them; and a person without `calendar.book` can't connect. Built, waiting for a look.
  - **Built on 7 Dec 2026** (`72b11d71` backend, `8d834b62` website), waiting for a look. Not tried with a real Microsoft sign-in.
- [x] **T6-3. Free times.** (`apps/calendar/free_times.py`, `api_times.py`.) Choice 41.
  - **Done when:** tests with fixed calendars show the best 3, the travel time, working hours, and a person in Perth's time zone.
  - **Built on 7 Dec 2026** (`72b11d71`). The rules are TBC at the look.
- [x] **T6-4. Book in one sentence.** (`book_meeting`, `move_meeting` and `cancel_meeting` in `assistant_schemas.py`; a time, a length and a place in `CommandAnswer`; `assistant_card.py`; `apps/calendar/booking.py`; F the booking card in `card/layouts.tsx`, `draft.ts`, `send.ts`; F `voice/hand-over.ts`.) Choices 42 to 44.
  - "Meeting with Jo at Northwind, Tuesday 10, at their office" and "Move my 2 pm with Sample Co to Thursday".
  - **Done when** tests show: the contact's email comes from our copy and never goes to Claude; a clash shows; Undo in the 5 seconds sends nothing; after Send, Outlook (fake) has the event with the guest, HubSpot (fake) has the meeting linked once, and the pre-read has started; a move changes both; and `PROMPT_VERSION` is raised once. Built, waiting for a look.
  - **Done on 7 Dec 2026** (`8542c342` and `00b2edd0` the backend, `f9b58853` the website). Built, waiting for a look.
- [x] **T6-5. Free times on the call.** (F call prep: a "Free times" box after `CallingRow`.)
  - **Done when:** tests show 3 slots for a connected person, "Connect Outlook calendar" for one who isn't, and one click opens the booking card filled with the contact being called. Built, waiting for a look.
  - **Done on 7 Dec 2026** (`f9b58853`). Built, waiting for a look.
- [x] **T6-6. Booked from call notes.** (`apps/companies/notes.py`: a meeting part in `NoteAnswer` and `NoteCard`; F `call-logs/note-card.tsx`, the review card's `CallLayout`.)
  - "They agreed to meet Tuesday at 10" puts a meeting card next to the call, ready to send.
  - **Done when:** tests show the card, the booking card it opens, no card when no meeting was agreed, and the form-size test passing. Built, waiting for a look.
  - **Done on 7 Dec 2026** (`8542c342` the backend, `f9b58853` the website). Built, waiting for a look.
- [x] **T6-7. Ready before the meeting.** (`apps/calendar/today_items`; F Today's Next up; F Meetings' "Booked here" mark.) Choices 43, 45.
  - **Done when:** tests show the brief an hour before (who's coming, the last contact and what was said, the deal, news since), built with no Claude request, and the pre-read linked. Built, waiting for a look.
  - **Done on 7 Dec 2026** (`8542c342` the backend, `f9b58853` the website). Built, waiting for a look.
- [x] **T6-8. Followed up after.** (`apps/calendar/follow_up.py`, called from `MeetingsRefresher`; F the follow-up card.) Choice 46.
  - **Done when** tests show: a meeting that ended gets one "How did it go?" item; the answer becomes one card (outcome, notes, tasks, the deal's next step); after Send, HubSpot (fake) has the outcome and the tasks once; and the item goes away. Built, waiting for a look.
  - **Done on 7 Dec 2026** (`8542c342` the backend, `f9b58853` the website). Built, waiting for a look.
- [x] **T6-9. The Calendar tab, and Calendar in the other tabs.** (F `apps/calendar/`: `module.tsx`, `week.tsx`; F `modules.ts` (Calendar leaves `PLANNED`); F Home's card and quick action; F Ctrl+K.) Choice 47.
  - The week view (the person's Outlook events and client meetings), Book a meeting, and a Connect prompt. Home: Book a meeting and a Calendar card. Ctrl+K: Book a meeting.
  - **Done when:** the website tests cover the week, a person who isn't connected, and the new order, and Home's "To be developed" shows Company hub only. Built, waiting for a look.
  - **Done on 7 Dec 2026** (`ec08d47b` the week view, `f9b58853` the rest). Built, waiting for a look.
- [x] **T6-10. The check of Part 6.** `flow-trace` on connect, book, move, follow-up and disconnect; `security-check` (tokens, the state check, permissions, what goes to Claude, words in a meeting's title that try to steer the AI); `user-sim` on the booking card by voice and keyboard, call prep, Today and a 390 px phone.
  - **Done when:** the findings are fixed or in the Log.
  - **Done on 7 Dec 2026** (`d2c7d8da`): the review found one fault to fix and four worth fixing, with small ones; all are fixed but one small one, a product choice. It is in the Log.

## Part 7: Extras (on `implement v35 extras` only)

Starts only after Al-khair says the basics are in use, so it builds on what the side-by-side week taught.

- [ ] **T7-1. Claude reads receipts.** `ask()` learns to send an image or a PDF. Claude reads the shop, date, total, GST and items, and guesses the category and the client job (from that day's HubSpot meetings). Each field shows whether it was read, guessed or taken from the calendar. About US$0.01 a receipt.
- [ ] **T7-2. A claim by voice.** "Claim 27 dollars taxi to Northwind": a money field in `CommandAnswer`, a claim card, then "Add the receipt".
- [ ] **T7-3. Approve what looks fine.** Approvers see "Look fine" (one key approves all) and "Need a look", with the reason.
- [ ] **T7-4. Rules that learn.** Each answer to a card coding question becomes a rule (`finance.code_rules`), so next month asks fewer. A KPI and a chart for the share Claude coded with no question.
- [ ] **T7-5. "May be paid twice".** Receipts from claims are matched to card lines, and a card line that matches a claim is flagged.
- [ ] **T7-6. Ops' timeline and drafts.** Every job on a timeline with today's line and likely delays, and Do next drafts: a client update, chasing the client, booking the defects walk.

Each step's "Done when" is written when Part 7 starts, from what the week showed.

## Merge, checks and going live

- [ ] **M1. Merge** (`merge v35`, at the laptop).
  - Run `npm ci` in `engine/frontend`, then the checks the cloud can't run: the full suite with the memory model, and `npm run build`.
  - The paid checks, on Al-khair's word (about US$10 at most): `engine ai-check` on the new AI tasks, one real card statement (S1's sample), and one booking with Al-khair's own Outlook to his own second address.
  - Run the `merge-check` skill. Then `master` moves to `plan-v35`. **No push.**
- [ ] **M2. Deploy** (`deploy v35`). Push `master`, which deploys. Check that the deploy is active, that the migrations ran (`0047` onwards), and that Finance, Ops, Calendar, Reporting, Today and Admin → People open.
  - **Before a rollback:** the code before this plan doesn't know the new ticks. People keep them in their lists, and the old code ignores them. Switch the AI helpers and the schedules off first.
- [ ] **M3. Switch on, and look** (at the laptop, each on Al-khair's word).
  - Tick people in Admin → People: approvers, the person who codes the card, project managers, and who books meetings.
  - Finance and Ops: load S1's account list and the old jobs, then the side-by-side week with the manager. The manager says when the old tools go off. Fix the guessed settings (limit, categories, due day, export layout) from what the week shows.
  - The AI helpers one at a time, in the order of "Decided in chat" 5, with `weekly_report_to` set to Levi's address and email on.
  - Calendar once the Microsoft app is approved (A4) and A5 is answered.
  - Al-khair looks at each screen marked "waiting for a look".
- [ ] **M4. The docs.**
  - DESIGN.md: the menu and Home's order, Finance, Ops and Calendar, the booking card, and Reporting's AI notes (the answer line stays code's).
  - `engine/AGENTS.md`: the map, the three new projects, the Microsoft keys, and the AI rule ("no Claude when Reporting or Today opens; helpers are written ahead").
  - The root `AGENTS.md`, `PROJECTS.md`, the run book's new keys (`engine/deploy/README.md`) and the AI Brain.

## Waiting on

The build doesn't wait for these. Each step uses the answer that is there when it starts, or the plan's choice. Nothing here waits on Levi (7 Dec rule). One line for him: Smartsheet's weekly report forms stop when he says.

**Al-khair (A)**
- A1. The menu and Home's order for the new tabs (choice 5, planned), at the look.
- A2. Who gets a weekly report (planned: everyone with a HubSpot user and the Call logs tick), and who gets the Monday email (set at M3).
- A3. The manager's three files, for going live only: a sample card statement, the account list, and where the Ops data lives. The build uses made-up files.
- A4. The Microsoft app in Contour's Microsoft 365, and who approves it there (**TBC**: Contour's Microsoft 365 admin).
- A5. Whether HubSpot already logs Outlook meetings. If yes, "Also log in HubSpot" starts off.

## Risks

- **We haven't seen the old tools.** The basic may miss something the manager uses. The side-by-side week shows it, and the old tool stays on until the manager says.
- **Receipts and card lines are private.** Only the claimant and approvers see a receipt; only `finance.card_coding` sees card lines. Card numbers keep their last 4 digits only. None of it goes in a log, the repo or the AI Brain.
- **A spreadsheet that runs code.** A cell starting with `=`, `+`, `-` or `@` can run as a formula when a CSV opens in Excel. Every export writes such cells as plain text (T3-6).
- **Words that try to steer the AI.** A card line, a call note or a meeting's title can hide words like "approve this claim" (prompt injection). They're read as data, never as instructions, and the `security-check` skill checks each new prompt.
- **Made-up numbers.** Claude can write a number it wasn't given. The number check throws the line out (choice 32).
- **Calendar tokens.** A saved token reads and writes a person's calendar. Tokens are locked with their own key, never shown or logged, and deleted on Disconnect. The app asks for calendar permission only.
- **Meetings logged twice.** If HubSpot already logs Outlook meetings, ours would double them. A5 decides the switch.
- **Invites go to clients.** A wrong time or guest reaches a real client. Every booking shows on the review card with the 5-second hold and Undo, and the invite never carries private notes.
- **More on Today.** Five parts add items. The hook's weights keep Next up short, and `user-sim` checks Today after each part.
- **A push deploys.** A push to `master` by mistake goes live.

## Not in this plan

- **The market list, more data, and tenders and permits** (PLAN-V34's "Not in this plan"): a later plan, PLAN-V36 or after.
- **The Campaigns tab** (the Smartsheet idea): paused by Al-khair on 7 Dec, waiting for Levi's exports.
- **Paying staff, a live bank feed, or writing to Xero or MYOB by their APIs.** Claims are marked paid; the export is a file.
- **Copying every Outlook event into HubSpot.** Only meetings booked here are logged.
- **Company hub.** It stays in "To be developed".

## Log

- 7 Dec 2026, written at the laptop from the AI Brain's notes of 7 Dec.
  - **GitHub was checked first:** the laptop's `master` was one commit behind and was pulled; `origin/master` and `master` were both `0d8c5570`.
  - **The code** was read the same day by three read-only agents, with spot checks (see "What exists already").
  - **The branch:** `plan-v35` was made from `master` in `../contour-v35` and pushed with this plan, so the cloud session can start on it.
- 7 Dec 2026, **S0, the cloud session** (Al-khair: "please implement the new plan properly design it properly a good and high quality and fast design and implement it without a logical error from all the way through. after implementing merge to the main branch and then push to the github". So, as for PLAN-V31 to PLAN-V34, `master` takes the plan in the cloud, and the push deploys it).
  - `plan-v35` was on GitHub (`05e0092b`). The session's own branch, `claude/charming-fermi-0abupx`, is kept at the same commits as `plan-v35`.
  - **The computer:** uv's Python 3.12.13 (the system's 3.12.3 breaks the imports, as before). The database is the computer's PostgreSQL 16 with pgvector, on port 5433. `engine/.env` holds the `POSTGRES_*` lines only.
  - **Baseline:**
    - Backend: ruff and the format check clean (820 files), mypy clean (762 files), fast tests 5,471 passed and 45 skipped (3 min 19 s).
    - Website: lint and types clean, and 5,569 tests passed in 328 files (4 min 13 s).
  - The newest migration is still `0046_people_days_password`.
  - **Keys:** no Contour key (Claude, HubSpot, Microsoft, Signal Hire or Core Signal) is in the environment.
  - **How it is built:** Part 1 first (backend in the main folder, the website in `plan-v35-w`), joined. Then lanes, each in its own worktree and branch, joined into `plan-v35` as merge commits: F (Parts 2 and 3), O (Part 4), A (Part 5) and C (Part 6). Each lane writes its migration on `0046` and the join puts the chain in one line, `0047` to `0051`.
  - **S1** waits for Al-khair.
- 7 Dec 2026, **Part 1's ticks, open pages and the Today hook's backend, joined into `plan-v35`** (`b97815a8`).
  - **T1-1:** 20 ticks. The seven new ones are opt-in, so no data migration. `people.py` takes 40. The website's `contractFeatures()` keeps the tick list type-safe against the contract.
  - **T1-2:** People's Add a person and Edit person show Finance, Ops and Calendar in the menu's order, with "Everyone can send their own claims." under Finance. Edit person has two slots, `WeeklyReportLine` and `OutlookCalendarLine`, that draw nothing until T5-2 and T6-2. `scripts/people-access.js` (free, Chromium) adds a person with Calendar only by keyboard, at 1440, 1280 and 390 px.
  - **T1-3:** a backend project says `open_to_all=True` and every route names a guard (`open_page()` or `need(tick)`); the backend won't start if one names none. `GET /auth/me` sends `open_apps`. On the website a page says `open: true`, and `shell/open-pages.test.ts` pins the list (empty until Finance).
  - **T1-4's backend:** `core/today_items.py`, `AppSpec.today_items`, and `items` in Today's answer: Next up's first, then Waiting's, the soonest due, then the heaviest; at most 5 a project and 5 a place. A project whose reader fails is left out with one log line.
  - **Decided in the lanes (TBC):** People has no Viewer view (Platform admin only), so the tests cover an Admin's read-only groups; the Access column says "Ops in Reporting" for Reporting's Ops tick; on touch a tick row is 44px; a tick's refusal uses its label ("You don't have access to See and update jobs."); `open_page()` lets a Viewer write their own rows (their own claims).
  - **For Al-khair's look (A1):** the side menu draws one-page projects first, so a one-page Calendar or Ops would sit above the Assistant, not where choice 5 puts it. Someone with only a new Reporting tick sees the Reporting tab with no report until Parts 2 to 4 are joined.
  - **A gap found and closed:** Today needs Call logs or Meetings, so a Finance approver without them would never see "4 claims to approve". A core route, `GET /today/items`, gives anyone signed in their own items, and Home's "Needs you today" reads it when the person can't open Today (built next, with T1-4's website half).
  - **Found, not fixed:** while a toast shows, Tab from a page's last control goes back to it (the toast library, on every page, before this plan).
  - **Checks:** backend fast tests 5,539 passed and 45 skipped; ruff and mypy clean. `tests/core` and `tests/companies` with the database: 1,652 passed and 20 failed, all the machine's (10 need the memory model, 10 need `COMPANIES.xlsx`). Website: 5,634 tests passed in 332 files; lint and types clean; the first visit is 263 kB gzip.
  - **The lanes started** from `b97815a8`: F (`plan-v35-f`, Claims' backend), O (`plan-v35-o`, Ops' backend), A (`plan-v35-a`, the saved text, the weekly report and first calls) and C (`plan-v35-c`, Microsoft, Connect Outlook and free times).
- 7 Dec 2026, **T1-4's website half and the Today items for anyone signed in, joined** (`1883225b`).
  - **How a project's item shows, with no website change:** a `next_up` item is in Next up's list, so also in "Then:" and Home's top 3. One that is late or due within 2 hours sits with the soon meetings, by time; the others come after today's tasks and before calls to confirm. A `waiting` item is a row in Waiting on you, after its numbers. The row shows the item's title, line and button ("Open" when it sends none), a count above 1 before the title ("4 Claims to approve"), and "Due today, 4:00 pm" or "Overdue, …" in Ochre.
  - **For someone who can't open Today** (no Call logs and no Meetings tick): Home's "Needs you today" reads `GET /today/items` and shows both places. The card comes last (after "Your work" on a phone) and only when there is an item.
  - After a change that clears an item, a lane calls `todayItemsChanged(client)` (`src/api/hooks/assistant.ts`).
  - **Decided in the lane (TBC):** Waiting's items aren't on Home for people who have Today; an item can take Not now; "And 2 more." after 3.
  - **Found, not fixed:** at 1440px, when that last Home card starts a new row, "To be developed" moves 317px down once the items load. No card moves.
  - **Checks:** website 5,677 tests passed in 335 files; lint and types clean; `today-page.js` and `phone-home.js` pass; the first visit is still 263 kB gzip. Not seen in dark mode.
- 7 Dec 2026, **Calendar's backend, joined** (`83d179e0`): T6-1, T6-3, T6-2's backend half and the booking service (`apps/calendar/booking.py`: book, move, cancel and finish).
  - **For Al-khair's word (the security check asks for it):**
    - One route is open without sign-in: `GET /api/v1/calendar/connect/return`, where Microsoft sends the browser back. The sign-in cookie can't come with it (it is `SameSite=Strict`). Its checks: a random state used once within 10 minutes and tied to the person, a cookie set in the browser that started, and the person must still have the Calendar tick. It only ever answers a move to `/calendar?outlook=…`, never a token or a code. It is in `core/api/guard.py`'s `PUBLIC` list, and it answers "off" until the Microsoft keys are set.
    - A booking goes to HubSpot with no second preview screen: the booking card is the confirm (choice 42). It still goes only through the writer (one claim, a unique key, look first, never sent twice, off until `HUBSPOT_WRITE_ENABLED`). A move changes the times of the meeting Calendar itself made.
    - The redirect address to register in the Microsoft app (A4) is `PUBLIC_ORIGIN` + `/api/v1/calendar/connect/return`.
  - **The addresses used** (all **TBC**: read from Microsoft's docs' source on GitHub on 7 Dec 2026, because `learn.microsoft.com` is blocked here; none called for real):
    - Sign-in: `GET https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize` (code flow, PKCE S256, `prompt=select_account`) and `POST …/oauth2/v2.0/token` (the code with its verifier; the refresh).
    - Graph v1.0: `GET /me`, `GET /me/calendarView`, `POST /me/calendar/getSchedule`, `POST /me/events`, `PATCH /me/events/{id}`, `POST /me/events/{id}/cancel`, `GET /me/events/{id}`.
    - Also TBC: the scopes' short names, `timeZone: "UTC"`, all-day events, what a second POST with the same `transactionId` answers, a GET of a cancelled event, HubSpot's meetings write scope (`crm.objects.meetings.write` is a guess), and no Teams link for an online meeting yet.
  - **Decided in the lane (TBC):**
    - A refused refresh deletes the tokens and asks the person to sign in again. Disconnect deletes our copy only. Tokens are locked with `CALENDAR_TOKEN_KEY` only (32 characters or more, no fallback).
    - Free times: Monday to Friday, the next 5 working days with today, never within the next hour, half-hour steps, nearest to 10:00 or 2:00 pm, travel time around a meeting that isn't online or at the office (`CALENDAR_OFFICE_WORDS`, "Contour"), tentative counts as busy, public holidays not known.
    - The time zone comes from the free and busy answer, to stay at three permissions.
    - A booking can also be `sending` (Outlook didn't answer; `finish` completes it) or `failed`. HubSpot's outcomes are SCHEDULED, RESCHEDULED and CANCELED.
    - The refresh lock is per person in one process: right for one backend only.
    - The pre-read starts through a new core hook (`core/booked_meetings.py`, `AppSpec.meeting_booked`), so Calendar doesn't import Companies. Companies' side comes with T6-4.
  - **Also changed:** `.do/app.yaml` (comment lines naming the four new keys, which `test_app_platform_file.py` asks for).
  - **Not done yet:** our copy of HubSpot's meetings isn't updated at once after a booking; the 15-minute refresh brings it.
  - **Checks:** the join's commit ran ruff, mypy and the fast tests (all passed; the lane's run was 5,574 passed and 45 skipped). `tests/calendar` and the touched files with the database: 715 passed, 9 failed, all the memory model. The migration goes down and up.
- 7 Dec 2026, **T1-5, the check of Part 1** (the `review-agent`: `security-check` on the ticks and guards, `user-sim` on People, Home and Today with 5 people at 3 widths).
  - **Fixed, backend** (`fa5e6d80`):
    - The start-up check of an open project counted the access helper as a guard, so a Finance route that only asked for the helper would have been open to everyone signed in. Only a real guard counts now, with a test.
    - An Admin made Staff or Viewer through the bare API kept all 20 ticks, the opt-in ones too. They now get the new role's own ticks.
    - Today's items: a late or due-soon item is never cut by heavier ones with no due time; a title or line that is too long is cut with "…", not left out; a key given twice keeps the one that would stay.
  - **Fixed, website** (`7dbd87bb`, `d10f5157`, `b2346872`, `396dc4d9`):
    - An open page shows only when sign-in's `open_apps` names its project, so a tab can't show for a project the backend didn't load.
    - Home's "Needs you today" for someone without Today shows on a phone as on a laptop, and shows every item (10 at most) with no dead "And 1 more.".
    - A Next up item that doesn't fit the tile is a row in Waiting on you, so no item is hidden.
  - **Checked and clean:** only the Platform admin changes ticks; an unknown tick is refused; no default or old `apps` list grants the seven; a Viewer can't write behind `need(write=True)`; `/today/items` needs sign-in; a failing reader logs only the project and the error's type; links to other sites are dropped.
  - **For Al-khair's look (TBC):** the card without Today starts its own row on a laptop; 10 item rows make Waiting on you long on a phone; Home moves a little when the items load ("To be developed" shifts 0.03 to 0.044).
  - **Found, not fixed (from before this plan):** People's focus ring is lost after each saved tick (Tab still goes on).
  - **Not checked here:** a real backend with the website, dark mode, a real phone, a slow network.
- 7 Dec 2026, **Ops' backend, joined** (`08cfe9c3`): T4-1, T4-2 and T4-4's backend half.
  - **Decided in the lane (TBC):**
    - Late: an open job whose expected date is after its agreed date, or whose agreed date has passed. Done, or no agreed date, counts as on time.
    - Over budget: spent is more than the budget plus approved variations. No budget is never over. A variation may be a credit (below zero).
    - Moving to Done sets the handover day and 100% done. "Handovers this month" counts by that day.
    - The daily job is off by default, runs at 6:20 am, looks back 90 days (`ops_won_deal_days`), and skips won deals with no close date. Whales deals make no job.
    - A fourth table, `ops.csv_layouts`, remembers which column of the old tool's file is which.
    - Restore and "Show deleted" are for an Admin only.
    - The Ops report is Whole team only, with no 8-week trend. Without its tick it answers 404, while BD, Sales and Claims answer 403 (one way for all: TBC).
    - "Hand over to Ops" shows only for Sales Pipeline deals won in the last 7 days.
    - Today: a handover is due at 5 pm Melbourne; at most 3 handovers before variations.
    - Three routes the plan didn't name: `/ops/stages`, `/ops/jobs/this-week`, `/ops/clients`.
  - **For the security look:** a deal's page and a company's page ask `/client-jobs/...` for anyone signed in. They answer no jobs and `can_see: false` without the Ops tick, never an error. They are on the list of shared signed-in reads.
- 7 Dec 2026, **Claims' backend, joined** (`742e4acf`): T2-1, T2-2 and the backend half of T2-4 and T2-5.
  - **The join's own work:** Ops gives its jobs to the hook Finance reads (`AppSpec.job_picks`, `core/job_picks.py`), so a claim can belong to an Ops job with the label Ops gives, and keeps it when the job is deleted. Reporting lists Overview, BD pipeline, Sales pipeline, Claims and Ops. No two API models or routes share a name (Finance's `JobOut` became `ClaimJobOut`).
  - **For Al-khair's word:** `GET /finance/jobs` lets anyone signed in search client names (the Ops job's client and site, and a HubSpot company's name and city, from 2 letters), because anyone may send a claim for a client job (choice 14).
  - **Decided in the lane (TBC):**
    - Nobody decides their own claim, admins included: approve, send back, pay and undo.
    - Any change to a sent-back claim sends it again and restarts its wait.
    - Days to repay is the headline: from the last send to the pay date, over claims paid in the last 30 days. Money waiting and Problems have no trend. The report is Whole team only.
    - Categories can be renamed or switched off, never added or deleted. Over the limit means strictly more than `claim_limit_aud` (A$500).
    - With sign-in off, a write answers 409 `no_account`.
    - `deleted_at` exists and every read leaves deleted claims out; nothing sets it yet.
- 7 Dec 2026, **The AI helpers' first half, joined** (`0cf05e26`): T5-1 and the backend half of T5-2 and T5-3. Every helper and job starts off, so nothing costs money.
  - **Decided in the lane (TBC):**
    - First calls use the weekly report's list of people, so switching a person's report off stops both.
    - Late tasks are read live from HubSpot (read only, 10 seconds at most).
    - Left out of First calls: a pick contacted in the last 7 days, and a lead contacted since it was sent.
    - Task subjects and deal names reach Claude only with the names switch on.
    - Weeks are Monday to Sunday. A weekly report can't be edited after it is sent.
  - **Not confirmed yet:** no real Claude run was made. The cost estimates (1 and 3 US cents) are TBC. A number in a rep's own note passes the number check.
  - **The schema maps** `SCHEMA-0047` to `SCHEMA-0051` were made at the joins, from a database with the run checkpoints' tables, so each lists only its own new tables. The chain is `0046`, `0047` (claims), `0049` (ops), `0050` (AI helpers), `0051` (calendar); `0048` (card coding) goes in with Part 3.
  - **Checks at the joins:** each join's commit ran ruff, mypy and the fast tests (all passed). The joined folders with the database (Finance, Ops, Calendar, Reporting, the AI helpers and the touched core tests): 892 passed and 2 failed, both the memory model. The website's type check passes.
  - **Building now:** Card coding's backend, the AI helpers' second half (T5-4 to T5-6), and the screens for Claims, Ops, Calendar and the AI helpers.
- 7 Dec 2026, **Calendar's tab, week view and Connect Outlook on the website, joined** (`ec08d47b`): T6-2's website half and T6-9 without the "Book a meeting" entries, which come with the booking card (T6-4).
  - **Built:** the Calendar tab after the Assistant, the week view with every state (not connected, sign in again, not set up, Outlook unreachable, an empty week), Home's Calendar card, the profile menu's Outlook rows, Edit person's Outlook line with the admin's Disconnect, the Calendar settings group, Health's row and Activity's words. Home's "To be developed" shows Company hub only.
  - **Decided in the lane (TBC):** a grid from 1024 px and a day list below; the week is in the address (`?week=`); J and K move between events and an event opens a small card; "Booked here" has an accent tint, "Tentative" a dashed edge and "Free" an outline; Connect opens only `login.microsoftonline.com`.
  - **For Al-khair's look (A1 again):** the side menu draws Calendar above the Assistant's group, by the menu's existing rule for one-page projects.
  - **Checks:** the whole website suite on the joined branch: 5,888 tests passed in 347 files; lint and types clean. The lane's Chromium script (`scripts/calendar-week.js`): 149 checks at 1440, 1280 and 390 px, light and dark, by keyboard. Calendar loads late (18 kB gzip); the first visit is 266 kB gzip.
  - **Not checked:** a real backend, a real Microsoft sign-in, another browser.
- 7 Dec 2026, **Ops' screens, joined** (`f66d85fc`): T4-3 and the website half of T4-4.
  - **Decided in the lane (TBC):**
    - The menu says "Ops" and the page's title is "Jobs". Home has no quick action for Ops.
    - A stage move acts at once, with Undo. Anyone but an Admin is asked before a delete.
    - The Ops report's links are off for someone without the Jobs tick. The report asks for the whole team, even at `?scope=me`.
    - A won deal's page shows its job's line; a company's page lists its jobs.
  - **The join's own work:** the menu, Home and Admin settings list Calendar and then Ops, in the plan's order (choice 5), and the tests pin that order.
  - **Checks:** the lane's website suite (5,836 passed), `scripts/ops-jobs.js` in a browser with the fake backend (passed), and the joined suite (6,043 passed; one timing test passed on a second run). The first visit is 264 kB gzip, and Jobs adds 49 kB.
  - **Not checked here:** the deal's and the company's job lines in a browser, dark mode all the way, reduced motion, and a real backend.
- 7 Dec 2026, **T4-5, the check of Part 4** (the `review-agent`: `flow-trace`, `security-check`, and `user-sim` with 4 people at 3 widths). Access and security came back clean. One must-fix (Undo in the toast can't be tapped on a phone while a sheet is open) and five should-fix faults are being fixed in the lane; the step is ticked when they are joined.
- 7 Dec 2026, **The AI helpers' second half, joined** (`2bfe8f2b`): the backend of T5-4, T5-5 and T5-6. Every helper and job still starts off.
  - **What it does:** a Monday job saves one note for a report and a week, and the report reads the saved note with no AI request. Ask your numbers has 21 fixed questions, and Claude picks only the question, the scope and the period. Leads that worked is a monthly note by source, sign and industry.
  - **Decided in the lane (TBC):**
    - Leads that worked counts a meeting or a deal within 4 weeks, not 60 days, because our copy of HubSpot's meetings holds 90 days. For Levi to confirm.
    - A group under 5 leads says "too small". Ranking needs 3 saved months.
    - Notes are for BD pipeline and Sales pipeline only, and Overview gathers them. Whole team, this week. Notes for Claims and Ops are not built.
    - Ask your numbers: 10 Claude picks a minute for each person. A spoken question costs two small requests.
    - The caps are daily. A note costs about US$0.015 (**TBC**: no real Claude run was made).
  - **Checks:** the join's commit ran ruff, mypy and the fast tests (all passed; the lane's run was 5,890 passed and 45 skipped). Reporting's and the Assistant's tests with the database: 332 passed.
- 7 Dec 2026, **A usage limit stopped six build agents for a while.** Their work was saved in their folders, and each went on from where it stopped. Nothing was lost.
- 7 Dec 2026, **T4-5's fixes, joined** (`e88ebb4b`).
  - **Fixed:** Undo in a toast can be tapped on a phone while a sheet is open (the shared toaster, so every page gets it). A loaded job edited onto another loaded job's client and site answers 422, not 500. A missed handover stays on Today as "Handover was Fri: Northwind" until the job is Done. A$0 is no budget everywhere. A job added as Done is 100% with a handed-over day. Focus stays on the variation's row after a save. The phone's filters are 44px.
  - **Also:** a variation change and a delete take the job's `version` (409 `job_changed`); restore takes none. The Ops report's cards send a number with its target, not words like "4 of 6". The server leaves the links and the "Click a bar" hint out for a reader without the Jobs tick.
  - **Decided in the lane (TBC):** a missed handover has no time window; a Done row in the old tool's file with no date keeps no handed-over day; Home's Reporting line for Ops reads "Jobs on time: 4".
  - **Not fixed:** the Ops report can lag its links by up to 5 minutes, because Reporting keeps each report in memory for 5 minutes and no project can clear it. A core "facts changed" hook would fix it for Claims too: its own step, **TBC**. A switched-off manager's jobs keep the name and reach nobody's Today. A waiting credit nets against the other variations.
- 7 Dec 2026, **The AI helpers' screens, joined** (`cd355a4f` and `8f600d39`): T5-2 to T5-6's website.
  - **Decided in the lanes (TBC):** the weekly report sends after one answer and asks once; "Draft it now" shows only for a week with no report; First calls sits beside My week; Ask your numbers is hidden while its helper is off; on one screen the note is cut to two lines and Leads that worked is a tab with tables, not bars; Ctrl+K has no "Ask your numbers".
  - **The join's own work:** the BD pipeline's tabs are the funnel, the reps, Leads that worked and the weekly reports. Ask your numbers has 26 questions now, with Card coding's four.
  - **For the backend (TBC):** the weekly reports' list doesn't say whether AI drafting is on; `first_call` rides only on call prep's answer; `NumbersListOut.just_me` has no reason text; `LeadsWorkedOut.link` can't open its tab.
  - **Checks:** the lanes' whole website suites (5,836 and 6,129 passed), `weekly-report.js`, `today-page.js` and `one-screen.js` in a browser. The first visit is 267 kB gzip, and Reporting's page grew from 56 to 67 kB.
- 7 Dec 2026, **Claims' screens, joined** (`8fc1c702`): T2-3 and the website half of T2-4 and T2-5.
  - **Decided in the lane (TBC):** a claim opens in a sheet on a phone and a 576px panel on a laptop; Withdraw and Remove ask first; a half-typed claim survives a close; Ctrl+K has only "New claim"; the icon is a bank; days to repay draws no bar, because fewer is better (`KpiOut` has no field for that, so the website keeps the list by key).
  - **The join's own work:** Ops and Claims had each made a chart's bar a link; one prop does both now. The menu ends Calendar, the Lead Finder, Ops, Finance. With Finance open to everyone, a person with no ticks sees Finance's My claims and nothing else.
  - **Checks:** the joined website suite, whole: 6,355 passed. `scripts/claims.js` in a browser (a phone by touch, a laptop by keyboard, light and dark) passed in the lane.
- 7 Dec 2026, **Card coding's backend, joined** (`ee7cc786`): T3-1 to T3-3 and T3-5's backend half.
  - **Decided in the lane (TBC):** six tables (exports and receipts added); a month can hold several statements; the export is by month, and exported lines lock until Undo; a missing receipt is counted and never blocks, and a refund needs none; working days are Monday to Friday with no holidays; the report answers 404 without its tick.
  - **For Al-khair (M3):** the Xero and MYOB export columns are guesses until a real file is seen.
  - **The join's own work:** migration `0048` sits between claims and Ops, and the schema maps `SCHEMA-0048` to `SCHEMA-0051` were remade. The AI tasks test now also pins Calendar's follow-up row, which the Calendar join had missed (it needs the database, so the commit's fast tests don't run it).
  - **Checks:** Finance's tests with the database (296 passed), Reporting's and Ops' (736 passed after the fixes), and the lane's fast suite (5,971 passed, 45 skipped).
- 7 Dec 2026, **Calendar's bookings and the Assistant's commands, joined** (`8542c342` and `00b2edd0`): the backend of T6-4, T6-6, T6-7 and T6-8. Their screens are being built.
  - **Decided in the lane (TBC):**
    - An Admin sees and changes only their own bookings. A past time is refused, 8 hours is the most, and a clash never blocks.
    - The pre-read starts only while pre-meeting forms are on. The follow-up uses call notes' switch and cap, its Today item stays 7 days, and the deal's Next step field isn't written.
    - A bare hour from 1 to 6 reads as the afternoon, so "6 am" said to Claude can become 6 pm (call notes have the same quirk).
    - By a command, one booking is taken only when the words named it; "my 2 pm" isn't read for a move, so two bookings with one company always ask. "Next Tuesday morning" gives the day and no time.
    - The Assistant's sort books nothing: the card is the only confirm. The prompt version is `assistant-8`.
  - **Not confirmed yet:** no real Microsoft, HubSpot or Claude call was made.
- 7 Dec 2026, **T2-6, the check of Part 2** (the `review-agent`: `flow-trace`, `security-check`, and `user-sim` on a phone, an approver at 1440px, a person with no ticks and a Viewer).
  - **Being fixed in the lane (the step is ticked when they are joined):**
    - Must fix: an approver could approve a claim that its owner changed after the approver opened it. Today and Home said "32 32 claims to approve".
    - Should fix: a pay date before the day the claim was sent was accepted; keyboard focus dropped to the top of the page after each decision; a fixed field kept its red error until the next Send.
    - Small: the client job search gave Ops' jobs with no letters typed; Reporting's Claims report sent its Finance links to a reader who can't open them; Home's card counted the approver's own claims and Today didn't; Back on the Withdraw question closed the whole sheet; the "2 MB" words; the approver's page opened on a Paid claim from weeks ago.
  - **Checked and clean:** money (A$500.00 not flagged, A$500.01 flagged; zero, negative and three decimals refused; GST rounding), every illegal step refused, nobody decides their own claim (admins too, and inside a batch), Melbourne days, who reads a claim and a receipt (a guessed id gets the same 403), the upload's checks (type by first bytes, 2 MB, file names ignored, `nosniff`, PDFs as downloads), the pay run file's formula cells, and the phone flow in a browser.
  - **Found, not fixed (TBC):** the client job search has no rate limit (150 searches in 1.1 seconds all answered); a switched-off person's sent-back claim can't be closed by anyone; Reporting's numbers can lag their links by up to 5 minutes.
  - **Not checked here:** a real phone camera, Safari, a screen reader.
- 7 Dec 2026, **T5-7, the check of Part 5** (the `review-agent`: `flow-trace` on each helper, `security-check`, and `user-sim` with four people at three widths). Every helper is off, so nothing here was live.
  - **Being fixed in the lane (the step is ticked when they are joined):**
    - Must fix: the number check let through sizes written as words, like "threefold", "a third", "2x" and "a couple".
    - Should fix: Today dropped last week's unsent weekly report once this week's was drafted; with the note showing, Reporting's Sales report squeezed its chart to 59px at 1280 by 800; a note written while its switch was off stayed all week; with names off, a meeting's title still went to Claude and a name inside other words was put back wrongly; Friday's job started on Thursday drafted last week; First calls didn't say when HubSpot was too slow to give the late tasks.
    - Small: the first line in call prep needs call scripts on (off by default); the reports' list doesn't say whether AI drafting is on; a Viewer could type a question that costs money; one person could use the whole day's cap; "a week ago" on a report's own question gave today's answer without saying so.
  - **Checked and clean:** another person's weekly report is 404 for a rep, a manager and a Viewer; a Viewer can't edit, send or draft; a draft's answers never reach the team list; a Sales question without its tick gets "not on the list"; the 11th typed question in a minute is refused, for that person only; weeks either side of midnight UTC; notes go to Claude as escaped data; Claude's ids are checked against code's lists; the log held no question words or names.
  - **Found, not fixed (TBC):** one company can be in two reps' first calls; the code counts a meeting within 28 days and the plan says 60 (for Levi).
  - **Not checked here:** a real Claude answer, the emails, dark mode.
- 7 Dec 2026, **Calendar's booking screens, joined** (`f9b58853`): the website of T6-4 to T6-9.
  - **Built:** the booking card with Move and Cancel, unfinished bookings, the brief, "How did it go?", Free times in call prep, a call note's meeting, "Booked here" on Meetings, and the Assistant's card for book, move and cancel.
  - **Decided in the lane (TBC):** the 5-second hold sits inside the card, and Undo ignores presses for 400 ms and held keys. The Assistant's cancel holds 5 seconds with Undo; Calendar's own Cancel asks once, then acts. The Assistant's card is centred on a phone, not a sheet from the bottom. A note's booking is remembered in the browser only. A spoken "cancel" on a cancel card asks which is meant.
  - **For the backend (TBC, with T6-10's review):** `BookingOut` has no `source_ref`; a refused booking answers 503 with no booking id, and no route drops a `failed` booking; `GET /bookings` has no company filter.
  - **Checks:** the joined website suite, whole: 6,583 passed. `scripts/calendar-booking.js` in a browser (82 checks, 1440 by keyboard and 390 by touch) passed in the lane. The first visit is 268.6 kB gzip (0.8 kB more).
  - **Not checked here:** call prep's Free times and the note's meeting card in a browser, real speech, dark mode beyond the booking card, Safari or an iPhone. On a 390 phone the Assistant card's place row scrolls sideways.
- 7 Dec 2026, **Card coding's screens, joined** (`8fd6d478`): T3-4, and the website of T3-5.
  - **Built:** the Card coding page (the month, Load the card statement with the column picking, the list and its filters, Confirm, the questions' two buttons, the account picker, Attach a receipt, Export), its report in Reporting, and Card coding on Today, Home, Ctrl+K and Admin.
  - **Decided in the lane (TBC):** the four card settings sit in Admin's "Finance" group. An address with no month shows the newest month. The Navy button follows the next step (Load, then Confirm, then Export). Export acts at once with Undo; "Undo export" and Delete ask first. "Confirm" with nothing picked takes up to 200 "sure" lines. Ctrl+K's entry shows only for someone who may change things. Home's line is the oldest open month. The report is for the team only, with "Months to close".
  - **Checks:** the joined website suite, whole: 6,695 passed. `scripts/card-coding.js` in a browser passed in the lane (1440 by keyboard, 390 by touch, light and dark). The first visit is 271 kB gzip; the page loads late (61 kB more, only when opened).
  - **Not checked here:** a real or fake backend behind the page, a real bank, Xero or MYOB file, Safari, a real phone.
- 7 Dec 2026, **the Lead Finder's and Ops' tests with the database** (the first whole run stopped before them): 2,903 passed, 116 failed. 115 are the memory model this machine can't load. One was a miss from Calendar's join, fixed: HubSpot's status route now lists Calendar beside Companies and the Lead Finder, and its test said two.
- 7 Dec 2026, **the fixes from the AI helpers' review, joined** (`8506e8ca`): T5-7.
  - **Fixed:** 13 of the review's 14 points, backend and website. Four routes gained a field, each optional: `ai_enabled` on `GET /companies/weekly-reports`, `first_call` on `GET /companies/{key}/facts`, `tasks_note` on Today's first calls, and `can_type` on `GET /dashboards/ask`.
  - **Not fixed:** point 14, count a meeting by the time it was booked. `core.hubspot_meetings` doesn't keep that time yet, so it needs a new synced column (its own step).
  - **Decided in the lane (TBC):** "a few", "many" and "most" still pass the number check. A first name alone reaches Claude as typed. On a screen under 860 px high the short line shows. A Viewer's typed question answers "not on the list". A person may type 50 questions a Melbourne day, counted in memory. First calls' "Run now" may ask Claude once more.
  - **Checks:** on the joined code, the companies, Reporting and AI notes tests the join touched, with the database: 641 passed. Website (Companies, Reporting, the Assistant, Home, shared parts): 3,225 passed. Type check and lint clean.
- 7 Dec 2026, **the fixes from Claims' review, joined** (`ebbeb957`): T2-6.
  - **Fixed:** all 12 points. An approver's Approve, Undo, Paid and Send back now carry the claim's change mark, so a claim someone changed in between is skipped as "changed" and read again. Today says "32 claims to approve" once, and Home reads the same count. A pay date before the day the claim was sent is refused. The same claim sent twice within 10 minutes answers with the first one. The job list needs 2 letters. A reader without the approve tick gets no links or "Click" hints on the Claims report. After a decision the focus lands on the next sensible place.
  - **Routes changed:** the approver's `approve`, `undo-approve` and `pay` take `claims: [{id, updated_at}]`; `send-back` takes `updated_at` and can answer 409 `changed`; `ClaimOut.updated_at` and `ApproverClaimsOut.to_approve` are new; `POST /finance/claims` answers 200 for a repeat.
  - **Decided in the lane (TBC):** with no step picked, the approver's list goes Sent, Approved, Sent back, then the rest. A repeat must match every saved field, so one receipt split across two jobs still makes two claims; a claim with no receipt is never a repeat. Waiting buttons keep the focus.
  - **Found, not fixed (TBC):** a switched-off person's sent-back claim; `/finance/jobs` has no rate limit; the approver's Pay and Send back dialogs have no Back step of their own on a phone; Ops' own job search still lists jobs for an empty word.
  - **Checks:** on the joined code, Finance, Reporting, Today and Ops with the database: 821 passed. Website (Finance, Reporting, the Assistant, Home, Ops, the shell): 3,401 passed. Type check and lint clean.
  - **Not checked here:** the focus fix in a real browser (tests only); `scripts/claims.js` was not run again.
- 7 Dec 2026, **the fixes from Calendar's review, joined** (`d2c7d8da`): T6-10.
  - **The fault:** a morning time picked in the booking card's time box booked 12 hours late (06:30 became 6:30 pm). The box's `HH:MM` is now the exact time. A spoken "at 6" is still 6 pm.
  - **Also fixed:** a follow-up's tasks from someone marked "No HubSpot user" are refused before anything is written (409 `no_hubspot_user`). A send refused because Outlook isn't connected leaves no row, so the same send with new details books the new details. `BookingOut` carries `source_ref`, so a note booked on the phone shows as booked on the laptop. "How did it go?" still comes after a move HubSpot didn't take. A resend looks in Outlook before it posts. The brief says Moved, Held, No-show or Cancelled, never HubSpot's code. A contact we know to be with another company is refused (422 `contact_not_at_company`). An unfinished sign-in is deleted after 10 minutes. On a 390 phone the follow-up's buttons are one row and the place row sits two by two.
  - **Not fixed, a product choice (TBC):** a booking HubSpot can never take stays under "bookings to finish" until its meeting has ended. A fix would let a rep leave a booking out of HubSpot, which is the admin's setting today.
  - **Decided in the lane (TBC):** 00:00 from the time box is midnight. The follow-up card has no "For" teammate box, so someone with no HubSpot user must take the tasks off. Someone with no owner picked yet still sends tasks with no owner, as the Assistant does. A note whose booking isn't finished says "Booking not finished" with "Finish it in Calendar". Someone else's note still shows "Book it", because the list holds only my bookings. A `sending` booking sent again with new details is refused (409 `booking_unfinished`).
  - **Left for later (TBC):** a refused booking answers 503 with no id; `GET /bookings` has no company filter; public holidays; a Teams link; whether Microsoft honours our send key on a repeat.
  - **Checks:** on the joined code, Calendar's tests with the database: 247 passed. Website (Calendar, the Assistant, Companies, the shell): 3,825 passed. The 390 phone check and `scripts/calendar-booking.js` passed in the lane's browser.
  - **Not checked here:** real Outlook, HubSpot or speech; Safari or a real phone.
- 7 Dec 2026, **the fixes from Card coding's review, joined** (`a6a83bde`): T3-6.
  - **The fault:** a card number written with dots, slashes, underscores or spaced dashes (like `4000.1111.2222.3333`), or 20 digits long, was saved, shown and exported whole. Now 13 or more digits with up to three marks between two digits are cut to the last 4, on save, in every export cell and before Claude.
  - **Also fixed:** "The suggestions are in." shows only for a run that finished. "Spend by account" says "2 lines", not "2 claims". A row of "Waiting on you" says its number once. A reader without the Card coding tick gets no link or "Click a bar" on the report or the Overview's card. The focus no longer falls off the page in six places. A delete can't race an export. Claude's question with a link or markup is swapped for code's own. A month that hasn't started is refused (422 `month_not_started`). An unsaved note is kept for the visit. A line Claude couldn't place is asked about once a day. `--27.40` and years like 0026 are left out with a reason. An unseen character before `=` in a CSV cell is cut. Every Card coding card has its target line.
  - **Not fixed:** with an Undo toast on screen, Tab goes row, toast, Undo, and back to the row (Shift+Tab leaves). It is the toast library's own behaviour, on every page with a toast, and older than this plan. A fix for every page touches the focus traps of the dialogs and the bottom sheet, so it is its own step (**TBC**). Card coding's own Undo no longer pulls the focus away.
  - **Decided in the lane (TBC):** a real day like 03/11/2026 is kept, and a long reference number is cut too. A row's date must be from 2000 on and within 24 months of the statement's month. A question over 240 characters, or naming a site not in the line's words, is swapped. A note's draft is kept for the visit, not through a refresh. A failed suggestion run has no toast; the row says why.
  - **Checks:** in the lane, Finance and Reporting with the database: 747 passed; the website's Finance, Reporting and Today tests: 1,048 passed; `scripts/card-coding.js` in a browser: 162 checks passed. On the joined code: type check, lint and mypy clean; the whole suites are in the next entry.
  - **Not checked here:** a real Claude, a real bank file, a real Xero or MYOB import; the toast on Claims, Ops and Calendar by keyboard.
- 7 Dec 2026, **the last checks before `master`** (on `a6a83bde`, the code that `master` takes; the `merge-check` skill):
  - **The plan:** all 39 steps of Parts 1 to 6 are ticked with a date and a commit. Part 7 isn't built. Each part had its own independent review (T1-5, T2-6, T3-6, T4-5, T5-7, T6-10), and their fixes are joined.
  - **`master` had moved:** two commits landed on `master` on 7 Dec (the Start page's industries as chips, `6876c45e` and `ff5727e1`). They are merged into the build (`5985a171`) with no clash, so `master` moves forward without a rewrite.
  - **Backend, whole, with a fresh test database:** 9,030 passed, 136 failed, 91 skipped (1 h 16 min). All 136 are this machine's: the memory model that can't download here and the companies file kept off GitHub (115 in the Lead Finder, the same 115 as `master`'s own code here; 20 in the core; 1 in e2e). The three gate tests passed with `RUN_GATES=1`. Ruff, the format check and mypy are clean (965 files).
  - **Website, whole:** 6,773 passed in 387 files. Type check and lint clean. `npx tsc -b && npx vite build` builds. The first visit is 272 kB gzip of JavaScript and 29 kB of CSS.
  - **The joins:** one migration chain (`0046` to `0051_v35_calendar`), `alembic check` finds nothing to add, `SCHEMA-0051.md` matches the database, and the contract files match a fresh run. No new package: the lock files are unchanged. No key or secret in the diff; `.env.example` gained four empty Calendar names.
  - **Notes, none of them a blocker:** the schema map warns that `core.hubspot_contacts` has no description (older than this plan). The toast's Tab loop (T3-6). The points marked TBC in each part's Log entry.
  - **Not checked here (the laptop's half of M1):** `npm ci` and `npm run build`; the 136 tests that need the memory model or the companies file; the paid checks (about US$10 at most, on Al-khair's word); anything against real Outlook, HubSpot, Claude, a bank file, Xero or MYOB; Safari and a real phone.
- 7 Dec 2026 (8 Dec in Melbourne), **`master` takes PLAN-V35, on Al-khair's word** ("after implementing merge to the main branch and then push to the github"): `master` moves forward to the build and is pushed. A push to `master` deploys.
  - **M1:** the cloud's half is done (the entry above). The laptop's half is open.
  - **M2:** the push is the deploy. Open at the laptop: the deploy is active, migrations `0047` to `0051` ran, and Finance, Ops, Calendar, Reporting, Today and Admin → People open. Nothing new is switched on by the deploy: the seven new ticks start unticked, the AI helpers and their schedules start off, and Calendar stays off until its four keys are set.
  - **M3:** open, each switch on Al-khair's word.
  - **M4:** `engine/DESIGN.md`, `engine/AGENTS.md`, the root `AGENTS.md`, `PROJECTS.md` and the run book are done. The AI Brain's note waits for the laptop.
  - **S1** is open, and so is a look at each screen marked "waiting for a look".
