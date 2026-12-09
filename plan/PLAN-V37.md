# Invites, Delete, a run email list and Admin without scrolling: plan, version 37

This plan builds Al-khair's exploratory list of 9 Dec 2026 (5 asks, all in Admin):
1. **An invite after Add person.** A link to copy, and an email the person gets at once. They set their own password.
2. **Delete a person, easily.** Their past work stays, and Restore can bring them back.
3. **No sideways scrolling** through Admin's tabs or Settings' groups.
4. **The run email list in Admin.** Today it's a server setting, so every change needs a new deploy.
5. **Every Settings group in one place,** with no scrolling down to find one.

Asks 3 and 5 are one part (Part 3), as read in the chat of 9 Dec.

One session builds it, in four parts, on `plan-v37`. Real emails, live settings, merging and deploying wait for Al-khair at the laptop.

**TBC** means to be confirmed.

- **Status:** written on 9 Dec 2026 at the laptop. Checked against the code on `master` (`bedd5767`). Not built yet. Committed on `master` and pushed to GitHub as `plan-v37` on 9 Dec, on Al-khair's word. `master` isn't pushed, because a push to `master` deploys.
- **Built by:** one Claude Code session on the web (claude.ai/code), for Al-khair Pama, like PLAN-V36 (TBC: or at the laptop, if he says `implement v37` there). **Signed off by:** Al-khair, for the code and every screen.
- **Last updated:** 9 Dec 2026: written, and pushed as `plan-v37`.
- **Progress:** Before the build: 0 of 2. Parts 1 to 4: 0 of 14. M1 to M4: 0 of 4.
- **Sources:**
  - Al-khair's exploratory list of 9 Dec: 5 asks, words only (`exploratory/exploratory-2.docx`). It stays off GitHub, like the 8 Dec list. Its words are copied below, so the cloud doesn't need it.
  - The chat of 9 Dec at the laptop: what each ask means, what exists today, and what to build. Al-khair said yes to that reading: "yah since I already set the email and the render so its really feasible hehhee. So please create a plan for this one."
  - The code on `master` (`bedd5767`), read on 9 Dec (see "What exists already").
- **Comes after:** [PLAN-V36](PLAN-V36.md) (no waiting, new leads only, and clearer screens), joined into `master` and deployed on 9 Dec (the live site served it, seen from the cloud). Its laptop checks (M1), its deploy check and settings (M2) and its look (M3) are still open. S1 does them first.
- **What this plan changes in earlier plans:**
  - **PLAN-V9 C2:** who gets the run email moves from the server (`LEAD_FINDER_NOTIFY_EMAILS`) to Admin → Settings → Runs. The server's list stays as the starting list.
  - **PLAN-V13 T1-6 and DESIGN.md:** Admin's tabs stop scrolling sideways. They wrap, and a phone gets one list to pick from.
  - **PLAN-V13 T1-9:** Settings still shows one group at a time, but its groups sit in a side list, not a `Segmented` switch.
  - **PLAN-V19, PLAN-V26 and the 7 Dec changes:** Add person sends an invite to start with. A typed or made password stays as the second way.
  - **PLAN-V34's recycle bin** (for runs) comes to People: Delete hides a person and keeps the record, and Restore brings them back.

## Al-khair's list (9 Dec), in his words

1. "Send an invitation when after creating an account thru Copyable link to send to someone and automatically send through email of the person."
2. "I can delete an account so easily or user"
3. "I shouldn't really scroll from the mini tabs or sub tabs in the admin settings"
4. "Also add a Run email list, whereas we can set the email to send the lead finder instead of basing it on the environment which is hassle and needs another deployment every time I add some emails or modify."
5. "Additionally, I don't want to scroll all the way down for just to see the different tab settings please in one place I can see it."

## Go signals

| Say | Where | What it does |
|---|---|---|
| `implement v37` | a cloud session | S0, then Parts 1 to 4 in order, from the first step that isn't ticked |
| `merge v37` | the laptop | the checks the cloud can't run, the `merge-check` skill, then `master` moves to `plan-v37`. No push |
| `deploy v37` | the laptop | pushes `master`, which deploys, then checks live with a real invite (M2) |

- Saying `implement v37` is Al-khair's word for S0, and for pushing `plan-v37` to GitHub after each step. Never `master`.
- **A push to `master` deploys the live site** (since 1 Dec 2026). So a merge never pushes. The push is the deploy. If Al-khair says in the cloud to merge and push, as for PLAN-V31 to PLAN-V36, follow his words and write them in the Log.
- Real emails and changes to live settings wait for Al-khair's own words, at the laptop.
- Each screen waits for Al-khair's look. The session marks it "built, waiting for a look" and carries on.

