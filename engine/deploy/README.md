# Contour HQ on a server: the run book

Contour HQ runs in Docker: one command starts it, and one command updates it. This folder has the files and the steps. There are two ways to run it: **Docker on a server you look after** (this file, up to "A new server"), and **DigitalOcean App Platform**, where DigitalOcean looks after the server (see "On App Platform").

- **Last updated:** 2026-11-06. **TBC** means not confirmed yet.
- **Plan:** [PLAN-V6](../../plan/PLAN-V6.md), Parts G and H (Docker on a server). [PLAN-V8](../../plan/PLAN-V8.md) for DigitalOcean App Platform.
- **Tried so far (4 and 5 Nov):** everything in this folder, from a clean start, on a Windows laptop with Docker Desktop: a new database migrated from nothing, the real login page in a browser, a lead card, an update, a rollback, a stop and start, a backup and a restore. **Not tried:** a real server, DigitalOcean's managed database, a real HTTPS certificate (the laptop trial uses Caddy's own), and `engine create-admin` typed at its password prompt inside a container.

## The parts

- **web:** Caddy. The only part open to the internet (ports 80 and 443). It gets the HTTPS certificate by itself, serves the website, sends `/api` to the backend, and adds the security headers.
- **backend:** the engine. **One copy only.** The engine allows one backend for each database, so never scale it up.
- **migrate:** runs `engine migrate` once, before the backend starts.
- **db:** a Postgres of its own, for a trial on a laptop only. On the server the database is a managed one (DigitalOcean), and this part is not started.

The files:

- [docker-compose.prod.yml](docker-compose.prod.yml) joins the parts.
- [Caddyfile](Caddyfile) is Caddy's settings.
- [.env.example](.env.example) lists the settings and keys. The real file is `.env`, next to it, and is never in git.
- The Dockerfiles are in [../backend](../backend/Dockerfile) and [../frontend](../frontend/Dockerfile).
- [../../.do/app.yaml](../../.do/app.yaml) is the whole app for DigitalOcean App Platform (PLAN-V8).

## Before you start

- **A server** with Docker and its compose plugin, and ports 80 and 443 open to the internet.
- **A domain** whose DNS points at the server's IP address. Without it, Caddy can't get a certificate.
- **A database:** Postgres with pgvector. The managed one on the server, or the trial one on a laptop. The engine runs on Postgres 18 today. **TBC:** whether 17 passes the tests.
- **The keys:** Anthropic (needed), HubSpot (to copy HubSpot), Signal Hire (optional).
- **The login page.** Built and merged (PLAN-V6 C2 and C3, 5 Nov): a visitor who isn't signed in is sent to `/login`. The Account tab (C4) and the name (C5) come later, and nothing here waits for them.
- **Memory:** 4 GB is plenty to run it. Measured on a laptop, the backend uses about 150 MiB when idle, the database 55 MiB and Caddy 15 MiB, and the backend's memory model adds about 300 MiB when it first loads. The website build (`npm ci`, then Vite) needs more than all of that together, and was not measured (**TBC**), so add a 2 GB swap file to the server (see "A new server").

## First install

1. Get the code.

```bash
git clone <the repository address> contour
```

```bash
cd contour/engine/deploy
```

2. Make the settings file, and keep it private.

```bash
cp .env.example .env
```

```bash
chmod 600 .env
```

Open `.env` and fill it in: the domain, the database, the keys, and the first Admin's email and password. Every line says what it is for. Keep the `COMPOSE_FILE` line. It makes `docker compose` use the file in this folder. Without it, compose climbs to the folder above and starts the development database there instead.

3. Build and start. The first build takes several minutes: it also downloads the memory model (about 65 MB) into the image, so the backend never downloads it later. A build after a change takes about a minute, because the packages and the model are kept.

```bash
export TAG=$(git rev-parse --short HEAD)
```

```bash
docker compose up -d --build
```

The order is fixed: `migrate`, then `backend`, then `web`. Check that `backend` says `healthy`.

