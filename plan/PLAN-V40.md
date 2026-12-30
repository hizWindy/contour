# The deal check, the company page and Key projects: plan, version 40

This plan adds three things to Contour HQ.

1. **The deal check** (Levi's "deal check-in or spot check"). A deal's page opens on an AI verdict, with an Admin score and an Engagement score beside it. Under it are the gaps in HubSpot: what's missing, what hasn't been updated for a while, and what doesn't match the calls. Each gap has its fix, and one click sends them all to the deal's owner as a task. The review is fast: most reviews are made before anyone opens the deal, and when someone does wait, the verdict shows first.
2. **The company page.** A company's full page uses the whole screen, in two columns, with the work first. It fits one laptop screen, and it works well on a phone.
3. **Key projects, quicker to work** (the Strategy meeting tab). "Add to Key projects" and "Export to Excel" move to the top of the page. A project's panel shows "Take it off the list", the project's actions and its meetings, and steps to the next project. Each "Talk about these first" card gets one button that fixes it. And Export gives a real Excel file, laid out to read and to print.

One session builds it, in six parts, on `plan-v40`, on Claude Fable 5.2. Paid checks, HubSpot writes, live settings, merging and deploying wait for Al-khair at the laptop.

**TBC** means to be confirmed.

- **Status:** being built since 21 Dec 2026, in a cloud session (see the Log). Written on 21 Dec 2026 at the laptop, from the AI Brain's two idea notes of 21 Dec and the chat the same day. Checked against the code on `master` (`d66e6109`). Not built. On `plan-v40` on GitHub since 21 Dec (see the Log). Part 6 (Key projects) was added the same day in a cloud session, from the chat of 20 and 21 Dec, and checked against the same code.
- **Built by:** one Claude Code session on Claude Fable 5.2 (Al-khair, 21 Dec), in a cloud session like PLAN-V31 to PLAN-V38 (TBC: or at the laptop, if `implement v40` is said there). **Signed off by:** Al-khair, for the code and every screen.
- **Last updated:** 21 Dec 2026.
- **Progress:** Before the build: 1 of 3. Parts 1 to 6: 29 of 33 (T3-5 and T5-6 cut, T5-3 and T5-5 moved to a later plan, on Al-khair's word for a faster build). M1 to M4: 0 of 4 (master moved and was pushed in the cloud on 21 Dec, on Al-khair's word; the laptop's checks wait).
- **Sources:**
  - The AI Brain's idea notes "Deal check: a verdict, Admin and Engagement scores, and gaps in HubSpot" and "Company page: two columns, the work first, one laptop screen" (both 21 Dec 2026). Their content is copied here, so the cloud doesn't need them.
  - Levi's ask, from Al-khair's note of 21 Dec (see "Al-khair's asks"). It isn't confirmed yet that the note is Levi's own words.
  - Al-khair's three screenshots of a company's full page (21 Dec). They show real people and phone numbers, so they stay off GitHub. This plan describes them in words.
  - Al-khair's chat of 20 and 21 Dec about Key projects (see "Al-khair's asks"), and his design canvas "Key projects: proposed changes" (https://claude.ai/artifact/MmedasmkDapc9nsnqUSxKX, private to him). A copy is in [`design/prototypes/key-projects/`](../design/prototypes/key-projects/README.md), so the cloud doesn't need the link. Its data is made up.
  - Al-khair's screenshot of the live Key projects page (20 Dec). It shows a real client, so it stays off GitHub.
  - The code on `master` (`d66e6109`), read on 21 Dec (see "What exists already").
  - Anthropic's guides on speed, as cached in Claude Code's `claude-api` skill on 3 Nov 2026: [Reduce latency](https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/reduce-latency), [Fast mode](https://platform.claude.com/docs/en/build-with-claude/fast-mode), [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), [Pricing](https://platform.claude.com/docs/en/about-claude/pricing) and the cookbook [Latency optimization on the Claude API](https://platform.claude.com/cookbook/latency-optimization-latency-optimization). S1 checks the live pages.
- **Comes after:** [PLAN-V38](PLAN-V38.md) (the Strategy meeting tab). Its laptop and deploy checks are still open. S1 does them first.
- **Next to:** PLAN-V39, the demo site, built on `plan-v39` on 18 and 19 Dec, and joined into `master` on 30 Dec, after this plan. The two don't depend on each other. The demo adds no migration, so this plan's `0055` still holds. Whichever joins `master` second fixes the root `AGENTS.md`'s plan line by hand.
- **What this plan changes in earlier plans:**
  - **PLAN-V29's deal checks** (`rules.yaml`): three new checks, which don't count toward the rating. A check gets a `counts` setting (choice 6).
  - **PLAN-V32's deal page:** "Where it stands" becomes the verdict, and "Missing for the {stage} stage" becomes the gaps (choices 8 and 17).
  - **PLAN-V31's Deals list orders:** two more, lowest Admin and lowest Engagement first (choice 19).
  - **PLAN-V10's company view:** two columns on the full page, with the work first. The 768px dialog keeps one column (choices 20 and 25).
  - **PLAN-V31's AI check** (`engine ai-check`): two more setups, Claude Opus 5.5 at high effort, and the same in fast mode (choices 14 and 36).
  - **PLAN-V29's choice 33** (a review never starts ahead): one deal ahead on a spot check (choice 31).
  - **PLAN-V31's made-ahead reviews:** 3 at a time instead of 1, and made again when a deal changes (choices 27 and 28).
  - **PLAN-V38's "Key projects is read-only"** (its decision 7): a "Talk about these first" card may save a new date or a next action. Both go the way a status update's do (choices 45 and 46).
  - **PLAN-V38's choices 16 and 17** (the list's foot): "Add to Key projects" moves beside the search box, and "Export to Excel" into the page's header (choices 38 and 40). The export is a real Excel file, not a CSV (choices 47 to 49).
  - **PLAN-V38's choice 8** (Edit): "Take it off the list" moves out of Edit, to the top of the panel (choice 39).
  - **PLAN-V38's panel and its Actions page:** the panel gets two more tabs and Previous and Next, a project's name opens it on every page, and Actions gets a search (choices 41 to 44).

## What it does

**Part 1: Field ages and the scores.** When each deal field last changed, the Admin and Engagement scores, three new checks, and the API. It answers "Can I trust this deal's record, and is the client talking to us?"

**Part 2: The verdict.** The review opens with a verdict and up to 3 reasons, each with its source. It adds "Doesn't match", "Ask {owner}" and "Send to {owner}". It answers "Is this deal real, and what do I do?"

**Part 3: The deal page and the Deals list.** The verdict row, the gaps, and the scores on the list with two new orders. It answers "What's wrong, and who fixes it?"

**Part 4: The company page.** Two columns, the work first, empty parts in one line, each fact once, and a phone in the order of the work. It answers "Who do I call, and what happened last?"

**Part 5: A fast review.** Reviews made before anyone opens the deal, made again when the deal changes, the next deal ready before you press J, the verdict first, and fast mode only when someone waits. It answers "Do I have to wait?"

**Part 6: Key projects, quicker to work.** The buttons at the top, a panel with a project's actions and meetings, a search on Actions, one fix button on each "Talk about these first" card, and a designed Excel file. It answers "Can I do it from here, without hunting?"

## Why

- **Levi wants to check any deal in a minute,** without digging in HubSpot (our read, not confirmed). Contour's own HubSpot deal fields already ask reps "Have you tagged the decision maker?", "Have you added 2 relevant contacts to the deal?" and "Have you talked to a second client contact?". The check answers those for him.
- **People don't want to read numbers.** They want a conclusion they can trust (Al-khair). The scores stay visible, because they're good information too.
- **Most of it is built:** the 8 checks, the rating, "Missing for the stage" with Fill in HubSpot, Claude's review (made ahead at 6:15 am, reused for 7 days), Make it a task, and J and K on the Deals list. So this is an add-on, not a rebuild. Al-khair: the deal review is "great" as it stands.
- **A review on Claude Opus 5.5 at high effort is slower** than today's Claude Sonnet 5.5 at medium, because it thinks more (not measured yet). On 3 Dec a live review took about 1 minute 55 seconds a try, when it ran out of room and was tried again (PLAN-V31's Log). Al-khair wants it fast.
- **The company page is long and narrow.** For one company it's about 1,860px tall (two laptop screens). It uses 896px of a 1,400px window. People and the calls come last.
- **Key projects hides its own buttons.** "Add to Key projects" and "Export to Excel" sit at the foot of the list, under every row. "Take it off the list" is inside Edit. An add has no Undo. On 20 Dec Al-khair added a project on the live site and couldn't see how to remove it.
- **A card says what's wrong, but the fix is somewhere else.** "Strategy by passed 12 days ago." opens the panel. The date is changed on Status updates.
- **One project's story is on three pages:** its update on Status updates, its actions on Actions and what was said in Minutes. Actions has no search, and a project's name there isn't a link.
- **The export is a plain CSV.** It opens with no widths, no bold and no layout, so it reads worse than the Smartsheet it replaces. Whether the meeting prints it isn't confirmed (L6).

## Al-khair's asks (21 Dec), in Al-khair's words

- "Deal check-in or spot check: Includes current admin score, engagement score, option to generate review showing gaps in information I.e. missing or not updated for a while"
- "it should have conclusion on all of this data that has been presented beause at the end they dont watn to really read a lot of numbers they want an inference, an AI quick infromation that is reliable that will help them"
- "also the score should show … because its also a good infromation"
- "I THINK SO FAR THE STANDING OF THE DEAL REVIEW IS GREAT. I DONT THINK WE HAVE TO DO A LOT RIGHT?"
- On the company page: "I am concerned with te ux approach of it since its too long and its not trully responsive because it doesnt adjust to big screens and should be adjust really well to smaller screens. and the information is I need to scroll all the way down which is not a great thing"
- "along the way the fable I want him to imrpove it"
- "the opus or reviewing should be somehow fast … if theres an algorithm or resources ya know we can utlize or any technique we can use to fasten the deal review inclue it"

On Key projects (20 and 21 Dec):

- "I think it needs functionalities whereas I can delete a project that I add and also the adding key project should be at the top and also im thinking of switcher drop down of added key projects whereas I can swithc tabs … in the main key projects it shows the overall and in the status updates and other tabs must have seperation"
- "as much as possible the quick action button and things sould be at the top and its pretty quick to understand by the contour people"
- "so what can we add in this that will help this process ? like buttons or what ? or another processes that might help them." Then, on a card with a fix button: "ah so we can add some interactive cards like that ?"
- "I think also the export to excel should be move up heheh and the content of the excel is also should be good in terms of display and good design"
- "add this changes we want hehe properly"

## Go signals

| Say | Where | What it does |
|---|---|---|
| `implement v40` | a cloud session | S0, then Parts 1 to 6, from the first step that isn't ticked |
| `merge v40` | the laptop | the checks the cloud can't run, the `merge-check` skill, then `master` moves to `plan-v40`. No push |
| `deploy v40` | the laptop | pushes `master`, which deploys, then checks live (M2) |

- Saying `implement v40` is Al-khair's word for S0, and for pushing `plan-v40` to GitHub after each step. Never `master`.
- **A push to `master` deploys the live site** (since 1 Dec 2026). So a merge never pushes. The push is the deploy. If Al-khair says in the cloud to merge and push, as for PLAN-V31 to PLAN-V38, follow those words and write them in the Log.
- Paid steps, HubSpot writes and changes to live settings wait for Al-khair's own words, at the laptop.
- Each screen waits for Al-khair's look. The session marks it "built, waiting for a look" and carries on.

## Decided in chat (21 Dec)

1. **The deal page opens on a verdict,** with both scores visible beside it.
2. **The verdict is reliable.** The word comes from the checks, every reason has its source, "Based on…" says what it read, and thin data gets "Not enough to judge", never a guess.
3. **Gaps in HubSpot:** Missing, Not updated for a while, and Doesn't match. Each row has its fix, and "Send to {owner}" hands them all over.
4. **Engagement gaps become next steps.** Next steps stay about the client. HubSpot fixes stay in the gaps.
5. **The deal review should run on Claude Opus 5.5 at high effort,** after a blind side-by-side on 10 real deals. It's a setting, not code.
6. **Keep what's built.** This is a small add-on to the deal review.
7. **The company page:** two columns, the work first, empty parts in one line, each fact once, and good on a phone.
8. **Claude Fable 5.2 builds it,** and may improve on the company page's layout along the way.
9. **The review should be fast.** Use any technique that helps, and measure each one before it's switched on (Al-khair, 21 Dec).

On Key projects (the chat of 20 and 21 Dec):

10. **Quick actions sit at the top,** where Contour's people see them at once: Add, Take it off the list and Export.
11. **No project switcher.** Al-khair's first idea was a dropdown that switches between projects and splits Status updates and the other pages by project. The chat settled on the panel instead (choices 41 to 43), and the canvas he then asked for has no switcher. He can still ask for one after a try (A12).
12. **Cards that act.** Each "Talk about these first" card gets a button that fixes it.
13. **Export gives a designed Excel file,** and its button moves up.
14. **The canvas is the reference, and nothing was built before this plan.** Al-khair's word on 20 Dec was "dont modify yet".

## The deal page we want (made-up example)

```
Head office fit-out
Northwind · Qualified Deal for 38 days · A$1.2M · closes 19 Mar 2028 · Priya N.

Off track          Admin 70 · Fair          Engagement 30 · Weak
The need is real, but the client has gone quiet and the dates don't add up.
  • Only Tom has picked up since October. The CFO hasn't been reached.   Calls, Oct to Dec
  • Their lease ends June 2027, but HubSpot says we close March 2028.    Call, 19 Oct · HubSpot
  • They're hiring fast, so they'll likely need a bigger office.          Research, 3 Dec
  Based on 8 calls, HubSpot and a research report from 3 Dec.

Do this week: Call Dana, the CFO. Ask when they must be in the new office.   [Call now]

HubSpot needs 4 fixes: amount, next step, overview, close date.   [Send to Priya] [Show]

Next steps
  Book a meeting with Dana and Tom in January.           [Make it a task]
  Set the close date to fit the June 2027 lease end.     [Open in HubSpot]
  Reach a third person, like the head of property.       [Make it a task]

Ask Priya (for Levi's check-in)
  What's stopping a meeting with the CFO?
  Why is the close date after their lease ends?
```

"Show" opens the gaps in three groups, with one fix button a row:

```
Missing
  Amount          Empty. Needed at this stage.        [Fill in HubSpot]
Not updated for a while
  Next step       Last changed 12 Oct, 70 days ago.   [Open in HubSpot]
  Deal overview   Last changed 4 Aug, 4 months ago.   [Open in HubSpot]
Doesn't match
  Close date      Says March 2028, but the 19 Oct call
                  says the lease ends June 2027.      [Open in HubSpot]
```

A click on a score shows the points it lost:

```
Engagement 30 · Weak
  Last connected call   22 days ago      20 of 40
  Meetings, 90 days     none              0 of 25
  People reached        1                10 of 20
  A senior person       none              0 of 15
```

Each row on the Deals list shows the same three: "Off track · Admin 70 · Engagement 30". "Lowest admin first" is Levi's spot check: open the top deal, then J for the next.

## The company page we want (a starting point)

Fable may improve this (choice 26). The problems and "Done when" are fixed. The layout is a first answer.

```
← Back
Company name                                 [Prep a call] [Log call] [Open in HubSpot] [Research]
Industry · Suburb · 50 staff
[Next lease end]   [Last talk]   [Deal]   [Owner]

People (3)                                   │ About
  Name · COO               [Prep a call]     │   Three lines, then More
  Name · CEO               [Prep a call]     │   Website · Industry · Lead · VIC
  Name · no title          [Prep a call]     │ Offices
Activity                                     │   Melbourne · 51 staff · lease: none on record
  18 Dec · Meeting, Teams · no notes yet     │
   9 Dec · Meeting · no notes yet            │ Not on record yet: growth, deals,
  27 Nov · Call · no answer                  │ news and research, connections
```

**What's wrong today** (the screenshots of 21 Dec):
- **The cause:** the full page (F `apps/companies/company-page.tsx:149`) puts the one-column `CompanyView` inside `max-w-4xl` (896px). On a wide screen about 40% of the width is empty, while the header spans it all.
- **One long column:** the four boxes, About, Growth, Offices, Deals, Jobs, Meetings, People, Call history, News and research, Connections and the Lead Finder.
- **The work comes last:** People, Meetings and Call history sit under About, Growth, Offices and Deals.
- **Empty parts take full space:** Growth, Deals, News and research and Connections each have a heading, a divider and a line saying there's nothing. That's about 370px.
- **Repeats:** the staff count shows 4 times, and the last call note twice.
- **To check:** in the first screenshot the left edge looked cut off ("he last call note"). It may be the crop, or the page may scroll sideways. Not confirmed.

## The Key projects page we want (made-up example)

The design canvas shows every state. A copy is in [`design/prototypes/key-projects/`](../design/prototypes/key-projects/README.md). Where the canvas and this plan differ, the plan wins.

```
Key projects                        [Sync with HubSpot] [Export to Excel] [⚙] [Start meeting]
What's on the list, and what needs talking about?
Up to date: today, 6:00 am

Talk about these first
  Northwind                                 Orchard
  Strategy by passed 12 days ago.           An action is late: the contract
  [Set a new date]                          draft was due Thu 17 Dec.
                                            [Open the action]

Business development A$16.63M · 4      Client relations A$8.75M · 1
[Everyone] [Mine]  [Search projects, places or people]  [+ Add to Key projects]
```

"Set a new date" opens a small form in the card:

```
  Northwind
  Strategy by passed 12 days ago.
  New Strategy by  [15 Jan 2027]   [Save] [Cancel]
```

Save starts 5 seconds with Undo (choice 46). Then a message says "Northwind: Strategy by is now 15 Jan 2027. Saved in Contour HQ." The row moves to next quarter, the totals follow, and the card shows its next reason or leaves.

The panel opens from a row, a card, or a project's name on any page:

```
[‹] [›]  2 of 14                                             [×]
Business development · To handover/strategy this quarter
Northwind
Head office fit-out
[Edit] [Take it off the list]

Status   Actions 2   Meetings 2   Win plan
  ☐ Call their CFO about the new strategy date
    Due Wed 23 Dec · Jo S. · from the 15 Dec meeting
  ☑ Send the revised floor plan
    Done · Jo S. · from the 8 Dec meeting
  Show these on Actions
```

The Excel file's first sheet:

```
Contour Key Project Strategy Meetings         From HubSpot, up to date Mon 21 Dec 2026, 6:00 am
For the meeting on Tue 22 Dec 2026, 9:00 am   Exported by Jo Sample · Has client names: keep it inside Contour

This quarter, BD and CR   Business development   Client relations   Talk about these first
A$19,880,000              A$16,630,000           A$8,750,000        2 projects
3 projects                4 projects             1 project          Northwind, Orchard

Company | Project | Location | Value (A$) | Strategy by | Contract by | Rating | Status update | …
█ Business development   A$16,630,000 · 4 projects
▌ To handover/strategy this quarter · 2 projects                         A$11,130,000
  Northwind    Head office fit-out   Sydney   4,930,000   9 Dec 2026    31 Mar 2027   4   …
  Talk first                                              Date passed
  Total                                       11,130,000

Sheets: [Key projects] [Data]
```

## Words used here

- **F:** a website file, under `engine/frontend/src/`.
- **Admin score:** how much of a deal's HubSpot checklist is done, from 0 to 100.
- **Engagement score:** how much the client is talking to us, from 0 to 100.
- **Band:** a score's word: Strong, Fair or Weak.
- **Lost points:** what a score is missing, each in words, like "No meeting in 90 days (0 of 25)".
- **Field age:** when a HubSpot deal field last changed, from HubSpot's field history.
- **Gap:** one thing to fix in HubSpot: missing, not updated for a while, or doesn't match.
- **Verdict word:** the rating in words: On track, Needs a look or Off track.
- **Connected call:** a logged call whose outcome is "Connected" (the label is TBC at S1).
- **Held meeting:** a meeting in the past that wasn't cancelled, a no-show or moved.
- **Made ahead:** a review written before anyone opens the deal, so the page only reads it (PLAN-V31).
- **Fingerprint:** a short code made from what a review read. The same facts give the same code, so a changed code means something changed.
- **Fast mode:** Claude's faster writing on the same model, at twice the price.
- **Panel:** a project's side sheet on Key projects, at `?project=<id>`. It comes from the bottom on a phone.
- **Card:** one tile under "Talk about these first", with the reasons a project needs a decision.
- **Run tick, Join tick, either tick:** the Strategy meeting's two access ticks, "Run the meeting and send the minutes" (`strategy_meeting.run`) and "See key projects and update your own" (`strategy_meeting.join`). "Either tick" means a person with one of them.

## What exists already (so nothing is built twice)

- **The checks:** `apps/companies/deals/checks.py` (pure code, no database) and `rules.yaml` (8 checks, most important first). The rating: Off track from 2 flags, Needs a look from 1. `DealFacts` comes from `deal_facts`: the deal, its company and its contacts. `senior_titles` says who counts as senior.
- **The playbook:** `playbook.yaml`, each stage's must-have fields (1 to 7) and next steps. A draft, TBC with Levi (L9 of PLAN-V29).
- **The review:** `review.py` and `review.md`. Its facts: F for the deal, its checks and its playbook; C for the last 10 calls; R for a research report from the last 30 days. It writes Where it stands, This week, up to 3 next steps, the missing fields' lines, Ask on the next call, the fills and an email. `check_answer` drops a line that cites no fact. "A next step every time" (PLAN-V32 choice 20) fills This week from the checks.
- **The review's settings:** `deal_review_enabled` (off by default), a day cap of US$5, reused for 7 days. The model: `model_deal_review` is blank, so it follows `model_prep` (Claude Sonnet 5.5) at `claude_effort` (medium). What live has saved in Admin → AI tasks is not confirmed.
- **Made ahead:** `ahead.py`, at 6:15 am on weekdays, with its own US$5 cap. Off until someone switches it on in Admin → Schedules.
- **The deal page:** F `apps/deals/deal-page.tsx`, `this-week.tsx`, `review.tsx` (Where it stands), `missing.tsx` (Missing for the stage, with Fill in HubSpot and Open in HubSpot), `steps.tsx`, `side-panel.tsx` (Risks, People and In HubSpot), `rating.tsx`, `quick-review.ts` and `task-dialog.tsx` (Make it a task; the task route already takes an `owner_id`). `scripts/deal-page.js` checks the height: 1,287px with the full sample, at most 1,300px at 1280px wide.
- **The Deals list:** F `list.tsx`, `row.tsx` (a table from 960px of box, or 1,088px in the Everyone view, and a card below that, by the container query `deals-table`; the table's Status column holds the rating mark and the top flag, which is the first flag in `rules.yaml`'s order) and `params.ts` (`SORTS = ['newest', 'rating']`). The backend: `service.py` (`ListOrder`) and `api_deals.py` (`sort`, and whose deals: `me`, `everyone` or one owner).
- **Our HubSpot copy:** `core/hubspot/fields.yaml` (the deal's `hs_next_step`, `amount`, `closedate`, `notes_last_contacted`, `hs_v2_date_entered_current_stage`, `notes_next_activity_date` and `num_associated_contacts`, and Contour's own fields like `deal_overview` and `decision_maker_tagged`). `core/hubspot/client.py` has `get_object`, `search_objects` and batch reads for links, but no field history yet. `sync.py` reads the deals changed since the last sync. The tables: `hubspot_calls` (2 years back, with `outcome`), `hubspot_meetings` (90 days back, 60 ahead, with `outcome` and `contact_ids`), `hubspot_offices` (`lease_expiry` and `office_m2`) and `hubspot_contacts` (`job_title`).
- **The AI check:** `engine ai-check` (PLAN-V31 T1-6, `core/ai_check.py`). It builds 10 samples of the deal review from the HubSpot copy, runs four setups (two of Claude Sonnet 5.5, Claude Opus 5.5 at low and at medium), hides which is which, and scores Al-khair's grades. Free until `--yes`.
- **Speed today:**
  - The client streams every answer and reads it whole, and marks the instructions for Claude's prompt cache (`core/claude/client.py`). The search log keeps each request's time, tokens and cache reads.
  - An open page starts a review after 2 seconds, then reads it again every 2 seconds until it's ready (F `apps/deals/use-review.ts`).
  - The morning job may write 3 reviews at a time (`deal_reviews_ahead_at_once`), but the Jobs lane (`claude_jobs_concurrency`) is 1, so they run one by one.
  - A saved review keeps what it was made with (`facts`) and how far it got (`stage`: reading, checking, writing, ready). The HubSpot copy is refreshed once a day, at 6:00 am.
- **The company page:** F `apps/companies/company-page.tsx` (`max-w-4xl` at line 149, and the phone's fixed bar with Prep a call and Log call at line 124) and `company-view.tsx`, which the 768px dialog (`company-dialog.tsx`) uses too.
- **Key projects** (PLAN-V38), read on 21 Dec:
  - **The page:** F `apps/strategy-meeting/projects/index.tsx`, `header.tsx` ("Up to date…", Sync with HubSpot, Meeting settings and Start meeting) and `list.tsx` (the two tabs, Everyone or Mine, the search and the sections; at its foot, "Add to Key projects" for the Run tick and "Export to Excel" for either tick). `set-up.tsx` is the Add pop-up: it stays open, so several deals go on in a row, and an add's message has no Undo.
  - **The cards and the panel:** `talk-first.tsx` (a card is one button that opens the panel), `panel.tsx` (at `?project=<id>`, 576px, two tabs: Status and Win plan) and `edit.tsx` (the group, Focus follow-up and the rating; "Take it off the list" for the Run tick, at once, with Undo). A card's reason has a kind: `put_first`, `date_passed`, `late_action`, `moved`, `quiet` or `no_next_action` (`apps/strategy_meeting/rules.py`).
  - **The routes** (`api_projects.py`): the list, the export, add, one project's panel, move and take off. The Run tick may change any project, and a rep their own (the row's `can_change`). A row carries the company's name, not its id.
  - **A status update's save** (`api_updates.py`): `PATCH /updates/{project_id}` changes a card (the next action, and the deal's fields like `strategy_on` and `close_on`). Then come the check, the 5-second hold and the save. A save sends the whole card, the status words too.
  - **Actions and notes:** the Actions read (`api_actions.py`) gives Mine or Everyone, three tabs and 100 rows at a time, with no search. An action, a meeting's note and an agreed change each keep their `project_id` (`tables.py`). On Actions, Status updates and Minutes a project's name is plain text.