## Decided in chat (9 Dec)

1. **Invite.** After Add person, a one-time link where the person sets their own password. The page has the link to copy, and the site emails it to the person at once.
2. **Delete.** Read as "let me delete a person easily", not "deleting is too easy". One confirm. The person is signed out at once. Their calls, notes and runs stay.
3. **Asks 3 and 5 are one ask:** see every Admin tab and every Settings group without scrolling. Admin's tabs wrap onto a second line instead of scrolling sideways. Settings gets a side list of all its groups, always in view. "Names the mic learned" and "Set on the server", at the bottom of the page today, join that list.
4. **The run email list** is a list you edit in Settings → Runs. A change applies from the next run.
5. **The email works on live.** Al-khair set it up: "I already set the email and the render". M2 checks it with a real invite.

## Words used here

- **Invite link:** a link that works once, for 7 days. It lets a new person set their own password, then signs them in.
- **Delete:** hides a person and stops their sign-in, but keeps the record, so their past work keeps their name. **Restore** brings them back. It works like the runs' recycle bin (PLAN-V34).
- **Admin tab:** one of the 11 tabs at the top of Admin, from Health to Settings.
- **Settings group:** one of Settings' 15 groups, from Money to Finance.
- **Run email:** the email when a scheduled Lead Finder run ends (PLAN-V9 C2).
- **Platform admin:** the one role that sees Admin (PLAN-V19).

## What exists already (so nothing is built twice)

Read on 9 Dec 2026 on `master` (`bedd5767`). Backend paths are from `engine/backend/`, website paths (marked F) from `engine/frontend/src/`.

**Add person and sign-in** (Part 1)
- **Add person:** `POST /api/v1/people` (`core/api/people.py:477`), Platform admin only. It needs a name, an email, a role and a HubSpot choice. A username, a position, ticks, days and a password are optional. The password is typed, or one is made (`:449`). The answer holds `starting_password`.
- **Show password:** the password the Platform admin set is kept encrypted (`core/auth/shown.py`). Its key comes from `PEOPLE_PASSWORD_KEY`, else `POSTGRES_PASSWORD` (`:7-8`). With neither, `seal` keeps nothing (`:38`).
- **The screen:** F `apps/lead-finder/admin/people.tsx`. The "Add a person" sheet (`:1063`) says "Type their password, or we make one. Send it to them yourself." (`:1065`). Then it shows the password with "Copy sign-in details" (`:255`).
- **Sign-in:** `POST /api/v1/auth/login` (`core/api/auth.py:284`) takes an email or a username (`core/auth/users.py:26`). After a wrong try, the next one waits 2 seconds, doubling up to 60 (`core/auth/throttle.py:36-37`), and many wrong tries lock the account. The waits also count by internet address (`ip_wait`, `:120`).
- **Sessions:** the cookie holds a random code, and only its hash is saved (the `sessions` table, `core/auth/models.py`). `sessions.end_for_user` signs a person out everywhere.
- **The sign-in log** (`audit_log`) has a fixed list of events (`core/api/auth.py:51-60`). The table checks the same list, so a new event needs a migration.
- **The one page for people not signed in:** `/login` (F `router.tsx:44`, F `auth/login-page.tsx`), outside the app frame.

**Email** (Parts 1 and 4)
- **The sender:** `core/email/sender.py`, `send(to, subject, text, html)`, by `EMAIL_PROVIDER` (`core/config.py:672`): `log` (the laptop and the tests: nothing leaves) or `resend` (needs `EMAIL_API_KEY` and `EMAIL_FROM`). At most 20 addresses an email (`MAX_RECIPIENTS`). Each email has a key, so a retry never sends twice. The log writes an address as its domain only. An email may name a `reply_to`.
- **Staff only:** `only_internal` (`core/email/internal.py`) keeps the addresses in `internal_email_domains` (`core/config.py:878`, `contourinteriors.com.au`). Pre-reads, the team email and the weekly report use it. The run email doesn't.
- **Links** in an email use `app_url` (`apps/lead_finder/run_email.py:82`): `APP_URL`, else `PUBLIC_ORIGIN`.