```bash
docker compose ps
```

4. Make the Admin account. **By itself:** if `FIRST_ADMIN_EMAIL` and `FIRST_ADMIN_PASSWORD` are in `.env`, step 3's `migrate` part already made it. Look for `Made the first Admin account` in its log. Then delete the `FIRST_ADMIN_PASSWORD` line from `.env`: once an Admin exists the settings are ignored, and a password shouldn't sit in a file for nothing. (**Not tried in Docker yet:** the tests ran it against a real database, not inside this container.)

```bash
docker compose logs migrate
```

**By hand,** if you left them out: it asks for the password twice and never shows it. Use at least 14 characters. A short phrase is fine.

```bash
docker compose run --rm -it backend engine create-admin --email you@example.com --name "Your Name"
```

5. Open `https://your-domain` and sign in. There is no sign-up page and no reset email: the commands below make accounts and reset passwords.

6. Look at the Schedules tab (Admin). The HubSpot copy is **on**, every day at 6:00 am. Find new leads is **off**. Do one run by hand first (Start a run), so the Schedules tab shows real prices. Then switch it on.

## An update

```bash
cd contour/engine/deploy
```

```bash
git pull
```

```bash
export TAG=$(git rev-parse --short HEAD)
```

```bash
docker compose build
```

```bash
docker compose run --rm migrate
```

```bash
docker compose up -d
```

The backend restarts, so a run in progress stops. It is marked **interrupted**. Open it and press Resume. Then check that `backend` is `healthy` and sign in.

## A rollback

Each build is named by its commit, so the older images are still on the server. Find the commit you want.

```bash
git log --oneline
```

```bash
export TAG=<the older commit>
```

```bash
docker compose up -d
```

If the update added a migration, the older code may not work with the changed database. Restore the database from before the update first (below). **TBC:** whether the engine will get a command to undo one migration.

## A restore

- **On the server:** DigitalOcean keeps daily backups and can restore to a point in time. It restores into a **new** database. Copy the new host, port and password into `.env`, then run `docker compose up -d`. The old database is not touched.
- **A trial database on a laptop:** save it, and load it back into an empty database.

`-T` stops Docker from adding a terminal to the pipe. Tried on 5 Nov: the file loads into an empty database without an error.

```bash
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip > backup.sql.gz
```

```bash
gunzip -c backup.sql.gz | docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB"'
```

## The Admin account

Reset a password. This also lifts a lock and ends that account's sessions.

```bash
docker compose run --rm -it backend engine reset-password --user you@example.com
```

End every session of every account.

```bash
docker compose run --rm backend engine sign-out-everyone
```

## Looking at it

```bash
docker compose ps
```

```bash
docker compose logs -f backend
```

The logs never hold a password, a key or a cookie. Caddy's own log drops cookies on purpose.

Check the security headers. You should see `Strict-Transport-Security`, `Content-Security-Policy` (with `frame-ancestors 'none'`), `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy`.

```bash
curl -sI https://your-domain
```

A file that isn't there must be a plain 404, never the home page. This should print `404`.

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://your-domain/assets/nope.js
```

The website installs as an app (Improvements 1, #9), so its service worker and manifest must be served as files, not as the home page. Each of these should print `200`. Caddy sends `Cache-Control: no-cache` on both, so a new `sw.js` is found at once. Checking this on the live site after the next deploy is **TBC**, and on App Platform too.

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://your-domain/sw.js
```

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://your-domain/manifest.webmanifest
```

## Stopping

```bash
docker compose stop
```

`docker compose down` removes the containers and keeps the data. **`docker compose down -v` also deletes the trial database and the HTTPS certificates. Never use `-v` on the server.**

## A trial on a laptop

1. In `.env`, set `SITE_ADDRESS=localhost`, `HSTS=max-age=0` and `COMPOSE_PROFILES=trial` (this adds a database of its own), and choose any database password. Leave `POSTGRES_HOST` out.
2. Build and start it, then make the Admin account as in "First install".

```bash
docker compose up -d --build
```

3. Open `https://localhost`. The browser warns about the certificate, because Caddy made it itself. Accept it for this trial.

