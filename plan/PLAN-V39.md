# The demo site: plan, version 39

This plan builds a second copy of Contour HQ that holds only made-up data, at `demo.contourhq.online`. It is for showing tabs to Levi and the team, and for training people, without touching the live site.

1. **A demo site.** The same app on its own server and database, with made-up data in every tab.
2. **A switch per project.** Settings → Demo lists the projects. On shows a project with its samples. Off hides it.
3. **Nothing real, and no Claude usage.** No keys, fake AI and a fake HubSpot, no emails, and made-up names only.
4. **Fresh every day.** A reset each night, and "Reset now", with dates counted from today.

One session builds it, in four parts, on `plan-v39`, in one lane, to keep Claude usage low. The DigitalOcean app, its database, the DNS record and the passwords wait for Al-khair at the laptop.

**TBC** means to be confirmed.

- **Status:** written on 18 Dec 2026 in a Claude Code session on the web, from Al-khair's chat of 18 Dec. Checked against the code on `master` (`5e387b4`). Not built yet.
- **Built by:** Al-khair's Claude Code at the laptop, when he says `implement v39` there ("for me to run through locally"), or a cloud session. **Signed off by:** Al-khair, for the code, the screens and every DigitalOcean step.
- **Last updated:** 18 Dec 2026.
- **Progress:** Before the build: 1 of 2 (S0). Parts 1 to 4: 6 of 11 (T1-1 to T2-3). M1 to M4: 0 of 4. On DigitalOcean: the demo's database is made (see the Log).
- **Sources:**
  - Al-khair's chat of 18 Dec, in the cloud session that joined PLAN-V38 (his words are below).
  - The code on `master` (`5e387b4`), read on 18 Dec (see "What exists already").
  - The DigitalOcean notes in `.claude/skills/digitalocean/` (prices read on 20 Nov 2026).
- **Comes after:** [PLAN-V38](PLAN-V38.md) (the Strategy meeting tab), joined into `master` and pushed on 18 Dec. Its laptop checks (M1), deploy check (M2) and switch-on (M3) are still open. S1 does its M1 and M2 first.
- **What this plan changes in earlier plans:**
  - **The fake backend** (PLAN-V6 and every plan since, `tests/e2e/serve.py`): its samples move to one home that the demo shares. It still starts with the same samples.
  - **`engine/AGENTS.md`, "Which backend is running":** a third backend, the demo.
  - **The `digitalocean` skill:** a second app and a second database server.
  - **Live doesn't change.** The demo's parts are off there, and its runner never ships in live's image.

## Al-khair's asks (18 Dec), in his words

1. "So I want to develop a feature whereas I can just switch whereas the swich to seed a data for each projects. In the settings, it list the projects and I can jsut swithc to turn it off means it will not appear, turn on to showcase the test data, and making sure it doesnt really affect the live production, just to shwocase."
2. "bt heres the thign should I buy another domain fro it ?"
3. "so is this the most safe thing to do right ? and my question is does it cost a lot to run ? like usage ?"
4. "What I mean is in this claude subscription when impkeenting the plan"
5. "ah just write to me the plan and then push it to the github for me to run throigj locally"

## Go signals

| Say | Where | What it does |
|---|---|---|
| `implement v39` | the laptop, or a cloud session | S0, then Parts 1 to 4 in order, from the first step that isn't ticked |
| `merge v39` | the laptop | the checks, a local run of the demo, the `merge-check` skill, then `master` moves to `plan-v39`. No push |
| `deploy v39` | the laptop | pushes `master` (live deploys, with the demo off), then makes the demo's database and app, its domain and its first account (M2) |

- Saying `implement v39` is Al-khair's word for S0, and for pushing `plan-v39` to GitHub after each step. Never `master`.
- **A push to `master` deploys the live site** (since 1 Dec 2026). So a merge never pushes. The push is the deploy.
- **The demo's app and database cost money.** They are made only on Al-khair's word, at the laptop.

## Decided in chat (18 Dec)

1. **A separate demo site, not samples inside live.** Sample rows next to real ones would leak into real numbers and actions: Reporting's totals, Today, the weekly email, Finance's export for Xero, and HubSpot sends. Every one of hundreds of database reads would need a "skip samples" check, and one miss shows fake numbers as real. This was the recommendation in chat. Al-khair then asked about its domain, its cost and this plan (A1 confirms it).
2. **Its own database server.** Live's database server allows 22 connections, and a live deploy already uses about 19 (DATABASE.md). A demo on the same server could block live during a deploy.
3. **A free subdomain, `demo.contourhq.online`.** No new domain. Live's sign-in cookie (`__Host-contour_session`) has no Domain, so it never reaches the demo, and the other way round.
4. **No usage costs.** The demo has no Claude key, and its AI gives saved sample answers. The fixed cost is about US$27 to US$43 a month (TBC).
5. **Built in one lane,** with one review at the end. Helper agents side by side use the most Claude usage, because each reads the code again. The guess is about PLAN-V37's usage, which took about 6 hours of building (TBC).
6. **The DigitalOcean and DNS steps are Al-khair's, at the laptop.** The cloud session has no doctl, no key and no connector, and DigitalOcean keys stay out of the cloud: one could delete the live app and database.

