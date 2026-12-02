# Design system

How the Lead Finder website looks and behaves. This file is the one to update. It started as a copy of the design system section in [PLAN-V1.md](../plan/PLAN-V1.md) (25 Oct 2026).

Last updated: 2 Dec 2026 (PLAN-V30's polish from the backend's notes: the Overview's big move under "Jump on this now", a lead's own page from its name, money read one way on the Dashboards, and the Growth part's calm reason for no numbers, all waiting for Al-khair's look; PLAN-V30 T1-1 to T2-5: the Growth part, Health's "Look soon" state, Core Signal's credits, Core Signal named as a source, the boosters under "In its favour", Today's "Jump on this now" and a job that spends Core Signal's credits, built and waiting for Al-khair's look under "Ideas waiting for a decision"; PLAN-V30 T3-1 and T4-1: Dashboards is first in the menu, above Home, as decided in chat on 2 Dec, and the tab's page and the BD pipeline are built, waiting for Al-khair's look; PLAN-V30 T3-3, built and waiting for Al-khair's look: the Dashboards' frosted glass over soft colour fields and contour lines, allowed on the Dashboards tab only, the four series colours for a chart of kinds, and a new "Dashboards" section; 17 Nov 2026: Improvements 1, from Al-khair's list: the mic card opens in the middle, the Companies group is now called Relationships, glass on the menu, smoother motion, the installable app and warmed switches; 16 Nov: Activity is now called Call logs, PLAN-V18 T3-2, and four motion lines from PLAN-V18 wait under "Ideas waiting for a decision"; 15 Nov: the call notes rules Al-khair agreed for Log call and Activity, PLAN-V17 T3-8, and a left-out card dimmed with the quieter text colour; earlier that day, call prep moved to a side panel on Companies; 14 Nov: rules added from the design principles).

The general principles behind these rules, with their sources, are in [design/principles/](../design/principles/README.md). A rule taken from there names it, like "(principles 03 #14)": library item 03, point 14. Where a principle and this file disagree, this file wins until it is changed. The `frontend-agent` (`.claude/agents/frontend-agent.md`) works from both.

## Direction

- **Feel:** calm, precise and quietly premium, like Contour's own website. It's a tool for making decisions, not a showpiece.
- **Built on shadcn/ui,** with every part restyled through our tokens. Nothing ships with shadcn's default look.
- **Register:** Calm, from Khair's Brand DNA, because this is a professional data tool. We use the DNA's structure with Contour's colours. Its cut-corner signature stays out, because this is Contour's tool.
- **Dials:** design variance 3, motion 2, density 3. Density sits at the top of Calm, because tables are the content.
- **One exception:** the DNA's Calm layout is a single 960px column. A data tool needs a sidebar and wide tables, so content goes up to 1440px.

## Principles

1. **Show the work.** Every fact has a source link and a label. Every result says why, rule by rule.
2. **Always show status.** Runs show live progress and cost. Lists show when they were last updated.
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

Where it never goes: a button fill (Navy keeps the main buttons), body text, a result or a status (Olive, Ochre, Sand and Terracotta keep those), a selected row (`--selected` stays a Navy tint), a project tile (Eucalyptus and Heath keep those), or a large area.

**Rules**
- Surfaces do most of the work. Navy appears only where you act. The accent appears only where something is selected, live or highlighted.
- Navy, the accent's strong step, Sand and the state colours are fills, never body text. A badge puts a dark step of its colour on a light tint of the same colour. The one exception: `--accent-strong` is link text, and it passes 4.5:1 on the page and on cards in both modes (5.3:1 light, 6.4:1 dark).
- Text is Ink on Stone, or Stone on Ink. All text passes 4.5:1 contrast: Ink on the page is about 14:1, quieter text about 6.5:1, and light text on Navy about 11:1.
- Form field borders use `#8F937F`, which passes 3:1, so fields are easy to see. Plain dividers can be lighter.
- Two colours with jobs, Navy and the accent, and nothing else coloured but results. No gradients. The Dashboards tab adds two things of its own: its soft colour fields, and four series colours for a chart of two to four kinds (see "Dashboards").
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
| Home only: the greeting and a card's one number (`text-display`) | 2.25rem (36px) | 600 |
| Home only: the Lead Finder's count of good leads (`text-figure`) | 4rem (64px) | 400 |

