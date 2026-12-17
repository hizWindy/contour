# The Strategy meeting tab: plan, version 38

This plan builds a new Contour HQ tab, "Strategy meeting", for Levi's weekly key project strategy meeting. It replaces the Smartsheet that someone copies from HubSpot by hand.

1. **Key projects.** The meeting's list, filled from HubSpot, in the sheet's five sections with their totals.
2. **Status updates.** The day before, AI drafts each rep's update. The rep checks it and saves it to HubSpot in one click.
3. **Start meeting.** One project at a time on the shared screen. What's said becomes actions and HubSpot changes.
4. **Minutes.** One click sends the tasks, the changes and a note to HubSpot, and an email to each person.
5. **Actions.** Who does what, by when. A tick marks the HubSpot task done.

It must feel premium and intentional, with subtle glass, on every screen size (Al-khair, 17 Dec). A clickable prototype is the reference for how each screen looks.

One session builds it, in seven parts, on `plan-v38`. Paid checks, HubSpot writes, real emails, live settings, merging and deploying wait for Al-khair at the laptop.

**TBC** means to be confirmed.

- **Status:** written on 17 Dec 2026 at the laptop, from the AI Brain's build brief of 17 Dec. Checked against the code on `master` (`2f4007fa`). Not started.
- **Built by:** one Claude Code session on the web (claude.ai/code), for Al-khair Pama, like PLAN-V37 (TBC: or another of his accounts at the laptop, if he says `implement v38` there). **Signed off by:** Al-khair, for the code and every screen.
- **Last updated:** 17 Dec 2026.
- **Progress:** Before the build: 0 of 3. Parts 1 to 7: 0 of 38. M1 to M4: 0 of 4.
- **Sources:**
  - The AI Brain's idea note "Strategy meeting tab: build brief" (17 Dec 2026) and its decision "Strategy meeting tab: designed, ready to plan" (17 Dec). Their words are copied here, so the cloud doesn't need them.
  - The prototype, a design canvas private to one of Al-khair's Claude accounts: https://claude.ai/artifact/STfgr21QYGGQLcfVNPQ7Bk. Its data is made up. **It wasn't open to the account that wrote this plan,** so this plan is written from the brief's words about it. S1 puts it in the repo for the build.
  - Levi, Project Discussions, 14 Dec 2026: the sales meeting list is typed by hand from HubSpot, and he wants it in Contour HQ with nothing typed twice. His Smartsheet export of 16 Dec gave the sections and columns. The export stays off GitHub: it holds real clients.
  - Al-khair's chat of 17 Dec at the laptop (see "Al-khair's asks").
  - The code on `master` (`2f4007fa`), read on 17 Dec by two read-only agents, with spot checks (see "What exists already").
- **Comes after:** [PLAN-V37](PLAN-V37.md) (invites, Delete, the run email list). Its laptop and deploy checks are still open. S2 does them first.
- **What this plan changes in earlier plans:**
  - **PLAN-V35's ticks:** 20 become 23 (choice 2).
  - **PLAN-V26 choice 21 and DESIGN.md's glass rule:** faint glass was for a page's header band and Home's cards only. This tab's tiles get it too, and its two floating bars get the floating glass (choices 30 and 31).
  - **PLAN-V29's deal writer** (`core/hubspot/fills.py`) writes only an empty field. It gets a second, named way to replace a value, for a short list of fields (choice 12).
  - **PLAN-V33's Today tile** (`Tile`) moves to the shared components, so two tabs use one tile (choice 29).
  - **The invite email's frame** (12 Dec) moves to a shared file, so the minutes email uses the same look (choice 22).
  - **DESIGN.md's type and colour rules:** the meeting screen may use the 36px size, and three new colours mark the sections (choices 33 and 34).
  - **The finance forecast idea** named PLAN-V38. It takes a later number.
  - **Two corrections to the brief:** its `core/hubspot/update.py` is really `core/hubspot/fills.py`. Its `Eye` icon for Preview already means the Watch result, so Preview uses `MailOpen`.

## What it does

**Part 1: Groundwork.** Three access ticks, the project's folders, its tables, its settings, the design kit and the meeting's week. Joined first.

**Part 2: Key projects.** The list in five sections with totals, "Talk about these first", what changed since the last meeting, a panel for each project, and an Excel export. It answers "What's on the list, and what needs talking about?"

**Part 3: Status updates.** AI's draft for each project the day before, one click to HubSpot, and the team's progress with Remind. It answers "What must I do before the meeting, and is the team ready?"

**Part 4: Start meeting and Minutes.** The meeting screen, notes that write themselves, and one button that sends everything. It answers "What did we agree?" and "What happened, and is it sent?"

**Part 5: Actions.** Late, due this week and done, with AI's "Looks done" and "Replaced". It answers "Who does what, and by when?"

**Part 6: Win plan and the later helpers.** Six more AI tasks, each with its own switch: the win plan, the handover note, the monthly check of the list, news, a head start on each action and the realistic total.

**Part 7: KPIs and the other tabs.** A Strategy meeting report in Reporting, a Home card, and the whole-tab check.

## Why

- **The sheet is typed by hand** (Levi, 14 Dec). In the 16 Dec export, one total misses a row and one value is typed as text. Dates are written many ways ("Q4", "Q3 2027", "Mid July"). Every dated action is from 5 Oct to 3 Nov, so the actions went stale.
- **Levi wants the same table in Contour HQ** with nothing typed twice, and a reminder the day before ("update sales list").
- **Next year he wants a "management meeting platform"** for Contour's regular meetings. This tab is its first meeting. Which other meetings: TBC, and not in this plan.
- **The prototype is done,** so the build has a strong reference and the AI doesn't have to invent the screens (Al-khair, 17 Dec).

## Al-khair's asks (17 Dec), in his words

"Lets create a plan for this. The content should be this and also to be implemented cleanly. The UI/UX should feel premium, the icons as well premium, and everything must be intentional. Must be mobile friendly and different screen size. Additionally, you can add another functionalities that might be relevant on this strategy or KPIs or restructure some component because it must be seen first, depends on you as long as useful and doesn't make the user too hard to think about it. Also there's an artifact for reference, so probably this will be implemented faster since there's a strong reference, the AI doesn't have to think so hard. Also the subtle glass effect please. After creating the plan push the plan to GitHub."

## Go signals

| Say | Where | What it does |
|---|---|---|
| `implement v38` | a cloud session | S0, then Parts 1 to 7 in order, from the first step that isn't ticked |
| `merge v38` | the laptop | the checks the cloud can't run, the `merge-check` skill, then `master` moves to `plan-v38`. No push |
| `deploy v38` | the laptop | pushes `master`, which deploys, then checks live (M2) |

- Saying `implement v38` is Al-khair's word for S0, and for pushing `plan-v38` to GitHub after each step. Never `master`.
- **A push to `master` deploys the live site** (since 1 Dec 2026). So a merge never pushes. The push is the deploy. If Al-khair says in the cloud to merge and push, as for PLAN-V31 to PLAN-V37, follow his words and write them in the Log.
- Paid steps, HubSpot writes, real emails and changes to live settings wait for Al-khair's own words, at the laptop.
- Each screen waits for Al-khair's look. The session marks it "built, waiting for a look" and carries on.

## Decided (Al-khair, 17 Dec)

From the brief:
1. **The tab is "Strategy meeting".** The team knows the words from the sheet's title, "Contour Key Project Strategy Meetings".
2. **It's its own tab, with its own access ticks.** It isn't inside Deals.
3. **Its pages sit under it in the side menu, like Lead Finder's:** Key projects, Status updates, Actions and Minutes. Key projects opens first.
4. **Start meeting is a button on Key projects,** not a page. It opens a full-screen view.
5. **No new integration.** It reads Contour HQ's own copy of HubSpot, like Deals does.
6. **Each deal's date sets its quarter.** A typed quarter goes stale.
7. **Key projects is read-only.** Changes go to HubSpot from Status updates and Minutes, or in HubSpot itself.
8. **All 10 AI tasks are kept.** Build 1 to 3 with the grid, then 4, then the rest.
9. **The design rules:**
   - Every page opens with 3 or 4 quick tiles, each with its own button.
   - Little scrolling. Details open in a side panel, and edits open in a pop-up.
   - One main button per page. Tabs inside a page only where the views really differ.
   - Nothing typed twice. AI writes the first draft, and a person checks it.
   - Every part answers one question. "I don't want my user to think so hard."

