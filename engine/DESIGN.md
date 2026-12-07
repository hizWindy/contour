# Design system

How the Lead Finder website looks and behaves. This file is the one to update. It started as a copy of the design system section in [PLAN-V1.md](../plan/PLAN-V1.md) (25 Oct 2026).

Last updated: 7 Dec 2026 (PLAN-V35 T6-9 and T6-2, built and waiting for Al-khair's look: the Calendar tab's week view, its states, the profile menu's Outlook rows, Edit person's Outlook line and Home's Calendar card, under "Layout"; PLAN-V35 T1-4, built and waiting for Al-khair's look: other projects' items on Today and in Home's "Needs you today", and that card for someone who can't open Today, under "Layout"; 6 Dec 2026: PLAN-V33 M4, all built and waiting for Al-khair's look: even gaps in the side menu; a command voice that waits for you to finish, with Done (Enter), and a review card that listens while it is open; a Tasks page; Today as a bento with Next up; Home on a phone, with status lines, the Menu at the bottom, sheets from the bottom and 44px targets on touch; 5 Dec 2026: PLAN-V32 M4, all built and waiting for Al-khair's look: a deal's rating in plain words, one plain source line under each AI line, a Deals list anyone can read, a deal's page that starts with the action, and a Research report you read like a one-page brief, under "Layout"; 4 Dec 2026: PLAN-V31 M6, all built and waiting for Al-khair's look: the Dashboards tab is now Reporting, second in the menu after Home, with each report on one laptop screen, quick actions, nudges and one lit number; Home is "my day"; AI work shows one way on every page, with the top bar's sign, a "done" notice and the AI-made mark; a row's next step is one shared button; and the Deals list has two lines a deal; 2 Dec 2026: PLAN-V30's polish from the backend's notes: the Overview's big move under "Jump on this now", a lead's own page from its name, money read one way on the Dashboards, and the Growth part's calm reason for no numbers, all waiting for Al-khair's look; PLAN-V30 T1-1 to T2-5: the Growth part, Health's "Look soon" state, Core Signal's credits, Core Signal named as a source, the boosters under "In its favour", Today's "Jump on this now" and a job that spends Core Signal's credits, built and waiting for Al-khair's look under "Ideas waiting for a decision"; PLAN-V30 T3-1 and T4-1: Dashboards is first in the menu, above Home, as decided in chat on 2 Dec, and the tab's page and the BD pipeline are built, waiting for Al-khair's look; PLAN-V30 T3-3, built and waiting for Al-khair's look: the Dashboards' frosted glass over soft colour fields and contour lines, allowed on the Dashboards tab only, the four series colours for a chart of kinds, and a new "Dashboards" section; 17 Nov 2026: Improvements 1, from Al-khair's list: the mic card opens in the middle, the Companies group is now called Relationships, glass on the menu, smoother motion, the installable app and warmed switches; 16 Nov: Activity is now called Call logs, PLAN-V18 T3-2, and four motion lines from PLAN-V18 wait under "Ideas waiting for a decision"; 15 Nov: the call notes rules Al-khair agreed for Log call and Activity, PLAN-V17 T3-8, and a left-out card dimmed with the quieter text colour; earlier that day, call prep moved to a side panel on Companies; 14 Nov: rules added from the design principles).

The general principles behind these rules, with their sources, are in [design/principles/](../design/principles/README.md). A rule taken from there names it, like "(principles 03 #14)": library item 03, point 14. Where a principle and this file disagree, this file wins until it is changed. The `frontend-agent` (`.claude/agents/frontend-agent.md`) works from both. **TBC** means to be confirmed: it waits for Al-khair's word, or Levi's where it says so.

## Direction

- **Feel:** calm, precise and quietly premium, like Contour's own website. It's a tool for making decisions, not a showpiece.
- **Built on shadcn/ui,** with every part restyled through our tokens. Nothing ships with shadcn's default look.
- **Register:** Calm, from Khair's Brand DNA, because this is a professional data tool. We use the DNA's structure with Contour's colours. Its cut-corner signature stays out, because this is Contour's tool.
- **Dials:** design variance 3, motion 2, density 3. Density sits at the top of Calm, because tables are the content.
- **One exception:** the DNA's Calm layout is a single 960px column. A data tool needs a sidebar and wide tables, so content goes up to 1440px.

## Principles