Sizes are in rem, so browser zoom works. Nothing is smaller than 13px. Sentence case everywhere, with no all-caps labels.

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

- **App frame:** a left sidebar that folds to icons, a top bar with breadcrumbs and the command menu, then the page. The account menu (your initials and name, opening to your details and "Sign out"; it shows only where sign-in is on) sits at the bottom of the left menu from 768px wide (folded to icons on a tablet, it is your initials, with the name in a tooltip), and at the end of the top bar below 768px, where the top bar stays at the top while the page scrolls (PLAN-V15 T2-5). The app never shows without knowing who you are: if "who is signed in" can't be answered, a full page says why ("Errors and the connection"), and the menu offers no project until it is known. The sidebar has Dashboards at the top, above Home (PLAN-V30 "Decided in chat" 1, choice 18; Ctrl+K lists it before Home too), then Home, one group per project (its name, then its pages; a project with one page, like Dashboards, Companies, Research or Deals, is a plain link), a "To be developed" group in quieter text, folded into one row that starts closed and opens by itself on one of its pages (each opens a page saying what the project will do), and the shared Admin at the bottom. Folded to icons, the group names hide and the page icons stay.
- **Home** (the "bento" Home, 11 Nov 2026, from Al-khair's draft, now `design/Home, bento@2x.png`): the date, a greeting by first name ("Good morning, Al-khair", the page's `h1`) and one sentence from each project (the Lead Finder says what its last run did). Faint contour lines sit behind the greeting, from a tablet up: decoration only. Then a grid of cards from `src/modules.ts`:
  - **Lead Finder** (two columns wide, two rows tall on a laptop): its good leads in large digits, every lead by result as one bar with the result badges as its legend (each a link to Results), the four signs seen most (the biggest lit in the accent), "Start with these" (the three best good leads still new, each with its sign and date), and the last run beside the one main button, "Start a run".
  - **Relationships** (the group of Companies, Meetings and Call logs; its card was titled Companies until 17 Nov 2026): the count of companies, how fresh the HubSpot copy is, a box that opens Companies with the name typed in its search, and the calls prepped today (or, in the serif voice, "No calls prepped today.").
  - **Runs and cost** (shared, like the Admin tab it opens): the spend over 30 days and a bar for each of the newest 8 days with a run, today's lit in the accent.
  - A project that brings no cards of its own gets the plain card: its name, what it does, where it stands and its pages as rows.
  - **To be developed:** a quiet Stone card for each project with a place in the queue (like "Next") and what it waits for, and one "Later" card listing the rest. The menu folds these projects into one row that starts closed, since Home already shows them.
  - Each card's icon tile carries its project colour (Eucalyptus, Heath); Runs and cost has a Stone tile. Links to another page end in an arrow (→), never ↗, which would mean another site. The cards fade and rise once, one after another; the bars grow once. With reduced motion, everything is simply there.
- **Width:** up to 1440px. Tables and the map can use the full width.
- **List and detail:** clicking a result opens its lead card in a side panel, so the list stays in view. Each card also has its own page and link.
  - **Companies is the other way round,** because call prep is the job done all day: "Prep" on every row (or P on the active row) opens the prep card in a side panel, 576px wide, one column in the order of the call, and the list stays usable beside it. The company's record, the long read, opens in a dialog in the middle (768px). One of them at a time.