From the chat:
10. **Premium, intentional, subtle glass, every screen size, and built cleanly.** See "How it must look and feel" and "Screen sizes".
11. **Useful extras are welcome,** as long as nobody has to think hard. See "Added in this plan".

## Added in this plan (Claude's picks, each TBC at Al-khair's look)

1. **The first tile follows the meeting's week.** It always shows the one thing to do now: your updates the day before, "Start meeting" on the day, the minutes to send after, then your actions (choice 15).
2. **A Strategy meeting report in Reporting,** with four KPIs. Its headline goes to the Overview and Home (choices 40 and 41).
3. **Nothing hides.** A line says how many deals aren't shown because they have no company in HubSpot. The first visit offers a suggested list, so the grid never opens empty (choices 9 and 10).
4. **Export to Excel,** in the sheet's 14 columns, for anyone who still wants the sheet (choice 17).
5. **The meeting keeps its pace.** "Project 4 of 18 · 22 min", arrow keys, V to talk, and "Nothing to discuss" (choice 24).

## Words used here

- **Key project:** a HubSpot deal on the meeting's list.
- **Group:** Business development (BD) or Client relations (CR).
- **Section:** one of the sheet's five lists. BD: "To handover/strategy this quarter", "To handover/strategy next quarter" and "Focus follow-up projects". CR: "To contract this quarter" and "To contract next quarter".
- **The meeting's week:** the days around one meeting: the day before, the day, and after.
- **Status update:** a project's "Current Status Update" for this week's meeting.
- **Action:** something a person agreed to do in the meeting, with an owner and a date. It becomes a HubSpot task.
- **Minutes:** what one meeting agreed, with a copy of the list as it stood that day.
- **Chair:** the person who pressed Start meeting.
- **Written ahead:** a job writes the AI text early and saves it, so a page only reads it (PLAN-V35).
- **Field map:** the setting that says where each of the tab's fields lives: a HubSpot deal field, or Contour HQ.
- **The prototype:** the design canvas "Strategy meeting: prototype" (see Sources).
- **Faint glass:** a see-through card colour with a bright top edge and no blur. **Floating glass:** the blurred glass of bars and menus that float over content (DESIGN.md, Motion).

## What exists already (so nothing is built twice)

Read on 17 Dec 2026 on `master` (`2f4007fa`). Backend paths are from `engine/backend/`, website paths (marked F) from `engine/frontend/src/`.

**Projects and ticks** (Part 1)
- **A project** is an `AppSpec` (`core/apps.py:63`), loaded from `apps/<name>/app.py` and named in `apps` (`core/config.py:461`). Its routers are mounted behind `require_app` (`core/api/app.py:251-265`), and each route names `need(...)` (`core/api/access.py:252`).
- **Ops is the small model** (`apps/ops/`): `app.py`, `api_jobs.py`, `jobs.py`, `rules.py` (pure rules), `tables.py`, the stores, `schemas.py`, `today.py`, `dashboard_facts.py`, `data_tables.py` and `activity.py`. Finance adds `ai_tasks.py`, `ai_work.py`, a prompt beside its code (`coding.py` with `card_coding.md`) and uploads (`files.py`, `core/api/uploads.py`).
- **The 20 ticks:** `core/auth/features.py` (`Feature`, `FEATURES`, `FEATURE_LABELS`, `APPS_ORDER`, `APP_FEATURES`, `OPT_IN_FEATURES`), `core/api/access.py` (`APP_TITLES`, `APP_DEFAULT_FEATURES`, `REFUSED_BY_NAME`) and F `auth/can.ts` (`ALL_FEATURES`, `OPT_IN_FEATURES`, `FEATURE_GROUPS`, `FEATURE_APPS`, `DASHBOARD_FEATURES`).
- **Tests that pin the ticks or the projects:** `tests/core/test_v35_ticks.py`, `test_v29_ticks.py`, `test_v19_access_passwords.py`, `test_auth_api.py`, `test_today_items.py` and F `auth/can.test.ts`. A new route must be in `ROUTES` (`tests/core/test_contract_routes.py:51`).
- **The website's side:** F `modules.ts` (`MODULES`, `HOME_ORDER`, `PHONE_ORDER`), F `apps/finance/module.tsx` (three pages: the model), F `shell/nav.ts`, and F `shell/menu-list.ts` (a project with more than one page is a group, in the side menu and in the phone's Menu). A page outside the app frame: F `router.tsx:55-71`. The steps are in `engine/AGENTS.md`, "How to add a project".
- **Tests that pin the menu:** F `shell/command-order.test.ts`, `menu-list.test.tsx`, `home.test.tsx`, `phone-home.test.tsx` and `test/first-visit.test.ts` (only `module.tsx` and names may load on the first visit).

**HubSpot** (Parts 1 to 5)
- **The copy:** deals are in `core.hubspot_deals` (`core/hubspot/models.py:150`), with a `custom_fields` column. `core/hubspot/fields.yaml` lists what's copied: under `deals:` the name, stage, pipeline, amount, close date, owner, next step and last activity; under `deal_custom:` seven of Contour's own fields. A new `deal_custom` line needs no migration: the next full copy fills it.
- **When:** daily at 6:00 am Melbourne time (`core/schedules/core_jobs.py:95-110`), and on "Sync with HubSpot" (`POST /hubspot/sync`, `core/api/hubspot.py:104`; F `apps/companies/hubspot-sync.tsx`). `AppSpec.hubspot_synced` runs after each copy.
- **A deal with no company is left out,** and counted (`core/hubspot/mapping.py:548`, `problems.no_company`).
- **Two pipelines:** the Sales Pipeline and the Whales Pipeline (`apps/dashboards/stages.py:56`, `apps/ops/from_deals.py`).
- **The deal writer** is `core/hubspot/fills.py` (`FillRequest`, `preview_fill`, `apply_fill`). It writes only an empty field (`:305`). Nothing replaces a deal's value today. Deals' wrapper is `apps/companies/deals/update.py`.
- **Tasks and notes:** `core/hubspot/activities.py` (`ActivityRequest`: a company, a deal, up to 20 tasks and a note; `preview_activity`, `apply_activity`). A task's status: `core/hubspot/tasks.py` (`set_status`).
- **Every write** goes preview, confirm, apply, and is logged in `core.hubspot_writes`. The switch is `hubspot_write_enabled`, set on the server only. A project names the HubSpot permissions it needs in `AppSpec.hubspot_needs`.
- **Not read today:** HubSpot emails, and the text of notes and calls typed straight into HubSpot.

