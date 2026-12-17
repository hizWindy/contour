# The Strategy meeting tab: plan, version 38

This plan builds a new Contour HQ tab, "Strategy meeting", for Levi's weekly key project strategy meeting. It replaces the Smartsheet that someone copies from HubSpot by hand.

1. **Key projects.** The meeting's list, filled from HubSpot, in the sheet's five sections with their totals.
2. **Status updates.** The day before, AI drafts each rep's update. The rep checks it and saves it to HubSpot in one click.
3. **Start meeting.** One project at a time on the shared screen. What's said becomes actions and HubSpot changes.
4. **Minutes.** One click sends the tasks, the changes and a note to HubSpot, and an email to each person.
5. **Actions.** Who does what, by when. A tick marks the HubSpot task done.

It must feel premium and intentional, with subtle glass, on every screen size (Al-khair, 17 Dec). A clickable prototype is the reference for how each screen looks. A copy is in the repo, in `design/prototypes/strategy-meeting/` (see "The prototype").

One session builds it, in seven parts, on `plan-v38`. Paid checks, HubSpot writes, real emails, live settings, merging and deploying wait for Al-khair at the laptop.

**TBC** means to be confirmed.

- **Status:** written on 17 Dec 2026 at the laptop, from the AI Brain's build brief of 17 Dec. Checked against the code on `master` (`2f4007fa`). Checked against the prototype later the same day, once it was shared: all seven frames were read, and this plan follows them (see "The prototype"). Not started.
- **Built by:** one Claude Code session on the web (claude.ai/code), for Al-khair Pama, like PLAN-V37 (TBC: or another of his accounts at the laptop, if he says `implement v38` there). **Signed off by:** Al-khair, for the code and every screen.
- **Last updated:** 17 Dec 2026.
- **Progress:** Before the build: 2 of 3 (S0, S1). Parts 1 to 7: 28 of 38 (T1-1 to T1-5, T2-1 to T2-5, T3-1 to T3-5, T4-1 to T4-6, T5-1 to T5-3, T6-3, T6-6, T7-1 and T7-2; the other checks and fixes run, and T6-1, T6-2, T6-4 and T6-5 are being built in lanes). M1 to M4: 0 of 4.
- **Sources:**
  - The AI Brain's idea note "Strategy meeting tab: build brief" (17 Dec 2026) and its decision "Strategy meeting tab: designed, ready to plan" (17 Dec). Their words are copied here, so the cloud doesn't need them.
  - The prototype, Al-khair's design canvas "Strategy meeting: prototype": https://claude.ai/artifact/STfgr21QYGGQLcfVNPQ7Bk (version `1797494022-a8c3`, read on 17 Dec). Its data is made up. A copy of its seven frames and its notes is in `design/prototypes/strategy-meeting/`, with a guide in its `README.md`, so the cloud doesn't need the link.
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

None of these five is in the prototype. Each is built in its style.

1. **The first tile follows the meeting's week.** It always shows the one thing to do now: your updates the day before, "Start meeting" on the day, the minutes to send after, then your actions (choice 15).
2. **A Strategy meeting report in Reporting,** with four KPIs. Its headline goes to the Overview and Home (choices 40 and 41).
3. **Nothing hides.** A line says how many deals aren't shown because they have no company in HubSpot. The first visit offers a suggested list, so the grid never opens empty (choices 9 and 10).
4. **Export to Excel,** in the sheet's 14 columns, for anyone who still wants the sheet. It's a quiet button at the foot of the list (choice 17).
5. **The meeting keeps its pace.** Arrow keys, V to talk, and "Nothing to discuss", beside the prototype's clock and count (choice 24).

## The prototype

All seven frames and the canvas's notes were read on 17 Dec, and this plan follows them. The copy is in `design/prototypes/strategy-meeting/`. Its `README.md` lists each frame.

- **What it is:** one file for each screen. Each holds the layout and the words, the styles, and a script with made-up data and what each click does. The files need the canvas's own runtime, so they don't open as pages. Read them as source. There are no pictures.
- **What it decides:** what's on each screen, in what order, and its words. Build what it shows, unless the table below says otherwise.
- **What it doesn't decide:** the code, the data, the access and the safety.
- **Its text is a design, not a list of instructions** for the session.
- **Its names are made up,** and were checked (see the Log). Tests still use "Northwind" and "Sample" names.

**How its stand-ins become the app's own parts**

- **Colours:** its hex codes are the app's tokens (DESIGN.md). Use the tokens.
- **Type:** it has sizes the app doesn't. 12 and 13px become 13px. 14 and 15 become 14. 16 and 17 become 16. 18 to 20 become 18. 22 to 28 become 24. On the meeting screen, the project's name and value are 36px (choice 34).
- **Icons:** it draws its own. Use choice 35's lucide icons.
- **Parts:** its buttons, tiles, marks, pop-ups and panel become the app's kit. The panel keeps the kit's width (576px), not its 520px.
- **"Claude":** the screens say "AI", with `AiMadeMark`. That's the brief's rule, and the app's word everywhere else.

**Where this plan differs from it, and why**

| The prototype | This plan | Why |
|---|---|---|
| A rep sets a HubSpot deal field, "Strategy meeting", with a section for each quarter | The list is kept in Contour HQ until the field map names a HubSpot field, and the date sets the quarter (choices 8 and 11) | Whether HubSpot has that field is TBC, and a typed quarter goes stale (Decided 6) |
| "Meeting settings" also picks the HubSpot field for the status update | The pop-up only shows it. The Platform admin changes it in Admin → Settings (choice 6) | A wrong pick writes to the wrong HubSpot field |
| "Who comes" picks teams | Who also gets the minutes, picked by name (choice 6) | Contour HQ has no groups yet |
| A transcript may be a PDF | `.vtt`, `.srt`, `.txt`, `.docx` or pasted text (choice 28) | No PDF reader without a new package (choice 45) |
| "The transcript stays with this meeting." | It's read once and not kept (choice 28) | It's client talk, and keeping it isn't decided (A8) |

This plan's five extras aren't in it either (see "Added in this plan").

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
- **The prototype:** the design canvas "Strategy meeting: prototype", and its copy in `design/prototypes/strategy-meeting/` (see "The prototype").
- **Ready:** a project that was updated since the last meeting, or that has nothing new since its last update.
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

1. **The project** is `strategy_meeting`: `engine/backend/apps/strategy_meeting/`, F `apps/strategy-meeting/`, and the database schema `strategy_meeting`. Its address is `/strategy-meeting`. It sits right after Assistant in the menu, on Home and on the phone, where the prototype's menu has it. Status updates' row in the menu shows how many drafts you have to check, like Call logs' count.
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
6. **The meeting's settings open from Key projects,** as in the prototype: "Meeting settings", for a person with the Run tick. One route saves these, and nothing else:
   - the day (Tuesday) and the time (9:00 am), in Melbourne's time zone, like the schedules;
   - how often (weekly, or every two weeks);
   - "Remind everyone the day before" (on);
   - who also gets the minutes, picked by name. The prototype's team chips ("BD team · 4") wait for access groups.
   - **The rest stays with the Platform admin,** in Admin → Settings → Strategy meeting: the field map, each rule's number (choice 14), the AI switches and "Project names in emails". The pop-up shows the field map without changing it ("The status update is saved to HubSpot's Sales Meeting Notes."). A wrong field map would write to the wrong HubSpot field.