## Words used here

- **Live:** `contourhq.online`, the real site.
- **Demo site:** the second copy, with only made-up data, at `demo.contourhq.online`.
- **Samples:** the made-up data, with names like "Northwind", "Sample Freight Pty Ltd" and "Jo Sample".
- **Fakes:** stand-ins for outside services (Claude, HubSpot, Outlook). They answer from saved samples and reach nothing.
- **The fake backend:** today's test copy for browser checks, `engine/backend/tests/e2e/serve.py`. The demo grows from it.
- **Demo mode:** the server setting `DEMO_MODE=true`. Only the demo's app sets it.
- **Reset:** wipes the samples and fills them again, with dates counted from today. People, passwords and the switches stay.

## What exists already (so nothing is built twice)

Read on 18 Dec 2026 on `master` (`5e387b4`). Backend paths are from `engine/backend/`, website paths (marked F) from `engine/frontend/src/`.

**The fake backend** (`tests/e2e/serve.py`, 3,242 lines)
- It runs the real app on its own database (`leadfinder_e2e`), wiped on every start (`prepare_database`, `WIPED_TABLES`).
- It blanks the Claude, Signal Hire, Core Signal, ABN Lookup and HubSpot keys before anything reads the settings, whatever `engine/.env` holds (`use_e2e_database`).
- It wires the fakes into the app (`build_app`): `FakeClaude` (`tests/lead_finder/samples.py`) for runs and research, `HelperClaude` for Reporting's AI helpers, a `FakeHubSpot` with every permission (`tests/core/hubspot_fake.py`, through `fake_hubspot`), and a fake Microsoft for Calendar (`fake_microsoft`, with the made-up `CALENDAR_ENV`).
- It fills samples for nearly every tab, with dates relative to today, in `main`'s order: Signal Hire's lead, Research reports, Deals, Core Signal growth, Reporting, Ops, Calendar, Finance's claims and Card coding, the AI helpers, and the Strategy meeting (8 key projects, a past meeting and its actions). The `seed_*` and `add_sample_*` functions do it. Some need others first: the Strategy meeting needs Reporting's deals and the demo Admin.
- `--auth` turns sign-in on and makes a demo Admin (`make_demo_admin`): a Platform admin, Pat in HubSpot, with a new random password at each start.
- **Two things the demo can't keep:**
  - It loads the real client export (`projects/leads/research/COMPANIES.xlsx`) into HubSpot's copy and into the fake HubSpot, when the file is there (`load_hubspot`, `fake_hubspot`).
  - It wipes the sign-in tables on every start.

**Live's image and app** (`.do/app.yaml`)
- `backend` builds from `engine/backend` with `engine/backend/Dockerfile`. Its `.dockerignore` keeps `tests/` out, so the fakes never ship to live (PLAN-V6 G1). Its size is `apps-s-1vcpu-2gb`, US$25 a month. Its settings include `SERVER_MODE`, `PUBLIC_ORIGIN: ${APP_URL}`, the `POSTGRES_*` values from `${db.*}`, `DB_POOL_SIZE: 4` and `DB_MAX_OVERFLOW: 0`. Keys are set in the dashboard, never in the spec.
- `web` is the static site from `engine/frontend` (`npm run build`).
- `migrate` runs `engine migrate` before each deploy. It also makes the first Platform admin from `FIRST_ADMIN_EMAIL` and `FIRST_ADMIN_PASSWORD` (and `FIRST_ADMIN_USERNAME`) when no Admin exists (`core/cli.py`).
- `db` is the `contour-db` cluster: PostgreSQL 18, `db-s-1vcpu-1gb`, 22 connections.
- A push to `master` deploys, although the spec says `deploy_on_push: false`.

**Projects and the menu**
- The projects to load are `apps` in `core/config.py`, a server-only list of 7: `lead_finder`, `companies`, `strategy_meeting`, `dashboards`, `finance`, `ops` and `calendar`.
- The server reads the loaded projects from `app.state.apps` in 64 places. Some are read for a person's request (Today in `core/api/today.py`, sign-in's `open_apps` in `core/api/auth.py`, the Running sign, Data, Activity). Others are read by jobs (`core/schedules/runtime.py`, the HubSpot copy).
- The website shows a tab from a person's ticks and sign-in's `openApps`: `hasFeature` and `canUse` in F `auth/can.ts`, and F `api/hooks/auth.ts`. An Admin sees every tab.

