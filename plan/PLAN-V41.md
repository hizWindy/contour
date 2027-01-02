# Quick fixes, Calendar, the Assistant and News: plan, version 41

This plan makes the pages people open every day faster and clearer, then adds a News tab. It is one plan, and it goes live in two stages.

**Stage A goes live first:**

1. **Quick fixes.** The glitch beside the menu on every tab, the slow booking, and the tall empty boxes in Today.
2. **Calendar.** See the same meetings as a calendar, a table or a board, by day, week or month. The week's summary is already written when you open it. Booking takes one form, and an online meeting makes its own Teams link.
3. **The Assistant.** Eight small helpers in Tasks, Meetings, Call logs and the Weekly report, like "Plan my day" and "Try again".

**Stage B comes after it:**

4. **News.** A new tab for everyone. Contour's own announcements look like a landing page, and stories about your clients sit under them. Each story says why it matters and has one main button. It starts with a clickable mockup, and is built only once Al-khair likes the look.

**TBC** means to be confirmed.

- **Status:** Stage A (Parts 1 to 3) is built, on 2 Jan 2027, in one cloud session. It was joined into `master` and pushed on 3 Jan, on Al-khair's word (a push to `master` deploys both sites). The laptop's checks (M1) and the deploy check (M2) are still open. News has its clickable mockup (T4-1), on `plan-v41-news`, and waits for Al-khair's picks.
- **Built by:** one Claude Code session, one stage at a time. Best in a cloud session (claude.ai/code), as PLAN-V31 to PLAN-V38 and PLAN-V40 were, with the laptop for the merge, the paid checks and the deploy. It can also be built at the laptop, in the one folder. **Signed off by:** Al-khair, for the code and every screen.
- **Last updated:** 3 Jan 2027, at Stage A's merge.
- **Progress:** Stage A: before the build 1 of 2, Parts 1 to 3 26 of 26, M1 to M4 0 of 4. Stage B: Parts 4 to 7 1 of 24, M5 to M8 0 of 4.
- **Sources:**
  - Al-khair's list of 1 Jan 2027. Its first screenshot shows a real company and staff, so the file stays off GitHub. Its asks are copied below.
  - The chat of 2 Jan 2027 (see "Decided in chat"). The AI Brain holds the same decisions, with the links to the pages read for ideas. This plan holds all that a build needs, so a cloud session doesn't need the AI Brain.
  - The code on `master` (`12cfe1b2`), read on 2 Jan (see "What exists already").
  - Measurements of 2 Jan on the website with made-up data (see "Speed and size, before and after").
  - Microsoft's pages on online meetings, read on 2 Jan: [Create an online meeting in an Outlook calendar](https://learn.microsoft.com/en-us/graph/outlook-calendar-online-meetings), [Create event](https://learn.microsoft.com/en-us/graph/api/user-post-events?view=graph-rest-1.0) and [Update event](https://learn.microsoft.com/en-us/graph/api/event-update?view=graph-rest-1.0).
  - Anthropic's page on how Claude reads a web page, read on 2 Jan: [Web fetch tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool).
- **Comes after:** [PLAN-V40](PLAN-V40.md) (the deal check, the company page and Key projects). Its laptop and deploy checks are still open. S1 does them first.
- **What this plan changes in earlier plans:**
  - **PLAN-V35's booking card** (choice 42): the 5-second hold runs after the card closes, and the clash arrives on its own. The card gains "What it's about", the online platform and a mic (choices 2 to 7, 20 to 25).
  - **PLAN-V35's "After Send"** (choice 43): a Teams meeting gets its own link, and a cancel tells the other projects too (choices 18, 21 to 23).
  - **PLAN-V35's "How did it go?"** (choice 46): its answer also starts the thank-you draft (choice 36).
  - **PLAN-V35's weekly report** (choice 33): it fills up during the week. Friday's draft stays, and never changes a box that someone typed in (choice 38).
  - **PLAN-V35's open pages and menu order** (choices 4 and 5): News is the second open page, and sits right under Home (choices 43 and 46).
  - **PLAN-V33's Today tiles** (choices 21 and 27): a tile is as tall as what it holds (choice 8).
  - **PLAN-V34's newsletters** (choices 21 to 24): News uses the items they already read. The reader itself doesn't change (choice 55).
  - **Home's planned "Company hub":** News is its announcements half. The onboarding guide stays planned (choice 42).
  - **`engine/DESIGN.md`:** News may use bigger words and photos than the other pages (choice 44), and the platform icons keep their own colours (choice 21).

## What it does

**Part 1: Quick fixes.** The strip that causes the glitch goes, the booking card closes at once, and Today's boxes shrink to what they hold. It answers "Can I work without waiting?"

**Part 2: Calendar.** The same meetings as a calendar, a table or a board, by day, week or month. Four facts at the top, a summary that AI wrote before you came, and a booking form you can speak to. It answers "What's on this week, and what still needs me?"

**Part 3: The Assistant.** Try again and Compare with last week (rules, no AI), then What we promised, Thank-you email, Plan my day, Fills itself in, Team summary and Call tips (AI). It answers "What do I do next?"

**Part 4: News, its look and its ground.** A clickable mockup first. After Al-khair likes it: the design rules, the tab, the tables and the photos. It answers "Does it look like Contour, and not like a list of news?"

**Part 5: Contour's announcements.** One big story, five ready-made designs, project pages with a before-and-after slider, and "Got it". It answers "What's happening at Contour?"

**Part 6: Stories for you.** Stories from many websites, checked against their source, about your clients and your work, each with a reason and a button. It answers "What happened at my clients, and what do I do about it?"

**Part 7: The features.** "I'll take this one", "Do you know someone?", an announcement with a task, and the office screen. It answers "Who's on it, and who has done it?"

## Why

- **The glitch is the same on every tab because the menu is on every tab.** An invisible button, 16px wide, runs along the menu's edge. It hangs 7px past the edge, over the page. So the browser draws the menu as a layer 263px wide instead of 256px, and a pointer just outside the menu still finds "Toggle Sidebar". The flicker itself couldn't be seen in our test browser, so the last word is Al-khair's own screen (**TBC**).
- **Booking feels slow because the card keeps you while it waits.** After "Book it", the card stayed open for 6.0 seconds when the test server answered at once. It was 7.6 seconds when that server took 0.3 seconds to check and 2 seconds to book. 5 of those seconds are the Undo wait. Before that, each change of the time or the place locked the button for about 0.4 to 0.7 seconds, while the server read Outlook.
- **Today's box is tall because it copies its neighbour.** On a day with no meetings, "Your day" is 780px tall. Its words end at 90px. Almost 700px is empty.
- **Calendar has one look.** The pre-reads are on Meetings, and "How did it go?" is on Today. So "what still needs me?" takes three pages.
- **About 75% of calls get no answer** (PLAN-V25). A second try at a better time of day is the cheapest way to reach more people, and it needs no AI.
- **Contour's people make promises in calls and meetings.** They sit in the notes. Nobody lists them before the next meeting (our read, not confirmed).
- **News has a place waiting.** Home still lists "Company hub" under "To be developed", with "Company announcements" in its description. The Lead Finder already reads two newsletters, but nobody else sees them.

## Al-khair's asks, in Al-khair's words

From the list of 1 Jan 2027:

1. "There are some glitches in UI not just in companies but in the contour itself like it shows in every other tabs and its annoying. We can have a solution for this one. Fix it."
2. "So in the assistant specially in today tab. The UI components are too long. [...] Lets adhere a proper UI/UX [...] like whenever there's no content that is present."
3. "The booking of meeting feels so laggy, we don't want laggy website. It should fast and premium feels that will not slow the website."
4. "Have a feature whereas a user can select what type of view they want. Please search for the most good UX possible. That is coherent to understand, they have 3 selections but have defaults."
5. "And a 'summary button' at the top for this week task. Like discusses what does this meeting all about and suggestions based on the historical data provided. It should be summarized by the AI already before even clicking so it should have a background task that is going on."
6. "And probably all the quick information should be in the top, but I don't know wha sort of quick information is that."
7. "The form for booking of meeting, need some improvement. Please add a mic button to speak and allows the user to tell what does this meeting all about but its an optional. In the where, whenever the user selects an 'online' approach it should have a drop down or what UI compoennts is that to select what meeting platform is it and it will implicitly generates a link like automatic and for the selection of meeting platform it must have a default platform which is the team meetings Microsoft and also please add an premium icon on selection of meeting platform."
8. "they want to move fast and doesn't think to hard with the calendar so I want you to recommend and suggest an innovative or proven way just like in any AI driven calendar."
9. "In the tasks, meetings, and call logs tab and weekly report tab I wanted you to ideate a relevant AI task we can integrate in this and some features that will help fasten and work efficiently that is UI/UX good which a user doesn't have the hard time on doing so."
10. "I am thinking if we can integrate announcements tab wehereas they will news outlet from Australia or maybe outside the country that is based on Australia also the different industries they can get in. Basically, a compliations of newsletter or we can do better by adding the contour announcements for their employees."

From the chat of 2 Jan 2027:

11. "in the calendar views I would like to add not just by or week but like if thgey want a tabular"
12. "I dont want to make it look like justa normal compliations of news of leads or leases or any other announcmeents."
13. "also I wanted to have a superb design like a promotional websitre or landing page but lean towards announcemnts types"
14. "is it possible to get the photos just show the preview photos from the news outlet web or from the actual resurces picture so we dont get sued and also add some links."
15. "also the newsletter is comes from different wbesites"
16. "so the ai tasks I want is morning editor, fact checjer, and also dig deeper."
17. "I love the. Plan muy day what we primised, thank you email, try again, call tips, fills itself, team summary, comapre with the last weej"
18. "I like the stars one." (The four starred News features: decision 12.)
19. "why cant we just add combine 41 and 42 int one 41."
20. "Now please create an implementaton plan that is comprehensive and creates a superb with no errors. After that push it to the github the plan md cleanly."

## Go signals

| Say | Where | What it does |
|---|---|---|
| `implement v41` | A cloud session on `plan-v41`, or the laptop's folder | S0, then Parts 1 to 3 (Stage A). It stops before the merge. |
| `merge v41` | The laptop | M1: Stage A's checks, then `master` moves. No push. |
| `deploy v41` | The laptop | M2: pushes `master`, which updates the live site and the demo site, and checks both. Then M3 and M4. |
| `mockup v41 news` | A cloud session, or the laptop's folder | T4-1: the clickable mockup of News. It stops for Al-khair's look. It can be said before Stage A is done, in a cloud session. |
| `implement v41 news` | A cloud session on `plan-v41-news`, or the laptop's folder | The rest of Parts 4 to 7 (Stage B). Only once Al-khair likes the mockup and Stage A is live. |
| `merge v41 news` | The laptop | M5: Stage B's checks, then `master` moves. No push. |
| `deploy v41 news` | The laptop | M6: pushes `master`, and checks both sites. Then M7 and M8. |

- **A push to `master` deploys** the live site and the demo site. So `master` is pushed only with `deploy v41` or `deploy v41 news`.
- **An `implement` or `mockup` signal is also the word for pushing that plan branch** after each step, so nothing is lost. It is never the word for `master`.
- **These wait for Al-khair's own word each time:** a paid check, a live setting, a write to real HubSpot, a real Outlook booking, and a merge.
- **Each screen waits for Al-khair's look.** The session marks it "built, waiting for a look" and carries on. The one stop is the News mockup.
- **The quick fixes can go live first.** The Log marks Part 1's last commit, so Al-khair can ask for that part alone.

## Decided in chat (2 Jan 2027)

1. **One plan, two stages.** Quick fixes, Calendar and the Assistant go live first. News comes after them.
2. **The three quick fixes:** the glitch on every tab, the slow booking, and the tall empty boxes in Today.
3. **Calendar has two switches.** Look: Calendar (the default), Table or Board. Time: Day, Week (the default) or Month. It remembers the last choice.
4. **The summary is written by AI in the background,** before anyone clicks. It covers client meetings only.
5. **The booking form** gets an optional mic that fills it, and a platform picker with icons. Microsoft Teams is the default and makes its own link. Zoom and Google Meet take a pasted link for now.
6. **Two Calendar extras:** click an empty time to book, and "Deals with no next meeting" with a suggested time.
7. **Eight helpers for the Assistant:** Plan my day, What we promised, Thank-you email, Try again, Call tips, Fills itself in, Team summary, and Compare with last week.
8. **News must not look like a normal list of news.** It looks like a landing page for announcements. It starts with a clickable mockup, and is built only once Al-khair likes the look.
9. **News has three AI tasks:** the Morning editor, the Fact checker and Dig deeper. No others.
10. **Stories come from many websites,** with links. The same story on three sites shows once, with three links.
11. **Only photos we may use:** Contour's own, free photo sites, or a designed cover. An outlet's photo needs its written permission.
12. **Four features:** I'll take this one, Do you know someone?, an announcement with a task, and the office screen. "Got it" and "who has read it" stay too.
13. **Left out:** likes and open comment threads.

**Working defaults.** These were said in the chat, and Al-khair didn't object. They are not decisions. Al-khair can change any of them:

- Only admins post announcements at first. Staff write the words themselves, and a mic can type for them.
- News may use bigger words and photos than `engine/DESIGN.md` allows elsewhere.
- AI prepares, and a person checks before anything is sent.
- AI runs in the background, so pages stay fast.

## The screens we want (made-up examples)

These show what goes where. The look is the app's own. All names are made up.

