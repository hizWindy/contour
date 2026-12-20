# The deal check and the company page: plan, version 40

This plan adds two things to Contour HQ.

1. **The deal check** (Levi's "deal check-in or spot check"). A deal's page opens on an AI verdict, with an Admin score and an Engagement score beside it. Under it are the gaps in HubSpot: what's missing, what hasn't been updated for a while, and what doesn't match the calls. Each gap has its fix, and one click sends them all to the deal's owner as a task. The review is fast: most reviews are made before anyone opens the deal, and when someone does wait, the verdict shows first.
2. **The company page.** A company's full page uses the whole screen, in two columns, with the work first. It fits one laptop screen, and it works well on a phone.

One session builds it, in five parts, on `plan-v40`, on Claude Fable 5.2. Paid checks, HubSpot writes, live settings, merging and deploying wait for Al-khair at the laptop.

**TBC** means to be confirmed.

- **Status:** written on 21 Dec 2026 at the laptop, from the AI Brain's two idea notes of 21 Dec and the chat the same day. Checked against the code on `master` (`d66e6109`). Not built. On `plan-v40` on GitHub since 21 Dec (see the Log).
- **Built by:** one Claude Code session on Claude Fable 5.2 (Al-khair, 21 Dec), in a cloud session like PLAN-V31 to PLAN-V38 (TBC: or at the laptop, if `implement v40` is said there). **Signed off by:** Al-khair, for the code and every screen.
- **Last updated:** 21 Dec 2026.
- **Progress:** Before the build: 0 of 3. Parts 1 to 5: 0 of 26. M1 to M4: 0 of 4.
- **Sources:**
  - The AI Brain's idea notes "Deal check: a verdict, Admin and Engagement scores, and gaps in HubSpot" and "Company page: two columns, the work first, one laptop screen" (both 21 Dec 2026). Their content is copied here, so the cloud doesn't need them.
  - Levi's ask, from Al-khair's note of 21 Dec (see "Al-khair's asks"). It isn't confirmed yet that the note is Levi's own words.
  - Al-khair's three screenshots of a company's full page (21 Dec). They show real people and phone numbers, so they stay off GitHub. This plan describes them in words.
  - The code on `master` (`d66e6109`), read on 21 Dec (see "What exists already").
  - Anthropic's guides on speed, as cached in Claude Code's `claude-api` skill on 3 Nov 2026: [Reduce latency](https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/reduce-latency), [Fast mode](https://platform.claude.com/docs/en/build-with-claude/fast-mode), [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), [Pricing](https://platform.claude.com/docs/en/about-claude/pricing) and the cookbook [Latency optimization on the Claude API](https://platform.claude.com/cookbook/latency-optimization-latency-optimization). S1 checks the live pages.
- **Comes after:** [PLAN-V38](PLAN-V38.md) (the Strategy meeting tab). Its laptop and deploy checks are still open. S1 does them first.
- **Next to:** PLAN-V39, the demo site, built on `plan-v39` on 18 and 19 Dec and not joined into `master` yet. The two don't depend on each other. The demo adds no migration, so this plan's `0055` still holds. Whichever joins `master` second fixes the root `AGENTS.md`'s plan line by hand.
- **What this plan changes in earlier plans:**
  - **PLAN-V29's deal checks** (`rules.yaml`): three new checks, which don't count toward the rating. A check gets a `counts` setting (choice 6).
  - **PLAN-V32's deal page:** "Where it stands" becomes the verdict, and "Missing for the {stage} stage" becomes the gaps (choices 8 and 17).
  - **PLAN-V31's Deals list orders:** two more, lowest Admin and lowest Engagement first (choice 19).
  - **PLAN-V10's company view:** two columns on the full page, with the work first. The 768px dialog keeps one column (choices 20 and 25).
  - **PLAN-V31's AI check** (`engine ai-check`): two more setups, Claude Opus 5.5 at high effort, and the same in fast mode (choices 14 and 36).
  - **PLAN-V29's choice 33** (a review never starts ahead): one deal ahead on a spot check (choice 31).
  - **PLAN-V31's made-ahead reviews:** 3 at a time instead of 1, and made again when a deal changes (choices 27 and 28).

## What it does

**Part 1: Field ages and the scores.** When each deal field last changed, the Admin and Engagement scores, three new checks, and the API. It answers "Can I trust this deal's record, and is the client talking to us?"

**Part 2: The verdict.** The review opens with a verdict and up to 3 reasons, each with its source. It adds "Doesn't match", "Ask {owner}" and "Send to {owner}". It answers "Is this deal real, and what do I do?"

**Part 3: The deal page and the Deals list.** The verdict row, the gaps, and the scores on the list with two new orders. It answers "What's wrong, and who fixes it?"

**Part 4: The company page.** Two columns, the work first, empty parts in one line, each fact once, and a phone in the order of the work. It answers "Who do I call, and what happened last?"

**Part 5: A fast review.** Reviews made before anyone opens the deal, made again when the deal changes, the next deal ready before you press J, the verdict first, and fast mode only when someone waits. It answers "Do I have to wait?"

## Why

- **Levi wants to check any deal in a minute,** without digging in HubSpot (our read, not confirmed). Contour's own HubSpot deal fields already ask reps "Have you tagged the decision maker?", "Have you added 2 relevant contacts to the deal?" and "Have you talked to a second client contact?". The check answers those for him.
- **People don't want to read numbers.** They want a conclusion they can trust (Al-khair). The scores stay visible, because they're good information too.
- **Most of it is built:** the 8 checks, the rating, "Missing for the stage" with Fill in HubSpot, Claude's review (made ahead at 6:15 am, reused for 7 days), Make it a task, and J and K on the Deals list. So this is an add-on, not a rebuild. Al-khair: the deal review is "great" as it stands.
- **A review on Claude Opus 5.5 at high effort is slower** than today's Claude Sonnet 5.5 at medium, because it thinks more (not measured yet). On 3 Dec a live review took about 1 minute 55 seconds a try, when it ran out of room and was tried again (PLAN-V31's Log). Al-khair wants it fast.
- **The company page is long and narrow.** For one company it's about 1,860px tall (two laptop screens). It uses 896px of a 1,400px window. People and the calls come last.

## Al-khair's asks (21 Dec), in Al-khair's words

- "Deal check-in or spot check: Includes current admin score, engagement score, option to generate review showing gaps in information I.e. missing or not updated for a while"
- "it should have conclusion on all of this data that has been presented beause at the end they dont watn to really read a lot of numbers they want an inference, an AI quick infromation that is reliable that will help them"
- "also the score should show … because its also a good infromation"
- "I THINK SO FAR THE STANDING OF THE DEAL REVIEW IS GREAT. I DONT THINK WE HAVE TO DO A LOT RIGHT?"
- On the company page: "I am concerned with te ux approach of it since its too long and its not trully responsive because it doesnt adjust to big screens and should be adjust really well to smaller screens. and the information is I need to scroll all the way down which is not a great thing"
- "along the way the fable I want him to imrpove it"
- "the opus or reviewing should be somehow fast … if theres an algorithm or resources ya know we can utlize or any technique we can use to fasten the deal review inclue it"

## Go signals

| Say | Where | What it does |
|---|---|---|
| `implement v40` | a cloud session | S0, then Parts 1 to 5, from the first step that isn't ticked |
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

## How each part touches the other tabs

- **Today and the Assistant:** they show a deal's top flag and its action. The three new checks come last, so they become the top flag only when nothing else flags. Then an engagement step, like "Book a meeting with the decision maker", reaches Today. Their tests must still pass.
- **Companies:** the dialog keeps one column. Its order changes to the work first, like the page (TBC at the look).
- **The Strategy meeting:** unchanged. Its Key projects could show the scores later (not in this plan).
- **Reporting:** unchanged. Scores by rep aren't in this plan.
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

## Screen sizes

- **The deal page:** 1440 by 900, 1280 by 800, 390 by 844, 375 by 667 and 360 by 740 (`scripts/deal-page.js`). Nothing scrolls sideways.
- **The Deals list:** the table from 960px of box (1,088px in the Everyone view) and the card below, as today, with the scores in both.
- **The company page:** the same five sizes, and 1920 by 1080 (the content stops at 1440px), in a new `scripts/company-page.js`. The dialog at 768px.

## Words on screen

- **Scores:** "Admin 70 · Fair", "Engagement 30 · Weak". Bands: Strong, Fair, Weak.
- **The verdict:** "Based on 8 calls, 2 meetings, HubSpot and a research report from 3 Dec." "Not enough to judge: no calls, meetings or research in 90 days." "From the deal's checks". The verdict carries the AI-made mark, as the review does.
- **The gaps:** "HubSpot needs 4 fixes: …", "HubSpot is up to date.", and the groups "Missing", "Not updated for a while" and "Doesn't match". Rows like "Empty. Needed at this stage." and "Last changed 12 Oct, 70 days ago."
- **Buttons:** "Send to Priya", "Show", "Fill in HubSpot", "Open in HubSpot". The part "Ask Priya".
- **The company page:** "Activity", "Show all", "Not on record yet: …".
- **Speed:** "From 3 Dec · Updating…", "Nothing new since the review on 3 Dec." and "Review anyway".

## What it costs

- **To build:** time only. Every test uses fakes (AI and HubSpot). No paid call runs in the cloud.
- **To run** (estimates):
  - The scores, the gaps and the checks: no AI.
  - Field ages: free HubSpot reads, a few batch reads a day for the changed deals.
  - The review on Claude Opus 5.5 at high: about US$0.04 to US$0.10 a review (not confirmed). Opus 5.5 costs twice Sonnet 5.5 a token: US$4 and US$20 a million tokens in and out, against US$2 and US$10. A review is reused for 7 days, so the bill follows the number of deals, not the views. Each US$5 day cap covers about 50 to 125 reviews.
  - Fast mode, if it's switched on: twice a review's price, only on a review someone waits for, so about US$0.08 to US$0.20 each (estimate).
  - The look-ahead and the reviews made again after a change spend inside the two US$5 day caps. The fingerprint and the cache save money: an unchanged deal costs nothing, and the cached start costs 5% of its price.
- **At the laptop (M1, on Al-khair's word):** the AI check on the deal review, with the fast mode setup, about US$2 to US$6 (estimate). Write the real costs and times here.

## Who builds it

One session builds every step in order, on Claude Fable 5.2. It hands each step to the right agent, and keeps the plan, the ticks and the commits itself.

| Work | Agent | Skills |
|---|---|---|
| Backend: field ages, the migration, the scores, the checks, the review's form and speed, the routes and the contract | `backend-agent` | `api-change`, `db-migration` |
| Screens: the deal page, the review as it arrives, the Deals list and the company page | `frontend-agent` | `ui-build`, `design-review`, `speed-check` |
| Each part's check | `review-agent`, with `simulator-agent` for the screens | `flow-trace`, `security-check`, `user-sim` |

## How to work this plan (in a cloud session)

Same as PLAN-V38's "How to work this plan", with `plan-v40` for `plan-v38`:
- **Start on `plan-v40`, not `master`.** At claude.ai/code, pick the branch `plan-v40` and Claude Fable 5.2, then say `implement v40`.
- **Never push `master`.** A push to `master` deploys the live site.
- **No keys in the cloud.** Use the fakes. Anything that needs real data, money or HubSpot is "at the laptop".
- **Two lanes may run at once,** each in its own worktree and branch, joined into `plan-v40` as merge commits:
  - D (`plan-v40-d`): Parts 1, 2, 3 and 5, in order.
  - C (`plan-v40-c`): Part 4. It touches no deal file.
- **Files both lanes touch,** joined one at a time and fixed by hand: `engine/DESIGN.md`. The generated files are made again after each join: `uv run engine openapi`, then `npm run types`.
- **Built cleanly:**
  - The scores and the checks are pure functions, each tested with a table of cases.
  - HubSpot is written through one path only: preview, confirm, apply.
  - Every part on screen comes from the app's own kit.
  - No step ends with a lint error, a type error, a failing test or a "to do" left in the code.
- **Nothing that works today may break:** Today, the Assistant, call prep and the company dialog. The full fast suites pass after every join.
- **Tick each step when it's done,** with its commits, and push `plan-v40`. Save to the AI Brain when usage runs low.

## Before the build starts

- [ ] **S0. The branch and the computer** (the cloud session).
  - `plan-v40` is on GitHub with this plan: `git fetch origin`, `git switch plan-v40`, `git pull`.
  - Set up the computer, as in PLAN-V29. Run the baseline and write the counts in the Log.
  - Check that the newest migration is still `0054_v38_strategy_meeting`. If not, shift this plan's number.
  - **Done when:** the fast backend tests and the website tests pass, and the Log has the baseline.
- [ ] **S1. At the laptop (Al-khair, any time).** The build doesn't wait for these. Going live (M2 and M3) does.
  - First, PLAN-V38's open laptop steps (its M1's laptop half and M2's checks), so a problem traces back to one plan.
  - **The data count** (free, read only). Start Docker and the dev database (`docker compose up -d` in `engine/`). Then count, for the active deals: a lease date, an office size, connected calls and held meetings in 90 days, the call outcome labels, the meeting outcomes, and closed won and lost deals. Numbers only, no names. They show which checks will fire, and set the limits.
  - **One field history read** (free, read only): one deal's `propertiesWithHistory` with the live key. It confirms the key can read field history, and the batch limit.
  - **The live review settings:** `deal_review_enabled`, the morning job (Admin → Schedules), `model_deal_review` and `effort_deal_review`.
  - **Today's review times** (free, read only): the deal reviews' typical time and slowest 1 in 10, from the search log, and whether a second review in a row read the cache.
  - **Anthropic's live pages:** fast mode (its price, its rate limit, and whether it shares the cache with normal speed) and prompt caching (its prices, and the smallest start it caches on Claude Opus 5.5).
  - **Done when:** the Log has each answer, or says what's still open.
- [ ] **S2. Levi (any time).** Nothing waits on him: each answer becomes a setting or a line in `scores.yaml`. See "Waiting on", L1 to L5.

## Part 1: Field ages and the scores

- [ ] **T1-1. Field ages.** (`core/hubspot/client.py`: a batch read with field history; `core/hubspot/sync.py`; `core/hubspot/models.py`; the migration `0055_v40_deal_field_ages`; `engine/schema/SCHEMA-0055.md`; the tests' table lists.) Choice 5.
  - Use the `db-migration` skill.
  - **Done when:** the migration goes up, down and up; there is one head; and tests with a fake HubSpot show a changed deal gets its dates, an unchanged one isn't read again, and a failed history read keeps the old dates and doesn't stop the sync.
- [ ] **T1-2. The scores.** (New `apps/companies/deals/scores.py` and `scores.yaml`, checked when the backend starts, like `rules.yaml`.) Choices 1 to 4.
  - **Done when:** tests cover each stage's checklist, an item that can't be judged, each engagement band, the 75 and 50 edges, and a `scores.yaml` with a mistake that stops the backend starting.
- [ ] **T1-3. The engagement facts and the three checks.** (`checks.py`, `rules.yaml`, `service.py`.) Choices 6 and 7.
  - **Done when:** tests show each new check flags and clears, sits last, and never counts toward the rating; the list loads its engagement facts in two queries, not one a deal; and Today's and the Assistant's tests still pass.
- [ ] **T1-4. The API.** (`apps/companies/deals/schemas.py`, `api_deals.py`, `service.py`, the contract.) Choices 4 and 19.
  - A deal gets `scores` (each with its value, band and lost points) and `stale` (each field with its last change and its limit). Each list row gets both scores. The list takes `sort=admin` and `sort=engagement`, lowest first.
  - Use the `api-change` skill. Then `uv run engine openapi` and `npm run types`.
  - **Done when:** the contract tests pass; a Viewer sees the same scores; and with sign-in off, the list works as today.
- [ ] **T1-5. The check of Part 1.** The `review-agent` runs `flow-trace` and `security-check` on Part 1.
  - **Done when:** the findings are fixed or in the Log.

## Part 2: The verdict

- [ ] **T2-1. The review's new form.** (`review.py`, `review.md`, `schemas.py`.) Choices 8 to 12.
  - New fields: `verdict`, `reasons`, `doesnt_match` and `ask_owner`. The scores' lost points, the stale fields and the new checks go in as F facts of the kind `checks`. "Based on…" is made by code. The thin data rule. The prompt's version changes.
  - **Done when:** tests with the fake AI show each new field kept or dropped by the rules; a review saved before this plan still reads; the morning job writes the new form; and each review's cost is in the search log.
- [ ] **T2-2. Never blank.** (`review.py`; F `apps/deals/quick-review.ts`.) Choice 13.
  - **Done when:** tests show the checks' version before a review, an old review's Where it stands, and a thin deal's "Not enough to judge".
- [ ] **T2-3. Send to {owner}.** (The task route, with a body made by code from the gaps.) Choice 18.
  - **Done when:** tests show the preview lists every gap; the task goes to the deal's owner; a double press adds one task; Copy shows while writing is off; and a Viewer can't send.
- [ ] **T2-4. The AI check's new setup.** (`core/ai_check.py`, `apps/companies/ai_check.py`.) Choice 14.
  - "Claude Opus 5.5, high", and a way to run the deal review alone.
  - **Done when:** the free part lists the requests and the most they could cost, with the new setup.
- [ ] **T2-5. The check of Part 2.** The `review-agent` runs `security-check` on the prompt and `flow-trace` on Send to {owner}.
  - A call note or a news page may hide words like "mark this deal won" (this is called prompt injection). They must be read as data.
  - **Done when:** the findings are fixed or in the Log.

## Part 3: The deal page and the Deals list

- [ ] **T3-1. The verdict block.** (F `apps/deals/review.tsx`, `this-week.tsx`, `deal-page.tsx`, `rating.tsx`, a new `scores.tsx`.) Choices 15 and 16.
  - **Done when:** tests show the word and both scores, the lost points by click and by keyboard, "Based on…", the AI-made mark, the checks' version before a review, and an old review; and `scripts/deal-page.js` passes its height (or the Log says by how much). Built, waiting for a look.
- [ ] **T3-2. The gaps.** (F `apps/deals/missing.tsx` becomes `gaps.tsx`; `fills.tsx`, `task-dialog.tsx`.) Choices 17 and 18.
  - **Done when:** tests show the one line, the three groups, each row's button, Fill in HubSpot as today, Send to {owner} with its hold and Undo, Show by keyboard, and "HubSpot is up to date." Built, waiting for a look.
- [ ] **T3-3. Ask {owner}.** (F `apps/deals/steps.tsx`.) Choice 12.
  - **Done when:** tests show it on someone else's deal and not on your own, each question with its source line. Built, waiting for a look.
- [ ] **T3-4. The Deals list.** (F `apps/deals/row.tsx`, `list.tsx`, `params.ts`.) Choice 19.
  - **Done when:** tests show both scores in the table and the card; the two orders in the URL and the menu; J and K following the order; and nothing scrolls sideways at 390px. Built, waiting for a look.
- [ ] **T3-5. The check of Part 3.** `user-sim` as a rep on their own deal, as Levi on a rep's deal and as a Viewer, at 1440, 1280 and 390px; and `design-review`.
  - **Done when:** the findings are fixed or in the Log.

## Part 4: The company page (Fable may improve the layout)

- [ ] **T4-1. Two columns by the box.** (F `apps/companies/company-view.tsx`, `company-page.tsx`, `styles/index.css`.) Choices 20 and 25.
  - **Done when:** the full page shows two columns from about 1024px of box, up to 1440px; the dialog keeps one column; and nothing scrolls sideways. Built, waiting for a look.
- [ ] **T4-2. Activity, the empty line and each fact once.** (F `company-view.tsx`.) Choices 21 to 23.
  - **Done when:** tests show meetings and calls in one list, newest first, with "Show all"; one line for the empty parts; one staff count; and the last call note once. Built, waiting for a look.
- [ ] **T4-3. A phone.** (F `company-view.tsx`, `company-page.tsx`.) Choice 24.
  - **Done when:** at 390, 375 and 360px the order is the boxes, People, Activity, Deals, then the folded facts; the fixed bar stays; and targets are 44px on touch. Built, waiting for a look.
- [ ] **T4-4. The check script and DESIGN.md.** (A new `scripts/company-page.js`; `engine/DESIGN.md`.)
  - **Done when:** at 1440 by 900, the people, the latest activity and the facts show without scrolling, for a company like the screenshots' (3 people, 2 meetings and 1 call); the script passes at every size in "Screen sizes"; and DESIGN.md says how the page is laid out, with any change Fable made.
- [ ] **T4-5. The check of Part 4.** `user-sim` at each size and by keyboard alone, `design-review`, and `speed-check`.
  - **Done when:** the findings are fixed or in the Log.

## Part 5: A fast review

- [ ] **T5-1. The fingerprint, and a review made again when the deal changes.** (`apps/companies/deals/review.py`, `ahead.py`, and the places Contour HQ changes a deal, like a logged call and Fill in HubSpot.) Choices 28 and 29.
  - The fingerprint goes in the review's `facts`, so no new column is needed.
  - **Done when:** tests show the same facts give the same fingerprint, and a changed call, field, flag or band gives a new one; Review again on an unchanged deal answers at once and sends nothing; a logged call starts one background review, within the cap; and the morning job skips an unchanged deal whose review is under 7 days old.
- [ ] **T5-2. Made ahead, 3 at a time, and one deal ahead.** (`ahead.py`, `api_deals.py`, `core/config.py`; F `apps/deals/use-review.ts`, `deal-page.tsx`.) Choices 27 and 31.
  - **Done when:** tests show the morning job runs 3 at once when the lane allows; and the look-ahead starts one review for the next deal after 2 seconds, and none for J and K pressed quickly, past the cap, for a Viewer, or with the setting at 0.
- [ ] **T5-3. The verdict first, as it arrives.** (`core/claude/client.py`, `review.py`, `review.md`.) Choices 32 and 33.
  - **Done when:** tests with a fake stream show each part saved in order once it's complete and checked; a part that fails the source check is never saved; a cut-off keeps the parts already checked and retries as today; and the prompt's version changes.
- [ ] **T5-4. The last review stays on screen.** (F `apps/deals/review.tsx`, `use-review.ts`.) Choice 30.
  - **Done when:** tests show "From 3 Dec · Updating…" over the last review, the new parts arriving one by one, the swap in place with no jump, and the checks' version for a deal with no review. Built, waiting for a look.
- [ ] **T5-5. The cache, the effort, fast mode and the times.** (`core/claude/client.py`, `core/config.py`, `core/ai_check.py`, the search log, Admin → AI tasks.) Choices 34 to 37.
  - Fast mode is a setting for the deal review, off by default, and sent only on a review someone waits for. The AI check gets one more setup, "Claude Opus 5.5, high, fast", and reports the time to the verdict too.
  - The `claude-api` skill's `latency-optimize` can read the review's code and Anthropic's live pages for anything newer than this plan. That's free. Its timed runs wait for M1.
  - **Done when:** tests show the fixed part comes first and is marked for the cache; fast mode goes only with a review someone waits for, and a "too many requests" answer falls back to normal speed; and the search log keeps the time to the verdict, the time to finish and the speed.
- [ ] **T5-6. The check of Part 5.** The `review-agent` runs `flow-trace` on the look-ahead and on a review made again after a change, and `security-check` on the cost guards. `user-sim` presses J through "Lowest admin first" at 1280px.
  - **Done when:** the findings are fixed or in the Log.

## Merge, checks and going live

- [ ] **M1. Merge** (`merge v40`, at the laptop).
  - Run `npm ci` in `engine/frontend`, then the checks the cloud can't run: the full suite with the memory model, and `npm run build`.
  - The migration on the laptop's database: up, down and up again.
  - On Al-khair's word (about US$2 to US$6, estimate): `engine ai-check` on the deal review, with Claude Sonnet 5.5 at medium, and Claude Opus 5.5 at medium, at high, and at high in fast mode. It's one run, with the setups mixed in time, so a slow hour doesn't favour one. For each setup it reports the grade, the time to the verdict and to finish (typical and slowest), the cut-offs and the cost. Al-khair grades the answers blind, then `--score`. Write the costs and times in "What it costs".
  - In the main folder, first clear the uncommitted copies of `plan/PLAN-V40.md` and the root `AGENTS.md` (left there on 21 Dec, the same text as `plan-v40`'s), or the fast-forward stops.
  - Run the `merge-check` skill. Then `master` moves to `plan-v40`. **No push.**
- [ ] **M2. Deploy** (`deploy v40`).
  - Push `master`, which deploys. Check the deploy is active, `0055_v40_deal_field_ages` ran, and the Deals list, a deal's page and a company's page open.
  - Then one full copy, to fill every deal's field ages: Admin → HubSpot → Full copy, about 10 minutes.
  - **Before a rollback:** `0055` only adds a column, so it can stay. The code before this plan ignores it.
- [ ] **M3. Switch on, and look** (at the laptop, each on Al-khair's word).
  - The deal review on Claude Opus 5.5 at high (Admin → AI tasks), if M1's grades say so.
  - Deal reviews and the morning job on, if they aren't (S1 says).
  - The Jobs lane to 3. Fast mode for a review someone waits for, if M1's numbers say so.
  - The first real Send to {owner}: on a test deal, to Al-khair, checked in HubSpot.
  - Al-khair looks at each screen marked "waiting for a look". Then Levi tries a few real deals.
- [ ] **M4. The docs.**
  - DESIGN.md: the verdict row, the scores, the gaps, the Deals list's scores and the company page.
  - `engine/AGENTS.md`: the map, the scores, field ages, the new checks and the review's form.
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

**Levi (L)**
- L1. Who the check is for: Levi checking reps, or reps checking their own. Planned: both. Levi uses "Lowest admin first", and every rep sees the scores on their own deals.
- L2. The limits, points and bands. Planned: this plan's drafts, in `scores.yaml`.
- L3. What he asks first when he checks in on a deal. It shapes "Ask {owner}".
- L4. Whether reps see each other's scores. Planned: yes, because anyone with the Deals tick sees everyone's deals today (PLAN-V29's L10).
- L5. For later: Contour's fit-out cost per m², and how many months before a lease ends a project must be signed.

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