**Settings, sign-in and the page**
- **A setting** is a field in `core/config.py`, in `EDITABLE_KEYS`, with its words in `core/prefs/service.py`. Its group is picked on the website in F `apps/lead-finder/admin/settings-groups.ts`. Kinds: yes or no, a number, a text, a choice and a list of emails.
- **Roles:** `platform_admin`, `admin`, `staff` and `viewer` (`core/auth/features.py`).
- **Invites** (PLAN-V37) give a link to copy, so the demo can add people with no email.
- **The page frame** is F `shell/app-frame.tsx`. F `shell/connection-bar.tsx` is a model for a band across the top.

**Outside services and web reads** (`core/config.py`)
- **With a key or a login:** Claude (`anthropic_api_key`), HubSpot (`hubspot_service_key`), Signal Hire (`signalhire_api_key`, `signalhire_callback_secret`), Core Signal (`coresignal_api_key`, `coresignal_alerts_secret`), ABN Lookup (`abn_lookup_guid`), email (`email_provider`, `email_api_key`), Gemini for live voice (`gemini_api_key`), Outlook (`ms_tenant_id`, `ms_client_id`, `ms_client_secret`, `calendar_token_key`), and the Property Daily and Arealytics logins.
- **With no key, on by default:** newsletters read by RSS during a run (`newsletters_find_companies`) and the tools' feeds (`tool_feeds_find_companies`). They read real pages, so they would bring real company names into the demo.

**DigitalOcean** (`.claude/skills/digitalocean/`)
- APP.md has the sizes and prices, DOMAINS.md the custom domain steps, and DATABASE.md the database (backups, trusted sources, and 3 clusters at most on Tier 1).
- DOCTL.md has the commands, like `doctl apps spec validate <file>` (free, changes nothing) and `doctl apps create-deployment <app id> --wait`.

## Choices made for you

**The site**
1. **A second App Platform app, `contour-demo`,** in `syd`, built from `master` like live. It has its own `backend`, `web` and `migrate`. Planned: it deploys only when Al-khair says (`doctl apps create-deployment`), so a push to `master` never builds two apps (A4).
2. **Its own database server, `contour-demo-db`:** PostgreSQL 18, `db-s-1vcpu-1gb`, `syd1`, about US$15 a month (TBC). Inside it, one database named `contour_demo`. It is the account's second cluster of three, so a restore of live still fits.
3. **The address:** `demo.contourhq.online`, a CNAME where contourhq.online's DNS is run (DOMAINS.md, option 2), or DigitalOcean's own DNS if it runs that domain (TBC). Until the domain is live, the app's free `…ondigitalocean.app` address works.
4. **The size:** `apps-s-1vcpu-2gb` (US$25) to start, like live, because the memory model needs room. Then try `apps-s-1vcpu-1gb` (US$12) if memory stays under 80% (A6).

**Safety**
5. **`DEMO_MODE=true` makes a backend the demo.** It is off by default and never set on live. With it off, everything works as today.
6. **Live's image can't run the demo.** The demo's runner, its reset and its wiring of the fakes live in a new `demo/` folder (TBC name). Live's `.dockerignore` keeps it out, as it keeps `tests/` out. If `DEMO_MODE` is ever set where that folder is missing, the server refuses to start, with plain words in the log.
7. **The demo refuses to start** (plain words, naming the setting, never its value):
   - when any key or login from "What exists already" is set in its settings;
   - when its database isn't `contour_demo`;
   - when its database has people but no demo mark. The first start on an empty database writes the mark (planned: a row in an existing table, so no migration; TBC). Live's database has people and no mark, so a demo pointed at it stops.
   - At the laptop, a local flag blanks `engine/.env`'s keys first, as the fake backend does. On DigitalOcean, a key in the app's settings stops the start, so a mistake is seen, not hidden.
8. **No call leaves the demo.**
   - **Fakes:** Claude, HubSpot and Microsoft, as `build_app` wires them today.
   - **Off:** Signal Hire, Core Signal, ABN Lookup, Gemini, Property Daily, Arealytics, newsletters and the tools' feeds.
   - **Email:** the log sender only.
   - **A block:** at start, the demo refuses every web request to a host outside itself (TBC how, like a refusing transport for the web clients).
9. **Made-up names only.** Demo mode never opens the client export. A new sample fills HubSpot's copy and the fake HubSpot with about 40 made-up companies (TBC), so Companies, its search, call prep and look-alikes have something to show. Websites use `example.com`.