- **The export** (PLAN-V38 T2-5): `apps/strategy_meeting/export.py` makes a CSV, `key-projects-<date>.csv`, in 14 columns, with a total row for each section. Its cells go through `core/csv_safe.py`. Only the Export button reads the route (F `projects/export.tsx`). `openpyxl` is in `pyproject.toml`: the HubSpot import reads Excel with it.
- **Call prep's link:** `/companies/<id>?prep=1` (F `components/next-step/steps.ts`, `prepHref`).

## How each part touches the other tabs

- **Today and the Assistant:** they show a deal's top flag and its action. The three new checks come last, so they become the top flag only when nothing else flags. Then an engagement step, like "Book a meeting with the decision maker", reaches Today. Their tests must still pass.
- **Companies:** the dialog keeps one column. Its order changes to the work first, like the page (TBC at the look).
- **The Strategy meeting:** Parts 1 to 5 leave it unchanged. Part 6 changes Key projects, its panel and Actions, and makes a project's name a link on Status updates and Minutes. The meeting screen and the minutes' send aren't touched. Key projects could show the scores later (not in this plan).
- **Status updates:** a card's save on Key projects writes into the same status update, so a rep sees the new date or next action there too (choice 46).
- **Companies, from Key projects:** "Prep a call" on a card opens the company's page with call prep, as other pages do.
- **Reporting:** unchanged. Scores by rep aren't in this plan. Its Strategy meeting report links into Key projects, like "Show only these", and those links must still open the right rows.
- **Other scheduled jobs:** they share the Jobs lane with the morning reviews. With 3 places, they can run beside them. The daily cap still holds.