- **A card list the rep works through keeps each card in place,** like Call logs' "To confirm". New cards join at the end, so a card never jumps while it is read. (Al-khair, 15 Nov 2026; PLAN-V17 T3-6)
- **Map page:** the map and the list sit side by side, with a divider you can drag.
- **Screens:** the site works at every width, from a phone (360px) to a wide laptop.
  - **Laptop (1024px and up):** the menu is open, and a page may use two columns.
  - **Tablet (640 to 1023px):** the menu starts folded to its icons so the page keeps the room. The cost card on Start moves under the form, with a bar at the bottom of the screen for the cost and the Start button.
  - **Phone (under 640px):** one column. The menu is a panel that slides in, and slides shut once you pick a page (a project's own row only opens or closes its list). The top bar is one line (a search icon, the breadcrumbs shorten with "..."). Admin tabs are one row that scrolls sideways. Tables show only the columns that tell rows apart (the rest are one tap away in the side panel). Results filters sit behind one Filters button that opens a sheet. The run page orders its cards: progress, cost, links, companies, events, setup.
  - **Nothing scrolls the whole page sideways at any width.** A wide table scrolls inside its own box.
- **Touch:** a phone, or any screen you tap with a finger, gets bigger controls (the `touch:` variant in `index.css`): buttons, toggles, fields and menu rows are 44px tall, and checkboxes have a larger hit area. Fields use 16px text so iPhones don't zoom in on focus. A mouse keeps the 36px sizes, but for the sidebar's rows: 32px with 2px between them (PLAN-V26 choice 22), and still 44px with 4px on touch and under 640px.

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
- **The mic's level meter** (`LevelMeter`): five bars follow the mic's level as `scaleY`, about 12 times a second. It follows a real signal, so it isn't a loop: silence is still. With reduced motion it is a still dot and the word "Listening". (Al-khair, 15 Nov 2026; PLAN-V17 T3-3) No screen uses it since PLAN-V18: the mic card's `FrequencyBars` (below, waiting for Al-khair's look) takes its place once he agrees.
- **Speed budget:** no animation in a table of more than 50 rows. Motion's features load through `LazyMotion` at the app's root (`MotionRoot`), late and in a file of their own: the first screen draws without them, and they arrive right after, so the main file stays small. Pages use the small `m.*` components and bring no features of their own. No dropped frames at 4x CPU slowdown in Chrome's performance panel on the Schedules control, a tab switch and the Companies table.
- **Reduced motion:** if your computer asks for it, everything changes at once. `MotionConfig` follows the setting, and the base CSS turns transitions off.
- **Loading:** content fades in. No shimmer and no bouncing dots, so shadcn's Skeleton is used without its pulse. A page that is loading shows the shape of what is coming (the rows of a table, a card, a detail page, the menu and top bar of the app), still and grey, and only after 200 ms, so a quick answer never flashes grey blocks (`src/components/skeletons.tsx`, `src/shell/shell-skeleton.tsx`). The skeleton keeps the real content's size, so nothing jumps when it arrives, and a screen reader hears one line ("Loading the leads.") in a hidden status, never the grey blocks. A click on a page whose code is still on its way dims the page you are leaving after 200 ms (`aria-busy`, 150ms), the way a table dims while its next page loads.
- **The call prep panel** (PLAN-V10) slides in from the right over 250ms and out in 150ms, and a new person or company in it cross-fades in 150ms while the panel keeps its size. The company dialog rises 8px as it fades in.
- **Log call comes into the call prep panel** like a phone app's next screen (`PushView`): the script slides 24px left and fades, and the note view comes 24px from the right (`smooth`). The panel keeps its size. Back reverses it, quicker (`exit`, 150ms). With reduced motion the views simply swap. (Al-khair, 15 Nov 2026; PLAN-V17 T3-3, T3-5)
- **Second exception, waiting for an OK (TBC):** the sign-in avatar reacts to the form. Its eyes follow the login as it is typed (150ms), it shakes its head once after a wrong try (0.6s) and waves once after a sign-out (1.8s). Nothing loops, and reduced motion keeps it still (the face still changes).
- **One exception, waiting for an OK (TBC):** the sign-in page's contour lines draw once, over 1.6s, when the page opens. They never loop, and reduced motion turns them off.
- **Glass on the menu:** one pane of see-through glass slides from row to row of the sidebar after the pointer or the keyboard focus (`GlassMenu`; `layoutId`, so only `transform` and `opacity` move). It is white at 58% (9% in dark) with a bright rim, a shine along its top edge and a soft shadow (the `--glass-*` tokens in `tokens.css`). It fades in when it first meets the menu and out in 150ms when it leaves. The selected page has its own pane, the accent's tint with its 2px bar, and it slides when you change page. Nothing is blurred and no colour ramps, because the menu behind it is one flat colour, so it is a tint with a rim, not glassmorphism. A finger never calls it up, and with reduced motion the panes simply appear. (Al-khair's Improvements 1 list, 17 Nov 2026, #7: "glass like on iPhone, a smooth hover")
- **Faint glass on the page (PLAN-V26 choice 21, which changes PLAN-V19's choice 17):** each page's header band (`.glass-band`) and Home's cards (`.glass-cards` on their grid) are see-through card colour with a bright top edge (`--glass-band`, `--glass-card`, `--glass-edge`). Nothing is blurred, because only the flat page is behind them. Text on them keeps 4.5:1 in light and dark (`src/test/faint-glass.test.ts`), and `prefers-reduced-transparency` makes them solid. Tables, rows, forms and lists stay solid. The Dashboards tab has a glass of its own, frosted (next point).
- **Frosted glass on Dashboards (PLAN-V30 T3-3, from "Decided in chat" 6; waiting for Al-khair's look, TBC):** the Dashboards tab, and no other page, sits on soft colour fields and contour lines (`DashboardSurface`), and its cards are white frosted glass (`DashCard`, `.glass-dash`).
  - **The cards:** white at 70% (the card colour at 72% in dark, `--glass-dash`), a still 16px blur, the card's 1px border and the bright top edge. Here something is behind the cards, so the blur shows: the fields' tint and lines soften through them. The blur never animates.
  - **The fields:** three families of contour rings, like a map's hills. Each ring is its field's tint at 18%, so the colour builds towards the middle in flat steps: no gradient and no blur of its own. Mist (a pale step of Navy) sits at the top right, Eucalyptus on the left and Sand at the bottom right (`--dash-field-1` to `--dash-field-3`). Each ring is also a 1px contour line in `--border`. The fields never move, are hidden from screen readers, and are left out in print and in high contrast mode. They reach into the page's padding and are cut at its edge, so nothing scrolls sideways.
  - **Contrast:** text on the glass keeps 4.5:1 and marks 3:1, over the page, over each field's middle and over all three fields at once, in light and dark (`src/test/dashboard-glass.test.ts`). Between the cards, only the ink and the quieter ink sit straight on a field; links and other accent text belong on a card.
  - **Solid when asked:** where the browser can't blur, and with `prefers-reduced-transparency`, the cards are the plain solid card. The design lint keeps the class inside the Dashboards' own files (`glass-dash-only` in `src/test/design-rules.ts`).
- **Subtle glass on floating layers (PLAN-V19 T3-6, choice 17):** floating surfaces above content use `.glass-surface` (`--glass-surface` with static 16px backdrop blur: popovers, dropdown menus, selects, `Ctrl+K`, and sticky sheet headers), the sticky top bar uses `.glass-bar` (`--glass-bar` with static 14px blur) only while the page scrolls under it, and dialog, alert dialog, and sheet dims use `.glass-overlay` with a light 4px blur. Tables, forms, cards away from Home and Dashboards, and the page background stay flat and solid. Blur never animates, and `@media (prefers-reduced-transparency: reduce)` (or `@supports` fallback) returns every floating layer to its solid token colour with `backdrop-filter: none`.

## Actions and forms

- **Act at once, undo after.** An action that can be undone (Reject, Watch, ticking a task) shows its result at once, with an Undo toast. If the server says no, the result rolls back and a toast says why. Whether each action does this today is **TBC**. (principles 01 #6; 04 #2, #5)
- **A real confirmation** is only for what can't be undone or leaves Contour: Send to HubSpot (an Alert Dialog with the preview), and starting a run that costs money (the cost shows first). Never "Are you sure?" for something an Undo can fix.
- **The 5-second hold** for a send to HubSpot started from a card or a dialog: the preview first, then 5 seconds with Undo before it sends (`src/lib/hold.ts`). Focus moves to Undo, and Undo, Esc or closing sends nothing. The Assistant's card, Results' bulk add, and a deal's Update HubSpot and Make it a task use it (PLAN-V29 choice 34).
- **A batch send** (Call logs' "Send 7 to HubSpot") opens an Alert Dialog with the totals from a fresh preview: "7 calls, 3 tasks, 2 field changes". Then a bar fills, and each card holds its tick about a second before it leaves. (Al-khair, 15 Nov 2026; PLAN-V17 T3-6)
- **Fields forgive.** A field accepts any reasonable way of typing a value and stores one strict form. "$1.5M", "1,500,000" and "1.5m" are the same budget, and "300 staff" and "300" are the same count. Only a value it truly can't read gets an error, in plain words. Which fields do this today is **TBC**. (principles 02 #18)
- **Long forms group:** about 5 to 7 fields to a group, each group with a title. (principles 02 #16)
- **A note being written is kept in the browser** until the server has it, through a refresh or a closed panel. A failed save keeps the text and says so: "Not saved yet. Try again." (Al-khair, 15 Nov 2026; PLAN-V17 T3-5)
- **A card edits in place:** Edit (or E) opens its fields. Each field saves when it is left, and Esc puts it back. (Al-khair, 15 Nov 2026; PLAN-V17 T3-6)
- **Leaving a card out of a batch** (X, or "Leave out") keeps it in place, dimmed, with "Put back" instead of an Undo toast. Dimmed means its title, summary and parts take the quieter text colour (`--muted-foreground`), not lower opacity, so every line still passes 4.5:1: about 6.8:1 on a card and 5.8:1 on the selected tint in light mode, 7.0:1 and 6.1:1 in dark. Its status line and buttons stay at full strength. (Al-khair, 15 Nov 2026; PLAN-V17 T3-6, T3-8)

## Dashboards

[PLAN-V30](../plan/PLAN-V30.md) T3-3 (2 Dec 2026), from its "Decided in chat" 2 to 6 and choices 21 and 27. Built, waiting for Al-khair's look: until he has compared the screens with the design canvas's page 3, every rule here is **TBC**. The shared pieces are in `src/components/dashboards/` (`index.ts` lists them), and they take the server's JSON as it comes.

- **Question first.** Each dashboard answers one question, and its first card says so: "This dashboard answers", the question, then today's answer as a verdict and one sentence: "Not yet. 12 of 16 first meetings booked. Leads stall after the first call." The server's code writes the answer, never Claude. The answer is the biggest text on the dashboard (24px), with the verdict in 600.
- **A KPI card,** top to bottom:
  - the name, and its status at the right;
  - the value, 24px and 600 (money through `Money`, short: A$1.01M);
  - the change since the last period, with its arrow: "Up 2 on the 30 days before";
  - the target ("Target 16 this month") and, when time matters, the pace ("Where we should be today: 14");
  - the last 8 weeks as a small line: the muted ink, this week's dot in the accent, every week in words for a screen reader;
  - the one-line meaning, and a note if any ("Counts Contour's call logs only").
  - A blank target shows no target line, no pace and no status.
- **Status words and colours:** On track is Olive with a circle and a tick. Watch is Sand with an eye. Behind is Ochre with a clock and a mark. Needs you is Ochre with a raised hand. Amber is only for Behind and Needs you. A status always shows its word and its icon. In a tab, where a badge would crowd, it is the icon in its colour, with the word in the tab's name.
- **Every chart has words:** a title that says exactly what it shows, a line on how to read it, the numbers beside the bars, and a key when there are two or more colours or a tick.
  - Bars are the muted ink at 70%. The one lit bar (you, in a team's chart, or the money won) is the accent. A whole with a solid part (a stage's deals, and how much counts in the forecast) is an outline. A target or a pace is a 2px tick in the ink.
  - A funnel marks its biggest drop in words, "Biggest drop", with its icon: the step the server marks, else the one with the lowest share that went on.
  - A chart of kinds, like Ops' stages, uses `--series-1` to `--series-4` in that order: Plum, Teal, Cobalt, Olive green. The light steps are the plan's, checked on 2 Dec; the dark steps were picked for the dark card. In that order, neighbours pass every check of the dataviz validator in both modes (the worst colour-blind distance is 9.6 in light and 10.0 in dark; the target is 8). Teal and Olive green are close (11.5 in light and 11.6 in dark, under the validator's 15), so they are not neighbours in the order. A chart where they can still touch names each kind on the chart.
  - Amber stays for "At risk", always with its icon and word: it sits close to Olive green, and nearly matches it for a colour-blind eye.
- **Clickable rows:** a click, Enter or Space on a funnel's step, a rep or a stage picks it, and the list below shows only that. Again, or "Show all", lets it go. A picked row has the selected rows' Navy tint and edge. "Show all" keeps its room while it is hidden, so nothing jumps.
- **Do next:** the rows behind the answer, each with one-click buttons ("Draft a follow-up", "Call now", "Open a deal", "Set a reminder"), and one button for a group ("Draft all 4"). Drafts go to the Assistant for a person to check; nothing is sent on its own, and the list says so. The buttons are quiet outlines, and a page makes at most one of them Navy.
- **Whole team or Just me** is the `Segmented` control. Without a HubSpot user linked to the account, "Just me" is greyed out and the reason shows beside it.
- **The switcher and the star:** one dashboard means no switcher. Two or more are tabs (links, as on Admin), Overview first, each with its status. The star at the end of the row makes the open dashboard the one that opens first; pressed again, Overview does. No drag-and-drop, and no dashboards a person builds.
- **The look:** frosted cards over soft colour fields and contour lines. See "Frosted glass on Dashboards" under "Motion".
- **The page** (PLAN-V30 T3-1 and T4-1 to T4-3, `src/apps/dashboards/`; built, waiting for a look, so TBC like the rest of this section):
  - **The title:** with one dashboard, its name ("BD pipeline"); with tabs, "Dashboards", and the tabs name the open one. `/dashboards` opens the star, else the first one built here, at its own address, so a later star never swaps what is on screen. Whose numbers stays in the address (`?scope=me`), so a link keeps it.
  - **A picked step lists who stopped there** in place of Do next, with its full count and "The 3 most urgent of 28." when the list is cut. On the biggest drop, "Draft all 3" is then the page's one Navy button. When none of the list is on the screen, it comes into view.
  - **One pick at a time:** a step, a bar, a stage or the money won. Picking one lets the other go. A picked BD bar lists that rep's first meetings (or that week's, on Just me), without the rep's name on each row. Your own bar is lit on the whole team's chart, and the key says "You" and "Everyone else".
  - **Do next is grouped by why each row is there,** in the server's order: Pre-reads to draft, Waiting for a follow-up, Met, no deal yet, Not called yet.
  - **Each button goes to a flow the site has:** Draft a follow-up and Set a reminder open the Assistant's task card, drafted with no AI (a follow-up is a call task, "Follow up with Northwind", due the next working day). Draft the pre-read starts the pre-read and opens its page. Call now opens call prep, and Open a deal opens the company in HubSpot in a new tab: a button that only opens a page is a link. "Draft all" for follow-ups opens one card at a time, the next after each send; closing a card stops it, and a toast says where. AI drafts a pre-read, so a button that starts one says so as Meetings' "Draft it" does, in a tooltip and words a screen reader hears after its name: "AI drafts each pre-read. You check each one on Meetings before it's sent." on "Draft all 4". Its toast says "AI is drafting 4 pre-reads. Check each one on Meetings, then send it."
  - **Loading keeps the page's shape,** Whose numbers' row included, so nothing jumps when the numbers come (a layout shift of 0 in Chrome, at 1440 and 390px, 2 Dec, on BD, Sales and the Overview).
  - **Sales pipeline (T4-2):** the main chart is a line chart of the quarter. The money won is the accent's solid line, with a dot at Today. The forecast goes on from it in the accent's dashes, to a hollow dot at the quarter's end. The target's pace is the muted ink's dashes, with a dot at Today, so the two dots compare. The Today line is a hairline named at its top. The key mirrors the marks with short lines, and gives the forecast and where we should be today ("Forecast A$1.53M"). Pointing at the chart writes that day's money won and pace under it, as the trend does. A click, Enter or Space lists the deals won, newest first ("The 25 newest of 40.").
  - **The stages chart** is an outline for each stage's open deals, with the part that counts in the forecast solid. Under each bar, in words: "Counts in the forecast A$500K. 3 deals, 1 gone quiet." A stage with no deals says "No open deals." and draws nothing. A picked stage lists its deals, quiet first, under its weight and its HubSpot stages.
  - **A deal's row is named by its deal** ("Northwind - Fitout"), with its company beside it when the deal's name doesn't say it. The name opens the deal on the Deals tab, or the company for a deal won. Draft a nudge (a call task), Send the proposal (an email task) and Hand over to Ops (the server's task) open the Assistant's task card, with the deal named first in its words. Move the date opens the deal on the Deals tab.
  - **A trend of one week is left out:** Sales' cover and quiet deals only know today's, and one dot says nothing the number doesn't.
  - **The Overview (T4-3):** one KPI card for each dashboard, with the dashboard's name over the KPI's, its answer line as the one line of why, and "Open BD pipeline" in the same scope. Needs you today groups the rows by dashboard, with no count beside each name. It ends with Core Signal's newest big move (choice 15) under "Jump on this now", said as Today says a move: the move with its icon ("A new COO"), and under it "Core Signal" and the day it was found, in muted text and never a link. A lead not in HubSpot yet opens its own card from its name, and has no Call now. With the Overview tick alone, only the answer and its notice show.
  - **Money reads one way:** since PLAN-V30's second review (2 Dec), the server's sentences write money as the site does: A$900K, A$1.01M, A$9,800. Al-khair hasn't confirmed this choice yet (**TBC**).

## Speed

From principles 07 (a Strapi article, updated June 2026), with Google's targets added.

- **Targets** (Google's Core Web Vitals, "good" when 75% of visits meet them): the main content shows within 2.5 seconds (LCP), a click or key answers within 200ms (INP), and the layout barely jumps (CLS 0.1 or less). Use INP, not the older FID.
- **Where it's measured:** Lighthouse on the production build, on Home, Results and Companies. Starting numbers are **TBC**: nothing has been measured against these targets yet.
- **First-visit budget:** the JavaScript of the first visit, from `node scripts/bundle-report.js`. The number is **TBC**: set it from the first measurement. After that, a library that grows the first visit needs a reason. On 17 Nov 2026, with Improvements 1: 236 kB of JavaScript gzip in 36 files and 24 kB of CSS (about 3 kB of JavaScript more than PLAN-V18's last recorded run, 232.9 kB, across the whole branch; not split out by feature). On 1 Dec 2026, at PLAN-V29's merge: 251 kB of JavaScript gzip in 55 files and 25 kB of CSS, from 244 kB in 41 files on `master` before it. The growth is our own code (`src` in the main file, 193 to 209 kB raw), not a library. On 2 Dec 2026, with the Dashboards tab (PLAN-V30 T3-1, T4-1): 253 kB in 60 files, from 251 kB in 55; the page is its own lazy file (14 kB gzip), and the five more files are small shared parts (icons, the tab's name) the page and the first visit now share.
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

- Gradients, glow, and heavy glassmorphism. Only the menu's hover pane, the floating layers named in Motion, the faint glass on a page's header band and Home's cards, and the frosted cards of the Dashboards tab may use glass; tables, rows, forms, lists and other cards stay flat and solid.
- Pills: fully round buttons or badges.
- Sparkle icons, emoji, robot mascots, and words like "magic" or "AI-powered".
- shadcn's default look shipped as is: grey on white, the default font, untouched.
- Hover that grows, moves or adds a shadow (but for the menu's glass pane above). Pulsing or looping animation. Shimmer. A bounce, except the very small one a toggle or a chip gets from the motion kit's `soft` spring.
- Glow, and blur or glass beyond the glass named above. The reference dashboards use them freely; Contour's Dashboards keep to frosted cards over flat fields. Sparkle icons and AI-assistant blobs.
- A wall of big vanity numbers. Every number on screen helps a decision.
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
- **Steps that fill as they arrive** (`StepTrail`): a few steps in a row, like the pre-read's "Reading HubSpot", "Writing the summaries" and "Ready for you to check". A dot fills only when the server says its state has arrived, never on a timer: it grows from its centre on `soft`, and the line to it fills along on `snappy`, both as a scale. The fill is the accent, as progress is. A failure stops the trail at its step, with a Terracotta cross and the reason beside it. With reduced motion the dots are simply filled. (PLAN-V18 T2-2, T2-4)
- **The mic button is square,** 44px with the 10px corner. PLAN-V18 asked for a round one; "No pills" keeps it square until Al-khair decides. (PLAN-V18 T3-4)

From [PLAN-V30](../plan/PLAN-V30.md) (2 Dec 2026): built and waiting for Al-khair's look (**TBC**).

- **The Growth part** (`src/components/growth/`, T1-1): a company's Core Signal numbers, the same on the lead card (Overview, after Size), the company page (after About) and call prep's quick look (its last fact, across both columns).
  - **Full** (lead card, company page): the backend's line ("270 staff, up 12% in 12 months (Core Signal, 27 Nov)"), the 36-month headcount line, then the headcount 12 months ago, in Australia (against 12 months before when the card has it: "235 staff, up from 190 in 12 months", T2-4), and the job ads open with their trend ("16, up on 3 months ago"). No link: its line names the source. Under them, one line says a headcount is the people a professional network lists, not payroll, and "Show the months" folds the line away as a table (a row a month, a column a year).
  - **The line:** hand-built SVG, no chart library. A 2px line in the muted ink at 70% (3:1 on the card in light and dark) and one 8px dot in the accent with a 2px ring of the card's colour: the lit month, the newest unless you point at another or move to it with the arrow keys (Home and End jump). No axis and no grid: the first month and the lit month are written under it with their counts. The height spans the counts, but a change under 30% of the biggest count never fills it, so a 2% wobble isn't drawn as a boom. At most 672px wide. Nothing animates.
  - **Short** (call prep): the same line of words, the headcounts and job ads in one muted line, and a small 96px line with the newest dot, hidden from screen readers (the words say it).
  - **No numbers:** one calm muted line, "No growth numbers from Core Signal for this company." (call prep: "No numbers from Core Signal", like "None booked").
  - **No numbers, with a reason** (2 Dec): when the backend says why Core Signal wasn't asked, like a HubSpot company held back until Levi's OK, the reason follows the same calm line, still muted and with no icon: there is nothing to fix. The company page, call prep and the lead card (by its `growth_state`) show it so.
  - **A failed read:** an icon, "No growth numbers from Core Signal.", and the backend's reason in muted text. Never a red box: there is nothing to do. Only a read that was tried and failed shows this, like a timeout.
- **A source with no page for each company** (T2-2, T2-4): a sign, a booster or a dampener whose link is Core Signal's home page says "Core Signal" in muted text, not a link that would look like the company's own page (`SourceLink`, `namedSource` in `src/lib/safe-href.ts`). Every other source stays a link with its host.
- **In its favour** (T2-4): the Signs tab lists the company's boosters after its signs, under a 1px divider, each with what was found, the rules' own words for it (until the rules load, its plain name, like "Can pay") and its source. Nothing shows with none.
- **Jump on this now on Today** (T2-3): the big moves Core Signal saw at my companies, a part of its own first after the tasks (and under "Nothing due today." when nothing else is), only while there is one. Each line is a row like the others: the company, then the move as My accounts says it ("A new COO", with its icon, then "Core Signal · 12 Nov 2026"), and Open (the company, or the lead's card for a lead not in HubSpot). The title says "Jump on this now" once, so the lines don't. J, K, Enter, L and V work on them; L and V only for a company in HubSpot.
- **A job that spends Core Signal's credits** (T2-3): on the Schedules tab it says "Core Signal credits", never "Free", with the backend's words for what a start spends under it, and switching it on or Run now asks first with those words, as a job that costs money does.
- **A server switch's words** (T2-5): a read-only switch named as a statement says Yes or No ("HubSpot companies may go to Core Signal": No); one named as a thing says On or Off ("Core Signal's change alerts": Off).
- **Health's "Look soon" state** (T1-2): the backend's `watch`, fine now but look soon, like Core Signal's month from 80% of its budget. Amber: the Ochre badge Director review uses (Ochre is already "cost close to its cap"), with a circle icon apart from a problem's triangle. Its word is "Look soon", not "Watch", because Watch is a lead's result (Sand, an eye). It sorts after the problems and is never counted as one: the Systems line says "Nothing needs you. 1 system to look at soon."
- **Core Signal's credits** (T1-2, `apps/lead-finder/admin/coresignal-usage.tsx`): a card on Admin's Health tab, right under Systems, for the Platform admin only. A meter like a run's cost against its cap: the muted ink while there is room, Ochre from 80%, Terracotta once paid reads stop, each with its words and the Health tab's icon. Then a table of calls and credits by purpose (research, trigger, monthly tracking, checks, change alerts) with the total, and three muted lines: Core Signal's own count of the account's credits, the month's last error, and the months before. Its content keeps to one 672px column. While Core Signal is off and nothing was ever used, the card is one line.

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

