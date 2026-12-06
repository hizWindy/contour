# Today, Tasks, the voice and the phone: plan, version 33

This plan builds the five changes on Al-khair's list of 6 Dec 2026:
1. **Even gaps in the side menu.** Every row sits the same distance from the next.
2. **A more patient command voice.** It waits longer before it stops listening. Done (Enter) is there but never needed, and the review card listens while it is open, so "send it" sends.
3. **A Tasks page** in the Assistant, beside Today: Today, Tasks, Meetings, Call logs.
4. **Today as a bento,** with one big "Next up" tile first.
5. **A phone Home in the GoTyme style:** one big number, three big buttons, a row for each part with a status line, and the menu at the bottom.

One Claude Code session on the web builds it from top to bottom, on `plan-v33`. The mic test, paid checks, real-data checks, merging and deploying wait for Al-khair at the laptop.

**TBC** means to be confirmed.

- **Status:** drafted on 6 Dec 2026 at the laptop, from the AI Brain's notes of 6 Dec. Checked against the code on `master` (`640cde3e`, PLAN-V32 built). Built on 6 Dec 2026 in a cloud session, on `plan-v33`, and joined into `master` and pushed the same day, on Al-khair's word (a push to `master` deploys; the deploy check waits for the laptop). See the Log.
- **Built by:** one Claude Code session on the web (claude.ai/code), for Al-khair Pama, like PLAN-V32. **Signed off by:** Al-khair, for the code and every screen. Levi confirms what is marked **TBC with Levi**.
- **Last updated:** 6 Dec 2026.
- **Progress:** Before the build: 1 of 2 (S1 waits for Al-khair and Levi). Parts 1 to 5: 22 of 23 (T2-6's mic test waits for the laptop; the screens wait for a look). M1 to M4: 1 of 4 (M4 is done; `master` moved and was pushed, and M1's and M2's laptop checks and M3 wait).
- **Sources:**
  - The AI Brain's notes of 6 Dec 2026. Their words are copied here, so the cloud doesn't need them:
    - the decisions "Command voice: a longer pause, Enter optional (PLAN-V33)", "A Tasks page inside the Assistant", "Today and Tasks: build them like the design draft" and "The menu: tabs close and balanced";
    - the ideas `today-as-a-bento-next-up-first-with-context` and `phone-home-in-the-gotyme-style-big-actions-status-rows-menu`;
    - the chat `2026-12-06-contour-command-voice-pause`.
  - Two mockups, both private, with made-up data. This plan writes down what the build needs from them.
    - Today and Tasks, on a laptop and a phone: https://claude.ai/artifact/FrvRovC1WoXL8Jxn2sTGwZ. It was made from another of Al-khair's Claude accounts on 6 Dec, so only that account can open it.
    - The phone Home: https://claude.ai/artifact/4DrXPNVBxxidBXNZkJk6xD.
  - Two GoTyme screenshots Al-khair shared on 6 Dec (a Philippine bank app's home screen). Only their layout is used.
  - The code on `master` (`640cde3e`), read on 6 Dec by three read-only agents, with spot checks (see "What exists already").
- **Comes after:** [PLAN-V32](PLAN-V32.md) (Research and Deals, made clear), built and pushed on 5 Dec.
- **What this plan changes in earlier plans:**
  - **The name.** PLAN-V33 was kept for the command voice alone. On Al-khair's word (6 Dec) it holds all five changes, and the voice is Part 2.
  - **PLAN-V22 choice 13** (Speak pinned at the bottom of Today on a phone) stays. Today's new phone layout keeps it.
  - **DESIGN.md, "Screens", Phone:** the menu moves to the bottom on a phone (Part 5).
  - **Live voice** (PLAN-V28) stays switched off. Nothing here changes its code.

## What it does

**Part 1: Even gaps in the side menu.** The Assistant and the Lead Finder join the main list, so every row is 2px from the next (4px on a touch screen). Their pages stay indented under them. The bigger gap stays only before "To be developed" and the Admin row.

**Part 2: A more patient command voice.**
- **A longer pause.** A tapped V waits about 2 s after a short command before it stops. It waits about 4 s once the talk passes about 10 words, or ends on a joining word like "with". Today it waits 1.2 s and 3 s.
- **Done, never needed.** While you talk, the bar shows Done with its key, Enter. It ends the talk at once.
- **Hold V for full control.** Nothing ends the talk until you let go.
- **The card listens while it is open** (today for 5 s). "Send it" sends. Enter stays as a backup.

**Part 3: A Tasks page.** All your open tasks of any date, in five groups: Overdue, Today, This week, Later and No date. Filters: Mine, My team and Assigned by me, and Calls, Emails and To-dos. A search, "Done lately" with "Open again", and a side panel for the task you pick.

**Part 4: Today as a bento.** One big "Next up" tile first, with context: the last contact and the deal. Then Your day, Tasks, Waiting on you, My week, and Worth a call this month. A "Since yesterday" line sits under the greeting.

**Part 5: A phone Home in the GoTyme style.** On a phone (under 640px): "4 things need you today" as one big number, three big quick actions, one row for each part with a status line, and the menu at the bottom. The laptop and tablet stay as they are.

## Why

- **The side menu (Al-khair, 6 Dec):** the tabs should be "close and balanced". Today the Assistant and the Lead Finder sit 24px from the rows above them, against 2px between the others.
- **The voice (Levi, 20 Nov and 2 Dec):** too many clicks, and in his 20 Nov test the bar stopped hearing him mid-instruction. A longer pause cuts fewer long instructions, and no one has to press anything. Enter or a held V gives control to whoever wants it.
- **Tasks (Al-khair, 6 Dec):** Today shows only open tasks due in the next 7 days. Later tasks, done tasks, a teammate's tasks and a search have no home.
- **Today (Al-khair, 6 Dec):** Today is "not nice and not intuitive". It is a stack of lists with the same weight, so there is no place to start. Home's bento works, so Today should answer "what do I do now?" in a second.
- **The phone (Al-khair, 6 Dec, after two GoTyme screenshots):** the menu button at the top left is the hardest spot for a thumb. GoTyme's home shows at a glance what you can do: big actions first, then rows that each say where things stand.

## Go signals

| Say | Where | What it does |
|---|---|---|
| `implement v33` | a cloud session | S0, then Parts 1 to 5 in order, from the first step that isn't ticked |
| `merge v33` | the laptop | the checks the cloud can't run (the mic test, the full suite with the memory model, `npm run build`), the `merge-check` skill, then `master` moves to `plan-v33`. No push |
| `deploy v33` | the laptop | pushes `master`, which deploys, then checks live (M2 and M3) |

- Saying `implement v33` is Al-khair's word for S0, and for pushing `plan-v33` to GitHub after each step. Never `master`.
- **A push to `master` deploys the live site** (since 1 Dec 2026). So a merge never pushes. The push is the deploy.
- Paid steps, real-data checks, HubSpot writes and changes to live settings wait for his own words, at the laptop.
- Each screen waits for his look. The session marks it "built, waiting for a look" and carries on.

## Decided in chat (6 Dec)

1. **One plan for all five changes,** in five parts, built in order.
2. **Tasks lives inside the Assistant,** beside Today: Today, Tasks, Meetings, Call logs. It is not a tab of its own. No new access tick: anyone who sees the Assistant already sees their tasks on Today.
3. **Today and Tasks follow the design draft.** Al-khair approved it on 6 Dec. Today stays the short "do now" list, with "See all tasks".
4. **The voice's direction** (agreed 6 Dec): a longer pause, Done that is never needed, hold V for full control, and "send it" on a card that listens while it is open. All numbers are TBC at a test with Levi.
5. **The side menu:** the same gap between every row.
6. **The phone Home copies GoTyme's layout, not its look:** Contour's colours and font, and one Navy button.
7. **The design rule for all five:** clear and easy to see, on the web and on a phone.

## Words used here

- **Bento:** a page of tiles of different sizes, each answering one question, like Home on a laptop.
- **Next up:** Today's first tile. It shows the one most urgent thing, picked by fixed rules, with no AI.
- **Pause:** how long the voice waits in silence before it ends a talk by itself.
- **Sheet:** a panel that slides up from the bottom of a phone.
- **Status line:** a row's one fact with its number, like "**2 deals** need a next step".
- **Bottom bar:** a bar a phone page pins at the bottom for its main action, like the company page's "Prep a call".

## What exists already (so nothing is built twice)

Read on 6 Dec 2026 on `master` (`640cde3e`). Backend paths are from `engine/backend/`, website paths (marked F) from `engine/frontend/src/`.

**The side menu** (F `shell/app-sidebar.tsx`)
- Home comes first, then each project with one page as a plain row: Reporting, Companies, Research and Deals. Each project with more pages is drawn as its own group (`ModuleGroup`): the Assistant (Today, Meetings, Call logs) and the Lead Finder.
- A group has 8px of padding, and the menu puts 8px between groups. So there are 24px above the Assistant and above the Lead Finder, but 2px between the plain rows (4px on a touch screen).
- Row sizes (DESIGN.md, "Touch"): 32px rows with 2px between them for a mouse (PLAN-V26 choice 22), and 44px rows with 4px between them on touch and under 640px.
- **How it's drawn:** the first group holds Home and the four plain rows in one list (`SidebarMenu`, `gap-0.5 touch:gap-1`, F `components/ui/sidebar.tsx:446`). Each project with pages (`ModuleGroup`, F `shell/app-sidebar.tsx:125-180`) is a group of its own: `role="group"`, labelled by its row (`menu-assistant`, `menu-lead-finder`). The menu's body puts `gap-2` between groups (`sidebar.tsx:368`), and each group has `p-2` (`sidebar.tsx:381`).
- **The gaps today:** 24px above the Assistant and the Lead Finder (8 + 8 + 8, on touch too), 26px from the Assistant's last page to the Lead Finder, and 2px from a project's row to its first page.
- **"To be developed"** (`PlannedGroup`, `app-sidebar.tsx:187-246`) starts closed. Its trigger is a group label, so it stays 32px tall on touch, under the 44px rule. Its words start 8px in, where the rows' words start 36px in.
- **Folded to icons** (a tablet starts folded), the groups still sit 24px apart, with nothing visible between them. The folded menu is 52px wide.
- **Tests:** `test/faint-glass.test.ts:104-125` pins the row classes (`h-8 touch:h-11`, `gap-0.5 touch:gap-1`). Many tests find a project by its group's role and label (`router.test.tsx`, `apps/assistant/links.test.tsx:157-165`, `apps/assistant/module.test.tsx:165-193` and others). No test checks a gap, and nothing written names the 24px.

**The command voice** (F `apps/assistant/voice/` and F `apps/assistant/card/`)
- **Two modes.** "Keep listening" is on by default (F `voice/keep-listening.ts`; it lives in the browser only, under `assistant.keep-listening`).
  - With it on, a tapped V starts a conversation. A pause ends one turn, and the mic keeps listening.
  - With it off, a tap is one command.
- **The waits** are `TIMES` (F `voice/bar-session.ts:141-161`):
  - **one command:** `silence`, a flat 1,500 ms, ends the talk. No rule looks at unfinished words;
  - **a conversation:** `pause`, 1,200 ms, ends a turn when the words sound finished, and `longPause`, 3,000 ms, when they don't;
  - **the rest:** `hold` 400 ms (a V still down this long is a hold), `firstWords` 6 s ("nothing heard"), `limit` 60 s (the longest one-command talk), `turn` 120 s (the longest turn, and the longest held V with Keep listening on), and `quiet` 120 s (no words for this long ends a conversation).
- **"Sounds unfinished"** is `soundsUnfinished` (F `voice/pauses.ts:81-87`), used through `pauseFor` (90-92).
  - The long wait applies when the last real word is a joining word (`JOINING_WORDS`, 34 words like "with" and "to"), when the whole turn is a half command (`HALF_COMMANDS`, 16 like "log a call"), or when there are only sounds so far.
  - **No rule counts words.** `realWordsIn` (F `voice/turns.ts:46-48`) already counts the words without fillers like "um".
- **Hold V.** After 400 ms a held V clears the silence timers. In a conversation it becomes one turn (`oneTurn`, `bar-session.ts:1196-1207`).
  - It ends when you let go (`vUp`, 1185-1190), press Esc or click Done, or when the window loses focus, the mic fails, or `limit` runs out: 60 s with Keep listening off, 120 s with it on.
- **The bar's buttons** (F `voice/bar.tsx:991-1072`): "Type instead", Cancel (Esc), and one Navy button: Stop in a conversation, Done otherwise, with a V key cap.
  - **No button ends only the current turn.** `endTurn()` (`bar-session.ts:1414-1422`) is private, and only the timers run it.
  - **Enter does nothing while listening.** The bar's keys (`bar.tsx:662-700`, on `document`) handle only Esc and V. The page behind keeps its own keys.
- **The card's own listen** (F `card/listen.ts`, `LISTEN_MS` 5,000, also `CARD_TIMES.listen` in `card/times.ts:14`).
  - Outside a conversation, a card from a spoken command listens for 5 s for "send it" or "cancel" (`sendOrCancel`, F `card/draft.ts:744-749`). The server has the same lists (`apps/companies/assistant_form.py:215-218`).
  - It matches everything heard since it began. So "send it" after other words doesn't match.
  - Any key or click on the card ends it, and it never starts again.
  - Its strip says "Say 'send it' or press Enter", with a bar that empties over 5 s (F `card/parts.tsx:305-324`).
  - The research card listens the same way for "yes" (F `card/research-flow.ts:62-79`).
- **In a conversation,** the card hears every turn while the conversation listens (`attachCard`, F `card/card.tsx:1342-1353`).
  - But the conversation can stop while a card is open: on Stop, "that's all", the 2-minute quiet stop or a mic problem. Then the card has no listening left.
  - After a held V, the bar closes, so the card gets only its 5 s listen.
- **Enter on the card** sends (`trySend('key')`, `card.tsx:964-987` and 1443-1452), from 500 ms after it opens (`CARD_TIMES.guard`).
- **On a phone,** the bar sits at the bottom (`bar.tsx:851`), its buttons are 44px tall, and the key caps hide on touch.
- **Live voice is off.** `live_voice_ok` is False (`core/config.py:839`), so the free mic runs (`listenFree`, `bar-session.ts:769-798`). Chrome on a computer or Android uses the browser's speech service; everything else uses the on-device model (F `apps/companies/call-notes/mic/voice-engine.ts`).
- **No voice setting is stored per person** on the server. Keep listening and "Use V to speak" live in the browser.
- **Tests that pin today's numbers:** `voice/pauses.test.ts` (it keeps its own copy of the waits), `voice/conversation.test.ts` (527-592), `voice/bar-session.test.ts`, `voice/bar.test.tsx` (the conversation's buttons are pinned as Type instead, Cancel and Stop, at 878), `card/send.test.tsx`, `card/conversation.test.tsx` (335-360) and `card/draft.test.ts`.
  - **A 10-word rule changes some tests.** These say 11 to 13 words with only a short pause set: `card/conversation.test.tsx:46-49`, `voice/pill.test.tsx:53-55`, `card/find-company.test.tsx`, `card/needs-company.test.tsx`, `voice/bar.test.tsx:866-906` and `voice/conversation.test.ts`.

**Tasks**
- **Tasks are read live from HubSpot, not from our copy.** `open_tasks` (`core/hubspot/tasks.py:167-193`) makes one search: my tasks that aren't completed and are due before Today's window ends, newest due first, at most 100 (`TASKS_CAP`).
  - Tasks with no due time are dropped (`task_of`, 142-159), and `subject_of` (136-139) blanks email addresses and phone numbers.
  - The result is held in memory per HubSpot owner (`TaskCopy`, `apps/companies/today.py:178-286`) and lost on a restart. **No tasks table exists.**
- **What a task can do today** (`apps/companies/api_assistant.py`, under `/api/v1/companies/assistant`):
  - **Done** (`POST /tasks/{task_id}/done`) and **Undo** (`POST /tasks/{task_id}/reopen`). Both work only on your own task (403 `not_your_task`), and only while HubSpot writing is on (409 `hubspot_writing_off`). Only `hs_task_status` is written (`set_status`, `core/hubspot/tasks.py:310-368`).
  - **Add a task** (`/tasks/preview` and `/tasks`, `AssistantTaskIn`): a teammate may be the owner. It is due at 9:00 Melbourne time, with at most 20 a minute per person (`apps/companies/assistant_tasks.py`).
  - On the website: `useTaskDone` (F `apps/assistant/today/use-done.ts`), with Undo in the toast.
- **What doesn't exist:** a search, a list of done tasks, a teammate's tasks, moving a due date (nothing writes `hs_timestamp` on an existing task), and a list of the tasks I gave others.
- **Tasks Contour gave others** are recorded in four places:
  - an Assistant task for a teammate (the write's subject is `assistant_task:<user>:<key>`, `apps/companies/assistant_tasks.py`);
  - a pre-read's tasks (`meeting_forms.sent_to[].task`, with `sent_by`; `apps/companies/meeting_send.py:880-904`);
  - a call log's follow-up for a teammate (inside `CallNote.card`);
  - the FYI task to a company's owner after a call (`core/hubspot/activities.py`, behind `notify_owner_calls`).
  - `HubSpotWrite` has no user column.
- **"My team" means my HubSpot teams** (`hubspot_owner_teams`; `teams_of`, `core/hubspot/owners.py:357-378`), as in Meetings (PLAN-V18) and Research reports.
  - The roles are platform_admin, admin, staff and viewer (`core/auth/features.py:23`). "Rep" and "manager" aren't roles.

**Today**
- **Today's answer:** `GET /api/v1/companies/assistant/today` (`api_assistant.py:228-285`). Its shape is `Today` (`apps/companies/assistant_schemas.py:807-864`).
  - It holds my tasks (overdue, today and the next 7 days: `SOON_DAYS`, `today.py:111`), today's and tomorrow's meetings, pre-reads for me, calls to confirm, deals to nudge, deal steps, and Core Signal's moves ("Jump on this now").
  - `parts_of` (`today.py:297-310`) decides which parts a person gets.
  - "Worth a call this month" has its own route (`GET /api/v1/companies/accounts/picks`, with the Research tick).
  - `TodayMeeting` has no attendees, and `TodayDeal` and `TodayDealStep` have no amount. Our copy has both: `HubSpotMeeting.attendee_owner_ids` and `contact_ids`, and `HubSpotDeal.amount_aud`.
- **Today's page** (F `apps/assistant/today/index.tsx`, 915 lines):
  - the header, with Add task, Email the team and Sync;
  - then the tasks on the left (Overdue, Due today, and "Next 7 days" folded);
  - and the other parts on the right: Jump on this now, meetings, pre-reads, calls to confirm, deals that need a nudge, and worth a call this month.
  - The rows are in F `today/rows-view.tsx`, and the J/K order is `rowsOf` (F `today/rows.ts:183-212`).
  - **Keys:** J, K and Enter come from `useListKeyboard` (F `hooks/useListKeyboard.ts`). D (Done) and L (Log a call) are in `index.tsx:496-518`. V is global (F `apps/assistant/voice/key.tsx`).
  - **On a phone:** one column, and the Speak bar pinned at the bottom (F `today/speak-bar.tsx`).
- **Home's "Needs you today"** takes Today's top 3 (`topOfToday`, F `today/rows.ts:221-229`; F `apps/assistant/needs-you.tsx`) from the same query (`useToday`, F `api/hooks/assistant.ts:90-92`).
- **The Assistant's pages:** Today (`/assistant`), Meetings (`/assistant/meetings`) and Call logs (`/assistant/call-logs`), in F `apps/assistant/module.tsx:97-142` and F `apps/assistant/paths.ts`. **No Tasks page.** The Assistant shows to people with the Call logs or Meetings tick.
- **Context for Next up:**
  - a company's and a deal's last contact (`HubSpotCompany.last_contacted`, `HubSpotDeal.last_contacted`; Today's `TodayDeal.last_contact` is built in `apps/companies/store.py:742-772`);
  - calls with their notes and outcomes (`HubSpotCall`, read by `calls_of`, `store.py:459-482`), and Contour's own call logs (`CallNote`);
  - a deal's amount and stage (`HubSpotDeal`), and a pre-read's state (`MeetingForm`).
- **Deal stage history isn't stored.** Only `stage_entered_at` is kept: when the deal entered its current stage.
- **For "Since yesterday":**
  - leads have `leads.created_at` but no owner, so only "all new leads" can be counted;
  - Core Signal's moves on my companies come from `moves_for_person` (`core/coresignal/changes.py:270-305`);
  - pre-reads sent to me have `MeetingForm.sent_at` and `sent_to`, but no query reads them by `sent_at` yet;
  - Property Daily has no reader by person (only `lease_ends`).
- **For My week:**
  - Reporting's targets are team-wide settings in Admin: `bd_target_calls`, 14 a rep a week, and `bd_target_first_meetings`, 4 a rep a month (first meetings with new leads). `bd_team_name` names the BD team (`core/config.py:813-816`).
  - Reporting counts each call once across HubSpot and Contour (`apps/dashboards/gather.py:151-186`). It can count for one person (`scope=me`, `apps/dashboards/facts.py:183-184`), but only with the `dashboards.bd` tick.
  - There are no per-person targets, and no target for all meetings.

**The phone Home and the bottom of a phone**
- **Home** (F `shell/home.tsx`) is the laptop's Home, stacked. It never checks for a phone. Under 640px its order is: the greeting, Needs you today, the quick actions, the cards (Lead Finder, Companies, Reporting, Research, Deals, Runs and cost for the Platform admin, then the Assistant) and "To be developed".
- **What a project gives Home** (`AppModule`, F `shell/nav.ts:75-155`):
  - cards (`homeCards`), and a line under the greeting (`homeLine`, the Lead Finder only);
  - what needs you today (`homeToday`, the Assistant only);
  - quick actions (`homeActions`): Companies' "Find a company" and the Lead Finder's "Start a run". Each shows only to someone it is open to (`canSeeAction`, `home.tsx:225-228`);
  - `summary`, "where the project stands", for a plain Home card. **No project sets it yet,** and Deals is the only plain card.
- **Numbers that exist for the status lines:**
  - **Lead Finder:** good leads (pass plus Director review), from `GET /lead-finder/leads/facets`. It is the big number on its card.
  - **Companies:** the total (`GET /companies`), today's call preps (`GET /companies/preps/today`), and my accounts worth a call (`GET /companies/accounts/picks`, its `total`, with the Research tick).
  - **Research:** the newest 25 reports (`GET /companies/research/reports`), each running, done or failed. There is no count of ready reports and no status filter.
  - **Deals:** `GET /companies/deals` takes `owner` (me by default) and `flag` (like `no_next_step`), and gives a `total`. It isn't on Home today.
  - **Assistant:** calls to confirm (`GET /companies/call-notes/summary`, already read for the menu's count), and Today's answer (already read for Needs you today).
  - **Reporting:** one line per report from `GET /dashboards?scope=team`, on its Home card.
- **Phone sizes:** `PHONE` is under 640px (F `lib/use-media-query.ts:4`), like the `touch:` variant. The side menu becomes a sheet from the left under 768px (`useIsMobile`). Tests set the size with `asPhone` and `asLaptop` (F `test/screen.ts`).
- **The top bar** (F `shell/top-bar.tsx`, 56px, sticky): the menu button, the breadcrumbs, the AI work sign, Speak, search (the command menu) and, under 768px, the account menu.
- **Opening a menu from another button:**
  - The command menu opens only from its own button and Ctrl+K. Its open state is local (F `shell/command-menu.tsx:110`).
  - The account menu exists twice, in the top bar and in the side menu, with no shared open state (F `shell/user-menu.tsx`).
  - The side menu opens from any button with `useSidebar()`.
  - To open something from anywhere, the code uses a small store (F `apps/companies/call-notes/mic/check-store.ts`, F `apps/assistant/voice/store.ts`).
- **Bottom bars on a phone.** Six pages pin a bar at the bottom:
  - Today's Speak, the company page's "Prep a call", Call logs' "To confirm" Send, and the pre-read's footer;
  - the Lead Finder's Results send bar (under 768px) and Start's bar (under 1024px, sticky).
  - Each tells the frame through `useBarRoom` (F `lib/use-bar-room.ts`), which keeps room under it and sets `--bottom-bar`. The voice bar does too, and sits on top of everything. The research tray sits above `--bottom-bar`. Toasts don't, so they can cover a bar.
  - **There is no bottom menu or tab bar.**
- **Checks:** `shell/home.test.tsx` never sets a phone, and no Playwright script checks Home or the side menu. `scripts/deal-page.js` and `scripts/report-height.js` show how to check a page at 390 by 844 with sample data.
- **Design rules** (DESIGN.md):
  - No pills: the design lint fails on `rounded-full` and on `rounded-xl` or larger (F `test/design-rules.ts:82-103`).
  - `text-display` (36px) and `text-figure` (64px) are for Home only.
  - Check every screen at 1440, 1280 and 390px.

## Choices made for you

**Every part**
1. **Where the code goes.**
   - Reading and writing HubSpot tasks stays in `core/hubspot/tasks.py`. The Tasks page's service and route go in `apps/companies/`, beside Today, on the Assistant's router.
   - Today's new parts stay in `apps/companies/today.py` and F `apps/assistant/today/`. The Tasks page goes in F `apps/assistant/tasks/`.
   - The phone Home and the bottom menu go in F `shell/`, because Home and the frame are the shell's.
2. **Today's behaviour is the default** for anything with a setting.
3. **Made-up names only,** like "Northwind" and "Jo Sample", in code, tests, this plan and commits.
4. **No new packages.**
5. **No AI when a page opens.** Next up, its context, Since yesterday, My week and the status lines read our own data, or HubSpot as Today does now.
6. **The keys stay.** J, K, Enter, D, L and V work as today, on Today and on Tasks.

**Part 1: The side menu**

7. **One list to the eye.** The Assistant and the Lead Finder take the plain rows' rhythm. Every row is then 2px from the next, with 32px rows for a mouse, and 4px apart with 44px rows on touch and under 640px.
   - **Only the spacing changes.** The project groups lose their own padding and the 8px between groups, and sit in one column with the rows' gap. Each keeps its `role="group"` and its label, so a screen reader still hears "Assistant, group", and the tests that find a project by its group keep working.
   - Their pages stay indented under them, 2px below the project's row.
   - The bigger gap stays only above "To be developed" and above the menu's foot (Admin and the account).
   - The "To be developed" trigger becomes 44px tall on touch, like every other row, and its words line up with the rows' words.
   - Folded to icons, the same rule holds. Whether a small gap still helps tell the projects apart there is TBC at the look.

**Part 2: The voice**

8. **One pause rule, in both modes.** With Keep listening on, a pause ends a turn. With it off, a pause ends the command. Both use `pauseFor`, so the flat `silence` goes.
   - **Short:** 2,000 ms. Today it is 1,200 ms in a conversation, and 1,500 ms for one command.
   - **Long:** 4,000 ms (today 3,000 ms). It applies when the words sound unfinished, as today, or once the turn passes 10 real words (new).
   - The three numbers live in `TIMES`: `pause`, `longPause`, and a new `longAfterWords` of 10. Tests pin them there. All three are TBC at Levi's test (L3).
9. **Done ends the talk at once, and is never needed.** While listening, the Navy button is Done, with its keys: Enter, and V as today.
   - In a conversation, Done ends the current turn and keeps listening for the next command. Stop, now an outline button, ends the conversation.
   - The bar's buttons, in order: Type instead, Cancel (Esc), Stop (in a conversation only) and Done (Enter).
   - A quiet hint says so while you talk, as in the Today and Tasks draft: "Pause when you finish, or press Enter." On a phone: "Pause when you finish, or tap Done."
   - On a phone, Done is 44px tall, at the bottom, where a thumb reaches it.
10. **Enter means Done only when nothing else wants it.** Enter in a box, on a focused button, or in an open dialog or menu keeps its own job, as today.
11. **The pause shows on Done** (TBC at the look). A thin bar on Done empties over the 2 or 4 s while you are quiet, and fills back when you speak. It reuses the countdown bar the card's 5 s hold uses.
    - With reduced motion, the seconds show as a number.
    - A screen reader hears "Listening" once, never a count.
12. **Hold V.** Nothing ends the talk until you let go, press Esc or Done, or 2 minutes pass (`turn`, in case a key sticks).
    - Today a held V stops at 60 s with Keep listening off. It becomes 2 minutes too.
    - The window losing focus still ends it, as today, because the let-go can't be seen then.
13. **The card listens while it is open,** in both modes, from the moment it opens until it closes.
    - Each thing said is matched on its own, so "send it" works after other words.
    - Typing in one of its boxes pauses the listening. Leaving the box starts it again.
    - It stops on Send, Cancel, Esc, closing, the tab being hidden, or 2 minutes with no words (`quiet`, TBC).
    - Only one mic runs at a time. While a conversation listens, the card takes its turns as today. If the conversation stops, the card's own listen takes over.
    - The strip says "Listening. Say 'send it', or press Enter." It has no countdown.
    - The research card works the same way for "yes".
14. **Keep listening stays on by default** until Levi picks (L2).

**Part 3: Tasks**

15. **The page** is `/assistant/tasks`, between Today and Meetings in the menu, for the same ticks as Today (Call logs or Meetings). No new tick. Today's header gets "See all tasks".
16. **What it lists:** all my open tasks of any date, tasks with no due date too, in five groups.
    - The groups: Overdue, Today, This week (to Sunday, Melbourne time), Later and No date.
    - Up to 500 tasks (TBC), read from HubSpot page by page, 100 at a time.
    - Then **"Done lately":** my tasks completed in the last 14 days (TBC), each with "Open again".
17. **The filters** sit at the top: Mine (the default), My team and Assigned by me. Then Calls, Emails and To-dos (HubSpot's task type), and a search by subject or company that filters as you type.
    - **My team:** the open tasks of the owners in my HubSpot teams, like Meetings' My team. Who may see whose tasks is TBC with Levi (L4). Until he answers, My team follows Meetings.
    - **Others' tasks are read-only.** Done, Open again and Move it to work only on your own (`not_your_task` stays).
    - **Assigned by me:** the tasks Contour made for others in my name. That covers Assistant tasks for a teammate, pre-read tasks I sent, and follow-ups from my call logs. Their state is read from HubSpot. Tasks made in HubSpot itself don't show, and a quiet line says so.
18. **The task you pick** opens in a side panel on a laptop, and as a sheet on a phone. It shows:
    - the task's note from HubSpot, the company, the last contact, the deal (name, stage and amount), the owner, and who made it when Contour knows;
    - one main button by type: Log a call (a call task), Write the email (an email task) or Open the company (a to-do);
    - Done, and "Move it to": Tomorrow, Next Monday or Pick a day.
19. **Move it to** writes the task's due date (`hs_timestamp`) in HubSpot, at 9:00 Melbourne time, as new tasks are.
    - It has the same guards as Done: your own task, HubSpot writing on, and a `hubspot_writes` row.
    - The toast offers Undo, which puts the old date back.
20. **The keys:** J, K, Enter, D (Done), L (Log a call) and V, as on Today.

**Part 4: Today**

21. **The tiles, in order,** on a laptop:
    1. **Next up,** wide and first: the one most urgent thing in big words, its context, one main button, then "Then:" with the next two.
    2. **Your day,** tall, beside it: today's meetings on a short timeline with a "now" line. Each shows who is coming, the deal's value and the pre-read's state (● ready, ○ not started). Tomorrow is folded ("Tomorrow: 2 more").
    3. **Tasks:** a big number ("5 today"), the top few with a tick circle, and "See all tasks".
    4. **Waiting on you:** calls to confirm, deal steps and pre-reads, as numbers. Each is a link.
    5. **My week:** calls this week and first meetings this month, against the targets, and tasks done today. Only you see your numbers. There is never a ranking.
    6. **Worth a call this month,** wide and last: "Jump on this now" and "Worth a call this month" joined, each company with its reason as a tag, then "See all".
    - **Since yesterday** is a line under the greeting: new leads, deals that moved, news on my companies and pre-reads sent to me. Each is a link.
22. **Next up's rules** (no AI):
    - First an overdue task (the most overdue), then a meeting that starts within 2 hours (TBC), then an Off track deal step.
    - After those, in this order (TBC at the look): a task due today, calls to confirm, a pre-read, then the first company worth a call.
    - **Its context:** the last contact and what was said (the newest call's note, cut to one line), and the deal's value and stage.
    - **Its main button, by kind:** Log a call (a task or a company), Open the pre-read (or "Draft the pre-read" for a meeting with none), or Open the deal (a deal step).
    - Then Done (a task) or "Not now" (a meeting or a deal step), with Undo after each.
23. **Since yesterday** covers the time since the last working day began, Melbourne time. On a Monday, that's since Friday.
    - **New leads:** all leads made in that time, for people with the Lead Finder's Results tick ("2 new leads").
    - **Deals that moved:** my open deals whose `stage_entered_at` falls in that time ("Northwind moved to Proposal"). No history is needed for this.
    - **News on my companies:** Core Signal's moves (`moves_for_person`). Property Daily waits for a reader by person (see "Not in this plan").
    - **Pre-reads sent to me** in that time (by `sent_at`).
    - With nothing to say, the line is left out.
24. **My week's numbers** use Reporting's counting, for me only. Your own numbers need no `dashboards.bd` tick.
    - **Calls:** since Monday (TBC; Reporting counts the last 7 days). **First meetings:** this month. **Tasks done today:** from HubSpot.
    - **The targets** are Reporting's team-wide settings: 14 calls a week and 4 first meetings a month. They show only to people in the BD team (`bd_team_name`). Everyone else sees their numbers alone. TBC with Levi (L1).
25. **Today stays one request.** Today's answer grows to carry what the tiles need: attendees, amounts, Since yesterday and My week. Worth a call keeps its own route. Next up is worked out from data already in the answer, next to `topOfToday`.
26. **On a phone:**
    - one column in the same order, with the small number tiles (Tasks, Waiting on you and My week) side by side under Next up. The draft has four of them under the greeting, so where they sit is TBC at the look;
    - the four Assistant pages as tabs at the top (Today, Tasks, Meetings and Call logs);
    - a task opens as a sheet, and Speak stays pinned at the bottom.
27. **Empty tiles** shrink to one quiet line, or go (Worth a call, Since yesterday). "Nothing needs you today." stays for a clear day.
28. **Colour only for urgency:** overdue tasks and Off track steps. Next up's main button is the page's one Navy button. The other tiles use quieter buttons.
29. **Home's "Needs you today"** stays the preview: its top 3, from the same answer.

**Part 5: The phone Home**

30. **Where it applies:** under 640px (`PHONE`). Home changes on a phone, and the Menu sits at the bottom of every phone page (choice 36). The laptop and tablet keep today's Home, apart from the Deals card, which gains its status line (choice 33).
31. **Home on a phone, top to bottom:**
    1. **The top row:** the account menu on the left, "Contour" in the middle and search on the right, each 44px. These are the top bar's own account menu and command menu, moved, not copies. The AI work sign stays while AI work runs. Speak leaves the top bar on this page, because it is a quick action. Only Home has this row; other pages keep their top bar (A5).
    2. **The date and the greeting:** "Monday 7 December", "Good morning, Jo". The greeting's lines (`homeLine`) stay.
    3. **Needs you today:** one card with the big number in `text-figure` ("4 things"), a line that names them ("2 calls to confirm, 1 meeting at 2:00 pm, 1 deal step"), and "See all in Today".
       - The number counts Next up's list (choice 22), without the companies worth a call.
       - With nothing, it says "Nothing needs you today." and shows no number.
    4. **Three quick actions** in a row (choice 34).
    5. **"Your work":** one row for each project the person can see, in the side menu's order: Reporting, Companies, Research, Deals, the Assistant and the Lead Finder. A row has the project's icon, its name, its status line and an arrow. It is at least 72px tall, and opens the project.
    6. **Runs and cost,** for the Platform admin, as today. "To be developed" moves into the Menu.
32. **Tapping Needs you today** opens a sheet with the top 3 of Next up's list, each with its one button (Confirm, Open, Add a step or Done), and "See all in Today", which opens Today.
33. **Each project's status line is its `summary`.** The field exists for "where the project stands", and no project sets it yet.
    - It shows the first fact on its list with a number above 0, with the number in bold. With none, it says "Nothing new". If it can't load, the row shows its name and arrow only. No AI.
    - **Reporting:** the first line its Home card shows.
    - **Companies:** "**12 accounts** worth a call this month" (the picks' total, with the Research tick), then "**3 calls** prepped today".
    - **Research:** "**1 report** being written", then "**2 reports** ready this week" (done in the last 7 days), from the newest 25 that Home already reads.
    - **Deals:** "**2 deals** need a next step" (my open deals flagged `no_next_step`, from the list's `total`).
    - **The Assistant:** "**2 calls** to confirm", then "**1 pre-read** to fill", then "**1 meeting** today".
    - **The Lead Finder:** "**9 leads** worth a look" (pass plus Director review, its card's big number).
    - Home already reads most of these. The new ones load after the page shows, so nothing waits on them.
    - On a laptop, only the plain Deals card shows its `summary`, so it gains "2 deals need a next step".
34. **The quick actions:**
    - **Shape:** 64px squares with Contour's 10px corners, not circles. DESIGN.md has no pills, and the design lint fails on `rounded-full`. GoTyme's layout, Contour's shape. TBC with Al-khair (A4).
    - **Which:** Speak, Find a company and Start a run, in that order. Each shows only to someone it is open to, so a Viewer gets no Speak, as today. If Start a run is hidden, Log a call takes its place for people who may log calls (TBC, A3).
    - **Colour:** Speak is Navy, the screen's one Navy button. The others are Stone. Each has its name under it.
    - **What each does:**
      - Speak opens the voice bar, as V does.
      - Find a company opens a sheet with the Companies card's search (`FindCompany`).
      - Start a run opens the Lead Finder's Start page.
      - Log a call opens Call logs with a new call (`callLogsHref('to_confirm', { log: true })`).
35. **Sheets come up from the bottom** (Needs you today, Find a company and the Menu).
    - The phone's Back button closes them: opening one adds a step to the browser's history.
    - Esc or a tap outside closes them too. Focus goes in when one opens, and back to its button when it closes.
    - With reduced motion, they appear without sliding.
36. **The Menu at the bottom,** a floating button (TBC with Al-khair, A1):
    - "Menu", centred at the bottom of every phone page: a Stone button with a thin border and 10px corners, 44px tall, above the phone's safe area (the strip an iPhone keeps clear at the bottom).
    - It opens the menu as a sheet: every page in 2 columns, in the side menu's order, each at least 44px tall. A project with pages shows them under its name.
    - The page you're on is tinted Cobalt, and marked for a screen reader (`aria-current`). "To be developed" is folded at the end, and Admin is there for the Platform admin.
    - It is drawn from the same list as the side menu (the projects, their pages and their ticks), so a new page shows in both.
    - Pages leave room for it, so it never covers the last thing on a page.
    - While it shows, the top bar's menu button hides: one menu button on each page.
    - Under 640px, the top bar's menu button and Ctrl+K's "Show or hide the menu" open the same sheet. The side menu's sheet from the left stays for 640 to 767px.
37. **Pages with their own bottom bar** (TBC with Al-khair, A2): while a page pins its own bar (any bar that uses `useBarRoom`, the voice bar too), the Menu hides and the top bar's menu button shows. Nothing stacks at the bottom. The Menu doesn't count itself as a bar.
38. **Toasts sit above** the Menu and any bottom bar on a phone, so they never cover a button.
39. **Accessible by design:**
    - Every button is a real button with a name a screen reader says, like "Speak" or "Menu". The big number reads "4 things need you today".
    - Anything you tap is at least 44px. Text is at least 13px, and fields 16px, so iPhones don't zoom in. Text contrast is at least 4.5:1. Colour is never the only sign.
40. **Five widths are checked:** 1440, 1280, 768, 640 and 390px. Only 390 should change.

## Words on screen

Each part's words test checks these words. It fails on PLAN-V32's banned words (like "Red") and on any ranking of people. The names and numbers are examples.

- **The voice:**
  - The bar: "Type instead", "Cancel", "Stop", and "Done" (with "Enter" on a laptop).
  - The hint while you talk: "Pause when you finish, or press Enter." On a phone: "Pause when you finish, or tap Done."
  - The card's strip: "Listening. Say 'send it', or press Enter." The research card's: "Listening. Say 'yes', or press Enter."
  - A screen reader hears "Listening" once.
- **Tasks:**
  - The menu row and the title: "Tasks". Today's link: "See all tasks".
  - The groups: "Overdue", "Today", "This week", "Later", "No date" and "Done lately".
  - The filters: "Mine", "My team", "Assigned by me", "Calls", "Emails" and "To-dos". The search: "Search tasks or companies".
  - The buttons: "Done", "Open again", "Move it to", "Tomorrow", "Next Monday", "Pick a day", "Log a call", "Write the email" and "Open the company".
  - A teammate's task: "Only Jo Sample can change this task."
  - Assigned by me: "Tasks you gave through Contour. Tasks made in HubSpot itself don't show here."
  - Empty: "No open tasks." With a filter: "No tasks match." At the cap: "Showing the first 500 tasks."
  - The toast after a move: "Moved to Wednesday 9 Dec.", with "Undo".
- **Today:**
  - The tiles: "Next up", "Then:", "Your day", "Tomorrow: 2 more", "Tasks", "5 today", "Waiting on you", "My week", "Worth a call this month" and "See all".
  - Next up's buttons: "Log a call", "Open the pre-read", "Draft the pre-read", "Open the deal", "Done", "Not now" and "Undo".
  - Next up's context: "Last contact 3 weeks ago: 'Send the floor plan.'" and "$250,000, Proposal".
  - A meeting's pre-read: "● Pre-read ready" or "○ Pre-read not started". The words always come with the dot.
  - My week: "12 of 14 calls this week", "2 of 4 first meetings this month" and "3 tasks done today". With no target: "12 calls this week".
  - "Since yesterday:" ("Since Friday:" on a Monday), then "2 new leads", "Northwind moved to Proposal", "1 company in the news" and "1 pre-read sent to you".
  - A clear day: "Nothing needs you today.", as today.
- **The phone Home:**
  - "Needs you today", "4 things" ("1 thing") and "See all in Today". A screen reader hears "4 things need you today".
  - "Speak", "Find a company", "Start a run", "Log a call" and "Your work".
  - The status lines: "**9 leads** worth a look", "**12 accounts** worth a call this month", "**3 calls** prepped today", "**1 report** being written", "**2 reports** ready this week", "**2 deals** need a next step", "**2 calls** to confirm", "**1 pre-read** to fill", "**1 meeting** today" and "Nothing new". One and many differ: "1 deal needs", "2 deals need".
  - "Menu".

## What it costs

- **To build:** time only. Every test uses the fakes: the fake Claude, the fake HubSpot and the fake speech service.
- **To run:** no new AI calls. Next up, its context, Since yesterday, My week and the status lines read our own data. The voice uses the same free mic as today.
- **HubSpot:** task changes (Done, Open again, Move it to) use HubSpot's API, which costs nothing extra. They need writing to be on (see Part 3).
- **New packages:** none.

## Who builds it

One session builds every step in order. It hands each step to the right agent and keeps the plan, the ticks and the commits itself.

| Work | Agent | Skills |
|---|---|---|
| Backend: the tasks route, Today's tiles, the status counts, My week's targets, the contract | `backend-agent` | `api-change`, `db-migration` (only if a step needs a table) |
| Screens: the side menu, the voice bar and card, Tasks, Today, the phone Home | `frontend-agent` | `ui-build`, `design-review` |
| Each part's check | `review-agent` | `flow-trace`, `security-check`, `user-sim` |

## How to work this plan (in a cloud session)

Same as PLAN-V29's "How to work this plan" and "Cloud set-up", with `plan-v33` for `plan-v29`. Six additions:
- **Start on `plan-v33`, not `master`.** At claude.ai/code, pick the branch `plan-v33`, then say `implement v33`. The branch is on GitHub with this plan (pushed on 6 Dec).
- **Never push `master`.** A push to `master` deploys the live site.
- **No keys and no mic in the cloud.** Use the fakes in the tests. The real mic test is at the laptop (T2-6), and so is anything that needs real data.
- **The mockups are private.** Build from this plan's words. Al-khair compares each screen with the mockups when he looks.
- **Lanes are allowed,** like PLAN-V31 and PLAN-V32: each in its own worktree and branch, joined into `plan-v33` as merge commits. Part 4 needs Part 3's tasks route, so join that first.
- **Words are tested.** Each part's words test fails on a word this plan says not to show, like PLAN-V32's test for "Red".

## Before the build starts

- [x] **S0. The branch and the computer.**
  - `plan-v33` is on GitHub with this plan: `git fetch origin`, `git switch plan-v33`, `git pull`.
  - Set up the computer, as in PLAN-V29.
  - Run the baseline and write the counts in the Log.
  - Check that the newest migration is still `0040_v31_stages`. This plan adds none. If a step finds it needs a table, it uses the `db-migration` skill and says why in the Log.
  - **Done when:** the fast backend tests and the website tests pass, and the Log has the baseline.
  - **Done on 6 Dec 2026,** in the cloud session. The baseline is in the Log.
- [ ] **S1. Ask Levi (Al-khair, at any time).** L1 to L5 under "Waiting on". The build doesn't wait: each step uses the answer that is there when it starts, or the default this plan gives.
  - **Done when:** the answers are in the Log.

## Part 1: Even gaps in the side menu

- [x] **T1-1. One rhythm.** (F `shell/app-sidebar.tsx`, `test/faint-glass.test.ts`; F `components/ui/sidebar.tsx` only if a class can't be passed in.) Choice 7.
  - The Assistant's and the Lead Finder's groups lose their own padding and the 8px between groups. They sit in the plain rows' column, with its gap.
  - The "To be developed" trigger gets the rows' height on touch, and its words line up with theirs.
  - **Done when** tests pass for each of these:
    - The two projects' rows and pages have the plain rows' classes and gap (`h-8 touch:h-11`, `gap-0.5 touch:gap-1`), pinned the way `faint-glass.test.ts` pins them.
    - Each project is still a `role="group"` with its label. The tests that find a project by its group pass unchanged.
    - The "To be developed" trigger is `touch:h-11`.
    - Folded to icons, the menu uses the same classes.
  - Built, waiting for a look.
  - **Done on 6 Dec 2026** (`0311e74`, and `57d62ab` after the check; joined in `56657eb` and `029f8e1`), built, waiting for a look. See the Log.
- [x] **T1-2. Measure the gaps, and the check of Part 1.**
  - A new free script, `scripts/menu-gaps.js`, opens the menu in Chromium with made-up data and no backend, like `scripts/deal-page.js`. It measures the space from each row to the next, with a mouse at 1440px and on touch, open and folded. It writes each gap in the Log.
  - The `review-agent` runs `design-review` and `user-sim` on the menu: the keyboard's order, the group names a screen reader hears, and 390px.
  - **Done when:** every gap is 2px with a mouse and 4px on touch, apart from the two bigger gaps above "To be developed" and above the menu's foot. The check's findings are fixed or in the Log. Built, waiting for a look.
  - **Done on 6 Dec 2026** (`12e7b99` and `fd2c506`). Every gap is 2px with a mouse and 4px on touch, and the check's findings are fixed. Built, waiting for a look. See the Log.

## Part 2: A more patient command voice

- [x] **T2-1. One pause rule.** (F `apps/assistant/voice/bar-session.ts` (`TIMES`), `pauses.ts`, `turns.ts`.) Choice 8.
  - `pauseFor` sets every wait, with Keep listening on or off. The flat `silence` goes.
  - The long wait also starts once the turn passes `longAfterWords` real words. `realWordsIn` counts them, so "um" doesn't count.
  - **Done when** tests pass for each of these:
    - A short command ends after 2,000 ms of quiet, in both modes.
    - Words that sound unfinished, or more than 10 real words, wait 4,000 ms.
    - The three numbers come only from `TIMES`. `voice/pauses.test.ts` reads them there, not from its own copy.
    - The tests under "A 10-word rule changes some tests" change only where a wait changed.
  - **Done on 6 Dec 2026** (`5827a48`, joined in `65db1f4`). The three numbers are `TIMES.pause`, `longPause` and `longAfterWords`. See the Log.
- [x] **T2-2. Done, with Enter.** (F `voice/bar.tsx`, `bar-session.ts` and the voice's words.) Choices 9 and 10.
  - Done is the Navy button, with its keys Enter and V. In a conversation it ends the current turn (`endTurn`, no longer private), and the mic keeps listening.
  - Stop becomes an outline button. It shows only in a conversation, and ends it.
  - The hint shows while you talk: "Pause when you finish, or press Enter." On a phone: "Pause when you finish, or tap Done."
  - While the bar listens, its Enter comes first. The page's own Enter, like opening a row on Today, doesn't also run.
  - **Done when** tests pass for each of these:
    - Enter or Done ends a one-command talk at once, and the card opens with every word heard.
    - In a conversation, Enter or Done ends the turn and the mic keeps listening. Stop ends the conversation.
    - Enter in a box, on a focused button, or with a dialog or menu open keeps its own job.
    - On Today, Enter while listening ends the talk and opens no row.
    - The buttons come in order: Type instead, Cancel, Stop (in a conversation), Done. There is one Navy button.
    - On a phone, Done is 44px tall at the bottom, and the key caps hide.
  - Built, waiting for a look.
  - **Done on 6 Dec 2026** (`1ebe30d`, joined in `65db1f4`), built, waiting for a look. See the Log.
- [x] **T2-3. The pause you can see.** (F `voice/bar.tsx`, with the shared `CountdownBar` from F `components/countdown.tsx`.) Choice 11, TBC at the look.
  - **Done when** tests pass for each of these:
    - While you are quiet, a thin bar on Done empties over the wait in force (2 or 4 s). It fills back when words come.
    - With reduced motion, the seconds show as a number.
    - A screen reader hears "Listening" once, and never a count.
  - Built, waiting for a look.
  - **Done on 6 Dec 2026** (`4b1dd20`, joined in `65db1f4`), built, waiting for a look. See the Log.
- [x] **T2-4. Hold V.** (F `voice/bar-session.ts`.) Choice 12.
  - **Done when** tests pass for each of these:
    - A held V ends only when you let go, press Esc or Done, or after 2 minutes (`turn`), with Keep listening on or off.
    - The window losing focus still ends it, as today.
    - A talk longer than the server's 2,000 characters a command (`COMMAND_MAX_CHARS`, refused as `command_too_long`) shows plain words that say so, not a failed send.
  - **Done on 6 Dec 2026** (`f0f3e9d`, joined in `65db1f4`). See the Log.
- [x] **T2-5. The card listens while it is open.** (F `apps/assistant/card/listen.ts`, `draft.ts`, `card.tsx`, `parts.tsx`, `times.ts` and `research-flow.ts`.) Choice 13.
  - `LISTEN_MS` goes. The card listens from the moment it opens until it closes, and matches each thing said on its own.
  - **Done when** tests pass for each of these, with the fake speech service:
    - "Send it" sends even after other words, with Keep listening on or off. The send still waits in the 5 s hold, with Undo.
    - "Cancel" cancels the same way. The card's lists and the server's (`assistant_form.py:215-218`) stay the same.
    - Typing in one of the card's boxes pauses the listening, and leaving the box starts it again. Other clicks and keys don't end it.
    - It stops on Send, Cancel, Esc, closing, a hidden tab, or 2 minutes with no words.
    - One mic runs at a time. In a conversation the card takes its turns. If the conversation stops, the card's own listen takes over.
    - The strip says "Listening. Say 'send it', or press Enter.", with no countdown. The research card does the same for "yes".
    - Enter still sends, from 500 ms after the card opens.
  - Built, waiting for a look.
  - **Done on 6 Dec 2026** (`6c290f5`, with fixes from the lane's own design review in `64242f6`, `45bbc5f` and `031d6e3`; Part 2's words test in `babf0a8`; joined in `65db1f4`), built, waiting for a look. See the Log.
- [ ] **T2-6. The check of Part 2, and the mic test.**
  - In the cloud: the `review-agent` runs `flow-trace`, `security-check` and `user-sim` on Part 2, with the fake speech service. Part 2's words test passes.
  - At the laptop (Al-khair, at M1), with a real mic, in Chrome on the laptop and on an iPhone (the on-device model):
    - a short command ends by itself after about 2 s;
    - an instruction of more than 10 words, with a 3 s pause in the middle, isn't cut;
    - Enter, Done and a held V each end the talk when they should;
    - "send it" sends from the card after other words, and nothing sends while you type in a box.
  - **Done when:** the check's findings are fixed or in the Log, and the mic test's notes are in the Log, for Levi's test (L3).

## Part 3: A Tasks page

- [x] **T3-1. Reading tasks.** (`core/hubspot/tasks.py`.) Choices 16 and 17.
  - New reads, through HubSpot's search, 100 a page (`search_objects` takes `after`):
    - an owner's open tasks of any date, and with no due date, up to 500 (TBC);
    - an owner's tasks done in the last 14 days (TBC), newest first;
    - the open tasks of several owners, for My team, up to the same cap;
    - tasks by their ids, for Assigned by me.
  - Each keeps today's rules: a one-line subject with email addresses and phone numbers blanked, and only ids, counts and states in the log.
  - **Done when** tests with the fake HubSpot pass for each of these:
    - A task with no due date is kept.
    - The reads stop at the cap, and say how many more HubSpot has.
    - `open_tasks` (Today's read) and its tests are unchanged.
  - **Done on 6 Dec 2026** (`7121598`, joined in `a5735cd`). See the Log.
- [x] **T3-2. The Tasks route.** (A new `apps/companies/tasks_page.py`, beside `today.py`; `api_assistant.py`; `assistant_schemas.py`; the contract and the website's types.) Choices 15 to 17.
  - `GET /api/v1/companies/assistant/tasks`, with `view` set to `mine` (the default), `team` or `assigned`. It gives the open tasks in their five groups, by Melbourne days, then Done lately for `mine`.
  - Each task has its subject, type, due time, status, owner's name, company (its name and link), and whether I may change it.
  - The type filter and the search work on the page, so typing never waits on HubSpot.
  - Reads are kept like Today's (`TaskCopy`): 5 minutes a person and view. Sync reads again, and a change made here shows at once.
  - **My team** is the owners in my HubSpot teams (`teams_of`), as in Meetings.
  - **Assigned by me** comes from Contour's own writes. Each write's steps hold the HubSpot id of each task it made (`hubspot_writes.result`). The writes are:
    - an Assistant task for a teammate (`assistant_task:<me>:…`);
    - a pre-read's tasks, on the forms I sent (`sent_by`);
    - the follow-ups in my call logs.
    - Only tasks owned by someone else count. Their state is then read from HubSpot by id.
  - It is open to the same people as Today: the Call logs or Meetings tick. A person with no HubSpot user gets Today's words for that.
  - **Done when** tests pass for each of these:
    - Each view lists the right tasks in the right groups. This week ends on Sunday, Melbourne time.
    - Assigned by me lists only tasks Contour made in my name for someone else.
    - The route has its access guard.
    - No email address or phone number reaches the answer.
  - **Done on 6 Dec 2026** (`2df624e`, joined in `a5735cd`). See the Log.
- [x] **T3-3. One task, and Move it to.** (`core/hubspot/tasks.py`, `apps/companies/api_assistant.py`.) Choices 18 and 19.
  - `GET …/assistant/tasks/{task_id}` gives the side panel's facts:
    - the task's note, read from HubSpot for this one task only, as plain text, with email addresses and phone numbers blanked, at most 1,000 characters (TBC), and never logged;
    - the company's last contact, and the deal's name, stage and amount, from our copy;
    - the owner, and who made it when Contour knows.
    - A teammate's task opens only under My team's rule (L4).
  - `POST …/assistant/tasks/{task_id}/move` writes the due date (`hs_timestamp`) at 9:00 am Melbourne time on the day picked (`due_at`, `apps/companies/assistant_tasks.py`). Its answer holds the old due time, and Undo sends that exact time back.
  - It has Done's guards: your own task (403 `not_your_task`), writing on (409 `hubspot_writing_off`), and a `hubspot_writes` row.
  - **Done when** tests with the fake HubSpot pass for each of these:
    - Move it to writes 9:00 am Melbourne time, in summer time too. Undo puts the old time back exactly.
    - A teammate's task can't be moved, done or opened again.
    - With writing off, nothing is sent.
    - The note has no email address or phone number, and no log line holds it.
  - **Done on 6 Dec 2026** (`9a15840`, joined in `a5735cd`). See the Log.
- [x] **T3-4. The page.** (A new F `apps/assistant/tasks/`; F `apps/assistant/module.tsx` and `paths.ts`; Today's header.) Choices 15 to 18 and 20.
  - `/assistant/tasks` sits between Today and Meetings. Today's header gets "See all tasks".
  - The filters and the search are at the top. Then come the five groups, Done lately with Open again, and the cap's line.
  - The task you pick opens in a side panel on a laptop, and as a sheet on a phone. It has its main button by type, Done, and Move it to (Tomorrow, Next Monday, and Pick a day with F `components/ui/calendar.tsx`).
    - Log a call works as L does on Today.
    - Write the email opens the task in HubSpot, because Contour sends no email itself (TBC at the look).
    - Open the company opens its page.
  - A teammate's task is read-only: "Only Jo Sample can change this task."
  - **Done when** tests pass at 1440px and 390px for each of these:
    - The groups, filters, search and empty lines use the words under "Words on screen".
    - Done, Open again and Move it to show at once, with Undo in the toast.
    - Each main button opens its flow.
    - J, K, Enter, D, L and V work as on Today, and none of them runs while a box has the focus.
  - Built, waiting for a look.
  - **Done on 6 Dec 2026** (`200d32a`, with `a86fd9c`, `d623207`, `99e0863`, `0a356db`, `bf684d8`, `a31edde`, `205cd29`, `bca5c83` and `a5fcfb3`; joined in `91d09b1`; "open my tasks" in `9a76f31`), built, waiting for a look. See the Log.
- [x] **T3-5. The check of Part 3.**
  - The `review-agent` runs `flow-trace`, `security-check` (others' tasks, the note and the HubSpot writes) and `user-sim` (keyboard only, and the phone's sheet) on Part 3. Part 3's words test passes.
  - **Done when:** the check's findings are fixed or in the Log. Built, waiting for a look.
  - **Done on 6 Dec 2026**: the check ran, and its findings are fixed (the website in `e654803`, `b629684`, `798ca6a`, `39dcd8f` and `d398952`, joined in `2752134`; the backend in lane C's fixes, joined in `d3fdc4e`) or in the Log. Built, waiting for a look. See the Log.

## Part 4: Today as a bento

- [x] **T4-1. Today's answer grows.** (`apps/companies/today.py`, `store.py` and `assistant_schemas.py`; the contract and the types.) Choices 21 and 23 to 25.
  - A meeting gets who is coming (`attendee_owner_ids` and `contact_ids`), its deal's value and the pre-read's state.
  - A deal and a deal step get their amount (`amount_aud`).
  - Each task, deal step and company gets its context: the last contact, and the newest call's note cut to one line, with email addresses and phone numbers blanked. One query reads it for all of them.
  - A new `since_yesterday` part holds choice 23's four counts, each with its link.
  - A new `my_week` part holds the calls since Monday and the first meetings this month, counted as Reporting counts them (`merge_calls` in `apps/dashboards/gather.py`, and `first_meetings_in`). It also holds the tasks done today, from T3-1's read. The targets come only for people in the BD team.
  - Each new part fails on its own: one that can't load is left out, and the rest still show.
  - **Done when** tests pass for each of these:
    - On a Monday, Since yesterday counts from the start of Friday, Melbourne time.
    - New leads show only with the Lead Finder's Results tick.
    - My week needs no `dashboards.bd` tick, and shows targets only to the BD team.
    - A call in both Contour and HubSpot counts once.
    - Nothing asks Claude.
    - The number of database queries doesn't grow with the number of tasks.
  - **Done on 6 Dec 2026** (`fcabe73`, `4bbed8c`, `9a8d2a4`, `f9f5a04`, `31e6efd`, `5874451` and `40d0043`; joined in `f1b3f9e`). See the Log.
- [x] **T4-2. Next up's list.** (F `apps/assistant/today/rows.ts`, beside `topOfToday`.) Choice 22.
  - One function makes Next up's list from Today's answer, in choice 22's order. Next up is its first item, and "Then:" shows the next two.
  - Home's Needs you today and Part 5's big number read the same list, so they never disagree with Today. Home's top 3 then follow Next up's order (TBC at the look).
  - "Not now" moves an item to the end of the list for the rest of the day, Melbourne time. It is kept in the browser, like Keep listening, so no table is needed.
  - **Done when:** tests pass for each step of choice 22's order, for Not now and its Undo, and for an empty list.
  - **Done on 6 Dec 2026** (`0e8ef2a`, joined in `8f30f15`). Home's top 3 follow it (TBC at the look). See the Log.
- [x] **T4-3. The tiles.** (F `apps/assistant/today/`: a part for each tile, and a shorter `index.tsx`.) Choices 21, 27 and 28.
  - Next up, Your day, Tasks, Waiting on you, My week, and Worth a call this month come in that order, with Since yesterday under the greeting.
  - Your day shows today's meetings on a short timeline with a "now" line, and folds tomorrow.
  - Worth a call this month joins "Jump on this now" with the picks, which keep their own route.
  - A task opens Part 3's side panel, so Today and Tasks show a task the same way.
  - **Done when** tests pass for each of these:
    - The tiles come in order. An empty one shrinks to one quiet line or goes (choice 27).
    - The page has one Navy button: Next up's main one.
    - Colour shows only for overdue tasks and Off track steps, always with words.
    - J, K, Enter, D, L and V work as today, and J and K follow the tiles' order (`rowsOf`).
    - A clear day says "Nothing needs you today."
  - Built, waiting for a look.
  - **Done on 6 Dec 2026** (`c41257a`, with `fe9b53d` for an import loop; joined in `7095365`), built, waiting for a look. See the Log.
- [x] **T4-4. Next up's buttons.** (F `apps/assistant/today/`.) Choice 22.
  - The main button by kind: Log a call, Open the pre-read, Draft the pre-read or Open the deal. Then Done (a task) or Not now (a meeting or a deal step), each with Undo.
  - **Done when:** tests pass for each kind's button, and for Done, Not now and Undo. Built, waiting for a look.
  - **Done on 6 Dec 2026** (in `c41257a`, tests in `923cc81`; joined in `7095365`), built, waiting for a look. See the Log.
- [x] **T4-5. The phone, and the check of Part 4.** Choice 26.
  - At 390px: one column in the same order, the small number tiles side by side, the Assistant's four pages as tabs at the top, a task as a sheet, and Speak pinned at the bottom.
  - A new free script, `scripts/today-page.js`, checks Today with made-up data at 1440 by 900, 1280 by 800 and 390 by 844. Nothing scrolls sideways, and Next up shows without a scroll.
  - The `review-agent` runs `flow-trace`, `security-check` and `user-sim` on Part 4. Part 4's words test passes.
  - **Done when:** the 390px page is built, the script passes, and the check's findings are fixed or in the Log. Built, waiting for a look.
  - **Done on 6 Dec 2026**: the 390px page and the script are built, and the script passes (`cecd584`, `7b56d58`; Part 4's words test in `80ad18f`; joined in `7095365`). The check ran, and its findings are fixed (`8b5f340` to `2fd2449`, joined in `80e85b8`) or in the Log. Built, waiting for a look. See the Log.

## Part 5: A phone Home in the GoTyme style

- [x] **T5-1. The status lines.** (Each project's `summary`, in its `module.tsx`; F `shell/home.tsx` for the Deals card.) Choice 33.
  - Each line uses a route Home already reads, where it can. The new reads (Deals' `no_next_step` total, and Research's counts from the newest 25) start after the page shows.
  - **Done when** tests pass for each of these:
    - Each line shows its first fact above 0, with the number in bold. One and many read right ("1 deal needs", "2 deals need").
    - With nothing, it says "Nothing new". With a failed read, the row shows its name and arrow only.
    - A line shows only what the person may see, like Companies' picks with the Research tick.
    - On a laptop, the Deals card shows its line.
    - Nothing asks Claude.
  - **Done on 6 Dec 2026** (`fb32545`, `103abbd` and `8f30653`; joined in `9cf2345`). See the Log.
- [x] **T5-2. Home on a phone.** (F `shell/home.tsx`, and a new F `shell/phone-home.tsx`.) Choices 30 to 32 and 34.
  - Under 640px: the top row, the date and greeting, Needs you today with its big number and sheet, the three quick actions, Your work's rows, then Runs and cost for the Platform admin.
  - The account menu and the command menu each get a small store for their open state (like F `apps/assistant/voice/store.ts`), so Home's top row opens the same ones.
  - **Done when** tests pass at 390px for each of these:
    - The parts come in order, and each row opens its project.
    - The big number counts Next up's list without the companies, and a screen reader hears "4 things need you today".
    - Each quick action shows only to someone it is open to. Log a call takes Start a run's place when that is hidden (A3).
    - Speak is the one Navy button.
    - At 640px and up, Home is unchanged.
  - Built, waiting for a look.
  - **Done on 6 Dec 2026** (`e8a06c5`, with `cdb4c7b`, `bc69180` and `6019942`; joined in `9cf2345`), built, waiting for a look. See the Log.
- [x] **T5-3. Sheets from the bottom.** (F `components/ui/sheet.tsx`, or a small piece on top of it.) Choice 35.
  - **Done when** tests pass for each of these:
    - The phone's Back button, Esc and a tap outside each close a sheet.
    - Focus goes into a sheet as it opens, and back to its button as it closes.
    - With reduced motion, a sheet appears without sliding.
  - **Done on 6 Dec 2026** (`a09cc6e`, and `d45966c` after the check; joined in `56657eb` and `029f8e1`). See the Log.
- [x] **T5-4. The Menu at the bottom.** (F `shell/`: a new `bottom-menu.tsx`, `top-bar.tsx`, and the side menu's list in `app-sidebar.tsx`; F `lib/use-bar-room.ts`; the toasts.) Choices 36 to 38.
  - **Done when** tests pass at 390px for each of these:
    - The Menu shows on every page. Its sheet lists every page the person may see, in the side menu's order, and marks the page you're on.
    - A page added to the side menu's list shows in the sheet too.
    - While a page pins its own bar, the voice bar too, the Menu hides and the top bar's menu button shows (A2).
    - Toasts sit above the Menu and any bottom bar.
    - Under 640px, Ctrl+K's "Show or hide the menu" opens the same sheet. From 640 to 767px, the side menu's sheet from the left stays.
  - Built, waiting for a look.
  - **Done on 6 Dec 2026** (`3be8643`, `026ae3a`, `0d9e784` and `b042382`, and `40aaf36`, `526cadf` and `0c8e263` after the check; joined in `56657eb` and `029f8e1`), built, waiting for a look. See the Log.
- [x] **T5-5. The five widths, and the check of Part 5.** Choices 39 and 40.
  - A new free script, `scripts/phone-home.js`, checks Home and three pages with their own bottom bar at 390 by 844, with made-up data:
    - nothing scrolls sideways, and nothing at the bottom covers a button;
    - everything you tap is at least 44px;
    - Back closes a sheet;
    - at 1440, 1280, 768 and 640px, no phone part shows.
  - The `review-agent` runs `flow-trace`, `security-check`, `user-sim` and `design-review` on Part 5. Part 5's words test passes.
  - **Done when:** the script passes, and the check's findings are fixed or in the Log. Built, waiting for a look.
  - **Done on 6 Dec 2026**: the script is built and passes (`a0f913c`, `5f0996f`, and the 44px fixes in `46f27bd`, `bd05d4b`, `73c9e23`, `80ddf87`, `c469215` and `a6d1c27`; joined in `9cf2345`). The check ran, and its findings are fixed (`30d92e1`, `3f07d7b`, `dedfdf9`, `39b3fbd` and `f517e05`, joined in `7664a04`) or in the Log. Built, waiting for a look. See the Log.

## Merge, checks and going live

- [ ] **M1. Merge** (`merge v33`, at the laptop).
  - First run `npm ci` in `engine/frontend`. On 6 Dec the laptop's packages were out of date (`@huggingface/transformers` 4.3.2 was missing), so 4 on-device mic test files and `npm run build` failed.
  - Run the mic test (T2-6) and the checks the cloud can't run: the full suite with the memory model, and `npm run build`.
  - Run the `merge-check` skill.
  - Then `master` moves to `plan-v33`. **No push.**
  - **In the cloud on 6 Dec 2026,** on Al-khair's word: the `merge-check` skill said Ready with notes, and its Should fix items are fixed. Then `master` moved to `plan-v33` by a fast-forward (see the Log). The laptop's checks wait: `npm ci`, the mic test (T2-6), the full suite with the memory model, and `npm run build`.
- [ ] **M2. Deploy** (`deploy v33`). Push `master`, which deploys. Check that the deploy is active, and that Today, Tasks and the phone Home open.
  - **Pushed on 6 Dec 2026** in the cloud, on Al-khair's word, so the push deploys it. The deploy check waits for the laptop.
  - **Before a rollback:** the code before this plan reads every value this plan saves. A pre-read's `sent_to` keeps who sent it to each person (`by`), and older code ignores it. Not now is kept in the browser only.
- [ ] **M3. Live check.**
  - Al-khair looks at each screen marked "waiting for a look", against the mockups.
  - Levi tries Today, Tasks, the voice and the phone Home, and answers what is still open of L1 to L5.
- [x] **M4. The docs.**
  - DESIGN.md: the side menu's gaps, the voice bar and card, the Tasks page, Today's bento, the phone Home and "Screens" (Phone).
  - `AGENTS.md`'s map and `engine/AGENTS.md`.
  - **Done on 6 Dec 2026** (`be80617` to `4551937`, and the root `AGENTS.md`, DESIGN.md's Speed and `engine/AGENTS.md`'s deal note with this plan's last commit).

## Waiting on

The build doesn't wait for these. Each step uses the answer that is there when it starts, or the plan's choice.

**Al-khair (A)**
- A1. The phone's menu: a floating "Menu" button at the bottom (planned, choice 36), or a bar of 5 tabs (Home, Today, Companies, Deals, Menu). The phone Home draft has a switch between the two.
- A2. Pages with their own bottom bar: the Menu hides there and the top bar's menu button shows (planned, choice 37), or the two bars stack.
- A3. Start a run on a phone: keep it, with Log a call in its place when it's hidden (planned, choice 34), or put Log a call or Meetings there for everyone.
- A4. The quick actions' shape: 64px squares with 10px corners (planned, choice 34), or circles like GoTyme. Circles would change DESIGN.md's "no pills" rule and the design lint.
- A5. Home's new top row: on Home only (planned, choice 31), or on every phone page. Other pages keep their top bar, with its breadcrumbs.

**Levi (L)**
- L1. My week's targets: 14 calls a week and 4 first meetings a month, shown only to the BD team (planned, choice 24), a target for each person, or none. And calls counted since Monday (planned), or over the last 7 days as Reporting counts them.
- L2. Keep listening: on by default, as since his 20 Nov ask (planned, choice 14), or off.
- L3. The voice's numbers, at a test with him: 2 s, 4 s and 10 words (choice 8). If it still cuts him off, raise them, or make Enter the normal way to finish.
- L4. Who may see whose tasks under My team: the people in my HubSpot teams, as in Meetings (planned, choice 17), or fewer people.
- L5. Deal values on Today (added at the merge-check, 6 Dec): a deal's name, stage and value now show to people with the Call logs or Meetings tick but not the Deals tick (Today's context and Your day, Since yesterday and the task panel), and to people with the Research tick (the picks' context), as choices 21 to 23 ask. Keep it (planned), or show them only with the Deals tick.

## Risks

- **HubSpot's limits.** The Tasks page can take 5 searches for 500 tasks, plus Done lately and My team. HubSpot allows only a few searches a second (TBC). Reads are kept 5 minutes a person, like Today's, and Sync reads again.
- **A task's note is read for the first time.** Today a task's body is never read, and it can hold a phone number or an email address. It is read for one task at a time, blanked like a subject, and never logged. The `security-check` skill checks it.
- **Teammates' tasks.** My team shows other people's task subjects. Until Levi answers L4, it follows Meetings' rule, and others' tasks are read-only.
- **Moving a due date writes to HubSpot.** A wrong date shows in the rep's HubSpot. Only your own task moves, with writing on, a `hubspot_writes` row and Undo.
- **A longer pause feels slower.** A short command waits 2 s instead of 1.2 or 1.5 s. Done and Enter end it at once, and Levi's test sets the numbers (L3).
- **A card that listens longer hears more.** A "send it" meant for someone in the room could send. The send still waits 5 s in the hold, with Undo, and the listening stops after 2 minutes with no words. On an iPhone the on-device model works the whole time it listens, which uses the battery (TBC at the mic test).
- **A long held V.** 2 minutes of talk can pass the server's 2,000 characters a command, which it refuses. T2-4 makes that plain words.
- **Today's answer grows.** More parts can slow Today, and Home's Needs you today, which reads the same answer. Each new part is one query, fails on its own and asks no AI.
- **The bottom of a phone gets crowded.** Six pages pin their own bar, and the voice bar sits on top. The Menu hides under them, toasts sit above, and `scripts/phone-home.js` checks that nothing covers a button.
- **A push deploys.** A push to `master` by mistake goes live.

## Not in this plan

- **Transcribing the whole clip on the server** (the 2 Dec idea). It needs Levi's OK to send voice to Google or Deepgram.
- **Live voice** (PLAN-V28). It stays switched off and untouched.
- **A ranking of teammates.** My week shows only your own numbers.
- **The GoTyme style on other phone pages.** Only Home and the bottom menu change here.
- **Calendar** (meetings and invites in Outlook). It is still "Next" on Home's "To be developed".

## Log

- 6 Dec 2026, drafted at the laptop from the AI Brain's notes of 6 Dec.
  - **GitHub was checked first:** `origin/master` and the laptop's `master` were both `640cde3e` (PLAN-V32 built, joined and pushed on 5 Dec).
  - **The code** was read the same day by three read-only agents, with spot checks (see "What exists already").
  - **The name:** PLAN-V33 had been kept for the command voice. On Al-khair's word ("create a plan for it", after the list of his five changes) it holds all five, and the voice is Part 2.
  - **The branch:** `plan-v33` was made from `master` in `../contour-v33` and pushed with this plan, so the cloud session can start on it.
  - **Finished in a second session,** after the first reached its 5-hour limit. The second wrote the steps for Parts 1 to 5, Waiting on and Risks, from the first session's notes and the AI Brain's. It also added three things from the AI Brain's notes: the voice's hint ("Pause when you finish, or tap Done"), the draft's number tiles under the greeting (TBC at the look), and `npm ci` before M1.
- 6 Dec 2026, **S0, the cloud session** (Al-khair: "implement the planv33 all the way through ... After implementing merge to the main branch and then push it to the github". So, as for PLAN-V31 and PLAN-V32, `master` takes the plan in the cloud and the push deploys it).
  - `plan-v33` was on GitHub (`c1a51dc`). The session's own branch, `claude/clever-lovelace-bi7zk0`, is kept at the same commits as `plan-v33`.
  - **The computer:** uv's Python 3.12.13 (the system's 3.12.3 can't load the tests, as in PLAN-V29 to PLAN-V32). The database is the computer's PostgreSQL 16 with pgvector, on port 5433. `engine/.env` holds the `POSTGRES_*` lines only.
  - **Baseline:**
    - Backend: ruff and the format check clean (734 files), mypy clean (683 files), fast tests 4,973 passed and 45 skipped (3 min 19 s).
    - Website: lint and types clean, and 4,882 tests passed in 290 files (3 min 32 s, while four lanes started).
  - The newest migration is still `0040_v31_stages`.
  - **Keys:** no Contour key (Claude, HubSpot, Signal Hire, Core Signal, Google) is in the environment.
  - **How it is built:** in lanes, each in its own worktree and branch, joined into `plan-v33` as merge commits, like PLAN-V32.
    - A (`plan-v33-a`): Part 1 (T1-1, T1-2), then the phone's sheets and Menu (T5-3, T5-4).
    - B (`plan-v33-b`): Part 2, the voice (T2-1 to T2-5).
    - C (`plan-v33-c`): Part 3's backend (T3-1 to T3-3).
    - T (`plan-v33-t`): Part 4's backend (T4-1).
    - Then the Tasks page (T3-4) once C is joined, Today (T4-2 to T4-5) once T and the Tasks page are joined, and the phone Home (T5-1, T5-2, T5-5) once A and Today's Next up are joined.
  - **S1** waits for Al-khair and Levi.
- 6 Dec 2026, **the voice and the Tasks page's backend, joined into `plan-v33`** (B `65db1f4`, C `a5735cd`), and pushed.
  - **B (T2-1 to T2-5, the voice):**
    - One pause rule in both modes: 2,000 ms, or 4,000 ms when the words sound unfinished or pass 10 real words ("um" doesn't count). The numbers live only in `TIMES` (`pause`, `longPause`, `longAfterWords`).
    - Done is the Navy button, with Enter. In a conversation it ends the turn and the mic listens on; Stop, now an outline button, ends the conversation. While the bar listens, its Enter comes before the page's (Today's rows). A box, a focused button or link, an open dialog or menu, or a held modifier key keeps its own Enter, and a held Enter's repeats do nothing.
    - A 2px bar on Done empties over the wait in force. With reduced motion the seconds show as a number. A screen reader hears "Listening" once.
    - A held V ends on let-go, Esc, Done or Enter, or after 2 minutes, in both modes. The server's `command_too_long` shows plain words, and the words stay in the text line.
    - The card listens while it is open, in both modes: "send it" and "cancel" work after other words; typing pauses it; it stops on Send, Cancel, Esc, closing, a hidden tab, 2 minutes of quiet or a mic failure; after a conversation stops, its own listening takes over. A send still waits in the 5 s hold, with Undo.
    - Decided in the lane (TBC at the look): a chunk is read by its last sentence ("Send it. Actually, no." doesn't send); in a conversation "send it" must be a turn of its own; the strip keeps its line while you type, so the card doesn't move.
    - For Al-khair: on a phone the strip says "or press Enter", but a phone has no Enter. "Listening. Say 'send it', or tap Send." on touch screens is suggested (new words, TBC). With reduced motion, Done shows a bare "2", then "1" ("2 s" instead is TBC).
    - Part 2's words test is `voice/voice-words.test.ts`.
    - Checks: lint and types clean; 4,993 website tests passed in 293 files; `npx tsc -b && npx vite build` passed.
  - **C (T3-1 to T3-3, the Tasks page's backend):**
    - New HubSpot reads in `core/hubspot/tasks.py`: an owner's open tasks of any date, and with no due date (`open_tasks_of`, with a new `NOT_HAS_PROPERTY` filter); tasks done since a moment (`done_tasks`, `done_count`); and tasks by their ids (`tasks_by_ids`). Each stops at 500 and says how many more. `open_tasks` is unchanged.
    - `GET /api/v1/companies/assistant/tasks?view=mine|team|assigned` (`tasks_page.py`, `tasks_store.py`): five Melbourne-day groups, then Done lately for Mine, kept 5 minutes a person and view. Assigned by me looks through the newest 2,000 write-log rows for tasks Contour made in my name for someone else.
    - `GET …/tasks/{task_id}`, the panel: the task's note (at most 1,000 characters, emails and phones blanked, never logged), the last contact, the deal (the task's own, else the company's only open deal), and who made it.
    - `POST …/tasks/{task_id}/move`: 9:00 am Melbourne time on the day picked, in summer time too. Undo sends the old time back, to the millisecond. Done's guards, and a write-log row (step `due`).
    - Decided in the lane (TBC): HubSpot's done time is read from `hs_task_completion_date`; a moved task keeps its new day on Today for 2 minutes, even if HubSpot's search still shows the old one; the panel also opens a task Contour made in my name for someone outside my teams; a picked day must be today or later, while Undo takes any time; a task's reminder doesn't move with it.
    - Checks: the hook (ruff, format, mypy, fast tests) passed on each commit, and mypy is clean (689 files). `tests/companies`, `tests/core` and `tests/gates` with the database: 4,293 passed, 62 skipped, 21 failed, all the machine's (10 need the memory model, 10 need `COMPANIES.xlsx`, and 1 timing test under load passes on its own).
  - **The joined branch:** the shell, voice, card, lib and components tests passed (1,768 in 113 files). The contract and the types made again from the joined code matched what was committed.
- 6 Dec 2026, **the side menu, the sheet and the Menu (lane A), joined into `plan-v33`** (`56657eb`, then the check's fixes in `029f8e1`), and pushed.
  - **T1-1:** the Assistant and the Lead Finder sit in the plain rows' column with its gap, so every row is 2px from the next with a mouse and 4px on touch, their pages too. Each is still a group named by its row. "To be developed" is 44px tall on touch, with its words where the rows' words start.
  - **T1-2:** `scripts/menu-gaps.js` (free, made-up data, no backend). With a mouse, 17 of 17 gaps open and 14 of 14 folded are 2px; on touch they are 4px. The bigger gaps are only above "To be developed" (24px) and above the foot. Each row takes its own clicks, open and folded.
  - **T5-3:** a sheet from the bottom (`components/bottom-sheet/`). Back, Esc and a tap outside close it, with no history step left behind. Focus goes in, and back to its button; after it leaves for another page, the focus is on the page. With reduced motion it doesn't slide.
  - **T5-4:** under 640px, the Menu at the bottom of every page opens the menu as a sheet: 2 columns, the side menu's order and ticks (one list for both, `shell/menu-list.ts`), and the page you're on marked. It hides while a page pins its own bar, the voice bar too, and the top bar's menu button shows. Toasts sit above it and any bar. Ctrl+K's "Show or hide the menu" opens it; from 640 to 767px the panel from the left stays. Bars sure to come (a company page's, Today's Speak and Start's) are drawn from the first frame, greyed out while the page loads, so the Menu never flashes and the breadcrumbs don't jump.
  - **The check** (review-agent: design-review, user-sim and flow-trace):
    - Part 1 was "Not ready" at first. Folded to icons, the groups' hidden names covered Deals and Call logs, so their middles took no clicks, on every tablet (they start folded). Fixed in `57d62ab`, and `menu-gaps.js` now checks each row's clicks.
    - Two Should fix, both fixed: the focus after a sheet goes to another page (it went to the Menu at the bottom), and the breadcrumbs jumping 48px when a page's bar came after the page.
    - The keyboard's order, the group names a screen reader hears, and the pages at 1440, 1280, 768 and 640px are as before, apart from Part 1's gaps.
  - **Decided in the lane (TBC at the look):** A1, a floating "Menu" button; A2, the Menu hides under a page's own bar; folded, nothing separates the projects (choice 7); the button says "Menu" with no icon; the sheet's project names are quiet headings.
  - **For the look (A2):** bars that show only for some data still make one jump: Results' send bar (as leads are ticked), the pre-read's footer (only for a form not sent) and Call logs' Send (only with calls to confirm).
  - **Checks:** 4,936 website tests passed in 293 files; lint and types clean; `npx tsc -b && npx vite build` passed. The first visit grew by 2 kB of JavaScript gzip (258 to 260 kB), all our own code.
- 6 Dec 2026, **Today's answer grows (lane T, T4-1), joined into `plan-v33`** (`f1b3f9e`), and pushed.
  - `GET /api/v1/companies/assistant/today` now also carries:
    - for each meeting, who is coming (`attendees`: names only, each marked Contour or client; me left out; at most 20) and the pre-read's state (`pre_read`: ready, drafting or not started);
    - `amount_aud` on deals and deal steps;
    - `context` on tasks, meetings, pre-reads, deals, deal steps and moves: the last contact (a Melbourne day), the newest call with a note (one line of at most 140 characters, emails and numbers left out) and the deal (its own, else the company's active deal), read with one query for all of them;
    - `since_yesterday` (null with nothing to say): new leads (with the Results tick only), deals that moved (`stage_entered_at` in the window), companies in the news (Core Signal's moves) and pre-reads sent to me, each with its link. The window starts at 00:00 on the last working day, Melbourne time ("Since Friday" on Sunday and Monday);
    - `my_week`: calls since Monday and first meetings this month, counted as Reporting counts them (a call in both Contour and HubSpot counts once), the targets (14 and 4) for the BD team only, and tasks done today from lane C's `done_count`, counted once for each read of my tasks.
  - Each new part fails on its own. Nothing asks Claude. 2 tasks and 12 tasks make the same number of queries.
  - Reporting's counting rules moved to `core/bd_counts.py`, and `team_owners` to `core/hubspot/owners.py`, so apps don't import each other. Reporting's tests pass unchanged.
  - **Decided in the lane (TBC):** calls count from 00:00 Monday (Reporting counts the last 7 days); a third pre-read state, "drafting"; public holidays aren't known; a deal made in the window counts as moved; pre-reads I sent myself don't count; a task ticked Done shows in the count at the next read of my tasks (within 5 minutes); My week's calls count only my own Contour logs; a meeting's deal is the company's active deal, because our copy doesn't link meetings to deals.
  - **Speed (TBC):** My week reads HubSpot calls by owner and time, with no index for that. That is fine at today's size; an index needs a migration.
  - **Checks:** the hook passed on all 8 commits. `tests/companies`, `tests/dashboards` and the contract tests: 1,666 passed, 25 skipped, 1 failed (the memory model). The contract and types made again on the joined branch matched.
- 6 Dec 2026, **the check of Part 2 (T2-6, the cloud half), and its fixes, joined into `plan-v33`** (`b729255`, then `cb0d50e`), and pushed.
  - **The check** (review-agent: flow-trace, security-check and user-sim, with the fake speech service) found 2 Must fix and 2 Should fix. Lane B fixed all four:
    - The card never listened again once a company was picked from its search box (the box went away with the focus in it, so it never saw a blur). Fixed in `ae5f238`.
    - The research card started a paid run (about US$0.34 to 0.42) the moment its mic heard a lone "yeah". A spoken "yes" now waits in the shared 5 s hold, with Undo: "Starting research in 5 s." (new words, TBC). Enter and a tap still start at once. Fixed in `823b730`.
    - With Keep listening on, a "send it" turn still sent while the rep typed in a box. Now "send it" and "cancel" wait, and the card says "You're typing in a box. Leave it, then say it again." (new words, TBC). Fixed in `2619676`.
    - On a phone the strips said "or press Enter". On touch they now say "Listening. Say 'send it', or tap Send." and "Listening. Say 'yes', or tap Start research.", and the pill's hints match (TBC). Fixed in `a96cc5d` and `9b903e6`.
  - **A second look** found one more: on a card opened with no words said (Add task, Email the team, a typed command), "send it" in a conversation was refused for good once the rep had typed in it. Fixed in `56e42cb`.
  - **Still open:** the mic test with a real mic (T2-6's laptop half), at M1. T2-6 stays unticked until its notes are here, for Levi's test (L3).
  - **Checks:** shell, voice, card, lib and components tests: 1,768 passed in 113 files; types clean.
- 6 Dec 2026, **the Tasks page (lane D, T3-4), joined into `plan-v33`** (`91d09b1`), and pushed.
  - `/assistant/tasks`, between Today and Meetings, for Today's ticks. All my open HubSpot tasks in five groups (Overdue, Today, This week, Later, No date), then Done lately with Open again, and the cap's line.
  - Mine, My team and Assigned by me, the three types and the search filter on the page as you type. The address keeps them. Sync reads again.
  - **A task's panel** (`tasks/panel.tsx`): a side panel on a laptop, a sheet on a phone. At the top, its main button by type (Log a call, Write the email, or Open the company), Done or Open again, and Move it to (Tomorrow, Next Monday, or Pick a day). Then when it is due, the company, its last contact, the deal, the owner, who made it and its note. A teammate's task is read-only: "Only Jo Sample can change this task."
  - Done, Open again and Move it to show at once on every copy of a task (each view of Tasks, Today and the panel), with Undo. Move's Undo sends the old due time back. Today's Done now uses the same code.
  - J, K, Enter, D, L and V work as on Today, never in a box. On a laptop the list stays usable beside the panel.
  - Today's header has "See all tasks".
  - **Part 3's words test** is `tasks/tasks-words.test.ts`. Its checks live in `src/test/page-words.ts`, so Part 4's and Part 5's tests use them too.
  - **The browser check** is `scripts/tasks-page.js` (free, made-up data, no backend), at 1440 by 900, 1280 by 800 and 390 by 844: the groups' order, nothing scrolls sideways or is cut off, the panel's width and place, and 44px controls on the phone.
  - **Fixed in the lane:** "Pick a day" showed the browser's today, not Melbourne's, outside Melbourne (`a31edde`). A task ticked done in its sheet left the focus nowhere (`bf684d8`).
  - **Decided in the lane (TBC at the look):** Write the email opens the task in HubSpot, as the plan says; the calendar's code loads only when "Pick a day" is near.
  - **After the join:** the voice's "open my tasks" now opens the page. The command's page list gets `tasks`, the card reads back "Open Tasks.", and the contract and types were made again.
  - **Checks:** 5,129 website tests passed in the lane; lint and types clean; `npx tsc -b && npx vite build` passed. On the joined branch, the Assistant, shell, components and router tests: 1,983 passed in 123 files.
- 6 Dec 2026, **Next up's list (lane F, T4-2) and the picks' context (lane T), joined into `plan-v33`** (`8f30f15`, `30b40c3`), and pushed.
  - `nextUpList` in `today/rows.ts` makes Next up's list from Today's answer and the first company worth a call, in choice 22's order: overdue tasks (the most overdue first), a meeting that starts within 2 hours or is on now (TBC), Off track deal steps, then (TBC at the look) today's tasks, the calls to confirm, the pre-reads sent to me and the first company worth a call.
  - Each item says its kind, its main button and what follows it (Done or Not now). `nextUpOf` gives Next up and the two for "Then:". `needsYouCount` gives the phone Home's big number, without the company.
  - **Not now** puts an item last for the rest of the day, Melbourne time. It is kept in this browser (`not-now-today.ts`), like Keep listening. Undo puts it back in its place.
  - **Home's "Needs you today"** now shows the top 3 of the same list, so it follows Next up's order and Not now (TBC at the look). Core Signal's newest big move is no longer kept among the three; Today's "Jump on this now" still shows it.
  - **The picks' context:** `GET /companies/accounts/picks` gives each pick the same `context` as Today's items (the last contact, the newest call's note on one line, the active deal). One query reads it for the whole page, and it fails on its own.
  - **Checks:** Today, needs-you and Home tests: 192 passed; types clean. Backend picks tests: 243 passed, 1 failed (the memory model).
- 6 Dec 2026, **the phone Home (lane F, T5-1, T5-2 and T5-5's script), joined into `plan-v33`** (`9cf2345`), and pushed.
  - **T5-1, the status lines:** each project's row on Home says its first fact above 0, with the number in bold ("**2 deals** need a next step"), or "Nothing new". A failed read shows the row's name and arrow only. Each line shows only what the person may see. On a laptop, the Deals card shows its line. Every read is a GET, and the new ones (Deals' `no_next_step` total, Research's counts) start after the page shows.
  - **T5-2, Home on a phone** (`shell/phone-home.tsx`), under 640px: the top row, the date and greeting, Needs you today with its big number and its sheet, the three quick actions (Speak in Navy, Find a company, and Start a run or Log a call), Your work's rows, then Runs and cost for the Platform admin. At 640px and up, Home is as it was.
    - The big number counts Next up's list without the company, so it never disagrees with Today. A screen reader hears "4 things need you today".
    - The account menu and the command menu each got a small store for their open state, so Home's top row opens the same ones.
    - Part 5's words test is `shell/phone-words.test.ts`, with `src/test/page-words.ts` (Part 3's helper; a second copy was removed after the check).
  - **T5-5's script** is `scripts/phone-home.js` (free, made-up data, no backend): Home and three pages with their own bottom bar (Today, a company page, Start) at 390 by 844, then 1440, 1280, 768 and 640px. All 72 checks pass.
    - At first 3 failed, on shared parts at 390px: Today's source links (18px tall), the company page's "Back to Companies" (40px) and website link (20px), and Start's checkboxes (39px, the first cut to 26px by the next), its "25", "50" and "70" (40px wide) and "Lower the limits for this run" (40px).
    - Fixed on touch only, as DESIGN.md's "Touch" rule and choice 39 ask (a mouse keeps its sizes): `sm` and `icon-sm` buttons are 44px, each segment is at least 44px wide, a checkbox's hit area is 44px and a row with one is at least 44px tall, and a source link that stands on its own line is at least 44px tall. The script skips a link inside running text, as WCAG does, and lists each one it skips (none on these pages).
    - On a phone, pages grow a little: Today by 78px, the company page by 28px and Start by 83px.
  - **Decided in the lane (TBC at the look):**
    - Next up: a pre-read means one sent to me; the calls to confirm are one item that counts each call; a meeting counts as soon from 2 hours before it starts until it ends; Off track means red; Not now lasts for the Melbourne day.
    - Core Signal's moves are out of Next up, so Home's Needs you no longer keeps the newest move (this changes PLAN-V31 choice 25). Today's "Jump on this now" still shows it.
    - Status lines: the Assistant's "pre-reads to fill" means today's and tomorrow's unsent ones; Reporting's line comes from the first report with a headline number.
    - The phone Home: Log a call doesn't check the call notes switch; the Lead Finder row opens Results, or Start without Results; "Add a step" opens the deal's page; a Viewer gets Open for a task; Done closes the sheet first, so the toast's Undo can be reached; the line names up to 3 kinds, then "and 2 more"; with nothing to do, or only a company, there is no number.
    - Top-bar controls and breadcrumb links are 44px on touch, on every page.
  - **For the look:** in Home's top row, the account is a ghost button while search is an outline (a ghost search might look calmer); a wrapped detail line in the sheet can leave its "·" at the end of a line.
  - **Left as they were (TBC):** with a mouse, a checkbox's hit area is 22px, not DESIGN.md's 24px; on touch, `xs` and `icon-xs` buttons stay 32px (17 uses, like sign-in's show-password) and the `sm` toggle 40px; Admin's access ticks are label rows 28px apart, so on touch one's hit area is cut by the next.
  - **Checks:** 5,286 website tests passed in 306 files; lint and types clean; `npx tsc -b && npx vite build` passed. The first visit is 262 kB of JavaScript gzip in 67 files (260 kB after lane A). The joined tree is the lane's own, so these runs hold for it.
- 6 Dec 2026, **the backend check of Parts 3 and 4, and its fixes (lane C), joined into `plan-v33`** (`d3fdc4e`), and pushed.
  - **The check** (review-agent: flow-trace and security-check on the Tasks routes, Today's new parts and the picks' context) was "Not ready", with 1 Must fix and 2 Should fix. Access, the note, the HubSpot writes, Today's new parts and the code's layering all held.
  - **Must fix, fixed in `b4efbbc`:** a pre-read sent again by a teammate counted as the first sender's. Mia's Assigned by me showed Lee's task, her panel opened it though Jo was outside her teams, and Lee got 403 on the task he gave. Each pre-read task now records who sent it (`made_by`), and Assigned by me, the panel and Today's Since yesterday read it. Old rows fall back to `sent_by`.
  - **Should fix, fixed:**
    - Past the 500 cap, tasks due far ahead pushed out the overdue and today's (`727478f`). Three searches now fill the room: the tasks due by Sunday (latest first), then later ones (soonest first), then those with no due date. Past 500, no date drops first, then the furthest ahead. `more` counts every task left out.
    - Move it to worked on a done task (`fd83c75`). It now answers 409 `task_done`: "This task is done. Open it again first, then move it."
  - **Smaller fixes:** the panel reads a task's owner first and its note only when it may open it, so a refused open is 1 HubSpot request and an unknown id answers 403 like a refused one (`08b579b`); Assigned by me reads the newest 1,000 tasks given and counts the open ones it leaves out (`0afd993`, `7986f17`); the Tasks copy lets go of a view nobody asked for in an hour (`ac94959`).
  - **Decided in the lane (TBC):**
    - `made_by` is kept for each task in the write's request, never sent to HubSpot. No migration.
    - The Activity page's pre-read count and the name in Today's "my pre-reads" still go by the first sender (`sent_by`).
    - Today's own task copy keeps its entries: one per HubSpot owner, so it can't grow past the team, and the mic's name hints read it.
    - My team still has one cap for the whole team. Tasks given before the newest 1,000 aren't checked.
  - **Notes from the check, left for later (TBC):** Today now runs about 35 database statements a view (about 25 more than before), and Home reads the same answer. Assigned by me reads up to 2,000 write-log rows on each view, and the panel finds a task's maker with a search on `result`, which has no index. Deal amounts now reach people with only the Call logs or Meetings tick (Today, the panel) and the Research tick (the picks), as choice 21 plans: worth Levi knowing. A task with no due date has no Undo after a move, because it had no date to put back.
  - **Not confirmed yet:** how real HubSpot takes the split searches, `NOT_HAS_PROPERTY`, an `IN` search on 100 ids and the `hs_task_completion_date` field. Only the fake HubSpot was used.
  - **Checks:** the hook passed on all 7 commits. `tests/companies` with the core task, activity, alert and safe-deploy tests: 1,464 passed. The contract changed only in its words (a new 409 `task_done`).
- 6 Dec 2026, **the check of Part 3 (T3-5), and its fixes, joined into `plan-v33`** (`2752134`), and pushed.
  - **The check** (review-agent: flow-trace, security-check and user-sim, keyboard only and the phone's sheet, at `cb0d50e`) was "Not ready": 2 Must fix and 2 Should fix. Part 3's words test passed (12 of 12), and the rules for others' tasks, the note and the HubSpot writes all worked as planned.
  - **Must fix, both fixed:**
    - Holding D marked a run of tasks done in HubSpot: a letter key ran again on every key repeat, and D moved the focus to the next row (J then a held D sent Done for 5 tasks). Today had the same path from before PLAN-V33. A held letter now runs once; J, K and the arrows still repeat (`e654803`).
    - The search box dropped letters: the page wrote the address on every key and copied it back into the box, so a late update wiped newer letters ("northwind" typed fast became "d" or "wind"). The list now filters from the box's own text, and the address follows 250 ms after the last key, as on Meetings (`b629684`, with `798ca6a` for the tests' clock).
  - **Should fix, both fixed:** after Done on the last open row, the focus went nowhere. It now goes to the task itself if it is still listed, else Done lately's button, the empty line or the page (`39dcd8f`). The other, the pre-read's sender, was the backend check's Must fix (see the entry above).
  - **Notes:** J and K in a task's panel now move the list beside it on a laptop, as the panel's comment said (`d398952`); on a phone they do nothing.
  - **Left as they are (TBC):**
    - On a phone, "Log a call" from a task's sheet, then Back, leaves Tasks for the page before, because Log call adds no Back step of its own. That was so before, and is now reachable from the sheet.
    - Undo in the toast by keyboard leaves the focus on the page's body, as the toast library does on Today too.
    - A task with no due date gets no Undo after a move, because there is no old date to put back.
    - A held Enter still repeats: on Today, holding Enter on a row whose button opens HubSpot would open a tab for each repeat.
    - The search boxes on Meetings and Companies have a smaller form of the same race. Not fixed.
    - Other test files that freeze the clock with `startManualClock()` may stop Motion's frames the same way (meetings, deals, the research box, the shell and the voice). A shared fix belongs in `src/test/`.
  - **Checks:** on the joined branch, the Assistant, hooks, components and shell tests: 2,137 passed in 132 files; types clean. `scripts/tasks-page.js`: 37 of 37. A held D, fast typing at 6x CPU slowdown, the focus after the last Done and J and K from the panel were also tried in Chromium (10 of 10).
- 6 Dec 2026, **Today as a bento (lane E, T4-3 to T4-5), joined into `plan-v33`** (`7095365`), and pushed.
  - **T4-3, the tiles** (`c41257a`): Next up (wide and first, its context, one main button and "Then:" with the next two), Your day (today's meetings on a short timeline with a "now" line; tomorrow folded), Tasks, Waiting on you, My week, and Worth a call this month (wide and last: "Jump on this now" and the picks joined, one row per company with a tag per move). Since yesterday is a line under the greeting. An empty tile shrinks to one quiet line or goes; a clear day says "Nothing needs you today."
    - Next up's main button is the page's one Navy button: the Speak bar is Stone on Today. Colour shows only for overdue tasks and Off track steps, always with words, and the pre-read's dot always comes with its words.
    - J, K, Enter, D, L and V work as before, and J and K follow the tiles' order. A task opens Part 3's side panel.
    - The tiles wait for the call-notes switches and the picks' first answer, so Next up doesn't change under the pointer. A failed read holds nothing up.
  - **T4-4, Next up's buttons** (`923cc81`): Log a call, Open the pre-read, Draft the pre-read, Open the deal or Confirm, then Done (a task) or Not now (a meeting or a deal step), each with Undo.
  - **T4-5, the phone** (`cecd584`): one column (Next up, then Tasks and Waiting on you side by side, My week, Your day, Worth a call; J and K follow it), the Assistant's four pages as tabs at the top (44px, Today marked), a task as a sheet, and Speak pinned at the bottom.
    - `scripts/today-page.js` (`7b56d58`, free, made-up data, Melbourne time) passes 39 of 39 at 1440 by 900, 1280 by 800 and 390 by 844: the tiles in order, nothing sideways or cut off, Next up's main button in view without a scroll (it ends at 586px on a laptop and 727px on the phone, above the Speak bar at 771px), and the panel beside the tiles.
    - Part 4's words test is `today/today-words.test.ts` (`80ad18f`).
  - **Also:** a task sent from the card now refreshes Today and Tasks (`af13254`, lane D's finding). The page-access rules moved to `shell/visible-pages.ts`, to break an import loop the tabs caused (`fe9b53d`).
  - **Decided in the lane (TBC at the look):**
    - "Deals that need a nudge", Make it a task and the server's 7-day Not now are gone from Today (Deals keeps them). Off track steps show in Next up and as a count in Waiting on you. Without the Deals tick, Today shows no deal.
    - Money reads "A$250,000", as DESIGN.md writes it (the plan writes "$250,000").
    - My week's tile goes when the server sends no numbers. "See all" on Worth a call shows only with the Research tick.
    - New words the plan doesn't give: "Open the task", "Confirm", "Nothing needs you right now.", "Moved to the end of today's list: …", "◐ Pre-read being written", "A, B and 2 more", "Last call …" and "3 deals moved".
  - **For Al-khair at the look:**
    - On a small phone, a long Next up (a three-line title and both context lines) puts its main button under the Speak bar: 16px under at 390 by 844, and under it either way at 375 by 667, because the header takes about 450px. The lane suggests dropping the header's "See all tasks" on a phone (the Tasks tab and tile have it) and moving Sync into the "Checked" line.
    - "See all tasks" shows in the header and in the Tasks tile (choices 15 and 21 ask for both). The lane suggests keeping the tile's only.
    - On a laptop, My week stretches to Worth a call's height, leaving about 340px of empty card at 1440.
  - **Checks:** on the merged lane, lint and types clean, 5,337 website tests passed in 308 files, `npx tsc -b && npx vite build` passed, `today-page.js` 39 of 39 and `phone-home.js` 72 of 72. The joined tree differs from the lane's only in DESIGN.md. Opening Today adds 50 kB of JavaScript gzip, 11 kB of it its own; the first visit's size is measured again in the final checks.
- 6 Dec 2026, **the check of Part 5 (T5-5), and its fixes, joined into `plan-v33`** (`7664a04`), and pushed.
  - **The check** (review-agent: flow-trace, security-check, user-sim and design-review, at `9cf2345`) was "Not ready" for one small Must fix. `phone-home.js` passed 72 of 72, user-sim 15 of 15, and every website test, the types, lint and the build passed. Speak is the phone Home's one Navy button, the squares are 64px with 10px corners, and Not now keeps only ids and the day in the browser.
  - **Must fix, fixed in `30d92e1`:** Log a call showed on the phone Home while call notes were switched off, and its tap landed on "Call notes are switched off." It now shows only while the switch is on, as in Ctrl+K, and keeps its room while the switch loads.
  - **Should fix, fixed in `3f07d7b`:** two copies of the words-test helper; Part 5's test now uses `src/test/page-words.ts`.
  - **Notes, fixed:**
    - "Nothing new" hid "no HubSpot owner": a list that says why it is empty (the deals' `sentence`, the picks' `empty_reason`) now shows no line, as a failed read (`dedfdf9`). Then, since the picks say why whenever My accounts' scan is off, a row skips a fact that can't say and shows the next one, so Companies still says "3 calls prepped today" (`f517e05`).
    - `node scripts/bundle-report.js` failed on a fresh checkout since PLAN-V30, because the service worker step read `dist/index.html` even when nothing is written. That step now does nothing then (`39b3fbd`).
  - **Notes, left for the look (TBC):** the phone Home still asks for the laptop cards' lists (companies and leads), which a phone doesn't show; Go to a page and Find a company both use a magnifier icon; `xs` and `icon-xs` buttons are 32px on touch on pages the script doesn't visit (17 uses, like sign-in's show-password and Results' filters).
  - **Size:** the first visit's JavaScript grew from 263,802 bytes gzip before PLAN-V33 to about 268,000 after Part 5 (1.2 kB of it Part 5's, no new file). The check called it fair.
  - **Checks on the joined branch** (`7664a04`, with Today's bento and these fixes): `phone-home.js` 72 of 72, `today-page.js` and `tasks-page.js` all passed; the shell, Assistant, test helper, Companies summary and Deals tests: 2,587 passed in 134 files; types clean.
- 6 Dec 2026, **the check of Part 4 (T4-5), and its fixes, joined into `plan-v33`** (`80e85b8`), and pushed.
  - **The check** (review-agent: flow-trace, security-check, user-sim and design-review, at `7095365`) was "Ready with notes": no Must fix. `today-page.js` 39 of 39, `phone-home.js` 72 of 72, the words test 13 of 13 and 1,837 website tests passed. Done keeps the server's guards, a refused Done rolls back with the server's words, Not now writes nothing to the server, a held D sends one Done, and a Viewer and a person with no HubSpot user see only what they may.
  - **The lane's decisions, as the check saw them:** dropping "Deals that need a nudge", Make it a task and the 7-day Not now from Today is right by choice 21; money as "A$250,000" is right by DESIGN.md, so the plan's "$250,000" is the one to change; the phone order, the Stone Speak bar and the tiles' wait are right.
  - **Should fix, all fixed** (`8b5f340`, `a291dba`, `ec67574`, `30173b9` and `07eb725`):
    - Home said "Nothing needs you today." on a day when Today said "Nothing needs you right now." (a day with only a 3 pm meeting, say). Both now use one rule, and Home has a minute clock like Today's.
    - A deal to nudge stopped Today's clear day, though Today no longer shows nudges.
    - The focus was lost after Done on the last Next up item.
    - On smaller phones (375 by 667, 360 by 740), or with a long task at 390 by 844, Next up's main button sat under the Speak bar. Dropping the header's buttons alone wasn't enough, so on a phone the header keeps only its words; Add task and Email the team, then the Checked line with Sync, come under Next up, and "See all tasks" is left to the Tasks tab and tile. Next up's title takes at most 2 lines on a phone (a screen reader reads it all), and its buttons come before its context. The main button now ends at 541px on 375 by 667 and 360 by 740 (565px with a long task) and at 511px on 390 by 844. `today-page.js` checks those sizes and a long task too (new layout, TBC at the look).
    - Today's purpose still said "deals that need a nudge". It now says "What to do next: your tasks, meetings, calls to confirm and deal steps, the most urgent first." (new words, TBC).
  - **Notes, fixed:** a call logged from Today now refreshes Today's answer, and again after its Undo (`5f6be4d`); the script's made-up meeting has its pre-read (`2fd2449`).
  - **Left as they are (TBC at the look):**
    - The server still builds Today's `deals` part (the nudges), and nothing on the website shows it now. Removing it is a backend change for after the look.
    - `hideDealStep` and `showDealStepAgain` have no callers now. A deal step put off with the old 7-day Not now stays off Today until its 7 days end; it still shows on the Deals tab.
    - Not now on the only item moves nothing, but the toast still says "Moved to the end of today's list".
    - On a laptop, "See all tasks" shows in the header and in the Tasks tile; at 1440, My week is about 500px tall for three lines.
    - If the picks never answer, the tiles wait for the read's 20 s limit (from the code, not measured).
  - **Checks** (the lane's tree is the joined one): 5,369 website tests passed in 308 files; lint, types and `npx tsc -b && npx vite build` clean; `today-page.js` 71 of 71 (with the new sizes), `phone-home.js` 72 of 72 and `tasks-page.js` 37 of 37. Ctrl+K's fuzzy search still lists Today, last, for "deals", through its "relationships" keyword.
- 6 Dec 2026, **the final checks and the `merge-check` (M1's cloud half), then `master` moved to `plan-v33` and was pushed, on Al-khair's word.**
  - **Fixed at the gate, before the check** (`ef97023`):
    - The Assistant's phone tabs (T4-5) took the tab underline from the motion kit's index, so every motion part came into the first visit: about 27 kB raw, 6.4 kB gzip and 4 more files. `tabs.tsx` now imports the part's own file, as the kit's notes ask, and the phone Menu takes its sheet from its own file too.
    - A new test, `src/test/first-visit.test.ts`, follows the static imports from `main.tsx` and fails if the first visit goes through the motion or bottom-sheet index.
    - Prettier on four of Today's files, so `npm run format:check` passes again.
  - **Size:** the first visit's JavaScript is 268,490 bytes gzip in 66 files, from 263,802 in 65 on `master` (+4,688 bytes, 1.8%). It is the phone Menu and its sheet, the Assistant's tabs and Needs you's new list. The motion parts now come with the pages that use them: opening Today adds 59 kB (12 kB of it its own) and opening Tasks 45 kB.
  - **Checks on the joined branch** (`ef97023`, and `093d6a1` for the check's fixes):
    - Website: 5,372 tests passed in 309 files (Today's page tests, 59, again on `093d6a1`); lint, types and `npm run format:check` clean; `npx tsc -b && npx vite build` passed. The browser checks all passed: `menu-gaps.js` (91 checks), `tasks-page.js` (37), `today-page.js` (71) and `phone-home.js` (72).
    - Backend: ruff, the format check, mypy and the fast tests passed in the commit hook on `093d6a1` (the backend is as checked at `d3fdc4e`, but for the prompt version). With `RUN_GATES=1` and the database, in parts on a fresh test database, with `HF_HUB_OFFLINE=1` so the memory model's tests fail at once (without it, the Lead Finder's part ran past 40 minutes): gates 3 passed, dashboards 27, core 810, Companies 753, e2e 7 and the Lead Finder 401. The failures are this machine's. 136 need the memory model, which can't download here: 20 in core, the e2e Signal Hire sample, and 115 in the Lead Finder (81 raise the model's error, and the rest fail because the research that needs it failed). The same 115 fail on `master`'s code here too. Two timing tests failed while other jobs ran, and pass alone on a fresh database: core's storm of cancels (3 of 3) and Companies' speed (2 of 2).
    - The joins: the contract and the types match a fresh run (no diff), one migration head (`0040_v31_stages`; this plan adds none), and the schema map matches. No package changed (`package-lock.json` and `uv.lock` as on `master`). The lanes' worktrees are clean, and each join's files are its part's.
  - **The `merge-check`** (review-agent: `security-check`, `flow-trace` and `design-review` on the whole diff, at `ef97023`) said Ready with notes, with no Blockers. One ticked step per Part held at HEAD (T1-1, T2-1, T3-3, T4-1 and T5-2). Access, the HubSpot writes, what the browser keeps and the words held. Tasks, Today, the panel, Home and the phone Home read one list and share one set of changes.
    - **Should fix, all fixed** (`093d6a1`, and this plan's last commit):
      - The command prompt gained the tasks page (T3-4) but kept its version. It is `assistant-6` now, which each run saves.
      - On a phone, Today's loading view drew the laptop's order, so the page moved under Next up when Today answered. It now comes in the phone's order, with the room of the buttons and Sync, and a test checks both orders.
      - Two docs were behind: this plan's Status line, and DESIGN.md's Speed, which now has the first visit after this plan.
    - **Notes:**
      - The voice hasn't met a real mic (T2-6). The check advised pushing only after T2-6. Al-khair's word was to push, so it is pushed, and T2-6 is the first thing to try at the laptop. If the voice cuts people off, L3 says what to change.
      - A deal's name, stage and value now reach people without the Deals tick: Today's context and Your day, Since yesterday, the task panel, and the picks' context. Choices 21 to 23 ask for this, and `engine/AGENTS.md` says so now. Levi's OK is **TBC** (L5).
      - Today runs about 35 database statements a view, and two reads have no index (see the backend check above). Fine at today's size; worth watching.
  - **Then** `master` moved from `640cde3` to `plan-v33` by a fast-forward and was pushed, on Al-khair's word ("After implementing merge to the main branch and then push it to the github"). A push to `master` deploys, so this deploys PLAN-V33. The deploy check waits for the laptop (M2).
  - **Before a rollback:** the code before this plan reads every value this plan saves. A pre-read's `sent_to` now keeps who sent it to each person (`by`), and older code ignores it. Not now is kept in the browser only.
  - **Still open:** T2-6's mic test; M1's laptop checks (`npm ci`, the full suite with the memory model, and `npm run build`); M2's deploy check; M3 (Al-khair's look at each screen marked "waiting for a look", and Levi's try); S1 (L1 to L5; L5 is deal values on Today); and A1 to A5.