## Choices made for you

### The scores (Part 1)

1. **The Admin score** is the share of the deal's checklist that's done, each item the same weight. The items: each must-have field for its stage (`playbook.yaml`), the close date not passed, something booked ahead (a next activity date in the future), the next step changed recently, and the overview changed recently. An item we can't judge yet, like a field with no age, doesn't count either way, as the checks do today.
   - Example: a Qualified Deal has 6 must-haves plus 4 items, so 10. Seven done is "Admin 70".
2. **The Engagement score,** out of 100:
   - Last real contact (a connected call or a held meeting): 14 days or less 40, 15 to 30 days 20, older 0.
   - Meetings held in the last 90 days: 2 or more 25, 1 15, none 0.
   - Client people reached in 90 days: 2 or more 20, 1 10.
   - A senior person reached in 90 days (by `senior_titles`): 15.
   - Only a connected call counts, not "no answer". Emails don't count: we don't read them from HubSpot, and that needs a new permission (not in this plan).
3. **The bands:** 75 or more is Strong, 50 to 74 is Fair, under 50 is Weak. Every number in choices 1 to 4 is a draft in a new `scores.yaml`, TBC with Levi (S2). Nothing waits on him.
4. **Not updated for a while:** the next step after 30 days, and the overview after 90 days. The amount's and the close date's ages are read too, but they have no limit until Levi sets one.
5. **Field ages are read in the sync.** For each active deal the sync finds changed, one more batch read asks HubSpot for the field history of the next step, the overview, the amount and the close date (`propertiesWithHistory`). The last change of each is saved in one new column on `core.hubspot_deals`, `field_changed_at` (migration `0055_v40_deal_field_ages`). A full copy fills every deal. A failed history read keeps the old dates and never stops the sync.
6. **Three new checks,** last in `rules.yaml`, each with its action. A new `counts: false` keeps them out of the rating:
   - `no_meeting`: no held meeting in 90 days → "Book a meeting with the decision maker".
   - `one_person`: the connected calls and held meetings in 90 days reached one person only → "Reach a second person at the client".
   - `close_after_lease`: the close date is after the earliest lease end still ahead (TBC: which office) → "Ask when they must move, and set the close date to fit".
7. **The engagement facts:** loaded for the whole list in two grouped queries (calls and meetings by company), never one a deal. People reached are the contacts on the connected calls and held meetings. A past meeting still marked "Scheduled" counts as held (TBC: reps may not update it).

### The verdict (Part 2)

8. **The verdict word comes from the checks** (the rating), so it's the same every time and the list sorts by it. Claude writes the verdict sentence (one, about 20 words at most) and up to 3 reasons. Each reason cites its facts, and shows its plain source line. A line that cites no fact is dropped, as `check_answer` does today. This replaces Where it stands on the page.
9. **"Based on…" is made by code** from the facts sent, never by Claude: "Based on 8 calls, 2 meetings, HubSpot and a research report from 3 Dec."
10. **Thin data:** with no connected call, held meeting or fresh research report in 90 days, code tells Claude, and the verdict says "Not enough to judge: no calls, meetings or research in 90 days." (TBC at the look).
11. **Doesn't match:** Claude may list up to 3 fields where the calls or the research disagree with HubSpot. Each line names one of the deal's fields and cites a call or the report. A line that names no field, or cites no fact, is dropped.
12. **Ask {owner}:** 2 or 3 questions for a check-in, each citing its facts. It shows only when the person looking isn't the deal's owner, by their HubSpot user. So Levi sees "Ask Priya" on Priya's deal, and an owner never sees it on their own deal (TBC at the look).
13. **Never blank:** before Claude's review, or with reviews off, the verdict block shows the checks' version: the word, "From the deal's checks", and the top flags as reasons. A review saved before this plan shows its Where it stands, as today.
14. **The model is a setting,** not code: Admin → AI tasks → Deal review, Claude Opus 5.5 at high effort. It's set at M3, after the AI check. The AI check gets one more setup, "Claude Opus 5.5, high", and a way to run the deal review alone (TBC: a `--task` option), so the side-by-side is the blind check we already have.

### The deal page and the list (Part 3)

15. **Top to bottom:** the header (as today); the verdict row (the word, Admin and Engagement); the verdict sentence; its reasons; "Based on…"; Do this week (the full width, as today); the gaps' one line; then the two columns as today. The left column has Next steps and Ask {owner}, and the side panel stays on the right. The height stays at most 1,300px at 1280px wide (TBC: if it can't, the Log says by how much).
16. **A score** shows as a number and a word with an icon, never colour alone (DESIGN.md). A click, or Enter, opens its lost points: a popover on a laptop, a sheet on a phone.
17. **The gaps' one line:** "HubSpot needs 4 fixes: amount, next step, overview, close date." with Send to {owner} and Show. Show opens the three groups in place, each row with one button: Fill in HubSpot (today's flow, with its preview, 5-second hold and Undo) or Open in HubSpot. With no gaps: "HubSpot is up to date." in quiet text. This replaces "Missing for the {stage} stage".
18. **Send to {owner}:** one HubSpot task to the deal's owner, "Fix 4 things on {deal} in HubSpot", listing each gap, due in 2 working days (TBC, A6). It goes through the task route: its preview, the 5-second hold with Undo, and one Idempotency-Key, so a double press adds one task. Copy while HubSpot writing is off. Hidden for a Viewer, and for a person with no HubSpot user.
19. **The Deals list:** each row shows both scores beside the rating mark: in the table's Status column, and on the card's top line. There's no new column, so the table keeps its widths (960px, or 1,088px in the Everyone view). If the scores don't fit, the build may add a column and widen those, and say so in the Log (TBC at the look). Two new orders: "Lowest admin first" and "Lowest engagement first". J and K follow the order.

### The company page (Part 4)

20. **Two columns on the full page,** by a container query (from about 1024px of box, TBC), up to the app's 1440px. `max-w-4xl` goes. The four boxes stay across the top. Left, about 60%: People, Activity, Deals and Jobs. Right, about 40%: About (3 lines, then More), the facts, Offices with the lease, Growth and the Lead Finder.
21. **One Activity list:** meetings and calls together, newest first, 5 shown, then "Show all". A row has the date, the kind, who, the outcome and a short note in the serif. The "last call note" at the top goes, because Activity holds it.
22. **Empty parts become one quiet line** at the foot of the left column: "Not on record yet: growth, deals, news and research, connections."
23. **Each fact once:** the staff count once in the header. LinkedIn's count shows in the facts only when it differs.
24. **A phone:** one column, in the order of the work: the four boxes 2 by 2, then People, Activity and Deals, then About, Offices and Growth, folded closed. The fixed bar with Prep a call and Log call stays.
25. **The 768px dialog** keeps one column, in the new order (TBC at the look).
26. **Fable's room:** Part 4's layout is a first answer. The session may improve it, like a different split, sticky facts or a better Activity row, as long as "Done when" holds. Each change goes in the Log with its reason, and in DESIGN.md.

### A fast review (Part 5)

The fastest review is one nobody waits for. So most of this part makes reviews before anyone opens the deal, and the rest makes each request shorter. Today's wait isn't measured yet: S1 reads it from the search log. On 3 Dec a live review took about 1 minute 55 seconds a try, when it ran out of room and was tried again (PLAN-V31's Log). The prices and cache numbers below are from Anthropic's docs as cached on 3 Nov 2026 (see Sources), TBC at S1.

**Nobody waits**

27. **Made ahead, 3 at a time.** The morning job (6:15 am on weekdays, after the 6:00 sync) makes the open deals' reviews ahead, as today. It runs 3 at a time instead of 1: the Jobs lane (`claude_jobs_concurrency`) goes to 3 at M3, on Al-khair's word.
28. **Made again when the deal changes.** Each review saves a fingerprint of what it read: the deal's fields, its calls and meetings, the research report, the flags and the score bands. Day counts aren't in it, because they change every day. When someone changes a deal through Contour HQ, like a logged call or Fill in HubSpot, its review is made again in the background, within the made-ahead cap. The morning job redoes a review only when its fingerprint changed, or when it's older than the 7 days a review is reused today.
29. **Nothing new, no wait.** Review again on a deal whose fingerprint hasn't changed answers at once, for free: "Nothing new since the review on 3 Dec.", with Review anyway beside it.
30. **The last review stays on screen while a new one is made.** It's marked "From 3 Dec · Updating…" instead of grey lines, and the new one replaces it in place when it's ready. Only a deal with no review at all shows the checks' version while it waits (choice 13).
31. **The next deal is ready before J.** When a deal's page has been open 2 seconds (today's rule for starting a review), the next deal in the list's order is reviewed in the background, if it has no current review. It's one deal ahead only, within the day cap, and only for someone who may start reviews. `deal_review_look_ahead` turns it off (1 or 0; 1 to start). This changes PLAN-V29's choice 33 (a review never starts ahead) for that one deal.

**A shorter wait when someone does wait**

32. **The verdict first, shown as it arrives.** The review's form puts the verdict and its reasons first, then This week, the next steps, the gaps' lines and Ask {owner}, and the email last. The client already streams every answer. For the deal review, it saves each part as soon as the part is complete and has passed the source check. The page already reads every 2 seconds, so it shows each part as it lands. Nothing unchecked is shown.
33. **Less to write, and room to finish.** Claude writes one token (a short piece of a word) at a time, thinking included, so the writing is most of the wait. Each part gets a length in the prompt: the verdict about 20 words, a reason one line, a next step two lines, and the email 3 to 5 lines, as today. The output limit fits Claude Opus 5.5 at high, so a review isn't cut off and tried again, which doubles the wait. M1 counts the cut-offs.
34. **The fixed part is cached.** Claude's prompt cache keeps the start of a request for 5 minutes. The next request with the same start begins sooner, and pays 5% of the input price for that part on Claude Opus 5.5 (US$0.20 a million tokens instead of US$4). The client already marks the instructions for it. So everything that's the same for every deal comes first (the instructions, the playbook, and the rules for the scores and gaps), and the deal's own facts come last. A run of reviews, like the morning job or Levi pressing J through a list, keeps it warm. The check: a second review in a row shows cache reads above zero in the search log. On Claude Opus 5.5 the cached start must be at least 512 tokens.
35. **Effort chosen with time in view.** Higher effort means more thinking, so a longer wait. M1's blind check compares Claude Opus 5.5 at medium and at high, with grades, time and cost side by side. Use the lowest effort whose grades hold. Planned: high, unless medium grades as well.
36. **Fast mode only when someone waits.** Fast mode runs the same model with faster writing: up to 2.5 times as fast, at twice the price (US$8 in and US$40 out a million tokens on Claude Opus 5.5). It's used only on a review someone is waiting for: an open page with no review yet, or Review again. It's never used for the morning job or the look-ahead, where nobody waits. It has its own rate limit: on a "too many requests" answer, the review runs at normal speed. Off until M1's timing shows it helps (`fast_deal_review`).