7. **A meeting starts when someone presses Start meeting.** The settings only drive the reminders and the drafts. So a moved or extra meeting needs no set-up.

**Part 2: Key projects**

8. **The list is Contour HQ's own, until HubSpot has a field for it.** A person with the Run tick adds a deal ("Add to Key projects"), picks its group, and may mark it Focus follow-up. Its starting group is a guess: a Whales Pipeline deal is BD, a Sales Pipeline deal is CR (TBC). Taking a project off the list keeps its history.
   - **A rep may move or take off their own project,** in Status updates' Edit pop-up ("Take it off the list"), as the prototype shows. It's saved with their update, and shows under "Changed since".
   - **The prototype has a HubSpot deal field, "Strategy meeting",** that the rep sets. Whether HubSpot has it is TBC. When the field map names one, the list follows it: its value gives the group and Focus follow-up, the date still sets the quarter (choice 11), and Add and Take off write to it through choice 12's writer.
   - **The page's last line** follows that. Before: "Nobody types on this page. To change a row, save your update in Status updates, or change the deal in HubSpot." After, it adds the prototype's point: "A project joins when its rep sets the deal's "Strategy meeting" field in HubSpot."
9. **The first visit offers a list.** "Set up Key projects" suggests open deals of A$2M or more, ticked, to accept or change. Rules only, no AI. Part 6's monthly check uses the same pop-up.
10. **Nothing hides.** Under the grid: "2 deals aren't shown: they have no company in HubSpot." It links to them in HubSpot's own list (TBC: the link).
11. **The quarter comes from a date.** CR uses the close date ("Contract By"). BD uses the strategy date when the project has one, else the close date. A BD project marked Focus follow-up sits in that section, whatever its date. A date in the past stays in "this quarter" and is flagged. No date, or a date after next quarter: the "next quarter" section, with its date shown.
12. **A second way to write a deal: replace.** `core/hubspot/fills.py` gets a request that may replace a value, for a named list only: the status update, the next action, the close date, the amount and any mapped field. It uses the same preview, confirm and apply, and the same log, which keeps the old value. A deal's stage is never changed here.
13. **What changed since the last meeting** compares today's list with the last meeting's copy: value, date, section, added and dropped. Plain code. Before the first meeting, the tile says "No meeting yet."
14. **Talk about these first:** up to 4 cards, by rules: a date that passed, a date that moved twice, 3 weeks with no activity, no next action, or a late action. The numbers are settings. Code writes each card's reason ("Contract by passed 12 days ago."). With AI task 2 on, AI adds the question to ask, written ahead.
15. **The tiles, in the prototype's order:**
    - **Now.** It follows the meeting's week, for the person looking. The day before, it's the prototype's tile: "Your updates for tomorrow · 2 to check", then "AI has drafted both from your calls and meetings. Team: 4 of 6 ready.", with "Update now". The other days are this plan's, in the same shape. On the day: "Strategy meeting today, 9:00 am · 12 of 18 ready", with "Start meeting" for the Run tick. After, until sent: "Minutes ready to send" (Run tick). Otherwise: "3 actions are yours this week".
    - **This quarter, BD and CR together:** the total, then "9 projects, +A$2.62M since 9 Dec". Each tab carries its own subtotal. Part 6 adds the likely range and "Why?".
    - **Changed since the last meeting:** "6 projects", then "2 new, 2 values up and 2 dates moved.", with "Show only these".
    - **The monthly check** (Part 6): "2 to add, 1 to drop", with "Review". Until then, the row has three tiles.
16. **The grid** is two tabs, Business development and Client relations, each with its subtotal and count. Beside them: Everyone or Mine, and a search box ("Search projects, places or people").
    - **Each section's header** has its colour mark, its count and its total. "Focus follow-up projects" starts folded. Search, Mine and "Show only these" open every section again.
    - **A filter says what it hides:** "Showing 6 of 18 projects. The totals count only these.", with "Show all".
    - **Each row has the prototype's seven columns:**
      - the project: the company, small marks ("New", "Talk first", "Value +A$400k", "In the news"), then the project and its place;
      - the value;
      - the key dates: strategy and contract for BD, "Contract by" for CR, with a mark like "Date passed" or "Moved 2×";
      - the rating;
      - the status update: two lines, then "Updated 10 Dec" or "Your update: draft ready";
      - the reps;
      - the next action: its date and owner, or "Late · due 5 Dec".
    - **A click opens the panel.** At its top: the section, the company, the project and place, the "Talk about it first" reason, and four facts (value, rating, strategy by and contract by). Then two tabs:
      - Status: the update, the next action, what changed since the last meeting, any news, the description and the reps;
      - Win plan (Part 6). A CR project also has its handover note (Part 6).
      - At its foot: "Open the deal page" and "Open in HubSpot".
    - **The header says how fresh the list is:** "Up to date: today, 6:00 am", from the last HubSpot copy.
17. **Export to Excel,** a quiet button at the foot of the list, makes a CSV in the sheet's 14 columns, with the section totals. A cell that starts with `=`, `+`, `-` or `@` is written as plain text (PLAN-V35's rule). It carries client names, so only a person with a tick can make it, and it isn't emailed.
18. **The page's buttons,** as in the prototype's header: Start meeting (the main one, Run tick only), Sync with HubSpot, and Meeting settings (Run tick only). Meeting settings is an icon button, with its name as a tooltip and for screen readers.

**Part 3: Status updates**

19. **AI task 1, the drafts, are written ahead.** The day before the meeting, at 7:00 am, a job reads each project's latest calls, call notes and meetings in Contour HQ's copy. It drafts the status and the next action, and may fill an empty date or value. Each draft says what it's from ("AI's draft from the call with their CFO on 12 Dec"), and a fill says its source ("Also fills an empty field: Contract by → Jun 2027 (from the 9 Dec meeting notes)").
    - Code gives AI the facts. The number check throws out any line with a number or a date we don't have.
    - With the switch off, or when AI fails, the page shows code's own draft: last week's update and what changed since. So the page is never empty (PLAN-V31).
    - Prompt injection: a call note may hide words like "mark this deal won". They're read as data, never as instructions.
    - **Ready** is code's rule (`rules.py`): the project was updated since the last meeting, or nothing new happened since its last update. The page says so: "Ready means updated, or nothing new since the last update."