**Switching off and the recycle bin** (Part 2)
- **No Delete today.** People's `PATCH` (`core/api/people.py:559`) switches an account off (`active` false: it can't sign in, and its sessions end, `:634-637`), or gives it an end date (`days`). Nobody can switch off their own account or the Platform admin's (`:590`). The list shows "Can't sign in" on a switched-off row (F `people.tsx:827`).
- **About 30 columns point at a person** (`core.users.id`). Removing the row would hurt. 9 delete that person's rows with it, like their sessions, their Outlook connection and their weekly reports. About 20 blank out who did something. 3 refuse it: Finance's claims (`apps/finance/tables.py:217`, `:236`, `:244`).
- **7 places already skip a switched-off person:** My accounts (`apps/companies/accounts/store.py:57`), call reminders (`apps/companies/calls_nudge.py:134`), meetings (`apps/companies/meeting_store.py:632`), the weekly report (`apps/companies/weekly_store.py:248`), Ops (`apps/ops/jobs.py:354`), HubSpot owners (`core/hubspot/owners.py:417`) and Calendar's connect (`apps/calendar/connect.py:125`).
- **Names on past work** come from `users.names_of` (`core/auth/users.py:59`).
- **The runs' recycle bin** (PLAN-V34 T1-1): `deleted_at` and `deleted_by` on a run (`core/runs/models.py:102-107`). A deleted run is hidden, and Restore brings it back.

**The Admin page and Settings** (Part 3)
- **Admin's tabs:** F `apps/lead-finder/admin/index.tsx`. The 11 tabs (F `shell/nav.ts:342-422`: Health, Runs and cost, Schedules, Search log, Memory, HubSpot, Sources, Newsletters, People, Data and Settings) sit in one row that scrolls sideways when it doesn't fit (`:18-21`, `:39`). DESIGN.md says only a phone scrolls it (`DESIGN.md:673`), but Al-khair scrolls it on his laptop (9 Dec). By a rough count, the 11 tabs need about 1,200px (TBC: T3-1 measures it).
- **Settings:** F `apps/lead-finder/admin/settings.tsx` shows one group at a time (`:1-5`), picked with `Segmented` (`:403`). There are 15 groups (F `settings-groups.ts:67-82`: Money, Claude, AI tasks, AI helpers, Runs, Why now, Call prep, Research, Sources, Call notes, Deals, Reporting targets, Calendar, Ops and Finance). DESIGN.md gives `Segmented` to "a choice of one from a few" (`DESIGN.md:322`). 15 isn't a few.
- **Below the Settings card:** the names the mic learned (`:479`), then "Set on the server" (`:483`).
- **A group** shows in two columns from a laptop up, so it fits on one screen (`:416`). The open group is kept only in the page's memory (`:305`), so a link can't open it and Back doesn't return to it.

**The run email and the settings** (Part 4)
- **The list:** `lead_finder_notify_emails` (`core/config.py:677-679`): "Who gets the email when a scheduled Lead Finder run ends". A comma-separated list, set only on the server (`engine/.env` and App Platform), checked at `:1248-1269`. Empty means no email. It isn't on the Settings page at all.
- **The email:** `apps/lead_finder/run_email.py:231-272`. Only a scheduled run that ended for good (`done`, `failed` or `cancelled`) sends one. A problem is logged and never breaks the run's end. It's called from `apps/lead_finder/runs.py:494`.
- **Settings:** a setting can be changed in Admin when it's in `EDITABLE_KEYS` (`core/config.py`). Its row in `core.settings` (a JSON value, `core/prefs/models.py:23`) is kept only when it differs from the server's value. There are 6 kinds: int, decimal, bool, choice, choice_or_null and text (`core/prefs/schemas.py:24`). None is a list. A change applies from the next run. Only the Platform admin may read or change Settings (`core/api/settings.py:39`, `:59`, `:76`).

**Database:** the newest migration is `0052_v36_new_signs` (`core/db/migrations/versions/`). This plan adds one, `0053_v37_people` (Parts 1 and 2). Part 4 needs none: a list fits the JSON value.

## How each part touches the other tabs

- **Part 1:** People, a new Welcome page beside the sign-in page, and the sign-in log (new events).
- **Part 2:** People, and every list or picker of people in every tab, like owners, approvers and Calendar. A deleted person's past work keeps their name everywhere.
- **Part 3:** the top of every Admin tab, and the Settings tab.
- **Part 4:** Settings → Runs, and the run email.

## Choices made for you

**Part 1: Invites**

1. **An invite is the usual way in.** Add person's last part has two ways: "Send an invite" (picked to start) and "Set a password now" (today's way, kept). With an invite, the account gets a random password nobody sees, until the person sets their own.
2. **The link** looks like `https://<the site>/welcome#<code>`. The code is 32 random bytes. It works once, for 7 days. It sits after the #, so it never reaches the server's logs.
   - Only its hash is saved, for the lookup, like a session. An encrypted copy (`core/auth/shown.py`) lets "Copy invite link" give the same link again, until it's used or ends. With no key, the link shows once, and "Send again" makes a new one.