**Calendar, as a table** (it's Tuesday, 8:30 am):

```
Calendar                                             [Summary]  [Book a meeting]
Next: Sample Logistics, today 10:00 am · 6 client meetings this week · 2 pre-reads missing · 1 follow-up waiting

[Calendar | Table | Board]   [Day | Week | Month]   < 4 to 10 Jan >   [Today]

When           Company            Who          Where    Pre-read       Follow-up
Tue 10:00 am   Sample Logistics   Jo           Teams    Ready          Not yet
Wed 2:00 pm    Northwind          Sam, Priya   Office   Not started    Not yet
```

**Calendar, as a board** (the same morning):

```
To prepare  2          Ready  3               Needs follow-up  1
Northwind              Sample Logistics       Sample Health
Wed 2:00 pm            Tue 10:00 am           Mon 3:00 pm
[Draft it]             [Open the pre-read]    [How did it go?]
```

**The booking form:**

```
Book a meeting                                                 [Speak it]
Who         Jo Sample, Sample Logistics
When        Tue 5 Jan · 10:00 am · 1 hour
            You have another meeting at 10:30 am.
Where       [Their office] [Our office] [Online] [Other]
            (•) Microsoft Teams   Makes its own link
            ( ) Zoom              Paste the link
            ( ) Google Meet       Paste the link
What it's about (optional)
            Show the two test fits. Ask about the lease.
            Only your team sees this.            [ ] Add it to the invite
Also log in HubSpot  [on]
                                                 [Cancel]  [Book it]
```

The card closes at once. At the foot of the page:

```
Booking Sample Logistics, Tue 5 Jan, 10:00 am                    5   [Undo]
```

**The summary, already written:**

```
Your week, 4 to 10 Jan
6 client meetings. Two are with new clients.
Written by AI at 6:41 am from your calls, meetings and deals.

Tue 10:00 am   Sample Logistics
  What it's about   Choosing between the two test fits you sent.    Meeting, 18 Dec
  Suggestion        Ask who signs off. Jo says the CFO decides.     Call, 11 Dec
  [Open the pre-read]
```

**Today, with no meetings:**

```
Your day    No meetings today. Next: Tue 12 Jan, 10:00 am, Northwind.    [Book a meeting]
```

**Try again, in Call logs:**

```
To confirm 2 | Try again 9 | History | Needs a look

Good time now
  Jo Sample, Sample Logistics     You tried twice in the afternoon. Try a morning.
  No answer, Tue 3:10 pm          [Log a call]  [Prep]  [Later]  [Stop trying]
```

**Plan my day, in Tasks:**

```
Plan my day    Written by AI at 6:56 am                     [Plan the rest of my day]
 9:00 am   Call Jo, Sample Logistics     10 min    You promised an answer by today.
 9:10 am   Email Sam the floor plan      15 min    Northwind meets you tomorrow.
10:00 am   Meeting, Sample Health
Didn't fit today
           Update the Sample Labs deal             [Move to tomorrow]
```

**News, the front page:**

```
┌───────────────────────────────────────────┐
│ Sample Labs has a   │  [ big photo of the │
│ new home            │    finished office ]│
│ 1,200 m² · 14 weeks │                     │
│ [See the project]   │                     │
├─────────────┬───────┴─────┬───────────────┤
│ Fri 22 Jan  │ Welcome,    │ Must read     │
│ Team lunch  │ Priya       │ New safety    │
│             │ [photo]     │ rule [Got it] │
├─────────────┴─────────────┴───────────────┤
│ For you   3 stories about your clients    │
│ Northwind signed a lease in Perth.        │
│ You met them on 9 Dec.  [I'll take this]  │
└───────────────────────────────────────────┘
          You're all caught up.
```

On a phone, the same parts stack in one column: the big story first, then Must read, then the rest.

## Words used here

- **Tick:** one access right on a person, like "Meetings". It's set in Admin → People. There are 23 today.
- **Client meeting:** a meeting with a company in HubSpot, a meeting booked in Contour, or a pre-read typed by hand.
- **Pre-read:** the one-page form about a client meeting that Contour's people read before it.
- **Brief:** the short panel an hour before a meeting: who's coming, the last contact, the deal and the news.
- **Hold:** the 5 seconds between pressing send and sending, with Undo.
- **The booking's check:** what the server works out from what you typed: the guest, the time in your own time zone, and what's missing. The code calls it the draft.
- **Clash:** another event in your Outlook at the same time.
- **Helper:** one AI task with its own switch and its own limit in US$ a day.
- **Job:** work that starts by itself at a set time. Admin → Schedules lists them.
- **Our copy of HubSpot:** the tables that Contour fills from HubSpot each day at 6:00 am. Meetings are read again every 15 minutes while people use the app.
- **Migration:** a numbered change to the database, like `0058`.
- **RSS** (also "a feed"): the list of new stories that a news site publishes for other programs to read.
- **Announcement:** something Contour writes for its own people. **Story:** something from an outside website.
- **Link only:** a site's strictest setting. We show our own words and a link, and nothing that belongs to the site.
- **Lane:** a part of the build done side by side with another, in its own branch.
- **B and F:** file paths. B means `engine/backend/`. F means `engine/frontend/src/`.

## What exists already (so nothing is built twice)

Read on `master` at `12cfe1b2` on 2 Jan 2027.

**For Parts 1 to 3:**

| What | Where | What this plan adds |
|---|---|---|
| The booking card, its check, the 5-second hold and "Bookings to finish" | F `apps/calendar/booking/`, B `apps/calendar/draft.py` and `booking.py` | It closes at once. It gains what it's about, the platform and a mic. |
| A clash check on its own (`POST /calendar/clash`) | B `apps/calendar/api_times.py` | The website starts to use it. Nothing on the website does today. |
| Free times, by code | B `apps/calendar/times.py` and `free_times.py` | Used for "Deals with no next meeting". The rules don't change. A day that was picked has its own times first (T2-11). |
| The brief, and "How did it go?" | B `apps/calendar/brief.py` and `follow_up.py` | Both are kept. The brief also shows what it's about, Join and the open promises. |
| Booking by voice in the Assistant | B `apps/companies/assistant_bookings.py` | The same reading fills the form on Calendar. |
| The week grid, J and K | F `apps/calendar/week.tsx` and `layout.ts` | Day and month. |
| Client meetings with their pre-read and notes | B `apps/companies/meeting_store.py`, F `apps/companies/meetings/` | A read for any days, with each meeting's next step. The Meetings page stays as it is. |
| Today's items from any project | B `core/today_items.py` | News adds its own. |
| The weekly report, its AI draft on Friday and its Monday email | B `apps/companies/weekly_*.py`, F `apps/assistant/weekly/` | It fills during the week, compares with last week, and gets a team summary. |
| The AI helpers' gate, daily limits and number check | B `core/ai_notes.py` | Ten more helpers use them: seven in Stage A, three in Stage B. |
| Names hidden from AI | B `core/hidden_names.py` and `core/scrub.py` | Used as they are. |
| Tasks, read straight from HubSpot by owner or by id | B `core/hubspot/tasks.py` | Three helpers read them, with a time limit. We keep no copy of tasks, and this plan doesn't add one. |
| An email to copy | F `apps/deals/email.tsx` | Shared, for the thank-you email. |
| A table, a sliding switch, a side panel, a bottom sheet, empty states | F `components/` | Used as they are. |

**For News:**

| What | Where | What this plan adds |
|---|---|---|
| "Company hub", under "To be developed" on Home | F `modules.ts` (`PLANNED`) | News is its announcements half. |
| Pages that anyone signed in may open | `AppSpec.open_to_all` in B `core/apps.py` | News is the second one, after Finance. |
| Two newsletters, read by RSS each weekday at 6:30 am (both are on, but their job starts off) | B `core/sources/newsletters/`, table `core.newsletter_items` | News shows their stories too. They aren't read twice. |
| Client news that Contour already finds | `companies.account_news`, and the Strategy meeting's weekly news | News shows it to the right person. |
| Claude's web search and page reading | B `core/claude/client.py` (`WebTools`) | Claude's answer holds the page's own text, but our client drops it today. It gives it back for the Fact checker, in memory only. |
| The sites that AI never reads | B `core/news_search.py` | News leaves the same sites out. |
| Company matching | B `core/hubspot/matching.py` (`match_company`) | News gets its own, stricter match (T6-2). This one counts an unknown city as the same city, and picks one of two companies with the same name. |
| A Research report | B `apps/companies/research/`, F `apps/research/` | "Dig deeper" starts it. |
| Photos kept in our own database | B `apps/finance/files.py` | The same way, with two sizes. |
| The contour lines on the sign-in page | F `auth/contour-lines.ts` | Shared, for the designed covers. |

## How each part touches the other tabs

| Tab | What changes |
|---|---|
| Every tab | The strip beside the menu goes. |
| Home | A News card. "Company hub" keeps only the onboarding guide. |
| Assistant: Today | Tiles fit what they hold. News adds up to four lines (choice 54). |
| Assistant: Tasks | Plan my day. |
| Assistant: Meetings | Promises and the thank-you email on a meeting. The list itself stays. |
| Assistant: Call logs | A new tab, Try again. Your call tips, folded at the top of History. |
| Assistant: Weekly report | It fills itself in, and compares with last week. |
| Calendar | The two switches, the top line, the summary, the new booking form. |
| Companies | The pre-read reads "What it's about", and shows the promises. My accounts' client news also shows on News. |
| Research | "Dig deeper" starts a report from News. |
| Deals | The email part moves to a shared place. Nothing looks different. |
| Strategy meeting | An online booking from "A head start" gets a Teams link too. |
| Reporting | On BD pipeline: the Team summary above the team's weeks, and the team's comparison with last week. |
| Lead Finder | Nothing. Its newsletters are shared, and its own rules don't change. |
| Admin | Ten switches, ten rows in AI tasks, one new tick, the new jobs in Schedules and the new tables in Data. |
| The demo site | Stand-ins for each new AI task, a made-up Teams link, and sample News. |

## What AI reads, and what it never gets

While the setting `hubspot_names_to_claude_ok` is off (it starts off), code swaps company and people names for labels before a request, and puts them back after. The weekly report works this way today, with the same two limits:

- A meeting's title isn't sent at all then, because it often names someone.
- A first name on its own, or a name typed in lower case, goes as typed.

| Helper | It reads | It never gets |
|---|---|---|
| The week's summary | Each client meeting's title and "What it's about", the last notes, the deal, your open tasks, open promises, saved news | Emails, phone numbers, your other Outlook events |
| What we promised | Notes of calls and meetings with a company you meet soon, and notes you just sent | The same |
| Thank-you email | The notes of that one meeting | The same, and the guest's address |
| Plan my day | Today's tasks: their subject, type and due time, the company's next meeting, its deal's stage and the promise it keeps. And the free gaps | What fills the gaps: only that the time is taken |
| Fills itself in | Your own week: numbers, your notes, your meetings | A teammate's notes |
| Team summary | The reports people sent | Reports that aren't sent |
| Call tips | Your own connected calls' notes | A teammate's calls |
| The Morning editor | Public stories | Anything from HubSpot |
| The Fact checker | One public story and our words about it | Anything from HubSpot |

Every note, title and web page is read as data. The instructions say that words inside them are never orders.

## Choices made for you

Al-khair can change any of these. Each number with **TBC** is a first guess to try.

### Quick fixes (Part 1)

1. **The strip beside the menu goes.** It only folds the menu. The top bar's "Show or hide the menu" button and Ctrl+B (Cmd+B on a Mac) still do that.
2. **"Book it" closes the card at once.** A message at the foot of the page counts the 5 seconds, with Undo. Nothing is sent before they end, as today. You can change page or book another meeting meanwhile. Until it's booked, the button it came from is off, so the same meeting can't be booked twice by accident.
3. **The newest check is what gets sent.** If you change the time and press "Book it" at once, the card still closes. The server's check of the new time arrives during the 5 seconds, and its times are the ones sent. The website never works out a time by itself.
   - If the check still isn't there after the 5 seconds, it waits up to 10 more ("Checking the time…"). Then it counts as something to fix (choice 4).
4. **If something must be fixed, you hear at once,** like a time that has passed or a guest with no email address. On the same page, the card comes back with everything you typed and the reason. On another page, the message says it, with "Open", so nothing covers what you're doing.
   - "Book it" is off only when the card already knows that something is missing, like the day or the time.
5. **Nothing is booked twice.** Each card has one send key, so a second send with the same key books nothing new. If Outlook refuses, or answers too late to know, the message says so, with "Try again" under the same key. When the server kept the booking, the message also says where it waits: in "Bookings to finish" on Calendar, as today.
6. **If you close the tab during the 5 seconds, nothing is sent.** What you typed stays in this browser. Once the 5 seconds are over, the next page offers it once: "Your booking with Northwind wasn't sent." with Open. The Assistant's tasks and emails already work this way (F `apps/assistant/card/drafts.ts`).
7. **The card doesn't wait for Outlook.** The clash is asked on its own, and shows under When as it arrives. A clash still doesn't stop a booking.
   - The server keeps each person's Outlook events in memory for 30 seconds, so a second look is instant. It holds at most 200 such lists, never writes them to a log, and drops a person's list when they book, move or cancel, press Sync, or disconnect.
8. **A tile in Today is as tall as what it holds.**
   - No meeting today: "Your day" is one line with the next meeting, up to 14 days ahead.
   - One or two meetings: tomorrow's show under them, so the tile fills with something useful.
   - No tile has more than about 80px of blank space at its foot.
9. **Tables and switches first, all off.** Stage A has one migration (`0058_v41_calendar_assistant`) and Stage B has one (`0059_v41_news`). They only add tables, columns and one index, so older code ignores them. But a deploy of older code stops when it finds a migration it doesn't know. M2 says how to go back.

### Calendar (Part 2)

10. **Two switches, side by side.** Look: Calendar, Table, Board. Time: Day, Week, Month. It opens on Calendar and Week the first time, and on your last choice after that (kept in the browser). The address holds the choice too, so a link opens the same view. Old links with `?week=` still work.
11. **Who sees what.** The page still needs the "Book meetings in Outlook" tick. Table, Board, the top line and the summary also need the Meetings tick. Without it, the page has only the Time switch. "Deals with no next meeting" also needs the Deals tick.
12. **Table and Board show client meetings only.** They come from our copy of HubSpot, from bookings made in Contour, and from pre-reads typed by hand. The Calendar look also shows your other Outlook events.
    - So Table and Board work even before Outlook is connected. Then the Calendar look shows client meetings, and one line: "Connect Outlook to see the rest of your week." Booking needs Outlook, so "Book a meeting" then says "Connect Outlook".
13. **One meeting, one box.** A meeting that is in both Outlook and HubSpot shows once. Code joins them by the booking, or else by the same start and the same title.
14. **The server decides each meeting's step.** So Table, Board, the top line and the summary always agree.

    | Step | When |
    |---|---|
    | To prepare | Still to come or under way, and its pre-read isn't ready |
    | Ready | Still to come or under way, with a pre-read that is ready or sent |
    | Needs follow-up | Ended in the last 7 days, with no notes, no answer to "How did it go?" and no final outcome in HubSpot |
    | Done | Ended, with notes, an answer or a final outcome |
    | No notes | Ended more than 7 days ago, with nothing written |
    | Cancelled | Cancelled in Contour or in HubSpot |

    A final outcome is "held" or "no-show". "Rescheduled" isn't final, because Contour's own Move writes it. A meeting with no end time counts as one hour long. A pre-read typed by hand isn't in HubSpot, so it has no follow-up: once its meeting ends, it's Done. Board shows the first three steps. Table shows them all, with Cancelled behind a filter.
15. **Cards move by themselves.** Nobody drags them. A card moves when its work is done. Each has one button: "Draft it", "Open the pre-read", or "How did it go?". A meeting that wasn't booked in Contour has "Log meeting" in place of "How did it go?".
    - It starts on "My meetings" each time. "My team" and "All" are one click away. A teammate's card has no follow-up button, because only they know how it went.
16. **Month shows 3 meetings a day,** then "+2 more", which opens that day. On a phone, the Calendar look is a list by day, for a day, a week or a month.
17. **The top line has four facts, each a link:** your next meeting, your client meetings this week, the pre-reads still missing this week, and the follow-ups waiting from the last 7 days. People with the Deals tick get a fifth: deals with no next meeting. It's always about you and now, whatever week or people are on the screen.
18. **The summary is written before you open it.** A job writes it each weekday at 6:40 am, for each person with a client meeting that week. On a Friday it also writes next week's.
    - It's written again about 3 minutes after Contour books, moves or cancels a meeting, or sees a change in HubSpot. At most 4 times a day for one person (**TBC**).
    - Opening it asks AI nothing. If meetings changed since, it says so and offers "Write it again".
19. **What the summary says.** One line for the week. Then, for each client meeting, what it's about and one suggestion from what we know: the last calls, the last meeting, the deal, open promises and saved news.
    - Each line links to its source. Code throws out a line whose number or date isn't in our data.
    - With little to go on, it says "First meeting. Nothing saved yet." It doesn't guess.
20. **"What it's about" is a new, optional box on the booking form.** By default it stays inside Contour: "Only your team sees this." It feeds the brief, the pre-read and the summary. A switch, "Add it to the invite", is off. So a private note doesn't reach the client by accident. If the pre-read repeats it, it goes where a sent pre-read goes today: to your team, by email and in HubSpot.
21. **Online shows three platforms with their own icons,** as cards you can see at once, not in a dropdown, because there are only three. Microsoft Teams is picked first and makes its own link. For Zoom and Google Meet you paste the link (https only). Any other link goes in "Other".
22. **The place says the platform,** like "Microsoft Teams", in Outlook and in HubSpot. So our copy of HubSpot reads the meeting as online. Outlook puts the Teams link in the invite (**TBC** until the first real booking, M3). A pasted link goes in the invite's place and text. "Join" shows wherever Contour shows your own online meeting.
23. **If Teams gives no link, the booking still goes.** The server asks Outlook once more. Then it says "Booked, but Outlook gave no Teams link.", with "Open in Outlook", where you can add one.
    - If your account can't make Teams meetings, the card says so before you book. Contour asks Outlook for that when you connect, and once a day after that.
    - It needs no new Microsoft permission: `Calendars.ReadWrite` covers it.
24. **A moved meeting keeps its link.** Microsoft can't take a Teams link off a meeting. So an online meeting moved to an office keeps it, and the card says so. An office meeting moved online gets one.
25. **One mic on the form, "Speak it".** You say who, when, how long, where, the platform and what it's about. It fills the boxes, and you check them. It doesn't send. Speaking again changes only what you say. On a phone it opens a small box, where the keyboard's own mic does the typing.
    - It uses the Assistant's own reading, so it knows the same names and the same Australian words. It shows only for people who can use the Assistant's command.
26. **Click an empty time to book it.** The form opens with that day and the nearest half hour. With a keyboard, each day's heading has its own "Book" button.
27. **"Deals with no next meeting"** lists your open deals whose company has no meeting ahead, with no booking and no next activity in HubSpot. Up to 5, the soonest close date first (**TBC**). Each has one suggested free time and a "Book" button that opens the form filled in.
    - Our copy of a meeting knows its company, not its deal. So one meeting with a company takes all its deals off the list.
    - Our copy holds meetings up to 60 days ahead. A meeting later than that isn't seen, so the list says "in the next 60 days".
28. **Keys on Calendar** (shown on the page's buttons): N books, T goes to today, D, W and M set the time, J and K move, Enter opens. V is still the Assistant's voice.

### The Assistant (Part 3)

29. **Each AI helper has its own switch and its own limit a day, and starts off.** The daily limit for all Claude spending still holds on top. With a switch off:
    - the week's summary and Plan my day show what code can do without AI, and say so in plain words;
    - the others don't show at all, and Friday's draft of the weekly report works as it does today.
30. **AI drafts, and a person sends.** Nothing in this part emails a client, books a meeting or changes HubSpot by itself.
31. **Try again (no AI)** is a new tab in Call logs. It lists people whose last call was No answer, Left voicemail, Left live message or Busy in the last 14 days, with no connected call since.
    - A call logged in Contour counts at once, also before it's sent. A call logged in HubSpot itself comes with the 6:00 am copy, so the list says up to when HubSpot's calls are in it.
    - It waits 24 hours between two tries, and shows nobody at a weekend.
    - After 6 tries in a row it suggests an email instead. These three numbers are settings.
    - Not on the list: a wrong number, someone with a meeting ahead, and someone you pressed "Stop trying" for.
32. **It suggests a part of the day you haven't tried:** morning (9 to 12), midday (12 to 2) or afternoon (2 to 5), in the client's own city. If you've tried all three, it suggests the part when that company picked up before, or else the part when people pick up most for you.
33. **The order:** a good time right now comes first. Then people on open deals and on this month's My accounts. Then the newest call. 25 at a time. Each has "Log a call", "Prep", "Later" (makes a task) and "Stop trying" (with Undo).
34. **Compare with last week (no AI)** puts one line under three of the four numbers on the weekly report: "8 more than last week, up to this morning." The team page compares the team's total. It doesn't rank people.
    - A week that is still going is compared up to our last copy of HubSpot. Later calls aren't here yet, and would look like a drop. A finished week compares whole weeks.
    - The fourth, "Deals moved", isn't compared, because our copy keeps only a deal's newest stage.
    - A week with no report yet shows its numbers too. Today it shows none.
35. **What we promised.** AI reads the notes of calls and meetings with a company you meet in the next 7 days, up to 90 days back. Only calls where someone picked up, and meetings that were held. It lists what Contour said it would do, each with its source.
    - Each note is read once. Code checks that the words it quotes are really in the note.
    - A promise that has a HubSpot task is joined to it, and says "Looks done" when the task is closed. Contour keeps no copy of tasks, so the job asks HubSpot and saves the task's state.
    - The buttons: "Done", "Make it a task", "Not a promise". It shows on the meeting, on the pre-read and in the brief.
36. **Thank-you email.** After you send a meeting's notes, or answer "How did it go?", a draft is waiting. It has the thanks, what was agreed and the next steps.
    - It leaves out our private view: opinions about the client, price talk, other clients and competitors.
    - Code writes the greeting and the sign-off. You press "Copy the email" and send it from Outlook yourself. Contour still doesn't email clients.
37. **Plan my day.** Each weekday before you start, it puts today's tasks (15 at most) into the gaps between your meetings. Code finds the gaps and the lengths: 10 minutes for a call, 15 for an email, 30 for anything else (settings). AI only picks the order, with a short reason for each.
    - The tasks come straight from HubSpot, within 10 seconds. If HubSpot doesn't answer, the plan shows your meetings and the gaps, and says that the tasks are missing.
    - What doesn't fit is under "Didn't fit today", each with "Move to tomorrow".
    - "Plan the rest of my day" makes it again from now. It changes nothing in HubSpot until you press a button.
38. **Fills itself in.** Each weekday at 5:00 pm, AI adds the day to your weekly report. It reads each note of the week that it hasn't read yet, because a call logged in HubSpot itself reaches us the next morning.
    - It writes in a box only while the box holds AI's own last words. After you change or clear it, AI's lines wait beside the box with "Add".
    - Friday's draft still reads the whole week, and keeps to the same rule.
39. **Team summary.** On Mondays at 10:55 am, AI reads the reports people sent and writes three short parts: the wins, where people need help, and this week's focus. Each line says whose report it comes from. Only people who can already open everyone's weeks see it (the BD pipeline tick). A report sent late updates it. Monday's email still carries only numbers and a link.
40. **Call tips.** Every 4 weeks, up to 3 things that your best calls share: "You asked about the lease in 6 of your 9 best calls." Code does the counting, and each tip shows its calls. Only you see yours.
    - A best call is a connected call that was followed by a meeting within 21 days, or by a deal that reached an open or a won stage within 30 days (**TBC**). A lost deal doesn't count.
    - It needs about 20 connected calls with notes in 90 days (**TBC**). Until then it says "Not enough calls yet."
41. **When the jobs start** (Melbourne time). Each works in the background, so they can overlap. Only their requests to Claude wait in one line (the jobs' lane: one at a time today). The week's summary waits for What we promised, 10 minutes at most. They read our copy of HubSpot, and each says how new its facts are.

    | Job | When |
    |---|---|
    | What we promised | Weekdays, 6:35 am |
    | The week's summary | Weekdays, 6:40 am |
    | Plan my day | Weekdays, 6:55 am |
    | Fills itself in | Weekdays, 5:00 pm |
    | Team summary | Mondays, 10:55 am, before the 11:00 am email |
    | Call tips | Mondays, 7:30 am. Each person once every 4 weeks |
    | News (Stage B) | Weekdays, 6:45 am |

### News: the look and the ground (Part 4)

42. **News is the announcements half of "Company hub",** which Home lists under "To be developed". Its other half, the onboarding guide, stays there.
43. **Everyone signed in can open News.** It's an open page, like "My claims". Writing an announcement needs a new tick, "Post announcements" (`news.post`), the 24th. Admins have every tick, so only they have it at first. Al-khair can tick anyone.
44. **News may use bigger words and photos than other pages:** a headline of up to 56px (**TBC** at the look), and Navy covers with Contour's contour lines. The rules go into `engine/DESIGN.md` before the first real screen. What stays: the same colours and fonts, no words on top of a photo, no gradients, and nothing that loops (the office screen is the one exception, with a Pause).
45. **Photos live in our own database,** as Finance's receipts do, in two sizes: 1,600px and 640px. The browser redraws each photo first as a JPEG, which removes where it was taken. A photo that it can't redraw is refused. Each photo needs words for a screen reader, a credit, and a tick that says we may use it.
46. **News sits right under Home in the menu** (**TBC** at the look). On a phone it's in the Menu, also right under Home.

### News: Contour's announcements (Part 5)

47. **Five ready-made designs, one for each type:** Big news, Win, Welcome, Event and Must read. You pick the type and fill in the words. The form shows the real design as you type, so every announcement looks good.
48. **One big story at the top.** It's the newest announcement with "Show it big" on, for 7 days. With none, the newest announcement that isn't a Must read takes the place, on a designed cover.
49. **Must read stays plain:** no photo, no big words, one button, "Got it". Only its author and the admins see who has pressed it. They can send one reminder a day. It moves the item on Today up again and says "Reminder from Priya". It isn't an email.
50. **A project has its own page:** before and after photos with a slider, three facts (size, weeks, city), and the people who worked on it. The slider works with a finger, a mouse and the arrow keys. Each project photo needs a yes from the client and from the photographer (S1).
51. **People write the words.** The mic can type for them, with the app's own dictation. No AI writes an announcement.
52. **An announcement can start later, end by itself, be changed and be taken down.** A changed one says "Updated 3 Feb".
53. **The page ends.** After the last story it says "You're all caught up." There's no endless scroll. Older announcements are one link away.
54. **How people hear about it:** a number beside News in the menu, one card on Home, and an item on Today. No email and no phone alert. News puts only four kinds of item on Today, one line for each kind:
    1. a Must read that you haven't pressed;
    2. an announcement's task that you haven't done;
    3. for a company's owner: a colleague took a story about it;
    4. for the person who asked and the company's owner: an answer to "Do you know someone?".

### News: stories for you (Part 6)

55. **Stories come from three places:** a list of trusted sites (by RSS), a web search by topic, and the client news that Contour already finds. The list is in our database, on a page that only the Platform admin opens. It starts with the two newsletters that the Lead Finder reads, and they aren't read twice.
    - Property Daily and Arealytics stay with the Lead Finder. News doesn't show them, because their terms may not allow it (**TBC**). The app already has a list of sites that AI never reads, and they're on it. News uses that list for the web search and for client news.
56. **Each site has one setting:** Link only, Text allowed or Photos allowed. Every site starts on Link only. The other two need the date and the words of the site's written yes.
    - **Text allowed:** the site's own headline and short summary may show too, with its name and a link.
    - **Photos allowed** can't be picked yet. Showing a site's photos is a small step of its own, built when the first site says yes.
57. **Link only means** our own headline, our own sentence, the site's name as plain text, and a link. No logo, no photo and no copied words. Code refuses a line that shares 7 words in a row with its source (**TBC**).
58. **Five steps each morning:** find the stories, join the same story from different sites, check each against its source, pick what matters, show it.
59. **The Fact checker compares our words with the source's own text.** For a story from a feed, that's the text in the feed. For a story from the web search, Claude reads the page once.
    - Code checks that every number, date and name in our words is in that text. Claude says whether we say only what the source says.
    - A story that fails is left out. So is a story whose page can't be read: some sites don't let an AI read them.
    - It reads at most 12 pages a morning (**TBC**).
60. **A story is linked to a company only when the match is sure.** That's the same website. Or it's the same name, when only one company in HubSpot has that name and both cities are known and equal. If the name is in HubSpot but the match isn't sure, the story shows with no company. Then only people with the Companies tick see it, and never on the office screen.
61. **One run a day for everyone.** Claude reads the day's stories once. Then rules decide who sees what. So the cost doesn't grow with the number of people.
62. **Who sees what, by rules, in this order:** a company you own in HubSpot, a company you met or called in the last 90 days, a company that someone in your HubSpot team owns, then your department's topics. At most 6 a day. Each says why it's there: "You met them on 9 Dec."
    - Client stories show only to people with the Companies tick.
    - The topics of each department are in one file (`topics.yaml`). Someone with no department gets the general ones.
63. **Nothing from HubSpot goes to Claude for News.** Our database does the matching, and Claude never hears the result. Client news that Contour already found skips Claude.
    - It comes from My accounts and from the Strategy meeting. Code writes its headline from the company and the kind of news, like "Northwind has a new leader". Under it is the link. Our saved sentence doesn't show, because nobody checked that it isn't copied from the page.
    - The Fact checker doesn't see it. When Contour found it, code checked its link and its day.
64. **"Dig deeper" starts the Research report that Contour already has,** for the story's company. It needs the Research tick, and costs about US$0.40, as today. It asks before it starts.
65. **A story's picture** is one of our own photos for that topic, a free photo with its licence saved, or a designed cover. The Platform admin adds the topic photos, on the sites page. An outlet's own photo only with "Photos allowed".
66. **Stories stay 90 days** (**TBC**), then the morning's job deletes them. Announcements stay.

### News: the features (Part 7)

67. **"I'll take this one"** is on a client story. One press, and the others see "Priya is on it". It offers to make a HubSpot task, which you check before it goes. You can hand it back. The company's owner gets one item on Today.
68. **"Do you know someone?"** Someone with the Companies tick asks the team about a company, from its story. The card says first: "Everyone at Contour will see this company's name." Each person gets one button, "I know someone", with an optional line. Only the person who asked and the company's owner see the answers.
69. **An announcement with a task** has one thing to do and a day: "Book your fire training by Fri 29 Jan." Each person gets "Done", and an item on Today. The author sees "7 of 12 done", and can remind the rest once a day.
70. **The office screen** is one page for a TV, `/news/screen`. It shows Contour's announcements and public stories, one at a time, 12 seconds each, with a Pause.
    - It has a route of its own, which holds only announcements marked for the screen and public stories. So a client story or a "Do you know someone?" can't reach it.
    - It uses a Viewer account of its own, with no ticks. With "Keep me signed in" the account stays in for 14 days. So someone signs in again every two weeks.
    - An announcement can be kept off the screen. One for some departments only never shows there.

## Speed and size, before and after

Measured on 2 Jan 2027 on the website with made-up data, in headless Chromium at 1440 by 900. The build measures the same way again, and writes both numbers in the Log.

| What | On 2 Jan | After |
|---|---|---|
| From "Book it" until the card is gone | 6.0 seconds with an instant server. 7.6 seconds when it takes 0.3 seconds to check and 2 seconds to book | It starts to leave within 0.05 seconds, and is gone within 0.25, with either server |
| From opening the card until you can press "Book it", with a guest and a time already in it | 0.24 seconds. 0.26 seconds with the slower server | No slower, also when Outlook takes 2 seconds |
| "Book it" locked after a new time or place | 0.35 to 0.7 seconds | Never |
| Calendar, Table and Board: a switch between them | New | At most 0.1 seconds, with no new request for the same days |
| "Your day" with no meetings, at 1280 by 800 and 1440 by 900 | 780px tall, words to 90px | At most 72px tall |
| Empty space at the foot of a Today tile | Almost 700px at most | About 80px at most |
| How far the menu reaches past its own edge | 7px | 0 |
| News, before you scroll | New | At most 300 KB of photos on a phone (**TBC**) |

## Screen sizes

Each screen works at 1440 by 900, 1280 by 800, 768 by 1024, 390 by 844, 375 by 667 and 360 by 740, in light and dark, with a keyboard and with a finger. Nothing scrolls sideways, and a button is at least 44px on a touch screen.

- **Calendar's Week look** stays on one screen at 1440 by 900 and 1280 by 800, with the new top line.
- **Table** becomes cards on a phone. **Board** shows one of its three lists at a time there, with a switch that has the counts.
- **The booking form** is a box in the middle on a laptop and a sheet from the bottom on a phone, as today.
- **News** is also checked at 1920 by 1080, because the office screen is a TV.

## Words on screen

Short, sentence case, no jargon. Buttons that exist keep their words ("Draft it", "Open the pre-read", "Log a call", "Make it a task", "Copy the email").

| Where | Words |
|---|---|
| Booking, after the press | "Booking Sample Logistics, Tue 5 Jan, 10:00 am" with "Undo" |
| Booking, still checking | "Checking the time…" |
| Booking, done | "Booked. The invite is on its way." |
| Booking, something to fix | "Not booked yet." and the reason, like "That time has passed. Pick a new one.", with "Open" on another page |
| Booking, no answer yet | "Not confirmed yet." with "Try again". It adds "It waits in Calendar." only when the server kept it |
| Booking, refused with nothing kept | "Not booked yet." with its reason, and the card comes back (T1-6) |
| Booking, the tab was closed | "Your booking with Northwind wasn't sent." with "Open" |
| Booking, a clash | "You have another meeting at 10:30 am." |
| Booking, what it's about | "What it's about (optional)", "Only your team sees this.", "Add it to the invite" |
| Booking, platforms | "Makes its own link", "Paste the link" |
| Booking, no Teams link | "Booked, but Outlook gave no Teams link." with "Open in Outlook" |
| Calendar, no Outlook | "Connect Outlook to see the rest of your week." with "Connect Outlook" |
| Table, empty | "No client meetings this week." with "Book a meeting" |
| Table and Board, days we don't hold | "Contour holds meetings from 90 days back to 60 days ahead." |
| Board, empty lists | "Nothing to prepare.", "Nothing ready yet.", "No follow-ups waiting." |
| Summary, no meetings | "No client meetings this week, so there's nothing to sum up." |
| Summary, out of date | "Meetings changed since this was written." with "Write it again" |
| Summary, switched off | "AI is off for this. Here's what we know." and code's own lines |
| Deals with no next meeting | "3 deals have no next meeting in the next 60 days." |
| Today, no meetings | "No meetings today. Next: Tue 12 Jan, 10:00 am, Northwind." or "No meetings today, and none in the next 2 weeks." While the account isn't linked to HubSpot yet, only "No meetings today." |
| Try again | "You tried twice in the afternoon. Try a morning.", "6 tries, no answer. Try an email." |
| Try again, empty | "Nobody to try again." |
| Try again, how new it is | "HubSpot's calls are in up to 6:00 am today." |
| Compare | "8 more than last week, up to this morning." or, for a finished week, "8 more than the week before." |
| What we promised | "From your call on 11 Dec", "Looks done", "Not a promise" |
| Thank-you email | "Check it, then send it from Outlook." |
| Plan my day | "Didn't fit today", "Move to tomorrow", "Plan the rest of my day" |
| Plan my day, no answer from HubSpot | "HubSpot is slow right now, so your tasks aren't in this plan." with "Try again" |
| Weekly report | "AI added 2 lines today.", "Add", "The week isn't over. Send it now?" |
| Team summary | "From 7 of 9 reports." |
| The team's weeks, before Friday at noon | "Not due yet" |
| Call tips | "What your best calls share", "Only you see these.", "Not enough calls yet. Tips need about 20 connected calls with notes." |
| News, the end | "You're all caught up." |
| News, nothing at all | "No news today." |
| News, a must read | "Got it", "12 of 15 have read it", "Reminder from Priya" |
| News, a story | "You met them on 9 Dec.", "Read it", "I'll take this one", "Priya is on it", "Dig deeper" |
| News, asking the team | "Does anyone know someone at Sample Labs?", "I know someone" |
| News, a task | "Done", "7 of 12 done", "Remind the others" |

## What it costs

- **To build:** time only. Every test uses stand-ins for Claude, HubSpot and Microsoft. No paid request runs in a cloud session.
- **To run:** the table below. These are estimates for 10 people, at the prices in B `core/claude/pricing.py`, all on Claude Sonnet 5.5. Nothing runs until its switch is on.

| Helper | About, a month | Limit a day, at the start |
|---|---|---|
| The week's summary | US$7 | US$1 |
| What we promised | US$4 | US$1 |
| Thank-you email | US$1 | US$0.50 |
| Plan my day | US$5 | US$1 |
| Fills itself in | US$2.50 | US$0.50 |
| Team summary | US$0.20 | US$0.50 |
| Call tips | US$0.50 | US$0.50 |
| The booking mic | US$1 | It uses the Assistant's own limit |
| **Stage A** | **US$15 to US$25** | **US$5** |
| News: find, check and pick | US$12 to US$22 | US$2 (find 1, check 0.75, pick 0.25) |

- **The limits are caps,** not what we expect. Al-khair sets them in Admin → Settings. Claude's daily limit for everything (US$500 today) doesn't change.
- **No cost to run:** the quick fixes, Table, Board, the top line, Try again and Compare.
- **Most of News' cost** is the web search (up to 12 searches a morning, US$0.01 each, and the pages' words) and the Fact checker's page reads. A normal page is about half a cent, and a long one about 4 cents.
- **"Dig deeper"** costs about US$0.40 a report, as Research does today.
- **Photos** take about 0.3 GB a year in the 10 GB database, for 200 announcements with 3 photos each.
- **At the laptop, on Al-khair's word:** the paid checks. About US$5 at most for Stage A (M1). About US$3 for Stage B (M5), and about US$6 at most, because News stops at US$2 a day.

## Who builds it

One session builds a stage from top to bottom. It hands each step to the right agent, and keeps the plan, the ticks and the commits itself.

| Work | Agent | Skills |
|---|---|---|
| Tables, routes, jobs, Outlook and the AI helpers' requests | `backend-agent` | `api-change`, `db-migration` |
| Every screen, and the News mockup | `frontend-agent` | `ui-build`, `design-review`, `speed-check` |
| The check at the end of each part | `review-agent`, and `simulator-agent` for the screens | `flow-trace`, `security-check`, `user-sim` |

## How to work this plan

- **Start on the plan's branch, not on `master`.**
  - In a cloud session (my pick): at claude.ai/code, pick the branch `plan-v41`, then say `implement v41`.
  - At the laptop: in `Documents\contour`, `git switch plan-v41`, then `implement v41`. One folder, one branch: no other session works there meanwhile.
  - Stage B uses `plan-v41-news`. T4-1 makes it: from `plan-v41` if Stage A isn't in `master` yet, or else from `master`.
- **Work in order.** Part 1 first. In a cloud session, Parts 2 and 3 may then run side by side, in two lanes (`plan-v41-calendar` and `plan-v41-assistant`), joined into `plan-v41` as merge commits. T1-5 makes the tables and the switches first, so the lanes don't both change them. At the laptop it's one lane, because its memory is short.
- **Files that both lanes touch,** joined one lane at a time and fixed by hand. After each join, make the generated files again: `uv run engine openapi`, then `npm run types`.
  - B `apps/companies/`: `app.py`, `api_meetings.py`, `ai_tasks.py`, `ai_work.py` and `meeting_form.py`.
  - B `core/`: `apps.py`, `booked_meetings.py` and `own_bookings.py`. B `apps/calendar/own_bookings.py`.
  - B `demo/`: `claude.py`, `guard.py` and `jobs.py`. B `tests/`: `core/test_contract_routes.py`, `core/test_v36_running.py` and `demo/test_stand_in_answers.py`.
  - F `apps/calendar/booking/`: `brief-panel.tsx` and `follow-up-panel.tsx`.
  - `engine/DESIGN.md`, `engine/AGENTS.md` and this plan.
- **Don't push `master`.** A push deploys. Push only the plan's branch.
- **No keys in the cloud.** Use the stand-ins. Anything that needs real data, money, HubSpot or Outlook is "at the laptop".
- **A branch with a migration uses its own database.** At the laptop, set `POSTGRES_DB=leadfinder_v41` in that terminal before the app starts. Then `master` still starts on its own.
- **Until a stage is merged, its one migration may still change.** Take it down, edit it, and run it up again.
- **Only made-up names** in code, tests, samples, commits and this file: Northwind, Sample Logistics, Sample Labs, Sample Health, Jo Sample, Sam, Priya. Check a doubtful name with a count against our copy of HubSpot, and don't print the names.
- **Built cleanly:**
  - Each rule (a meeting's step, the order of Try again, the gaps in a day, who sees a story) is a pure function with a table of test cases.
  - A call to Outlook, Claude or a website has a time limit. A write has one send key, and isn't repeated blindly.
  - Every AI answer has a form. Code checks it before anyone sees it. Each new AI task gets its stand-in for the demo site in the same step (B `demo/claude.py` and `demo/guard.py`, and `demo/jobs.py` if it has a job).
  - Each new route names who may call it, and goes in the list in B `tests/core/test_contract_routes.py`. The contract is made again in the same step. Each new job goes in the list in B `tests/core/test_v36_running.py`, and each stand-in in B `tests/demo/test_stand_in_answers.py`.
  - Each screen comes from the app's own parts. No new package.
  - No step ends with a lint error, a type error, a failing test or a "to do" in the code.
- **Nothing that works today may break:** booking from call prep, from a call note and by voice, Move and Cancel, the Meetings page, Today's order, the weekly report's sending, the newsletters in the Lead Finder, and My claims as an open page. The fast suites pass after every step, and the full ones after every part.
- **The browser scripts** in `engine/frontend/scripts/` need Playwright installed for the whole machine, not in the project. Each script's own header says how to run it.
- **Tick each step when it's done,** with its commits and what the build chose. Push the branch. Save to the AI Brain when usage runs low.

## Before the build starts

- [x] **S0. The branch and the computer** (the session that builds).
  - `git fetch origin`, then `git switch plan-v41`. If `master` has moved, take it in first: `git merge origin/master` (at the laptop, `git merge master`).
  - Set up the computer: `uv sync` in `engine/backend`, and `npm ci` in `engine/frontend`.
  - Check that the newest migration is still `0057_user_department`. If it isn't, move this plan's `0058` and `0059` up, and say so in the Log.
  - Run the baseline: Ruff and mypy, the fast backend tests, the website's lint, types and tests. Write the counts in the Log.
  - **Done when:** everything passes, and the Log has the counts.
  - **Done** on 2 Jan 2027, in the cloud. The counts are in the Log.
- [ ] **S1. At the laptop, or by email (Al-khair, any time).** The build doesn't wait for any of these. Going live does, where it says so.
  - **First, PLAN-V40's open checks** (its M1's laptop half and M2's checks), so a problem traces back to one plan.
  - **Contour's Microsoft app** (PLAN-V35's A4): register it and have the Microsoft 365 admin approve it. It has the same three permissions as before. Real bookings and Teams links wait for this. Table, Board, the summary and all of Part 3 don't.
  - **Five counts** (free, read only, numbers only, no names). They show if the first guesses in choices 18, 27, 31 and 40 fit:
    1. unanswered calls for each rep in 14 days;
    2. connected calls with a note for each rep in 90 days;
    3. client meetings a week;
    4. open deals with no meeting ahead;
    5. whether HubSpot has a "do not call" mark on a person.
  - **The live setting** `hubspot_names_to_claude_ok`. It decides if AI sees names or labels.
  - **One email to the two newsletters,** SmartCompany and Startup Daily. It asks three things at once: may our tool read your feed, may we show a short summary, and may we show your photos. News works without an answer, because it only links (choice 56).
  - **Project photos:** pick 3 to 5 finished projects, each with a yes from the client and from the photographer.
  - **Free photos and the three platform icons:** read the licence of each free photo site, and the icon rules of Microsoft, Zoom and Google. Save what they say with the files.
  - **Done when:** the Log has each answer, or says what's still open.

## Stage A: quick fixes, Calendar and the Assistant

### Part 1: Quick fixes

- [x] **T1-1. The glitch beside the menu.** (F `shell/app-sidebar.tsx`, F `components/ui/sidebar.tsx`, `engine/frontend/scripts/menu-gaps.js`.) Choice 1.
  - Take `<SidebarRail />` out of the menu, and `SidebarRail` out of `sidebar.tsx`: nothing else uses it.
  - `menu-gaps.js` skips the strip today (lines 220 and 228), and runs only at 1440 wide. Take those lines out, and run it at 1280 and 1024 too. Add one check: nothing inside the menu reaches past the menu's edge, with the menu open and folded.
  - If the flicker still shows on Al-khair's own screen, look next at: the fade between two pages, the blur under the top bar, and Chrome's hardware drawing. Write what you find in the Log.
  - **Done when:** the script passes at 1440, 1280 and 1024 wide. The pointer finds no "Toggle Sidebar" beside the menu on any page. The menu still folds with the top bar's button and with Ctrl+B. Built, waiting for a look.

- [x] **T1-2. A booking that lets you go.** (F `apps/calendar/booking/booking-flow.tsx`, `booking-card.tsx`, `booking-dialog.tsx`, `start.ts`, `hold-undo.tsx`, `unfinished.tsx`, `note-meeting.tsx` and `free-times-box.tsx`; new F `apps/calendar/booking/on-its-way.ts` and `unsent.ts`; F `apps/calendar/frame.tsx`, `index.tsx` and `week.tsx`; F `apps/assistant/card/booking.tsx`; F `api/hooks/bookings.ts` and `api/client.ts`; B `apps/calendar/deps.py`, `booking.py` and `api_bookings.py`.) Choices 2 to 6.
  - **One store above the pages** (`on-its-way.ts`) owns a booking from the press to the end: its 5 seconds (F `lib/hold.ts`), its Undo, its send, what happens after, and the answer that the voice waits for. Today the card owns all of these, and they end when it closes. Several bookings can be on their way at once.
    - Two patterns to copy: F `apps/assistant/card/hold.tsx` (its hold outlives the card) and F `apps/strategy-meeting/projects/use-card-save.tsx` (Undo and a refusal bring back what was typed).
  - **One place that can bring a card back.** F `apps/calendar/frame.tsx` is on every page already. For Undo and "Open", it opens the booking card again from what was typed and its send key. `start.ts` can't carry a typed title today, so it learns to.
  - **The press:** the card closes, and the message starts. The week shows the meeting, marked "Booking…", as soon as the check has its time. That is at once, unless you just changed it.
  - **One meeting, one booking.** Until it ends, the button it came from is off and says "Booking…": the call note's "Book it", or the free time in call prep. A second card would make a second send key, and the server would book twice.
  - **A double Enter or a double tap counts as one.** The focus goes back to the button that opened the card. So that button, and the message's Undo, take no press for the first 0.4 seconds, as `hold-undo.tsx` does today.
  - **The check:** only a check whose answer is for exactly what was typed counts. Choice 3 says what happens when it's late.
  - **The send:** as today, through `POST /calendar/bookings`, with the check's own times.
  - **The server says if it kept the booking.** Today a refusal from Outlook gives the same answer (503) whether the booking was saved or not. The answer gets the booking's id when it was saved, so the message says "It waits in Calendar" only when that's true. The website keeps only the parts of an error that `api/client.ts` names, so the id is added there too.
  - **How it ends,** one of four:
    1. Booked: the message says so, and the week shows it as usual.
    2. Something to fix, and the server kept nothing: choice 4.
    3. Outlook refused it, or nobody knows yet: choice 5. "Try again" sends the same booking, so its details can't change.
    4. Booked in Outlook, but HubSpot's half is missing: the message says so, with "Finish", as today.
  - **A closed tab:** what was typed is kept with its send key and the moment its 5 seconds end. Another open tab offers it only after that moment, so it never offers a booking that is still counting.
  - **The same everywhere:** the Calendar page, the Assistant's card, call prep's free times, and a call note's meeting. Move works the same way. Cancel doesn't change: it asks once on Calendar, and waits 5 seconds in the Assistant's card.
  - **By voice:** "send it" closes the card and starts the 5 seconds, as a spoken task or call does today. The voice still hears how it ended, from the store.
  - **Done when:** `calendar-booking.js` shows that the card starts to leave within 0.05 seconds of the press and is gone within 0.25 (its fade takes 0.15), with both servers of 2 Jan. Built, waiting for a look. Tests show:
    - Undo brings back every value, also a typed title, and a booking with something to fix comes back with its reason;
    - a double press, a lost answer and two open tabs each book once, and so does a second press on the call note's "Book it";
    - a closed tab sends nothing, and offers the booking again;
    - a page change during the 5 seconds doesn't stop it.

- [x] **T1-3. A card that doesn't wait for Outlook.** (B `apps/calendar/draft.py`, `times.py`, `api_times.py`, `schemas.py`, `api_connect.py` and `booking.py`; F `apps/calendar/booking/booking-flow.tsx`, `booking-card.tsx` and `warm.ts`; F `apps/calendar/index.tsx` and `api/hooks/calendar.ts`.) Choice 7.
  - `draft.py` stops reading Outlook. "Outside your hours" still comes from the settings, by code. Whether Outlook is connected comes from our own table. The answer keeps the `clashes` part, empty, so a page opened before the deploy still works.
  - The card asks `POST /calendar/clash` on its own, a quarter of a second after the last change, and shows the answer under When. If it arrives after the press, it shows in the message, next to Undo. The same answer says when Outlook must be connected again.
  - **A moved meeting must not clash with itself.** The card knows only the booking's id, and the clash check can leave out only an event by Outlook's id. So for a move the check takes the booking's id, and the server leaves that event out, as the draft does today.
  - `times.py` keeps each person's events for 30 seconds, for the whole week that holds the time. So trying three times in one week reads Outlook once.
  - **Sync reads Outlook again.** Today Sync is a plain `GET /calendar/week`, so the server can't tell it from a page that opens. It gets a `fresh` switch, which empties that person's list first.
  - It's safe to keep this in memory because live runs one copy of the backend (`.do/app.yaml`, `instance_count: 1`).
  - The card asks for the free times as it opens, not after the first check.
  - **Done when:** with an Outlook that takes 2 seconds, the card is ready within 0.3 seconds, and a new time or place doesn't lock "Book it". A test proves that one person's events can't answer another person's question. Another proves that a booking, a move, a cancel, a finish, a disconnect and Sync each empty that person's list.

- [x] **T1-4. No tall empty boxes in Today.** (B `apps/companies/today.py`, `meeting_store.py` and `assistant_schemas.py`; F `apps/assistant/today/index.tsx`, `your-day.tsx`, `next-up.tsx`, `tasks-tile.tsx`, `waiting.tsx`, `tile.tsx`, `rows.ts` and `words.ts`; `engine/frontend/scripts/today-page.js`; `engine/DESIGN.md`.) Choice 8.
  - Today's answer gets one more part: your next client meeting after today, up to 14 days ahead. It comes from our own tables: Today reads your meetings 15 days ahead instead of 3 (`MEETING_DAYS_READ`). No new HubSpot request. Pre-reads typed by hand are read as far ahead for Today. On the Meetings page they stay at 7 days. Someone whose account isn't linked to HubSpot yet sees only "No meetings today.", because we don't know which meetings are theirs.
  - With no meeting today, "Your day" is one line across the page, and Next up takes the width. People with the Calendar tick get "Book a meeting" on that line.
  - With one or two meetings, tomorrow's show under them without a click.
  - Two short tiles stack in one column, so neither stretches to match a tall one.
  - The loading shape uses the layout of your last visit, so the page doesn't jump.
  - `today-page.js` gains a check of each tile's height and its blank space, on four made-up days: busy, one meeting, no meetings, and nothing at all.
  - **Done when:** at 1280 by 800 and 1440 by 900, "Your day" with no meetings is at most 72px tall (it was 780px), and no tile has more than about 80px of blank space at its foot. The phone's order doesn't change. Built, waiting for a look.

- [x] **T1-5. Stage A's tables and switches, all off.** (B `core/db/migrations/versions/0058_v41_calendar_assistant.py`; B `apps/calendar/tables.py`; B `apps/companies/helper_models.py`, `tables.py`, `data_tables.py`, `ai_tasks.py` and `app.py`; B `core/hubspot/models.py`, `core/ai_notes.py`, `core/ai_work.py`, `core/config.py` and `core/prefs/service.py`; B `demo/reset.py`; B `scripts/schema_map.py`; B `tests/e2e/perf_seed.py`; F `apps/lead-finder/admin/settings-groups.ts` and `components/ai-working/words.ts`.) Choices 9 and 29.
  - **New columns:**
    - `calendar.bookings`: `about`, `about_in_invite` (off), `online_with` (`teams`, `zoom`, `meet` or empty) and `join_url`.
    - `calendar.connections`: `teams_ok` and `teams_checked_at` (choice 23).
    - `companies.meeting_forms`: `about`, because a pre-read's draft reads its own row, never the booking.
    - `companies.weekly_reports`: `so_far` and `filled_at`.
  - **New tables in `companies`:**

    | Table | One row for |
    |---|---|
    | `week_summaries` | a person and a week |
    | `promises` | a promise, with its note and its task |
    | `promise_reads` | a note that was read, so it isn't read again |
    | `thank_yous` | a meeting's email |
    | `day_plans` | a person and a day |
    | `weekly_summaries` | a week of the team |
    | `call_tips` | a person's tips, and when they were made |
    | `call_rests` | a person you stopped trying |

  - **One index** on `core.hubspot_calls` (the owner, then the newest call), because Try again reads by owner.
  - **Seven helpers** in `core/ai_notes.py`: `week_summary`, `promises`, `thank_you`, `day_plan`, `weekly_fill`, `team_summary` and `call_tips`.
    - Each has a switch, a limit a day (see "What it costs"), a model, an effort, "Think first" and an output limit. PLAN-V35's T5-1 did the same for its own (commit `705a33ca` shows the backend's files).
    - A person can start three of them: `week_summary`, `thank_you` and `day_plan`. So these join the closed list of AI work in `core/ai_work.py`, and the top bar says when one is running.
    - The effort starts at medium for `week_summary` and `call_tips`, and at low for the others.
  - **Six plain settings:** `try_again_days` (14), `try_again_most` (6), `try_again_gap_hours` (24), `plan_call_minutes` (10), `plan_email_minutes` (15) and `plan_task_minutes` (30).
  - **Admin → Data** lists the new tables. For `call_tips` it shows only who and when, not the words (choice 40).
  - **When a person is deleted** (PLAN-V37), their day plans, tips and week summaries go too, through the app's own hook (`core/person_deleted.py`). Companies has none today, so `app.py` gets one. Their past work stays, and so does the list of people they stopped trying. So Restore brings that list back.
  - **The demo site's reset** lists each new table (B `demo/reset.py`). Its test fails for a table that isn't listed.
  - **The big made-up database** (B `tests/e2e/perf_seed.py`) is big only in leads and runs today. Add 6 months of calls, meetings, deals and weekly reports, so the time checks of Parts 2 and 3 prove something.
  - These tests pin the lists, and change with this step: B `tests/conftest.py`, `tests/core/test_fixtures.py`, `test_v31_ai_task_rows.py`, `test_ai_notes.py`, `test_config.py`, `test_auth_admin.py` and `test_first_admin.py`.
  - **Done when:** the migration runs up, down and up again. `engine/schema/SCHEMA-0058.md` is made. Admin → Settings shows the seven switches, all off. The full backend tests pass, and the demo site's tests still pass.

- [x] **T1-6. Part 1's check.**
  - `review-agent`: `flow-trace` on a booking from the press to HubSpot, and `security-check` on the memory of Outlook events.
  - `simulator-agent`: book fast, book two at once, press Undo late, close the tab, lose the connection, all with a keyboard only and on a phone.
  - Write the numbers of "Speed and size, before and after" in the Log. Mark Part 1's last commit there.
  - **Done when:** every finding is fixed or written down with a reason.

### Part 2: Calendar

- [x] **T2-1. Your client meetings for any days.** (B new `apps/companies/meeting_range.py`; B `apps/companies/api_meetings.py`, `meeting_store.py` and `meeting_booked.py`; B `core/apps.py`, `core/booked_meetings.py` and `core/hubspot/meetings.py`; B `apps/calendar/booking_store.py`, `booking.py`, `app.py`, `times.py`, `api_times.py` and `microsoft.py`; F `api/hooks/meetings.ts` and `calendar.ts`.) Choices 11 to 14 and 17.
  - **A new read:** `GET /companies/meetings/range`, with a first day, 1 to 42 days, and whose (`mine`, `team` or `all`). It needs the Meetings tick. No AI, and no wait for HubSpot: it starts the usual 15-minute refresh in the background.
  - **Each row carries:**
    - the meeting's ids, title, start, end, company, place and platform;
    - the people: 3 names, then how many more;
    - the pre-read's state, the follow-up's state, and the one step of choice 14;
    - whose it is, and whether it was booked here;
    - the join link, only on your own online booking.
  - **The top line comes with it,** always for you and for now, whatever days or people you asked for.
  - **The step is one pure function,** tested with a table of cases: still to come, under way or ended; no end time; each pre-read state; each follow-up state; notes or none; and each HubSpot outcome. In HubSpot's words, a final outcome is COMPLETED or NO_SHOW. CANCELED is the step Cancelled. Those three end "How did it go?" today (`CLOSED_OUTCOMES` in B `apps/calendar/follow_up.py`).
  - **Bookings with no HubSpot copy show too,** and so do your own typed pre-reads. For that, `core/booked_meetings.py` gets a fuller read of bookings, by person and days.
  - **A cancel tells the other projects,** as a booking and a move do today. The summary needs it (T2-6). The message says which of the three it was. Today `meeting_booked.py` starts a pre-read for any meeting it hears about that has none, so it must do nothing for a cancel.
  - **`GET /calendar/week` takes `days`** (7 when left out, 42 at most). More than a week reads up to 10 pages of 100 events from Outlook (**TBC**).
  - **Done when:** the contract is made again and every caller of the old routes still passes. No answer holds an email or a phone number. 42 days of everyone's meetings answer within 0.3 seconds on the big made-up database (**TBC**).

- [x] **T2-2. The two switches, and the Calendar look by day, week and month.** (F `apps/calendar/index.tsx`, `week.tsx`, `layout.ts`, `event-box.tsx`, `time.ts`, `params.ts`, `prefetch.ts` and `words.ts`; new F `apps/calendar/views.tsx`, `month.tsx` and `day-list.tsx`.) Choices 10, 12, 13, 16 and 28.
  - Both switches are the app's own sliding switch (F `components/motion/segmented.tsx`). On a phone they're two rows, and each part is at least 44px tall.
  - Previous and Next move by a day, a week or a month. "This week" becomes "Today".
  - **Day** is the week's grid with one wide column. **Month** has up to 6 weeks. Each day shows 3 meetings, then "+2 more".
  - A client meeting looks different from your other events by its words and its shape, not by colour alone. It shows its step.
  - Without Outlook: client meetings only, and the one line of choice 12. "Book a meeting" then says "Connect Outlook". While Contour's Microsoft app isn't set up, the page still works this way, with no button.
  - **Done when:** the three times work in the Calendar look at each screen size. A reload and a shared link open the same view. `?week=` still works. The Week look stays on one screen at 1440 by 900 and 1280 by 800 (`calendar-week.js` checks it). A switch of look takes at most 0.1 seconds. Built, waiting for a look.

- [x] **T2-3. Table.** (New F `apps/calendar/table.tsx`; F `components/data-table.tsx` and `apps/companies/meetings/row-parts.tsx`, used as they are.) Choices 12, 14 and 15.
  - The shared table leaves sorting to the server, and has no cards for a phone. Here every row is on the page already. So `table.tsx` sorts them with a tested function, and draws its own cards on a phone.
  - Columns: When, Company, Who, Where, Pre-read, Follow-up. "My team" and "All" add Whose.
  - Sort by any of When, Company, Pre-read and Follow-up. The soonest first at the start.
  - Filters: My meetings, My team, All; and "Needs a pre-read", "Needs follow-up", "Cancelled".
  - A click or Enter opens the meeting. J and K move.
  - Our copy of HubSpot holds 90 days back to 60 days ahead. Days outside it say so, instead of "No client meetings".
  - **Done when:** each step of choice 14 shows in the right words. An empty week says so, with "Book a meeting". Built, waiting for a look.

- [x] **T2-4. Board.** (New F `apps/calendar/board.tsx`; F `apps/companies/meetings/use-draft-it.ts`; F `apps/calendar/booking/follow-up-panel.tsx`.) Choices 14 and 15.
  - Three lists with their counts. Each shows up to 8 cards, then "Show all".
  - "Needs follow-up" always holds the last 7 days, whatever week is on the screen, so Monday shows Friday's.
  - A card's button is the next step, as choice 15 says. Under the third list: "3 done this week."
  - "Draft it" opens the pre-read's page today. On Board it stays on the page (a new option in `use-draft-it.ts`), and the card says "Drafting" until it's ready.
  - When you finish a card, it fades out and shows in its new list, and a message says what happened: "Northwind is ready."
  - **Done when:** a pre-read that gets ready, a sent follow-up, a cancel and a move each put the card in the right list without a reload. Nothing can be dragged. Built, waiting for a look.

- [x] **T2-5. The line at the top.** (New F `apps/calendar/at-a-glance.tsx`; F `apps/calendar/index.tsx`.) Choice 17.
  - Four facts from T2-1's answer, each a link: the next meeting opens it, the week's count opens Table, missing pre-reads and waiting follow-ups open Board.
  - A zero reads as good news: "All pre-reads ready."
  - On a phone it's two short rows, with the next meeting first.
  - **Done when:** the facts match Board's counts for this week and "My meetings", in a test with the same made-up week. Built, waiting for a look.

- [x] **T2-6. The summary, written ahead.** (B new `apps/companies/week_summary.py`, `week_summary.md`, `week_summary_store.py` and `week_summary_job.py`; B `apps/companies/api_meetings.py`, `app.py`, `ai_tasks.py`, `ai_work.py` and `meeting_booked.py`; B `core/booked_meetings.py`, `core/hubspot/connection.py` and `apps/calendar/app.py`; B `demo/claude.py`, `demo/jobs.py` and `demo/guard.py`.) Choices 18, 19 and 41.
  - **The facts,** for each client meeting of the week (12 at most, the soonest first). "What AI reads" says what stays out:
    - its title, what it's about, when and where, and the people;
    - the deal's stage, amount and close date;
    - the last 3 calls, and the last meeting with notes;
    - open promises, and the last 3 saved news items;
    - your open tasks with that company. We keep no copy of tasks, so one read of HubSpot gets them, with the 10-second limit that First calls uses. If HubSpot is slow, the summary goes without them and says so.
  - **One request for a person and a week.** The form has one line for the week, then for each meeting its id, what it's about, one suggestion, and the ids of the facts behind them. An id we didn't give is refused. Each line passes `check_lines` against that meeting's own facts. A suggestion with no source is thrown out.
  - **With the switch off, or when AI fails,** code's own lines show: the title, the last contact and the pre-read's state.
  - **Written again:** the booking hook and the meetings refresh mark the week as changed when its fingerprint differs: the meetings, their times, and what they're about. The pre-read's state isn't in it, because the panel shows that live. It's written 3 minutes after the last change, at most 4 times a day. If the server restarts first, the page says "Meetings changed since this was written."
    - The refresh's hook gets no app today, so it can't start any work. It gets one (`core/hubspot/connection.py` has it).
    - `meeting_booked.py` stops early while pre-reads are off. The mark comes before that.
    - The refresh runs when someone opens Meetings, Home or this page, every 15 minutes at most. So a change made in HubSpot itself can take that long to be seen.
  - **The routes:** `GET /companies/week-summary` (free), and `POST /companies/week-summary` for "Write it again" (6 a day for one person). `/companies/meetings/summary` is already Home's count.
  - **The job** starts each weekday at 6:40 am, and on a Friday also writes next week's. It waits until "What we promised" has ended, 10 minutes at most, so it reads the new promises. It starts off.
  - **Done when:** tests show a wrong number, an unknown id and a made-up date thrown out; five quick changes cause one rewrite; the page's read never asks AI; the demo site writes one with its stand-in.

- [x] **T2-7. The summary on the screen.** (New F `apps/calendar/week-summary.tsx`; F `components/panel-frame/panel-frame.tsx`, `bottom-sheet/bottom-sheet.tsx` and `ai-working/`, used as they are.) Choices 18 and 19.
  - "Summary" sits at the top, beside "Book a meeting". It opens a side panel on a laptop, and a sheet on a phone.
  - It shows the week's line, then each meeting with its time, company, what it's about, the suggestion, the sources as links, and the meeting's one next button.
  - "Written by AI at 6:41 am" uses the app's own AI mark.
  - **Done when:** it opens with no wait when it's written, shows code's lines while AI writes, and says so when meetings changed. Built, waiting for a look.

- [x] **T2-8. The booking form: what it's about, and the platform.** (B `apps/calendar/booking.py`, `booking_schemas.py`, `draft.py`, `microsoft.py`, `connect.py`, `api_connect.py`, `schemas.py` and `brief.py`; B `core/booked_meetings.py`; B `apps/companies/meeting_booked.py` and `meeting_form.py`; F `apps/calendar/booking/booking-card.tsx`, `booking-flow.tsx`, `brief-panel.tsx`, `start.ts` and `words.ts`; new F `apps/calendar/booking/platforms.tsx`; B `tests/calendar/microsoft_fake.py` and `demo/outlook.py`.) Choices 20 to 24.
  - **What it's about:** a box of up to 1,000 characters. With "Add it to the invite" off, it goes to the brief, the pre-read's draft and the summary, and not into Outlook or the HubSpot meeting. With it on, it's added to the invite's text, and the card shows the invite as the client will see it.
    - The card says "Private notes never go in the invite." today. That line becomes "Your call notes never go in the invite.", so the two don't disagree.
  - **Teams:** `create_event` also sends `isOnlineMeeting` and `onlineMeetingProvider` (`teamsForBusiness`). The join link comes back in `onlineMeeting.joinUrl` and is saved. `EVENT_FIELDS` asks for `onlineMeeting` too. The list of permissions doesn't change, and its test stays.
  - **No link came back:** the server reads the event once more. Then the message says so, with "Open in Outlook" (the booking already keeps that address).
  - **Can this account make Teams meetings?** One read of the Outlook calendar's allowed platforms, when someone connects and once a day after that. It's kept on the connection (`teams_ok`), and `GET /calendar/connection` says it. So the card knows before you pick, with no wait.
  - **Zoom and Google Meet:** the pasted link goes into the invite's place and text. It must start with `https://`. If its address isn't the platform's own, a quiet line says so, and you can still book.
  - **An online booking from elsewhere** that names no platform (like the Strategy meeting's "A head start") gets Teams. That is filled in before the same-booking check (`same_details`), so sending it again still finds the first one.
  - **The same booking sent twice** still books once: the new parts are compared too.
  - **Move:** it sends the time and the place, and never the invite's text, so the Teams part stays whole.
    - An office meeting moved online to Teams also asks Outlook for a link. For Zoom or Google Meet, the pasted link goes into the place.
    - A move can be cut off halfway, and "Finish" ends it later. So the saved change holds the platform and the link too. Today "already done" means only "the same times" (`move_once`), so it also compares the place and the platform. Else a meeting moved online at the same time would be lost.
  - **Join** shows in the meeting's panel, in Table, on Board and in the brief, for your own meetings.
  - **Done when:** tests cover a Teams link, no link, an account that can't make one, a pasted link, a bad link, a move each way, a move online at the same time that is cut off and finished, and a repeated send. The invite's text holds "What it's about" only when the switch is on. A page opened before the deploy can still book. Built, waiting for a look.

- [x] **T2-9. "Speak it".** (B `apps/companies/assistant_form.py`, `assistant_bookings.py`, `assistant_schemas.py` and `api_assistant.py`; F `apps/calendar/booking/booking-card.tsx` and `start.ts`; F `apps/assistant/card/booking-said.ts`; F `apps/companies/call-notes/mic/mic-card.tsx`, used as it is.) Choice 25.
  - The Assistant's command answer gets two more parts: what the meeting is about, and the platform. So "Book Jo at Sample Logistics on Tuesday at 10 on Teams, about the test fit" fills the whole form, in the Assistant too. Today the Assistant hears "Teams" and keeps only "online" (`booking-said.ts`).
  - From the form, the request says "this is a booking" (a new field in `assistant_schemas.py`, which refuses unknown ones). So words like "call" can't turn it into a call log.
  - **On a laptop,** the button opens the mic card that Log call uses. **On a phone,** it opens a small box with the keyboard, because the keyboard's own mic does the typing there, as in Log call. "Fill it in" then reads the words.
  - Anything it heard but couldn't place goes into "What it's about", so nothing is lost.
  - If it isn't sure who you mean, it asks with the same choices as the Assistant ("Which Jo?").
  - **Done when:** 20 spoken lines, written as tests with the stand-in, fill the right boxes. Nothing is ever sent by the mic. What you typed stays unless you said that part. Built, waiting for a look.

- [x] **T2-10. Click a time, and deals with no next meeting.** (F `apps/calendar/week.tsx` and `index.tsx`; new F `apps/calendar/no-next-meeting.tsx`; F `apps/calendar/at-a-glance.tsx`; B new `apps/companies/deals_no_meeting.py`; B `apps/companies/api_deals.py`; B `core/own_bookings.py`; B `apps/calendar/own_bookings.py`, `times.py` and `free_times.py`.) Choices 26 and 27.
  - A click on an empty time in Day or Week opens the form at that half hour. A time in the past doesn't open it.
  - The list reads our own copy: your open deals, minus those whose company has a meeting ahead, and those with a booking or a next activity of their own. Our copy of a meeting holds no deal, only its company.
  - One read of Outlook gives up to 5 free times, one for each deal. The hook gives 3 today, so it takes how many to give. Without Outlook, the list still shows, with "Connect Outlook" in place of "Book".
  - The top line gets its fifth fact, for people with the Deals tick (choice 17).
  - **Done when:** tests show a deal leaves the list as soon as its meeting is booked. The list asks Outlook once at most. Built, waiting for a look.

- [x] **T2-11. Part 2's check.**
  - `review-agent`: `flow-trace` on the three looks and on a booking with each platform; `security-check` on join links, on "What it's about" (it must not reach the client while the switch is off) and on the summary's instructions.
  - `simulator-agent`: a BD rep's Monday, a manager looking at the team, someone with no Meetings tick, someone with no Outlook, and a phone.
  - New script `engine/frontend/scripts/calendar-views.js`: each look and time at each screen size, in light and dark, with a screenshot.
  - **Done when:** every finding is fixed or written down with a reason.

### Part 3: The Assistant

- [x] **T3-1. Try again (no AI).** (B new `apps/companies/try_again.py` and `api_try_again.py`; B `apps/companies/api.py`; F `apps/companies/call-logs/index.tsx`, `params.ts`, `prefetch.ts` and `words.ts`; new F `apps/companies/call-logs/try-again.tsx`.) Choices 31 to 33.
  - A new tab in Call logs, `?tab=try-again`, with a count. It's always your own calls. Someone with no HubSpot user sees the app's usual words for that.
  - **The rules are pure functions:** who is on the list, how many tries in a row, which parts of the day were tried, the next part to try, and the order. Each has a table of test cases.
  - **The client's city** comes from the company's city in HubSpot, or else from its state. `CITIES` in B `core/claude/place.py` has each capital's time zone. A small new table turns a state, like VIC, into its capital. Without either, it's Melbourne time, and the row says so.
  - **How new it is:** the answer says up to when HubSpot's own calls are in our copy (`core.hubspot_syncs`). A call sent from Contour is in the copy at once.
  - **Calls not sent yet count too.** A call that waits in To confirm isn't in the copy. So the list also reads your own `call_notes`, as Today's count does, and each call counts once (`merge_calls` in B `core/bd_counts.py`). Else it would show someone you rang this morning.
  - Call notes in our copy can hold an email or a phone number, so what the row shows from a note goes through B `core/scrub.py` first.
  - "Later" opens the app's own task form. "Stop trying" saves at once, with Undo.
  - J, K and Enter work as on the other lists. Call logs now has four tabs: on a 360px phone they wrap to two rows, and don't slide sideways.
  - **Done when:** the made-up calls give the expected list, in order, for a morning in Melbourne and the same moment in Perth. A connected call, a booked meeting and a wrong number each take a person off. The page answers within 0.3 seconds on the big made-up database (**TBC**). Built, waiting for a look.

- [x] **T3-2. Compare with last week (no AI).** (B `apps/companies/weekly_week.py`, `weekly_service.py` and `api_weekly.py`; B `core/dashboard_facts.py` and `apps/dashboards/weekly.py`; F `api/hooks/weekly-reports.ts`; F `apps/assistant/weekly/report.tsx` and `words.ts`; F `apps/dashboards/team-weeks.tsx`.) Choice 34.
  - **A week that is still going:** count both weeks up to our last copy of HubSpot (`count_week` twice, with a "now" 7 days apart). Calls logged in HubSpot after that copy aren't here yet. Counting up to this minute would look like a drop.
  - **A finished week:** compare the two whole weeks.
  - **"Deals moved" isn't compared.** Our copy keeps only a deal's newest stage. So a deal that moved last week, and again this week, counts only for this week.
  - **A week with no report yet** shows its numbers and its comparison too. Today the page shows numbers only once there's a report, which is on Friday.
  - One line under each of the other three numbers. The same number says "the same as last week". It says nothing on a Monday, because our copy holds no day of this week yet. It also says nothing for a week before the person started.
  - **The team's page** compares the team's total only. It reads Reporting's own route, which asks for the BD pipeline tick. So its numbers go through `core/dashboard_facts.py`.
  - **Done when:** tests cover a Monday morning, a Friday, a finished week, a first week, a week with no report, and the weeks when the clocks change (4 April 2027 and 3 October 2027). Built, waiting for a look.

- [x] **T3-3. What we promised.** (B new `apps/companies/promises.py`, `promises.md`, `promises_store.py`, `promises_job.py` and `api_promises.py`; B `apps/companies/app.py`, `api.py`, `ai_tasks.py`, `api_notes.py`, `note_batch.py` and `meeting_form.py`; B `core/apps.py`, `core/booked_meetings.py` and `apps/calendar/follow_up.py`; B `demo/claude.py`, `demo/jobs.py` and `demo/guard.py`; F new `apps/companies/promises/`; F `apps/companies/meetings/meeting-row.tsx` and `meetings/pre-read/`; F `apps/calendar/booking/brief-panel.tsx`.) Choices 35 and 41.
  - **What it reads,** for a company with a client meeting in the next 7 days, up to 90 days back:
    - the notes of calls where someone picked up, and of meetings that were held;
    - what was written under "How did it go?".
  - It also reads each note right after someone sends it, whatever the company.
  - **Each note is read once** (`promise_reads`), under HubSpot's own id. A call sent from Contour is in two of our tables, so without that it would be read twice.
  - **"How did it go?" needs a small new hook.** Its words go to HubSpot as a note, and our copy holds only calls and meetings. So Calendar hands the words to Companies when it sends them. One project can't import another. T3-4 uses the same hook.
  - **After a send,** the sender tells the other parts only the company's id today. It gives the note's id too.
  - **The form:** for each promise, its words (160 letters at most), whether it's ours or theirs, the day it names, and the words in the note that show it. Code keeps only ours, checks that those words are in the note, and works out the day with the app's own date reader. It never invents a day.
  - **Joined to a task by code:** first a task made from the same note, then a task on the same company with close words and a later date.
    - We keep no copy of tasks. So the job asks HubSpot for them (B `core/hubspot/tasks.py`), with First calls' 10-second limit, and saves each task's state with its promise. "Looks done" follows that state.
  - **The buttons:** "Done", "Make it a task" (the app's own task form), "Not a promise". Each has Undo.
  - **Where it shows:** the meeting's row ("2 promises"), the top of the pre-read, and the brief (3 at most). Anyone with the Meetings tick can see them. Only Contour's own people do: nothing goes to the client.
  - The job runs each weekday at 6:35 am, before the summary. It starts off.
  - **Done when:** tests show a made-up quote and a made-up day thrown out, one call in two tables read once, a promise joined to its task, HubSpot too slow for the tasks, and words in a note that try to give orders being ignored. Built, waiting for a look.

- [x] **T3-4. Thank-you email.** (B new `apps/companies/thank_you.py`, `thank_you.md` and `thank_you_store.py`; B `apps/companies/app.py`, `api_meetings.py`, `api_notes.py`, `note_batch.py`, `ai_tasks.py` and `ai_work.py`; B `demo/claude.py` and `demo/guard.py`; F `apps/deals/email.tsx` moved to a shared F `components/email-draft/`; new F `apps/companies/meetings/thank-you.tsx`; F `apps/calendar/booking/follow-up-panel.tsx`.) Choices 30 and 36.
  - **When it's written:** in the background, right after a held meeting's notes are sent, or "How did it go?" is answered with "held" (T3-3's hook). It has no job. Not for a no-show or a cancelled meeting, and not more than 3 days after the meeting.
  - **The form:** what was agreed, the next steps, and one line of thanks. Each comes from a fact in that meeting's notes. Code adds the greeting, the sign-off and the sender's name, as B `apps/strategy_meeting/head_start.py` does.
  - **What it must not say:** our view of the client, price talk, another client, or a competitor. Code looks for money and for other company names, and takes that line out. The person still checks it.
  - **The shared email part:** Deals' own is tied to a deal today: its task form, and one of its lines. The shared one gets both from the page that shows it.
  - **The buttons:** "Copy the email" and "Make it a task". The guest's address isn't shown or copied, as on a deal's email.
  - **Done when:** tests show each banned kind of line taken out, a changed draft kept, and no draft for a no-show. Deals' email works as before. Built, waiting for a look.

- [x] **T3-5. Plan my day.** (B new `apps/companies/day_plan.py`, `day_plan.md`, `day_plan_store.py`, `day_plan_job.py` and `api_day_plan.py`; B `apps/companies/api.py`, `app.py`, `ai_tasks.py` and `ai_work.py`; B `core/hubspot/tasks.py`, used as it is; B `core/own_bookings.py` and `apps/calendar/own_bookings.py`; B `demo/claude.py`, `demo/jobs.py` and `demo/guard.py`; F new `apps/assistant/tasks/plan-my-day.tsx`; F `apps/assistant/tasks/index.tsx`.) Choices 37 and 41.
  - **Your tasks come straight from HubSpot,** because we keep no copy of them: the ones that are late or due today, 15 at most, in the page's own order. First calls' 10-second limit holds here too. If HubSpot doesn't answer, the plan shows your meetings and the gaps, and says that the tasks are missing.
  - **Code finds the gaps** between your meetings, in your working hours (Calendar's own settings). Travel time counts, as in free times. This part is pure and tested.
  - **When you're busy** comes from Calendar through its hook: only the start and the end of each event, never its title. Without Outlook, it uses your HubSpot meetings.
  - **What AI gets for each task:** its subject, type and due time, the company's next meeting, the stage of its open deal, and the promise it keeps. So a reason like "You promised an answer by today." has a fact behind it.
  - **AI picks the order** by the tasks' ids, with a reason of 90 letters at most. An unknown id is refused. Code puts the tasks into the gaps. With the switch off, code's own order shows, and the page says so.
  - It shows at the top of Tasks, folded after you've seen it once. "Move to tomorrow" and "Log a call" are the page's own actions.
  - "Plan the rest of my day" makes it again from now, 6 times a day at most.
  - The job runs each weekday at 6:55 am. It starts off.
  - **Done when:** tests cover a full day, an empty day, a day off, tasks that don't fit, a task finished after the plan was made, and HubSpot not answering. Nothing in HubSpot changes without a press. Built, waiting for a look.

- [x] **T3-6. Fills itself in.** (B `apps/companies/weekly_report.py`, `weekly_week.py`, `weekly_store.py`, `weekly_service.py`, `weekly_jobs.py`, `api_weekly.py` and `app.py`; B new `apps/companies/weekly_fill.py` and `weekly_fill.md`; B `demo/claude.py`, `demo/jobs.py` and `demo/guard.py`; F `apps/assistant/weekly/report.tsx`, `rules.ts`, `use-answer.ts`, `answer-field.tsx` and `words.ts`; F `apps/dashboards/team-weeks.tsx`.) Choices 38 and 41.
  - **Each weekday at 5:00 pm** it reads the week's notes that it hasn't read yet, and adds to the three answers, in `so_far`. That isn't only today's: a call logged in HubSpot itself reaches us the next morning. A week's note has no id today (`WeekNote`), so it gets one, and `so_far` keeps the ids it has read.
  - **The first fill of a week makes its row,** as `ready`, with the questions and the numbers. `add_drafting` isn't for this, because it marks a report as being written right now.
  - **A box counts as untouched** while it holds what AI last put there. An empty box that AI never filled counts too. A box that you cleared doesn't, so it stays empty. AI writes only in untouched boxes. For the others, its lines wait beside the box with "Add".
  - **It doesn't use up Friday's draft.** Today that draft runs only when AI hasn't written the report yet (`ai_written`), so the daily lines don't set it. Friday's draft then follows the same "untouched" rule.
  - **A report now starts on Monday. So check these five:**
    1. Today, the reminder and the email: nothing before Friday at noon, as now.
    2. The page opens on last week's report while that one isn't sent. Today it opens on the newest one that isn't sent, which would now always be this week's.
    3. "Draft it now" stays on a week that holds only daily lines. Today it goes away once a report exists.
    4. "Send my report" before Friday at noon asks once: "The week isn't over. Send it now?"
    5. The team's page says "Not due yet" until Friday at noon, and "Not sent" after it.
  - The daily lines carry the same AI mark as Friday's. Today the mark looks only at Friday's lines.
  - **Done when:** tests cover a box typed on Tuesday, a box cleared on purpose (it stays empty), a sent report (it doesn't change), a day missed, a note that came a day late, and Friday's draft after four filled days. Built, waiting for a look.

- [x] **T3-7. Team summary.** (B new `apps/companies/team_summary.py` and `team_summary.md`; B `apps/companies/weekly_jobs.py`, `weekly_store.py`, `weekly_service.py`, `api_weekly.py` and `ai_tasks.py`; B `core/dashboard_facts.py`, `apps/dashboards/weekly.py` and `apps/dashboards/api.py`; B `demo/claude.py`, `demo/jobs.py` and `demo/guard.py`; F `api/hooks/weekly-reports.ts` and `apps/dashboards/team-weeks.tsx`.) Choices 39 and 41.
  - **It's read through Reporting's own route,** like the team's weeks. Companies' routes ask for a Companies tick, and would refuse someone who has only the BD pipeline tick.
  - It reads sent reports only. Each line in the answer names the reports it comes from, by id. A line with no report is thrown out.
  - It runs on Mondays at 10:55 am, and again when a late report is sent (at most once an hour). The send isn't given the app today, so it can't start any work. It gets it.
  - It needs 2 sent reports or more. It says how many: "From 7 of 9 reports."
  - **Done when:** tests show an unsent report never read, a made-up number thrown out, and someone without the BD pipeline tick refused. The Monday email is the same as before. Built, waiting for a look.

- [x] **T3-8. Call tips.** (B new `apps/companies/call_tips.py`, `call_tips.md`, `call_tips_job.py` and `api_call_tips.py`; B `apps/companies/api.py`, `app.py` and `ai_tasks.py`; B `demo/claude.py`, `demo/jobs.py` and `demo/guard.py`; new F `apps/companies/call-logs/my-tips.tsx`; F `apps/companies/call-logs/history.tsx` and `words.ts`.) Choices 40 and 41.
  - **Code picks the best calls:** connected, with a note, and followed by a meeting with that company within 21 days, or by a deal there that reached an open or a won stage within 30 days (`stage_entered_at`). HubSpot marks won and lost deals alike as closed, so B `core/hubspot/deal_stages.py` says which are won. A lost deal never makes a "best call".
  - **AI names up to 3 habits** that the best calls share, each with the ids of the calls that show it. Code checks that each id is one of yours, counts them, and writes the number itself.
  - It's one folded line at the top of History: "What your best calls share". A fifth tab would crowd a phone.
  - **Only the person can read it.** An admin can't either: the route answers only for yourself. Admin → Data shows who and when. The log of AI requests keeps none of its words.
  - **Done when:** tests cover too few calls, an unknown id, a lost deal, a habit seen in only one call (it's left out), and another person's request (refused). Built, waiting for a look.

- [x] **T3-9. Part 3's check.**
  - `review-agent`: `flow-trace` on a promise from the note to the brief, and on a thank-you email; `security-check` on who can read a tip and a team summary, and on notes that try to steer the AI.
  - `simulator-agent`: a rep's whole day on a laptop and on a phone: plan, try again, log a call, a meeting, the email, the weekly report. Then the same day with every AI switch off.
  - **With both parts built (or the two lanes joined), check what crosses them:**
    - the week's summary waits for What we promised (T2-6), with a test;
    - the summary and the brief show an open promise;
    - Plan my day keeps clear of a new booking;
    - "How did it go?" on Board starts the thank-you draft.
  - Run every new job once with the stand-ins, and on the demo site (`tests/demo/test_quiet.py`).
  - Add the seven helpers to `engine ai-check` (B `core/ai_check.py`, B `apps/companies/ai_check.py`), for M1. Today it tries each task with five setups on 10 samples. Add a choice for "this task's own setup, 5 samples", so M1 sends 35 requests, not 350. Its samples come from the laptop's own copy. Plan my day and Team summary use made-up ones, because the laptop has no tasks and may have no sent reports.
  - **Done when:** every finding is fixed or written down with a reason. The Log marks Stage A's last commit.

### Going live with Stage A

- [ ] **M1. Merge** (`merge v41`, at the laptop).
  - **Joined into `master` and pushed on 3 Jan 2027, from the cloud, on Al-khair's word.** The checks below are still open, for the laptop.
  - In `Documents\contour`, on `plan-v41`: `uv sync`, `npm ci`, then the checks a cloud session can't run: the full backend tests with the memory model (in parts, because the laptop is short of memory) and `npm run build`.
  - The migration on the laptop's own `leadfinder_v41`: up, down and up again.
  - **Free checks on real data** (read only, numbers only): how many people Try again lists, how many deals have no next meeting, and how long the new reads take.
  - **Paid, on Al-khair's word, about US$5 at most:** each of the seven helpers on 5 samples (`engine ai-check`, 35 requests), and 20 spoken lines for the booking form. Al-khair reads the answers. Write the real costs in "What it costs".
  - Run the `merge-check` skill. Then `master` moves to `plan-v41` by fast-forward. **No push.**
- [ ] **M2. Deploy** (`deploy v41`, at the laptop).
  - Push `master`. It updates the live site and the demo site. Not during the 6:00 am HubSpot copy, because the new index and columns lock their tables for a moment.
  - Check both sites: the deploy is active, `0058` ran, and these open: Today, Calendar in all three looks, Call logs, the weekly report and Admin → Settings.
  - **If you must go back:** push a revert that keeps two things: `0058`'s file, and the new tables' names in B `demo/reset.py`.
    - Each deploy runs the migrations first, and it stops when the database holds one that the code doesn't have. The tables can stay, because older code ignores them.
    - The demo site's nightly reset empties a fixed list of tables. The database refuses that when a table that isn't on the list links to one that is.
    - DigitalOcean's own Rollback starts older code without `0058`'s file. Nobody has tried it here (**TBC**), so don't count on it.
  - Once live is checked, delete `plan-v41` and its lanes, here and on GitHub.
- [ ] **M3. Switch on, and look** (at the laptop, each line on Al-khair's word).
  - Al-khair looks at each screen marked "waiting for a look", and first at the glitch beside the menu, on the real screen.
  - With the Microsoft app approved: connect one Outlook, then book one Teams meeting with an address of Al-khair's own, on a test company. Check the link in the invite, the meeting in HubSpot and the event on the week. Then move it, and cancel it.
  - Before the first helper goes on, raise the jobs' lane from 1 to 3 (`claude_jobs_concurrency`). PLAN-V40's M3 asks for it too. It isn't a spending limit: it lets more jobs ask Claude at the same time in the morning.
  - Switch the helpers on one at a time, in this order: What we promised, the week's summary, Thank-you email, Plan my day, Fills itself in, Team summary, Call tips. Each has its switch in Admin → Settings, and its job in Admin → Schedules (Thank-you email has no job). Look at one morning's results and the cost before the next one.
- [ ] **M4. The docs.**
  - `engine/DESIGN.md`: Today's tiles, Calendar's looks, the booking form, the platform icons and the new tabs.
  - `engine/AGENTS.md`: the map, the new routes, helpers, jobs and hooks. Fix the line that says every newsletter starts off: both are on in `outlets.yaml`, and only their job starts off.
  - The root `AGENTS.md`'s line for this plan, and the AI Brain.

## Stage B: News

### Part 4: News, its look and its ground

- [x] **T4-1. The clickable mockup. Then stop.** (New `design/prototypes/news/`, with a `README.md`. No app code.) Choices 44 and 47 to 54.
  - Make the branch `plan-v41-news` ("How to work this plan" says from where).
  - One page that opens in a browser on its own, with made-up names, drawn covers and free-licence pictures (the README lists each one's licence). It uses the app's real colours, fonts, spacing and buttons, so it looks like Contour HQ.
  - **It shows:**
    1. the front page on a laptop and on a phone, in light and dark;
    2. two versions of the big story, so Al-khair can pick: the photo beside the words, and the photo across the page with the words under it;
    3. the five designs (Big news, Win, Welcome, Event, Must read);
    4. a project's page with the before-and-after slider working;
    5. a client story with "I'll take this one", "Dig deeper" and "Do you know someone?";
    6. writing an announcement, with the design changing as you type;
    7. the office screen, with Pause;
    8. a quiet day, with one story and "You're all caught up."
  - If Al-khair wants to show it to someone, it can also be a private page on claude.ai.
  - **Done when:** every button on it does something you can see, it passes `design-review`, and it's pushed. **Stop here.** Al-khair looks, and says what to change. Write the picks in the Log. Nothing below starts until Al-khair says `implement v41 news`.

- [ ] **T4-2. The design rules for News.** (`engine/DESIGN.md`; F `styles/index.css` and `styles/tokens.css`; F `test/design-rules.ts`; F `auth/contour-lines.ts` moved to a shared F `components/contour-lines/`; F `auth/brand-panel.tsx`; `engine/frontend/scripts/email-header.js`.) Choice 44.
  - Take `master` into `plan-v41-news` first, and run S0's checks again. Keep the ticks and the Log from both sides of this plan.
  - A "News" part in DESIGN.md, from the version Al-khair picked: the big headline (a new size, `text-hero`), where a photo may go, the designed covers, the five designs, the slider, the office screen, and what moves (each part fades in once).
  - **A new lint rule** (`design-rules.ts`) lets `text-hero` and the covers through in F `apps/news/` only. Today's rule on sizes wouldn't stop the new one. Everywhere else, the old rules hold.
  - The sign-in page's lines are the covers' art, so they move to a shared folder. The script that draws the email's header reads that file by its path, so its path changes too.
  - **Done when:** the rules are written, and the lint fails on a `text-hero` outside News. The sign-in page and the email's header look the same.

- [ ] **T4-3. The News tab, its tick, tables and switches.** (B new `apps/news/`; B `core/db/migrations/versions/0059_v41_news.py`; B `core/config.py`, `core/auth/features.py`, `core/api/access.py`, `core/ai_notes.py`, `core/prefs/service.py` and `core/demo.py`; B `demo/reset.py` and `demo/samples.py`; B `scripts/schema_map.py` and `engine/schema/SCHEMA-0059.md`; F new `apps/news/module.tsx`; F `modules.ts`, `auth/can.ts` and `apps/lead-finder/admin/settings-groups.ts`.) Choices 9, 42, 43 and 46.
  - Follow "How to add a project" in `engine/AGENTS.md`, with `open_to_all=True`. Each route names who may call it:

    | What | Who |
    |---|---|
    | Read News, "Got it", "Done", "I know someone" | Anyone signed in, a Viewer too: `open_page()`. A press writes only the person's own row |
    | The office screen | `open_page()` too. Its answer holds only what everyone may see (T7-4) |
    | See a photo | Anyone who gets its announcement or its story |
    | Write an announcement | `need("news.post", write=True)` |
    | Change it, take it down, remind people, see who has read it | Its author, and the admins |
    | "I'll take this one", "Do you know someone?" | `need("companies.companies", write=True)` |
    | "Hand it back" | The person who took it, and the admins |
    | Close a "Do you know someone?" | The person who asked, and the admins |
    | Read its answers | The person who asked, and the company's owner if they have the Companies tick |
    | The sites page, and the photos for stories | The Platform admin |

  - The rule for an open page says it may show only a person's own rows. Widen its words: or a row that everyone signed in may read, like an announcement.
  - **The tick** `news.post` joins the ticks that only a Platform admin gives, one person at a time (`OPT_IN_FEATURES`, on the server and in F `auth/can.ts`). No department brings it.
  - **The menu** draws a project as a plain link under Home only when its module has one page (F `shell/menu-list.ts`). So News declares only its main page, and comes first in `MODULES`. The form and the sites page are routes of their own, opened from News, behind F `auth/guard.tsx`'s `FeatureGuard` and `PlatformAdminGuard`.
  - **Tables in a new schema, `news`:**

    | Table | One row for |
    |---|---|
    | `posts` | an announcement |
    | `photos` | a photo in two sizes, with its words, credit, licence and topic |
    | `reads` | a person and an announcement: seen, "Got it", task done |
    | `sites` | a website, with its one setting and its permission |
    | `stories` | a story, with its links, its check and its company |
    | `story_marks` | "I'll take this one" |
    | `asks`, `ask_answers` | "Do you know someone?" and who answered |
    | `mornings` | one morning's run: counts, cost and how it ended |

  - **When a person is deleted,** nothing here goes, as for their other past work (PLAN-V37). They just aren't counted any more.
  - Admin → Data lists the new tables (`data_tables`), without the words of an answer to "Do you know someone?".
  - **Three helpers, all off:** `news_find`, `news_check` and `news_editor`. The Morning editor is one task for people, but it has two switches, because finding stories (with web search) costs the most.
  - **Two plain settings:** `news_stories_for_everyone` (off) and `news_screen_account` (empty; T7-4 uses it). Until the first is on, only the Platform admin sees "For you", so the first stories can be checked quietly (M7).
  - **"Company hub" in `PLANNED`** now says only "An onboarding guide for new starters." News is in `MODULES`.
  - These tests pin the lists and change with this step: B `tests/conftest.py`, `tests/core/test_fixtures.py`, `test_contract_routes.py`, `test_auth_api.py`, `test_auth_guard.py`, `test_v29_ticks.py`, `test_v35_ticks.py`, `test_v35_open_page.py`, `test_v31_ai_task_rows.py`, `test_v36_running.py`, `test_demo_projects.py`, `test_ai_notes.py`, `test_config.py`, `test_auth_admin.py`, `test_first_admin.py`, `test_memory_limits.py` and `test_v19_access_passwords.py`, `tests/strategy_meeting/test_ticks.py`, `tests/demo/test_projects.py`, `tests/demo/test_stand_in_answers.py` and `tests/e2e/serve.py`; F `auth/can.test.ts`, `auth/can-hidden.test.ts`, `shell/menu-list.test.tsx`, `shell/phone-home.test.tsx`, `shell/v19-access-passwords.test.tsx`, `apps/lead-finder/admin/people-v35.test.tsx`, `settings-demo.test.tsx`, `shell/open-pages.test.ts`, `open-pages-app.test.tsx`, `home.test.tsx`, `bottom-menu.test.tsx`, `command-order.test.ts`, `api/hooks/auth-open-apps.test.tsx`, and the `module.test` of each project that checks the menu's order.
  - The demo site gets a switch for News, and made-up announcements and stories.
  - **Done when:** the migration runs up, down and up again. Each of the four roles sees News in the menu, right under Home, and only an admin or the Platform admin sees "Write an announcement". The full tests and the demo's tests pass.

- [ ] **T4-4. Photos.** (B new `apps/news/photos.py`; B `core/api/security.py`; F new `apps/news/photo/`; F `apps/finance/claims/receipt.ts`, as the pattern.) Choice 45.
  - The browser always redraws the photo, even a small one, as a JPEG at 1,600px and one at 640px. That removes the place, the camera and the time from the file. Finance's helper keeps the original when it can't redraw it. News refuses that photo, and says to save it as a JPEG.
  - The server takes only a JPEG, by its first bytes, of 5 MB at most (**TBC**). It cuts out any camera or place data that is still in the file (EXIF), and doesn't refuse the photo for it: an iPhone may add a harmless part of its own when it redraws (**TBC**).
  - **The form needs** the words for a screen reader, the credit, and the tick "We may use this photo". A photo with people also says: "Everyone in it is happy to be shown."
  - **The route** answers only someone signed in who gets the announcement or the story that shows the photo. It's the one route whose answer the browser may keep (`private`). Today `SecurityHeaders` in `core/api/security.py` writes `no-store` over every answer, so it gets one named exception, with a test that every other route still says `no-store`. A changed photo gets a new id.
  - The preview in the form uses a `data:` address. The app's own safety rule for pictures (CSP) doesn't allow `blob:`, and this plan doesn't loosen that rule.
  - Each photo has its width and height set, so nothing jumps while it loads. A phone gets the small size.
  - **Done when:** a test photo with a place in it comes out without one, from the browser and from the server. A signed-out person gets nothing, and neither does someone in another department. The CSP test (F `test/csp.test.ts`) is unchanged. Built, waiting for a look.

- [ ] **T4-5. Part 4's check.** `review-agent` with `security-check` on the open page, the new tick and the photo route. **Done when:** every finding is fixed or written down with a reason.

### Part 5: Contour's announcements

- [ ] **T5-1. Announcements.** (B `apps/news/posts.py`, `post_store.py`, `schemas.py` and `api.py`.) Choices 47 to 49, 52 and 54.
  - **An announcement has:**
    - its type, a headline (80 letters), a line (160) and a text (5,000, plain paragraphs);
    - photos, and one button (its words and a link);
    - who it's for (everyone, or some departments), when it starts and ends, "Show it big" and "Show on the office screen";
    - the facts its type needs: an event's day and place, or a welcome's name and role. A Win can be a project: its size, weeks and city, the people who worked on it, and which photo is before and which is after.
  - A link is a page of this app or an `https://` address. The text is shown as text, never as HTML.
  - **For some departments only:** it can't be marked for the office screen. Someone with no department gets only what is for everyone.
  - **The routes:** the front page, one announcement, older ones, seen and "Got it"; then save, show now, change, take down, remind and who has read it (T4-3 says who may call each). A person only gets what is for them, and only once it has started.
  - Saving keeps a version number, so two people can't overwrite each other without being told.
  - **Done when:** tests cover each type, a start in the future, an end, a department, a taken-down one, two people changing one at the same time, and each of the four roles on each route.

- [ ] **T5-2. The front page and the five designs.** (F new `api/hooks/news.ts`; F new `apps/news/index.tsx`, `front/`, `designs/`, `prefetch.ts` and `words.ts`.) Choices 47, 48 and 53.
  - The order: the big story, Must read that you haven't read, the other announcements, "For you" (Part 6), then the end.
  - Each design is one part with its own shape. They share the type, the spacing and the buttons. Only one Navy button shows on the screen: the big story's.
  - Each part fades in once, in order, 8 at most. With reduced motion, nothing moves.
  - Until Part 6 is built, "For you" isn't on the page.
  - **Done when:** it matches the mockup that Al-khair picked, at each screen size, in light and dark. It stays under 300 KB of photos before you scroll, on a phone. It still looks good with no photo, one announcement, and a very long headline. Built, waiting for a look.

- [ ] **T5-3. A project's page, with before and after.** (F new `apps/news/project/`.) Choice 50.
  - The slider is two photos in one box, with a handle. It's a real range control, so the arrow keys move it and a screen reader says "Before" and "After". A finger can still scroll the page up and down on it.
  - Under it: the three facts, the story, and the people who worked on it.
  - With only one photo there's no slider.
  - **Done when:** it works by mouse, finger and keyboard, and two photos of different shapes still line up. Built, waiting for a look.

- [ ] **T5-4. Write an announcement.** (F new `apps/news/write/`; F `apps/companies/call-notes/note-mic.tsx` or the app's own dictation, used as it is.) Choices 43, 47, 51 and 52.
  - You pick a type, and only its boxes show. Beside them is the real design, changing as you type. On a phone it's a second tab.
  - The mic types into the box you're in. No AI. Which voice tool to use comes with News' own answer, because today's route for it needs a Companies tick.
  - "Show it now" asks once: who will see it (with how many people that is), and from when. A draft is saved as you go.
  - **Done when:** each type can be written in under 2 minutes in `simulator-agent`'s try. A lost connection loses nothing. Someone without the tick can't reach the page or its routes. Built, waiting for a look.

- [ ] **T5-5. "Got it", and who has read it.** (B `apps/news/reads.py` and `today.py`; F `apps/news/readers.tsx`.) Choice 49.
  - "Got it" is one press, and it stays pressed. It counts people who have an account and are meant to see it.
  - The author and the admins see two lists: who has, and who hasn't yet. "Remind the others" moves the item up on Today (or on Home, for someone without Today), and it then says "Reminder from Priya". Once a day at most.
  - **Done when:** tests show a new person counted, a deleted person left out, and only the author and admins seeing the lists. Built, waiting for a look.

- [ ] **T5-6. Home, Today and the number in the menu.** (B `apps/news/today.py`; F `apps/news/module.tsx`, `home-card.tsx` and `summary.tsx`.) Choices 46 and 54.
  - The number beside News counts the announcements of the last 30 days (**TBC**) that you haven't seen. It goes when you open the page. It's the menu's own count, as Call logs has.
  - Home gets one card: the big story's headline and its small photo.
  - **On Today,** a Must read goes in "Waiting on you", through the app's own hook (`today_items`). T7-1 to T7-3 add the other three kinds of choice 54.
    - Today shows 5 lines there at most, from every project. So two Must reads are one line with a count.
    - A line holds 140 letters. A longer answer shows in full on the page that it links to.
  - **Done when:** the number, the card and the page always agree, and none of them slows Home (no new request before Home shows). Built, waiting for a look.

- [ ] **T5-7. Part 5's check.** `review-agent` with `flow-trace` on an announcement from the form to a reader, and `design-review` beside the mockup. `simulator-agent`: an admin who writes one on a phone, and a person with no ticks who reads it. **Done when:** every finding is fixed or written down with a reason.

### Part 6: Stories for you

- [ ] **T6-1. The sites, each with one setting.** (B `apps/news/sites.py` and `photos.py`; F new `apps/news/sites/`.) Choices 55 to 57 and 65.
  - A page for the Platform admin only: each site's name, address, feed, topics, on or off, its setting, when it was last read, and its last problem in plain words.
  - "Text allowed" can't be picked without the date of the permission and its words. "Photos allowed" shows as "Not built yet".
  - "Try it" reads the feed once and shows what it found, before the site is switched on.
  - An address must be `https://` and public. The app's own reader checks that already (B `core/sources/newsletters/read.py`).
  - It starts with SmartCompany and Startup Daily. Their stories come from `core.newsletter_items`, so nobody reads them twice. "Off" here takes them out of News only. The Lead Finder still reads them.
  - **Any site can be added as off,** also one with no feed. The web search, the client news and the page then leave it out. So if a site complains, one switch is enough.
  - **Photos for stories:** the same page holds our own and free photos for each topic, each with its credit and its licence.
  - **Done when:** tests cover a private address, a broken feed, a feed that never ends, a setting without a permission, a photo without a licence, someone who isn't the Platform admin, and a site that is off and comes in by the web search or as client news. Built, waiting for a look.

- [ ] **T6-2. Find and join.** (B new `apps/news/find.py`, `find.md`, `topics.yaml`, `company_match.py` and `join.py`; B `core/apps.py`, for a small new hook that gives client news; B `core/news_search.py`, used as it is; B `apps/companies/app.py` and `apps/strategy_meeting/app.py`.) Choices 55, 58, 60 and 63.
  - **From the feeds:** the new items since the last morning that finished, 7 days back at most. So a Monday reads the weekend too. One request turns them into our own headline and one sentence each, and drops what has nothing to do with Contour's work.
  - **By web search:** up to 3 requests with at most 4 searches each, from general topics in `topics.yaml` (new offices and moves, big leases, workplace design, safety and building rules). No company name from HubSpot is in it. It leaves out the sites that AI never reads, and each site that is off. The search knows that it's in Australia, as the Lead Finder's does.
  - **For each story** it gives our headline and sentence, the link, the day, one kind of news, and the company's name, website and city when the source says them.
  - **Match:** code looks the company up in our copy of HubSpot. This match is News' own, and stricter than `match_company`. That one counts an unknown city as the same city, and picks one of two companies with the same name. The Lead Finder needs it that way, so it doesn't change. Here, a name counts only when one company alone has it, and both cities are known and the same.
  - **Join,** after the match: two stories are one when they share a link, or a company and a kind of news within 7 days. For stories with no company, the Morning editor says which are the same (T6-4). The joined story keeps each link, 3 at most on the page.
  - **Client news that Contour already found** comes through the new hook, straight from our tables. It skips Claude, and code writes its headline (choice 63). My accounts and the Strategy meeting each have their own list of kinds (growth, leader, merger and office; lease, move, hiring, funding and new leader). `join.py` turns both into News' own list. Without that, one event would show twice.
  - **Done when:** tests show three versions of one story joined, a public story joined with our own client news, two different stories about one company kept apart, two companies with one name, a company with no city, a Monday after a missed Friday, a blocked site left out, and nothing from HubSpot in any request.

- [ ] **T6-3. The Fact checker.** (B new `apps/news/check.py` and `check.md`; B `core/claude/client.py`.) Choice 59.
  - **A story from a feed:** the source is the headline and the short summary in the feed. One short request asks: do our words say only what the source says? Yes or no, and which words.
  - **A story from the web search:** one request reads the story's page and answers the same question. It gets one address and may open one page, cut at 20,000 tokens. At most 12 pages are read a morning (**TBC**).
    - Code uses only text that came from the story's own address. Claude could follow a link on the page, and that text proves nothing.
    - A PDF comes back as a file, and isn't cut. So code doesn't send an address that ends in `.pdf`, and a PDF counts as a page that can't be read.
    - Our client can't do this yet: it always sends the search tool too, and it drops the page's text. So it gets two small changes. A request may read a page without searching, and the answer hands back the page's text. That text stays in memory. It isn't saved or logged.
  - **Then code checks, whatever Claude said:** each number, date, money amount and name in our words is in the source's text. And no 7 words in a row are the same as the source's (a company's name doesn't count).
  - **Left out:** a "no", a failed check, and a page that can't be read. Some sites don't let an AI read them, ask for a login, or draw their page with JavaScript. The morning's record (`mornings`) says how many and why, in numbers.
  - Words in the source that try to give orders are only text. The form has room for a yes, a no and the words, and for nothing else.
  - **Done when:** ten made-up stories with one wrong fact each are all left out, and ten right ones all stay. Tests also cover a page that can't be read, a PDF, text from another address, copied words, and a log with none of the page's text in it. The Lead Finder's own searches send the same request as before.

- [ ] **T6-4. The Morning editor, and its job.** (B new `apps/news/editor.py`, `editor.md` and `jobs.py`; B `apps/news/app.py` and `ai_tasks.py`; B `demo/claude.py` and `demo/jobs.py`.) Choices 41, 58, 61 and 66.
  - One request for the day's checked stories (30 at most). For each: how much it matters to an office fit-out business (1 to 5), its topic, one plain reason, and whether it's the same story as another one. It doesn't change the checked words.
  - Code keeps up to 20 with a 3 or more. A quiet day shows fewer, or none. It never fills up with weak stories.
  - The job runs each weekday at 6:45 am. If a step fails, the page keeps yesterday's stories and says from when they are. Each step asks its own switch and limit first. The job also deletes stories older than 90 days.
  - **Done when:** a whole morning runs with stand-ins, in tests and on the demo site. With all three switches off, the page shows announcements and the client news that Contour already has.

- [ ] **T6-5. Who sees what.** (B new `apps/news/for_you.py`; B `core/hubspot/owners.py`, used as it is.) Choices 60, 62 and 63.
  - Pure rules, in the order of choice 62, over our own tables. Each picked story carries its reason in words.
  - "Your team" is the same as in Meetings' "My team": your HubSpot teams (`teams_of`).
  - Without the Companies tick, a story about a company in HubSpot never leaves the server. That holds too when the match isn't sure (choice 60).
  - While `news_stories_for_everyone` is off, only the Platform admin gets any story.
  - It's worked out when you open the page and kept for 10 minutes, so a new meeting counts soon.
  - **Done when:** a table of made-up people and stories gives the expected list for each: a BD rep, a team lead, a designer, Finance, and someone with no ticks. It answers within 0.2 seconds (**TBC**).

- [ ] **T6-6. Stories on the page.** (F new `apps/news/stories/`; F `apps/research/`, for the Research button.) Choices 57, 60, 64 and 65.
  - A story shows its picture, our headline, our sentence (client news has none: choice 63), its reason, the site's name with a link (or three), and its day. The link is the app's own (F `components/source-link.tsx`), which opens in a new tab.
  - **One main button each:** "Read it" on a public story, and "I'll take this one" on a client story (Part 7; until then, "Read it"). "Dig deeper" and "Do you know someone?" are quiet links beside it. "Dig deeper" asks first, and says about what it costs.
  - **Done when:** a site on Link only never shows a logo, a photo or a copied sentence, in a test over every part of the page. Built, waiting for a look.

- [ ] **T6-7. Part 6's check.**
  - `review-agent` with `security-check`: what goes to Claude, what a web page can do, the sites page, and client stories for someone with no tick.
  - Add `news_check` to `engine ai-check` with T6-3's 20 made-up stories, for M5. In the tests a stand-in plays Claude, so only this shows that the real one finds a wrong fact.
  - **Done when:** every finding is fixed or written down with a reason.

### Part 7: The features

- [ ] **T7-1. "I'll take this one".** (B new `apps/news/marks.py`; F `apps/news/stories/`.) Choice 67.
  - One press marks it, and everyone who can see the story sees your first name. If two people press at once, the first one has it, and the second is told who.
  - It then offers the app's own task form, filled in, to someone who can use it: a HubSpot user with the Call logs or the Meetings tick. With only the Deals tick, a task needs a deal, and a story has none. Nothing goes to HubSpot until you send it, with the usual 5 seconds.
  - "Hand it back" takes it off. The company's owner gets one item on Today if they have the Companies tick, unless they took it themselves.
  - **Done when:** tests cover two presses at once, handing back, and someone without HubSpot or without those ticks. Built, waiting for a look.

- [ ] **T7-2. "Do you know someone?"** (B new `apps/news/asks.py`; F new `apps/news/asks/`.) Choice 68.
  - Only someone with the Companies tick can ask, from a story. The form says who will see the name.
  - The card on News has the company's name, one button and an optional line of 200 letters. It ends after 14 days (**TBC**), or when the asker closes it.
  - The asker gets the answers on Today, and so does the company's owner if they have the Companies tick. Nobody else can read them, and an email or phone number in an answer is blanked.
  - **Done when:** tests show who can read an answer, and that a card says nothing else about the company. Built, waiting for a look.

- [ ] **T7-3. An announcement with a task.** (B `apps/news/posts.py`, `reads.py` and `today.py`; F `apps/news/write/`, `designs/` and `readers.tsx`.) Choice 69.
  - One thing to do, and a day. Each person gets "Done" on the announcement and one item on Today until then.
  - The author sees "7 of 12 done" and who hasn't. "Remind the others" works as in T5-5.
  - After the day, it stops asking and shows the final count.
  - **Done when:** tests cover a late one, a changed day, and a person who joins after it started. Built, waiting for a look.

- [ ] **T7-4. The office screen.** (F new `apps/news/screen/`; F `router.tsx`; F `apps/assistant/voice/screen.ts`, as the pattern for keeping a screen on; F `pwa/register.ts`; B `apps/news/api.py`.) Choice 70.
  - A full page without the menu, at `/news/screen`. One item at a time, 12 seconds each, with Pause, Next and a thin line that shows the time.
  - **A route of its own** (`GET /news/screen`) gives only announcements marked for the screen and, while `news_stories_for_everyone` is on, public stories. A client's story, one whose match isn't sure, and a "Do you know someone?" are never in its answer, whoever asks. It has no "Got it" and no names of who has read or done something.
  - It asks for news every 5 minutes. If the connection drops, it keeps the last items.
  - **After a deploy** it loads the new version by itself, between two items. The app keeps its old version until someone presses "Reload", so a plain reload isn't enough. The screen first lets the new version take over (`SKIP_WAITING`).
  - Admin → Settings names the office screen's account (`news_screen_account`). "Who has read it" and "7 of 12 done" don't count that account.
  - With reduced motion, the change is a cut.
  - **Done when:** it runs for 30 minutes in a test with a dropped connection and a new version. Its route holds no client story, even for an admin. Built, waiting for a look at 1920 by 1080.

- [ ] **T7-5. Part 7's check.** `review-agent` with `flow-trace` on "I'll take this one" up to the HubSpot task, and `security-check` on the answers and on the office screen's account. `simulator-agent` on a whole morning with News. **Done when:** every finding is fixed or written down with a reason. The Log marks Stage B's last commit.

### Going live with News

- [ ] **M5. Merge** (`merge v41 news`, at the laptop).
  - On `plan-v41-news`: the same checks as M1, with `0059` up, down and up again.
  - **Paid, on Al-khair's word, about US$3, and about US$6 at most.** First, the Fact checker on its 20 made-up stories (`engine ai-check`, 20 short requests, about US$0.10). Then three whole mornings with the real sites and web search. Al-khair reads each story beside its source. Write in the Log what a morning costs, how many stories were left, and how many pages couldn't be read.
  - Count the names in the samples and the mockup against our copy of HubSpot.
  - Run the `merge-check` skill. Then `master` moves by fast-forward. **No push.**
- [ ] **M6. Deploy** (`deploy v41 news`, at the laptop).
  - Push `master`. Check both sites: the deploy is active, `0059` ran, News opens for each role, and no other tab changed.
  - **If you must go back:** as in M2. Push a revert that keeps `0059`'s file and the new tables' names in B `demo/reset.py`. The new schema can stay.
  - Once live is checked, delete `plan-v41-news`, here and on GitHub.
- [ ] **M7. Switch on, and look** (each line on Al-khair's word).
  - Al-khair writes the first two announcements, with real photos that have their yes.
  - Al-khair looks at each screen marked "waiting for a look", on a laptop, a phone and the office TV.
  - **The newsletters' job** starts off. Without it, the first two sites bring no stories. So switch it on first.
  - **Client news** comes from My accounts' monthly scan (its job starts off) and from the Strategy meeting's news (its switch, `ai_strategy_news_enabled`, starts off). Both send a company's name to Claude, so they also wait for the setting that allows it (`hubspot_names_to_claude_ok`). Each is a yes of its own. Without them, News has public stories only.
  - Switch on `news_find`, `news_check` and `news_editor` together, then the job. For the first week, only the Platform admin sees "For you". Al-khair checks the stories each morning, then switches on `news_stories_for_everyone`.
  - Make the office screen's Viewer account, and take off the four ticks that a Viewer starts with. Name it in Admin → Settings. Sign it in on the TV with "Keep me signed in".
- [ ] **M8. The docs.**
  - `engine/DESIGN.md` (check that T4-2's rules still hold), and `engine/AGENTS.md`: the map, the tick (24), the tables, the jobs and the new hook.
  - The root `AGENTS.md`'s line for this plan, the prototype's README ("built"), and the AI Brain.

## Waiting on

The build doesn't wait for these. Each step uses the answer that's there when it starts, or this plan's choice.

**Al-khair (A)**
- A1. Contour's Microsoft app, approved by its Microsoft 365 admin (PLAN-V35's A4). Real bookings and Teams links wait for it.
- A2. The look at each Stage A screen. First, the glitch on the real screen.
- A3. Switching each AI helper on, its limit, and the paid checks (M1, M3, M5, M7).
- A4. The look at the News mockup (T4-1). It's the one thing that stops the build.
- A5. The two newsletters' answers on reading, summaries and photos. Planned: every site is on Link only until it says yes.
- A6. Which finished projects we may show, and their yes from the client and the photographer.
- A7. Who may post announcements besides admins. Planned: nobody at first.
- A8. Where News sits in the menu. Planned: right under Home.
- A9. Which websites to add to the trusted list. Planned: start with the two newsletters, and add others one by one.
- A10. "Less like this" on a story: whether it's wanted. Planned: not built (**TBC**).
- A11. Call run, a list of calls you go through one after another. Recommended as the next helper, because it fits Try again. Planned: not in this plan.

## Risks

**Stage A**
- **The glitch is something else.** The strip is real and measured, but the flicker itself wasn't seen in the test browser. T1-1 says what to look at next.
- **A booking that someone thinks is sent.** The card closes before the send. So the message counts down, the week says "Booking…", a failure brings the card back, and a closed tab offers the booking again.
- **A late clash.** The clash can arrive after the press. It then shows beside Undo. A clash doesn't stop a booking today either.
- **Old Outlook events in memory.** They're at most 30 seconds old, and emptied after each change made in Contour.
- **A private note in the invite.** "Add it to the invite" is off, and the card shows the invite as the client will see it. A test covers it.
- **AI says something untrue about a client.** Every line needs a source, code checks each number and date, and a person reads it before anything is sent.
- **Tips that feel like being watched.** Only the person sees their tips. The team page never ranks people.
- **The morning gets crowded.** Three new jobs start between 6:35 and 6:55 am (four with News), beside the ones we have. They can overlap, but their requests to Claude wait in one line. So M3 first raises the jobs' lane from 1 to 3.
- **HubSpot is slow in the morning.** Tasks come straight from HubSpot. After 10 seconds the plan, the summary and the promises go on without them, and say so.
- **Our copy of HubSpot is a few hours old.** A call logged in HubSpot itself counts from the next morning. Try again and Compare say up to when they count.
- **Cost.** Each helper has its own limit a day, and all of them start off.
- **Few meetings in HubSpot.** If people don't log or book meetings there, Board is half empty. S1's count shows it first.
- **Two lanes change the same files.** T1-5 makes the shared tables and switches first, and "How to work this plan" names the rest.

**Stage B**
- **A wrong story.** The Fact checker drops what it can't prove. Client news that Contour found earlier isn't checked again (choice 63), but its card links to the source. For the first week only Al-khair sees the stories.
- **Fewer stories than hoped.** Some sites don't let an AI read their pages, and some ask for a login. Those stories are left out. M5 counts them over three mornings. If too few are left, add sites that have a feed, because a feed needs no page.
- **A legal complaint about words or photos.** Every site starts on Link only. A photo needs a written yes. This isn't legal advice. If a site complains, add it on the sites page as off, and its stories go.
- **A client's story reaches the wrong person.** The server leaves it out for anyone without the Companies tick, and the office screen has a route that never holds one. A test checks each route.
- **News that nobody reads.** At most 6 stories a day, each with a reason. "Who has read it" shows if it works.
- **A page that is slow because of photos.** Two sizes, a limit before you scroll, and the browser keeps them.
- **The mockup looks better than the real page.** It uses the app's real parts, and `design-review` puts the two side by side.
- **Words in a web page that steer the AI** (prompt injection). They're read as data, the form has no room for an action, and `security-check` covers it.

**Both**
- **A push to `master` deploys** two sites. Only `deploy v41` and `deploy v41 news` push it.

## Not in this plan

- **For the Assistant, later:** Call run (A11), Write it for me, Stuck tasks, Tick many at once, Read it to me, Running late, Why they said no, and Ask for help.
- **For News, later:** Follow a topic, Ask once, Quick vote, "I'm in", While you were away, From site, a weekly page of trends, and a search of old announcements.
- **AI that writes announcements.** Not picked. People write their own words.
- **Likes and open comment threads.** Left out on purpose.
- **Zoom and Google Meet making their own links.** That needs an app with each of them. The pasted link works for now.
- **Contour sending emails to clients.** "Copy the email" stays. Sending needs a new Microsoft permission.
- **Dragging cards on Board, or dragging to book a longer time.**
- **Meetings on other people's calendars,** and finding a time that suits a whole team.
- **A phone alert for anything.**
- **An onboarding guide.** It stays on the "Company hub" card.
- **Photos from news sites,** until the first one says yes (choice 56).
- **Property Daily and Arealytics in News** (**TBC**, choice 55).
- **A change to the Lead Finder's rules, its newsletters or its number of leads.**

## Log

- 2 Jan 2027, written at the laptop from Al-khair's list of 1 Jan and the chat of 2 Jan.
  - **GitHub was checked first:** `master` and `origin/master` were both `12cfe1b2`.
  - **The code** was read the same day at that commit. What the plan leans on:
    - The website closes the booking card only after the 5 seconds and the whole send.
    - The check reads Outlook each time the start is known, and the clash already has a route of its own that no page uses.
    - A cancelled booking isn't told to the other projects.
    - Friday's draft runs only on a report that AI hasn't written yet.
    - The live app runs one copy of the backend.
    - Home's "Company hub" already names announcements.
  - **Measured** with made-up data, in headless Chromium (Playwright): the numbers in "Speed and size, before and after". Two test servers were used for the booking: one that answers at once, and one that takes 0.3 seconds to check and 2 seconds to book. The real server and the real Outlook weren't measured.
  - **Not seen:** the flicker itself. The strip beside the menu was found in the page's layers and by the pointer.
  - **Microsoft's pages** say that an online meeting needs only `Calendars.ReadWrite`, that the link comes back with the event, and that the platform of an event can't be changed later. Not tried on Contour's own Microsoft 365 yet.
  - **Anthropic's page on reading web pages** says that the page's own text comes back with the answer, that Claude can open only an address that it was given or found while searching or reading, and that a site can refuse. Not tried here yet.
  - **Five readers checked this plan against the code,** each on its own: three on the first version, then two on the corrected one. All five found things to fix. Each point was looked up in the code again before it went in. The biggest changes:
    - Contour keeps no copy of HubSpot's tasks. So What we promised, Plan my day and the summary read them from HubSpot itself, with a time limit.
    - Compare counts up to our last copy of HubSpot, so a Monday doesn't look like a drop.
    - A report that fills itself in starts on Monday, not Friday. That touches five other places (T3-6).
    - News matches companies more strictly than the Lead Finder does.
    - An announcement for some departments can't be marked for the office screen, and a story whose match isn't sure never shows there.
    - The Fact checker needs two small changes in our Claude client (T6-3).
    - Going back after a deploy needs a commit of its own (M2).
  - **No test, build or server was run** on this plan's own steps. Only the measurements above were run.
  - **Nothing is built.** This plan and its line in the root `AGENTS.md` are on `plan-v41`. `master` isn't touched.
- 2 Jan 2027, in a cloud session: **S0**, on `claude/optimistic-fermat-sr95nc`, which starts from `plan-v41` (`6969e16`). `master` was still at `12cfe1b`, and the newest migration is still `0057_user_department`, so `0058` and `0059` stand.
  - **The baseline, before any change:** Ruff and its format check pass. mypy passes on 1,194 files. The fast backend tests: 7,340 passed, 46 skipped, 1 failed. The website's lint and types pass. Its tests: 8,176 passed, 18 failed.
  - **The 1 backend failure is this cloud's proxy,** not our code: `tests/demo/test_block.py::test_a_blocking_web_request_is_refused_too` passes with the proxy variables unset.
  - **The 18 website failures came with the new year.** A date of another year shows its year ("Sent 4 Dec 2026"), and these 7 files read the real clock. So they fail on `master` too since 1 Jan. They now pin the date, and all 381 tests in those files pass.
- 2 Jan 2027, the same cloud session: **T3-2 and the backend of T3-1**, built beside Part 1 in a lane of their own.
  - **T3-2. Compare with last week:** `GET /companies/weekly-reports/numbers?week_start=` counts both weeks when the page opens and saves nothing (B `apps/companies/weekly_compare.py`). A week with no report shows its numbers above "Draft it now". The team's page has one line for the team's total. `node scripts/weekly-report.js` passes at 1440, 1280 and phone size, in light and dark. Built, waiting for a look.
  - **T3-1. Try again, what the plan left open.** These are my choices:
    - 5 calls that someone answered in one part of the day are enough to say "that's when they picked up before" (**TBC**).
    - My last 90 days count for the tries in a row and for when people pick up.
    - A try before 9 am or after 5 pm counts as a try, but in no part of the day.
    - A meeting since my newest try takes a person off too, not only one ahead. So does a call where a teammate got through, or found a wrong number.
    - A call by anyone in the last 24 hours rests them, mine or a teammate's.
    - A call that names nobody is a row for the company. It goes once I ring a named person there.
    - "Stop trying" lasts until I ring them again and nobody answers.
  - **Its speed:** 48 ms in the middle and 179 ms at most, for 9 made-up people with 100 to 128 people on their list, on the big made-up database. The limit is 0.3 seconds.
- 2 Jan 2027, the same cloud session: **T1-1. The glitch beside the menu** (`261f5e1`). Built, waiting for a look.
  - **The flicker was seen and measured.** With the pointer up to 6px outside the menu, the invisible strip drew a second line beside the menu's edge, over 844 of the window's 900 rows. Now no pixel changes.
  - `node scripts/menu-gaps.js` passes on 25 pages at 1440, 1280 and 1024 wide, with the menu open and folded: 411 checks. The old code fails 51 of them. The top bar's button and Ctrl+B still fold the menu.
  - **Not confirmed yet:** Chrome's hardware drawing, because this cloud has no graphics card. Al-khair's own screen has the last word.
- 2 Jan 2027, the same cloud session: **T1-4. No tall empty boxes in Today** (`cd6e4fa` to `83c5f6c`). Built, waiting for a look.
  - **Measured at 1440 by 900,** before and after, as the height of "Your day" and the biggest blank space at a tile's foot:

    | The day | Before | After |
    |---|---|---|
    | No meetings | 883px, 810px blank | 62px, 13px blank |
    | One meeting | 780px, 492px blank | 429px, 27px blank |
    | Busy | 883px, 315px blank | 593px, 27px blank |
    | Nothing at all | 339px, 265px blank | 62px, 13px blank |

  - At 1280 by 800 it's the same after, within 18px. The most blank space in any tile is 32px on a laptop, 49px on a tablet and 42px on a phone. On a second visit nothing jumps.
  - Today's answer takes 50 ms with 6,000 made-up meetings (48 ms before), and asks HubSpot for nothing new.
  - **For the look:** "No meetings today." is in the serif voice. The next meeting reads "Next: tomorrow, 10:00 am, Northwind." Tomorrow's meetings are one click away on that line. On a phone, Tasks and Waiting on you stay side by side, and the shorter one has a gap under it.
  - The browser keeps the sizes of the last visit's layout, with the account's id and no names. The first visit still moves once.
- 2 Jan 2027, the same cloud session: **T1-5. Stage A's tables and switches** (`0586946`, `19fe01f`, `c9d0e70`, `93fbcf8`, `3ec54c2`).
  - The migration `0058` runs up, down and up again. `engine/schema/SCHEMA-0058.md` is made. The seven switches are in Settings, all off.
  - The big made-up database has 9 people with 26 weeks of calls, meetings, deals and weekly reports.
  - **Found, not fixed:** in `engine/scripts/heavy.sh`, a job that takes over 45 minutes deletes the lock of the job after it.
- 2 Jan 2027, the same cloud session: **T2-1. Your client meetings for any days** (`6fd57c5`, `244c88a`).
  - The step of a meeting is one pure function (B `apps/companies/meeting_step.py`) with its table of cases. Each meeting comes once, also when HubSpot and Contour both know it.
  - A cancel tells the other projects now, and the message says which of the three it was.
  - **Its speed:** 42 days of everyone's meetings (about 700) take 0.15 to 0.24 seconds in the middle, on the big made-up database, while this computer was busy with other tests. The limit is 0.3. T2-11 times it again.
- 2 Jan 2027, the same cloud session: **T3-1's website** (`d9b425d`, and `eb77e59` for the demo site). Built, waiting for a look. The Try again tab has its count, and each row has Log a call, Prep, Later and Stop trying.
- 2 Jan 2027, the same cloud session: **T3-5. Plan my day** (`f665a69`, `2c4bac9`). Built, waiting for a look. What the plan left open, and what I chose:
  - It reads 25 tasks and keeps the 15 that are due last, with today's always in. The page says how many late ones are left out.
  - AI isn't asked when there are fewer than two tasks or no gap. So a quiet day costs nothing.
  - An all-day event takes the whole day. When Outlook doesn't answer, the plan keeps clear of client meetings only, and says so.
  - "Plan the rest of my day" works 6 times a day. A press that couldn't read the tasks doesn't count.
  - While names are hidden from AI, a task with no company goes to AI without its words.
  - It shows on Mine only, above the filters. It opens by itself the first time each day. After that it's folded, with "Next: 9:00 am, …" and how many are left.
  - A meeting in the plan opens on Calendar (`a83a822`), for a person who can open that page.
  - About US$0.025 for a person a day (**TBC**).
- 2 Jan 2027, the same cloud session: **T3-8. Call tips** (`72bf85e`, `98dc5d3`). Built, waiting for a look. What the plan left open, and what I chose:
  - It needs 20 connected calls with notes, and 2 best calls. AI reads the newest 30 best calls and 20 others.
  - Each person gets new tips once 27 days have passed, so they stay on a Monday. If AI fails, the earlier tips stay.
  - Each tip has "Show the 6 calls": the day, the company, the person and your own note, with a link to HubSpot.
  - When the tips can't be read, nothing shows, because History itself says what's wrong.
  - About US$0.05 for a person each time (**TBC**).
- 2 Jan 2027, the same cloud session: **T4-1. The News mockup** (`60ca78a`, `70df631`, `42c404e`), on `plan-v41-news`. Open `design/prototypes/news/index.html` in a browser.
  - Every button does something you can see, and it passed `design-review`. Its five questions for Al-khair are in its `README.md`: the big story A or B, the 56px headline, where News sits in the menu, the five designs, and the covers with contour lines.
  - **Stage B stops here,** until Al-khair has looked and says `implement v41 news`.
- 2 Jan 2027, the same cloud session: **T1-2 and T1-3. A booking that lets you go, and doesn't wait for Outlook** (`a3c7c3e` to `3e5a291`). Built, waiting for a look.
  - **Measured** on the built site in headless Chromium at 1440 by 900, the middle of 7 presses, while this computer was busy. In seconds, with a server that answers at once, then one that takes 0.3 to check and 2 to book, then an Outlook that takes 2:

    | What | On 2 Jan | After | Limit |
    |---|---|---|---|
    | From "Book it" until the card starts to leave | not measured | 0.020, 0.035, 0.024 | 0.05 |
    | From "Book it" until the card is gone | 6.0, 7.6 | 0.236, 0.252, 0.245 | 0.25 |
    | From "Book a meeting" until "Book it" can be pressed | 0.24, 0.26 | 0.064, 0.083, 0.104 | no slower |
    | "Book it" locked after a new time or place | 0.35 to 0.7 | 0 | never |

  - `node scripts/calendar-booking.js` checks the whole way of a booking, at each screen size, in light and dark. "Gone within 0.25 seconds" can miss by a few thousandths on a busy computer.
  - **A fix you didn't ask for** (`dedfcaa`, a commit of its own, so it can be left out): when Outlook moved a meeting but its answer never came, and the retry was then refused, Contour forgot the move. It showed the old time while the guest had the new one. The same went for a cancel. Now it waits in Calendar until Outlook confirms it.
  - **Also fixed on the way:** a busy all-day event wasn't seen as a clash for a 9:00 am meeting in Melbourne.
  - **Where the plan left room, I chose these** (each **TBC**):
    - The week marks a booking on its way with a dashed blue edge and "Booking…", or "Moving…".
    - While someone types or has another box open, something to fix shows as a message with "Open", so the card never covers their work.
    - The page takes no press for 0.4 seconds after "Book it". Esc undoes the newest booking.
  - **Not tried:** the real Outlook and HubSpot, a real phone, and any browser but Chromium.
- 2 Jan 2027, the same cloud session: **T2-6. The summary, written ahead** (`9a3db9b`). What the plan left open, and what I chose:
  - AI is asked only about meetings that are still to come. One that is over keeps what it was about.
  - It's written for people with both the Meetings and the Calendar ticks.
  - A change writes this week and later weeks again, never a week that has ended. A booking made in Contour this week also gets a first summary.
  - The week is in the person's own time zone.
  - **Its speed:** the page's read takes 48 ms in the middle and 66 ms at most. About US$0.03 a summary (**TBC**).
- 2 Jan 2027, the same cloud session: **T2-7. The summary on the screen** (`7319325`). Built, waiting for a look.
  - The page reads the saved summary while it's quiet, so the panel opens with its words in it. Opening it asks AI nothing.
  - "Write it again" shows only when it helps: meetings changed, AI hasn't written it yet, its last try went wrong, or HubSpot was too slow for your tasks.
  - It opens the week on the screen. For another week, change the days first, then press Summary.
  - **An older fault, fixed:** on a phone, closing one of Calendar's panels and then pressing Back opened the panel again. Now Back goes to the page before. It was checked in Chromium on the brief, the meeting's panel and the Summary. (T2-11 did the rest: on a laptop too, and a panel that is closed leaves no step.)
- 2 Jan 2027, the same cloud session: **T3-6. Fills itself in** (`9088ea8`, `7a9c83a`, `44e96aa`). Built, waiting for a look.
  - AI adds 2 lines at most to a box each day. None of them says "today" or "tomorrow", because you read them on Friday.
  - If AI wrote something after you opened the page, "Send my report" says so first, so you never send a line you haven't seen.
  - **Three things change even with the switch off:** the page opens on last week's report while that one isn't sent; "The week isn't over. Send it now?" before Friday at noon; and Reporting says "Not due yet" until then.
  - **Its limits:** a call logged in HubSpot itself on a Friday isn't read, because it reaches us on Saturday. A note that changes after AI read it isn't read again.
  - About US$2.50 a month for the team (**TBC**).
- 2 Jan 2027, the same cloud session: **T3-7. Team summary** (`04ca127`, `731fca1`, `5f6724f`). Built, waiting for a look.
  - Each line names the people whose reports it comes from, and code checks it against those reports. AI isn't told who wrote a report. A first name alone inside a report goes to AI as typed.
  - "From 7 of 9 reports." counts everyone who gets a report, and anyone else who sent one.
  - A late report waits up to an hour, in memory. After a restart in that hour, the next late report brings it in, or "Run now" in Admin → Schedules.
  - About US$0.20 a month (**TBC**).
- **A test that failed on `master` too:** `tests/core/test_newsletters_list.py` still expected both newsletters to be off. They were switched on in the list on 8 Dec (`e0db5e24`), so the test now expects that.
- 2 Jan 2027, the same cloud session: **T2-2. The two switches** (`ab51742`, `95b6859`, `a772d50`). Built, waiting for a look.
  - The three looks use the same answer, so a switch between them asks the server for nothing.
  - A meeting opens in its own panel from any look, and from any page with its link.
  - Without Outlook, client meetings still show in all three looks.
- 2 Jan 2027, the same cloud session: **T2-3. Table** (`071a831`, `5dbc33b`). Built, waiting for a look.
  - When, Pre-read and Follow-up are never cut. Company, Who and Where give way first, and say the whole of it in a tooltip.
  - The filter and the order are in the address, so a shared link opens the same table. They aren't kept in the browser.
- 2 Jan 2027, the same cloud session: **T2-4. Board** (`837a85e`). Built, waiting for a look.
  - "Needs follow-up" is always the last 7 days, whatever days are shown. So Monday has Friday's.
  - Each list shows 8 cards, then "Show all" (**TBC**). Under the third list: "3 done this week."
  - "Draft it" stays on the page, and the card moves to Ready by itself when the pre-read is done.
- 2 Jan 2027, the same cloud session: **T2-5. The line at the top** (`05d2b9e`, `9494b1a`). Built, waiting for a look.
  - It sits where the page's description was, on a row of its own, because the four facts don't fit beside the buttons at 1280.
  - Its counts are the same as Board's and Table's for "My meetings", and a test compares them.
  - A number that HubSpot can't confirm is left out. It never shows as a zero.
  - A switch of look takes 34 to 53 ms on the built site, and asks the server for nothing.
- 2 Jan 2027, the same cloud session: **T2-8. Online meetings on their platform** (`c2cc535` to `8d8372a`). Built, waiting for a look. What the plan left open, and what I chose:
  - If Outlook refuses a meeting that asks for Teams, it's sent once more without Teams. So the booking still goes.
  - "Microsoft Teams" fills the place only when no place was typed. A pasted link never goes to HubSpot, to the team's email or to AI.
  - A move of the time alone never changes a place that someone edited in Outlook.
  - **Not confirmed until the first real booking (M3):** when Microsoft sends the link, whether the place stays "Microsoft Teams", how long a place may be (255 letters here), and what an account without Teams gets.
  - **For Al-khair:** "What it's about" goes to AI with each pre-read draft, also while "Claude may read call notes" is off. Emails, phone numbers and names that HubSpot knows are hidden. Another name goes as typed. I recommend keeping it.
- 2 Jan 2027, the same cloud session: **T3-3. What we promised** (`11f1695` to `08c5e95`, `4ce5922`). Built, waiting for a look. What the plan left open, and what I chose:
  - Code works out each day from the words in the note. AI's own wording shows only when it adds no number, day or name. Else the note's own words show.
  - Words in a note that talk to the AI are thrown out, with what follows them on that line.
  - The same promise to the same company for the same day is kept once, also after "Not a promise".
  - The job stops at its limit, when AI is away, or after 3 failures in a row. The next run reads the rest.
  - About US$4 a month (**TBC**), with a limit of US$1 a day.
- 2 Jan 2027, the same cloud session: **T3-4. Thank-you email** (`3ff5708` to `2233f70`, `54387fa` to `0f96f60`). Built, waiting for a look. What the plan left open, and what I chose:
  - It reads only what was sent from Contour about that meeting. It never reads HubSpot's internal notes, the meeting's title or the guest's address.
  - One draft for each meeting, for whoever sent the notes first. Nobody else sees it, an admin included.
  - A draft that you changed is never written over. With nothing for the client in the notes, code writes a short thank-you without AI.
  - "We'll send you a quote" stays. Any amount or price goes, and so does what a note says to keep quiet.
  - **Its limits (TBC):** we have no list of competitors, so one that isn't a company in HubSpot isn't caught. Code knows the usual ways to say "keep it quiet", not all of them. So whoever sends the email reads it first.
  - About US$1 a month (**TBC**), with a limit of US$0.50 a day.
- 2 Jan 2027, the same cloud session: **T2-10. Click a time, and deals with no next meeting** (`2332e98` to `9f3a437`, `d55d018`, `0927840`). Built, waiting for a look. What the plan left open, and what I chose:
  - In Month, a click on a day's empty room opens the form on that day. With the keyboard, D opens that day, which has its own "Book", and N opens an empty form. A "Book" on each of the 42 days would put 42 more stops between the events. On a phone, each day in the list has its "Book".
  - The list shows the first 5 deals and says how many there are. Close dates from today on come first, then passed ones, then deals with none (**TBC**).
  - A deal leaves the list when anyone at Contour has a meeting ahead with its company, or when HubSpot has a next activity for it. After a cancel, it can stay off until the next morning's copy of HubSpot.
  - **Its speed:** 34 ms in the middle and 51 ms at most, with 600 made-up deals. Outlook's own time comes on top.
  - **For Al-khair:** free times read only Outlook. A client meeting that is only in HubSpot isn't counted as busy (**TBC**).
- 2 Jan 2027, the same cloud session: **T1-6. Part 1's check.** One review and one browser run, by two helpers that built none of it. They found 7 and 12 things, and the booking itself was solid. All are fixed but the three at the end.
  - **The worst one:** one meeting could be booked twice, from two tabs or after a closed tab, so the client got two invites. Now a meeting is booked once, whatever the card. The server refuses a second one and says when the first one is (`edf44cc`, `d40d4d8`).
  - **The next worst:** in the Assistant, a press on a message closed the card you had open, and its words were lost (`b310262`).
  - **Also fixed:**
    - Call prep never opens another client's card.
    - "Not confirmed yet." has a way out, and a refusal from Outlook is said as one.
    - After a lost answer, a refusal never says "Not booked yet."
    - A card that came back loses nothing when you leave its page.
    - While one booking counts down, the next card doesn't offer the same time.
    - On a phone, Back after a booking doesn't open an empty card.
    - The booking's message no longer covers "Log call", "Copy script" or "Save and next".
    - With many things waiting, Today has no tall gap: "Waiting on you" shows 5 rows, then "Show all 8" (`e469807`).
  - **Left as they are, each with its reason:**
    - Enter books only from the card itself, as on every review card in the app.
    - A refused booking is told in the message and in "Bookings to finish", not in a third place (choice 5).
    - Two open windows can both offer a booking that wasn't sent. Once one of them sends it, the other offer goes away.
- 2 Jan 2027, the same cloud session: **T2-9. "Speak it"** (`1ec7969`, `1cb78fd`, `a6f7a39`). Built, waiting for a look. What the plan left open, and what I chose:
  - 22 spoken lines are tests, with the stand-in. How the real AI reads them isn't confirmed (**TBC**): M1's paid check shows it.
  - Words that fit no box go on a new line under "What it's about". "Add it to the invite" goes off then, because nobody has read those words yet.
  - "By phone" is an online meeting with no platform. So "call Jo on Tuesday" gets no Teams link.
  - While the words are read, "Book it" is off. So is it while a question like "Which Jo?" is open. The mic can never send.
  - The demo site has no "Speak it", because it has no stand-in for the Assistant's commands.
- 2 Jan 2027, the same cloud session: **T2-11. Part 2's check.** One review and one browser run, by two helpers that built none of it. They found 9 and 15 things. All are fixed but the ones at the end.
  - **The worst ones:**
    - After a move, the pre-read's email and HubSpot's note still had the old day and place. Now a move says both again, by code.
    - A meeting moved in Outlook itself showed at two times. Now its booking moves with it. HubSpot gets the new time when you press "Finish", because reading a calendar never writes to HubSpot.
    - "Write it again" on the Summary looked dead for 12 to 15 seconds, and a second press paid twice. Now it says "Working it out" at once.
    - A second press on "Draft it" left the page. Now it doesn't.
    - Turning the phone emptied a booking card. Now the words stay.
  - **Also fixed:**
    - A Teams link that comes late is kept, so "Join" shows.
    - A call on another service, like Webex, has "Join", and its link stays out of HubSpot.
    - A free time says "Free in your Outlook", because a client meeting that is only in HubSpot isn't seen there.
    - A form opened on a day offers that day's own times first (`4be4a0b`). It offered this week's, whatever the day.
    - On a Monday, Table's "Needs follow-up" holds last week's too, as Board does.
    - "Make it a task" on a thank-you email says "Add task", then "Task added". It looked like sending the email.
    - Back closes a panel, and a closed panel leaves no step behind.
    - The first switch to Table or Board is as fast as the next ones: 33 to 51 ms on a quiet computer. It took about 360.
    - Each line of the Summary opens its source.
    - The Summary, a meeting's panel and the brief keep their words until they have closed.
  - **A short second look,** by both helpers, once all of it was joined. They found 6 and 7 small things, and none of them stops a release. All are fixed but one:
    - On a phone, Back after a link shows the panel before it, and the page no longer jumps to its top.
    - On a phone, Back in "Log meeting" closes only that. It used to leave the page.
    - "At their office", when you say it, keeps the address you typed.
    - Words you speak don't go in the client's invite unread. "Add it to the invite" goes off.
    - A call on WhatsApp, FaceTime or Skype says "Online", never "In person". The invite says "Online, by phone".
    - After Undo, the card offers the picked day's free times again.
    - The pre-read says who you meet, also when the meeting isn't in HubSpot.
    - When your client meetings take every free time, the card says so.
  - **Left as they are, each with its reason:**
    - "Book Jo on Friday", with no company picked, asks "Jo Sample at Sample Dental Group?", not "Which Jo?". The Assistant says its best guess first, since PLAN-V25. Nothing is filled in until you press a name.
    - On a phone, the controls take most of the first screen, so the first meeting starts low. Table has one row fewer now. Taking a choice away is Al-khair's to decide, at the look.
    - Home's "Book a meeting" shows before Outlook is set up, as it has since PLAN-V35. Calendar then says what is missing.
    - A meeting deleted in Outlook itself still shows, because the event may only be in another week.
    - In Month, Table also shows a meeting older than 7 days whose notes still wait. Board and the line at the top don't count it.
    - Rows in two lists are 32px tall on touch. That is older than this plan.
- 2 Jan 2027, the same cloud session: **T3-9. Part 3's check.** One review and one browser run, by two helpers that built none of it. They found 14 and 15 things. All are fixed but the ones at the end.
  - **The worst ones:**
    - "How did it go?" lost your notes when you closed it within 5 seconds of Send. Now it keeps them and says "Not sent".
    - A price with no dollar sign, another client's short name and "FYI only" could reach the thank-you email. Each now has a table of cases.
    - A line could say the opposite of the note, like "We can start before March". Now a line must say what its quoted words say.
    - A person from another company went to AI while names were switched off. Now every helper hides each name that HubSpot knows.
    - A link to join a meeting went to AI. It lets anyone in, so it's left out now. People still see it.
  - **Also fixed:**
    - A meeting isn't done until its notes are in HubSpot. Until then it says "Notes not sent yet", with "Check and send".
    - An answered meeting says "Answered" in Meetings, and isn't asked about again.
    - A promise looks done as soon as its task is ticked done in Contour. Its line leaves the week's summary and the day's plan.
    - On a Monday, the weekly report first reads what Friday missed.
    - Two tabs on one weekly report: Send refuses words that changed somewhere else.
    - A morning call had the day before as its date in pre-reads and call prep.
  - **What crosses the parts has tests of its own** (`tests/companies/test_v41_crossings.py`, `414e46a`). Every new job ran with the stand-ins, and on the demo (`tests/demo/test_quiet.py`).
  - **For M1:** `engine ai-check --own` tries the seven helpers, each with its own setup, on 5 samples: 35 requests. On a made-up copy it said "at most US$7.32". I expect about US$1 (**TBC**).
  - **Left as they are, each with its reason:**
    - In the thank-you email, some prices ("2,027"), and a company called by a plain word or a first name, still pass. So do 7 of 84 private phrases in a new list. The person who sends it reads it first.
    - With names switched off, a first name alone, a name in lower case and a short form of a company's name still go to AI as typed.
    - A day's plan that was saved in the morning doesn't change by itself when you book a meeting later. "Plan the rest of my day" makes a new one.
    - A follow-up that was typed in "Add a follow-up" but not added is kept when you close. Send leaves it out without saying so, as before this plan.
    - "Task added" on a thank-you email is known in that browser only.
    - A task closed in HubSpot itself counts at the next 6:35 job, because HubSpot doesn't tell us sooner.
    - The week's one line has no source, so it can speak of a done promise until it's written again.
    - On the demo, from Friday at noon to Sunday, the team's line doesn't match its rows. The rows are made-up numbers and the line is counted. On live, both are counted.
    - After Undo, a few older messages still send the focus to the top of the page (Remove on a call, a logged meeting, "Take it off the list"). That is older than this plan.
- 2 Jan 2027, the same cloud session: **Stage A is built, and it is on `plan-v41`.** Stage A's last commit with app code is `fa7e34f`, and it is Part 2's last one too. Part 1's is `903d6e8`. After `fa7e34f` come only this plan, the docs and two fixes of a browser check.
  - **Nothing went to `master`.** A push there deploys both sites, and that is `deploy v41`. `plan-v41` holds all of `master`, so `merge v41` is a fast-forward.
  - **Part 1 can't go live alone.** The three parts were built at the same time, so their commits are mixed. I recommend one go-live for Stage A, because each AI helper is off until you switch it on.
  - **Speed, on the built site** in headless Chromium at 1440 by 900, on a quiet computer. In seconds, the middle of 7 presses, three times over. The last row is the server alone, on the made-up speed database:

    | What | On 2 Jan | Stage A | Limit |
    |---|---|---|---|
    | From "Book it" until the card starts to leave | not measured | 0.01 | 0.05 |
    | From "Book it" until the card is gone | 6.0, 7.6 | 0.18 to 0.20 | 0.25 |
    | From "Book a meeting" until "Book it" can be pressed | 0.24, 0.26 | 0.05 | no slower |
    | "Book it" locked after a new time or place | 0.35 to 0.7 | 0 | never |
    | A switch between Calendar, Table and Board | new | 0.03 to 0.05 | 0.1 |
    | 42 days of everyone's client meetings | new | 0.15 | 0.3 |

  - **The full checks:**
    - **The website:** types and lint pass. All 10,197 tests pass. The first visit loads 278 kB of JavaScript (282 before).
    - **The server:** Ruff and mypy pass. 13,992 tests pass, and 16 fail. None of the 16 comes from this plan: 10 need `COMPANIES.xlsx`, which isn't in the cloud, 2 need the real memory model, 2 trip over this computer's proxy and database address, and 2 in the Lead Finder fail on `master` too. After the last fixes, the 1,316 tests near them passed again.
    - **The database:** `0058` goes up, down and up again. The schema map matches.
    - **The screens:** eleven browser checks pass, on a laptop, a tablet and a phone, in light and dark: booking, Calendar's three looks, the week, Today, Tasks, the menu, a phone's Home, the weekly report, Call logs, Meetings, and the pages that must fit one screen. Fifteen checks of the other tabs ran too. Twelve pass, and three fail the same way on `master` itself:
      - In the Strategy meeting's updates and minutes, a company's name is too small to tap on a phone (18px tall, and 44 is the rule).
      - On a run's page, something still moves once the page has settled. I didn't look for the cause.
  - **Not checked here:** real Outlook, real HubSpot, the real AI, the real memory model, Safari and a screen reader. M1 to M3 do most of that. Nobody has planned Safari and a screen reader yet.
  - **M4's docs are written,** but for the AI Brain's note and the real costs. Those come at the laptop.
  - **For Al-khair, to decide:**
    - Five of the seven helpers send call notes to Claude: the week's summary, What we promised, Thank-you email, Fills itself in and Call tips. Each has only its own switch. "Claude sorts call notes" says it needs Levi's OK first. I recommend asking Levi once for all of them, before the first goes on.
    - Free times read only Outlook. So a client meeting that is only in HubSpot takes a time off the card, and no other time takes its place. Should such a meeting count as busy from the start? I recommend yes, in a later plan.
    - Should a name in the team summary open that person's report?
    - Is a phone's Board too tall?
    - "What it's about" goes to AI with each pre-read draft, also while "Claude may read call notes" is off. I'd keep it, because it is written for the meeting.
    - Is the line at the top of Calendar right, in the description's place? I'd keep it.
  - **For Al-khair, to know:**
    - Three things change even while Fills itself in is off: the weekly report opens on last week's until it's sent, Send asks first when the week isn't over, and Reporting says "Not due yet".
    - I fixed one thing you didn't ask for (`dedfcaa`): a move that Outlook did without answering isn't forgotten.
    - The call-note sorter's prompt gained one line, and Plan my day's gained two sentences. So the paid check in M1 covers them too.
    - The demo site has no "Speak it".
    - An older fault, left alone: in Ops on a phone, if you close a job with its close button and then press Back, the job opens again. The fix is small, and it's written as a suggested task in the app.
    - All new words are first drafts, and the three platforms' colours are from memory (**TBC**).
  - **Known only after the first real booking (M3):** when the Teams link comes, the words for the place, its limit of 255 letters, an account without Teams, and how Outlook marks a repeat.
- 3 Jan 2027, the same cloud session: **Stage A is in `master`.** Al-khair asked for the merge, so he can see the changes on the sites. It was a fast-forward, and that push deploys the live site and the demo site.
  - **Checked before the push:** the server starts the way the live image has it, without `tests/` and `demo/`, with its 332 addresses and the 14 new ones. The 6:00 am HubSpot copy (Melbourne) was more than two hours away.
  - **Still open:** M1's checks at the laptop, M2's check of both sites, and M3. Every AI helper is off until someone switches it on.