**The switches**
10. **Settings → Demo,** for the Platform admin, shows only in demo mode. It has one yes-or-no per project, named and ordered as the menu shows them, with "Reset now" below. Research and Deals go with Companies (TBC: their own switches). Planned: every project on at the start.
11. **Off hides a project everywhere a person looks:** the side menu and the phone's menu, its pages (today's "not here" page), its Home card, its Today items, its Reporting pages and the command menu. On brings it back at once. Its samples stay in the database. One helper gives "the projects shown now" for a person's request. Jobs keep every project.
12. **Reset** runs each night at 3:00 am Melbourne time (A5), and on "Reset now". It wipes the samples and fills them again with today's dates, and the fake AI's dates move with them. People, passwords and the switches stay. Samples tied to the fake backend's "demo Admin" (its claims, Ops jobs, Strategy projects and Calendar) go to the demo's Platform admin.

**People**
13. **Sign-in is on** (the demo is on the internet), with live's rules. The first Platform admin comes from `FIRST_ADMIN_EMAIL` and `FIRST_ADMIN_PASSWORD`, set by Al-khair as encrypted values in the demo app. No email is sent, so any address works.
14. **More people come by invite link.** Al-khair adds them in Admin → People and copies the link (PLAN-V37). Planned: a rep (Staff, with the usual ticks) and a viewer, to show what each role sees (A3).

**The look**
15. **A "Demo" band** across the top of every page, solid, not glass (TBC at the look). The browser tab's title starts with "Demo ·".
16. **The website learns it's the demo from the server.** Sign-in's answer and the health check say `demo: true`, so one website build serves both sites.

## Words on screen

Settled at the look (A5).
- **The band:** "Demo site · Made-up data. Nothing here reaches HubSpot, email or Claude."
- **Settings → Demo:** "Show in the demo" beside each project. "Reset now". "The demo resets every night at 3:00 am."
- **Reset's confirm:** "Reset the demo? Every sample goes back to how it started. People and switches stay."

## Who builds it

One session builds every step in order, in one lane. It does small steps itself and hands a big step to one agent at a time.

| Work | Agent | Skills |
|---|---|---|
| Backend: demo mode, the guards, the block, the samples' home, made-up companies, the reset and the switches' routes | `backend-agent` | `api-change`, `security-check` |
| Screens: the band, Settings → Demo, hiding a project | `frontend-agent` | `ui-build`, `design-review` |
| The image, the app spec and the docs | the session itself | `digitalocean`, `git-workflow` |
| The check at the end | `review-agent` | `flow-trace`, `security-check`, `user-sim` |

## How to work this plan

- **Start on `plan-v39`, not `master`.** At the laptop, the main folder stays on `master`, because the running app uses it. So run `git fetch origin`, then `git worktree add ../contour-v39 plan-v39`. Set the copy up as the `git-workflow` skill says, and say `implement v39` there. In a cloud session, pick the branch `plan-v39` first.
- **One lane, in order.** No lanes side by side (decided 5).
- **Never push `master`.** A push to `master` deploys the live site.
- **No keys.** The demo needs none. At the laptop, `engine/.env` holds live's keys: every demo test and local run blanks them first (choice 7).
- **Nothing that works today may break.** With `DEMO_MODE` off, every test passes as today, and the fake backend starts with the same samples (its browser scripts pass).
- **Tick each step when it's done,** with its commits, and push `plan-v39`. Save to the AI Brain when usage runs low.

## Before the build starts

- [x] **S0. The branch and the computer.** Done 18 Dec, at the laptop (see the Log).
  - `plan-v39` is on GitHub with this plan.
  - Set up the computer: at the laptop as usual, or in the cloud as in PLAN-V29.
  - Run the baseline and write the counts in the Log.
  - Check that the newest migration is still `0054_v38_strategy_meeting`. This plan plans no migration (choice 7).
  - **Done when:** the fast backend tests and the website tests pass, and the Log has the baseline.
- [ ] **S1. At the laptop (Al-khair, any time).** The build doesn't wait for these. Going live (M2) does.
  - First, PLAN-V38's M1 and M2, so a problem traces back to one plan.
  - Where contourhq.online's DNS is run (where the domain was bought, or DigitalOcean), and that you can add a record there. Also whether it has DNSSEC on, or CAA records (DOMAINS.md).
  - The demo's first account: an address (no email is sent) and a password, kept in a password manager. Never in the repo or the chat.
  - Room for a second database cluster: `doctl databases list --context contour` should show one (TBC), and Tier 1 allows three.
  - Whether Docker runs on the laptop, for T4-1's local image check.
  - **Done when:** the Log has each answer, never the password.

## Part 1: Demo mode, safe first