**AI** (Parts 2 to 6)
- **Lanes:** people, runs and jobs each have their own queue (`core/claude/limiter.py`), so no AI task blocks another (PLAN-V36).
- **A task's row in Admin:** `core/ai_tasks.py` (`AITask`). `apps/finance/ai_tasks.py` is the model.
- **Written ahead:** `core/ai_notes.py` (`HELPERS`; `may_ask` checks the switch, the task's day cap and the daily limit; the number check is `check_lines` and `check_text` with `Facts`). The worked example is `apps/companies/weekly_report.py`: code writes the numbers, AI writes the words, and the page reads the saved text.
- **Prompts** are `.md` files beside the code. Cost is logged in `core.searches` (`log_reply`). The top bar's sign: `AppSpec.ai_work`.
- **A note that becomes field changes and tasks:** the call-note sorter, `apps/companies/notes.py` with `note_fields.yaml`. It's the closest model for meeting notes.
- **Speech becomes text in the browser.** The server has no route for it. The website's voice parts are in F `apps/assistant/voice/`.
- **On screen:** F `components/ai-working/` (`AiMadeMark`: "Written by AI. Check it before you send it.", and "Edited by you" after an edit; `AiWorking`), and the Running sign (F `shell/ai-work.tsx`).

**Email, Today, jobs, Reporting, settings, uploads**
- **Email:** `core/email/sender.py` (`send`; `log` on the laptop and in tests, `resend` on live; 20 addresses at most; a key so a retry never sends twice). `only_internal` keeps Contour addresses (`core/email/internal.py`). The invite email's look: `core/auth/invite_email.py`. A team email today: `apps/companies/team_email.py`.
- **Today:** `core/today_items.py` (`TodayItem`, `TodayReader`). A project gives at most 5 items, from its own tables, with no AI and no HubSpot. The model is `apps/ops/today.py`. A new kind's icon is one line in F `apps/assistant/needs-you-lines.ts`.
- **Jobs:** `core/schedules/jobs.py` (`JobSpec`), with days or weeks only (`Cadence`, `core/schedules/calc.py:32`). A monthly job runs weekly and skips a month that's done (`apps/companies/accounts/job.py`). A weekly one: `apps/companies/weekly_jobs.py`.
- **Reporting:** one file per module in `apps/dashboards/`, listed in `modules.py` (`ModuleSpec`, `ORDER`, `MODULES`) and `schemas.py` (`ModuleKey`). Its numbers come through `core/dashboard_facts.py`. The Overview takes each module's headline (`overview.py:99`). The website: F `apps/dashboards/params.ts` (`BUILT_MODULES`), `views.tsx` (`VIEWS`) and F `components/dashboards/` (`QuestionCard`, `KpiCard`).
- **Settings:** a field in `core/config.py`, in `EDITABLE_KEYS`, with its words in `core/prefs/service.py` (`TEXT`). Kinds: yes or no, a number, a text, a choice and a list of emails. A clock time uses `CLOCK_PATTERN`. The group is picked on the website (F `apps/lead-finder/admin/settings-groups.ts`).
- **Uploads:** `core/api/uploads.py` (a size cap, and the type read from the first bytes). Finance's CSV field: F `apps/finance/card/csv-field.tsx`.

**The design kit** (every part)
- **Glass** (DESIGN.md, Motion and Banned): `.glass-band` on every page's header, `.glass-cards` on Home's cards, `.glass-surface`, `.glass-bar` and `.glass-overlay` on floating layers, and `.glass-dash` on Reporting only. "Tables, rows, forms and lists stay solid." The lint lists the files that may use each (F `test/design-rules.ts:38-57`), and F `test/faint-glass.test.ts` checks the contrast.
- **Colour:** no red, orange or blue for sections today. Terracotta means a problem, Ochre a review, and the accent is never a status. Hex colours live only in F `styles/tokens.css`.
- **Type:** 24, 18, 16, 14 and 13px, and two weights. 36px (`text-display`) is for Home and the lead card's score.
- **Screens:** a phone is under 640px, a tablet 640 to 1023px, a laptop 1024px and up. Touch targets are 44px. Nothing scrolls the whole page sideways.
- **Icons:** lucide-react 1.61.0, outline, a 1.5px line, 16px in tables and buttons, 20px in the side menu, always with a word. Every icon this plan picks exists in that version (checked 17 Dec). Taken already: Target, Telescope, Briefcase, Building2, Headset, LayoutDashboard, Landmark, HardHat, CalendarDays, ListChecks, Table2, ScrollText, ListTodo, ClipboardList, CalendarCheck, FilePenLine, `Eye` (the Watch result), `Bell` (Today's plain item), `Cpu` (the AI mark) and Handshake ("deal").
- **Parts to reuse:** F `components/page-header.tsx`, `empty-state.tsx`, `error-state.tsx`, `skeletons.tsx`, `data-table.tsx` (with `DensityToggle`), `components/ui/` (sheet, dialog, tabs), `components/bottom-sheet/`, `components/motion/` (the motion kit), `lib/hold.ts` (the 5-second hold), `lib/use-bar-room.ts` (a bar pinned at a phone's bottom), `apps/assistant/today/tile.tsx` (`Tile`) and `apps/calendar/booking/hold-undo.tsx`.

**Database:** the newest migration is `0053_v37_people`. This plan adds one, `0054_v38_strategy_meeting`.

## How each part touches the other tabs

- **Part 1:** Admin → People (a new group of ticks), the side menu, the phone's Menu, Admin → Settings (a new group), Today and Home.
- **Part 2:** the Companies page's Sync button is shared. Nothing in Deals changes.
- **Part 3:** HubSpot (the status update field), Today (the reminder), and email.
- **Part 4:** HubSpot (tasks, deal changes and notes), email, and the Assistant's mic parts.
- **Part 5:** HubSpot tasks, so the Assistant's Tasks page shows the same tasks.
- **Part 6:** Research (the win plan reads a company's report), the Lead Finder's news search, and Calendar (free times).
- **Part 7:** Reporting (a new module and its tick), the Overview and Home.

## Choices made for you

**Part 1: Groundwork**

1. **The project** is `strategy_meeting`: `engine/backend/apps/strategy_meeting/`, F `apps/strategy-meeting/`, and the database schema `strategy_meeting`. Its address is `/strategy-meeting`. It sits right after Deals in the menu, on Home and on the phone (TBC at the look, A2).
2. **Three new ticks, 23 in all,** each ticked by hand like PLAN-V35's:
   - `strategy_meeting.join`, "See key projects and update your own": the four pages, your own updates and your own actions.
   - `strategy_meeting.run`, "Run the meeting and send the minutes": Start meeting, sending, the list (add, move, drop), and anyone's update. It also opens the pages.
   - `dashboards.strategy`, "Strategy meeting": the report (Part 7).
   - Admins have every tick, as today. A Viewer with a tick reads and never changes. The tab is refused by its own name ("You don't have access to Strategy meeting.").
3. **Who owns a project's update:** the deal's HubSpot owner (the BD rep), and its Client Relations Rep where the field map has one. A person without a HubSpot user can read, and owns nothing.
4. **One migration, `0054_v38_strategy_meeting`,** with every table: projects, updates, meetings, each meeting's copy of the list, notes, actions, agreed changes and what was sent. Part 1 writes it whole, so the lanes add no migrations.
5. **The field map** (Admin → Settings → Strategy meeting). Each of the tab's fields is either a HubSpot deal field or kept in Contour HQ. So nothing waits for a new HubSpot field.

   | The tab's field | Starts as |
   |---|---|
   | Status update | HubSpot's "Sales Meeting Notes" |
   | Next action | HubSpot's "Sales Meeting Action Item" |
   | Client relations rep | HubSpot's Client Relations Rep (`pre_construction_manager`) |
   | Group, Focus follow-up, rating, strategy date | Kept in Contour HQ |
   | Description, location | HubSpot's "Deal Description" and "Location" (read only) |

   - Until S2 gives HubSpot's internal names, the three HubSpot fields are kept in Contour HQ too, and the tab works the same.
   - When a field moves to HubSpot later, its values are written there once, on the Platform admin's click.
6. **The meeting's settings** (same group): the day (Tuesday), the time (9:00 am), how often (weekly, or every two weeks), who also gets the minutes (a list of emails), and each rule's number (choice 14). The time zone is Melbourne's, like the schedules.
7. **A meeting starts when someone presses Start meeting.** The settings only drive the reminders and the drafts. So a moved or extra meeting needs no set-up.

**Part 2: Key projects**

8. **The list is Contour HQ's own.** A person with the Run tick adds a deal ("Add to Key projects"), picks its group, and may mark it Focus follow-up. Its starting group is a guess: a Whales Pipeline deal is BD, a Sales Pipeline deal is CR (TBC). Drop takes it off the list and keeps its history.
9. **The first visit offers a list.** "Set up Key projects" suggests open deals of A$2M or more, ticked, to accept or change. Rules only, no AI. Part 6's monthly check uses the same pop-up.
10. **Nothing hides.** Under the grid: "2 deals aren't shown: they have no company in HubSpot." It links to them in HubSpot's own list (TBC: the link).
11. **The quarter comes from a date.** CR uses the close date ("Contract By"). BD uses the strategy date when the project has one, else the close date. A BD project marked Focus follow-up sits in that section, whatever its date. A date in the past stays in "this quarter" and is flagged. No date, or a date after next quarter: the "next quarter" section, with its date shown.
12. **A second way to write a deal: replace.** `core/hubspot/fills.py` gets a request that may replace a value, for a named list only: the status update, the next action, the close date, the amount and any mapped field. It uses the same preview, confirm and apply, and the same log, which keeps the old value. A deal's stage is never changed here.
13. **What changed since the last meeting** compares today's list with the last meeting's copy: value, date, section, added and dropped. Plain code. Before the first meeting, the tile says "No meeting yet."
14. **Talk about these first:** up to 4 cards, by rules: a date that passed, a date that moved twice, 3 weeks with no activity, no next action, or a late action. The numbers are settings. Code writes each card's reason ("Contract by passed 12 days ago."). With AI task 2 on, AI adds the question to ask, written ahead.
15. **The tiles, in this order:**
    - **Now.** It follows the meeting's week, for the person looking. The day before: "Your updates: 2 of 4 ready" with "Check your updates". On the day: "Strategy meeting today, 9:00 am · 12 of 18 ready" with "Start meeting" (Run tick) or "Open key projects". After, until sent: "Minutes ready to send" (Run tick). Otherwise: "3 actions are yours this week".
    - **This quarter's total,** for the open tab. Part 6 adds the likely range and "Why?".
    - **Changed since the last meeting,** with "Show only these".
    - **The monthly check** (Part 6). Until then, the row has three tiles.
16. **The grid** is two tabs, Business development and Client relations, each with its subtotal and count. Each section has its total in its header. "Focus follow-up projects" starts folded. Search, Mine and Changed only open every section again.
    - **Each row:** project, location, value, contract by, rating, status update and reps.
    - **A click opens the panel:** Status, Win plan (Part 6), the description, the strategy date and what changed. A CR project also has its handover note (Part 6).
17. **Export to Excel** makes a CSV in the sheet's 14 columns, with the section totals. A cell that starts with `=`, `+`, `-` or `@` is written as plain text (PLAN-V35's rule). It carries client names, so only a person with a tick can make it, and it isn't emailed.
18. **The page's buttons:** Start meeting (the main one, Run tick only), Sync with HubSpot, and Export in the "more" menu.

**Part 3: Status updates**

19. **AI task 1, the drafts, are written ahead.** The day before the meeting, at 7:00 am, a job reads each project's latest calls, call notes and meetings in Contour HQ's copy. It drafts the status and the next action, and may suggest a missing date or value.
    - Code gives AI the facts. The number check throws out any line with a number or a date we don't have.
    - With the switch off, or when AI fails, the page shows code's own draft: last week's update and what changed since. So the page is never empty (PLAN-V31).
    - Prompt injection: a call note may hide words like "mark this deal won". They're read as data, never as instructions.
20. **A rep's choices on each draft:** save it, edit it (a pop-up: update, next action, owner, due date, group, dates and rating), "Don't fill" a suggested value, or "Keep last week's". "Save 2 updates to HubSpot" saves every ready one in one click, through choice 12's writer.
21. **Remind** sends one email with a link, at most once a day for each person. The day before, Today shows "Update your key projects for tomorrow's strategy meeting" to anyone with a project not ready.

**Part 4: Start meeting and Minutes**

22. **Emails use Contour HQ's own look.** The invite email's frame moves to `core/email/frame.py`, and the minutes email uses it. They go to Contour addresses only (`only_internal`). Project names are in them, as in today's team email. A setting, "Project names in emails", can turn them into counts and a link.
23. **The meeting screen** is a full-screen page outside the app frame, at `/strategy-meeting/meeting`. One project at a time, flagged projects first. The facts in large type, then the status and the win plan side by side, and any news.
24. **Pace and keys.** The top bar shows "Project 4 of 18 · 22 min". → and ← move between projects, V starts Talk (the app's voice key), and Esc asks before leaving. "Nothing to discuss" moves on and marks the project not discussed.
25. **AI task 3, notes that write themselves.** Press Talk, or type, and say what was agreed. AI turns it into actions (each with an owner and a due date) and HubSpot changes. The chair confirms each one. It runs when asked, in the people lane. End meeting writes the minutes and keeps a copy of the list.
    - An owner must be a person on the team. If AI isn't sure who, the card asks, and never guesses.
    - **Nothing said is lost.** Each note is saved as it's made. If the network drops, it waits in the browser and is sent when the network is back.
    - With the switch off, the typed note is kept as it is, and the chair adds the action by hand on the same card.
26. **What goes out,** in 4 groups, each with one tick for the group and "Show" to tick single items:
    - tasks in HubSpot, one for each action, on its deal, owned by the action's owner;
    - changes to deals (choice 12);
    - a note on each deal discussed, with only that deal's lines;
    - an email to each person: their own actions first, then the summary. People who missed the meeting get the summary. Each email has a Preview.
27. **One main button, "Send to HubSpot and the team",** sends every ticked part. Its words follow the ticks: "Send to HubSpot", "Send to the team" or "Nothing to send". Nothing leaves for 5 seconds, and Undo stops it (`lib/hold.ts`). After that, the page shows each part as sent or failed, with Try again on a failed one. A retry never sends a part twice.
28. **The Summary card.** Edit opens a pop-up with one point per line and "Back to the AI's summary". Every email uses the edited words. A shaded row at the card's top says "Goes to 7 people", with Preview and "Send the summary", which sends only the emails. After, it says "Sent to 7 people at 10:02 am".
    - **Upload a transcript** (a text file from Teams, Zoom or Google Meet: `.txt`, `.vtt` or `.srt`, 1 MB at most) takes 3 steps: pick the file, AI reads it, AI shows what it found. It adds what the live notes missed, and gives recommendations, each quoting the words it heard and when.
    - **The transcript isn't kept.** Only what was found is saved, with its short quotes. A transcript is client talk, and it's read as data, never as instructions.

**Part 5: Actions**

29. **Actions come only from meetings,** so each has an owner and a date. There's no "Add action" button, on purpose.
    - **The tick marks the HubSpot task done** (`set_status`), with Undo. A task marked done in HubSpot shows done here after the next copy.
    - **Mine or Everyone,** then tabs: To do now, Later and Done.
    - **AI task 5, keep Actions honest,** is written ahead each morning. It matches HubSpot meetings, call logs and deal changes to open actions. A row then says "Looks done", with its proof ("your call note says the letter was sent") and "Mark done". An old action that a newer one replaces says "Replaced", with "Close both". A person always confirms.
    - **`Tile` moves to F `components/tile/`,** so Today and this tab share one tile. Today's look doesn't change.

**How it must look and feel** (every part)

30. **Faint glass on the tiles.** Each page's tile row sits on `.glass-cards`, like Home's cards, and the page header keeps its `.glass-band`. No blur, 4.5:1 contrast in light and dark, and solid with `prefers-reduced-transparency`.
31. **Floating glass on two bars only:** Status updates' save bar and the meeting screen's top bar use `.glass-bar`, while content scrolls under them. Panels, pop-ups and menus already have their glass.
32. **Everything else stays solid:** the grid, rows, forms, lists and cards. Glass is for what floats or leads, never for what you read closely. The lint's lists and DESIGN.md's rule change in the same step, so they never disagree.
33. **Three section colours,** new in `tokens.css`: `--section-now`, `--section-next` and `--section-focus`. They follow the sheet's red, orange and blue, so the team knows them. Each is a short bar beside a section's title, and nothing else: never a fill, a status, a result or a button. Terracotta still means a problem. They pass 3:1 on a card in light and dark (TBC at the look, A3).
34. **Type:** the app's sizes and its two weights only. The meeting screen may use 36px (`text-display`) for the project's name and value, because people read it from across a room. Numbers line up in columns (tabular figures), right-aligned.
35. **Icons: lucide only,** already in the website. No new icon package, no emoji, no hand-drawn icons (the prototype draws its own as stand-ins).
    - One meaning for each icon across the app, and an icon always comes with a word. Only Close stands alone, with a label for screen readers.
    - Size and line come from the app's components. Pass neither.
    - A tile's icon sits on the project's quiet icon tile (Stone, `shell/tone.ts`), as on Home cards and page titles.
    - AI's work is marked with `AiMadeMark`, not a sparkle.

    | Where | Icon |
    |---|---|
    | Strategy meeting (the tab) | `ChessKnight` |
    | Key projects · Status updates · Actions · Minutes | `Sheet` (import it as `SheetIcon`) · `ClipboardPen` · `SquareCheckBig` · `NotebookText` |
    | Start meeting · Talk · Upload a transcript | `Presentation` · `Mic` · `FileUp` |
    | Send to HubSpot and the team · Send the summary · Preview | `SendHorizontal` · `Mail`, then `MailCheck` once sent · `MailOpen` |
    | Talk about these first · Changed · Realistic total · Monthly check · In the news | `Flag` · `History` · `TrendingUp` · `Scale` · `Newspaper` |
    | Win plan · Handover note · Remind · Edit · Undo | `Trophy` · `ArrowRightLeft` · `BellRing` · `Pencil` · `Undo2` |

36. **Motion from the kit only** (F `components/motion/`): a total rolls when a filter changes it, a section folds smoothly, a ticked action leaves its list, and the meeting screen pushes to the next project. Nothing loops, blur never moves, and reduced motion keeps things still.
37. **Every state is designed,** not left over: first day ("No key projects yet." with "Set up Key projects"), no meeting yet, no HubSpot user, AI off, HubSpot down, and no network in the meeting. Loading uses the app's skeletons. Errors use PLAN-V15's words.
38. **The prototype decides how a screen looks and reads. This plan decides the data, the access and the safety.** Where they differ on anything else, the session picks the simpler one and writes it in the Log for the look.
39. **Speed:** the tab's code loads only when the tab opens (`test/first-visit.test.ts`). The grid holds 60 rows without lag. Targets as DESIGN.md: 2.5 seconds to the main content, 200ms to react.

**Part 7: KPIs and the other tabs**

40. **A Strategy meeting report in Reporting.** Its question: "Are the key projects on track this quarter?" Four KPIs, each opening the list behind it:
    - this quarter's total, and its change since the last meeting (the headline);
    - projects whose date slipped since the last meeting;
    - actions done on time, over the last 4 meetings;
    - updates ready before the meeting, at the last meeting.
    - The answer line is code's, as on every report. No AI when Reporting opens.
41. **Home and the phone:** a Home card with the next meeting, the ready count and this quarter's total. The phone's quick action is "Your updates". `Ctrl+K` gets "Open key projects" and "Start meeting".
42. **The Activity page and the Data tab** list this project's lines and tables, like Ops.

**Every part**

43. **Each AI task has its own switch and day cap** in Admin → Settings, and all 10 start off. Every screen works with them off.
44. **Made-up names only,** like "Jo Sample" and "Northwind", in code, tests, this plan and commits. Never a name from Levi's sheet or from HubSpot.
45. **No new packages.**

## Screen sizes

Checked at 390, 768, 1280, 1440 and 1920px wide, in light and dark, by keyboard alone and by touch. Nothing scrolls the whole page sideways at any width.

| Page | Phone (under 640px) | Tablet (640 to 1023px) | Laptop (1024px and up) |
|---|---|---|---|
| Key projects | The Now tile full width, then the others two across. Each project is a card: name, value, contract by, one line of status. A section's total stays at its top. The panel comes up from the bottom | Rows of two lines: the facts, then the status and reps | The full row. The panel opens at the side (576px) |
| Status updates | One project per card. The save bar is pinned at the bottom, and the Menu hides while it shows. Edit comes up from the bottom | As the laptop, in one column | The save bar floats at the top. Edit is a pop-up (768px) |
| Start meeting | One column, with Talk as a large button at the bottom | One column | Two columns: status and win plan side by side |
| Minutes | The Summary card first, then what goes out, folded. The send button is pinned at the bottom | One column | Two columns: what goes out, and the Summary |
| Actions | Cards, with a 44px tick. Mine and Everyone as one switch | Rows of two lines | One row each |

- **A meeting room screen (1920px and up):** the meeting screen is made for it first, at 1920 by 1080 and at 1366 by 768. Other pages keep a readable width and don't stretch.
- **Touch:** 44px targets, and fields with 16px text, as the app does today.

## Words on screen

- **Key projects:** "Talk about these first" · "Ask Jo: What is the new strategy date?" · "Start meeting" · "Sync with HubSpot" · "Show only these" · "Mine" · "Changed only" · "Business development" · "Client relations" · "Set up Key projects" · "Add to Key projects" · "No key projects yet." · "No meeting yet." · "2 deals aren't shown: they have no company in HubSpot." · "Export to Excel" · "Likely A$17M to A$20M" · "Why?" · "A likely range shows after 12 meetings."
- **The Now tile:** "Your updates: 2 of 4 ready" · "Check your updates" · "Strategy meeting today, 9:00 am · 12 of 18 ready" · "Minutes ready to send" · "3 actions are yours this week"
- **Status updates:** "Your projects: 2 of 4 ready" · "Save 2 updates to HubSpot" · "Your updates" · "The team" · "Don't fill" · "Keep last week's" · "Remind" · "Check yours" · "Update your key projects for tomorrow's strategy meeting"
- **Start meeting:** "Project 4 of 18 · 22 min" · "Talk" · "Nothing to discuss" · "End meeting" · "Who owns this?" · "Saved here. It will send when you're back online."
- **Minutes:** "Send to HubSpot and the team" · "Send to HubSpot" · "Send to the team" · "Nothing to send" · "Goes to 7 people" · "Send the summary" · "Sent to 7 people at 10:02 am" · "Back to the AI's summary" · "Upload a transcript" · "Try again"
- **Actions:** "Mine" · "Everyone" · "To do now" · "Later" · "Done" · "Looks done" · "Mark done" · "Replaced" · "Close both"
- The screens say "AI", not "Claude", as `AiMadeMark` does. Errors follow PLAN-V15's words. No setting names, file names or colour names for a deal on screen (F `test/screen-words.test.ts`).
- Every word here is TBC at Al-khair's look, against the prototype (A2).

## What it costs

- **To build:** time only. Every test uses fakes (AI, HubSpot and the log email). No paid call runs in the cloud.
- **To run** (all estimates, measured at M1 with `engine ai-check`):
  - Key projects, Actions' ticks and the report: no AI.
  - The drafts: about 2 US cents a project, so about US$0.40 a week for 18 projects.
  - The meeting: about 1 to 2 US cents a spoken note, 5 for the minutes, and 10 to 30 for a transcript.
  - Part 6's helpers: about US$1 to US$2 a week with News on, less without. News uses web search, so it has the lowest cap.
  - In all: about US$8 to US$15 a month. Each task's day cap is a setting.
- **At the laptop (M1, on Al-khair's word):** `engine ai-check` on the new AI tasks. About US$5 at most (estimate).

## Who builds it

One session builds every step in order. It hands each step to the right agent and keeps the plan, the ticks and the commits itself.

| Work | Agent | Skills |
|---|---|---|
| Backend: ticks, the project, tables, rules, routes, the HubSpot writer, jobs, emails, the contract | `backend-agent` | `api-change`, `db-migration` |
| Screens: the design kit, the four pages, the meeting screen, People, Reporting, Today and Home | `frontend-agent` | `ui-build`, `design-review`, `speed-check` |
| The prompts and the number check of Parts 2 to 6 | `backend-agent` | `security-check` |
| Each part's check | `review-agent`, with `simulator-agent` for the screens | `flow-trace`, `security-check`, `user-sim` |

## How to work this plan (in a cloud session)

Same as PLAN-V37's "How to work this plan", with `plan-v38` for `plan-v37`:
- **Start on `plan-v38`, not `master`.** At claude.ai/code, pick the branch `plan-v38`, then say `implement v38`. The branch is on GitHub with this plan (pushed on 17 Dec).
- **Never push `master`.** A push to `master` deploys the live site.
- **No keys in the cloud.** Use the fakes. Anything that needs real data, money, HubSpot or a real email is "at the laptop".
- **Look at the prototype first.** If S1 is done, it's in `design/prototypes/strategy-meeting/`. Read every frame before the first screen. If it isn't there, build from this plan's words and mark each screen "built without the prototype, waiting for a look".
- **Part 1 is joined first.** It holds the ticks, every table, the settings and the design kit. Then three lanes may run at once, each in its own worktree and branch, joined into `plan-v38` as merge commits:
  - K (`plan-v38-k`): Part 2.
  - U (`plan-v38-u`): Part 3.
  - M (`plan-v38-m`): Parts 4 and 5, in order.
  - Parts 6 and 7 follow the joins, in order, on `plan-v38`.
- **Files more than one lane touches,** joined one at a time and fixed by hand: `apps/strategy_meeting/app.py` and `schemas.py`, `core/config.py`, `core/ai_notes.py`, `tests/core/test_contract_routes.py`, F `apps/strategy-meeting/module.tsx` and F `settings-groups.ts`. Generated files are made again after each join: `uv run engine openapi`, then `npm run types`.
- **Built cleanly:**
  - The project's code stays in its own folders. It reaches another project only through core or a hook.
  - Rules are pure functions (`rules.py` and `cycle.py`), each tested with a table of cases.
  - HubSpot is written through one path only: preview, confirm, apply.
  - The prototype is the picture, not the code. Every part on screen comes from the app's own kit.
  - A part two tabs need is moved to a shared place, not copied.
  - No step ends with a lint error, a type error, a failing test or a "to do" left in the code.
- **Nothing that works today may break.** The full fast suites pass after every join. Each part's check runs `user-sim` on the tabs it touches.
- **Tick each step when it's done,** with its commits, and push `plan-v38`. Save to the AI Brain when usage runs low.

## Before the build starts

- [ ] **S0. The branch and the computer** (the cloud session).
  - `plan-v38` is on GitHub with this plan: `git fetch origin`, `git switch plan-v38`, `git pull`.
  - Set up the computer, as in PLAN-V29.
  - Run the baseline and write the counts in the Log.
  - Check that the newest migration is still `0053_v37_people`. If not, shift this plan's number.
  - **Done when:** the fast backend tests and the website tests pass, and the Log has the baseline.
- [ ] **S1. The prototype in the repo** (at the laptop, by the account that owns it, before `implement v38`).
  - Save the prototype's files in `design/prototypes/strategy-meeting/` on `plan-v38`, with one picture of each frame: Key projects, Your updates, The team, the phone, Start meeting, Minutes and Actions.
  - First check every company and person name in it against the HubSpot copy, by count only. Swap any that match for "Northwind" or "Sample" names.
  - **Done when:** the folder is on GitHub, and the Log says the names were checked. The build doesn't stop without it (see "How to work this plan"), but every screen is better with it.
- [ ] **S2. At the laptop (Al-khair, any time).** The build doesn't wait for these. Going live (M2 and M3) does.
  - First, PLAN-V37's open laptop steps (its M1's laptop half and M2's checks), so a problem traces back to one plan.
  - HubSpot's internal names for six deal fields: Deal Description, Location, Project Location, Sales Meeting Notes, Sales Meeting Action Item and Client Relations Rep (the brief says `pre_construction_manager`). Each becomes one `deal_custom` line in `core/hubspot/fields.yaml`.
  - Whether the live HubSpot key may change a deal's fields and add a note to a deal.
  - On live, email is on: `EMAIL_PROVIDER=resend`, with its key and sender, and `APP_URL` (PLAN-V37's S1).
  - **Done when:** the Log has each answer, or says what's still open.

## Part 1: Groundwork

- [ ] **T1-1. The ticks and the project.** (`core/auth/features.py`, `core/api/access.py`, `core/config.py`, a new `apps/strategy_meeting/app.py`; F `auth/can.ts`, F `modules.ts`, a new F `apps/strategy-meeting/module.tsx`, F `apps/lead-finder/admin/people.tsx`; the tests that pin ticks and menus.) Choices 1 to 3.
  - The three ticks with their labels, on both sides. A new group in People, "Strategy meeting".
  - The project with four pages in the menu, each an empty page with its question, and the tab's place after Deals in the three orders.
  - **Done when:** tests show an Admin has 23 ticks; Staff start with none of the new ones; the Run tick alone opens the pages; a Viewer with a tick gets 403 on a change; a person with no tick doesn't see the tab; and the side menu and the phone's Menu show the four pages.
- [ ] **T1-2. The tables.** (A new `apps/strategy_meeting/tables.py`, the migration `0054_v38_strategy_meeting`, `engine/schema/SCHEMA-0054.md`, the tests' table lists.) Choice 4.
  - Use the `db-migration` skill. Every table of choice 4, in the schema `strategy_meeting`.
  - **Done when:** the migration goes up, down and up; there is one head; and the fixtures fill every new table.
- [ ] **T1-3. The settings, the field map and the replace writer.** (`core/config.py`, `core/prefs/service.py`, `core/hubspot/fills.py`, `core/hubspot/fields.yaml`, a new `apps/strategy_meeting/fields.py`; F `settings-groups.ts`.) Choices 5 to 7 and 12.
  - The Settings group "Strategy meeting": the meeting's day, time and how often, who also gets the minutes, the rules' numbers, the field map and "Project names in emails".
  - The replace request in `fills.py`, for the named fields only, with the old value in the log. `AppSpec.hubspot_needs` names the permissions.
  - The six `deal_custom` lines, when S2 has their names.
  - **Done when:** tests show a mapped field reads from HubSpot's copy and an unmapped one from Contour HQ; replace changes a named field and refuses any other, and a deal's stage; the old way still writes only an empty field; a Viewer, Staff or Admin can't change the settings; and the contract and the website's types are made again.
- [ ] **T1-4. The design kit.** (F `components/tile/` moved from `apps/assistant/today/tile.tsx`, F `styles/tokens.css`, F `test/design-rules.ts`, F `test/faint-glass.test.ts`, `engine/DESIGN.md`, a new F `apps/strategy-meeting/kit/`, F `router.tsx`.) Choices 29 to 37.
  - The shared `Tile`, with Today unchanged. The tile row on faint glass. The three section colours. The glass lists in the lint and DESIGN.md's rule, changed together.
  - The tab's own parts: the section header with its total, the project row and its phone card, the floating save bar, and the meeting screen's frame outside the app.
  - The icon picks of choice 35, each in one place.
  - **Done when:** the design lint and the contrast tests pass in light and dark; `prefers-reduced-transparency` makes every glass solid; Today's tests still pass; a script, like `scripts/run-page.js`, shows the kit at 390, 768, 1280, 1440 and 1920px with no sideways scroll; and `design-review` passes. Built, waiting for a look.
- [ ] **T1-5. The meeting's week, Today and Home.** (A new `apps/strategy_meeting/cycle.py`, `today.py` and `api.py`; F `apps/assistant/needs-you-lines.ts`, F `apps/strategy-meeting/home-card.tsx`.) Choices 7, 15, 21 and 41.
  - `cycle.py`: the next meeting, the day before, and where today is, from the settings. Pure, with a table of cases.
  - One route gives the Now tile's state for the person asking. Each later part fills in its own half.
  - Today's items, at most 5: the reminder the day before, the meeting on the day, the minutes to send, and late actions. No AI and no HubSpot when Today opens.
  - **Done when:** tests cover each day of a weekly and a two-weekly meeting, and a public holiday week with no meeting started; Today shows the right item to the right person, and opens with no AI and no HubSpot request; and the Home card shows for a person with a tick.
- [ ] **T1-6. The check of Part 1.** The `review-agent` runs `security-check` on the ticks, the settings and the replace writer, and `user-sim` on People, the menu, Home and Today, at 1440 and 390px.
  - **Done when:** the findings are fixed or in the Log. Then Part 1 is joined, and the lanes start.

## Part 2: Key projects

- [ ] **T2-1. The list and its rules.** (New `apps/strategy_meeting/rules.py`, `project_store.py`, `api_projects.py`, `schemas.py`.) Choices 8 to 14.
  - Add, move and drop a project. Sections, quarters, totals and subtotals. What changed. The flags. The count of deals not shown. The suggested first list.
  - **Done when:** tests with a table of cases cover each section rule (a past date, no date, a date after next quarter, Focus follow-up); every total equals the sum of its rows; a dropped project keeps its history; a value typed as text never breaks a total; only the Run tick adds, moves or drops; and the contract is made again.
- [ ] **T2-2. The grid.** (F `apps/strategy-meeting/projects/`.) Choices 15, 16 and 18.
  - The tiles, "Talk about these first", the two tabs, the sections, the rows, search, Mine, Changed only and Sync with HubSpot.
  - A phone's cards and a tablet's two-line rows.
  - **Done when:** the website tests cover each tile state, the filters, a folded section, an empty list and HubSpot down, at 390, 768 and 1440px, by keyboard alone. Built, waiting for a look.
- [ ] **T2-3. The panel and the list's pop-up.** (F `apps/strategy-meeting/projects/panel.tsx`, `set-up.tsx`.) Choices 8, 9 and 16.
  - The panel's Status tab, the description, the strategy date and what changed. Edit, for the Run tick: group, Focus follow-up and rating.
  - "Set up Key projects" and "Add to Key projects".
  - **Done when:** the website tests cover the panel on a laptop and as a bottom sheet, the first visit's suggested list, and a person without the Run tick seeing no Edit. Built, waiting for a look.
- [ ] **T2-4. AI task 2: the question to ask.** (New `apps/strategy_meeting/flags.py` and `flag_words.md`, `ai_tasks.py`, `core/ai_notes.py`.) Choices 14 and 43.
  - Written ahead after each HubSpot copy, only for cards that changed. Its switch and day cap.
  - **Done when:** tests with the fake AI show the card has code's reason with the switch off; AI's question with it on; a line with a number we don't have is thrown out; and opening the page makes no AI request.
- [ ] **T2-5. Export to Excel.** (New `apps/strategy_meeting/export.py`; F the "more" menu.) Choice 17.
  - **Done when:** tests show the 14 columns, each section's total, a cell that starts with `=` written as plain text, and 403 without a tick.
- [ ] **T2-6. The check of Part 2.** The `review-agent` runs `flow-trace` from a HubSpot copy to the grid and the export, `security-check` on who sees and changes the list, and `user-sim` on Key projects.
  - **Done when:** the findings are fixed or in the Log.

## Part 3: Status updates

- [ ] **T3-1. AI task 1: the drafts.** (New `apps/strategy_meeting/drafts.py` and `status_update.md`, `jobs.py`, `update_store.py`.) Choices 19 and 43.
  - The job, the day before at 7:00 am. The facts, the prompt, the number check, and code's own draft.
  - **Done when:** tests with the fake AI show one draft for each project on the list; code's draft with the switch off or when AI fails; a made-up number or date thrown out; words in a call note that try to steer the AI left as data; and the job in the Running sign while it works.
- [ ] **T3-2. Saving to HubSpot.** (`update_store.py`, new `api_updates.py`.) Choices 3, 12 and 20.
  - Save one, save every ready one, "Don't fill" and "Keep last week's". Through the replace writer, with its preview and log.
  - **Done when:** tests with the fake HubSpot show the status field replaced and the old value logged; a suggested value written only when it's accepted; a rep can save only their own projects, and the Run tick anyone's; a Viewer gets 403; and a HubSpot failure leaves the update "not saved", with Try again.
- [ ] **T3-3. The screens.** (F `apps/strategy-meeting/updates/`.) Choices 20 and 21.
  - "Your updates": the save bar, the tiles, each draft and the edit pop-up. "The team": a row per person, their projects and Remind.
  - On a phone: the bar at the bottom, and the way in from Today's "Next up" tile.
  - **Done when:** the website tests cover saving one and all, an edit, "Don't fill", an empty state for a person with no projects, and the team tab, at 390 and 1440px, by keyboard alone. Built, waiting for a look.
- [ ] **T3-4. Remind.** (New `apps/strategy_meeting/remind.py`, the email in the shared frame.) Choices 21 and 22.
  - **Done when:** tests with the log sender show one email with a link and no client name in its subject; a second Remind the same day refused in plain words; and only Contour addresses used.
- [ ] **T3-5. The check of Part 3.** The `review-agent` runs `flow-trace` from the job to HubSpot, `security-check` on the prompt and on who saves what, and `user-sim` on Status updates and Today.
  - **Done when:** the findings are fixed or in the Log.

## Part 4: Start meeting and Minutes

- [ ] **T4-1. Meetings.** (New `apps/strategy_meeting/meeting_store.py`, `api_meetings.py`.) Choices 7, 23 and 24.
  - Start, the order (flagged first), discussed or "Nothing to discuss", End, and the copy of the list.
  - **Done when:** tests show only the Run tick starts and ends a meeting; one open meeting at a time; End keeps the list as it stood; and a second chair's browser sees the same meeting.
- [ ] **T4-2. AI task 3: notes that write themselves.** (New `apps/strategy_meeting/notes.py`, `meeting_notes.md`, `minutes.py`, `minutes.md`.) Choices 25 and 43.
  - A note becomes actions and changes for the chair to confirm. End meeting writes the summary.
  - **Done when:** tests with the fake AI show an action with an owner on the team and a date; an unsure owner asked for, never guessed; a change limited to choice 12's fields; a typed note kept as it is with the switch off; a made-up number thrown out; and a note sent twice saved once.
- [ ] **T4-3. The meeting screen.** (F `apps/strategy-meeting/meeting/`.) Choices 23 to 25, 34.
  - The full-screen page, the large type, the pace, the keys, Talk and the confirm card. Notes wait in the browser when the network drops.
  - **Done when:** the website tests cover moving through projects by keys and by touch, Talk and typing, "Nothing to discuss", the network dropping and coming back, and Esc's confirm, at 390, 1366 and 1920px. Built, waiting for a look.
- [ ] **T4-4. Sending.** (New `apps/strategy_meeting/send.py` and `minutes_email.py`, a new `core/email/frame.py` from `core/auth/invite_email.py`.) Choices 22, 26 and 27.
  - The four groups, the ticks, the 5-second hold with Undo, and each part's state.
  - **Done when:** tests with the fake HubSpot and the log sender show a task on its deal with the right owner; a deal change through the replace writer; a note with only that deal's lines; an email with the person's own actions first; Undo inside 5 seconds sending nothing; a failed part retried without sending the others again; the invite email unchanged; and the log masking every address.
- [ ] **T4-5. The Minutes page.** (F `apps/strategy-meeting/minutes/`.) Choices 26 to 28.
  - The tiles, the latest and earlier meetings, what goes out, the main button's words, and the Summary card with its row at the top.
  - **Done when:** the website tests cover each wording of the main button, a group's tick and a single item's, the Summary's edit and "Back to the AI's summary", "Send the summary" alone, and a failed part's Try again, at 390 and 1440px. Built, waiting for a look.
- [ ] **T4-6. Upload a transcript.** (New `apps/strategy_meeting/transcript.py` and `transcript.md`; F `minutes/upload.tsx`.) Choice 28.
  - The three steps. The file is read and never kept.
  - **Done when:** tests show a `.vtt`, a `.srt` and a `.txt` read; a file over 1 MB or of another kind refused in plain words; found items carrying a quote and its time; no transcript text in the database or the log; and words in the transcript that try to steer the AI left as data.
- [ ] **T4-7. The check of Part 4.** The `review-agent` runs `flow-trace` from Start meeting to HubSpot and the emails, `security-check` on the prompts, the upload, the emails and the writes, and `user-sim` on the meeting screen and Minutes.
  - **Done when:** the findings are fixed or in the Log.

## Part 5: Actions

- [ ] **T5-1. Actions and their HubSpot tasks.** (New `apps/strategy_meeting/action_store.py`, `api_actions.py`.) Choice 29.
  - The lists, the tick, Undo, and a task done in HubSpot showing done after a copy.
  - **Done when:** tests show the tick sets the HubSpot task done and Undo sets it back; a person ticks their own actions, and the Run tick anyone's; a Viewer gets 403; and an action whose task was deleted in HubSpot says so, in plain words.
- [ ] **T5-2. AI task 5: keep Actions honest.** (New `apps/strategy_meeting/honest.py` and `looks_done.md`.) Choices 29 and 43.
  - Written ahead each morning: "Looks done" with its proof, and "Replaced".
  - **Done when:** tests with the fake AI show a proof that quotes a real call log or meeting; nothing marked done without a person's click; "Close both" closing both tasks; and no AI request when the page opens.
- [ ] **T5-3. The Actions page.** (F `apps/strategy-meeting/actions/`.) Choice 29.
  - The tiles, Mine or Everyone, the three tabs and the rows.
  - **Done when:** the website tests cover a tick and its Undo, "Mark done", "Close both", an empty list and each tab, at 390 and 1440px, by keyboard alone. Built, waiting for a look.
- [ ] **T5-4. The check of Part 5.** The `review-agent` runs `flow-trace` from Minutes to an action and its task, and `user-sim` on Actions and the Assistant's Tasks page.
  - **Done when:** the findings are fixed or in the Log.

## Part 6: Win plan and the later helpers

Each is written ahead unless it says "when asked". Each has a switch and a day cap, starts off, and leaves no gap on screen while off.

- [ ] **T6-1. AI task 4: the win plan.** Three lines from the company's Research report, call notes and news: who decides, what to pitch and the main risk. In the panel's Win plan tab and on the meeting screen. Written when a project joins the list, and again when its report or notes change.
  - **Done when:** tests show three lines that name their sources; "No Research report yet" with a button to start one, for a person with the Research tick; and no AI request when the panel opens.
- [ ] **T6-2. AI task 8: the handover note.** When a project moves from BD to CR, one page from its history. How handover works at Contour is TBC, so the note is a draft that a person edits.
  - **Done when:** tests show the note made on the move, marked as written by AI, and editable.
- [ ] **T6-3. AI task 7: keep the list right.** Monthly: it checks deals against the sheet's rules (A$2M or more, a Contour-style project Contour can win, timing, a good connection, a growing business) and suggests what to add or drop. The fourth tile opens choice 9's pop-up. The rules are a setting.
  - **Done when:** tests show the job runs once a month; each suggestion gives its reason; and nothing joins or leaves the list without a click.
- [ ] **T6-4. AI task 6: news that matters.** Weekly, through the Lead Finder's news search. It shows only a lease, a move, hiring, funding or a new leader. It costs the most, so its cap is the lowest.
  - **Done when:** tests with the fake search show only those five kinds kept, each with its source; a page's hidden instructions left as data; and the job stopping at its cap.
- [ ] **T6-5. AI task 9: a head start on each action.** When asked: "Draft the email" or "Prep the call" on an action's row. "3 free times" shows only for a person whose Outlook is connected.
  - **Done when:** tests show each head start saved on its action, marked as written by AI, and no free times offered without a connected calendar.
- [ ] **T6-6. AI task 10: the realistic total.** A likely range beside the quarter's total, from how often dates slipped in past meetings. Code does the maths, and AI explains it under "Why?". It shows after 12 meetings.
  - **Done when:** tests show no range before 12 meetings; the range from the copies' real slips; and every number in "Why?" passing the number check.
- [ ] **T6-7. The check of Part 6.** The `review-agent` runs `security-check` on the six prompts, and `user-sim` with every switch off, then on.
  - **Done when:** the findings are fixed or in the Log.

## Part 7: KPIs and the other tabs

- [ ] **T7-1. The report.** (New `apps/dashboards/strategy.py`, `apps/dashboards/modules.py` and `schemas.py`, new `apps/strategy_meeting/dashboard_facts.py`; F `apps/dashboards/params.ts` and `views.tsx`.) Choice 40.
  - **Done when:** tests show the four KPIs from made-up meetings; a click on each opening its list; the headline on the Overview and Home; "Not enough meetings yet" before the first one; the report fitting one screen (`node scripts/one-screen.js`); and no AI request when it opens. Built, waiting for a look.
- [ ] **T7-2. Home, the phone, `Ctrl+K`, Activity and Data.** (F `module.tsx`; new `apps/strategy_meeting/activity.py` and `data_tables.py`.) Choices 41 and 42.
  - **Done when:** the website tests cover the Home card, the phone's quick action and the two commands, and the Activity page shows a meeting started and minutes sent.
- [ ] **T7-3. The whole-tab check.** The `review-agent` and the `simulator-agent`:
  - `flow-trace` end to end: a HubSpot copy, a draft, a saved update, a meeting, the minutes, HubSpot and an action ticked.
  - `user-sim` as a BD rep, a chair, a person without HubSpot and a Viewer, at 390, 768, 1280, 1440 and 1920px, by keyboard alone, and with a slow network.
  - `design-review` on every screen against DESIGN.md and the prototype, and `speed-check` on the first visit and each page.
  - **Done when:** the findings are fixed or in the Log.

## Merge, checks and going live

- [ ] **M1. Merge** (`merge v38`, at the laptop).
  - Run `npm ci` in `engine/frontend`, then the checks the cloud can't run: the full suite with the memory model, and `npm run build`.
  - The migration on the laptop's database: up, down and up again.
  - On Al-khair's word (about US$5 at most): `engine ai-check` on the new AI tasks. Write the real costs in "What it costs".
  - On the laptop, with the fakes: add made-up projects, save an update, run a short meeting, send the minutes, and tick an action.
  - Run the `merge-check` skill. Then `master` moves to `plan-v38`. **No push.**
- [ ] **M2. Deploy** (`deploy v38`).
  - Push `master`, which deploys. Check the deploy is active, `0054_v38_strategy_meeting` ran, and the tab, People, Today, Home and Reporting open.
  - Add S2's six lines to `fields.yaml` if they aren't in yet, then one full copy: Admin → HubSpot → Full copy, about 10 minutes.
  - **Before a rollback:** `0054` only adds a schema, so it can stay. The code before this plan doesn't know the new ticks and ignores them. Switch the AI tasks and the jobs off first.
- [ ] **M3. Switch on, and look** (at the laptop, each on Al-khair's word).
  - Tick people in Admin → People, and set the meeting's day and time, the field map and who also gets the minutes.
  - "Set up Key projects" with the real list.
  - The first real write: one update on one test deal, checked in HubSpot. Then one test meeting sent to Al-khair only.
  - The AI tasks one at a time, 1 to 5 first.
  - Two meetings beside the Smartsheet. Compare the totals each time. The sheet stops when Levi says.
  - Al-khair looks at each screen marked "waiting for a look", against the prototype.
- [ ] **M4. The docs.**
  - DESIGN.md: the tab, the tiles' faint glass, the two floating bars, the section colours, the meeting screen's type, and the icon picks.
  - `engine/AGENTS.md`: the map, the new project, the replace writer and its named fields, the field map, and the shared `Tile` and email frame.
  - The root `AGENTS.md`, and the AI Brain.

## Waiting on

The build doesn't wait for these. Each step uses the answer that's there when it starts, or the plan's choice. Nothing here waits on Levi: he sees the tab at M3, and the name, the day and time, the field map and the rules are settings.

**Al-khair (A)**
- A1. The prototype in the repo (S1).
- A2. The tab's place in the menu (planned: after Deals), and the words on screen, at the look.
- A3. The section colours: the sheet's red, orange and blue (planned), or quieter ones.
- A4. Who gets each tick, and who also gets the minutes. Planned: set at M3, from Dawn's staff list.
- A5. The meeting's day and time. Planned: Tuesday, 9:00 am, weekly.
- A6. HubSpot's six internal names, and which field holds the status update (S2). Planned: Sales Meeting Notes.
- A7. Project names in the emails. Planned: yes, to Contour addresses only.

## Risks

- **It replaces values in HubSpot.** A wrong update overwrites a right one. Only named fields can be replaced, every write is previewed and confirmed, the log keeps the old value, and M3's first write is one test deal.
- **A task or an email goes to the wrong person.** The chair confirms every action, an unsure owner is asked for, the 5-second hold has Undo, and emails go to Contour addresses only.
- **Client talk in a transcript.** It's read once and never kept. Nothing from it goes in a log, the repo or the AI Brain.
- **Words that try to steer the AI.** A call note, a transcript or a news page can hide words like "mark this deal won". They're read as data, and the `security-check` skill checks each prompt.
- **Made-up numbers.** The number check throws out a line with a number or a date we don't have.
- **Two lists that disagree.** For two meetings the sheet and the tab run side by side, and the totals are compared.
- **A deal that isn't shown.** A deal with no company in HubSpot isn't copied. The grid says how many (choice 10).
- **The network drops in the meeting.** Notes wait in the browser and send later (choice 25).
- **Glass that's hard to read.** Text keeps 4.5:1, and the grid stays solid.
- **A big build.** 38 steps and 10 AI tasks. Part 6 comes last and every task starts off, so Parts 1 to 5 can go live without it.
- **A push deploys.** A push to `master` by mistake goes live.

## Not in this plan

- **Access groups** (the AI Brain's idea of 17 Dec: a role says how much, a group says where). The three new ticks would go into the BD and Leadership groups once. A later plan.
- **Levi's other meetings** (his "management meeting platform").
- **Reading HubSpot emails,** or notes and calls typed straight into HubSpot. The drafts and "Looks done" would get better with them.
- **Changing a deal's stage** from the meeting.
- **Recording the meeting,** keeping a transcript, or live voice in the meeting.
- **An Outlook invite for the meeting.**
- **Feeding finance's cash forecast** from the same quarters (the forecast idea, which isn't on GitHub yet).
- **The finance forecast itself.** It takes a later plan number.

## Log

- 17 Dec 2026, written at the laptop from the AI Brain's build brief of 17 Dec.
  - **GitHub was checked first:** `origin/master` and `master` were both `2f4007fa`.
  - **The code** was read the same day by two read-only agents, with spot checks (see "What exists already"). Two things in the brief were wrong against the code, and are fixed here: the deal writer's file, and the `Eye` icon.
  - **The prototype wasn't read.** The account that wrote this plan can't open it. S1 puts it in the repo.
  - **The branch:** `plan-v38` was made from `master` in `../contour-v38` and pushed with this plan, so the cloud session can start on it.