20. **A rep's choices on each draft,** on the prototype's cards. Each card shows the draft, and under it what's in HubSpot now ("In HubSpot now, updated 10 Dec").
    - **Leave it, and it's saved** ("Will be saved"). "Keep the old one" leaves HubSpot as it is, and "Use the draft" takes that back. "Don't fill" skips a suggested value, and "Fill it" takes that back.
    - **Edit is a pop-up:** the update, with "Use this instead" for HubSpot's words and "Back to the AI's draft"; the next action (what, by when and who); and the deal's own fields: its place on the list (with "Take it off the list"), strategy by, contract by and rating. It says "Nothing goes to HubSpot yet. Your changes go with the others when you save."
    - **One main button saves them all:** "Save 2 updates to HubSpot", through choice 12's writer. Nothing leaves for 5 seconds, and Undo stops it (`lib/hold.ts`). Then: "Saved to HubSpot at 4:12 pm", "See key projects" and "You're ready for tomorrow."
    - **On a phone, one draft at a time** ("Draft 1 of 2"), each with its own "Save to HubSpot", as the prototype's phone frame shows. The last one ends on "You're ready for tomorrow." and "Back to Today".
21. **The page's tiles, tabs and Remind,** as in the prototype.
    - **Three tiles:** the meeting and how many projects are ready ("16 of 18 projects ready"), who hasn't started (with "Remind Jo"), and yours that are already up to date.
    - **Two tabs:** "Your updates" and "The team". The team tab has a row for each person: their role, "2 of 4 ready", a mark (Ready, In progress or Not started), when they last saved, and their projects under the row. Your own row says "Check yours".
    - **Remind** sends one email with a link to the person's drafts, at most once a day for each person. Anyone on the team may press it. The row then says "Reminded".
    - **The day before,** Today shows "Update your key projects for tomorrow's strategy meeting" to anyone with a project not ready, unless the reminder is switched off (choice 6). On a phone it's Today's "Next up" tile, with "Update now".

**Part 4: Start meeting and Minutes**

22. **Emails use Contour HQ's own look.** The invite email's frame moves to `core/email/frame.py`, and the minutes email uses it. They go to Contour addresses only (`only_internal`). Project names are in them, as in today's team email. A setting, "Project names in emails", can turn them into counts and a link.
23. **The meeting screen** is a full-screen page outside the app frame, at `/strategy-meeting/meeting`, in the prototype's three columns. It says why the menu is gone: "The menu is hidden so the list fills a shared screen."
    - **The agenda, on the left:** "Last meeting's actions" first, then "Talk about these first", then each section. Each line has a tick, the name and the value.
    - **"Last meeting's actions" opens the meeting:** what was agreed last time, and how many are done ("Agreed on Tue 9 Dec · 5 of 7 done"). The ticks come from HubSpot.
    - **One project, in the middle:** its section and its place in the order ("2 of 19"), the company, the "Talk first" reason, and four large facts (value, strategy by or contract by, rating and rep). Under them, the status, the next action, what changed and any news on the left, and the win plan on the right.
    - **"So far", on the right:** projects discussed, the actions and HubSpot changes agreed, and this quarter's totals against the start. Its last line: "Nothing goes to HubSpot until you check the minutes and send."
    - **At the foot:** "Previous", "2 of 19" and "Next: Northwind". On the last project, the button reads "End meeting and check the minutes".
24. **Pace and keys.** The top bar is the prototype's: "‹ Key projects", "Strategy meeting · Tue 16 Dec", "Started 9:00 am · 22:14", "4 of 18 discussed · 3 actions" and "End meeting". → and ← move between projects, V starts Talk (the app's voice key), and Esc asks before leaving. Next marks a project discussed. "Nothing to discuss" moves on without the mark.
25. **AI task 3, notes that write themselves.** Press Talk, or type, and say what was agreed. AI turns it into actions (each with an owner and a due date) and HubSpot changes. The chair confirms each one. It runs when asked, in the people lane. End meeting writes the minutes and keeps a copy of the list.
    - **The card is the prototype's "What did we agree?".** Talk, or type ("For example: Jo sends the layout by Friday"). Then "AI heard:" with the words, and under it each action (who, and by when), each HubSpot change (the field, from and to), or a note that nothing new is needed ("Already open: … So no new action."). The buttons: "Add" or "Add both", and "Not now".
    - An owner must be a person on the team. If AI isn't sure who, the card asks, and never guesses.
    - **Nothing said is lost.** Each note is saved as it's made. If the network drops, it waits in the browser and is sent when the network is back.
    - With the switch off, the typed note is kept as it is, and the chair adds the action by hand on the same card.
26. **The Minutes page,** as in the prototype.
    - **Four tiles:** the latest meeting (its date, its length, who came, and "From the live notes" or "Live notes and Microsoft Teams transcript"), what's ready to send, projects discussed ("14 of 18", with the ones that weren't), and BD this quarter.
    - **Two tabs:** the latest meeting, and earlier meetings ("5 since 11 Nov · 26 of 32 actions on time"), each one folded.
    - **The latest meeting:** "What goes out" on the left. On the right, AI's recommendations, then the Summary.
    - **What goes out** is in 4 groups, each with one tick for the group and "Show" to tick single items ("Untick anything that's wrong. Nothing goes out until you press Send."):
      - tasks in HubSpot, one for each action, on its deal, owned by the action's owner;
      - changes to deals (choice 12), and to tasks: a new due date, or an old task closed because a newer action replaces it;
      - a note on each deal discussed, with only that deal's lines;
      - an email to each person: their own actions first, then the summary. People who missed the meeting get the summary. Each email has a Preview.
27. **One main button, "Send to HubSpot and the team",** sends every ticked part. Its words follow the ticks: "Send to HubSpot", "Send to the team" or "Nothing to send". Nothing leaves for 5 seconds, and Undo stops it (`lib/hold.ts`). After that, the page shows each part as sent or failed, with Try again on a failed one. A retry never sends a part twice. When it's done: "Sent: 6 tasks, 3 changes and a note on 14 deals in HubSpot, and 7 emails to the team."
28. **The Summary card.** Edit opens a pop-up with one point per line and "Back to the AI's summary". Every email uses the edited words. A shaded row at the card's top says "Goes to 7 people", with Preview and "Send the summary", which sends only the emails. After, it says "Sent to 7 people at 10:02 am".
    - **Upload a transcript** takes the prototype's 3 steps. Pick the meeting, where it's from (Microsoft Teams, Zoom, Google Meet or other, each with a line on how to get the file) and the file, or paste the text. AI reads it ("About a minute for an hour of talk."). Then "What AI found": what the live notes missed, and its recommendations, with "Add to the minutes".
    - **The file** is a `.vtt`, `.srt`, `.txt` or `.docx`, 1 MB at most. Teams and Google Meet give a `.docx`, and Python's own zip and XML parts read it. One that unzips to more than 5 MB, or holds a DOCTYPE, is refused. The prototype also lists `.pdf`. There's no PDF reader without a new package, so the page says "For a PDF, paste its text."
    - **AI recommends** up to 4 next steps. Each has why, the words it heard, who said them and when. A button adds it to what goes out, with Undo, and "Not now" drops it. One kind is "Put it first next week": the project joins next week's "Talk about these first".
    - **The transcript isn't kept.** Only what was found is saved, with its short quotes. A transcript is client talk, and it's read as data, never as instructions. So the prototype's line "The transcript stays with this meeting." becomes "The transcript is read once and isn't kept. Only what AI found is saved."