**Measured, not guessed**

37. **Times in the log.** The search log keeps each review's time to the verdict, its time to finish (kept today) and the speed used. Admin → AI tasks shows each task's typical time and its slowest 1 in 10 (TBC: whether Admin shows times today). No speed change counts as a win until M1 shows, in the same run, that the grades held and the wait fell.

### Key projects, quicker to work (Part 6)

This part changes where things are and adds a few quick ways in. The list, its sections, its totals and the meeting screen stay as PLAN-V38 built them.

**The buttons at the top**

38. **"Add to Key projects" sits beside the search box,** at the right of the list's toolbar, for the Run tick as today. It leaves the list's foot. The pop-up is unchanged: it stays open, so several deals go on in a row. Each add's message, "Northwind is on Key projects.", gets Undo, which takes that deal off again.
39. **"Take it off the list" is in view,** beside Edit at the top of a project's panel. It works at once, with Undo, as it does inside Edit today, and it leaves Edit. The Run tick sees it, as today. A rep still takes off their own project in Status updates (TBC at the look: show it to a rep on their own project too, which the route already allows). The project's history, updates and meeting copies stay, and adding the deal again brings it back.
40. **"Export to Excel" sits in the page's header,** right after Sync with HubSpot, for either tick as today. It leaves the list's foot. "Up to date: today, 6:00 am" moves under the page's subtitle to make room. Start meeting stays the page's one Navy button. On a phone the header's buttons wrap (TBC at the look: Export as an icon button there, like Meeting settings).

**One project, everything about it**

Al-khair's first idea was a dropdown that switches between projects and splits Status updates and the other pages by project. This part doesn't build one. Each of those pages answers a question across every project, like "12 of 18 ready" or "my actions this week", and a switcher would hide rows without saying so. The panel does the switcher's job: one project, with everything about it, opened from any page.

41. **The panel has four tabs:** Status, Actions, Meetings and Win plan. Actions and Meetings show their counts ("Actions 2"). The four names fit one row in the 576px panel and on a 360px phone.
    - **Actions:** this project's actions from every meeting. The open ones come first, the late ones on top, then the done ones. A tick works as it does on the Actions page, with the same rule for whose action it is. "Show these on Actions" opens Actions with the project in its search box.
    - **Meetings:** each meeting that had a note, an action or a change for this project, newest first: the day, what was said about it, the actions agreed and the changes agreed. The newest 5 show, then "Show all" (TBC).
    - Both read Contour HQ's own tables. There is no AI request, no HubSpot request and no new table.
42. **Previous and Next** at the panel's top step through the projects in the order the list shows them, filters included, with "2 of 14" beside them. Each is an icon button, with its name as a tooltip and for screen readers. The address changes (`?project=<id>`), so Back steps back. At the first and the last project its button is off. They show on Key projects only (TBC).
43. **A project's name opens its panel on every page.** On Actions, Status updates and Minutes the name becomes a link that opens the same panel in place, so nobody goes back to Key projects to look something up. The panel's code loads only when it's first opened, so those pages don't get slower. A project that's off the list says so in plain words, as the panel does today.
44. **Actions gets a search box:** "Search actions, projects or people". The server filters (a `q` on the Actions read), because the page reads 100 rows at a time. It waits 250ms after the last key, and it says what it hides: "Showing 3 of 24 actions.", with "Show all". It's in the address (`?q=`), so a link can open Actions on one project. The tiles keep counting every action (TBC at the look).

**Cards that act**

45. **Each "Talk about these first" card gets one button,** chosen by its first reason:
    - **A date that passed:** "Set a new date", a small form in the card with one date. It's named "Strategy by" or "Contract by", as the row's date is.
    - **Weeks with no activity:** "Prep a call", which opens the company's call prep, for someone with the Companies tick. The card needs the company's id for that, which a row doesn't carry today.
    - **A late action:** "Open the action", which opens Actions on Everyone with the project in the search box.
    - **No next action:** "Add a next action", a small form in the card: what, by when and who. The project's rep is filled in to start.
    - **A date that moved twice, or a card someone put first by hand:** no button. It needs talking about, not a click.

    The company's name on the card still opens the panel. The card stops being one big button, because a button can't sit inside a button. Only someone who may change the project sees a button (the row's `can_change`: the Run tick, or its rep; never a Viewer). Everyone else sees the card as today.
46. **A card's save goes the way a status update's does,** so HubSpot is still written through one path: the check, the 5-second hold with Undo, then the save.
    - **It sends that one field only,** the date or the next action. A status update's save sends the whole card today, the status words too. So the check and the save learn to name their fields (TBC how: an `only` list on both).
    - **It writes into the project's own status update,** so Key projects and Status updates never disagree.
    - **Where it lands follows the field map,** as today. Contract by is HubSpot's close date. Strategy by and the next action stay in Contour HQ until their HubSpot fields are mapped (PLAN-V38's S2). The message says where: "Saved in Contour HQ." or "Saved to HubSpot."
    - **After the save the list reads again.** The row may move to next quarter, the totals follow, and the card shows its next reason or leaves.
    - **A save that can't be written** says why in plain words, as a status update's does, and changes nothing.

    This changes PLAN-V38's "Key projects is read-only" for these two fields only. The page's last line follows: "To change a row, use a card's button, save your update in Status updates, or change the deal in HubSpot." (TBC at the look).

**The Excel file**

47. **The export is a real Excel file,** `key-projects-2026-12-21.xlsx`, because a CSV can't hold colours, widths or bold. `openpyxl` is in the backend already, so there's no new package. It has two sheets:
    - **"Key projects",** to read and to print. The top has the title "Contour Key Project Strategy Meetings", the next meeting's day, when the HubSpot copy was made, who exported it, and "Has client names: keep it inside Contour". Then come four totals: this quarter (BD and CR), Business development, Client relations, and how many projects to talk about first. Then each group sits under a Navy band, and each section under a tinted heading with its count and total, its rows and a Total row. A section with no projects says "No projects here yet."
    - **"Data",** one plain table: the 14 columns of today's CSV, a header row and one row a project, with no totals. It's for filters and pivot tables.

    The first sheet has 13 columns: the 14 less Section, which the headings show. The columns are TBC at Al-khair's look, as PLAN-V38 left them (A10).
48. **Its cells are real values, and it prints well.**
    - **Money is a number** in whole dollars, shown like 4,930,000. **A day is a date,** shown like 9 Dec 2026. So sums, sorting and filters work.
    - **A Total is a number written by code,** the same sum the page shows. It isn't a formula, so the file can't disagree with the page (TBC).
    - **Flags are words, not colour alone:** "Talk first" under the company, "Date passed" under a passed date and "Late" under a late action's day, in Terracotta. They still read in a black-and-white print.
    - **The header row stays in view** when you scroll, and repeats on each printed page. It prints on A4, on its side, one page wide. Long text wraps, and each column has a set width.
    - **The colours are DESIGN.md's:** Navy bands, a Stone header row and the sections' three marks.