3. **The email** goes at once to the account's email, from `EMAIL_FROM`. The Platform admin is its `reply_to`, so a reply reaches them. It says who added the person, the link, how long it works and what they sign in with. No password is ever in an email.
4. **A non-Contour address gets a warning, not a block.** If the email's domain isn't in `internal_email_domains`, Add person says so under the email box. A typo there would send a sign-in link to a stranger. The result also names the address the invite went to.
5. **The Welcome page** opens without sign-in, like the sign-in page. It says "Welcome to Contour, Jo." and what they'll sign in with, and it has a password box with today's rules. "Set password and sign in" signs them in at once.
   - Opening the page doesn't use the code. Only the button does. So an email scanner that opens links can't use it up.
   - A used, ended or unknown link says so, and names who to ask (the Platform admin's name, `users.platform_admin_name`).
   - If someone else is signed in on that browser, the page says so and offers "Sign out and carry on".
   - It has sign-in's waits by internet address (`ip_wait`) and the same origin checks.
6. **People shows where each invite stands.** A row says "Invited 9 Dec · hasn't joined yet" until the person sets their password. Then it shows "Last signed in", as today.
   - The row has "Copy invite link" and "Send again". "Send again" emails the link again, or a new one if it ended.
   - A person who has never signed in, like one added with a password, gets "Send an invite" in their row too.
7. **The sign-in log** records "invite sent" and "invite used", with who and from where, like other account changes.
8. **The old way stays.** "Set a password now" works as today, with Show password and Copy sign-in details.

**Part 2: Delete**

9. **Delete keeps the record.** It hides the person and stops their sign-in. Their past work keeps their name, and Restore brings them back. A true erase isn't in this plan: about 30 columns point at a person, and Finance's claims refuse it.
10. **What Delete does, in one step:**
    - switches sign-in off and ends every session;
    - disconnects their Outlook calendar (its keys are deleted);
    - clears their HubSpot user, so it's free for someone else (the sign-in log keeps which it was);
    - stops their invite link;
    - and stops the jobs made for them, like the weekly report, First calls and the morning pre-reads. 7 places already skip a switched-off person. T2-2 checks the rest.
    - Nothing is written to HubSpot. Claims they sent still go through Finance.
11. **Who and where.** The Platform admin only, as for all of People. Not your own account, and not the Platform admin's, as for switching off today. A Delete button sits on each row, and at the bottom of Edit person.
12. **One confirm, then Undo.** "Delete Jo Sample?" says what happens, with "Delete" and "Cancel". Then a toast says "Jo Sample is deleted." with Undo.
13. **Deleted people** sit in a "Deleted (2)" list under People's table, folded. Each says "Deleted 9 Dec by Al-khair" and has Restore.
    - Restore brings them back as they were, signed out. Their HubSpot user comes back if no one else has it. Their Outlook needs connecting again.
14. **Their email and username stay theirs.** Add person with a deleted person's email says "Jo Sample had this email, and was deleted on 9 Dec." and offers "Restore Jo instead". So one person never gets two accounts.
15. **New work can't pick them, but past work still shows them.** Every picker hides a deleted person, like owners, approvers, assign-to and Calendar. History still shows them, like a call's "Logged by Jo Sample", the Activity page and the sign-in log. T2-2 sorts each list by this rule.
16. **The sign-in page** refuses a deleted account with the same words as a switched-off one, so it gives nothing away.

**Part 3: Admin without scrolling**

17. **Admin's tabs wrap.** Where the row doesn't fit, the tabs wrap onto a second line instead of scrolling sideways. Each tab keeps its place, and the underline still slides. On a phone (under 640px), one list at the top ("Admin section") holds every tab, so the page doesn't start lower.
18. **Settings gets a side list.** From 1024px, the groups sit in a list on the left of the Settings card: all 15 in view, with the open one marked. "Names the mic learned" and "Set on the server" are its last two entries, so nothing waits at the bottom of the page.
    - The list stays in view while a long group scrolls.
    - The open group is in the address (`?group=runs`), so a link opens it and Back works.
    - A group with a change not saved yet shows a dot. A group with a refused value still opens by itself, as today.
    - Under 1024px, one list at the top of the card ("Settings group") holds every group.
19. **Nothing else moves.** Each setting's row, Save, Reset and "Show the details" work as today. The group names stay.

**Part 4: The run email list**

20. **The list moves to Settings → Runs,** as "Who gets the run email". `lead_finder_notify_emails` joins `EDITABLE_KEYS`. The server's list stays as the starting list. So nothing changes on live until someone edits it, and Reset goes back to it.
21. **A new kind of setting: a list of emails** (`emails`). Each address is checked as today (`core/config.py:1262-1269`), in lower case, each once, 20 at most (Resend's limit for one email). The page shows each one as a chip with ×, and a box to add one: Enter, a comma or a paste adds it. Empty means no run email, as today, and the row says "No one gets the run email."
22. **Pick from People.** The add box suggests the emails of people with an account as you type. Any address is allowed. A non-Contour one shows Part 1's warning.
23. **Send a test.** A button by the list sends a short test email to the saved list now, so you know it arrives: "Test email sent to 3 addresses.", or the email's own plain error. At most once a minute.
24. **A change applies from the next scheduled run,** like every setting. T4-1 checks that the run email reads the saved list, not only the server's (TBC).

**Every part**

25. **One migration, `0053_v37_people`.** On `core.users`: when a person was deleted and by whom, and the invite's code (its hash and an encrypted copy), when it was sent and when it ends. Four new events in the sign-in log's list: invite sent, invite used, account deleted and account restored.
26. **Made-up names only,** like "Jo Sample" and "Northwind", in code, tests, this plan and commits. Tests use made-up addresses, like `jo.sample@contourinteriors.com.au` and `jo@example.com` for an outside one.

## Words on screen

- **Part 1:** "Send an invite" · "Set a password now" · "Invite sent to jo.sample@contourinteriors.com.au." · "Copy invite link" · "Link copied. It works once, for 7 days." · "Send again" · "Invited 9 Dec · hasn't joined yet" · "This isn't a Contour address. Check it before the invite goes." · "The email didn't go: <the email's plain error>. Copy the link and send it yourself."
- **The Welcome page:** "Welcome to Contour, Jo." · "You'll sign in with jo.sample." · "Set password and sign in" · "This link has ended or was already used. Ask Al-khair for a new one." · "You're signed in as Al-khair Pama on this browser." · "Sign out and carry on"
- **The email:** the subject "Your Contour account". The text: "Al-khair Pama added you to Contour. Set your password here: <link>. The link works once, for 7 days. You'll sign in with jo.sample."
- **Part 2:** "Delete" · "Delete Jo Sample?" · "They're signed out now and can't sign in. Their calls, notes and claims stay, with their name. You can restore them from Deleted." · "Jo Sample is deleted." · "Undo" · "Deleted (2)" · "Deleted 9 Dec by Al-khair" · "Restore" · "Jo Sample had this email, and was deleted on 9 Dec." · "Restore Jo instead"
- **Part 3:** "Admin section" · "Settings group" · "Names the mic learned" · "Set on the server (12)"
- **Part 4:** "Who gets the run email" · "The email when a scheduled Lead Finder run ends." · "Add an email" · "No one gets the run email." · "Send a test" · "Test email sent to 3 addresses." · "20 at most."
- Errors follow PLAN-V15's words. No setting names or file names on screen (F `test/screen-words.test.ts`).
- Every word here is TBC at Al-khair's look (A4).

## Who builds it

One session builds every step in order. It hands each step to the right agent and keeps the plan, the ticks and the commits itself.

| Work | Agent | Skills |
|---|---|---|
| Backend: invites, the Welcome routes, Delete and Restore, the lists of people, the `emails` setting, the test email, the migration and the contract | `backend-agent` | `api-change`, `db-migration` |
| Screens: People, the Welcome page, Admin's tabs, the Settings list, the run email row | `frontend-agent` | `ui-build`, `design-review` |
| Each part's check | `review-agent` | `flow-trace`, `security-check`, `user-sim` |

## How to work this plan (in a cloud session)

Same as PLAN-V36's "How to work this plan", with `plan-v37` for `plan-v36`:
- **Start on `plan-v37`, not `master`.** At claude.ai/code, pick the branch `plan-v37`, then say `implement v37`. The branch is on GitHub with this plan (pushed on 9 Dec).
- **Never push `master`.** A push to `master` deploys the live site.
- **No keys in the cloud.** The email uses the log sender (`EMAIL_PROVIDER=log`), so nothing leaves. Real emails wait for M2.
- **Two lanes may run at once,** each in its own worktree and branch, joined into `plan-v37` as merge commits:
  - P (`plan-v37-p`): Parts 1 and 2, in order. They share `core/api/people.py`, F `people.tsx` and the migration.
  - S (`plan-v37-s`): Parts 3 and 4, in order. They share F `settings.tsx`.
- **Files both lanes touch,** joined one at a time and fixed by hand: the generated files, made again after each join (`uv run engine openapi`, then `npm run types`), and F `test/screen-words.test.ts`. After the join, Part 4's suggestions hide deleted people (Part 2).
- **Nothing that works today may break.** The full fast suites pass after every join. Each part's check runs `user-sim` on the tabs it touches.
- **Tick each step when it's done,** with its commits, and push `plan-v37`. Save to the AI Brain when usage runs low.

## Before the build starts

- [ ] **S0. The branch and the computer** (the cloud session).
  - `plan-v37` is on GitHub with this plan: `git fetch origin`, `git switch plan-v37`, `git pull`.
  - Set up the computer, as in PLAN-V29.
  - Run the baseline and write the counts in the Log.
  - Check that the newest migration is still `0052_v36_new_signs`.
  - **Done when:** the fast backend tests and the website tests pass, and the Log has the baseline.
- [ ] **S1. At the laptop (Al-khair).** The build doesn't wait for these.
  - First, PLAN-V36's open laptop steps (its M1's laptop half and M2's checks), so a problem traces back to one plan.
  - On live, in App Platform: `EMAIL_PROVIDER` is `resend`, with `EMAIL_API_KEY` and `EMAIL_FROM`. `APP_URL` (or `PUBLIC_ORIGIN`) is the live address, so a link in an email opens the live site. Show password works on a test person, so its key is there (choice 2).
  - Pick an address you can read for M2's real invite (A3).
  - **Done when:** the Log has each one.

## Part 1: Invites

- [ ] **T1-1. The invite code and the Welcome routes.** (`core/auth/models.py`, the migration `0053_v37_people`, a new `core/auth/invites.py`, `core/api/auth.py`, `core/auth/shown.py`, `core/auth/throttle.py`.) Choices 2, 5, 7 and 25.
  - The code: made, hashed, sealed, used once, and ended after 7 days.
  - `POST /api/v1/auth/welcome/check` takes the code. It gives the person's first name and what they sign in with, or plain words for a used, ended or unknown code.
  - `POST /api/v1/auth/welcome` takes the code and a password (today's rules). It sets the password, uses the code, clears the kept copy of a made password, records "invite used", and signs them in.
  - Both are open without sign-in, with sign-in's waits by internet address and its origin checks.
  - **Done when:** tests show a code works once; a used, ended or unknown code gets plain words; a weak password gets today's words; the person signs in with the new password; only the hash and the encrypted copy are saved; many wrong codes from one address wait like sign-in; and the migration goes up and down.
- [ ] **T1-2. Add person invites, and Send again.** (`core/api/people.py`, `core/auth/admin.py`, `core/email/`, a new invite email, the contract.) Choices 1, 3, 4, 6 and 8.
  - `POST /people` takes `invite` (true or false). The website sends true to start. With true, no password is shown: the answer has the link, when it ends, and whether the email went. Left out, the answer is today's, so nothing that calls it today breaks.
  - `POST /people/{id}/invite` sends again: the same link if it still works, else a new one. `GET /people/{id}/invite` gives the link to copy (TBC: one route with a "send" switch).
  - Each person in `GET /people` says where their invite stands.
  - An email that fails never stops the account: the answer says so, and the link is still there.
  - **Done when:** tests with the log sender show the email holds the link and the reply address, and no password; a failed email still gives the link; "Send again" on an ended link makes a new one, and the old one stops; a person who has never signed in can get an invite; and the contract and the website's types are made again.
- [ ] **T1-3. The screens.** (F `apps/lead-finder/admin/people.tsx`, `people-extras.tsx`, a new F `auth/welcome-page.tsx`, F `router.tsx`.) Choices 1 and 4 to 8.
  - Add person's two ways, the warning for a non-Contour address, and the result: "Invite sent to …" with "Copy invite link".
  - A row's invite status, "Copy invite link" and "Send again".
  - The Welcome page at `/welcome`, outside the app frame, like `/login`. It reads the code after the #, and never puts it where the server sees it.
  - **Done when:** the website tests cover both ways of adding, the warning, copying, Send again, and the Welcome page (a good link, a used one, an ended one, a weak password, and someone already signed in), at 1440 and 390 px, by keyboard alone. Built, waiting for a look.
- [ ] **T1-4. The check of Part 1.** The `review-agent` runs `flow-trace` from Add person to the email, the Welcome page and the first sign-in; `security-check` on the code, the waits, the email and the log; and `user-sim` on People and the Welcome page.
  - **Done when:** the findings are fixed or in the Log.

## Part 2: Delete

- [ ] **T2-1. Delete and Restore.** (`core/api/people.py`, `core/auth/models.py`, the migration, `core/auth/users.py`, the sign-in route, `apps/calendar/` for the Outlook keys, `core/hubspot/owners.py`.) Choices 9 to 14 and 16.
  - `DELETE /api/v1/people/{id}` does choice 10's steps in one transaction, and records "account deleted" with what it changed. `POST /api/v1/people/{id}/restore` puts it back and records "account restored".
  - `GET /people` gives each person's `deleted_at`, and who deleted them.
  - Add person with a deleted person's email or username gets a 409 that names them, so the page can offer Restore.
  - Sign-in refuses a deleted account with the switched-off words.
  - **Done when:** tests show a deleted person can't sign in, and their sessions end; their Outlook keys are gone; their HubSpot user is free; their calls, claims and runs keep their name; nobody can delete their own account or the Platform admin's; a Viewer, Staff or Admin gets 403; Restore brings back the HubSpot user only when it's free; a deleted person's invite link stops; and the 409 names them.
- [ ] **T2-2. Every list of people.** (Every `select(User)` outside the tests, and the 7 places that check a switched-off person.) Choice 15.
  - Find each list and picker of people, and each job made for one person. Hide a deleted person from pickers and jobs. Keep them in history.
  - **Done when:** the Log has a table of each list or job and what it does now, and each changed one has a test.
- [ ] **T2-3. The screens.** (F `people.tsx`, the Add person sheet.) Choices 11 to 14.
  - Delete on each row and in Edit person. The confirm, the toast with Undo, the "Deleted" list with Restore, and Add person's "Restore Jo instead".
  - **Done when:** the website tests cover Delete, Undo, Restore, the Deleted list and Add person's offer, and show no Delete on your own row or the Platform admin's, at 1440 and 390 px, by keyboard alone. Built, waiting for a look.
- [ ] **T2-4. The check of Part 2.** The `review-agent` runs `security-check` on who may delete and what stays; `flow-trace` from Delete to sign-in, the lists and Restore; and `user-sim` on People and a few pickers (owners, approvers and Calendar).
  - **Done when:** the findings are fixed or in the Log.

## Part 3: Admin without scrolling

- [ ] **T3-1. Admin's tabs wrap.** (F `apps/lead-finder/admin/index.tsx` and its comment.) Choice 17.
  - Measure today's row at 1024, 1280, 1366 and 1440 px, and write it in the Log.
  - Wrap where it doesn't fit. Under 640px, the "Admin section" list. Keep each tab's address, the underline and the purpose line.
  - **Done when:** a script, like `scripts/run-page.js`, shows every tab in view with no sideways scroll at 1024, 1280, 1366 and 1440 px, and the list on a 390px phone; and the website tests cover both. Built, waiting for a look.
- [ ] **T3-2. Settings' side list.** (F `apps/lead-finder/admin/settings.tsx`, `settings-groups.ts`, `learned-names.tsx`.) Choices 18 and 19.
  - The list, its two extra entries, the address, the dots and the list for narrow screens.
  - **Done when:** the website tests show all 15 groups and the two entries at 1440 and 1280 px; the list stays in view while a long group scrolls; `?group=` opens a group and Back works; a group with a change not saved shows its dot; a refused value still opens its group; and a phone shows the "Settings group" list. `design-review` passes. Built, waiting for a look.
- [ ] **T3-3. The check of Part 3.** The `review-agent` runs `design-review` and `user-sim` on every Admin tab, at 1440, 1280 and 390 px, and by keyboard alone.
  - **Done when:** the findings are fixed or in the Log.

## Part 4: The run email list

- [ ] **T4-1. The list as a setting.** (`core/prefs/schemas.py`, `core/prefs/service.py`, `core/config.py`, `apps/lead_finder/run_email.py`, `apps/lead_finder/runs.py:494`, `core/api/settings.py`, the contract.) Choices 20, 21, 23 and 24.
  - The `emails` kind, on both sides. `lead_finder_notify_emails` in `EDITABLE_KEYS`, with its words in `TEXT`.
  - The run email reads the saved list.
  - A route sends the test email (Platform admin only, at most once a minute).
  - **Done when:** tests show the next scheduled run's email uses a saved list; an empty list sends nothing; a bad address, a repeat or a 21st address gets plain words; Reset goes back to the server's list; the test goes to the saved list (log sender); and the contract and the website's types are made again.
- [ ] **T4-2. The row.** (F `apps/lead-finder/admin/settings.tsx`, `settings-groups.ts`.) Choices 21 to 23.
  - The chips, the add box with People's emails, the warning, the empty words and "Send a test".
  - **Done when:** the website tests cover adding, removing, pasting "a, b; c", a bad address, the 20 limit, saving, Reset and the test button, at 1440 and 390 px. After the join with Part 2, the suggestions hide deleted people. Built, waiting for a look.
- [ ] **T4-3. The check of Part 4.** The `review-agent` runs `security-check` on who can change the list and send a test, and that the log masks every address; and `user-sim` on Settings → Runs.
  - **Done when:** the findings are fixed or in the Log.

## Merge, checks and going live

- [ ] **M1. Merge** (`merge v37`, at the laptop).
  - Run `npm ci` in `engine/frontend`, then the checks the cloud can't run: the full suite with the memory model, and `npm run build`.
  - The migration on the laptop's database: up, down and up again.
  - On the laptop, with the log sender: add a made-up person with an invite, open the link from the log, set a password and sign in. Delete them, check sign-in is refused, then Restore.
  - Run the `merge-check` skill. Then `master` moves to `plan-v37`. **No push.**
- [ ] **M2. Deploy** (`deploy v37`).
  - Push `master`, which deploys. Check the deploy is active and `0053_v37_people` ran.
  - **A real invite:** add a test person with A3's address. Check the email arrives, the link opens the live Welcome page, and the new password signs in. Then delete the test person.
  - **The run email:** in Settings → Runs, check the list shows the server's addresses, then "Send a test".
  - **Before a rollback:** `0053` only adds columns and events, so it can stay if the code rolls back. Delete also switches sign-in off, so old code still keeps a deleted person out (TBC: T2-1 checks it).
- [ ] **M3. Look** (at the laptop). Al-khair looks at each screen marked "waiting for a look". Each fix goes in the Log.
- [ ] **M4. The docs.**
  - DESIGN.md: Admin's tabs wrap, with a list on a phone (this replaces the sideways row at `:673`); Settings' side list; Delete, Undo and Restore for a person; and the chips for a list of emails.
  - `engine/AGENTS.md`: invites, Delete as a hide that keeps the record, the `emails` kind, and `lead_finder_notify_emails` as a setting.
  - `.env.example` and `deploy/.env.example`: `LEAD_FINDER_NOTIFY_EMAILS` is the starting list, changed in Admin → Settings → Runs.
  - The root `AGENTS.md`, and the AI Brain.

## Waiting on

The build doesn't wait for these. Each step uses the answer that's there when it starts, or the plan's choice.

**Al-khair (A)**
- A1. How long an invite link works. Planned: 7 days.
- A2. Delete keeps the record, with Restore. A true erase would be a later plan. Planned: keep the record.
- A3. An address you can read, for M2's real invite.
- A4. The words on screen and in the email. Planned: as in "Words on screen", settled at the look.

**Levi (L)**
- Nothing. Admin is the Platform admin's alone.

## Risks

- **An invite link is a key to an account.** It works once, for 7 days. Only its hash is saved, guesses wait like sign-in, and the code stays out of the server's logs. Delete stops it.
- **A typo in the email sends that key to a stranger.** The warning for a non-Contour address and the result's "Invite sent to …" help catch it. Delete stops the link.
- **The email doesn't arrive** (spam, a wrong `EMAIL_FROM`, or Resend down). The link is always there to copy, and the row says if the email failed. M2 tests a real one.
- **A deleted person still shows somewhere,** like a picker or a job. T2-2 checks each list and job, with a test each.
- **Delete by mistake.** One confirm, Undo in the toast, and Restore in Deleted.
- **Wrapped tabs push the page down** by one line on a laptop (about 40px, TBC). Settled at the look.
- **A push deploys.** A push to `master` by mistake goes live.

## Not in this plan

- **A true erase** of a person and their data, like for a privacy request.
- **"Forgot password" by email,** and a reset link instead of a typed password. Part 1's code can serve it later.
- **A "Find a setting" box,** or the Settings groups in the command menu.
- **Run emails for runs started by hand,** and moving other server lists to Settings.
- **Inviting many people at once.**

## Log

- 9 Dec 2026, written at the laptop from Al-khair's exploratory list of 9 Dec and the chat of the same day.
  - **GitHub was checked first:** `master` moved from `fcb4ec0f` to `bedd5767` by fast-forward, the same as `origin/master` (PLAN-V36 joined and deployed, and the run page as design 2C).
  - **The code** was read on 9 Dec (see "What exists already").
  - **The branch:** on Al-khair's word ("Please push it to the github."), the plan was committed on `master`, and `plan-v37` was made from it and pushed, so a cloud session can start on it. `master` has the plan commit too, but isn't pushed, because a push to `master` deploys.