When you are finished, `docker compose down -v` removes the trial database and the certificates with it.

## On App Platform (PLAN-V8: **live since 6 Nov 2026**)

The app is `contour-hq` in Sydney (SYD1), at https://contour-hq-mxeqw.ondigitalocean.app. DigitalOcean builds it from GitHub (`master`) and runs it, so there is no server and no Caddy to look after. [.do/app.yaml](../../.do/app.yaml) is its spec. It has three parts, and it uses a managed database made on its own:

- **backend:** the same image as above, 2 GB, **one copy only** (`instance_count: 1`; never scale it up).
- **web:** the website, built with `npm run build` and served as a static site.
- **migrate:** runs `engine migrate` before every deploy, and a failure stops the deploy. It also makes the first Admin account.
- **The database:** the managed cluster `contour-db` (PostgreSQL 18, Sydney, the US$15.15 plan: 1 GB, 22 connections, daily backups). The app connects as `doadmin`. **A dev database doesn't work:** it won't let the app create its schemas (`permission denied for database`, tried 6 Nov).

The front door gives the HTTPS address. It sends `/api` to the backend and everything else to the website. The backend learns its own address from `PUBLIC_ORIGIN=${APP_URL}`, and who a visitor is from `CLIENT_IP_HEADER=do-connecting-ip`: the front door writes the visitor's address in that header, so no proxy address is needed.

Cost, from DigitalOcean's pages on 6 Nov: the backend US$25 a month, the database US$15.15, the migrate step only for the seconds it runs, and the static site free or about US$3. About US$40 to US$43 a month.

### Set up (once)

This is what was done on 6 Nov, in this order. Do it the same way for a second app.