49. **The safety rules stay, and the CSV goes.**
    - A text cell that starts with `=`, `+`, `-` or `@` is written as text on both sheets, never as a formula (PLAN-V35's rule).
    - Only a person with a tick can make the file. It's never cached and never emailed.
    - The route keeps its address and answers with the Excel file. Only the Export button reads it (checked on 21 Dec), so no second format is kept.

## Screen sizes

- **The deal page:** 1440 by 900, 1280 by 800, 390 by 844, 375 by 667 and 360 by 740 (`scripts/deal-page.js`). Nothing scrolls sideways.
- **The Deals list:** the table from 960px of box (1,088px in the Everyone view) and the card below, as today, with the scores in both.
- **The company page:** the same five sizes, and 1920 by 1080 (the content stops at 1440px), in a new `scripts/company-page.js`. The dialog at 768px.
- **Key projects, its panel and Actions (Part 6):** 1440 by 900, 1280 by 800, 768 by 1024, 390 by 844 and 360 by 740. The header's buttons wrap, the panel's four tabs stay on one row, a card's form fits its card, and nothing scrolls sideways. Touch targets are 44px.

## Words on screen

- **Scores:** "Admin 70 · Fair", "Engagement 30 · Weak". Bands: Strong, Fair, Weak.
- **The verdict:** "Based on 8 calls, 2 meetings, HubSpot and a research report from 3 Dec." "Not enough to judge: no calls, meetings or research in 90 days." "From the deal's checks". The verdict carries the AI-made mark, as the review does.
- **The gaps:** "HubSpot needs 4 fixes: …", "HubSpot is up to date.", and the groups "Missing", "Not updated for a while" and "Doesn't match". Rows like "Empty. Needed at this stage." and "Last changed 12 Oct, 70 days ago."
- **Buttons:** "Send to Priya", "Show", "Fill in HubSpot", "Open in HubSpot". The part "Ask Priya".
- **The company page:** "Activity", "Show all", "Not on record yet: …".
- **Speed:** "From 3 Dec · Updating…", "Nothing new since the review on 3 Dec." and "Review anyway".
- **Key projects (Part 6):**
  - **Buttons:** "Add to Key projects", "Export to Excel", "Take it off the list", "Undo", "Previous project", "Next project" and "Show these on Actions".
  - **The panel:** the tabs "Status", "Actions", "Meetings" and "Win plan", and "2 of 14".
  - **The cards:** "Set a new date", "Prep a call", "Open the action", "Add a next action", "Save" and "Cancel".
  - **Messages:** "Northwind is on Key projects.", "Northwind is off the list." (as today) and "Northwind: Strategy by is now 15 Jan 2027. Saved in Contour HQ."
  - **Actions:** "Search actions, projects or people", "Showing 3 of 24 actions." and "Show all".

## What it costs

- **To build:** time only. Every test uses fakes (AI and HubSpot). No paid call runs in the cloud.
- **To run** (estimates):
  - The scores, the gaps and the checks: no AI.
  - Field ages: free HubSpot reads, a few batch reads a day for the changed deals.
  - The review on Claude Opus 5.5 at high: about US$0.04 to US$0.10 a review (not confirmed). Opus 5.5 costs twice Sonnet 5.5 a token: US$4 and US$20 a million tokens in and out, against US$2 and US$10. A review is reused for 7 days, so the bill follows the number of deals, not the views. Each US$5 day cap covers about 50 to 125 reviews.
  - Fast mode, if it's switched on: twice a review's price, only on a review someone waits for, so about US$0.08 to US$0.20 each (estimate).
  - The look-ahead and the reviews made again after a change spend inside the two US$5 day caps. The fingerprint and the cache save money: an unchanged deal costs nothing, and the cached start costs 5% of its price.
  - Part 6: no AI and nothing paid. A card's new Contract by is a HubSpot write, which is free.
- **At the laptop (M1, on Al-khair's word):** the AI check on the deal review, with the fast mode setup, about US$2 to US$6 (estimate). Write the real costs and times here.

## Who builds it

One session builds every step in order, on Claude Fable 5.2. It hands each step to the right agent, and keeps the plan, the ticks and the commits itself.

| Work | Agent | Skills |
|---|---|---|
| Backend: field ages, the migration, the scores, the checks, the review's form and speed, the routes and the contract | `backend-agent` | `api-change`, `db-migration` |
| Screens: the deal page, the review as it arrives, the Deals list and the company page | `frontend-agent` | `ui-build`, `design-review`, `speed-check` |
| Each part's check | `review-agent`, with `simulator-agent` for the screens | `flow-trace`, `security-check`, `user-sim` |

Part 6 uses the same agents: `backend-agent` for the two reads, the Actions search, the save of one field and the Excel file; `frontend-agent` for the screens; and `review-agent` with `simulator-agent` for its check.

## How to work this plan (in a cloud session)

Same as PLAN-V38's "How to work this plan", with `plan-v40` for `plan-v38`:
- **Start on `plan-v40`, not `master`.** At claude.ai/code, pick the branch `plan-v40` and Claude Fable 5.2, then say `implement v40`.
- **Never push `master`.** A push to `master` deploys the live site.
- **No keys in the cloud.** Use the fakes. Anything that needs real data, money or HubSpot is "at the laptop".
- **Three lanes may run at once,** each in its own worktree and branch, joined into `plan-v40` as merge commits:
  - D (`plan-v40-d`): Parts 1, 2, 3 and 5, in order.
  - C (`plan-v40-c`): Part 4. It touches no deal file.
  - K (`plan-v40-k`): Part 6. It touches only the Strategy meeting's files (`apps/strategy_meeting/` and F `apps/strategy-meeting/`).
- **Files more than one lane touches,** joined one at a time and fixed by hand: `engine/DESIGN.md`. The generated files are made again after each join: `uv run engine openapi`, then `npm run types`.
- **Built cleanly:**
  - The scores and the checks are pure functions, each tested with a table of cases.
  - HubSpot is written through one path only: preview, confirm, apply.
  - Every part on screen comes from the app's own kit.
  - No step ends with a lint error, a type error, a failing test or a "to do" left in the code.
- **Nothing that works today may break:** Today, the Assistant, call prep, the company dialog, the meeting screen and the minutes' send. The full fast suites pass after every join.
- **Tick each step when it's done,** with its commits, and push `plan-v40`. Save to the AI Brain when usage runs low.

## Before the build starts

- [x] **S0. The branch and the computer** (the cloud session).
  - `plan-v40` is on GitHub with this plan: `git fetch origin`, `git switch plan-v40`, `git pull`.
  - Set up the computer, as in PLAN-V29. Run the baseline and write the counts in the Log.
  - Check that the newest migration is still `0054_v38_strategy_meeting`. If not, shift this plan's number.
  - **Done when:** the fast backend tests and the website tests pass, and the Log has the baseline.
  - **Done on 21 Dec 2026.** The baseline is in the Log. The newest migration is still `0054_v38_strategy_meeting`.
- [ ] **S1. At the laptop (Al-khair, any time).** The build doesn't wait for these. Going live (M2 and M3) does.
  - First, PLAN-V38's open laptop steps (its M1's laptop half and M2's checks), so a problem traces back to one plan.
  - **The data count** (free, read only). Start Docker and the dev database (`docker compose up -d` in `engine/`). Then count, for the active deals: a lease date, an office size, connected calls and held meetings in 90 days, the call outcome labels, the meeting outcomes, and closed won and lost deals. Numbers only, no names. They show which checks will fire, and set the limits.
  - **One field history read** (free, read only): one deal's `propertiesWithHistory` with the live key. It confirms the key can read field history, and the batch limit.
  - **The live review settings:** `deal_review_enabled`, the morning job (Admin → Schedules), `model_deal_review` and `effort_deal_review`.
  - **Today's review times** (free, read only): the deal reviews' typical time and slowest 1 in 10, from the search log, and whether a second review in a row read the cache.
  - **Anthropic's live pages:** fast mode (its price, its rate limit, and whether it shares the cache with normal speed) and prompt caching (its prices, and the smallest start it caches on Claude Opus 5.5).
  - **The canvas copy's names** (free, read only): count the company names in `design/prototypes/key-projects/` against the HubSpot copy, as PLAN-V38's prototype was checked. Change any that match a real company.
  - **Done when:** the Log has each answer, or says what's still open.
- [ ] **S2. Levi (any time).** Nothing waits on him: each answer becomes a setting or a line in `scores.yaml`. See "Waiting on", L1 to L5.

## Part 1: Field ages and the scores

- [x] **T1-1. Field ages.** (`core/hubspot/client.py`: a batch read with field history; `core/hubspot/sync.py`; `core/hubspot/models.py`; the migration `0055_v40_deal_field_ages`; `engine/schema/SCHEMA-0055.md`; the tests' table lists.) Choice 5.
  - Use the `db-migration` skill.
  - **Done when:** the migration goes up, down and up; there is one head; and tests with a fake HubSpot show a changed deal gets its dates, an unchanged one isn't read again, and a failed history read keeps the old dates and doesn't stop the sync.
  - Done on 21 Dec 2026 (`0292544b`). The history read is tried on the fake HubSpot only: the real one waits for S1.
- [x] **T1-2. The scores.** (New `apps/companies/deals/scores.py` and `scores.yaml`, checked when the backend starts, like `rules.yaml`.) Choices 1 to 4.
  - **Done when:** tests cover each stage's checklist, an item that can't be judged, each engagement band, the 75 and 50 edges, and a `scores.yaml` with a mistake that stops the backend starting.
  - Done on 21 Dec 2026 (`47d3f5ad`).
- [x] **T1-3. The engagement facts and the three checks.** (`checks.py`, `rules.yaml`, `service.py`.) Choices 6 and 7.
  - **Done when:** tests show each new check flags and clears, sits last, and never counts toward the rating; the list loads its engagement facts in two queries, not one a deal; and Today's and the Assistant's tests still pass.
  - Done on 21 Dec 2026 (`fecc240d`).
- [x] **T1-4. The API.** (`apps/companies/deals/schemas.py`, `api_deals.py`, `service.py`, the contract.) Choices 4 and 19.
  - A deal gets `scores` (each with its value, band and lost points) and `stale` (each field with its last change and its limit). Each list row gets both scores. The list takes `sort=admin` and `sort=engagement`, lowest first.
  - Use the `api-change` skill. Then `uv run engine openapi` and `npm run types`.
  - **Done when:** the contract tests pass; a Viewer sees the same scores; and with sign-in off, the list works as today.
  - Done on 21 Dec 2026 (`f9b79491`).
- [x] **T1-5. The check of Part 1.** The `review-agent` runs `flow-trace` and `security-check` on Part 1.
  - **Done when:** the findings are fixed or in the Log.
  - Done on 21 Dec 2026. Eight findings are fixed (`ec8648aa` to `8174b56c`) and three are in the Log.

## Part 2: The verdict

- [x] **T2-1. The review's new form.** (`review.py`, `review.md`, `schemas.py`.) Choices 8 to 12.
  - New fields: `verdict`, `reasons`, `doesnt_match` and `ask_owner`. The scores' lost points, the stale fields and the new checks go in as F facts of the kind `checks`. "Based on…" is made by code. The thin data rule. The prompt's version changes.
  - **Done when:** tests with the fake AI show each new field kept or dropped by the rules; a review saved before this plan still reads; the morning job writes the new form; and each review's cost is in the search log.
  - Done on 21 Dec 2026 (`24e20aeb`, and `7c1076b1` for the fake backend's deals).
- [x] **T2-2. Never blank.** (`review.py`; F `apps/deals/quick-review.ts`.) Choice 13.
  - **Done when:** tests show the checks' version before a review, an old review's Where it stands, and a thin deal's "Not enough to judge".
  - The backend half is done (21 Dec 2026, `38923677`). The website half is being built with Part 3.
  - The website half is done too (21 Dec 2026, lane D, `72ad7aef`). Built, waiting for a look.
- [x] **T2-3. Send to {owner}.** (The task route, with a body made by code from the gaps.) Choice 18.
  - **Done when:** tests show the preview lists every gap; the task goes to the deal's owner; a double press adds one task; Copy shows while writing is off; and a Viewer can't send.
  - Done on 21 Dec 2026 (`6ea7095a`, `9a3b9d0a`), on the fake HubSpot. The first real task waits for M3.
- [x] **T2-4. The AI check's new setup.** (`core/ai_check.py`, `apps/companies/ai_check.py`.) Choice 14.
  - "Claude Opus 5.5, high", and a way to run the deal review alone.
  - **Done when:** the free part lists the requests and the most they could cost, with the new setup.
  - Done on 21 Dec 2026 (`a46e1273`). The free part only: the paid part was never run.
- [x] **T2-5. The check of Part 2.** The `review-agent` runs `security-check` on the prompt and `flow-trace` on Send to {owner}.
  - A call note or a news page may hide words like "mark this deal won" (this is called prompt injection). They must be read as data.
  - **Done when:** the findings are fixed or in the Log.
  - Done (21 Dec 2026): one must-fix and nine smaller points, all fixed but one half (finding 10's value check, moved to a later plan). Lane D3 (5 commits from `c422215a`) and lane D2 (`4ef173ef`, `102826b1`, `af4f4120`, `49c12786`, `da3be7a1`). Two questions are in the Log.

## Part 3: The deal page and the Deals list

- [x] **T3-1. The verdict block.** (F `apps/deals/review.tsx`, `this-week.tsx`, `deal-page.tsx`, `rating.tsx`, a new `scores.tsx`.) Choices 15 and 16.
  - **Done when:** tests show the word and both scores, the lost points by click and by keyboard, "Based on…", the AI-made mark, the checks' version before a review, and an old review; and `scripts/deal-page.js` passes its height (or the Log says by how much). Built, waiting for a look.
  - Done (21 Dec 2026, lane D, `de3b9912`). Built, waiting for a look.
- [x] **T3-2. The gaps.** (F `apps/deals/missing.tsx` becomes `gaps.tsx`; `fills.tsx`, `task-dialog.tsx`.) Choices 17 and 18.
  - **Done when:** tests show the one line, the three groups, each row's button, Fill in HubSpot as today, Send to {owner} with its hold and Undo, Show by keyboard, and "HubSpot is up to date." Built, waiting for a look.
  - Done (21 Dec 2026, lane D, `25c8b767`, `b1c76a04`). Built, waiting for a look.
- [x] **T3-3. Ask {owner}.** (F `apps/deals/steps.tsx`.) Choice 12.
  - **Done when:** tests show it on someone else's deal and not on your own, each question with its source line. Built, waiting for a look.
  - Done (21 Dec 2026, lane D, `3d9870d8`). Built, waiting for a look.
- [x] **T3-4. The Deals list.** (F `apps/deals/row.tsx`, `list.tsx`, `params.ts`.) Choice 19.
  - **Done when:** tests show both scores in the table and the card; the two orders in the URL and the menu; J and K following the order; and nothing scrolls sideways at 390px. Built, waiting for a look.
  - Done (21 Dec 2026, lane D, `efc2fc45`; the script `b1c76a04`, DESIGN.md `160e201a`). Built, waiting for a look.
- [ ] **T3-5. The check of Part 3.** `user-sim` as a rep on their own deal, as Levi on a rep's deal and as a Viewer, at 1440, 1280 and 390px; and `design-review`.
  - **Done when:** the findings are fixed or in the Log.
  - **Cut** (21 Dec, Al-khair's ask for a faster, simpler build): no `user-sim` or `design-review` round. The builder's tests and `scripts/deal-page.js` stand in for it, and each screen stays "waiting for a look".

## Part 4: The company page (Fable may improve the layout)

- [x] **T4-1. Two columns by the box.** (F `apps/companies/company-view.tsx`, `company-page.tsx`, `styles/index.css`.) Choices 20 and 25.
  - **Done when:** the full page shows two columns from about 1024px of box, up to 1440px; the dialog keeps one column; and nothing scrolls sideways. Built, waiting for a look.
  - Done on 21 Dec 2026 (`c1d64304`). Two columns start at 896px of box, not 1024 (see the Log). Built, waiting for a look.
- [x] **T4-2. Activity, the empty line and each fact once.** (F `company-view.tsx`.) Choices 21 to 23.
  - **Done when:** tests show meetings and calls in one list, newest first, with "Show all"; one line for the empty parts; one staff count; and the last call note once. Built, waiting for a look.
  - Done on 21 Dec 2026 (`ed45d397`). Built, waiting for a look.
- [x] **T4-3. A phone.** (F `company-view.tsx`, `company-page.tsx`.) Choice 24.
  - **Done when:** at 390, 375 and 360px the order is the boxes, People, Activity, Deals, then the folded facts; the fixed bar stays; and targets are 44px on touch. Built, waiting for a look.
  - Done on 21 Dec 2026 (`5ab88919`). Built, waiting for a look.
- [x] **T4-4. The check script and DESIGN.md.** (A new `scripts/company-page.js`; `engine/DESIGN.md`.)
  - **Done when:** at 1440 by 900, the people, the latest activity and the facts show without scrolling, for a company like the screenshots' (3 people, 2 meetings and 1 call); the script passes at every size in "Screen sizes"; and DESIGN.md says how the page is laid out, with any change Fable made.
  - Done on 21 Dec 2026 (`af4101bf`). `node scripts/company-page.js`: 226 checks passed. At 1440 by 900 the page is 922px tall (it was 1,898px).
- [x] **T4-5. The check of Part 4.** `user-sim` at each size and by keyboard alone, `design-review`, and `speed-check`.
  - **Done when:** the findings are fixed or in the Log.
  - Done (21 Dec 2026, lane C, 26 commits from `ad946a10` to `4f593a78`): the review's and the walk-through's 12 fixes, each with a test that fails without it. Three are left as they are (Log). Joined into `plan-v40` (`ce203801`).

## Part 5: A fast review

- [x] **T5-1. The fingerprint, and a review made again when the deal changes.** (`apps/companies/deals/review.py`, `ahead.py`, and the places Contour HQ changes a deal, like a logged call and Fill in HubSpot.) Choices 28 and 29.
  - The fingerprint goes in the review's `facts`, so no new column is needed.
  - **Done when:** tests show the same facts give the same fingerprint, and a changed call, field, flag or band gives a new one; Review again on an unchanged deal answers at once and sends nothing; a logged call starts one background review, within the cap; and the morning job skips an unchanged deal whose review is under 7 days old.
  - Done (21 Dec 2026, lane D2, `61ec4b92`, `b56095f0`).
- [x] **T5-2. Made ahead, 3 at a time, and one deal ahead.** (`ahead.py`, `api_deals.py`, `core/config.py`; F `apps/deals/use-review.ts`, `deal-page.tsx`.) Choices 27 and 31.
  - **Done when:** tests show the morning job runs 3 at once when the lane allows; and the look-ahead starts one review for the next deal after 2 seconds, and none for J and K pressed quickly, past the cap, for a Viewer, or with the setting at 0.
  - **Cut** (21 Dec, Al-khair's ask for a faster, simpler build): the morning job's 3 at a time is built. The look-ahead (choice 31) moves to a later plan.
  - Done in the cut scope (21 Dec 2026, lane D2, `187aefd6`). The morning job runs 3 at once once the Jobs lane is 3: it's 1 today, and M3 changes it on Al-khair's word.
- [ ] **T5-3. The verdict first, as it arrives.** (`core/claude/client.py`, `review.py`, `review.md`.) Choices 32 and 33.
  - **Done when:** tests with a fake stream show each part saved in order once it's complete and checked; a part that fails the source check is never saved; a cut-off keeps the parts already checked and retries as today; and the prompt's version changes.
  - **Moved to a later plan** (21 Dec, Al-khair's ask for a faster, simpler build).
- [x] **T5-4. The last review stays on screen.** (F `apps/deals/review.tsx`, `use-review.ts`.) Choice 30.
  - **Done when:** tests show "From 3 Dec · Updating…" over the last review, the new parts arriving one by one, the swap in place with no jump, and the checks' version for a deal with no review. Built, waiting for a look.
  - **Cut** (21 Dec, Al-khair's ask for a faster, simpler build): a deal shows its last ready review while a new one is made, with no wait and no blank. "Updating…", the parts one by one and the swap in place move to a later plan.
  - Done in the cut scope (21 Dec 2026, lane D2, `b56095f0`), in the backend: opening a deal shows its last ready review while a new one is made. The page shows what it gets.
- [ ] **T5-5. The cache, the effort, fast mode and the times.** (`core/claude/client.py`, `core/config.py`, `core/ai_check.py`, the search log, Admin → AI tasks.) Choices 34 to 37.
  - Fast mode is a setting for the deal review, off by default, and sent only on a review someone waits for. The AI check gets one more setup, "Claude Opus 5.5, high, fast", and reports the time to the verdict too.
  - The `claude-api` skill's `latency-optimize` can read the review's code and Anthropic's live pages for anything newer than this plan. That's free. Its timed runs wait for M1.
  - **Done when:** tests show the fixed part comes first and is marked for the cache; fast mode goes only with a review someone waits for, and a "too many requests" answer falls back to normal speed; and the search log keeps the time to the verdict, the time to finish and the speed.
  - **Moved to a later plan** (21 Dec, Al-khair's ask for a faster, simpler build).
- [ ] **T5-6. The check of Part 5.** The `review-agent` runs `flow-trace` on the look-ahead and on a review made again after a change, and `security-check` on the cost guards. `user-sim` presses J through "Lowest admin first" at 1280px.
  - **Done when:** the findings are fixed or in the Log.
  - **Cut** (21 Dec, Al-khair's ask for a faster, simpler build): no separate check. The builder's tests, and every test once before the merge, stand in for it.

## Part 6: Key projects, quicker to work

The canvas copy in `design/prototypes/key-projects/` is the reference for each screen. Its README says where it's only a sketch.

- [x] **T6-1. The buttons at the top.** (F `apps/strategy-meeting/projects/list.tsx`, `header.tsx`, `export.tsx`, `set-up.tsx`, `words.ts`, `pop-up-words.ts`.) Choices 38 and 40.
  - **Done when:** tests show "Add to Key projects" beside the search for the Run tick only, and gone from the foot; "Export to Excel" in the header for either tick; "Up to date…" under the subtitle; an add's message with Undo, which takes that deal off; and nothing scrolling sideways at 390 and 360px. Built, waiting for a look.
  - Done on 21 Dec 2026 (`e5c64eeb`). Built, waiting for a look.
- [x] **T6-2. One project's actions and meetings.** (`apps/strategy_meeting/api_projects.py`, `project_texts.py`, `action_store.py`, `note_store.py`, `agreed_store.py`, `schemas.py`, the contract.) Choice 41.
  - The panel's read gains the two lists (TBC: two routes of their own, if that keeps the panel's first read quick). No new table, so no migration.
  - Use the `api-change` skill. Then `uv run engine openapi` and `npm run types`.
  - **Done when:** tests show a project's actions from every meeting, the open ones first; its meetings newest first, each with its notes, actions and changes; nothing from another project; a project that's off the list still reading its past; the same access as the panel today; and no AI or HubSpot request.
  - Done on 21 Dec 2026 (`41a07e6c`, `52e98066`). Two routes of their own, and two counts on the panel (see the Log).
- [x] **T6-3. The panel.** (F `projects/panel.tsx`, `edit.tsx`, `panel-words.ts`, and new files for the two tabs.) Choices 39, 41 and 42.
  - **Done when:** tests show "Take it off the list" beside Edit for the Run tick, with Undo, and gone from Edit; the four tabs with their counts, by click and by keyboard; a tick on the Actions tab working as on the Actions page; Previous and Next following the list's order and its filters, each off at its end; and each tab's empty, loading and failed state. Built, waiting for a look.
  - Done on 21 Dec 2026 (`97649408`). "Take it off the list" is for the Run tick only (see the Log). Built, waiting for a look.
- [x] **T6-4. Actions' search, and names that open the panel.** (`api_actions.py`, `actions.py`, the contract; F `actions/index.tsx`, `params.ts`, `row.tsx`, `updates/`, `minutes/`.) Choices 43 and 44.
  - **Done when:** tests show the search finding an action by its words, its project, its company and its owner, past the first 100 rows; the line that says what it hides, with "Show all"; `?q=` kept by Back and a reload; and a project's name on Actions, Status updates and Minutes opening the panel by click and by keyboard, with the focus back on the name when it closes. Built, waiting for a look.
  - Done on 21 Dec 2026 (`1cfed8f9`, `e08a5e46`). Built, waiting for a look.
- [x] **T6-5. The cards' buttons.** (`apps/strategy_meeting/updates.py`, `api_updates.py`, `project_list.py`, `schemas.py`, the contract; F `projects/talk-first.tsx`, a new file for the card's form, `updates/use-save.ts`.) Choices 45 and 46.
  - **Done when:** tests show:
    - each reason's button, and none for a date that moved twice or a card put first by hand;
    - no button for a Viewer, or on someone else's project without the Run tick, and the server refusing the same;
    - "Set a new date" and "Add a next action" saving that one field only, through the check, the hold with Undo and the save, with the status words untouched;
    - the message saying where it was saved, then the row, the totals and the card following, and a refused save in plain words;
    - "Prep a call" opening the company's call prep, and "Open the action" opening Actions on that project.

    Built, waiting for a look.
  - Done on 21 Dec 2026 (`82d39785`, `d95a29d2`). The first real save waits for M3. Built, waiting for a look.
- [x] **T6-6. The Excel file.** (`apps/strategy_meeting/export.py`, `api_projects.py`, `core/csv_safe.py` or a new file beside it for the text rule, the contract; F `projects/export.tsx`, `words.ts`.) Choices 47 to 49.
  - **Done when:** tests open the file with `openpyxl` and show:
    - two sheets, with each section's rows and a Total equal to the page's sum;
    - money as numbers and days as dates;
    - the frozen header, and A4 on its side, one page wide;
    - "Talk first", "Date passed" and "Late" in words;
    - a cell that starts with `=`, `+`, `-` or `@` kept as text on both sheets, 403 without a tick, and no caching.

    A look at the real file in Excel waits for the laptop (M1). Built, waiting for a look.
  - Done on 21 Dec 2026 (`289c4d48`, `6aebba53`). Built, waiting for a look.
- [x] **T6-7. The check of Part 6, and DESIGN.md.** `user-sim` as the chair (the Run tick), as a rep and as a Viewer, at 1440, 1280 and 390px, and by keyboard alone. `flow-trace` on a card's save and on "Take it off the list" with Undo. `security-check` on the Excel file. `design-review`. DESIGN.md's Key projects lines say where each button is, the panel's four tabs, the cards' buttons and the file.
  - **Done when:** the findings are fixed or in the Log.
  - The review ran (Log), and its fixes are being made. The `user-sim` and `design-review` rounds are cut (21 Dec, Al-khair's ask for a faster, simpler build): every test runs once before the merge, and each screen stays "waiting for a look".
  - Done in the cut scope (21 Dec 2026): the review's fixes in the backend (lane K2, `54f608b4`, `55ae1c10`, `8d8d5fa5`, `29a3b3c5`) and the website (lane K3, `7a593bdd`, `2259cf13`, `c0a18fdf`, `aa83b322`). DESIGN.md's Key projects lines are updated. Built, waiting for a look.

## Merge, checks and going live

- [ ] **M1. Merge** (`merge v40`, at the laptop).
  - Run `npm ci` in `engine/frontend`, then the checks the cloud can't run: the full suite with the memory model, and `npm run build`.
  - The migration on the laptop's database: up, down and up again.
  - Open Part 6's Excel file in Excel, from the fakes' list (free): the widths, the wrap, the frozen header, both sheets and the print preview.
  - On Al-khair's word (about US$2 to US$6, estimate): `engine ai-check` on the deal review, with Claude Sonnet 5.5 at medium, and Claude Opus 5.5 at medium, at high, and at high in fast mode. It's one run, with the setups mixed in time, so a slow hour doesn't favour one. For each setup it reports the grade, the time to the verdict and to finish (typical and slowest), the cut-offs and the cost. Al-khair grades the answers blind, then `--score`. Write the costs and times in "What it costs".
  - In the main folder, first clear the uncommitted copies of `plan/PLAN-V40.md` and the root `AGENTS.md` (left there on 21 Dec, the same text as `plan-v40`'s), or the fast-forward stops.
  - Run the `merge-check` skill. Then `master` moves to `plan-v40`. **No push.**
- [ ] **M2. Deploy** (`deploy v40`).
  - Push `master`, which deploys. Check the deploy is active, `0055_v40_deal_field_ages` ran, and the Deals list, a deal's page and a company's page open. Key projects shows its buttons at the top, and Export downloads an Excel file.
  - Then one full copy, to fill every deal's field ages: Admin → HubSpot → Full copy, about 10 minutes.
  - **Before a rollback:** `0055` only adds a column, and `0056_v40_card_history` only lets two more field names into the Key projects history, so both can stay. The code before this plan ignores them.
  - The migration takes a short full lock on `core.hubspot_deals`: don't deploy during the 6:00 am sync.
- [ ] **M3. Switch on, and look** (at the laptop, each on Al-khair's word).
  - The deal review on Claude Opus 5.5 at high (Admin → AI tasks), if M1's grades say so.
  - Deal reviews and the morning job on, if they aren't (S1 says).
  - The Jobs lane to 3. Fast mode for a review someone waits for, if M1's numbers say so.
  - The first real Send to {owner}: on a test deal, to Al-khair, checked in HubSpot.
  - The first real card save: a new Contract by on a test deal, from a "Talk about these first" card, checked in HubSpot.
  - Al-khair looks at each screen marked "waiting for a look". Then Levi tries a few real deals.
- [ ] **M4. The docs.**
  - DESIGN.md: the verdict row, the scores, the gaps, the Deals list's scores and the company page. T6-7 wrote Key projects' lines: check they still hold.
  - `engine/AGENTS.md`: the map, the scores, field ages, the new checks, the review's form and the Excel export.
  - The root `AGENTS.md`, and the AI Brain (mark the two idea notes built).

## Waiting on

The build doesn't wait for these. Each step uses the answer that's there when it starts, or the plan's choice.

**Al-khair (A)**
- A1. The data count (S1).
- A2. The field history read (S1).
- A3. The live review settings (S1).
- A4. The words on screen, at the look. Planned: as in "Words on screen".
- A5. The model and effort, after M1's grades and times. Planned: Claude Opus 5.5 at high, or at medium if it grades as well (choice 35).
- A6. When Send to {owner}'s task is due. Planned: in 2 working days.
- A7. Fast mode, after M1's times. Planned: on, only for a review someone waits for, if it clearly cuts that wait.
- A8. The Jobs lane at 3, and the look-ahead at one deal. Planned: both, at M3.
- A9. The look at Part 6's screens, beside the canvas.
- A10. The Excel file's columns. Planned: 13 on the first sheet (the 14 less Section) and the 14 on "Data".
- A11. Whether a rep sees "Take it off the list" on their own project in the panel. Planned: no, as today.
- A12. The project switcher. Planned: none. Say so if it's still wanted after a try of the panel.

**Levi (L)**
- L1. Who the check is for: Levi checking reps, or reps checking their own. Planned: both. Levi uses "Lowest admin first", and every rep sees the scores on their own deals.
- L2. The limits, points and bands. Planned: this plan's drafts, in `scores.yaml`.
- L3. What he asks first when he checks in on a deal. It shapes "Ask {owner}".
- L4. Whether reps see each other's scores. Planned: yes, because anyone with the Deals tick sees everyone's deals today (PLAN-V29's L10).
- L5. For later: Contour's fit-out cost per m², and how many months before a lease ends a project must be signed.
- L6. Whether the meeting prints the Key projects list or reads it on screen. It sets the Excel file's page and its columns. Planned: A4, on its side.
- L7. Whether the chair should change a rep's date from a card. Planned: yes, because the Run tick may change any status update today.

## Risks

- **A wrong verdict.** The word comes from code. Each reason cites a fact, a line with none is dropped, and thin data says so.
- **Scores that feel like a ranking of people.** There's no table of reps in this plan. Levi decides about Reporting later.
- **Engagement that misses work.** Emails aren't read. A call logged with another outcome word, or a meeting left "Scheduled", can count wrongly. S1's count shows the labels first.
- **Field history reads.** Only changed deals are read, in batches. A failed read keeps the old dates. S1's read checks the limit.
- **Cost on Opus.** Each US$5 day cap holds. A review is reused for 7 days. The switch waits for M1's grades.
- **Words that steer the AI** (prompt injection) in a call note or a news page. They're read as data, and `security-check` checks the prompt.
- **Reviews nobody reads.** The look-ahead and the reviews made again after a change spend money on deals that may not be opened. It's one deal ahead only, the fingerprint skips unchanged deals, and both day caps hold.
- **A part shown too early.** Only a complete part that passed the source check is saved and shown.
- **Fast mode's own limit.** On a "too many requests" answer, the review runs at normal speed.
- **The company page breaks the dialog.** The layout follows the box, not the screen, and the script checks the dialog at 768px.
- **A card's save sends more than it shows.** A status update's save sends the whole card today. A card's save names its one field, and a test shows the status words stay.
- **A date changed by the wrong person.** Only the project's rep or the Run tick sees a button, the server checks again, and the project's history says who changed what.
- **A formula hidden in a cell,** like a deal named `=HYPERLINK(…)`. Each text cell is written as text, and a test opens the file and checks.
- **A crowded header on a phone.** Four buttons share it. The check runs at 390 and 360px.
- **Part 6 moves things on screens that still wait for a look.** PLAN-V38's screens aren't signed off yet. One look covers both, beside the canvas.
- **A push deploys.** A push to `master` by mistake goes live.

## Not in this plan

- **The amount against the office size.** It needs Levi's cost per m² (L5).
- **A win percentage.** It isn't confirmed we have enough closed deals for an honest one.
- **Scores by rep in Reporting,** and the scores on the Strategy meeting's Key projects.
- **Emails in Engagement.** That needs a new HubSpot permission.
- **A close date that keeps slipping** ("moved 3 times"). Field history makes it possible, but it waits.
- **A one-line conclusion on the company page,** like the deal's verdict.
- **Changing the rating's rules.** The scores sit beside it. Replacing it is Levi's call, later.
- **Half-price batches for the morning job** (Anthropic's Message Batches). They cost less but can take longer, and nobody waits at 6:15 am. That's a cost choice for later, not a speed one.
- **A quick first verdict from a second, smaller request.** Only if M1 shows the wait is still too long.
- **A project switcher** on Status updates, Actions and Minutes (decision 11).
- **Four ideas from the same chat:** a "Send the agenda" email before the meeting, a closing note when a project leaves the list, saying an update by voice on Status updates, and a won deal going straight to Ops.
- **A change to Edit, the grid's seven columns, the meeting screen or the minutes.** They work as today.

## Log

- 21 Dec 2026, written at the laptop from the AI Brain's two idea notes of 21 Dec and the chat the same day.
  - **GitHub was checked first:** after a fast-forward pull of 2 commits, `master` and `origin/master` were both `d66e6109`.
  - **The code** was read the same day (see "What exists already"). `engine ai-check` already runs the blind side-by-side the chat asked for, so this plan adds one setup to it (choice 14) instead of a new check.
  - **The data count didn't run.** A read-only count was written, but the dev database runs in Docker on port 5433, and Docker was off. S1 runs it.
  - **Not committed.** This plan and its line in the root `AGENTS.md` are in the main folder on `master`, not committed. `plan-v40` doesn't exist yet. S0 needs it on GitHub.
- 21 Dec 2026, later the same day: Part 5 (a fast review) added, on Al-khair's ask.
  - **From the code:** the client already streams and caches the instructions; the morning job may write 3 reviews at once, but its lane is 1; a saved review's `facts` holds what it was made with, so the fingerprint needs no new column; and the HubSpot copy is refreshed once a day, at 6:00 am.
  - **From Anthropic's guides** (as cached in Claude Code on 3 Nov 2026): fast mode on Claude Opus 5.5, prompt caching's prices and its 512-token smallest start, and the rule that a speed change counts only when it's timed beside the old setup in the same run, with quality checked. S1 checks the live pages.
- 21 Dec 2026, on Al-khair's word to push: **renumbered from PLAN-V39 to PLAN-V40.** GitHub already had a `plan-v39`: PLAN-V39 is the demo site, built on 18 and 19 Dec and not joined into `master`, so `master`'s `AGENTS.md` didn't list it. Committed on a new `plan-v40`, made from `master` at `d66e6109`, in `../contour-v40`, and pushed. `master` isn't pushed.
- 21 Dec 2026, in a cloud session, on Al-khair's word to add the Key projects changes and push `plan-v40` back: **Part 6 added** (decisions 10 to 14, choices 38 to 49, T6-1 to T6-7).
  - **From the chat of 20 and 21 Dec:** three asks first (a way to delete an added project, Add at the top, and a project switcher), then cards that act, then Export at the top with a designed file. The switcher became the panel's tabs, Previous and Next, and names that open the panel (decision 11).
  - **The canvas** "Key projects: proposed changes" (version `1797795123-ed36`) is copied to `design/prototypes/key-projects/`, with every surname changed to "Sample". Its company names aren't checked against HubSpot's copy yet (S1).
  - **From the code** (on `plan-v40`, the same as `master`'s `d66e6109`):
    - A status update's save sends the whole card, so a card's save must name its field (choice 46). The move route can already save a strategy date, but one path for both dates is simpler to trust.
    - Actions reads 100 rows at a time, so its search is the server's (choice 44).
    - A project's row has no company id, so "Prep a call" needs one (choice 45).
    - Only the Export button reads the export route, so the CSV can go (choice 49).
  - **Nothing is built.** Al-khair's word on 20 Dec was "dont modify yet". This entry changes the plan, its line in the root `AGENTS.md` and the canvas copy only.
  - **Pushed to `plan-v40`.** `master` isn't touched.
- 21 Dec 2026, `implement v40`, in a cloud session. Al-khair's words: "implement v40 and then after that push it to the github and then merge it cleanly to the main branch". So after the build, `plan-v40` is joined into `master` and pushed in the cloud, as for PLAN-V31 to PLAN-V38. That push deploys.
  - **S0, the computer:** Python 3.12.13, PostgreSQL 16 with pgvector on port 5433 (no Docker in the cloud), and the website's packages.
  - **S0, the baseline,** on `plan-v40` at `e81ec112`:
    - Backend: Ruff and mypy clean (1,123 files). Fast tests: 6,907 passed, 45 skipped, 0 failed.
    - Website: lint and types clean. Tests: 440 files, 7,682 passed, 0 failed.
    - The database tests weren't run for the baseline. Here they fail only for the memory model and the companies file, as in PLAN-V35 and PLAN-V38.
  - **Three lanes** started the same hour, each in its own worktree: D (Part 1 first), C (Part 4) and K (Part 6, its backend first).
  - **Part 4 is built** (T4-1 to T4-4, lane C, `c1d64304` to `af4101bf`), not joined yet. The website's checks pass on the lane: lint, types, 442 test files (7,713 tests) and the build. T4-5 is next. What the build chose:
    - **Two columns start at 896px of box, not "about 1024px"** (**TBC**, Al-khair's look). At 1280px with the menu open the box is 976px, so 1024 would leave that laptop in one column. The split is 3 to 2.
    - **The page did scroll sideways** (choice 20's "To check"): a long link with no spaces in a call note made it 2,775px wide. Long words now break. Whether this was the 21 Dec screenshot's cut-off is not confirmed.
    - **The lists:** a booked meeting sits above Activity under "Coming up". Activity and People each show 5, then "Show all". Each list is one box of flat rows. Jobs too.
    - **The facts:** the right column reads About, Offices, Growth, the Lead Finder. The quiet line also names missing facts (like industry or website), so "Unknown" is gone. A phone folds the Lead Finder too.
    - **Not done:** the facts column doesn't stick while the left scrolls. A facts column taller than the screen would be cut off.
  - **Part 6's backend is built** (lane K, `41a07e6c` to `289c4d48`), not joined yet: T6-2, and the backend halves of T6-4, T6-5 and T6-6. Its website half started. Ruff and mypy are clean. Fast tests: 6,923 passed, 0 failed. No migration and no new package. What the build chose:
    - **T6-2:** two reads of their own, `GET /projects/{id}/actions` and `/meetings`, so the panel's first read stays quick. The panel gains two counts. A meeting under way is listed too.
    - **T6-4:** every word of the search must match, in the action's words, the project, the company or the owner's name.
    - **T6-5:** the `only` list names the strategy date, the contract date or the next action. It saves the rep's own value, never AI's fill. A card's save doesn't mark the whole update saved. A saved update opened in Edit and left unchanged now stays "saved" (it became a draft in PLAN-V38; **TBC**, a look).
    - **T6-6:** a project's flags sit in a short line under its row, so dates and money stay real values. The frozen part is rows 1 to 10. An empty section has no Total row. The text rule is a new `core/xlsx_safe.py`.
    - **Not confirmed:** the file opened in Excel itself (M1, the laptop). The tests read it back with `openpyxl` only.
  - **The lanes' lock changed.** `heavy.sh` made lanes wait 50 to 70 minutes for small jobs. From here it holds only a whole suite or a full build.
  - **Part 1 is built** (T1-1 to T1-4, lane D, `0292544b` to `f9b79491`), not joined yet. Ruff and mypy are clean. Fast tests: 6,998 passed, 0 failed. The database tests it ran: 1,504 passed, and 1 failed for the memory model (this computer's). One migration head, `0055_v40_deal_field_ages`. T1-5 and Part 2's backend started together. What the build chose:
    - **Field history** (**TBC**, S1): one batch read with `propertiesWithHistory`, 50 deals a request, for the next step, the overview, the amount and the close date. Only active deals are read: all of them in a full copy, only the changed ones otherwise. A failed batch ends the read with one warning, and the dates already read stay.
    - **The Admin score:** a date of today counts as booked ahead, and a close date of today hasn't passed. An empty field is missing, never also stale. Rounding is half up.
    - **The Engagement score** is "Not known yet" until our HubSpot copy holds a call or a meeting. A call counts when its outcome is "connected". A meeting counts when it has started and wasn't cancelled, a no-show or moved. Senior is by job title.
    - **The three checks:** `one_person` flags only when exactly one person was reached. `close_after_lease` uses the earliest lease end still ahead. On Today, a green deal whose only flag is an engagement one now shows its step.
    - **Words:** a lost point says "2 months" for 70 days, by the app's own rule. The plan's example says "70 days ago" (**TBC**, a look).
  - **T1-5, the review of Part 1** (the `review-agent`, on a copy at `f9b79491`): ready to join, nothing that must be fixed first. The builder of Part 2 fixes these on lane D:
    - **A history read that fails in a small sync was never tried again,** so a field's age stayed wrong for up to 7 days. The deals owed are now read at the next sync.
    - **Engagement was "known" once our copy had either a call or a meeting.** With calls copied and meetings not, every deal would flag "No meeting in 90 days". Calls and meetings are now judged each on their own.
    - **Fill in HubSpot didn't stamp the field's age,** so a gap a rep had just fixed would show as "not updated for a while".
    - **An answer with no history in it was saved as "never set".** It now counts as a failed read: the old dates stay, with a warning.
    - **Small:** Today's order counts only the flags that count, the two files' 90 days are checked against each other at start, and "Only one person" reads the same in both places.
  - **T1-5, kept as built** (each **TBC**):
    - **Today's count of deal steps grows.** A green deal whose only flag is an engagement one now shows a step, as this plan asks. A rep with 12 such deals sees up to 10 steps. The review's advice: count only deals with a flag that counts, and show green steps apart. Al-khair's look.
    - **"Senior" by job title has false hits** (PLAN-V29's rule, now worth 15 points). "HR Business Partner" and "Head of Reception" count as senior, and "EA - CEO" counts as the CEO. It is Levi's rule (S2).
    - **A call outcome a portal made itself never counts as "connected".** S1 counts the calls with no outcome name.
  - **Part 6's website is built** (lane K, `e5c64eeb` to `e35699e2`), not joined yet: T6-1, T6-3 and the website halves of T6-4, T6-5 and T6-6. DESIGN.md has its Key projects lines, and the two browser scripts pass (949 and 930 checks). The website's tests: 448 files, 7,786 passed. That run also ended with one stray error from another page's test, which passes alone (**TBC**, T6-7 looks). T6-7's two checks started. What the build chose (each **TBC**, a look):
    - **The top:** Export shows only when the list has a project. An add's Undo is on the message and on the pop-up's row.
    - **The panel:** "Take it off the list" is for the Run tick only (choice 39's open point). Its Undo adds the deal again, as the same row. The tab is in the address as `?panel=`. A count shows at 0 too. Meetings shows the newest 5, then "Show all".
    - **A card's save:** the 5 seconds with Undo is a message, not in the card, so it outlives the form and the panel. There is no Undo once it is saved. A refused save says why and opens the form again. "Prep a call" needs both Companies ticks and a company. "Open the action" opens Actions on Everyone, searched for that project.
    - **Its limits:** a browser tab closed inside the 5 seconds can leave the change on the rep's draft, unsaved. Undo doesn't bring back an unsaved change to the same field that was already on the draft.
    - **Actions:** the search box sits over the tabs, and each tab says how many it found. Previous and Next are on Key projects only.
  - **T6-7, the review of Part 6** (the `review-agent`, at `e35699e2`): ready to join, with no security problem. The Excel file has no formula, link or macro in it, and 200 projects take about 1 second. What it found, now being fixed on lane K:
    - **A card's change was written onto the project's update before the 5 seconds.** So a failed Undo, or a browser tab closed in the hold, left the date on the rep's draft, and the rep's next save would send it to HubSpot. And Undo cleared the field instead of putting back what the rep had. The fix: the check carries the new value and writes nothing. Only the save writes. This also ends both limits in the entry above.
    - **A next action added from a card stopped AI's draft** for that project the day before the meeting.
    - **Undo of "Take it off the list" added the deal again** instead of putting the same row back, so it failed for a deal that had closed.
    - **Three odd characters broke the Excel file,** so nobody could open it.
    - **Small:** "Open the action" searched by the company's name, so two projects of one company both showed. It now opens that project's own Actions tab. A next action added from a card now says who added it.
  - **The mock-up of a card's save** in this plan said the saved message has Undo. Choice 46 is the rule: Undo in the 5 seconds only. The mock-up now says so.
  - **Part 2's backend is built** (lane D, `24e20aeb` to `9a3b9d0a`), with T1-5's fixes, not joined yet. Ruff and mypy are clean. Fast tests: 7,056 passed, 0 failed. Database tests: 1,466 passed, and 3 failed for this computer (the memory model twice, the companies file once). No paid run and no real HubSpot. T2-5, Part 3's website and Part 5's backend started together. What the build chose:
    - **The verdict's word is the checks' rating, never AI's.** AI writes one sentence and up to 3 reasons, each with a source. A sentence with no source we hold, or one that names another rating, is dropped, and the block then says "From the deal's checks".
    - **"Not enough to judge"** means no connected call, no held meeting and no fresh research report in 90 days.
    - **Doesn't match** may name only the amount, the close date, the next step and Contour's own fields, and must cite a call or the report.
    - **Send to {owner}:** each field is listed once (Missing wins, then Doesn't match over Not updated). The task is due in 2 working days, with weekends skipped and public holidays counted (**TBC**). The button hides for a Viewer, an account marked "No HubSpot user", a deal with no owner, or no gaps.
    - **T1-5's fixes:** a deal whose history read failed is marked inside `field_changed_at`, so there is no new column. With no meetings in our copy, the Engagement score is out of 75, with a note.
  - **The AI check's "at most" is above this plan's estimate.** The free part says US$4.90 for 2 deals over five setups, so about US$24.50 for 10 deals (about US$9.75 for Opus 5.5 at high effort alone). The plan says about US$2 to US$6. It counts every request at its full answer limit, so the real cost will be lower (**TBC**, M1, on Al-khair's word).
  - **The build paused** when every agent hit a usage limit, and the computer restarted. Each lane's work was safe in its folder: lane C's fixes (21 commits) and one fix in lane K not yet committed. The rest restarted from their briefs.
  - **T2-5, the review of Part 2** (the `review-agent`, at `9a3b9d0a`): fix first. The verdict's word is code's on every path, every kept line cites a fact we hold, and the page's read calls no AI and no HubSpot. What it found, now being fixed on lane D:
    - **Must fix: Send to {owner} could send a task that differs from what the person checked.** A review that finished during the 5 seconds added an AI line with a web address, and an owner changed in that time got the task. The send now sends exactly what the check showed, or nothing, with "The list changed since you checked it. Check it again, then send."
    - **A HubSpot job title could pose as a fact line** in the review's request, with the same name as a real call. Each fact is now one line, between marks the data can't guess.
    - **The task could carry an AI web address, and research words** to an owner with no Research tick. In the task, a line backed by research now gets code's words, and web addresses are taken out.
    - **Rating words were checked in the verdict's sentence only.** "As good as won" and "Mark this deal won" got through in the reasons and the questions. The check now covers every AI line.
    - **"Not enough to judge" could say "no research"** when the review hadn't read the report. The words now say only what the review read.
    - **Small:** a key used for another deal, a sync that could undo a field's new age, a gap that outlived its fix, and a cap of 15 contacts in the request.
  - **T2-5, questions** (each **TBC**, Al-khair):
    - May research words go into a HubSpot task at all? As built, no: code's words go instead.
    - Should a second Send to {owner} for the same deal on the same day be refused, or warned about? As built, neither.
  - **A faster build, on Al-khair's word.** Told it needed about 9 more hours, he asked for it much faster and simpler, to save usage. So:
    - **No separate checks after each part.** T3-5 and T5-6 are cut. T4-5 and T6-7 end with the fixes their reviews found. The builders' own tests and scripts, and one run of every test before the merge, stand in for them. Each screen stays "waiting for a look".
    - **Part 5 keeps the basics:** T5-1 (the fingerprint, and a review made again after a change), the morning job's 3 at a time, and the last ready review shown while a new one is made.
    - **Moved to a later plan:** the look-ahead (T5-2's second half), the parts arriving one by one and "Updating…" (T5-3 and most of T5-4), and the cache, the effort, fast mode and the times (T5-5). Choices 31 to 37, and most of 30, wait with them.
  - **T2-5's fixes, first half** (lane D3, 5 commits from `c422215a`):
    - **Send to {owner} sends exactly what the check showed:** the deal, company, owner, subject, body and due day. If any changed, it answers "The list changed since you checked it. Check it again, then send." A send needs a check under the same key. A key used for another deal sends nothing. A send already under way carries on without the comparison.
    - **In the task, a line backed by research gets code's words.** A line backed by a call keeps its sentence, with each web address swapped for "[link left out]". HubSpot's own facts, like a meeting, count with calls. The page is unchanged.
    - **The sync skips a deal saved after it began,** so it can't undo a field's new age. A new test shows Contour HQ's own saves stamp a field's new age.
    - **A gap goes once HubSpot changed the field after the review,** to the exact time, not the day. Dropping a line whose value changed needs a fingerprint of each value: moved to a later plan.
    - **TBC:** whether HubSpot turns a bare domain, like northwind.com.au, into a link by itself.
  - **T4-5, the check of Part 4, done** (lane C). What changed:
    - **A long company name wraps** instead of running off the page. Focus comes back to the right button after call prep.
    - **"More" on a long text keeps the page still,** instead of jumping to the text's last lines.
    - **Activity says when it stops short.** The record now holds the last 20 past meetings, not 3, and the list stops before it would skip one. No AI request reads more than before: call prep still takes 5 calls.
    - **An open deal's name links to its deal page,** only with the `companies.deals` tick.
    - **Left as they are:** the quiet line always says "connections"; the last call note can sit behind "Show all"; and the browser's Back with the company dialog open leaves Companies.
    - **TBC:** People shows 50 at most, so "People (50)" may not be everyone. Folding a list again after Back. A failed research read still says nothing. Not seen in dark mode or on a real phone.
    - **Bundle:** a company's page adds 113,859 bytes (gzip), 2,708 over the start.
  - **Part 6's card save, rebuilt** (lane K2, `8d8d5fa5`). A card's save no longer writes to the project's update before it's saved:
    - **The check carries the new value and writes nothing.** It hands back a sealed `card_check` that lives 10 minutes. The save applies it once, through the same single path as a status update's save.
    - **Undo, Esc or a closed tab sends nothing,** so nothing is left behind.
    - **The save makes the meeting's update if there's none,** and takes it out again if HubSpot fails. A saved field replaces the rep's own unsaved value for it. Every other unsaved edit stays.
    - **"Take it off the list"'s Undo puts back the same row** (`55ae1c10`), with who added it and when. A taken-off project's panel says so (`29a3b3c5`).
    - **A second migration, `0056_v40_card_history`,** for the save's history lines (who, when, what). The plan said one migration. It follows `0055` at the join.
    - **Limits:** a check made before the day-before job writes AI's draft needs a fresh check. If HubSpot is written but our record fails, the update stays "being saved" for up to 5 minutes, as a status update's save does today.
  - **T2-5's fixes, second half** (lane D2): each fact is one line between marks made new for each request, so a HubSpot text can't pose as a fact. Rating words and stage moves are left out of every AI line, a doesn't-match line included. The thin words say only what the review read. A deal's request lists its 15 most useful contacts, and how many more.
  - **Part 5's basics** (lane D2):
    - **Review again on an unchanged deal answers at once, for free,** with the last review (`unchanged`). Review anyway (`anyway`) makes a new one.
    - **The fingerprint leaves out the prompt's version,** so a new prompt doesn't redo every review. It includes the names-to-AI switch.
    - **A logged call or Fill in HubSpot makes the review again** in the background, within the morning cap, for a deal with a fingerprinted review from the last 7 days.
    - **While a background review is made, a deal shows its last ready review,** and Send to {owner} reads the same one.
    - **TBC:** the morning job's cost estimate may count unchanged deals.
  - **Joined into `plan-v40`:** lane C (Part 4, `ce203801`), lane D3 (Parts 1 and 2 with T2-5's first fixes, `5144a443`) and lane D2 (Part 5's basics, `20bc9bb4`). Each join was clean, and the generated files didn't change when made again. The backend's fast tests after the first two: 7,073 passed, 45 skipped, 0 failed.
  - **Part 3, the deal page** (lane D). Choices made, each **TBC** at Al-khair's look:
    - **The gaps' line heads the left column, not the full width** (choice 15 says full width). Full width made the page 1,311px at 1280, 11px over the limit. The page is now 1,255px tall at 1280 and 1440.
    - **Order is a menu,** like Ops' Order, because four orders side by side don't fit on a phone.
    - **The list's two scores sit under the rating mark,** in the table's Status cell and at a card's top right. No new column.
    - **Ask {owner} replaces Ask on the next call** when the deal isn't yours and the review has questions for the owner.
    - **A fourth group, "Also from the calls",** keeps Fill in HubSpot for the review's fills on fields that aren't gaps.
    - **Undo ignores presses in its first 400ms,** on all three holds on the page, so a double press can't undo by mistake.
    - **Not checked:** the real backend's two new orders (only the fake server sorts them), and `gaps_changed` against the real backend.
  - **"Nothing new since the review on 3 Dec."** (choice 29's screen, `952ce862`): Review again on an unchanged deal says so, free, with Review anyway beside it. Built at the join, waiting for a look.
  - **Key projects' screens on the new save** (lane K3). Choices, each **TBC** at Al-khair's look: a taken-off project's panel says "This project was taken off the key projects list, so its panel isn't open any more." with Go back, which closes the panel. After a page hide, a card shows its button again, and the form doesn't reopen.
  - **The last joins:** lane K (Part 6 with K2's and K3's fixes, `3c2a1e70`) and lane D (Part 3, `437f612a`). `0056_v40_card_history` now follows `0055` in one chain (`a1971bfb`), and its schema map is drawn again. Up, down two and up again ran clean on a scratch database. Each join was clean, and the generated files didn't change when made again.
  - **The checks after every join** (on `9147ea0b`): the backend's Ruff, format and mypy are clean. Fast tests: 7,098 passed, 45 skipped, 0 failed. Database tests: Companies and Deals 921 passed, the Strategy meeting 203 passed, and HubSpot's copy with the AI check 46 passed, after one test was fixed for the two-migration chain (`9147ea0b`). Website: lint clean, 453 files and 7,952 tests passed, and the build works.
    - **Not run here:** the full database suite (the memory model can't load offline, and `COMPANIES.xlsx` isn't in the cloud), the three browser scripts after the join (each passed on its own lane), `npm ci` and `npm run build` (M1, at the laptop).
  - **`master` moved to `plan-v40` and was pushed** in the cloud on 21 Dec, on Al-khair's word ("merge it cleanly to the main branch please"). The push deploys. The laptop's checks in M1, and M2's deploy check and full HubSpot copy, still wait.
  - **Live at 05:53 UTC (4:53 pm in Melbourne),** about 9 minutes after the push: contourhq.online serves the new deal page, Key projects' panel and Review anyway, and its health check answers 200. Not checked from the cloud: that `0055` and `0056` ran, and the pages with real data (M2).