- [x] **T1-1. The setting and the guards.** (`core/config.py`, a new `demo/` folder, live's `.dockerignore`.) Choices 5 to 7. Done 18 Dec (`539a5017`).
  - `DEMO_MODE`, server-only, off by default.
  - The start-up checks of choices 6 and 7, and the demo mark on a new empty database.
  - **Done when:** tests show:
    - live's settings start as today;
    - `DEMO_MODE` without the `demo/` folder refuses to start;
    - demo mode with each key set refuses, and names the setting;
    - demo mode on a database that isn't `contour_demo`, or that has people and no mark, refuses;
    - an empty `contour_demo` gets the mark.
- [x] **T1-2. No call leaves the demo.** (`demo/`, the fakes' wiring from `build_app`.) Choice 8. Done 18 Dec (`3d248886`).
  - The fakes, the services that are off, the log sender, and the block on outside hosts.
  - **Done when:** a test starts the demo's app and tries each outside service and a web read from a run. Each one is faked, off or refused, and nothing leaves (TBC: how the test watches the network).
- [x] **T1-3. The demo's runner.** (`python -m demo.serve`, in `demo/`.) Choices 7, 12 and 13. Done 18 Dec (`1dcb51cc`).
  - In order: the checks, `engine migrate` (which makes the first Platform admin), the samples on a database that has none, then serve.
  - A local flag for the laptop, against a local `contour_demo` database.
  - **Done when:** at the laptop, the runner starts on an empty local database and serves the samples, with sign-in on; a second start keeps people and adds no second set of samples; and the fake backend still starts as before.

## Part 2: The samples

- [x] **T2-1. One home for the samples.** (`tests/e2e/serve.py`, and the new shared file `tests/e2e/samples.py`.) Done 18 Dec (`686d7c66`).
  - Move the `seed_*` and `add_sample_*` functions out of the fake backend's start-up, so they run on their own, in the same order and with the same needs.
  - The fake backend and the demo both use them. A new plan adds its samples there once, and both show them.
  - **Done when:** the fake backend starts with the same samples as before (its tests and every browser script pass), and the demo fills the same ones.
- [x] **T2-2. Made-up companies.** Choice 9. Done 18 Dec (`6c5cfefd`, and `f81fa227` for the sync, the import and the jobs).
  - About 40 made-up HubSpot companies (TBC), with offices, contacts, calls and a few deals, in HubSpot's copy and the fake HubSpot.
  - Made-up names, `example.com` websites, and phone numbers and emails that can't reach anyone (TBC: which reserved ranges).
  - **Done when:** Companies, its search, call prep and look-alikes show them in the demo, and a test shows demo mode never opens `COMPANIES.xlsx`.
- [x] **T2-3. Reset.** (`demo/`, a job, and one route for the Platform admin.) Choice 12. Done 18 Dec (`73227634`).
  - The wipe list: like `WIPED_TABLES`, without people, sessions and settings.
  - The nightly job, and "Reset now" (demo mode only).
  - **Done when:** tests show a reset keeps people, passwords and the switches; fills every sample with today's dates; answers 404 without demo mode; and a second reset at the same time waits for the first.

## Part 3: The switches and the band

- [ ] **T3-1. Settings → Demo, and hiding a project.** (`core/config.py`, `core/prefs/service.py`, the request-time reads of `app.state.apps`, F `settings-groups.ts`, F `auth/can.ts`, the menus.) Choices 10 and 11.
  - The switches and "Reset now", in demo mode only.
  - The helper for "the projects shown now", used by each place in choice 11.
  - **Done when:** tests show:
    - each switch hides and shows its project in each place of choice 11;
    - a hidden project's routes answer like a project that isn't loaded;
    - without demo mode there is no Demo group, and every route and menu is as today.
  - Built, waiting for a look.
- [ ] **T3-2. The band and the title.** (F `shell/app-frame.tsx`, sign-in's answer, the health check.) Choices 15 and 16.
  - **Done when:** the website tests show the band and the title only when the server says demo, at 390 and 1440 px, and the first visit grows by under 1 kB (TBC). Built, waiting for a look.

## Part 4: The image, the spec and the check

- [ ] **T4-1. The demo's image.** (A new Dockerfile, TBC like `engine/demo.Dockerfile`, with its own ignore file.) Choice 6.
  - It builds from `engine/`, so live's build from `engine/backend` doesn't change.
  - It holds the backend, `tests/` and `demo/`. It leaves out every `.env` file, `COMPANIES.xlsx` and `plan/shots/`.
  - It starts with the demo's runner.
  - **Done when:** where Docker runs (S1), both images build. Live's image has no `tests/` and no `demo/`. The demo's image starts on an empty local database and serves the samples. Without Docker, this check moves to M2's first build (TBC).
- [ ] **T4-2. The demo's app spec.** (A new `.do/demo.yaml`.) Choices 1 to 4 and 13.
  - A copy of live's spec with:
    - the name `contour-demo`, and the demo's image;
    - `DEMO_MODE: "true"`, and live's other settings;
    - the database `contour-demo-db`, `contour_demo`;
    - no keys, and `deploy_on_push: false`;
    - the domain `demo.contourhq.online`.
  - **Done when:** a test checks the spec holds no key and names no live part (`contour-db`, `contour-hq`), and `doctl apps spec validate .do/demo.yaml` passes at the laptop (free).
- [ ] **T4-3. The check.** The `review-agent` runs:
  - `security-check` on the guards, the block, both images and the samples (no client data);
  - `flow-trace` from a switch to the menu, and from "Reset now" to the refilled samples;
  - `user-sim` on the local demo as the Platform admin, a rep and a viewer, at 390 and 1440 px.
  - **Done when:** the findings are fixed or in the Log.

## Merge, checks and going live

- [ ] **M1. Merge** (`merge v39`, at the laptop).
  - Run `npm ci` in `engine/frontend`, then the full suite with the memory model, and `npm run build`.
  - Run the demo locally (T1-3) on an empty local database. Click through each project, switch each one off and on, and Reset.
  - Run the `merge-check` skill. Then `master` moves to `plan-v39`. **No push.**
- [ ] **M2. Deploy** (`deploy v39`, at the laptop, each step on Al-khair's word).
  - **Live:** push `master`, which deploys with the demo off. Check live is as before: the health check, sign-in and one tab.
  - **The database** (about US$15 a month, TBC). Always give `--region syd1`, or it goes to New York:
    - `doctl databases create contour-demo-db --region syd1 --size db-s-1vcpu-1gb --version 18 --context contour`
    - then `doctl databases db create <cluster id> contour_demo --context contour`.
  - **The app** (US$12 to US$25 a month): `doctl apps create --spec .do/demo.yaml --context contour`. Then, in the dashboard, set `FIRST_ADMIN_EMAIL` and `FIRST_ADMIN_PASSWORD` as encrypted values, and deploy again.
  - **Check:** the deploy is active; the demo opens on its `ondigitalocean.app` address; sign-in works; the band shows; and each project has its samples.
  - **The domain:** in the demo app, Networking, Domains, Add domain: `demo.contourhq.online`. Copy the CNAME target it shows. Add a CNAME named `demo` with that target where contourhq.online's DNS is run. Wait until it shows as live (minutes, up to 72 hours). Make it `PRIMARY` and deploy again, so `APP_URL` follows it (DOMAINS.md).
  - **Trusted sources:** only the demo app may connect to `contour-demo-db` (DATABASE.md).
- [ ] **M3. Look** (at the laptop). Al-khair looks at the band, Settings → Demo and each project, against DESIGN.md. Then he invites the people of A3 with a copied link. Each fix goes in the Log.
- [ ] **M4. The docs.**
  - `engine/AGENTS.md`: the demo in "Which backend is running", and where a plan adds its samples so the demo shows them.
  - The `digitalocean` skill: the second app and database, their sizes, costs and domain, and how to delete them (the domain first, then the app, then the database).
  - DESIGN.md: the Demo band.
  - The root `AGENTS.md`, and the AI Brain.

## Waiting on

The build doesn't wait for these. Each step uses the answer that's there when it starts, or the plan's choice.

**Al-khair (A)**
- A1. The demo site (planned), rather than browser-only samples inside live. Browser-only samples are safe, but shallow: buttons can't really save.
- A2. Off hides a project (planned), or a third state, "Empty", that shows day one (like "Set up Key projects"). Planned: not in this plan.
- A3. Who gets a demo account: Al-khair and Levi (planned), the whole team, or people outside Contour too.
- A4. The demo deploys only when Al-khair says (planned), or on every push to `master`.
- A5. The band's words, and the reset time. Planned: as in "Words on screen", and 3:00 am Melbourne time.
- A6. The size: start at `apps-s-1vcpu-2gb` (planned), then try `apps-s-1vcpu-1gb`.

**Levi (L)**
- Nothing to build. He gets a demo account at M3 if Al-khair says (A3).

## Risks

- **Demo mode by mistake on live.** Live's image has no `demo/` folder and refuses to start in demo mode, and live's spec never sets `DEMO_MODE`. A demo pointed at live's database stops at the mark check, before any reset.
- **A real key on the demo.** The demo refuses to start with any key or login set, and the block refuses outside hosts.
- **Real client names on a public site.** Demo mode never opens the client export (a test checks), web reads are off, and every sample uses made-up names and `example.com`.
- **Someone mistakes the demo for live.** The band and the title are on every page, and the address differs.
- **The demo drifts from live** as plans add tabs. Each plan already adds samples for its browser checks. With one home for them (T2-1), the demo shows them too.
- **Cost.** About US$27 to US$43 a month, fixed, with no usage costs (TBC). To stop it, delete the domain, then the app, then the database (DOMAINS.md).
- **It's on the internet.** Sign-in uses live's rules, and only made-up data sits behind it.

## What it costs

| Part | Each month | Notes |
|---|---|---|
| The backend | US$25, or US$12 | `apps-s-1vcpu-2gb`, or `apps-s-1vcpu-1gb` (A6) |
| The database server | about US$15 (TBC) | `db-s-1vcpu-1gb`, its own cluster |
| The website | free, or about US$3 (TBC) | like live's `web` (APP.md) |
| The subdomain | free | one CNAME on contourhq.online |
| Claude and other usage | US$0 | fakes only, and no keys |

- **In all:** about US$27 to US$43 a month, fixed (TBC). Traffic: 200 GiB a month is included.
- **Building it:** Claude Code usage of about PLAN-V37's, about 6 hours of building (TBC). No paid checks.

## Not in this plan

- **Samples inside live** (A1).
- **An "Empty" state** for a project (A2).
- **Sign-up for people outside Contour.** Accounts come by invite only.
- **Any real data** on the demo, even a copy of live's: it holds real clients.
- **Starting and stopping the demo** to save money. Delete it and make it again by hand if needed.

## Log

- 18 Dec 2026, written in a Claude Code session on the web, from Al-khair's chat of 18 Dec. Checked against `master` (`5e387b4`).
  - **The idea:** a switch per project to show test data, without touching live. The chat recommended a separate demo site (decided 1). Al-khair then asked about the domain (a free subdomain), the cost (fixed, with no usage costs) and the Claude usage to build it (about PLAN-V37's), and asked for this plan: "ah just write to me the plan and then push it to the github for me to run throigj locally".
  - **The code read:** the fake backend, live's image and spec, the settings, the menu's ticks, the sign-in cookie, the first admin, and the outside services' settings (see "What exists already").
  - **No DigitalOcean access from the cloud:** no doctl, no key and no connector (checked on 18 Dec). Every DigitalOcean and DNS step is at the laptop (decided 6).
  - **The branch:** `plan-v39`, made from `master` (`5e387b4`) with this plan and the root AGENTS.md's line, and pushed on Al-khair's word. `master` doesn't change.
- 18 Dec 2026, at the laptop: `implement v39`. Al-khair: "Please implement it plan-v39 and also you can touch the digital ocean for thed atbase thing and also the domain since you have my doctl key."
  - **S0 done.** The worktree `../contour-v39` is on `plan-v39` (`62278cc`). Its `engine/.env` holds only the five `POSTGRES_*` lines, so this copy has no key at all.
  - **The baseline:**
    - Backend fast tests: 6,924 passed, 28 skipped (395 s).
    - Website tests: 7,645 of 7,650 pass. 5 fail before any change, and on their own too: 4 in `apps/ops/jobs/jobs.test.tsx` ("the old tool's file") and 1 in `apps/companies/meetings/around-the-app.test.tsx` ("opens Meetings, upcoming"). A full run on the busy laptop fails 1 or 2 more by timeout (`apps/assistant/links.test.tsx`, `test/screen-words.test.ts`); they pass alone. Node 26.5. These belong to PLAN-V38's M1, not to this plan (TBC why).
    - The newest migration is `0054_v38_strategy_meeting`.
  - **S1, what doctl and DNS show** (read only):
    - The account has one app (`contour-hq`) and one database cluster (`contour-db`), so a second cluster fits.
    - contourhq.online's name servers are Cloudflare's. So the `demo` CNAME is added in Cloudflare, not with doctl.
    - Docker Desktop runs on the laptop.
    - A public DNS lookup shows no CAA, DS or DNSKEY record on contourhq.online: no DNSSEC and no CAA in the way.
    - Still Al-khair's: the first account's address and password.
  - **Part 1 done** (T1-1 `539a5017`, T1-2 `3d248886`, T1-3 `1dcb51cc`), by the `backend-agent`. No route added and no API change.
    - **The names:** the folder is `demo/`, and the runner is `python -m demo.serve`. `--local` is the laptop's flag, and `--migrate-only` is the server's migrate step. `core/demo.py` is core's only door to the folder.
    - **The mark** is the row `demo_site` in `core.settings`, so no migration. A second row, `demo_samples`, says the samples are filled. The Settings page reads neither.
    - **The block** (`demo/block.py`) works at two levels. Python's sockets refuse a connection or a name lookup for any host but this computer, and the web clients (`httpx2`, `httpx`) refuse a request to one. Only a lookup of the database's host passes. Each refusal logs `demo_outside_call_refused`. The tools' browser never starts in demo mode.
    - **The runner's order:** the settings check, the block on, a look at the database, the migration, the mark, the first Platform admin, the runner's own values, the samples, then the app.
    - **More than the plan asked:** `engine serve`, `engine migrate`, `engine import-hubspot` and every `lead-finder` command refuse in demo mode. Sign-in is forced on. `--local` refuses a database on another computer.
    - **Tests:** 7,052 fast tests pass, 28 skipped (128 new). `tests/demo` has 143 (17 need the database), all pass. Ruff and mypy are clean.
    - **Two database tests in `tests/core` fail, on `master` too** (checked at the laptop): `test_hubspot_deal_sync.py` (Windows can't start its subprocess) and `test_newsletters_list.py` (it expects both newsletters off). Not from this plan.
    - **The local run** (`--local`, port 8039): the first start made `contour_demo`, migrated, wrote the mark, made the Platform admin and filled 13 sample groups in about 5 seconds. Sign-in was on (401 without a session). The worktree's `COMPANIES.xlsx` was not opened: HubSpot's copy held 25 companies, all from the samples. A second start added nothing and kept the 3 people. The fake backend still started with its samples.
    - **Found, for Part 2:**
      - The daily HubSpot sync rewrites the copy from the stand-in, which doesn't hold Reporting's 15 made-up deals. So a sync empties the Deals list.
      - `POST /hubspot/import` still takes an uploaded export in demo mode.
      - Some jobs call Claude directly, with no stand-in, and Admin's Health page says to add `ANTHROPIC_API_KEY`.
      - A few samples still use `.com.au` websites.
    - **Not confirmed yet, for Part 4:** the block has only run on Windows. The image's build on Linux checks it.
  - **The demo's database is made** (18 Dec, on Al-khair's word: "you can touch the digital ocean for thed atbase thing"). This is M2's database step, done early.
    - The cluster `contour-demo-db`, ID `2db1dadc-dcb5-4dac-8138-812d4851b144`: PostgreSQL 18, 1 node, `db-s-1vcpu-1gb`, 10 GiB, `syd1`, with the tag `contour-demo`. About US$15 a month (TBC), from 18 Dec.
    - The database `contour_demo` is in it. The cluster is in the project "Contour HQ".
    - Its trusted sources are empty until the demo app exists. Then only the app may connect.
    - Its maintenance window is Tuesday 03:22 UTC, as DigitalOcean set it.
  - **Part 2 done** (T2-1 `686d7c66`, T2-2 `6c5cfefd`, the fixes `f81fa227`, T2-3 `73227634`), by the `backend-agent`.
    - **One home:** every sample is in `tests/e2e/samples.py`, and one function owns the order. The fake backend and the demo both call it. A new plan adds its samples there once.
    - **The companies:** 40 made-up HubSpot companies, in `tests/e2e/companies.py`, only for the demo. Each is written once, for the fake HubSpot, and our copy is made from it with the sync's own code. The demo's Companies list shows 69: these 40 and the older samples' companies.
    - **Nothing can reach anyone:** every website and email is on `example.com`, and a test reads every sample for one that isn't. Landlines are `0X 5550 XXXX`, and mobiles are eight numbers in `0491 570 XXX`. **TBC: check both against ACMA's list.** Its page couldn't be read on 18 Dec.
    - **The names:** 182 made-up names were checked against HubSpot's copy, by count only. None is in it.
    - **The reset** (`demo/reset.py`):
      - It keeps 6 tables: people (with their passwords and invites), sessions, the sign-in record, each person's choices, the settings and the database's version. It empties the other 78, and the run engine's saved steps.
      - A test fails when a new table is in neither list, so a later plan must place its tables.
      - It checks the demo's mark before it stops or deletes anything.
      - While it runs, every other request answers 503 `demo_resetting`, and the website asks again after 10 seconds. A second reset waits and gets the first's answer.
      - It ran in 2.4 seconds at the laptop.
    - **The route:** `POST /api/v1/demo/reset`, for the Platform admin only. On live it answers 404, like a route that isn't there. The contract and the website's types are made again.
    - **When it resets:** each night at 3:00 am in Melbourne, on "Reset now", and at a start when the samples are older than the last 3:00 am, half filled, or filled before the Platform admin existed.
    - **Today is Melbourne's day,** for the samples, the stand-ins and the runner.
    - **The three things Part 1 found are fixed:** a sync changes nothing in the demo; `POST /hubspot/import` answers 409 `demo_no_import`; and seven jobs that need a real service are held back.
    - **Tests:** 7,083 fast tests pass, 28 skipped. `tests/demo` has 188 and `tests/e2e` 34, all pass. Ruff and mypy are clean.
    - **Not run:** the whole of `tests/core`'s database tests (about 45 minutes; ten of its files ran and passed), and the other folders' database tests. They are M1's.
    - **Not confirmed yet:**
      - The night's reset has only run with a made-up clock.
      - On a deploy, the new copy resets while the old one still serves, so a visitor could see half-filled samples for a few seconds.
      - Two sample dates don't move with the day: the latest lead's `trigger_date` and `core.memory.source_date`.
    - **Still open in the demo:** a claim's receipt, a card statement, the Ops jobs sheet and a meeting transcript can still be uploaded. The reset wipes them each night.
    - **For Al-khair:** the schedules go back to their own times at each reset. Say if a change to one should stay, like the Settings page's choices.