1. **The database first.** Create, Databases: PostgreSQL 18, Standard edition, Sydney, the smallest Basic plan, name `contour-db`, project Contour HQ. Wait until it says Online. Skip "Secure this database cluster": the app is added to its trusted sources when it attaches.
2. **The app.** Either run `doctl apps create --spec .do/app.yaml` (needs `doctl`, signed in), or use the dashboard: Create, App Platform, GitHub repo `hizWindy/contour`, branch `master`, source directory `engine/backend`, region Sydney, name `contour-hq`, no database and no variables, then Create App. The dashboard can't read this file, so its first deploy is a backend-only draft, and it fails. That is expected.
3. **The spec.** Settings, App Spec, Edit: delete everything, paste `.do/app.yaml` and Save. This deploys the real app.
4. **The keys.** Settings, App-Level Environment Variables, Edit. Scope **Run time**, and tick **Encrypt**: `ANTHROPIC_API_KEY`, `FIRST_ADMIN_EMAIL`, `FIRST_ADMIN_PASSWORD` (14 characters or more), `SIGNALHIRE_API_KEY` if you use it, and `HUBSPOT_SERVICE_KEY` only after Levi agrees to HubSpot data in Sydney. Saving deploys again.
   - **Core Signal** (PLAN-V30): `CORESIGNAL_API_KEY` (encrypted; set on the live app on 2 Dec). A key alone reads nothing: Core Signal stays off until the Lead Finder's rules list it, which they do since 4 Dec 2026. `CORESIGNAL_MONTHLY_CREDITS` (2,000 to start, TBC) is the month's budget for every call together; the monthly tracking's share of it is on the Settings page. A run spends at most `CORESIGNAL_MAX_CREDITS_PER_RUN` (280), and the trigger pays to read at most `CORESIGNAL_TRIGGER_READS_PER_RUN` companies a run (10, 140 credits, TBC). Only on Levi's word: `CORESIGNAL_HUBSPOT_OK=true` (the monthly tracking may then read companies in our HubSpot copy), and for the change alerts `CORESIGNAL_ALERTS_ENABLED=true` with `CORESIGNAL_ALERTS_SECRET` (encrypted, a long random one: see `engine/.env.example`).
   - **ABN Lookup and contacts** (PLAN-V34), all off until set. `ABN_LOOKUP_GUID` (encrypted, free from the ABR) gives the lead card a company's ABN record; empty, nothing is asked. Get email and Get phone need `CONTACTS_ON_CLICK_OK=true` and each month's credits, `CONTACT_EMAIL_MONTH_CREDITS` and `CONTACT_PHONE_MONTH_CREDITS` (0 means off, A2), and Get phone also `SIGNALHIRE_CALLBACK_SECRET` (encrypted, a long random one: see `engine/.env.example`). Only after Levi's OK (L3). Save to HubSpot also needs HubSpot writing on and the contacts permissions (`crm.objects.contacts.write` and `crm.objects.contacts.read`). Until Levi answers PLAN-V29's L5 (`CORESIGNAL_HUBSPOT_OK`), Get email works only for a lead that isn't a HubSpot company.
   - **Calendar** (PLAN-V35 Part 6), off until all four are set: `MS_TENANT_ID`, `MS_CLIENT_ID` and `MS_CLIENT_SECRET` (encrypted) from Contour's Microsoft app (Microsoft Entra, App registrations), and `CALENDAR_TOKEN_KEY` (encrypted, a long random text of 32 characters or more, made by us: it locks each person's saved Outlook sign-in, and changing it makes everyone connect again). In the Microsoft app, register the redirect address: the site's address, then `/api/v1/calendar/connect/return`. The app asks for calendar permission only. **TBC** until the first real sign-in: every Microsoft address and permission name was read from Microsoft's docs, and none was called for real. Who approves the app in Contour's Microsoft 365 is **TBC** (PLAN-V35 A4).
   - **Finance, Ops and the AI helpers** (PLAN-V35) need no new key. Their switches, limits and daily jobs are in Admin (Settings and Schedules), and each starts off.
   - **People's passwords** (7 Dec 2026): `PEOPLE_PASSWORD_KEY` (encrypted, a long random one, like `python -c "import secrets; print(secrets.token_urlsafe(48))"`) locks the copy of each password the Platform admin makes or types, so Password on the People tab can show it. Empty, the key is made from `POSTGRES_PASSWORD`, which works but ties the two together. Set it once and keep it: a new key makes the old copies unreadable, and the list then says to make a new password.
5. In that deploy's `migrate` log, look for `Made the first Admin account for ...`. Sign in, then delete `FIRST_ADMIN_PASSWORD` from the variables.

### Updates and the one-backend lock

A deploy starts the new backend while the old one still runs, and stops the old one once the new one is up. The engine allows one run engine for each database, so in server mode the new backend starts **without** it and waits. Meanwhile the website and sign-in work, and the run pages answer "Runs are restarting" (an open run page says "Reconnecting. Runs are restarting." and carries on by itself). Admin, Health shows Runs as "Starting" and counts those answers as "not ready", not as failed requests: they are planned. Every 5 seconds it tries the lock again. Once the old one has stopped and let it go, it takes over the runs, the scheduler and the HubSpot copy (log: `run_engine_taken_over`). A run that was going in the old backend is marked **interrupted**: open it and press Resume.

Before this change (6 Nov) the new backend quit with `Another backend is already running on this database`, and no update could finish. On a laptop a second backend still refuses to start.

### Check after a deploy

1. **The visitor's address.** Send one wrong sign-in with an address of your own making in the header:

```bash
curl -s -X POST https://contour-hq-mxeqw.ondigitalocean.app/api/v1/auth/login -H "Origin: https://contour-hq-mxeqw.ondigitalocean.app" -H "Content-Type: application/json" -H "do-connecting-ip: 203.0.113.50" -d '{"login":"nobody@example.com","password":"a wrong password here"}'
```