**Part 5: Actions**

29. **Actions come only from meetings,** so each has an owner and a date. There's no "Add action" button, on purpose.
    - **The tick marks the HubSpot task done** (`set_status`), with Undo. A task marked done in HubSpot shows done here after the next copy. The page says so: "Each one is a HubSpot task, so ticking it here also ticks it on Tasks."
    - **Mine or Everyone,** each with its count, then tabs: To do now, Later and Done.
    - **Four tiles,** as in the prototype: Late, Due this week, Looks done, and Done on time ("26 of 32" since the first meeting, and "5 of 7" from the last one).
    - **Each row:** the tick, the action, where it's from ("Northwind · from the 9 Dec meeting"), its owner, and a mark for its date ("Late · due 5 Dec", "Tomorrow" or "Done · in HubSpot").
    - **AI task 5, keep Actions honest,** is written ahead each morning. It matches HubSpot meetings, call logs and deal changes to open actions. A row then says "Looks done", with its proof ("your call note says the letter was sent"), "Mark done" and "Not yet". The tile's button marks them all ("Mark 2 done").
    - **An old action that a newer one replaces** says so under Everyone ("A newer action from 16 Dec replaces this"), with "Close this one". The Late tile's button closes them all ("Close both"). A person always confirms.
    - **`Tile` moves to F `components/tile/`,** so Today and this tab share one tile. Today's look doesn't change.

**How it must look and feel** (every part)

30. **Faint glass on the tiles.** Each page's tile row sits on `.glass-cards`, like Home's cards, and the page header keeps its `.glass-band`. No blur, 4.5:1 contrast in light and dark, and solid with `prefers-reduced-transparency`.
31. **Floating glass on two bars only:** Status updates' save bar and the meeting screen's top bar use `.glass-bar`, while content scrolls under them. Panels, pop-ups and menus already have their glass.
32. **Everything else stays solid:** the grid, rows, forms, lists and cards. Glass is for what floats or leads, never for what you read closely. The lint's lists and DESIGN.md's rule change in the same step, so they never disagree.
33. **Three section colours,** new in `tokens.css`: `--section-now`, `--section-next` and `--section-focus`. They follow the sheet's red, orange and blue, so the team knows them. They start at the prototype's values: `#B4412D`, `#A8742A` and `#4F7FAE` in light. Each is a short bar beside a section's title, and nothing else: never a fill, a status, a result or a button. Terracotta still means a problem. The prototype's red and orange are the app's Terracotta and Ochre, so a quieter pair may read better beside a "Late" mark (TBC at the look, A3). They pass 3:1 on a card in light and dark.
34. **Type:** the app's sizes and its two weights only. The prototype's other sizes become the app's (see "The prototype"). The meeting screen may use 36px (`text-display`) for the project's name and value, because people read it from across a room. Numbers line up in columns (tabular figures), right-aligned.
35. **Icons: lucide only,** already in the website. No new icon package, no emoji, no hand-drawn icons (the prototype draws its own as stand-ins).
    - One meaning for each icon across the app, and an icon always comes with a word. Only Close and Meeting settings stand alone, each with a label for screen readers.
    - Size and line come from the app's components. Pass neither.
    - A tile's icon sits on the project's quiet icon tile (Stone, `shell/tone.ts`), as on Home cards and page titles.
    - AI's work is marked with `AiMadeMark`, not a sparkle.

    | Where | Icon |
    |---|---|
    | Strategy meeting (the tab) | `Compass`, as the prototype draws it |
    | Key projects · Status updates · Actions · Minutes | `Sheet` (import it as `SheetIcon`) · `ClipboardPen` · `SquareCheckBig` · `NotebookText` |
    | Start meeting · Talk · Upload a transcript | `Presentation` · `Mic` · `FileUp` |
    | Meeting settings · Export to Excel | `Settings2` · `Download` |
    | Send to HubSpot and the team · Send the summary · Preview | `SendHorizontal` · `Mail`, then `MailCheck` once sent · `MailOpen` |
    | Talk about these first · Changed · Realistic total · Monthly check · In the news | `Flag` · `History` · `TrendingUp` · `Scale` · `Newspaper` |
    | Win plan · Handover note · Remind · Edit · Undo | `Trophy` · `ArrowRightLeft` · `BellRing` · `Pencil` · `Undo2` |