1. **Show the work.** Every fact has a source link and a label. Every result says why, rule by rule.
2. **Always show status.** Runs show live progress and cost. Lists show when they were last updated. AI work shows the same way on every page: what it is doing, its steps and about how long it takes (see "AI work" under "Words on screen").
3. **Prevent mistakes.** The cost shows before you run, and a preview shows before you send. Reject and Watch can be undone.
4. **Show less, reveal more.** The table comes first, then a side panel, then the full card. Advanced options stay folded away.
5. **Same thing, same look.** Each result has one badge, and each action has one place, on every page.
6. **Explain the numbers.** A count or a chart that needs reading gets one plain sentence: what it means and where to act. Home's opening line is the model: "9 leads are worth a look. Today's run checked 4 companies in Perth and added 1 to watch." (principles 05)
7. **One main thing, one main action.** The most important number is the biggest thing on the screen, and a screen, card or dialog has one Navy button: the next step. Other actions are quieter. Whether every current screen meets this is **TBC**. (principles 03 #7, #10; 02 #15)
8. **Fast is part of the look.** A click answers within 200ms, and the main content shows within 2.5 seconds. See "Speed". (principles 07)

## Colour

Taken from Contour's website (checked 25 Oct 2026). Contour should confirm them (**TBC**).

| Role | Name | Hex | Used for |
|---|---|---|---|
| Light surface | Stone | `#E5E8DB` | The sidebar and hover. Lighter steps: `#F4F5EF` for the page, `#FBFBF8` for cards and inputs. |
| Dark surface | Ink | `#26231B` | All text, and the dark-mode background. `#5C584E` for quieter text. |
| Action | Navy | `#233A56` | Only primary buttons and selected rows |
| Accent | Cobalt | `#2F5BD8` | What is selected, live or highlighted (see "The accent" below) |
| Neutral | Sand | `#BBA087` | Chart neutrals and the Watch badge. Never text. |

| State | Name | Hex | Used for |
|---|---|---|---|
| Success | Olive | `#5F693A` | Pass |
| Warning | Ochre | `#A8742A` | Director review, and cost close to its cap |
| Danger | Terracotta | `#B4412D` | Errors, failed runs, and cost over its cap |

Olive and Terracotta come from Contour's site. Ochre is a muted step of Contour's orange.

**The accent** (PLAN-V13, 11 Nov 2026; Al-khair picked Cobalt from three)

Cobalt is a bright step of Navy, so it reads as the same family, and it lifts the warm Stone surfaces. It is `--accent-strong` (`#2F5BD8` light, `#80A4F8` dark), its tint `--accent-soft` (`#E1E8FA`, `#243556`) and the text on that tint `--accent-ink` (`#1E3F9E`, `#B9CCFA`).

| Where it goes | How |
|---|---|
| The selected menu item | The tint, the ink, and a 2px `--accent-strong` bar at the left edge |
| The selected tab or segment | A 2px underline, or the tint behind the segment, that slides from the old one to the new |
| A switch that is on, and a picked chip | The track in `--accent-strong`; the chip in the tint and ink with a tick |
| The focus ring | `--ring` is the accent: 2px with a 2px gap |
| Progress | `--progress` is the accent. The bar fills, and the live dot is still |
| Links in text | `text-link` (`--link` is the accent). Underlined on hover, as before |
| A chart's one highlighted bar or line | `--chart-1` is the accent; the other bars are the muted ink (`--muted-foreground`) at 70% opacity, which keeps them 3:1 on the card in light and dark. Not `--border`: it is 1.4:1 on the card, too faint (found in PLAN-V13 T1-8). A `--chart-muted` token would say this once (**TBC**) |
| A report's one lit number | The number in `--accent-strong`: the one furthest behind its target, and none when all are on track (PLAN-V31 choice 31). It bends "never body text" (see "Rules"), so it is **TBC** |

Where it never goes: a button fill (Navy keeps the main buttons), body text, a result or a status (Olive, Ochre, Sand and Terracotta keep those), a selected row (`--selected` stays a Navy tint), a project tile (Eucalyptus and Heath keep those), or a large area.

**Rules**
- Surfaces do most of the work. Navy appears only where you act. The accent appears only where something is selected, live or highlighted.
- Navy, the accent's strong step, Sand and the state colours are fills, never body text. A badge puts a dark step of its colour on a light tint of the same colour. The one exception: `--accent-strong` is link text, and it passes 4.5:1 on the page and on cards in both modes (5.3:1 light, 6.4:1 dark). A second exception is built and waits for Al-khair's look (**TBC**, PLAN-V31 choice 31): a report's one lit number is `--accent-strong` text. It is 24px and 600, and it passes 4.5:1 on the frosted cards over every field (5.3 to 5.7:1 in light, 5.4 to 5.8:1 in dark). Three things to look at: a number in the accent may read as a link; it marks the number furthest behind, which is close to a status (the status badge beside it keeps its own colour, icon and word); and a report's chart keeps its own accent highlight (your bar on BD, the money won on Sales), so one screen can show two.
- Text is Ink on Stone, or Stone on Ink. All text passes 4.5:1 contrast: Ink on the page is about 14:1, quieter text about 6.5:1, and light text on Navy about 11:1.
- Form field borders use `#8F937F`, which passes 3:1, so fields are easy to see. Plain dividers can be lighter.
- Two colours with jobs, Navy and the accent, and nothing else coloured but results. No gradients. The Reporting tab adds two things of its own: its soft colour fields, and four series colours for a chart of two to four kinds (see "Reporting").
- **Project colour:** each project may have one quiet tint, so a page shows which project it belongs to. The Lead Finder is Eucalyptus (`--lead` `#3E6E66`, tile `--lead-soft` `#E0ECE8` with `--lead-ink` `#2A4E47`). It goes only on the project's icon tiles (Home card, page titles), its icon in the menu and on its Home card. Never on buttons, text, links or status: Navy and the result colours keep those jobs. The Companies page (PLAN-V10) is Heath, a muted plum (`--companies` `#6E5470`, tile `--companies-soft` `#ECE4EC` with `--companies-ink` `#4E3A50`; **TBC**).
- **The sign-in page** (PLAN-V6) has a Navy brand panel with Contour's cream wordmark and fine contour lines. There Navy is the brand, not an action, so the panel stays Navy in dark mode too (`--brand`). In the form, Navy is still only the "Sign in" button.
- **The sign-in avatar** is an illustration of a person in a suit and glasses, in its own `--avatar-*` tokens. It is never text and never the only sign of a state.
- **Dark mode** is a choice. The site opens in light colours. The Ctrl+K menu switches to dark, or to follow your computer's setting, and the browser remembers it. In dark mode, Ink becomes the background and Stone the text. Navy steps up to `#8EA5C3` and the accent to `#80A4F8`, so they stay visible.

**Results and labels**

| Result | Colour | Icon |
|---|---|---|
| Pass | Olive | Circle with a tick |
| Director review | Ochre | Person with a tick |
| Watch | Sand | Eye |
| Drop | Grey outline | Circle with a minus |

HubSpot labels (New, In HubSpot, Open deal, Dissolved deal, Possible match) use plain outline badges with an icon. Colour is saved for results.

Where a company came from (From HubSpot, Found, Typed) is a quiet mark, not a badge: an icon and a word in muted text, with a tooltip that says what it means. It sits under the name in the table and next to the result on the lead card.

## Type

- **Titillium Web** for all text, in two weights: Regular (400) and SemiBold (600). It has no 500 weight.
- **IBM Plex Serif** for three moments only: empty states, the first-run welcome, and quotes from sources (on the lead card, and the HubSpot call notes on the Companies page).
- Two typefaces in total. Fontsource serves both from the app, and text shows in a system font until they load.
- Contour's own website uses Yellix, a paid font. This tool uses Titillium Web, which is free.
- Titillium Web's digits are all the same width (checked 25 Oct 2026), so numbers line up in tables. Numbers are right-aligned and show their unit: m², $ or staff.

| Use | Size | Weight |
|---|---|---|
| Page title | 1.5rem (24px) | 600 |
| Section title | 1.125rem (18px) | 600 |
| Reading text, like the lead card summary | 1rem (16px) | 400 |
| Tables, forms and menus | 0.875rem (14px) | 400, and 600 for headers |
| Labels and captions | 0.8125rem (13px) | 400 |
| Home: the greeting and a card's one number. The lead card: its score in the strip (`text-display`) | 2.25rem (36px) | 600 |
| Home only: the Lead Finder's count of good leads, and on a phone the big number of things that need you today (`text-figure`) | 4rem (64px) | 400 |

Sizes are in rem, so browser zoom works. Nothing is smaller than 13px. Sentence case everywhere, with no all-caps labels.

The big sizes are for Home, and for the lead card's strip (PLAN-V34 choice 31). Al-khair picked the strip (Option 3 of the "Lead card redesign" canvas) on 6 Dec 2026: its numbers are facts to act on, not vanity numbers. See "Lead card".

- **Line breaks:** headings balance their lines (`text-wrap: balance`), and paragraphs avoid a lone word on the last line (`text-wrap: pretty`). (principles 01 #12)
- **Line length:** reading text, like the lead card summary, stops at about 65 characters a line (`max-w-prose`). Tables and forms are not reading text. (principles 01 #15)

## Space, shape and depth

- **Spacing** on an 8-point scale: 8, 16, 24, 32, 48 and 64px.
- **One radius:** 10px (shadcn's `--radius: 0.625rem`). Small parts use shadcn's smaller steps. No pills: buttons and badges are never fully round.
- **Flat surfaces,** separated by 1px borders. Only things that float, like menus and dialogs, get a soft shadow.
- **Table rows** are 48px, or 40px in compact mode, with a toggle in the table toolbar.
- **Nested corners:** a rounded box inside another takes the outer radius minus the gap between them, so the curves run parallel. Example: inside a 10px card with 4px padding, the inner box is 6px. (principles 03 #14)
- **Group with space before boxes:** inside a card, group with space and 1px dividers. A card inside a card is the last resort. (principles 03 #8)

## Layout

- **App frame:** a left sidebar that folds to icons, a top bar with breadcrumbs and the command menu, then the page. The account menu (your initials and name, opening to your details and "Sign out"; it shows only where sign-in is on) sits at the bottom of the left menu from 768px wide (folded to icons on a tablet, it is your initials, with the name in a tooltip), and at the end of the top bar below 768px, where the top bar stays at the top while the page scrolls (PLAN-V15 T2-5). The app never shows without knowing who you are: if "who is signed in" can't be answered, a full page says why ("Errors and the connection"), and the menu offers no project until it is known. The sidebar starts with Home, then each project with one page as a plain link: Reporting, Companies, Research and Deals. Then comes one group per project with more pages, its name and then its pages: the Assistant (Today, Tasks, Meetings and Call logs), then the Lead Finder. The groups sit in the plain rows' column, with the plain rows' gap: every row is 2px from the next with a mouse and 4px on touch, the groups' pages too, which stay indented under their project's row (PLAN-V33 T1-1, choice 7; `scripts/menu-gaps.js` checks it, open and folded). Each is still a group named by its row for a screen reader. The bigger gaps are only above "To be developed" (24px) and above the foot. Then a "To be developed" group in quieter text, folded into one row that starts closed and opens by itself on one of its pages (each opens a page saying what the project will do), and the shared Admin at the bottom. Ctrl+K lists Home first, then the projects in the same order. (PLAN-V31 "Decided in chat" 3, choice 24. From 2 Dec 2026 until PLAN-V31 T3-1, Reporting sat above Home, as Dashboards.) Folded to icons, the group names hide and the page icons stay. While AI work you started runs, the top bar shows a still sign: "AI working: 2" (see "AI work" under "Words on screen").
- **Home is "my day"** (the "bento" Home, 11 Nov 2026, from Al-khair's draft, now `design/Home, bento@2x.png`; "my day" since PLAN-V31 T3-2, choice 25, built and waiting for Al-khair's look, **TBC**). Reporting has its own tab for "how are we doing", so Home is the day's work. Top to bottom:
  - **The greeting:** the date, a greeting by first name ("Good morning, Al-khair", the page's `h1`) and one sentence from each project (the Lead Finder says what its last run did). Faint contour lines sit behind the greeting, from a tablet up: decoration only.
  - **Needs you today** (two columns wide on a laptop): the top 3 of Next up's list (PLAN-V33 T4-2, `nextUpList` in `apps/assistant/today/rows.ts`), so it follows Today's Next up and its Not now (**TBC** at the look), then "See all in Today". Core Signal's newest big move is no longer kept among them (this changes PLAN-V31 choice 25); Today's "Jump on this now" still shows it. Each row is one link to where its work is; the buttons, like Done and Log a call, stay on Today. Every status has its icon and word, like an overdue task's clock and "Overdue". With nothing to do now, the serif voice says what Today's Next up says that minute (`quietWordsOf`): "Nothing needs you today." on a clear day, and "Nothing needs you right now." while something is still to come, like a 3 pm meeting (**TBC** at the look). Home keeps a minute clock like Today's, so the two change together. It shows only to someone who sees the Assistant (the Call logs or Meetings tick).
  - **Needs you today without Today** (PLAN-V35 T1-4, choice 7; built and waiting for Al-khair's look, **TBC**): someone who can't open Today (no Call logs or Meetings tick, like a Finance approver) still gets what their projects add to it, like "4 Claims to approve". The card has the same title and rows, with the first 3 items (to do first, then what waits), "And 2 more." when there are more, and no "See all in Today". It shows only when there is an item: with none, Home is as it was, with no empty box. It comes late, after the other cards (on a phone, after "Your work", as the big number with its sheet), so its coming moves no other card. On a laptop, "To be developed" under the cards moves down when the card starts a new row, as it can for the Assistant's late card (317px at 1440px in `scripts/phone-home.js`). Its place is **TBC**: first on Home would read better, but it would push every card down when it came.
  - **Quick actions,** beside it: "Start a run" and "Find a company", a box that opens Companies with the name typed in its search. Only the ones this person may use show, and with no Today they take the whole row. "Start a run" is an outline here, because the Lead Finder's card keeps the Navy one. The plan adds "New claim" once PLAN-V30 Part 5 ships.
  - **Status lines** (PLAN-V33 T5-1, choice 33): each project says its first fact above 0 in one line, with the number in bold ("**2 deals** need a next step", "**1 meeting** today"), one and many read right, or "Nothing new". A fact that can't say (a read that failed, or a list that says why it is empty, like an account with no HubSpot owner) is skipped, and the next one shows; with nothing else above 0, the row shows its name and arrow only. A line shows only what the person may see, and never asks Claude. The phone Home's rows show them, and on a laptop the Deals card does.
  - **On a phone** (under 640px, `shell/phone-home.tsx`, PLAN-V33 T5-2, choices 30 to 34; built and waiting for Al-khair's look, **TBC** A1 to A5), Home is its own page, top to bottom:
    - **The top row:** the account menu, "Contour" and search (the top bar's own, so they open the same menus).
    - **The date and the greeting,** as on a laptop.
    - **Needs you today:** the big number of things ("4 things", in `text-figure`), the line that names them, and a sheet with the top 3. It counts Next up's list without the company, so it never disagrees with Today. A screen reader hears "4 things need you today". With nothing, or only a company, there is no number.
    - **Three quick actions:** 64px squares with the 10px corner (not circles, no pills: **TBC** A4), each with its name under it. Speak is Navy, the page's one Navy button; Find a company and Start a run are Stone with a thin border. Log a call takes Start a run's place when that is hidden (A3), and shows only while call notes are on. Each shows only to someone it is open to.
    - **Your work:** a row for each project the person can see, in the side menu's order, at least 72px tall: its icon, its name, its status line and an arrow.
    - **Runs and cost,** for the Platform admin only. "To be developed" is in the Menu at the bottom of the page.
    - From 640px up, Home is as on a laptop, with no phone part. `node scripts/phone-home.js` checks it.
  - **Then the cards,** in Home's own order (`HOME_ORDER` in `src/modules.ts`, not the menu's): the Lead Finder, Companies, Reporting, Research and Deals, then Runs and cost, and the Assistant's card last. It waits for a switch, so its coming moves no other card.
  - **Lead Finder** (two columns wide, two rows tall on a laptop): its good leads in large digits, every lead by result as one bar with the result badges as its legend (each a link to Results), the four signs seen most (the biggest lit in the accent), "Start with these" (the three best good leads still new, each with its sign and date), and the last run beside the one main button, "Start a run".
  - **Companies** (titled Relationships from 17 Nov 2026 until PLAN-V22): the count of companies, how fresh the HubSpot copy is, and the calls prepped today (or, in the serif voice, "No calls prepped today."). Its search box moved to the quick actions, so Home has it once.
  - **Reporting,** a slim card with a Stone tile: one line for each report this person may open, in the server's order (Overview first). Each line is its name, its headline number, its status word and icon, and a link into it (whole team). The lines load late, and their room is kept, so the cards under them don't jump.
  - **Runs and cost** (shared, like the Admin tab it opens; for the Platform admin only): the spend over 30 days and a bar for each of the newest 8 days with a run, today's lit in the accent.
  - A project that brings no cards of its own, like Deals, gets the plain card: its name, what it does, where it stands and its pages as rows.
  - **To be developed:** a quiet Stone card for each project with a place in the queue (like "Next") and what it waits for, and one "Later" card listing the rest. The menu folds these projects into one row that starts closed, since Home already shows them.
  - Each card's icon tile carries its project colour (Eucalyptus, Heath); Runs and cost and Reporting have a Stone tile. Links to another page end in an arrow (→), never ↗, which would mean another site. The cards fade and rise once, one after another, what needs you today first; the bars grow once. With reduced motion, everything is simply there.
- **Today is a bento too** (`/assistant`, PLAN-V33 Part 4, choices 21 to 28, `src/apps/assistant/today/`; built and waiting for Al-khair's look, **TBC**). It answers "what do I do next?" and makes no Claude request.
  - **The header:** "Today", the greeting, and Since yesterday under it ("Since Friday:" on a Monday): new leads, deals that moved, companies in the news and pre-reads sent to me, each a link. Then See all tasks, Add task, Email the team and Sync, with "Checked 8:12 am" under it. On a phone the header keeps only its words (see "On a phone" below).
  - **The tiles on a laptop:** Next up, wide and first; Your day, tall beside it (today's meetings on a short timeline with a "now" line, who is coming, the deal's value and the pre-read's state, with tomorrow folded: "Tomorrow: 2 more"); Tasks ("5 today", the top few and "See all tasks"); Waiting on you (calls to confirm, deal steps and pre-reads, as numbers, each a link); My week ("12 of 14 calls this week", "2 of 4 first meetings this month", "3 tasks done today"; the targets only for the BD team, never a ranking); and Worth a call this month, wide and last ("Jump on this now" and the picks, one row per company with a tag per move). They follow the room the page has, so the side menu open or shut changes nothing.
  - **Next up** is the most urgent thing in big words (`nextUpList`, choice 22: an overdue task, a meeting within 2 hours, an Off track deal step, then today's tasks, calls to confirm, pre-reads and the first company worth a call). It has its context ("Last contact 3 weeks ago: 'Send the floor plan.'", "A$250,000, Proposal"), one main button by its kind (Log a call, Open the pre-read, Draft the pre-read, Open the deal or Confirm), then Done (a task) or Not now (a meeting or a deal step), each with Undo, and "Then:" with the next two. Not now moves it last for the rest of the Melbourne day, kept in this browser. Its main button is the page's one Navy button; the Speak bar is Stone here. On a phone its title takes 2 lines at most (a screen reader hears it all), and its buttons come before its context, so the main button shows above Speak without a scroll.
  - **Other projects' items** (PLAN-V35 T1-4, choice 7, `items` in Today's answer; built and waiting for Al-khair's look, **TBC**): Finance, Ops, Calendar and the AI helpers add items through one hook, and Today draws them with no change to the website. Each has a title, a line, a count and one button with the project's own word (else "Open") to its own page. The item says its place.
    - **In Next up's list** (and so on Home): one that is late or due within 2 hours sits with the soon meetings, by its time; the rest come after today's tasks, before the calls to confirm. Over the big words it says when it is due ("Due today, 4:00 pm"), in Ochre with the clock and "Overdue" once late. After its main button comes Not now.
    - **In Waiting on you:** a row after the tile's numbers, with its number first ("**4** Claims to approve"), its line under it and one quiet button.
    - A count above 1 is written before the title everywhere ("4 Claims to approve"). Every kind has one plain icon (a bell, **TBC**) until a kind is given its own. A link that isn't a page of this app draws no button.
  - **Empty tiles** shrink to one quiet line or go. A clear day says "Nothing needs you today."; an empty Next up on a day with something still to come says "Nothing needs you right now." (one rule with Home's, `quietWordsOf`, **TBC** at the look). **Colour only for urgency:** an overdue task and an Off track step, always with an icon and words. The pre-read's dot always comes with its words ("● Pre-read ready", "○ Pre-read not started").
  - **The tiles wait** for the call-notes switches and the picks' first answer, so Next up doesn't change under the pointer; a failed read holds nothing up.
  - **On a phone:** one column (Next up, then Tasks and Waiting on you side by side, My week, Your day and Worth a call), the Assistant's four pages as tabs at the top, a task as a sheet, and Speak pinned at the bottom. J and K follow the same order. The header keeps only its words: Add task and Email the team, then the Checked line with Sync, come under Next up, and "See all tasks" is left to the Tasks tab and the Tasks tile (**TBC** at the look). With these, Next up's main button shows above Speak on a 375 by 667 phone. `node scripts/today-page.js` checks it at 1440 by 900, 1280 by 800, 390 by 844, 375 by 667 and 360 by 740, and with a long task.
  - **Deals on Today:** Off track steps show in Next up and as a count in Waiting on you. "Deals that need a nudge" and its 7-day Not now stay on the Deals tab (**TBC** at the look).
- **Width:** up to 1440px. Tables and the map can use the full width.
- **List and detail:** clicking a result opens its lead card in a side panel, so the list stays in view. Each card also has its own page and link.
  - **Companies is the other way round,** because call prep is the job done all day: "Prep" on every row (or P on the active row) opens the prep card in a side panel, 576px wide, one column in the order of the call, and the list stays usable beside it. The company's record, the long read, opens in a dialog in the middle (768px). One of them at a time.
  - **The Deals list is a table on a wide box and a card a deal on a narrow one** (7 Dec 2026, Al-khair: the two-line rows didn't line up with their header row; `src/apps/deals/row.tsx`). The list's box decides, not the screen: a container query (`deals-table` in `src/styles/index.css`) makes it a table from 960px of box, or 1088px in the Everyone view with its Owner column. The table's heads are Deal, Status, Stage, Amount (right-aligned), Timing, Next step and Owner, and each cell has one fact on top and its detail under it. A card has the name and the rating on top, the top flag under them, then the facts labelled with the same words as the heads, then the next step. Nothing is hidden and nothing scrolls sideways at any width. A deal opens on its own page.
    - **Line 1:** the deal's name (a link), its company and "Created 3 days ago"; then its rating mark, its top flag's words and "Last contact 3 months ago".
    - **Line 2:** its stage and days in stage as one part ("Proposal for 52 days"), its amount ("No amount" when HubSpot has none) and its close date in words; then the next-step button (see "A row's next step" under "Actions and forms") and, in the Everyone view, the owner's short name ("Priya N.", the full name on hover and for a screen reader; PLAN-V32 T1-4, choice 10, **TBC** at the look).
    - **From 1280px line 2's parts line up from row to row** on one grid, under one quiet header row at the top of each box: Stage, Amount, Close date, Next step and, in the Everyone view, Owner. The header row is for the eye (each part already says what it is to a screen reader). Under 1280px the parts wrap, with no header row (PLAN-V32 T1-4).
    - **Dates in words,** each with the exact date on hover ("Close date 27 Nov 2026"). Spans are days up to 59, then months, as the deal's checks say them. "Overdue 19 days" is a Terracotta badge with a calendar icon, and "Closes in 8 days" is plain words. The stage and its days are plain words ("Proposal for 52 days", "Proposal since today", the stage alone when its days aren't known, "Stage not known" with no stage) until the `stuck_in_stage` check flags the deal (45 days, TBC with Levi). Then they are an Ochre badge with an hourglass, with the day the deal entered its stage on hover. Dates count from the day the server checked the deals.
    - **Two orders,** a `Segmented` switch kept in the address (`sort`; the default is left out). "Newest first" goes by HubSpot's created date, with deals that have none last. "By rating" puts Off track, Needs a look and On track in groups, newest first inside each. A group's heading gives its count and open value for the whole list, not the page ("3 deals worth A$1.25M"), and folds the group with a click. J and K skip a folded group.
    - **The rating filter shows its counts:** "All 12", "Off track 3", "Needs a look 4", "On track 5", counted after the search and the flag filter. A screen reader still hears the counts sentence ("3 off track, 4 need a look and 5 on track").
    - **A deal's rating is said in words,** never in its colour's name (PLAN-V32 T1-1, choice 8, **TBC** A2): Off track (2 flags or more: Terracotta with the octagon), Needs a look (1 flag: Ochre with the triangle) and On track (none: Olive with the circle and tick). "At risk" stays Reporting's own word. The codes (`red`, `amber`, `green`) stay in the API, the address and the ticks, and Ctrl+K finds Deals by either. A words test fails on Red, Amber or Green said for a deal.
    - **A flag filter** from the address (`flag`, as Reporting's "Fix close dates" opens it) says what it keeps, like "Only deals whose close date passed.", with "Show all deals".
    - **Each line's two halves sit side by side from 768px and stack on a phone** (choice 38), so the words wrap rather than squeeze. From 1280px the rating marks line up, one under the other.
    - **A click** anywhere on a row opens the deal, but a link or a button inside does only its own thing.
    - **Kept from before:** J and K, Enter, filters in the address, 50 a page, flat rows split by 1px lines, the active row's Navy tint and edge, 10px corners and no pills. Rows never animate. The next page dims the list while it loads, and the first load shows the rows' shape after 200ms ("Loading the deals.").
    - **Old deals are sorted lower, not hidden** (A9): Newest first moves an old Off track deal down, and the Off track filter still finds it. PLAN-V31's A6 is answered by PLAN-V32: its improvements are the deal page and plain sources.
- **A deal's page starts with the action** (PLAN-V32 T2-4 to T2-6, choices 11 to 21, `src/apps/deals/deal-page.tsx`; built and waiting for Al-khair's look, **TBC**). Each point shows once, top to bottom:
  - **The top bar:** "← Deals" on the left. On the right, "Deal 3 of 20", then Previous (K) and Next (J), in the list it was opened from.
  - **The header:** the deal's name, then one line of facts: the company (a link to its page), "Proposal for 38 days", the amount, "closes 19 Dec, in 15 days" and the owner's short name ("Priya N."). A part with no value is left out. It is the shared `PageHeader`, without its 65-character limit, because facts aren't reading text. On a phone the line wraps between parts.
  - **"Do this week"** (one box, two halves): on the left, the rating's badge, the heading, one sentence (the action, then its reason with a number or a date), its source line, "Since your last contact" and the buttons. On the right, "Where it stands": 3 short points from the calls. Before Claude's review is ready, the left shows the quick review's This week, marked "From the deal's checks. Claude's review is on its way.", and the right shows the "AI is working" piece.
  - **Since your last contact:** the research report's dated signs after the deal's last contact, newest first, 3 at most, each with its source's name and link, and a "Research report →" link. Made by code, with no Claude, and only for the Research tick. With no fresh report or no news it is left out (**TBC** A4).
  - **The left column** (about 60%): Next steps (up to 3, each with one quiet line of why and its own button), Ask on the next call (2 or 3 questions) and "Missing for the Proposal stage" (one row for each missing field: what the calls found, from which call, and a button). A field on the fill list gets Fill in HubSpot (its preview, 5-second hold, Undo and empty fields only; Copy while writing is off). Any other field, like the decision maker, gets Open in HubSpot.
  - **The side panel** (about 40%, one box in three parts): Risks (each flagged check in words, the clear ones folded into "✓ 6 other checks clear"), People (each contact's last call and how it went: "Dana Reid, COO · last tried 2 Nov, no answer") and In HubSpot (the next step, the last contact, the overview and "Open in HubSpot").
  - **The bottom:** Suggested email, All checks and All HubSpot fields, side by side and closed. Then one quiet line: the AI-made mark, what the review read ("from the deal, its checks and 2 calls"), when, Review again, and "2 lines left out: they had no source." when some were.
  - **One Navy button:** "Do this week"'s main action, which follows its kind. "Draft the email" opens the suggested email (with none, it is "Make it a task"). "Make it a task" opens today's task dialog with the step's words. "Call" opens call prep (without call prep, it makes a call task). Every other button is an outline. A Viewer sees no action buttons, and a person with no HubSpot user gets no HubSpot links and no tasks.
  - **Sources after the text in lists** (**TBC** at the look): to keep the page at most 1,300px tall at 1280px wide, a row puts its source after its text ("· Call, 19 Oct"), as the Since signs do. Only "Do this week"'s sentence keeps its line under it. With a line under every row, the page was 1,566px.
  - **A phone (390px):** the halves and columns stack in the same order, the side panel after the left column, and nothing scrolls sideways. `node scripts/deal-page.js` checks the height (1,287px with the full sample deal) and the phone.
- **A Research report reads like a one-page brief** (PLAN-V32 T3-4 and T3-6, choices 24 to 32, `src/apps/research/report-body.tsx`; built and waiting for Al-khair's look, **TBC**). It answers one question: "Should I call them, and can Contour win the job?" Headings and thin lines, with two boxes only: the answer row and the side panel.
  - **The header:** the company's name, then one line: industry, staff, city, website and "researched 2 Dec by …". On the right: Open call prep (Navy, for people with the Companies and call prep ticks, not a Viewer; a company not in HubSpot gets it only for a Pass or a Director review, **TBC**, and only for people with a Lead Finder tick, as only the Lead Finder opens a found company), Add to HubSpot (an outline, only for a company not in HubSpot and only for people who may send leads) and Research again (quiet beside Open call prep, an outline without it, and Navy when the report is older or the research failed). The back button stays the shared "Back to Research" (**TBC**).
  - **The answer row:** the result's badge, which keeps Contour's word, and the plain verdict ("Worth a call now", "Check with a director first", "Not yet, check again later" or "Not a lead"; **TBC** A3), then one sentence. Beside it, the likely project: "About 3,400 m² · about A$5.1M", and how it was worked out under it. The numbers are the score's own, so the lead card and the report agree. With no size: "Size not known yet".
  - **The left column** (about 60%): Who they are (3 points), How they'd buy a fit-out (6 rows: Office and lease, Last fit-out, Advisors, How they buy, Workplace plans and They care about, each with its finding and source, or "Not found" in quiet grey, never left out) and What changed (the dated signs, newest first).
  - **The side panel** (about 40%): Who to call (2 or 3 people, best first, each with its HubSpot mark only for the Companies tick, **TBC** A6), Growth (the shared Growth part's short form, as in call prep's quick look, **TBC**) and In HubSpot (the owner, last contact, open deals and "Open in HubSpot").
  - **The bottom:** "Not known yet: …" in one quiet line, then How we scored it (the result, tier, score, how sure and each sign's points: the Lead Finder's words live only here) and All sources, side by side and closed.
  - **An old report** (saved before PLAN-V32) says "Research again to add who to call and how they'd buy." Its missing parts show "Not found".
  - **Side by side from 1280px** (**TBC**): under it, the side panel moves under the answer row and the columns stack. At 1024px with the menu open, the fit-out rows were about 180px wide. `node scripts/report-height.js` checks the height (1,209px with the fullest sample, at most 1,400px) and the phone.
- **Tasks lists all my open HubSpot tasks** (`/assistant/tasks`, between Today and Meetings; PLAN-V33 Part 3, choices 15 to 20, `src/apps/assistant/tasks/`; built and waiting for Al-khair's look, **TBC**). It is for the same ticks as Today (Call logs or Meetings).
  - **At the top:** Mine (the default), My team and Assigned by me; then Calls, Emails and To-dos; then "Search tasks or companies", which filters as you type. The address keeps them. Sync reads HubSpot again.
  - **The groups:** Overdue, Today, This week (to Sunday, Melbourne time), Later and No date, then Done lately (the last 14 days, each with Open again). At the cap: "Showing the first 500 tasks." Assigned by me says "Tasks you gave through Contour. Tasks made in HubSpot itself don't show here."
  - **A task opens in a side panel** on a laptop, with the list still usable beside it, and as a sheet on a phone. At the top: its main button by type (Log a call, Write the email, which opens the task in HubSpot, or Open the company), Done or Open again, and Move it to (Tomorrow, Next Monday or Pick a day, in Melbourne's days). Then when it is due, the company, its last contact, the deal, the owner, who made it and the task's note from HubSpot.
  - **A teammate's task is read-only:** "Only Jo Sample can change this task."
  - **Done, Open again and Move it to show at once** on every copy of the task (Tasks, Today and the panel), with Undo in the toast, like "Moved to Wednesday 9 Dec." The focus moves on to the next row.
  - **The keys:** J, K, Enter, D, L and V, as on Today, never while a box has the focus. "Open my tasks", said or typed, opens the page.
  - `node scripts/tasks-page.js` checks it at 1440, 1280 and 390px.
- **Calendar shows my week in Outlook** (`/calendar`, right after the Assistant; PLAN-V35 T6-9 and T6-2, choice 5, `src/apps/calendar/`; built and waiting for Al-khair's look, **TBC**). It is for the tick "Book meetings in Outlook". "Book a meeting" comes with the booking card (T6-4), so the page has no main button yet.
  - **At the top:** the week as a heading ("7 to 13 December 2026"), Previous week, This week and Next week, then "Checked 10:15 am" and Sync, which reads Outlook again. Another week is in the address (`?week=` and its Monday), so Back and a shared link keep it.
  - **A laptop (1024px and up) gets a grid:** seven days, Monday first, hour by hour, in one box that scrolls inside itself, so the week stays on one screen (`node scripts/calendar-week.js` checks 1440 by 900 and 1280 by 800). It opens an hour before the working day. All-day events sit in a row under the days, and that row and the days stay in view as the hours scroll.
  - **A phone gets a list:** a day at a time, the time over the title, then the place and the marks, with every word on screen. A day with nothing says "Nothing on Saturday."
  - **Today** has its date in the accent's tint and the word "today" ("Tue, today"). A 1px line with a dot shows the time now, and it runs under the events so it never crosses their words.
  - **Outside the working day** (before the start, after the end and the weekend) the grid takes the page's colour, and the working hours keep the card's. The hours are Admin's Calendar settings.
  - **An event is a box** with the 8px corner, the title and then the time. Two events at one time sit side by side, each the same width. A short event shows its title only: its name for a screen reader and its card have every word.
  - **Three marks, each an icon and a word, never colour alone:** "Booked here" (a client meeting booked in Contour: the accent's tint, a 2px edge in the accent, a calendar tick and the company's name), "Tentative" (a dashed edge) and "Free" (an outline, no fill). The marks a week has are named under it, with what each means where there is room.
  - **An event opens a small card** (a Popover) with the title, when, where and its marks. Enter or a click opens it and Esc closes it. J and K move to the next and the previous event, never while a box has the focus.
  - **The time zone** is the person's own in Outlook. When it isn't the browser's, one muted line says so: "Times are in Perth time (AWST), your Outlook's time zone."
  - **While it loads** the grid is already there, with the days, the hours and a few muted blocks after 200ms. Nothing moves when the week arrives.
  - **The states,** each with its words and one thing to do:
    - an empty week: "Nothing in your Outlook this week." in the serif voice, under the empty grid;
    - not connected: "Connect your Outlook calendar to see your week here.", what Contour reads and does, and "Connect Outlook calendar";
    - a sign-in Microsoft no longer accepts: "Sign in to Microsoft again." and the same button;
    - not set up: "Calendar isn't set up yet." and the server's words, with no button, because none could work;
    - Outlook not answering: "Your week couldn't be loaded.", the server's words and Try again.
  - **After Microsoft's sign-in** the page says once what happened: a toast for "Outlook connected.", and a note on the page for a sign-in that was stopped, refused or failed, which stays until it is closed.
  - **Connect opens Microsoft's own sign-in page only.** The button says "Opening Microsoft" until the browser leaves.
  - **The profile menu** (for the same tick): "Connect Outlook calendar", or "Outlook connected" over the Microsoft email and "Disconnect Outlook calendar", which asks first ("Disconnect your Outlook calendar?"). Nothing shows while Calendar isn't set up.
  - **Edit person** has an "Outlook calendar" line: "Connected as jo.sample@example.test since 1 Dec 2026." and Disconnect, which asks first with the person's name; or "Not connected. They connect from their own profile menu."
  - **Home's Calendar card** lists what is left today, up to 3 rows (the time, the title and "Booked here"), then "And 2 more." With nothing left it shows the next working day's, or "Nothing left today, and nothing tomorrow." It keeps one height in every state, loading too. On a phone, Home's row says "3 events left today".
  - `node scripts/calendar-week.js` checks it at 1440, 1280 and 390px, light and dark, and by keyboard.
- **A card list the rep works through keeps each card in place,** like Call logs' "To confirm". New cards join at the end, so a card never jumps while it is read. (Al-khair, 15 Nov 2026; PLAN-V17 T3-6)
- **Map page:** the map and the list sit side by side, with a divider you can drag.
- **Screens:** the site works at every width, from a phone (360px) to a wide laptop.
  - **Laptop (1024px and up):** the menu is open, and a page may use two columns.
  - **Tablet (640 to 1023px):** the menu starts folded to its icons so the page keeps the room. The cost card on Start moves under the form, with a bar at the bottom of the screen for the cost and the Start button.
  - **Phone (under 640px):** one column. The menu is "Menu", a button at the bottom of every page (`shell/bottom-menu.tsx`, PLAN-V33 T5-4, choices 36 to 38; A1 and A2 **TBC**). It opens the menu as a sheet from the bottom, in 2 columns, in the side menu's order and with its ticks (one list for both, `shell/menu-list.ts`), and marks the page you're on. While a page pins its own bar at the bottom (a company page's, Today's Speak, Start's, or the voice bar), the Menu hides and the top bar's menu button opens the same sheet. Toasts sit above the Menu and any bar (`lib/use-bar-room.ts`). Ctrl+K's "Show or hide the menu" opens the sheet too. From 640 to 767px, the panel from the left stays. The top bar is one line (a search icon, the breadcrumbs shorten with "..."). Admin tabs are one row that scrolls sideways. Tables show only the columns that tell rows apart (the rest are one tap away in the side panel). Results filters sit behind one Filters button that opens a sheet. The run page orders its cards: progress, cost, links, companies, events, setup.
  - **Nothing scrolls the whole page sideways at any width.** A wide table scrolls inside its own box.
- **Touch:** a phone, or any screen you tap with a finger, gets bigger controls (the `touch:` variant in `index.css`): buttons, toggles, fields and menu rows are 44px tall, and checkboxes have a larger hit area. Fields use 16px text so iPhones don't zoom in on focus. A mouse keeps the 36px sizes, but for the sidebar's rows: 32px with 2px between them (PLAN-V26 choice 22), and still 44px with 4px on touch and under 640px. On touch, the top bar's controls and breadcrumb links, `sm` and `icon-sm` buttons, a checkbox's hit area (and a row with one), and a source link on its own line are 44px too, and each segment of a `Segmented` is at least 44px wide (PLAN-V33 T5-5, choice 39). A link inside running text keeps its size, as WCAG allows. Still smaller on touch (**TBC**): `xs` and `icon-xs` buttons (32px) and the `sm` toggle (40px).
- **Sheets from the bottom** (`components/bottom-sheet/`, PLAN-V33 T5-3, choice 35): a phone's panels come up from the bottom, like the Menu, a task and the phone Home's Needs you today. Back closes one, and so do Esc, a tap outside and its close button, with no step left in the browser's history. The focus goes in as it opens, and back to its button as it closes; after a link inside it goes to another page, the focus goes to that page. It rises 40px and fades in over 250ms, and goes in 150ms; with reduced motion it is simply there. It is at most 85% of the phone's height, with 10px corners at the top, room for the iPhone's home bar and a 44px close button.

## Lead card

The lead card is a strip of key numbers above six tabs (PLAN-V34 Part 4, choices 25 to 30: Option 3 of the "Lead card redesign" canvas, picked by Al-khair on 6 Dec 2026; `src/apps/lead-finder/lead/card/`; built and waiting for Al-khair's look, **TBC**). Nothing from the old card was dropped, and each fact has one home tab (choice 27). Top to bottom:

- **Back, then the header:** the company's name, "Industry · City · Found 6 Dec 2026", and the badges: the result, the status, where it came from, New, HubSpot's state, and Test set ("Reset 3 Dec" for a lead a Reset made a test lead). A deleted card has a quiet "Deleted" badge.
- **The warnings,** when they apply: Exclusion (with its evidence and Override), Facts missing, Rejected (with its reason) and Verify before outreach.
- **The strip:** one box with five columns, above the tabs, so it stays in view while you switch tabs. It isn't sticky.
  - **Score:** the tier and score in `text-display` ("B · 67"), the confidence word and the tier's action, then a bar from 0 to 100 with the tier lines from the rules (never typed in). A dampener shows as a dashed piece. While a lead is excluded, no score shows.
  - **Staff in the city** with its source, and **Check** when the sources disagree ("Check. Core Signal counts 45 in all."). **Growth in 12 months** with a 36-month sparkline. **Office:** about how many m² now and needed in 2 years. **Talk to first:** a name and job title, and "4 people to call →", which opens Who to call.
  - A missing value says "Not known yet". The strip is the only place a number repeats, as a summary.
- **The action row,** under the strip: Send to HubSpot first, the page's one Navy button, then Watch, Reject, Re-check and Delete as outlines. Would call and Wouldn't call sit on the right. Once a lead is sent, Send becomes "In HubSpot ↗", a link, and nothing is Navy. Print the profile stays for Tier A. One lead's Delete has no box, just "Lead deleted." with Undo (see "Actions and forms").
- **The six tabs:** Why call now, Who to call, Size and office, Score and checks, Facts, and HubSpot and research. Choice 26 says what each holds. The open tab is in the address (`?tab=who`), and the card opens on Why call now. A tab change replaces the address, so Back leaves the card.
- **Each tab fits one 1440 × 900 screen** with the made-up lead (`node scripts/lead-card.js` measures it), except two: Size and office, which holds five parts (1,157px of 808px, with the Building row's second source), and Facts, once Core Signal's record joined it (1,051px). What to fold or move is **TBC** at the look.
- **Who to call** lists the people: the decision makers from public pages, Core Signal's senior people and Signal Hire's office, facilities, workplace and HR managers, each with a name, a job title and since when (PLAN-V34 Part 5). While Levi's switch is on (`CONTACTS_ON_CLICK_OK`), each person has **Get email · 10 credits** and **Get phone · 1 credit** as outlines: the button says what a click costs (both prices **TBC** with the accounts). Get phone says "Looking up…" until the answer comes. A button that can't work is off, and the list says why once, under it. Once a click finds something, **Save to HubSpot** holds for 5 seconds with Undo (see "Actions and forms"). Until the company is in HubSpot, it says "Send the company first". A Viewer sees no buttons, and nothing found is kept once the page closes.
- **Facts** has the company's ABN as one row of its table, next to Healthy business (PLAN-V34 T6-3, choice 41): "Trading since 2009 · 17 years · ABN Lookup" with the ABN's page on ABN Lookup, then the number as the ABR writes it ("ABN 12 345 678 901"), the entity type and the state. A cancelled ABN says "ABN cancelled since 2021", never "trading". When ABN Lookup's official name isn't the card's, a Check gives it as the ABR writes it, capitals and all. With no ABN, it says "Not known yet".
- **Results' side panel** uses the same card. The strip folds to two columns, then one, by the panel's width, the tabs scroll sideways, and the panel keeps its own tab.
- **On a phone** (under 640px): one column. The tabs scroll sideways, but the page never does. The action row wraps, with Send to HubSpot first, and touch targets are 44px.
- **AI's words carry the AI-made mark** (`AiMadeMark`), like What to say's "Written by AI. Check it before you use it." Why now and the research's cost each show once (choice 27).

## shadcn parts

| Need | shadcn part |
|---|---|
| App frame | Sidebar, Breadcrumb |
| Jump anywhere, or run an action (Ctrl+K) | Command |
| Results table | Data Table, built on TanStack Table |
| Filters | Popover with Command for multi-select, Calendar for dates, Toggle Group |
| Pick one from many (a company, an owner) | A combobox: Popover with Command, filtering as you type (principles 01 #17) |
| Lead card | Sheet, Tabs, Collapsible for the rule-by-rule reasons, Hover Card for source previews |
| Send to HubSpot | Alert Dialog, showing the preview |
| Feedback after an action | Sonner toasts, with Undo |
| Run progress | Progress, with a static live dot |
| Forms | Field, Input, Select and Checkbox, with React Hook Form and Zod |
| Charts | Chart, built on Recharts |
| Map and list split | Resizable |
| Hints | Tooltip, Kbd |
| A choice of one from a few (how often, a chart's range) | `Segmented` from the motion kit |
| A choice of some from a few (cities, weekdays) | `ChipGroup` from the motion kit |
| AI at work on a page | `AiWorking` from `src/components/ai-working/` (it holds `StepTrail` and `WaitingForClaude`) |
| Words that AI wrote | `AiMadeMark` from the same folder |
| A row's next step (Reporting's Do next, the Deals list) | `NextStepButton` from `src/components/next-step/` |

## Motion

Smooth and quick, like a well-made phone app (PLAN-V13, 11 Nov 2026). Motion shows where something went, and never decorates.

- **Springs with no bounce** move panels, tabs and indicators. A very small bounce (0.1) is only for toggles and chips. The motion kit (`src/components/motion/`, built on the `motion` package) holds them: `snappy` (250ms, an indicator or a chip), `smooth` (400ms, a panel arriving or content revealing), `soft` (350ms, bounce 0.1, a toggle or a tick). `tokens.css` carries the same curves as CSS `linear()` for a shadcn part that only needs a transition.
- **Leaving is quicker than arriving:** anything that closes goes in 150ms on the one curve, so closing feels instant. A sheet slides out, a dialog fades out, a chip's tick fades.
- **Only `transform` and `opacity` move.** Nothing animates its height, a shadow, a blur, or a colour over a big area. A colour change on a small part (a switch's track, a chip's border) uses the one curve, `cubic-bezier(0.4, 0, 0.2, 1)`, at 150ms, and a dialog's fade 250ms.
- **The tick draws its line:** the 16px tick a call gets as it lands in HubSpot draws once (`TickIn`, Motion's `pathLength`, on `soft`, about 350ms). It is the one agreed exception to "only `transform` and `opacity` move", kept to that one small icon. With reduced motion it is simply there. (Al-khair, 15 Nov 2026; PLAN-V17 T3-3)
- **The indicator slides:** the selected tab's underline, the segmented control's highlight and the selected menu item move from the old place to the new (`TabIndicator`, `Segmented`; `layoutId` in Motion).
- **Menus grow from where they open:** a popover, menu or tooltip scales from its trigger, using Radix's transform origin (like `origin-(--radix-popover-content-transform-origin)`). (principles 01 #10)
- **What you use all day barely moves:** the menu's rows and table rows never stagger or reveal. Only the selection indicator moves. (principles 02 #20)
- **A press feels physical:** a button, a chip or a tile shrinks to 0.98 while it is held and springs back on release. A chip or a tile does it through Motion (`usePress`, `whileTap`). A button does it in CSS (the `press` utility in `src/styles/index.css`: the `scale` property on the `soft` curve), because Motion's keyboard press fires a made-up pointerdown that a Radix menu trigger reads as a click, so the account menu never opened from the keyboard. A disabled button never presses. Hover still never grows or moves anything: it changes the border, background or opacity. (Improvements 1, #8)
- **Content reveals once:** a card or a list fades and rises 4px when it first shows (`Reveal`), at most 8 items one after another, 40ms apart. A number that changes rolls to its new value in table digits (`RollingNumber`). A chart's bars grow once from the baseline when the page opens, as a `scaleY` transform (never an animated height), and not at all with reduced motion (Admin's Runs and cost, PLAN-V13 T1-8).
- **A new page eases in:** the page that opens comes up from 55% to full over 160ms (`opacity` only, `useEnter` in `src/shell/app-frame.tsx`). It is never held back: the page is there and readable from the first frame. The first page of a visit has the frame's own fade, and a change inside one page (a tab, a filter) does not run it. (Improvements 1, #8)
- **Tabs and lists settle:** a tab's content fades in over 150ms when the tab is picked, and a list that a `Collapsible` opens fades in and settles 4px down over 250ms. Nothing fades out, so closing is at once. (Improvements 1, #8)
- **Light and dark cross-fade:** choosing light, dark or "follow the computer" cross-fades the page over 250ms where the browser can (the View Transitions API). Elsewhere, and with reduced motion, it changes at once. (Improvements 1, #8)
- **A live run** shows a filling progress bar and a still dot. Nothing pulses, spins or loops, ever.
- **AI work adds no motion** (PLAN-V31 choice 16; built and waiting for Al-khair's look, **TBC**). The "AI is working" piece moves only by its `StepTrail` filling and its words changing as the server reports. The top bar's sign and its list are still. Al-khair may allow one quiet motion for AI work only (A5); until then, none.
- **The mic's level meter** (`LevelMeter`): five bars follow the mic's level as `scaleY`, about 12 times a second. It follows a real signal, so it isn't a loop: silence is still. With reduced motion it is a still dot and the word "Listening". (Al-khair, 15 Nov 2026; PLAN-V17 T3-3) No screen uses it since PLAN-V18: the mic card's `FrequencyBars` (below, waiting for Al-khair's look) takes its place once he agrees.
- **Speed budget:** no animation in a table of more than 50 rows. Motion's features load through `LazyMotion` at the app's root (`MotionRoot`), late and in a file of their own: the first screen draws without them, and they arrive right after, so the main file stays small. Pages use the small `m.*` components and bring no features of their own. No dropped frames at 4x CPU slowdown in Chrome's performance panel on the Schedules control, a tab switch and the Companies table.
- **Reduced motion:** if your computer asks for it, everything changes at once. `MotionConfig` follows the setting, and the base CSS turns transitions off.
- **Loading:** content fades in. No shimmer and no bouncing dots, so shadcn's Skeleton is used without its pulse. A page that is loading shows the shape of what is coming (the rows of a table, a card, a detail page, the menu and top bar of the app), still and grey, and only after 200 ms, so a quick answer never flashes grey blocks (`src/components/skeletons.tsx`, `src/shell/shell-skeleton.tsx`). The skeleton keeps the real content's size, so nothing jumps when it arrives, and a screen reader hears one line ("Loading the leads.") in a hidden status, never the grey blocks. A click on a page whose code is still on its way dims the page you are leaving after 200 ms (`aria-busy`, 150ms), the way a table dims while its next page loads.
- **The call prep panel** (PLAN-V10) slides in from the right over 250ms and out in 150ms, and a new person or company in it cross-fades in 150ms while the panel keeps its size. The company dialog rises 8px as it fades in.
- **Log call comes into the call prep panel** like a phone app's next screen (`PushView`): the script slides 24px left and fades, and the note view comes 24px from the right (`smooth`). The panel keeps its size. Back reverses it, quicker (`exit`, 150ms). With reduced motion the views simply swap. (Al-khair, 15 Nov 2026; PLAN-V17 T3-3, T3-5)
- **Second exception, waiting for an OK (TBC):** the sign-in avatar reacts to the form. Its eyes follow the login as it is typed (150ms), it shakes its head once after a wrong try (0.6s) and waves once after a sign-out (1.8s). Nothing loops, and reduced motion keeps it still (the face still changes).
- **One exception, waiting for an OK (TBC):** the sign-in page's contour lines draw once, over 1.6s, when the page opens. They never loop, and reduced motion turns them off.
- **Glass on the menu:** one pane of see-through glass slides from row to row of the sidebar after the pointer or the keyboard focus (`GlassMenu`; `layoutId`, so only `transform` and `opacity` move). It is white at 58% (9% in dark) with a bright rim, a shine along its top edge and a soft shadow (the `--glass-*` tokens in `tokens.css`). It fades in when it first meets the menu and out in 150ms when it leaves. The selected page has its own pane, the accent's tint with its 2px bar, and it slides when you change page. Nothing is blurred and no colour ramps, because the menu behind it is one flat colour, so it is a tint with a rim, not glassmorphism. A finger never calls it up, and with reduced motion the panes simply appear. (Al-khair's Improvements 1 list, 17 Nov 2026, #7: "glass like on iPhone, a smooth hover")
- **Faint glass on the page (PLAN-V26 choice 21, which changes PLAN-V19's choice 17):** each page's header band (`.glass-band`) and Home's cards (`.glass-cards` on their grid) are see-through card colour with a bright top edge (`--glass-band`, `--glass-card`, `--glass-edge`). Nothing is blurred, because only the flat page is behind them. Text on them keeps 4.5:1 in light and dark (`src/test/faint-glass.test.ts`), and `prefers-reduced-transparency` makes them solid. Tables, rows, forms and lists stay solid. The Reporting tab has a glass of its own, frosted (next point).
- **Frosted glass on Reporting (PLAN-V30 T3-3, from "Decided in chat" 6; waiting for Al-khair's look, TBC):** the Reporting tab, and no other page, sits on soft colour fields and contour lines (`DashboardSurface`), and its cards are white frosted glass (`DashCard`, `.glass-dash`). The class, its tokens and its lint keep the old name, as Reporting's folders do (`src/apps/dashboards/`, `src/components/dashboards/`).
  - **The cards:** white at 70% (the card colour at 72% in dark, `--glass-dash`), a still 16px blur, the card's 1px border and the bright top edge. Here something is behind the cards, so the blur shows: the fields' tint and lines soften through them. The blur never animates.
  - **The fields:** three families of contour rings, like a map's hills. Each ring is its field's tint at 18%, so the colour builds towards the middle in flat steps: no gradient and no blur of its own. Mist (a pale step of Navy) sits at the top right, Eucalyptus on the left and Sand at the bottom right (`--dash-field-1` to `--dash-field-3`). Each ring is also a 1px contour line in `--border`. The fields never move, are hidden from screen readers, and are left out in print and in high contrast mode. They reach into the page's padding and are cut at its edge, so nothing scrolls sideways.
  - **Contrast:** text on the glass keeps 4.5:1 and marks 3:1, over the page, over each field's middle and over all three fields at once, in light and dark (`src/test/dashboard-glass.test.ts`). Between the cards, only the ink and the quieter ink sit straight on a field; links and other accent text belong on a card.
  - **Solid when asked:** where the browser can't blur, and with `prefers-reduced-transparency`, the cards are the plain solid card. The design lint keeps the class inside Reporting's own files (`glass-dash-only` in `src/test/design-rules.ts`).
- **Subtle glass on floating layers (PLAN-V19 T3-6, choice 17):** floating surfaces above content use `.glass-surface` (`--glass-surface` with static 16px backdrop blur: popovers, dropdown menus, selects, `Ctrl+K`, and sticky sheet headers), the sticky top bar uses `.glass-bar` (`--glass-bar` with static 14px blur) only while the page scrolls under it, and dialog, alert dialog, and sheet dims use `.glass-overlay` with a light 4px blur. Tables, forms, cards away from Home and Reporting, and the page background stay flat and solid. Blur never animates, and `@media (prefers-reduced-transparency: reduce)` (or `@supports` fallback) returns every floating layer to its solid token colour with `backdrop-filter: none`.

## Actions and forms

- **Act at once, undo after.** An action that can be undone (Reject, Watch, ticking a task) shows its result at once, with an Undo toast. If the server says no, the result rolls back and a toast says why. Whether each action does this today is **TBC**. (principles 01 #6; 04 #2, #5)
- **A real confirmation** is only for what can't be undone or leaves Contour: Send to HubSpot (an Alert Dialog with the preview), starting a run that costs money (the cost shows first), Reset, and a delete of many leads or of a run. Never "Are you sure?" for something an Undo can fix.
  - **Reset** always asks first, because the next runs may research its companies again at a cost. The box gives the numbers from a fresh preview, like "12 leads become test leads, so the next runs can research these companies again, at up to US$2.50 each. 3 stay as they are: 2 in HubSpot and 1 rejected." Then Undo, and Restore later on the run's page (PLAN-V34 choices 4 to 7).
  - **Delete** is a recycle bin. One lead has no box, just the Undo toast ("Lead deleted."). Many leads, or a run, get one box with the numbers, then Undo. Each box says which tool does what: Reject is for a bad lead, Reset for an old test run, and Delete for clutter, like a duplicate (PLAN-V34 choices 8 to 11).
- **The 5-second hold** for a send to HubSpot started from a card or a dialog: the preview first, then 5 seconds with Undo before it sends (`src/lib/hold.ts`). Focus moves to Undo, and Undo, Esc or closing sends nothing. The Assistant's card, Results' bulk add, a deal's Fill in HubSpot (its dialog still says "Update HubSpot?") and Make it a task use it (PLAN-V29 choice 34), and so does Save to HubSpot for a person on the lead card's Who to call (PLAN-V34 choice 38): one click, then 5 seconds with Undo, then the contact is made and linked to the company.
- **The command voice waits for you to finish** (PLAN-V33 Part 2, choices 8 to 14; built and waiting for a look, and the numbers are **TBC** at Levi's test, L3). One pause rule in both modes: 2 seconds of quiet ends the talk, or 4 seconds when the words sound unfinished or pass 10 real words ("um" doesn't count). The numbers live only in `TIMES` (`apps/assistant/voice/bar-session.ts`).
  - **Done is never needed, and always there:** the Navy button, with Enter, ends the talk at once. In a conversation it ends the turn and the mic listens on; Stop, an outline, ends the conversation. The bar's buttons: Type instead, Cancel (Esc), Stop (in a conversation only) and Done (Enter). The hint: "Pause when you finish, or press Enter." ("or tap Done" on a phone).
  - **Enter is Done only when nothing else wants it:** a box, a focused button or link, or an open dialog or menu keeps its own Enter.
  - **The pause shows on Done:** a 2px bar empties over the wait while you're quiet, and fills back when you speak. With reduced motion, the seconds show as a number. A screen reader hears "Listening" once.
  - **A held V** talks until you let go, press Esc or Done, or 2 minutes pass.
- **The review card listens while it is open** (choice 13): "send it" and "cancel" work after other words, and so does the research card's "yes". Typing in a box pauses it ("You're typing in a box. Leave it, then say it again."), and leaving the box starts it again. It stops on Send, Cancel, Esc, closing, a hidden tab, 2 minutes of quiet or a mic failure. The strip says "Listening. Say 'send it', or press Enter." (on touch, "or tap Send"), with no countdown. A send still waits in the 5-second hold, and a spoken "yes" waits in it too before a research starts ("Starting research in 5 s.").
- **A batch send** (Call logs' "Send 7 to HubSpot") opens an Alert Dialog with the totals from a fresh preview: "7 calls, 3 tasks, 2 field changes". Then a bar fills, and each card holds its tick about a second before it leaves. (Al-khair, 15 Nov 2026; PLAN-V17 T3-6)
- **Fields forgive.** A field accepts any reasonable way of typing a value and stores one strict form. "$1.5M", "1,500,000" and "1.5m" are the same budget, and "300 staff" and "300" are the same count. Only a value it truly can't read gets an error, in plain words. Which fields do this today is **TBC**. (principles 02 #18)
- **Long forms group:** about 5 to 7 fields to a group, each group with a title. (principles 02 #16)
- **A note being written is kept in the browser** until the server has it, through a refresh or a closed panel. A failed save keeps the text and says so: "Not saved yet. Try again." (Al-khair, 15 Nov 2026; PLAN-V17 T3-5)
- **A card edits in place:** Edit (or E) opens its fields. Each field saves when it is left, and Esc puts it back. (Al-khair, 15 Nov 2026; PLAN-V17 T3-6)
- **Leaving a card out of a batch** (X, or "Leave out") keeps it in place, dimmed, with "Put back" instead of an Undo toast. Dimmed means its title, summary and parts take the quieter text colour (`--muted-foreground`), not lower opacity, so every line still passes 4.5:1: about 6.8:1 on a card and 5.8:1 on the selected tint in light mode, 7.0:1 and 6.1:1 in dark. Its status line and buttons stay at full strength. (Al-khair, 15 Nov 2026; PLAN-V17 T3-6, T3-8)
- **A row's next step is one shared button** (`NextStepButton` in `src/components/next-step/`, PLAN-V31 choice 35; **TBC** at Al-khair's look). Reporting's Do next and quick actions and the Deals list draw a step the same way, so it has one name and one flow wherever it shows. The server picks a deal's step from its top flag.
  - **Call now** (no recent contact, or stuck in its stage) opens the company's page with call prep.
  - **Set a next step** opens the deal's page, whose fills set the empty field.
  - **Fix the close date** opens the deal's page, until a review card can move a date already set in HubSpot (A7).
  - **Add a contact** (too few contacts, no decision maker, or a senior contact not contacted) opens the deal in HubSpot in a new tab, until a flow exists here (A8).
  - **Open**, for any other flag or none, opens the deal's page. With no deal, it opens the company in HubSpot.
  - A step this person can't take opens the deal instead: Call now needs the Companies tick and call prep, and Add a contact needs a HubSpot user.
  - A button that only opens a page is a link, so it opens in a new tab too, and a click sends nothing. One that leaves Contour says so to a screen reader ("opens in a new tab").
  - It is an outline, and the page picks its one Navy button. Its name ends with its row for a screen reader: "Call now, Northwind".

## Reporting

The Reporting tab was called Dashboards until [PLAN-V31](../plan/PLAN-V31.md) (4 Dec 2026). Home is "my day", and Reporting is "how are we doing". Each module is a report: the Overview, the BD pipeline and the Sales pipeline. [PLAN-V30](../plan/PLAN-V30.md) T3-3 (2 Dec 2026) set its look, from its "Decided in chat" 2 to 6 and choices 21 and 27. PLAN-V31 added one screen, quick actions and nudges, from its "Decided in chat" 3 to 6 and choices 22 to 31. All of it is built and waits for Al-khair's look: until he has compared the screens with the design canvas's page 3 and seen PLAN-V31's changes, every rule here is **TBC**. The shared pieces are in `src/components/dashboards/` (`index.ts` lists them), and they take the server's JSON as it comes. The page is in `src/apps/dashboards/`. Code comments that point at DESIGN.md "Dashboards" mean this section.

- **The name and the address** (PLAN-V31 T3-1): "Reporting" in every word people see, from the website and the backend. Ctrl+K still finds it by "dashboard". The address is `/reporting`, and a report's is like `/reporting/bd`. The old `/dashboards` addresses send people on, with the rest of the address (`?scope=me`). Admin's settings group is "Reporting targets". The API paths (`/api/v1/dashboards`), the access ticks (`dashboards.*`), the folders and the glass's class keep the old name: nobody sees them. In the menu, Reporting comes second, after Home (see "Layout").
- **One screen** (PLAN-V31 "Decided in chat" 4, choice 28, T4-1): on a laptop, a report fits the screen, so nobody scrolls to see it, and detail opens on a click. It holds from 1280 by 700 pixels up (`ONE_SCREEN` in `src/apps/dashboards/one-screen.ts`). The chat said about 1280 by 800; 700 is the build's (**TBC**). BD and Sales, top to bottom:
  - the title row: "Reporting", the reports' tabs and Whose numbers;
  - the question and today's answer in one strip, with the quick actions at its right;
  - 4 compact KPI cards in one row;
  - the main chart and the top 3 rows of Do next, side by side, down to the foot of the screen. Each other chart is a tab beside the main one, drawn when it is picked. "See all 8" opens all of Do next in a side panel from the right, grouped, with every button.
  - **Nothing is cut:** a name too long for its line ends with "..." and shows whole on hover, in the side panel and to a screen reader. A chart or a list too tall for a short screen scrolls inside its card, never the page.
  - **Below that size** (a small window, a tablet, a phone), the page scrolls as before: the question, the quick actions, the full KPI cards, the charts side by side where there is room, then all of Do next.
  - **The Overview isn't fitted:** it has no chart and no Do next, so it scrolls when its cards don't fit. With the test's sample data it is about 810px tall at 1280px wide, so it scrolls a little at 1280 by 800 and more at 1280 by 700 (**TBC**).
  - **The check:** `node scripts/one-screen.js`, from `engine/frontend`. It opens BD and Sales in Chromium with long made-up names and 8 rows of Do next. It checks that the page doesn't scroll at 1280 by 800 or 1440 by 900, that "See all 8" and the side chart open with no scroll, and that a phone (390 by 844) scrolls. It passed on 4 Dec 2026 (`72b2800`). The same sample data also fitted at 1280 by 700, in light and dark, that day.
- **Question first.** Each report answers one question, and its first card says so: "This report answers", the question, then today's answer as a verdict and one sentence: "Not yet. 12 of 16 first meetings booked. Leads stall after the first call." The server's code writes the answer, never Claude. On the page that scrolls, the answer is the biggest text on the report (24px), with the verdict in 600. On one screen it is a strip: the question at 14px in the quieter ink, and the answer at 18px on the same line where there is room. There, "This report answers" is said to a screen reader only, and the KPI numbers (24px) are bigger than the answer (**TBC**).
- **Quick actions** (PLAN-V31 "Decided in chat" 5, choice 29, T4-2): one main button and at most two others, each a flow the site already has. They sit at the right of the question's strip, or under the answer when narrow.
  - **BD:** "Call the next lead" (main: call prep for the lead waiting longest for a follow-up) and "Draft all follow-ups" (a card for each lead waiting, one at a time).
  - **Sales:** "Nudge quiet deals" (main: a nudge for each quiet deal, one card at a time) and "Fix close dates" (the Deals list, showing only the deals whose close date has passed). On Whole team it shows everyone's deals, and on Just me the list's own default (**TBC**).
  - **The Overview has none:** its cards link into each report.
  - **Only what can be done:** a quick action with nothing to do, or one this person can't take, is left out. So a Viewer has none.
  - **The first one shown is Navy.** While the page has another main button (a picked step's "Draft all"), all of them are outlines. What a button does beyond its name is in a tooltip, and in words a screen reader hears.
- **A KPI card,** top to bottom, as the page that scrolls and the Overview show it:
  - the name, and its status at the right;
  - the value, 24px and 600 (money through `Money`, short: A$1.01M), with its target as its anchor: "12 of 16" (see "Nudges");
  - on Sales' "Deals gone quiet", the money at risk as its main line (see "Nudges");
  - the change since the last period, with its arrow: "Up 2 on the 30 days before";
  - the bar to its target, with "4 to go" or "Target hit" (see "Nudges");
  - the target ("Target 16 this month") and, when time matters, the pace ("Where we should be today: 14");
  - the last 8 weeks as a small line: the muted ink, this week's dot in the accent, every week in words for a screen reader;
  - the one-line meaning, and a note if any ("Counts Contour's call logs only").
  - A blank target shows no target line, no pace, no bar and no status.
- **A KPI card on one screen** is a glance: the name, the value with its status at the right, the bar, and the meaning in one line (or the money at risk in two). The rest (the target's words, the pace, the change and the note) shows on hover over that line, and a screen reader hears it all. No trend line.
- **Nudges that help people act** (PLAN-V31 "Decided in chat" 6, choice 31, T4-4; each **TBC** with Levi). They help, and never push: no fake urgency, no countdown that isn't real, and no rep shown up in front of the team (see "Banned").
  - **The target as the anchor:** beside a count or money with a target, "12 of 16", with "of 16" at 14px in the quieter ink. None for a share or a ratio: its target line says it.
  - **Progress to the target:** under the number, a still bar 6px tall. The track is `--muted` with a 1px `--input` outline, as a stage's whole has, so the target's end shows; the part done is the quieter ink at 70%, and today's pace is a 2px tick in the ink, with a 2px ring of the card's colour where it crosses the bar. Beside it, what is left, in the server's words: "4 to go", "A$120K to go". The bar is hidden from screen readers, because the words say it.
  - **"Target hit" once:** the first time a number reaches its period's target, the bar's line says "Target hit" with the On track mark. Nothing moves. The browser remembers it (`reporting.targetsHit`): a quarter's number says it again in the next quarter, and a rolling one ("Last 30 days") once it has dropped under its target and reached it again.
  - **One lit number:** the number furthest behind its target (or its pace, when time matters) is in `--accent-strong`. None is lit when all are on track, and a number with no target isn't lit. The server picks it, and the page keeps at most one. It bends a colour rule (see "Colour", **TBC**).
  - **Open loops:** "2 follow-ups waiting" in the quieter ink, beside Do next's title on BD.
  - **Loss framing:** on Sales, "Deals gone quiet" says the money at risk as its main line, under its count: "A$240K at risk in 2 quiet deals" (or "overdue", or "quiet or overdue"). With no amount on any of them: "2 quiet deals at risk, with no amount in HubSpot". The card's "Worth ... in all." note gives way to it, so the card shows one sum.
  - **Few choices:** at most 3 quick actions, and 3 rows of Do next on one screen.
  - **The reps by name:** BD's chart of reps is in name order, not ranked, and no rep is shown in red.
  - **Contrast,** checked on 4 Dec 2026 with the `dataviz` skill's validator and `src/test/dashboard-glass.test.ts`, on the frosted cards over every field. Light first, then dark: the part done on its track, 3.1:1 and 3.9:1 (on the card, 3.4 to 3.7:1 and 4.3 to 4.6:1); the pace tick on its ring, 15.1:1 and 10.9:1 (on the track, 12.6:1 and 9.7:1). The ring is there because the tick straight on the part done would be 4.1:1 and only 2.5:1. Run as one palette, the part done, the tick and the lit number pass the validator's contrast, colour-blind and normal-vision checks (worst distances 33.2 and 22.8, against a target of 8). They fail its lightness band and chroma floor, which the validator scopes to a chart's series colours, not greys and one accent, so those don't apply (**TBC**). **The track's outline:** `--muted` on the card is only 1.1 to 1.2:1 in both modes, under the validator's 2:1 for a scale's lightest step, so the track has a 1px `--input` outline (4 Dec 2026). The outline is 3.1 to 3.3:1 on the frosted card in light and in dark, so the end of the bar, the target, shows. The words say it too ("12 of 16", "4 to go").
- **Two more numbers** (PLAN-V31 choice 30, T4-3; **TBC** with Levi, L2). Each has its switch in Admin's "Reporting targets", on to start: "Sales: show the value at risk" and "BD: show days to first meeting".
  - **Value at risk** (Sales): the open money in quiet or overdue deals, each deal once. It is the main line of "Deals gone quiet" (above).
  - **Days to first meeting** (BD): the median days from a lead's first call to its first meeting over the last 90 days, from 5 leads. It is a note under the funnel: "9 days from first call to first meeting, the median of the last 90 days."
- **Status words and colours:** On track is Olive with a circle and a tick. Watch is Sand with an eye. Behind is Ochre with a clock and a mark. Needs you is Ochre with a raised hand. Amber is only for Behind and Needs you. A status always shows its word and its icon. In a tab, where a badge would crowd, it is the icon in its colour, with the word in the tab's name.
- **Every chart has words:** a title that says exactly what it shows, a line on how to read it, the numbers beside the bars, and a key when there are two or more colours or a tick.
  - Bars are the muted ink at 70%. The one lit bar (you, in a team's chart, or the money won) is the accent. A whole with a solid part (a stage's deals, and how much counts in the forecast) is an outline. A target or a pace is a 2px tick in the ink, with a 2px ring of the card's colour where it crosses a bar, so it keeps 3:1 on the lit bar and in dark mode (4 Dec 2026; without the ring it was 2.7:1 on BD's lit bar in light and 2.0 to 2.6:1 in dark).
  - A funnel marks its biggest drop in words, "Biggest drop", with its icon: the step the server marks, else the one with the lowest share that went on.
  - A chart of kinds, like Ops' stages, uses `--series-1` to `--series-4` in that order: Plum, Teal, Cobalt, Olive green. The light steps are the plan's, checked on 2 Dec; the dark steps were picked for the dark card. In that order, neighbours pass every check of the dataviz validator in both modes (the worst colour-blind distance is 9.6 in light and 10.0 in dark; the target is 8). Teal and Olive green are close (11.5 in light and 11.6 in dark, under the validator's 15), so they are not neighbours in the order. A chart where they can still touch names each kind on the chart.
  - Amber stays for "At risk", always with its icon and word: it sits close to Olive green, and nearly matches it for a colour-blind eye.
- **Clickable rows:** a click, Enter or Space on a funnel's step, a rep or a stage picks it, and the list below shows only that. Again, or "Show all", lets it go. A picked row has the selected rows' Navy tint and edge. "Show all" keeps its room while it is hidden, so nothing jumps.
- **Do next:** the rows behind the answer, each with one-click buttons ("Draft a follow-up", "Call now", "Open a deal", "Set a reminder"), and one button for a group ("Draft all 4"). Drafts go to the Assistant for a person to check; nothing is sent on its own, and the list says so. The buttons are quiet outlines, and a page makes at most one of them Navy. A button that only opens a page is the shared next step (see "A row's next step" under "Actions and forms"). On one screen, the top 3 rows show, two lines each with their first button, and "See all 8" opens the rest in a side panel. The server still sends up to 8 rows.
- **Whole team or Just me** is the `Segmented` control. Without a HubSpot user linked to the account, "Just me" is greyed out and the reason shows beside it. On one screen it sits in the title row.
- **The switcher and the star:** one report means no switcher. Two or more are tabs (links, as on Admin), Overview first, each with its status. The star at the end of the row makes the open report the one that opens first; pressed again, Overview does. No drag-and-drop, and no reports a person builds.
- **The look:** frosted cards over soft colour fields and contour lines. See "Frosted glass on Reporting" under "Motion".
- **The page** (PLAN-V30 T3-1 and T4-1 to T4-3, PLAN-V31 Parts 3 and 4; built, waiting for a look, so TBC like the rest of this section):
  - **The title:** with one report, its name ("BD pipeline"); with tabs, "Reporting", and the tabs name the open one. `/reporting` opens the star, else the first one built here, at its own address, so a later star never swaps what is on screen. Whose numbers stays in the address (`?scope=me`), so a link keeps it.
  - **A picked step lists who stopped there** in place of Do next, with its full count and "The 3 most urgent of 28." when the list is cut. On the biggest drop, "Draft all 3" is then the page's one Navy button. When none of the list is on the screen, it comes into view.
  - **One pick at a time:** a step, a bar, a stage or the money won. Picking one lets the other go. A picked BD bar lists that rep's first meetings (or that week's, on Just me), without the rep's name on each row. Your own bar is lit on the whole team's chart, and the key says "You" and "Everyone else".
  - **Do next is grouped by why each row is there,** in the server's order: Pre-reads to draft, Waiting for a follow-up, Met, no deal yet, Not called yet. A lead not in HubSpot yet opens its own card from its name, and has no Call now.
  - **Each button goes to a flow the site has:** Draft a follow-up and Set a reminder open the Assistant's task card, drafted with no AI (a follow-up is a call task, "Follow up with Northwind", due the next working day). Draft the pre-read starts the pre-read and opens its page. Call now opens call prep, and Open a deal opens the deal on the Deals tab, else the company in HubSpot in a new tab: a button that only opens a page is a link. "Draft all" for follow-ups opens one card at a time, the next after each send; closing a card stops it, and a toast says where. AI drafts a pre-read, so a button that starts one says so as Meetings' "Draft it" does, in a tooltip and words a screen reader hears after its name: "AI drafts each pre-read. You check each one on Meetings before it's sent." on "Draft all 4". Its toast says "AI is drafting 4 pre-reads. Check each one on Meetings, then send it."
  - **Loading keeps the page's shape,** Whose numbers' row included, so nothing jumps when the numbers come (a layout shift of 0 in Chrome, at 1440 and 390px, 2 Dec, on BD, Sales and the Overview). On one screen, the switch's room is kept in the title row; its layout shift hasn't been measured yet (**TBC**).
  - **Sales pipeline (T4-2):** the main chart is a line chart of the quarter. The money won is the accent's solid line, with a dot at Today. The forecast goes on from it in the accent's dashes, to a hollow dot at the quarter's end. The target's pace is the muted ink's dashes, with a dot at Today, so the two dots compare. The Today line is a hairline named at its top. The key mirrors the marks with short lines, and gives the forecast and where we should be today ("Forecast A$1.53M"). Pointing at the chart writes that day's money won and pace under it, as the trend does. A click, Enter or Space lists the deals won, newest first ("The 25 newest of 40.").
  - **The stages chart** is an outline for each stage's open deals, with the part that counts in the forecast solid. Under each bar, in words: "Counts in the forecast A$500K. 3 deals, 1 gone quiet." A stage with no deals says "No open deals." and draws nothing. A picked stage lists its deals, quiet first, under its weight and its HubSpot stages.
  - **A deal's row is named by its deal** ("Northwind - Fitout"), with its company beside it when the deal's name doesn't say it. The name opens the deal on the Deals tab, or the company for a deal won. Draft a nudge (a call task), Send the proposal (an email task) and Hand over to Ops (the server's task) open the Assistant's task card, with the deal named first in its words. Move the date opens the deal on the Deals tab.
  - **A trend of one week is left out:** Sales' cover and quiet deals only know today's, and one dot says nothing the number doesn't.
  - **The Overview shows numbers only** (PLAN-V31 choice 26, T3-3; it changes PLAN-V30's choice 26 and T4-3): the question and its answer, then one full KPI card for each report this person may see, led by the one to look at first. Each card has the report's name over the number's, its answer line as the one line of why, and "Open BD pipeline" in the same scope. No charts, no Do next and no quick actions. Its "Needs you today", with Core Signal's newest big move, moved to Home (see "Layout"). With the Overview tick alone, only the answer and its notices show.
  - **Money reads one way:** since PLAN-V30's second review (2 Dec), the server's sentences write money as the site does: A$900K, A$1.01M, A$9,800. Al-khair hasn't confirmed this choice yet (**TBC**).

## Speed

From principles 07 (a Strapi article, updated June 2026), with Google's targets added.

- **Targets** (Google's Core Web Vitals, "good" when 75% of visits meet them): the main content shows within 2.5 seconds (LCP), a click or key answers within 200ms (INP), and the layout barely jumps (CLS 0.1 or less). Use INP, not the older FID.
- **Where it's measured:** Lighthouse on the production build, on Home, Results and Companies. Starting numbers are **TBC**: nothing has been measured against these targets yet.
- **First-visit budget:** the JavaScript of the first visit, from `node scripts/bundle-report.js`. The number is **TBC**: set it from the first measurement. After that, a library that grows the first visit needs a reason. On 17 Nov 2026, with Improvements 1: 236 kB of JavaScript gzip in 36 files and 24 kB of CSS (about 3 kB of JavaScript more than PLAN-V18's last recorded run, 232.9 kB, across the whole branch; not split out by feature). On 1 Dec 2026, at PLAN-V29's merge: 251 kB of JavaScript gzip in 55 files and 25 kB of CSS, from 244 kB in 41 files on `master` before it. The growth is our own code (`src` in the main file, 193 to 209 kB raw), not a library. On 2 Dec 2026, with the Dashboards tab (PLAN-V30 T3-1, T4-1): 253 kB in 60 files, from 251 kB in 55; the page is its own lazy file (14 kB gzip), and the five more files are small shared parts (icons, the tab's name) the page and the first visit now share. On 4 Dec 2026, with all of PLAN-V31 (`plan-v31-f` at `72b2800`, built with `npx vite build`, then `node scripts/bundle-report.js`): 257 kB of JavaScript gzip in 65 files and 26 kB of CSS, from 253 kB in 60 files on `master` before it (`c99b5ad`). The growth is our own code (`src` in the main file, 212 to 222 kB raw), not a library. The top bar's AI work sign loads late, in its own file (2.8 kB). Reporting's page file is 20 kB, from 19 kB. The Deals page loads 27 kB on top of the first visit, from 37 kB, since it no longer uses the shared table. On 6 Dec 2026, with all of PLAN-V33 (`npx vite build`, then `node scripts/bundle-report.js`): 262 kB of JavaScript gzip (268,490 bytes) in 66 files and 27 kB of CSS, from 258 kB (263,802 bytes) in 65 files on `master` before it (`640cde3`). The growth is the phone's Menu at the bottom and its sheet, the Assistant's tabs and Needs you's new list. The motion kit stays out of the first visit: a part from its index brought about 6.4 kB more, and `src/test/first-visit.test.ts` now fails on that. Opening Today adds 59 kB and Tasks 45 kB. On 6 Dec 2026, with all of PLAN-V34 (`npx vite build`, then `node scripts/bundle-report.js`): 262 kB of JavaScript gzip (268,664 bytes) in 65 files and 27 kB of CSS, from 268,490 bytes in 66 files on `master` before it (`befb5bd`), so 174 bytes more. The new card, Reset and Delete load with their pages: opening a lead adds 63 kB (from 45 kB), Results 149 kB (from 130 kB), a run's page 53 kB (from 43 kB) and Runs 35 kB (from 22 kB). Admin's Newsletters tab is its own file (5 kB).
- **Already in this file:** page code loads per page, Motion loads late (`LazyMotion`), skeletons keep the real size so nothing jumps, text shows in a system font until the fonts load, and tables of more than 50 rows don't animate.
- **Switching finds its data waiting** (Improvements 1, #10: "no delay when switching things"). Once a page's own list is in and the browser is idle, the lists its next switches show are asked for quietly (`src/shell/warm.ts`): Call logs asks for its other two tabs, and Meetings for the other of Upcoming and Past and the other choices of whose. A project that sets `warm` on its `AppModule` (Relationships does) also gets the code and the first reads of its other pages while someone is on one of them, and on Home the code of the pages they may use (`src/shell/warm-module.ts`). Nothing is warmed on a connection that asks to save data or is slow, and a project whose first reads are costly (the Lead Finder's lead counts) leaves it off. The asks are the pages' own query options, so a click joins a request that is running, and a list older than 15 seconds still refreshes quietly.
- **No layout work in the middle of a click:** `Segmented` brings its chosen segment into view on the next frame, and only along its own row (`scrollIntoView` also scrolled the page, and cost 108ms at 4x CPU on Call logs' History). `DataTable` writes its fill height straight onto its box, not into React's state, which made every row render a second time.
- **Measured** on 17 Nov 2026 in Chrome over DevTools, on the production build with made-up data, 100ms added to every request and a cold start. Before, 4 of the 8 switches between Call logs' tabs, Meetings' views and the menu showed grey blocks, and the three tabs and views that waited on the server took 142 to 176ms. After, none shows grey blocks, none asks the server, and those three take 27 to 33ms. At 4x CPU slowdown, History took 521ms before the `Segmented` change and 194ms after. Opening Companies at 4x takes 0.3 to 1.2 seconds, and it varied from run to run: that is drawing 50 rows, not waiting (what more it needs is **TBC**). It is one machine and a few runs, so a few tens of milliseconds is noise.
- **Typed searches** wait about 250ms after the last key before asking the server. Cached data shows at once and refreshes quietly (React Query). (principles 07 #12; 04 #6)
- **Server settings** (compression, HTTP/2, cache headers) belong to App Platform. What it does by default is **TBC**.

## The website as an app

The website installs like an app, and opens at once even when the connection is gone (Improvements 1, #9, 17 Nov 2026).

- **Installable:** `public/manifest.webmanifest` says it is Contour, opens at the home page in a window of its own (`standalone`), and offers four shortcuts: Call logs, Meetings, Companies and Start a run. The icon is two contour waves on Navy (`public/icons/`: a plain one, one a phone can cut to a circle, and Apple's), drawn by `scripts/make-icons.py`. The page head carries the browser bar's colour and the iPhone home screen tags.
- **Install from Ctrl+K:** "Install Contour on this device" where the browser can install the site (Chrome, Edge, Android), and "Add Contour to your home screen" with the steps on an iPhone or iPad. Nothing is offered once it is installed, or when the window already is the app.
- **The browser's bar takes the page's colour,** in light and in dark, and follows the computer's own switch while the choice is "follow the computer" (`matchBrowserBar` and `watchBrowserBar` in `src/shell/theme.ts`).
- **A service worker keeps the shell** (`src/pwa/sw.js`; the build writes it to `dist/sw.js` with the list of files, in `vite-pwa.ts`, with no new package; only the production build registers it). It keeps the shell and the files the first screen needs when it installs, serves every page address from them, and keeps other `/assets` files the first time they are fetched. It never touches `/api`, another site, a write or a failed answer, so nothing behind a sign-in is ever kept.
- **An update waits.** A new version installs in the background, and a notice says "A new version of Contour is ready" with a Reload button. Nothing reloads by itself, so a note being written is never lost. It looks for a new version every hour, and when the page comes back into view after 10 minutes away.
- **Checked** in a real Chrome (headless, over DevTools, because the in-app browser blocks service workers): install, the shell and a deep link offline with no network bytes, nothing from `/api` kept, and an update that waits and then takes over on Reload. **TBC:** on the live site after the next deploy, `/sw.js` and `/manifest.webmanifest` answer 200 and Chrome's Application panel calls the app installable ([the run book](deploy/README.md)).

## Icons

- Lucide, the set shadcn uses: outline, a 1.5px line, 16px in tables and buttons, 20px in the sidebar.
- An icon always has a label or a tooltip.
- **Optical centre:** an icon that looks off-centre in its box, like a play triangle or an arrow, is nudged by eye, not left on the grid. (principles 01 #2; 03 #17)

## Words on screen

- Plain words, sentence case, one idea per line. Buttons say what happens: "Start run", "Send to HubSpot", "Reject".
- Estimates look like estimates: "about 3,000 m²", with the label "estimated".
- Errors say what happened and what to do next: "HubSpot didn't answer. Nothing was sent. Try again in a minute."
- Empty states use the serif voice: "No leads yet. Start a run to see companies here."
- Titles say exactly what they show: "Leads to call this week", not "Insights". (principles 03 #9)
- Say it once: a status or a label shows once per item, not as a badge and again in the text. (principles 03 #2)
- No em dashes, no hype, and no "AI-powered".

**AI work** (PLAN-V31 Part 2, from "Decided in chat" 2 and choices 14 to 21; built and waiting for Al-khair's look, **TBC**)

AI work shows the same way on every page. Its words live in one file, `src/components/ai-working/words.ts`.

- **One piece for AI at work** (`AiWorking`), top to bottom:
  - the Cpu icon in the quieter ink, then the verb and the subject at 14px and 600: "Reviewing Northwind's deal";
  - what AI is doing now, from the server: "Reading 12 news items";
  - the steps, with `StepTrail`, filled from the server's `stage`, never on a timer;
  - about how long it takes, from the median of past requests: "Usually about 20 seconds" ("Usually a few seconds" under 10). With fewer than 5 past requests, it says nothing about time;
  - whether you can leave: "You can leave this page. We'll tell you when it's done." The deal review, call prep, the pre-read, the Research report and a Lead Finder run say it, only while the top bar follows the task: the person's own, so never a schedule's run, a teammate's task or a morning job's (`useAiWorkFollows`). Call notes, which take seconds, and the Assistant's research panel don't;
  - the wait line, while there is a queue at Claude: "Waiting for Claude: 1 ahead of you." (`WaitingForClaude`).
- **Its title follows the state:** "Waiting to start reviewing Northwind's deal", "Reviewing Northwind's deal", "Finished reviewing Northwind's deal" and "Couldn't finish reviewing Northwind's deal". A failure stops the trail at its step and says why in the error words, in the Terracotta ink with its icon, beside the page's own Try again.
- **Five verbs:** Researching, Reviewing, Writing, Checking and Reading. Al-khair named the first four on 4 Dec; the plan added Reading (choice 15, **TBC**). Each task has its verb and its steps:
  - a deal review: Reviewing, with Reading the deal, Checking HubSpot and Writing the review;
  - call prep: Researching, with Reading HubSpot, Checking the web and Writing the script;
  - a pre-read: Writing, with Reading HubSpot, Writing the summaries and Ready for you to check;
  - call notes: Reading, with Reading the note and Sorting it;
  - a Research report and a Lead Finder run: Researching, with no steps. A run keeps its progress bar and feed.
- **"Loading" is for plain data only,** like "Loading the deals.". AI work never says it. A test reads every string on every page and fails on "Loading" said for AI or its work (`src/test/screen-words.test.ts`).
- **A screen reader hears one polite line,** one sentence for each change: a new state, a new step or a new "now", and the start of a wait. A count that moves on, or a queue that gets shorter, isn't said again. A page with its own live line turns the piece's off.
- **Where it shows:** the deal review (under its quick review, which says "From the deal's checks. Claude's review is on its way."), call prep (in place of its old Searching bar; the button says "Researching…"), the pre-read, call notes, the Research report's header, the Assistant's research panel, and the top of a Lead Finder run's Progress card.
- **The top bar's sign** (choice 19): "AI working: 2", an outline button with the Cpu icon in the quieter ink. It shows only while AI work you started runs, and it is still. A phone shows the icon and the count. A click opens "AI work": "Running now" (each task with a still dot, its title, "Step 2 of 3: Checking HubSpot", "Started 3 minutes ago" and "Open"), then "Ended in the last 10 minutes" (a tick or a warning, with the server's words). With nothing running, it says "Nothing is running now."
  - It asks the server when the page opens, when the window comes back into focus, after any write the server took, and every 5 seconds only while something runs (or, for up to 2 minutes, while a task it saw is missing from the list). Nothing polls when nothing runs, and a reload keeps the sign.
  - Only your own work shows: never a schedule's run or a morning job's.
- **The "done" notice** (choice 20): when a task you started ends while you're on another page, a toast says "Deal review ready: Northwind" with "Open" (for 10 seconds), or the failure in the error words (for 15). Once per task, even after a reload, and never on the task's own page.
- **The AI-made mark** (`AiMadeMark`, choice 21): the Cpu icon and "Written by AI. Check it before you send it." in the quieter ink. It goes on the deal review, call prep's script, the pre-read's summaries (the short "Written by AI"), the Research report and the Assistant's drafts. Where the text can be edited, an edit turns it into "Edited by you", with a pen. Nothing is sent from the script or the Research report, so "Check it before you use it" may fit better there (**TBC**).
- **No sparkles and no "AI-powered"** (see "Banned"): the Cpu icon marks AI work in these pieces.

**Where an AI line came from** (PLAN-V32 T1-2 and T1-3, choices 6 and 7; built and waiting for Al-khair's look, **TBC**)

Each AI line says where it came from in one quiet line under it, in words, never a code like C1, F3 or R1 (`SourceLine` from `src/components/sources/`, its words in `words.ts` there).

- **One source** is its name, with its date where the date names it: "Call, 2 Nov", "Research report, 2 Dec", "Web page, 14 Nov", "Saved note, 3 Oct". "HubSpot deal", "Deal checks", "HubSpot" and "Lead Finder card" have no date.
- **Many of one kind:** "From 10 calls, 8 Sep to 2 Nov". **Many kinds:** "From the HubSpot deal and 3 calls", in one set order, naming at most 3 kinds, then "and more".
- **A date shows once.** It is built from the source's kind and date, never from its label, in one short form (`formatShortDate`: "9 Sep", with the year only when it isn't this year, and "Sep", never "Sept"). Where the text around the line already says the date, like a news item's, the line leaves it out.
- **A click opens the list:** each source once, with its date, who was on a call ("Priya Nair with Dana Reid") and its link. "Open in HubSpot" hides for a person with no HubSpot user. A screen reader hears "Source: from 10 calls, 8 Sep to 2 Nov".
- **Where it goes:** each line of the deal review (one line for the whole suggested email), one line for each part of call prep's script (not each sentence), "Before you dial" and each pre-read summary. `SourceChip` is gone. On a deal's page, a list row puts its source after its text ("· Call, 19 Oct"), so the page stays short; only "Do this week"'s sentence keeps its line under it (PLAN-V32 T2-4, **TBC** at the look).
- **The rule stays:** each AI line still needs real fact ids, or it is dropped. The ids stay in the data. A test helper (`src/test/fact-ids.ts`) fails a test if one shows.

## Errors and the connection

PLAN-V15 (12 Nov 2026). The words for every case are in `src/api/words.ts` ("Words for errors" in the plan): what happened, what it means for you, and what to do.

- **Never on screen:** a command, a settings file, a local address, a setting's own name or a code file's name. A test reads every string in the app and checks this (`src/test/screen-words.test.ts`). Those go to the backend's log, under the request id.
- **The error box** (`ErrorState`): the title, the next step, the wrong fields of a form in plain words ("Name: Fill this in."), Try again (always), then "Details for support" folded away: the status, the code, the request id, the time and the page, with "Copy the details".
- **The connection bar:** one thin line at the top of the page area while the connection isn't fine, instead of a red box in every card. Ochre for "You're offline" and "Contour can't reach its server", Cobalt for "Contour is updating". It checks every 10 seconds with a countdown and "Try now" (offline waits for the browser). When the server is back, the bar goes and the failed reads run again by themselves. A card whose read failed for the connection shows a quiet grey line pointing at the bar, not a red box.
- **Full error pages** (`src/shell/error-pages/`), for when a page has nothing to show: a card with an icon, the title as the page's `h1`, one or two sentences, the buttons, and the details for support where there is a request id. Inside the frame the menu stays; when even "who is signed in" can't be answered, the card fills the screen.
  - **Connection lost:** Try again, and it comes back by itself.
  - **Updating:** "Back in about a minute", with a countdown and "Try now".
  - **Something went wrong** (a 500): the code to send to an admin.
  - **No access** (403) and **Not found** (404): "Go to Home".
  - **New version:** a page whose code is gone after a deploy reloads once by itself ("Contour was updated. Reloading…"). If that didn't help, the same title with a Reload button.
- Nothing spins: the countdown is the only thing that moves.

## Accessibility (WCAG 2.2 AA)

- Text contrast is at least 4.5:1, in light and dark mode.
- A visible 2px focus ring in the accent, with a 2px gap, on everything you can tab to. In a row that scrolls sideways (the Admin tabs on a phone), the ring is drawn inside the tab, so the row's edge never clips it (PLAN-V13 T1-6).
- Everything works by keyboard. Ctrl+K opens the command menu, J and K move through results, Enter opens one, and Esc closes it.
- Status is never shown by colour alone. Every badge has an icon and a word.
- Click targets are at least 24 × 24px, and buttons are 36px tall (44px on a touch screen).
- Icons and map pins have text for screen readers, and tables use real column headers.

## Banned (no AI slop)

- Gradients, glow, and heavy glassmorphism. Only the menu's hover pane, the floating layers named in Motion, the faint glass on a page's header band and Home's cards, and the frosted cards of the Reporting tab may use glass; tables, rows, forms, lists and other cards stay flat and solid.
- Pills: fully round buttons or badges.
- Sparkle icons, emoji, robot mascots, and words like "magic" or "AI-powered".
- shadcn's default look shipped as is: grey on white, the default font, untouched.
- Hover that grows, moves or adds a shadow (but for the menu's glass pane above). Pulsing or looping animation. Shimmer. A bounce, except the very small one a toggle or a chip gets from the motion kit's `soft` spring.
- Glow, and blur or glass beyond the glass named above. The reference dashboards use them freely; Contour's Reporting keeps to frosted cards over flat fields. Sparkle icons and AI-assistant blobs.
- A wall of big vanity numbers. Every number on screen helps a decision.
- Dark patterns: fake urgency, a countdown that isn't real, or a rep shamed in front of the team. A nudge helps a person act, and never pushes. (Al-khair, 4 Dec 2026; PLAN-V31 "Decided in chat" 6)
- Centred body text. Text is left-aligned, and numbers are right-aligned.
- A third typeface, or Navy or the accent as body text.
- The accent on a button fill, a result, a status, a selected row or a large area.
- Colour as the only signal.
- Lorem ipsum, or made-up data on real screens.
- Badges or tags that say nothing, and italics for decoration. (principles 03 #1, #3)

## Check before showing any screen

1. Only our tokens: the colours, Titillium Web, the 10px radius and 8-point spacing.
2. Navy only on primary buttons and selected rows. The accent only on what is selected, live or highlighted, and never as a fill for a button, a result or a large area.
3. Every status has an icon and a word.
4. The focus ring shows, and the screen works by keyboard.
5. Text contrast is 4.5:1 or more, in light and dark mode.
6. Motion: springs from the kit, only `transform` and `opacity` move (the sent tick's line is the one agreed exception), leaving is 150ms, nothing loops, and with reduced motion everything changes at once. No animation in a table of more than 50 rows.
7. Checked at 1440px, 1280px and 390px, in light and dark.
8. No banned item, and no em dash anywhere, including tooltips and page titles.
9. Any number or chart that needs reading has its plain sentence, and the screen has one Navy button.
10. Nothing jumps while it loads, and a click answers within 200ms. After a big change, run the `speed-check` skill.
11. AI work uses the shared piece (`AiWorking`) and its words: one of the five verbs, and never "Loading". What AI wrote has the AI-made mark. Neither adds motion.
12. A report still fits one screen: `node scripts/one-screen.js` passes (see "Reporting").

## Ideas waiting for a decision

From the design principles. None of these is a rule yet (**TBC**). Al-khair decides.

- **Change badges** on Home's numbers, like "+3 vs last run": a badge with the 10px radius, not a pill. (principles 05)
- **"Driven by" chips** that name the causes beside a lead's result, in the "Why now" section of [PLAN-V12](../plan/PLAN-V12.md). (principles 05)
- **A range control** (`Segmented`: 7, 30 or 90 days) on Runs and cost. (principles 05)
- **A funnel of leads over time** (found, called, meeting), only if the date of each step is stored. Home's split of results is not a funnel: those are outcomes, not stages. (principles 05)
- **A shared element move:** a company's name travels from the table into its lead card. (principles 01 #20)

From [PLAN-V18](../plan/PLAN-V18.md) (16 Nov 2026): five lines, built and waiting for Al-khair's look before they join "Motion" (**TBC**).

- **The mic card grows from the middle of the window** (`MicSheet`): it opens centred, on a laptop and on a phone, and grows from 0.96 to 1 with a fade on `smooth`, from its own middle, while the page behind dims over 250ms. It shrinks back in 150ms (`exit`). The mic button is only where the focus returns to. (It sat beside the button until 17 Nov 2026, Improvements 1 #1.) Its four check lines tick with `TickIn`, at least 40ms apart, each on its real result: one more use of the drawn tick, so it is part of the same decision. With reduced motion it simply appears. (PLAN-V18 T3-4)
- **Bars that follow the voice** (`FrequencyBars`): 24 bars in the accent, each a band of the mic's own sound, as `scaleY` and nothing else, at most 30 updates a second. Below a small gate a band counts as silence, and a settled bar is never written again, so silence is still and low. With reduced motion: one still bar and the word "Listening". (PLAN-V18 T3-4)
- **An icon that turns once** (`SpinOnce`): a refresh icon turns one full turn for each press, on `smooth` (400ms, no bounce), as on Meetings' Sync. A second press while it turns carries on from where it is and ends one turn further. It never loops, and the words beside it say what is going on ("Checking HubSpot"). With reduced motion it stays still. (PLAN-V18 T2-2, T2-3)
- **Steps that fill as they arrive** (`StepTrail`): a few steps in a row, like the pre-read's "Reading HubSpot", "Writing the summaries" and "Ready for you to check". A dot fills only when the server says its state has arrived, never on a timer: it grows from its centre on `soft`, and the line to it fills along on `snappy`, both as a scale. The fill is the accent, as progress is. A failure stops the trail at its step, with a Terracotta cross and the reason beside it. With reduced motion the dots are simply filled. (PLAN-V18 T2-2, T2-4) Since PLAN-V31 (4 Dec 2026), the "AI is working" piece uses it on the deal review, call prep, the pre-read and call notes.
- **The mic button is square,** 44px with the 10px corner. PLAN-V18 asked for a round one; "No pills" keeps it square until Al-khair decides. (PLAN-V18 T3-4)

From [PLAN-V30](../plan/PLAN-V30.md) (2 Dec 2026): built and waiting for Al-khair's look (**TBC**).

- **The Growth part** (`src/components/growth/`, T1-1): a company's Core Signal numbers, the same on the lead card (Size and office, after Staff), the company page (after About) and call prep's quick look (its last fact, across both columns).
  - **Full** (lead card, company page): the backend's line ("270 staff, up 12% in 12 months (Core Signal, 27 Nov)"), the 36-month headcount line, then the headcount 12 months ago, in Australia (against 12 months before when the card has it: "235 staff, up from 190 in 12 months", T2-4), and the job ads open with their trend ("16, up on 3 months ago"). No link: its line names the source. Under them, one line says a headcount is the people a professional network lists, not payroll, and "Show the months" folds the line away as a table (a row a month, a column a year).
  - **The line:** hand-built SVG, no chart library. A 2px line in the muted ink at 70% (3:1 on the card in light and dark) and one 8px dot in the accent with a 2px ring of the card's colour: the lit month, the newest unless you point at another or move to it with the arrow keys (Home and End jump). No axis and no grid: the first month and the lit month are written under it with their counts. The height spans the counts, but a change under 30% of the biggest count never fills it, so a 2% wobble isn't drawn as a boom. At most 672px wide. Nothing animates.
  - **Short** (call prep): the same line of words, the headcounts and job ads in one muted line, and a small 96px line with the newest dot, hidden from screen readers (the words say it).
  - **No numbers:** one calm muted line, "No growth numbers from Core Signal for this company." (call prep: "No numbers from Core Signal", like "None booked").
  - **No numbers, with a reason** (2 Dec): when the backend says why Core Signal wasn't asked, like a HubSpot company held back until Levi's OK, the reason follows the same calm line, still muted and with no icon: there is nothing to fix. The company page, call prep and the lead card (by its `growth_state`) show it so.
  - **A failed read:** an icon, "No growth numbers from Core Signal.", and the backend's reason in muted text. Never a red box: there is nothing to do. Only a read that was tried and failed shows this, like a timeout.
- **A source with no page for each company** (T2-2, T2-4): a sign, a booster or a dampener whose link is Core Signal's home page says "Core Signal" in muted text, not a link that would look like the company's own page (`SourceLink`, `namedSource` in `src/lib/safe-href.ts`). Every other source stays a link with its host.
- **In its favour** (T2-4): the Signs tab lists the company's boosters after its signs, under a 1px divider, each with what was found, the rules' own words for it (until the rules load, its plain name, like "Can pay") and its source. Nothing shows with none.
- **Jump on this now on Today** (T2-3): the big moves Core Signal saw at my companies. Since PLAN-V33 T4-3 they join the picks in Today's "Worth a call this month" tile, one row per company with a tag per move; before, they were a part of their own first after the tasks, only while there was one. Each line is a row like the others: the company, then the move as My accounts says it ("A new COO", with its icon, then "Core Signal · 12 Nov 2026"), and Open (the company, or the lead's card for a lead not in HubSpot). The title says "Jump on this now" once, so the lines don't. J, K, Enter, L and V work on them; L and V only for a company in HubSpot.
- **A job that spends Core Signal's credits** (T2-3): on the Schedules tab it says "Core Signal credits", never "Free", with the backend's words for what a start spends under it, and switching it on or Run now asks first with those words, as a job that costs money does.
- **A server switch's words** (T2-5): a read-only switch named as a statement says Yes or No ("HubSpot companies may go to Core Signal": No); one named as a thing says On or Off ("Core Signal's change alerts": Off).
- **Health's "Look soon" state** (T1-2): the backend's `watch`, fine now but look soon, like Core Signal's month from 80% of its budget. Amber: the Ochre badge Director review uses (Ochre is already "cost close to its cap"), with a circle icon apart from a problem's triangle. Its word is "Look soon", not "Watch", because Watch is a lead's result (Sand, an eye). It sorts after the problems and is never counted as one: the Systems line says "Nothing needs you. 1 system to look at soon."
- **Core Signal's credits** (T1-2, `apps/lead-finder/admin/coresignal-usage.tsx`): a card on Admin's Health tab, right under Systems, for the Platform admin only. A meter like a run's cost against its cap: the muted ink while there is room, Ochre from 80%, Terracotta once paid reads stop, each with its words and the Health tab's icon. Then a table of calls and credits by purpose (research, trigger, monthly tracking, checks, change alerts) with the total, and three muted lines: Core Signal's own count of the account's credits, the month's last error, and the months before. Its content keeps to one 672px column. While Core Signal is off and nothing was ever used, the card is one line.

From [PLAN-V31](../plan/PLAN-V31.md) (4 Dec 2026): an open question from the build, for Al-khair (**TBC**). The two contrast fixes the build found, the KPI bar's track outline and the ring on a bar chart's tick, were made on 4 Dec (see "Reporting").

- **One quiet motion for AI work only** (A5): yes or no. The build assumes no, so the piece only fills its trail and changes its words.

## Tokens for shadcn

Phase 0 sets these as CSS variables (shadcn stores them in OKLCH). In shadcn, `--accent` means hover backgrounds, not our Navy.

| shadcn variable | Light | Dark |
|---|---|---|
| `--background` | `#F4F5EF` | `#26231B` |
| `--foreground` | `#26231B` | `#E5E8DB` |
| `--card`, `--popover` | `#FBFBF8` | `#322E25` |
| `--primary` | `#233A56` | `#8EA5C3` |
| `--primary-foreground` | `#FBFBF8` | `#26231B` |
| `--secondary`, `--muted`, `--accent` | `#E5E8DB` | `#3A362C` |
| `--muted-foreground` | `#5C584E` | `#B9BCAE` |
| `--border` | `#D3D7C6` | `#4A463B` |
| `--input` | `#8F937F` | `#7F7A6D` |
| `--accent-strong`, `--accent-soft`, `--accent-ink` (the accent, Cobalt) | `#2F5BD8`, `#E1E8FA`, `#1E3F9E` | `#80A4F8`, `#243556`, `#B9CCFA` |
| `--ring`, `--link`, `--progress`, `--chart-1` | `--accent-strong` | Same |
| `--destructive` | `#B4412D` | `#D98471` |
| `--chart-1` to `--chart-5` | The accent, Olive, Sand, Ochre, Terracotta | Lighter steps of the same |
| `--sidebar` | `#E5E8DB` | `#1E1B15` |
| `--sidebar-selected`, `--sidebar-selected-foreground` (the selected menu item) | `--accent-soft`, `--accent-ink` | Same |
| `--lead`, `--lead-soft`, `--lead-ink` (Lead Finder colour) | `#3E6E66`, `#E0ECE8`, `#2A4E47` | `#86B8AD`, `#263A35`, `#B5D9CF` |
| `--companies`, `--companies-soft`, `--companies-ink` (Companies colour) | `#6E5470`, `#ECE4EC`, `#4E3A50` | `#C2A8C4`, `#3A2E3B`, `#E2CFE3` |
| `--glass-dash` (the Dashboards' frosted cards, TBC) | White at 70% | `#322E25` at 72% |
| `--dash-field-1` to `--dash-field-3` (the Dashboards' fields: Mist, Eucalyptus, Sand; TBC) | `#C7D6E8`, `#BFDFCF`, `#E9D6BD` | `#2B3648`, `#243B31`, `#433523` |
| `--series-1` to `--series-4` (a chart of kinds: Plum, Teal, Cobalt, Olive green; TBC) | `#7E4A86`, `#008A74`, `#2F5BD8`, `#6A8A10` | `#BB84C4`, `#219881`, `#4B7CFB`, `#799A29` |
| `--brand` (sign-in panel) | `#233A56` | `#1F344E` |
| `--brand-foreground`, `--brand-muted` | `#E5E8DB`, `#B4C0CF` | Same |
| `--radius` | `0.625rem` | Same |