Then sign in in the browser and open `https://contour-hq-mxeqw.ondigitalocean.app/api/v1/auth/log`. The newest `sign_in_failed` must show **your own public address**, not `203.0.113.50`. If it shows `203.0.113.50`, the front door does not replace that header: anyone could write their own address, and the limit on wrong tries from one address would mean nothing. Don't put real data in, and go to PLAN-V8 B2.

2. **The update.** The deploy finishes with the backend healthy, and the backend's log says `run_engine_taken_over` a little after the old one stops. Admin, Health: Runs says "Ready since ..., when this backend took over", and the API row has no failed requests. If Runs names a run a restart cut off, open it and press Resume.
3. **Healthy.** The file uses a TCP check on the port, because the backend answers only to its own public host name, and what host name App Platform's check sends is not known.
4. **After PLAN-V31's deploy.**
   - The `migrate` log runs `0039_v31_ai_tasks` (each request's time and effort in the request log) and `0040_v31_stages` (the step a deal review or call note is on, and two indexes).
   - `/reporting` loads, and an old `/dashboards` link opens it.
   - The top bar shows "AI working: 1" while a deal review you started runs.
   - Admin, Settings has the "AI tasks" group for the Platform admin. Each row says "Not enough requests yet" until 5 of its requests have a time.
   - Admin, Schedules lists "Deals: morning reviews" (`companies.deal_reviews_ahead`), **off**. Switch it on only on Al-khair's word: it spends up to its own cap each weekday morning.
5. **After PLAN-V34's deploy.**
   - The `migrate` log runs `0041_v34_reset_delete`, `0042_v34_found_by`, `0043_v34_newsletters`, `0044_v34_contact_clicks` and `0045_v34_abn`.
   - Runs, Results and a lead card open. The card has its key numbers strip and six tabs.
   - Admin, Schedules lists "Read the newsletters" (`sources.newsletters.read`), **off**, and every outlet in `outlets.yaml` is off. Switch them on only on Al-khair's word (A3).
   - Who to call shows no Get email or Get phone button while contacts are off.
   - **Before a rollback:** older code ignores the new columns, so deleted leads would show again, while reset leads stay hidden as test leads. Switch the newsletters off first: older code doesn't know their source.

### Day to day

- **An update:** merge to `master` and push. **Since 1 Dec 2026 the push itself deploys:** DigitalOcean's deploy list shows "commit … pushed" as the cause, although `.do/app.yaml` still says `deploy_on_push: false` (the live app's settings differ from the file; whether to keep deploy on push is Al-khair's call, PLAN-V30's A4). So push `master` only when you mean to deploy. If deploy on push is turned off again, press Deploy after the push. The `migrate` step runs first, then the new backend takes over as above.
- **A rollback:** the dashboard lists every deployment and can go back to an earlier one. As in "A rollback" above, older code may not work with a database an update changed. **TBC:** not tried.
- **A command** (reset a password, sign everyone out): open the backend's Console tab and run it there, like `engine reset-password --user you@example.com`. **TBC:** whether the console's password prompt works. The command needs a terminal.
- **The logs:** the Runtime Logs tab. They never hold a password, a key or a cookie.
- **Claude's settings for each AI task** (PLAN-V31): Admin, Settings, "AI tasks", for the Platform admin. Each row (the deal review, call prep, the pre-read, call notes, the Assistant, account news and the Lead Finder's steps) has its own model, effort, Think first and output limit. An empty row follows the shared Claude settings, so nothing changes until someone sets one. A change saves at once, with Undo.
  - **Before you change a default,** run the quality test on the laptop: `uv run engine ai-check` is free and says what the paid part would cost. `--yes` sends it (costs money, on Al-khair's word), and `--score` sums up the grades. Its samples hold company names, so they stay in the git-ignored `backend/ai-check/`.
  - **The morning deal reviews** have their own cap, "Cap for the morning deal reviews, per day (US$)" under Money (US$5, TBC), and "Morning deal reviews at once" under Deals (3, TBC). 3 at once needs Claude's requests at once for scheduled work (`claude_jobs_concurrency`) at 3 too.
  - **Reporting targets** has two switches, on to start (TBC with Levi): "Sales: show the value at risk" and "BD: show days to first meeting".
- **Changing the file later:** change the live spec the same way (Settings, App Spec, Edit), and keep `.do/app.yaml` the same. Don't paste this file over a running app without the keys: it would drop the ones added in the dashboard.
- **Backups:** the managed database keeps daily backups and can restore to a point in time, into a **new** cluster.

### Not confirmed (TBC)

- **Security headers on the website.** App Platform serves the website's files without Caddy's `Strict-Transport-Security`, `Content-Security-Policy` and `X-Frame-Options`. The backend's own answers keep `Cache-Control: no-store`, `X-Content-Type-Options` and `Referrer-Policy`. We know of no setting in the app file for the rest. The pages hold no secret, but without `frame-ancestors 'none'` another site could embed them.
- **The live run feed through the front door.** `disable_edge_cache` can't be set for an app with a static site. Open a running run and check that its steps appear as they happen.
- **A rate limit at the front door.** None that we know of. The backend limits wrong sign-ins by itself (see "Open items").
- **The database user.** The app connects as the admin user `doadmin`. A user of its own, with only the rights the engine needs, would be safer.
- **The visitor-address check above.**

## Email (PLAN-V9 C1 and C2)

The backend sends one kind of email today: the run email, when a **scheduled** Lead Finder run ends. A run started by hand never emails.

| Setting | What it does |
|---|---|
| `EMAIL_PROVIDER` | `log` (the default) writes each email to the backend log and sends nothing. `resend` sends through Resend. |
| `EMAIL_API_KEY` | Resend's key. A secret: on App Platform, tick **Encrypt**. Contour already pays for Resend (Levi, 2 Nov); access to that account is **TBC**. |
| `EMAIL_FROM` | The sender, like `Contour HQ <leads@contourinteriors.com.au>`. Its domain must be checked in Resend, which needs DNS records on Contour's domain (**TBC**: Dawn or IT). Until then, test with Al-khair's own address. |
| `APP_URL` | The website's address, for the email's "Review the leads" link. Empty: the public origin. |
| `LEAD_FINDER_NOTIFY_EMAILS` | Who gets the run email, comma-separated (Levi, **TBC**). Empty: no email. |

To check it: `engine email-test --to you@example.com` (on App Platform, in the backend's Console). It sends one email, on Al-khair's word only.

## A new server (PLAN-V6 H1 and H2: **not tried on a real server yet**)

These steps cost money (the droplet and the managed database), so they start only when Al-khair says so.

1. **The droplet.** Sydney (`syd1`), Ubuntu 24.04 LTS, about 4 GB of memory, with your SSH key chosen when you make it. DigitalOcean's "Docker on Ubuntu" image already has Docker and the compose plugin. On a plain Ubuntu image, install Docker from Docker's own package source.
2. **The firewall.** Use a DigitalOcean **cloud firewall** on the droplet, not `ufw`: Docker opens the ports it publishes around `ufw`, so `ufw` would not close them. Allow 80 and 443 (TCP) from everywhere, 443 (UDP, for HTTP/3) if you want it, and 22 from Al-khair's IP address only.
3. **SSH by key only.** A droplet made with an SSH key has password sign-in off. Check it.

```bash
grep -ri '^PasswordAuthentication' /etc/ssh/sshd_config /etc/ssh/sshd_config.d/
```

4. **Security updates.** Ubuntu installs them by itself. Check it.

```bash
systemctl is-enabled unattended-upgrades
```

5. **A swap file.** The website build can run short of memory on 4 GB.

```bash
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

6. **The database (H2).** DigitalOcean managed Postgres in Sydney, with pgvector (version 18 if offered, otherwise 17: **TBC**, check that 17 passes the tests first). Make the droplet its only trusted source. Copy its host, port, user, name and password into `.env`, and set `POSTGRES_SSLMODE=require`. The first `engine migrate` makes the `vector` extension, so the database user must be allowed to (**TBC**: check with DigitalOcean's `doadmin` user).
7. **The domain.** Make a DNS **A** record (no AAAA, see "Open items") for the domain in `.env`, pointing at the droplet's IP address, and wait until it answers. Caddy needs it to get the certificate.
8. Then follow "First install", leaving `COMPOSE_PROFILES` out of `.env`.

## Open items (**TBC**)

- **No rate limit at the front door.** The standard Caddy has none. The backend limits wrong sign-ins by itself (10 wrong tries lock an account for 15 minutes, and one IP address gets 20 wrong tries in 15 minutes). A flood of requests from many addresses could still use up the backend's database connections. The DigitalOcean cloud firewall, or a Caddy build with a rate-limit module, would cover it.
- **The visitor's real IP address.** Sign in once from your own computer, then read the sign-in log (`GET /api/v1/auth/log`, or the Account tab once it is built). The address must be your own public one. If it shows `172.28.0.1` (Docker's gateway), every visitor looks the same, and the limit on tries from one IP address would lock everyone out together. This happens for visitors that reach Docker through its user-land proxy, which includes IPv6 visitors. Make a DNS **A** record only (no AAAA), or turn the user-land proxy off (`"userland-proxy": false` in `/etc/docker/daemon.json`, then restart Docker). **TBC:** check it on the live server. A laptop with Docker Desktop always shows `172.28.0.1` (tried 5 Nov), so a laptop trial can't answer this.
- **Image versions are fixed,** so a build next month gives the same images: `python:3.12.16-slim-trixie` (in `../backend/Dockerfile`), `node:22.23.4-bookworm-slim` and `caddy:2.11.8-alpine` (in `../frontend/Dockerfile`). They are the versions tried on 5 Nov. The laptop runs Python 3.12.10 and every test passes there. A fixed version gets no security fixes by itself: look for newer ones now and then, change the `ARG` line, rebuild, and run the checks above. The trial database uses `pgvector/pgvector:pg18`, which is not fixed, because it only exists on a laptop.
- **The memory model comes with the image, and nothing is downloaded or sent when it runs.** The build needs the internet once, to fetch it from Hugging Face. After that the container sets `HF_HUB_OFFLINE=1`, and it loads from a read-only disk with no network (tried 5 Nov). ONNX Runtime, the engine inside FastEmbed, sends usage events to Microsoft unless `ORT_DISABLE_TELEMETRY=1` is set, so the image sets it. If a build can't reach Hugging Face, `--build-arg BAKE_MODEL=0` skips the model and turns the offline setting off, and the backend then downloads the model the first time it needs it. Use that only to test. Don't set `EMBEDDING_MODEL` in `.env`: the image holds one model, and another name would fail.
- **Database connections.** The backend opens at most 25: 20 for the app (`DB_POOL_SIZE` 10 and `DB_MAX_OVERFLOW` 10), 4 for the run checkpoints and 1 that holds the one-backend lock. DigitalOcean's smallest managed database allows about 22 for you (**TBC**: check on the day). On that plan, add `DB_POOL_SIZE=6` and `DB_MAX_OVERFLOW=4` to `.env`, which makes at most 15.
- **The database certificate.** A managed database needs `POSTGRES_SSLMODE=require` at least. `verify-full` also needs the provider's CA file: add it as a read-only volume on `backend` and `migrate`, and set `POSTGRES_SSLROOTCERT` to its path.
- **Caddy's address is fixed** (`172.28.0.2` on `172.28.0.0/24`), and the backend trusts only that address to say who a visitor is. If that network clashes with another one on the server, change the subnet, the address and `TRUSTED_PROXIES` together.
- **Keep the `caddy-data` volume.** It holds the certificates. A new volume asks Let's Encrypt again, which has limits.