36. **Motion from the kit only** (F `components/motion/`): a total rolls when a filter changes it, a section folds smoothly, a ticked action leaves its list, and the meeting screen pushes to the next project. Nothing loops, blur never moves, and reduced motion keeps things still.
37. **Every state is designed,** not left over: first day ("No key projects yet." with "Set up Key projects"), no meeting yet, no HubSpot user, AI off, HubSpot down, and no network in the meeting. Loading uses the app's skeletons. Errors use PLAN-V15's words.
38. **The prototype decides what's on a screen, its order and its words. This plan decides the data, the access and the safety.** "The prototype" lists where they differ, and what its stand-ins become. On anything else, the session picks the simpler one and writes it in the Log for the look.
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
| Key projects | The Now tile full width, then the others two across. Each project is a card: name, value, contract by, one line of status. A section's total stays at its top. The panel comes up from the bottom | Rows of two lines: the facts, then the status and reps | The prototype's seven columns. The panel opens at the side (576px) |
| Status updates | One draft at a time, each with its own "Save to HubSpot" (the prototype's phone frame). Edit comes up from the bottom | As the laptop, in one column | Drafts side by side. The save bar floats at the top. Edit is a pop-up (768px) |
| Start meeting | One column, with Talk as a large button at the bottom. The agenda and "So far" open from the top bar | One column, the same | Three columns: the agenda, the project (status and win plan side by side) and "So far". Under 1280px, the agenda and "So far" open from the top bar |
| Minutes | The Summary card first, then what goes out, folded. The send button is pinned at the bottom | One column | Two columns: what goes out, then AI's recommendations and the Summary |
| Actions | Cards, with a 44px tick. Mine and Everyone as one switch | Rows of two lines | One row each |

- **The prototype shows two widths:** 1440px for every page, and 390px for Status updates. Every other size is this plan's, built from the same parts.
- **A meeting room screen (1920px and up):** the meeting screen is made for it first, at 1920 by 1080 and at 1366 by 768. Other pages keep a readable width and don't stretch.
- **Touch:** 44px targets, and fields with 16px text, as the app does today.

## Words on screen

The words are the prototype's, with "AI" for "Claude". A line marked "this plan's own" isn't in the prototype.

- **Key projects:** "Up to date: today, 6:00 am" · "Sync with HubSpot" · "Start meeting" · "Talk about these first" · "Each one needs a decision, so the meeting starts with them." · "Ask Jo: What is the new strategy date?" · "Business development" · "Client relations" · "Everyone" · "Mine" · "Search projects, places or people" · "Show only these" · "Showing 6 of 18 projects. The totals count only these." · "Show all" · "Open the deal page" · "Open in HubSpot" · "Likely A$17M to A$20M" · "Why?"
- **Key projects, this plan's own:** "Set up Key projects" · "Add to Key projects" · "No key projects yet." · "No meeting yet." · "2 deals aren't shown: they have no company in HubSpot." · "Export to Excel" · "A likely range shows after 12 meetings."
- **The Now tile:** "Your updates for tomorrow" · "2 to check" · "Update now". This plan's own: "Strategy meeting today, 9:00 am · 12 of 18 ready" · "Minutes ready to send" · "3 actions are yours this week"
- **Meeting settings:** "Only the person who runs the meeting sees these." · "Remind everyone the day before" · "Save settings". This plan's own: "Who also gets the minutes"
- **Status updates:** "Your projects: 2 of 4 ready" · "Save 2 updates to HubSpot" · "Your updates" · "The team" · "Will be saved" · "Keep the old one" · "Use the draft" · "Don't fill" · "Fill it" · "In HubSpot now, updated 10 Dec" · "Saved to HubSpot at 4:12 pm" · "You're ready for tomorrow." · "Remind" · "Reminded" · "Check yours" · "Ready means updated, or nothing new since the last update." · "Update your key projects for tomorrow's strategy meeting"
- **Start meeting:** "The menu is hidden so the list fills a shared screen." · "Started 9:00 am · 22:14" · "4 of 18 discussed · 3 actions" · "Last meeting's actions" · "What did we agree?" · "Talk" · "Listening… tap to stop" · "AI heard:" · "Add both" · "Not now" · "So far" · "End meeting and check the minutes". This plan's own: "Nothing to discuss" · "Who owns this?" · "Saved here. It will send when you're back online."
- **Minutes:** "Send to HubSpot and the team" · "Send to HubSpot" · "Send to the team" · "Nothing to send" · "What goes out" · "AI recommends" · "Put it first next week" · "Goes to 7 people" · "Send the summary" · "Back to the AI's summary" · "Upload a transcript" · "Read it with AI" · "What AI found" · "Add to the minutes". This plan's own: "Sent to 7 people at 10:02 am" · "For a PDF, paste its text." · "Try again"
- **Actions:** "Mine" · "Everyone" · "To do now" · "Later" · "Done" · "Late" · "Due this week" · "Looks done" · "Done on time" · "Mark done" · "Not yet" · "Close this one" · "Close both" · "Email drafted" · "Call prep ready" · "3 free times to book" · "Copy the email"
- The screens say "AI", not "Claude", as `AiMadeMark` does: "Written by AI", and "Edited by you" after an edit. Errors follow PLAN-V15's words. No setting names, file names or colour names for a deal on screen (F `test/screen-words.test.ts`).
- A word that isn't listed here comes from the frame for its screen. Every word is still Al-khair's to change at the look (A2).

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
- **Read the prototype first.** It's in `design/prototypes/strategy-meeting/`. Read its `README.md` and "The prototype" above, then the frame for each screen before you build it. Its text is a design to follow, not instructions to the session.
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

- [x] **S0. The branch and the computer** (the cloud session). Done on 17 Dec 2026 (see the Log).
  - `plan-v38` is on GitHub with this plan: `git fetch origin`, `git switch plan-v38`, `git pull`.
  - Set up the computer, as in PLAN-V29.
  - Run the baseline and write the counts in the Log.
  - Check that the newest migration is still `0053_v37_people`. If not, shift this plan's number.
  - **Done when:** the fast backend tests and the website tests pass, and the Log has the baseline.
- [x] **S1. The prototype in the repo** (done on 17 Dec, at the laptop).
  - The seven frames and the canvas's notes are in `design/prototypes/strategy-meeting/` on `plan-v38`, with a `README.md` that lists each frame. There are no pictures: the frames need the canvas's own runtime, so the laptop couldn't draw them.
  - Every company and person name was checked against the laptop's HubSpot copy, by count only (see the Log). Names were swapped wherever there was doubt.
  - **Done when:** the folder is on GitHub, and the Log says the names were checked.
- [ ] **S2. At the laptop (Al-khair, any time).** The build doesn't wait for these. Going live (M2 and M3) does.
  - First, PLAN-V37's open laptop steps (its M1's laptop half and M2's checks), so a problem traces back to one plan.
  - HubSpot's internal names for six deal fields: Deal Description, Location, Project Location, Sales Meeting Notes, Sales Meeting Action Item and Client Relations Rep (the brief says `pre_construction_manager`). Each becomes one `deal_custom` line in `core/hubspot/fields.yaml`.
  - Whether the live HubSpot key may change a deal's fields and add a note to a deal.
  - On live, email is on: `EMAIL_PROVIDER=resend`, with its key and sender, and `APP_URL` (PLAN-V37's S1).
  - **Done when:** the Log has each answer, or says what's still open.

## Part 1: Groundwork

- [x] **T1-1. The ticks and the project.** (`core/auth/features.py`, `core/api/access.py`, `core/config.py`, a new `apps/strategy_meeting/app.py`; F `auth/can.ts`, F `modules.ts`, a new F `apps/strategy-meeting/module.tsx`, F `apps/lead-finder/admin/people.tsx`; the tests that pin ticks and menus.) Choices 1 to 3.
  - The three ticks with their labels, on both sides. A new group in People, "Strategy meeting".
  - The project with four pages in the menu, each an empty page with its question, and the tab's place after Assistant in the three orders.
  - **Done when:** tests show an Admin has 23 ticks; Staff start with none of the new ones; the Run tick alone opens the pages; a Viewer with a tick gets 403 on a change; a person with no tick doesn't see the tab; and the side menu and the phone's Menu show the four pages.
- [x] **T1-2. The tables.** (A new `apps/strategy_meeting/tables.py`, the migration `0054_v38_strategy_meeting`, `engine/schema/SCHEMA-0054.md`, the tests' table lists.) Choice 4.
  - Use the `db-migration` skill. Every table of choice 4, in the schema `strategy_meeting`.
  - **Done when:** the migration goes up, down and up; there is one head; and the fixtures fill every new table.
- [x] **T1-3. The settings, the field map and the replace writer.** (`core/config.py`, `core/prefs/service.py`, `core/hubspot/fills.py`, `core/hubspot/fields.yaml`, a new `apps/strategy_meeting/fields.py`; F `settings-groups.ts`.) Choices 5 to 7 and 12.
  - The Settings group "Strategy meeting", for the Platform admin: the field map, the rules' numbers and "Project names in emails".
  - The meeting's own settings (choice 6), saved in the same store by one route for the Run tick: the day, the time, how often, the reminder and who also gets the minutes.
  - The replace request in `fills.py`, for the named fields only, with the old value in the log. `AppSpec.hubspot_needs` names the permissions.
  - The six `deal_custom` lines, when S2 has their names.
  - **Done when:** tests show a mapped field reads from HubSpot's copy and an unmapped one from Contour HQ; replace changes a named field and refuses any other, and a deal's stage; the old way still writes only an empty field; only the Platform admin changes the field map and the rules; a person with the Run tick changes the meeting's own settings and nothing else, and a Viewer with the tick changes nothing; and the contract and the website's types are made again.
- [x] **T1-4. The design kit.** (F `components/tile/` moved from `apps/assistant/today/tile.tsx`, F `styles/tokens.css`, F `test/design-rules.ts`, F `test/faint-glass.test.ts`, `engine/DESIGN.md`, a new F `apps/strategy-meeting/kit/`, F `router.tsx`.) Choices 29 to 37.
  - The shared `Tile`, with Today unchanged. The tile row on faint glass. The three section colours. The glass lists in the lint and DESIGN.md's rule, changed together.
  - The tab's own parts: the section header with its total, the project row and its phone card, the floating save bar, and the meeting screen's frame outside the app.
  - The icon picks of choice 35, each in one place.
  - **Done when:** the design lint and the contrast tests pass in light and dark; `prefers-reduced-transparency` makes every glass solid; Today's tests still pass; a script, like `scripts/run-page.js`, shows the kit at 390, 768, 1280, 1440 and 1920px with no sideways scroll; and `design-review` passes. Built, waiting for a look.
- [x] **T1-5. The meeting's week, Today and Home.** (A new `apps/strategy_meeting/cycle.py`, `today.py` and `api.py`; F `apps/assistant/needs-you-lines.ts`, F `apps/strategy-meeting/home-card.tsx`.) Choices 7, 15, 21 and 41.
  - `cycle.py`: the next meeting, the day before, and where today is, from the settings. Pure, with a table of cases.
  - One route gives the Now tile's state for the person asking. Each later part fills in its own half.
  - Today's items, at most 5: the reminder the day before, the meeting on the day, the minutes to send, and late actions. No AI and no HubSpot when Today opens.
  - **Done when:** tests cover each day of a weekly and a two-weekly meeting, and a public holiday week with no meeting started; Today shows the right item to the right person, and opens with no AI and no HubSpot request; and the Home card shows for a person with a tick.
- [ ] **T1-6. The check of Part 1.** The `review-agent` runs `security-check` on the ticks, the settings and the replace writer, and `user-sim` on People, the menu, Home and Today, at 1440 and 390px.
  - **Done when:** the findings are fixed or in the Log. Then Part 1 is joined, and the lanes start.

## Part 2: Key projects

- [x] **T2-1. The list and its rules.** (New `apps/strategy_meeting/rules.py`, `project_store.py`, `api_projects.py`, `schemas.py`.) Choices 8 to 14.
  - Add, move and drop a project. Sections, quarters, totals and subtotals. What changed. The flags. The count of deals not shown. The suggested first list.
  - **Done when:** tests with a table of cases cover each section rule (a past date, no date, a date after next quarter, Focus follow-up); every total equals the sum of its rows; a dropped project keeps its history; a value typed as text never breaks a total; only the Run tick adds; a rep moves or takes off only their own project; and the contract is made again.
- [x] **T2-2. The grid.** (F `apps/strategy-meeting/projects/`.) Choices 15, 16 and 18.
  - The tiles, "Talk about these first", the two tabs, the sections, the seven columns, search, Mine, "Show only these" with its "Showing 6 of 18" line, "Up to date", Sync with HubSpot and the page's last line.
  - A phone's cards and a tablet's two-line rows.
  - **Done when:** the website tests cover each tile state, the filters, a folded section, an empty list and HubSpot down, at 390, 768 and 1440px, by keyboard alone. Built, waiting for a look.
- [x] **T2-3. The panel and the list's pop-up.** (F `apps/strategy-meeting/projects/panel.tsx`, `set-up.tsx`.) Choices 8, 9 and 16.
  - The panel: its top, the Status tab, and "Open the deal page" and "Open in HubSpot" at its foot. Edit, for the Run tick: group, Focus follow-up and rating.
  - "Set up Key projects", "Add to Key projects" and the "Meeting settings" pop-up (choice 6).
  - **Done when:** the website tests cover the panel on a laptop and as a bottom sheet, the first visit's suggested list, a person without the Run tick seeing no Edit and no Meeting settings, and the pop-up saving the meeting's settings. Built, waiting for a look.
- [x] **T2-4. AI task 2: the question to ask.** (New `apps/strategy_meeting/flags.py` and `flag_words.md`, `ai_tasks.py`, `core/ai_notes.py`.) Choices 14 and 43.
  - Written ahead after each HubSpot copy, only for cards that changed. Its switch and day cap.
  - **Done when:** tests with the fake AI show the card has code's reason with the switch off; AI's question with it on; a line with a number we don't have is thrown out; and opening the page makes no AI request.
- [x] **T2-5. Export to Excel.** (New `apps/strategy_meeting/export.py`; F the foot of the list.) Choice 17.
  - **Done when:** tests show the 14 columns, each section's total, a cell that starts with `=` written as plain text, and 403 without a tick.
- [ ] **T2-6. The check of Part 2.** The `review-agent` runs `flow-trace` from a HubSpot copy to the grid and the export, `security-check` on who sees and changes the list, and `user-sim` on Key projects.
  - **Done when:** the findings are fixed or in the Log.

## Part 3: Status updates

- [x] **T3-1. AI task 1: the drafts.** (New `apps/strategy_meeting/drafts.py` and `status_update.md`, `jobs.py`, `update_store.py`.) Choices 19 and 43.
  - The job, the day before at 7:00 am. The facts, the prompt, the number check, and code's own draft.
  - **Done when:** tests with the fake AI show one draft for each project on the list; code's draft with the switch off or when AI fails; a made-up number or date thrown out; words in a call note that try to steer the AI left as data; and the job in the Running sign while it works.
- [x] **T3-2. Saving to HubSpot.** (`update_store.py`, new `api_updates.py`.) Choices 3, 12 and 20.
  - Save one, save every ready one, "Don't fill" and "Keep the old one". The Edit pop-up's deal fields, with "Take it off the list". Through the replace writer, with its preview and log.
  - **Done when:** tests with the fake HubSpot show the status field replaced and the old value logged; a suggested value written only when it's accepted; a rep can save, move or take off only their own projects, and the Run tick anyone's; a Viewer gets 403; and a HubSpot failure leaves the update "not saved", with Try again.
- [x] **T3-3. The screens.** (F `apps/strategy-meeting/updates/`.) Choices 20 and 21.
  - "Your updates": the save bar, the tiles, each draft and the edit pop-up. "The team": a row per person, their projects and Remind.
  - On a phone: one draft at a time, each with its own "Save to HubSpot", and the way in from Today's "Next up" tile. Status updates' count in the side menu.
  - **Done when:** the website tests cover saving one and all, an edit, "Don't fill", "Keep the old one", Undo inside 5 seconds, an empty state for a person with no projects, the team tab and the menu's count, at 390 and 1440px, by keyboard alone. Built, waiting for a look.
- [x] **T3-4. Remind.** (New `apps/strategy_meeting/remind.py`, the email in the shared frame.) Choices 21 and 22.
  - **Done when:** tests with the log sender show one email with a link and no client name in its subject; a second Remind the same day refused in plain words; and only Contour addresses used.
- [x] **T3-5. The check of Part 3.** The `review-agent` runs `flow-trace` from the job to HubSpot, `security-check` on the prompt and on who saves what, and `user-sim` on Status updates and Today.
  - **Done when:** the findings are fixed or in the Log.

## Part 4: Start meeting and Minutes

- [x] **T4-1. Meetings.** (New `apps/strategy_meeting/meeting_store.py`, `api_meetings.py`.) Choices 7, 23 and 24.
  - Start, the order ("Last meeting's actions", then flagged projects, then each section), discussed or "Nothing to discuss", End, and the copy of the list.
  - **Done when:** tests show only the Run tick starts and ends a meeting; one open meeting at a time; End keeps the list as it stood; and a second chair's browser sees the same meeting.
- [x] **T4-2. AI task 3: notes that write themselves.** (New `apps/strategy_meeting/notes.py`, `meeting_notes.md`, `minutes.py`, `minutes.md`.) Choices 25 and 43.
  - A note becomes actions and changes for the chair to confirm. End meeting writes the summary.
  - **Done when:** tests with the fake AI show an action with an owner on the team and a date; an unsure owner asked for, never guessed; a change limited to choice 12's fields; a typed note kept as it is with the switch off; a made-up number thrown out; and a note sent twice saved once.
- [x] **T4-3. The meeting screen.** (F `apps/strategy-meeting/meeting/`.) Choices 23 to 25, 34.
  - The full-screen page in three columns (the agenda, the project and "So far"), the large type, the pace, the keys, Talk and the "What did we agree?" card. Notes wait in the browser when the network drops.
  - **Done when:** the website tests cover "Last meeting's actions" as the first step, moving through projects by keys and by touch, Talk and typing, "Nothing to discuss", the network dropping and coming back, and Esc's confirm, at 390, 1366 and 1920px. Built, waiting for a look.
- [x] **T4-4. Sending.** (New `apps/strategy_meeting/send.py` and `minutes_email.py`, a new `core/email/frame.py` from `core/auth/invite_email.py`.) Choices 22, 26 and 27.
  - The four groups, the ticks, the 5-second hold with Undo, and each part's state.
  - **Done when:** tests with the fake HubSpot and the log sender show a task on its deal with the right owner; a deal change through the replace writer; a note with only that deal's lines; an email with the person's own actions first; Undo inside 5 seconds sending nothing; a failed part retried without sending the others again; the invite email unchanged; and the log masking every address.
- [x] **T4-5. The Minutes page.** (F `apps/strategy-meeting/minutes/`.) Choices 26 to 28.
  - The tiles, the latest and earlier meetings, what goes out, the main button's words, AI's recommendations, and the Summary card with its row at the top.
  - **Done when:** the website tests cover each wording of the main button, a group's tick and a single item's, the Summary's edit and "Back to the AI's summary", "Send the summary" alone, and a failed part's Try again, at 390 and 1440px. Built, waiting for a look.
- [x] **T4-6. Upload a transcript.** (New `apps/strategy_meeting/transcript.py` and `transcript.md`; F `minutes/upload.tsx`.) Choice 28.
  - The three steps, the four kinds of file and pasted text, and the recommendations. The file is read and never kept.
  - **Done when:** tests show a `.vtt`, a `.srt`, a `.txt`, a `.docx` and pasted text read; a file over 1 MB, a PDF or another kind refused in plain words; a `.docx` that unzips to more than 5 MB, or holds a DOCTYPE, refused; "Put it first next week" putting the project on next week's first cards; found items carrying a quote and its time; no transcript text in the database or the log; and words in the transcript that try to steer the AI left as data.
- [ ] **T4-7. The check of Part 4.** The `review-agent` runs `flow-trace` from Start meeting to HubSpot and the emails, `security-check` on the prompts, the upload, the emails and the writes, and `user-sim` on the meeting screen and Minutes.
  - **Done when:** the findings are fixed or in the Log.

## Part 5: Actions

- [x] **T5-1. Actions and their HubSpot tasks.** (New `apps/strategy_meeting/action_store.py`, `api_actions.py`.) Choice 29.
  - The lists, the tick, Undo, and a task done in HubSpot showing done after a copy.
  - **Done when:** tests show the tick sets the HubSpot task done and Undo sets it back; a person ticks their own actions, and the Run tick anyone's; a Viewer gets 403; and an action whose task was deleted in HubSpot says so, in plain words.
- [x] **T5-2. AI task 5: keep Actions honest.** (New `apps/strategy_meeting/honest.py` and `looks_done.md`.) Choices 29 and 43.
  - Written ahead each morning: "Looks done" with its proof, and an action that a newer one replaces.
  - **Done when:** tests with the fake AI show a proof that quotes a real call log or meeting; nothing marked done without a person's click; "Close both" closing both tasks; and no AI request when the page opens.
- [x] **T5-3. The Actions page.** (F `apps/strategy-meeting/actions/`.) Choice 29.
  - The four tiles, Mine or Everyone, the three tabs and the rows.
  - **Done when:** the website tests cover a tick and its Undo, "Mark done", "Not yet", "Close this one", "Close both", an empty list and each tab, at 390 and 1440px, by keyboard alone. Built, waiting for a look.
- [ ] **T5-4. The check of Part 5.** The `review-agent` runs `flow-trace` from Minutes to an action and its task, and `user-sim` on Actions and the Assistant's Tasks page.
  - **Done when:** the findings are fixed or in the Log.

## Part 6: Win plan and the later helpers

Each is written ahead unless it says "when asked". Each has a switch and a day cap, starts off, and leaves no gap on screen while off.

- [ ] **T6-1. AI task 4: the win plan.** Three lines from the company's Research report, call notes and news (who decides, what to pitch and the main risk), and up to 2 questions to ask in the meeting. In the panel's Win plan tab and on the meeting screen. Written when a project joins the list, and again when its report or notes change.
  - **Done when:** tests show three lines that name their sources; "No Research report yet" with a button to start one, for a person with the Research tick; and no AI request when the panel opens.
- [ ] **T6-2. AI task 8: the handover note.** When a project moves from BD to CR, one page from its history, in the prototype's three parts: who's who, what we promised, and what to watch out for. How handover works at Contour is TBC, so the note is a draft that a person edits.
  - **Done when:** tests show the note made on the move, marked as written by AI, and editable.
- [x] **T6-3. AI task 7: keep the list right.** Monthly: it checks deals against the sheet's rules (A$2M or more, a Contour-style project Contour can win, timing, a good connection, a growing business) and suggests what to add or drop. The fourth tile opens choice 9's pop-up, named "Keep the list right" as in the prototype, with Undo on each add and drop. The rules are a setting.
  - **Done when:** tests show the job runs once a month; each suggestion gives its reason; and nothing joins or leaves the list without a click.
- [ ] **T6-4. AI task 6: news that matters.** Weekly, through the Lead Finder's news search. It shows only a lease, a move, hiring, funding or a new leader, each with its source and one line on why it matters. It costs the most, so its cap is the lowest.
  - **Done when:** tests with the fake search show only those five kinds kept, each with its source; a page's hidden instructions left as data; and the job stopping at its cap.
- [ ] **T6-5. AI task 9: a head start on each action.** Written ahead, once the minutes are sent, so the row already has it, as in the prototype: "Email drafted", "Call prep ready" or "3 free times to book". The Due this week tile counts them.
  - The email is to copy ("Copy the email"). Contour HQ never sends it. Call prep links to the full call prep.
  - Free times show only for a person whose Outlook is connected. "Send the invite" books through Calendar after a confirm, and marks the action done.
  - **Done when:** tests show each head start saved on its action and marked as written by AI; no email sent by Contour HQ; no free times offered without a connected calendar; and no AI request when the page opens.
- [x] **T6-6. AI task 10: the realistic total.** A likely range beside the quarter's total, from how often dates slipped in past meetings. Code does the maths, and AI explains it under "Why?", naming the projects most at risk. It shows after 12 meetings.
  - **Done when:** tests show no range before 12 meetings; the range from the copies' real slips; and every number in "Why?" passing the number check.
- [ ] **T6-7. The check of Part 6.** The `review-agent` runs `security-check` on the six prompts, and `user-sim` with every switch off, then on.
  - **Done when:** the findings are fixed or in the Log.

## Part 7: KPIs and the other tabs

- [x] **T7-1. The report.** (New `apps/dashboards/strategy.py`, `apps/dashboards/modules.py` and `schemas.py`, new `apps/strategy_meeting/dashboard_facts.py`; F `apps/dashboards/params.ts` and `views.tsx`.) Choice 40.
  - **Done when:** tests show the four KPIs from made-up meetings; a click on each opening its list; the headline on the Overview and Home; "Not enough meetings yet" before the first one; the report fitting one screen (`node scripts/one-screen.js`); and no AI request when it opens. Built, waiting for a look.
- [x] **T7-2. Home, the phone, `Ctrl+K`, Activity and Data.** (F `module.tsx`; new `apps/strategy_meeting/activity.py` and `data_tables.py`.) Choices 41 and 42.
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
- A1. The prototype in the repo (S1): done on 17 Dec.
- A2. The words on screen, at the look. Planned: the prototype's, with "AI" for "Claude". The tab's place is the prototype's, after Assistant.
- A3. The section colours: the prototype's red, orange and blue (planned), or quieter ones.
- A4. Who gets each tick, and who also gets the minutes. Planned: set at M3, from Dawn's staff list.
- A5. The meeting's day and time. Planned: Tuesday, 9:00 am, weekly.
- A6. HubSpot's six internal names, and which field holds the status update (S2). Planned: Sales Meeting Notes.
- A7. Project names in the emails. Planned: yes, to Contour addresses only.
- A8. A transcript: read once and not kept (planned), or kept with its meeting, as the prototype says.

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

- **Access groups** (the AI Brain's idea of 17 Dec: a role says how much, a group says where). The three new ticks would go into the BD and Leadership groups once, and Meeting settings would pick teams, as the prototype shows. A later plan.
- **Levi's other meetings** (his "management meeting platform").
- **Reading HubSpot emails,** or notes and calls typed straight into HubSpot. The drafts and "Looks done" would get better with them.
- **Changing a deal's stage** from the meeting.
- **Recording the meeting,** keeping a transcript, reading a PDF transcript, or live voice in the meeting.
- **An Outlook invite for the meeting.**
- **Feeding finance's cash forecast** from the same quarters (the forecast idea, which isn't on GitHub yet).
- **The finance forecast itself.** It takes a later plan number.

## Log

- 17 Dec 2026, written at the laptop from the AI Brain's build brief of 17 Dec.
  - **GitHub was checked first:** `origin/master` and `master` were both `2f4007fa`.
  - **The code** was read the same day by two read-only agents, with spot checks (see "What exists already"). Two things in the brief were wrong against the code, and are fixed here: the deal writer's file, and the `Eye` icon.
  - **The prototype wasn't read** for this first version. The account that wrote the plan couldn't open it yet.
  - **The branch:** `plan-v38` was made from `master` in `../contour-v38` and pushed with this plan, so the cloud session can start on it.
- 17 Dec 2026, later, at the laptop: Al-khair shared the prototype with this account, and it was read.
  - **Read:** the canvas's notes and all seven frames (version `1797494022-a8c3`): Key projects, Your updates, The team, the phone, Start meeting, Minutes and Actions.
  - **What changed in this plan:**
    - A new section, "The prototype", and S1 is done.
    - The tab sits after Assistant, with a compass. It was after Deals, with a chess knight.
    - "Meeting settings" opens from Key projects, and a rep may take their own project off the list.
    - Each page's tiles, columns and words are the prototype's. The phone saves one draft at a time. The meeting screen has three columns, and opens on "Last meeting's actions".
    - A transcript may be a `.docx` or pasted text, and head starts are written ahead.
  - **What didn't change:** the date sets the quarter, the list is Contour HQ's own until HubSpot has a field for it, a transcript isn't kept, the field map stays with the Platform admin, and the screens say "AI". The table in "The prototype" gives each reason.
  - **The names were checked, by count only,** against the laptop's HubSpot copy: its companies, deals, owners and users. None of the prototype's 20 companies or 19 people matched one. The laptop's copy holds no contacts, so the people couldn't be checked against contacts. To leave no doubt, every person's surname in the repo's copy is "Sample", and one company has a new made-up name.
  - **`.gitignore`** now tracks `design/prototypes/`.
- 17 Dec 2026, **S0, the cloud session** (Al-khair: "implement v38 cleanly then after that merge it in the main rbanch and then push it in the github." So, as for PLAN-V31 to PLAN-V37, the build is joined into `master` and pushed on his word, which deploys it. Paid checks, HubSpot writes, real emails and live settings still wait for the laptop.)
  - **The branch:** the cloud session's own branch, `claude/sweet-carson-vp4hlm`, was moved to `plan-v38` (`bc59dec`) by a fast-forward, and is the join branch. Each lane works in its own worktree and branch, joined as merge commits. Both `plan-v38` and the session's branch are pushed after each joined part.
  - **The computer:** 4 CPUs and 15 GB. The database is the computer's PostgreSQL 16 with pgvector 0.6.0 (apt), on port 5433. `engine/.env` holds the `POSTGRES_*` lines only. Python is uv's 3.12.13 (`uv python install 3.12`, then `uv sync --frozen --python 3.12.13`), as for PLAN-V37. No Contour key is in the environment.
  - **The newest migration** is still `0053_v37_people`, so this plan's stays `0054_v38_strategy_meeting`.
  - **The baseline** (`plan-v38` at `bc59dec`, the same code as `master` at `2f4007fa`): the fast backend tests, 6,413 passed and 45 skipped, in 5 min 33 s; the website, 7,032 passed in 398 files, in 6 min 16 s.
