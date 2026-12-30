/**
 * PLAN-V40 Part 4's browser check (T4-4): a company's page with the work first.
 *
 *   node scripts/company-page.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/company-page.js   # and a screenshot of each size there
 *   DIST=/some/folder node scripts/company-page.js    # check a site built there already
 *
 * It builds the website as people get it (into a new folder of its own in the system's temporary
 * folder, so `dist` is left alone and two runs at once never share a build; the folder goes when
 * the run ends), serves it on a free port and opens `/companies/101` in Chromium. With DIST it
 * builds nothing, and serves that folder as it is. There is no backend:
 * every API call is answered here with made-up companies, built on the guide's sample company
 * (`src/apps/companies/guide-fixtures.ts`), and the server's `/api` proxy points at a closed port.
 * Two companies: **the plan's** (3 people, 2 meetings and 1 call, an About and one office) and
 * **a full one** (8 people, a booked meeting, 8 past calls and meetings, deals, jobs, news,
 * offices, growth, a lead card, and a long link with no spaces in a call note). It checks:
 *
 * 1. **A laptop (1280 by 800, 1440 by 900 and 1920 by 1080):** the four boxes in one row across
 *    the top, then two columns side by side, the work about 60% and the facts about 40%; People,
 *    Activity, Deals, Jobs and News and research on the left, About, Offices, Growth and the Lead
 *    Finder on the right; the page uses the whole width, and stops at 1440px on a wider screen;
 *    its left edge isn't under the side menu; no bar at the bottom.
 * 2. **At 1440 by 900, the plan's company without scrolling:** its 3 people, its latest activity
 *    (the 2 meetings and the call) and its facts (About and Offices) all end above the screen's
 *    bottom edge.
 * 3. **Between (1024 by 768 and 768 by 1024):** one column, the work then the facts, open; at
 *    768px, under a finger, every control 44px or more.
 * 4. **A phone (390 by 844, 375 by 667 and 360 by 740):** the boxes 2 by 2, then People, Activity
 *    and Deals, then the facts folded closed; a tap opens one; the bar with Log call and Prep a
 *    call is fixed at the bottom, at the page's top and at its end, where it covers nothing;
 *    every control is 44px or more each way, with the facts open; and a person's phone number is
 *    on one line, never broken in the middle (PLAN-V40 T4-5).
 * 5. **The 768px dialog** on the Companies page (at 1440 by 900 and 768 by 1024): one column, the
 *    facts open; and on a phone, where it fills the screen, the facts folded.
 * 6. **Every size, both companies:** nothing scrolls sideways, nothing runs past the edge and
 *    nothing is cut off, the long link too; Activity shows 5 rows, then "Show all".
 * 7. **A long one-word name** (PLAN-V40 T4-5: a company named like a web address, 35 letters, with
 *    a one-word owner and industry as long): at 390, 375 and 360px and at 1440px the name breaks
 *    inside the page, nothing scrolls sideways, and on a phone the bar is as wide as the screen
 *    with Log call and Prep a call in view.
 * 8. **The reader keeps their place** (PLAN-V40 T4-5), at 1440 by 900, 1024 by 768, 390 by 844
 *    and 375 by 667, by keyboard on People and Activity: after "Show all" the new rows are under
 *    the fifth, where the button was, focus is on the first new row, it is in view and the next
 *    Tab stays in the new rows; after "Show less" the part's heading and the button are in view,
 *    clear of the top bar and a phone's bar, with focus on the button. The same after a click on
 *    Activity's "Show less", and after "More" and "Less" on a call note.
 * 9. **The quiet line and a company with no facts** (PLAN-V40 T4-5). "Not on record yet" is at the
 *    foot of the left column when the columns are side by side, right under the work, and the
 *    last thing on the page in one column: after the open facts in the dialog, on a tablet and at
 *    1024px, and after the folded facts on a phone. A company with no facts at all (no About, no
 *    office, no growth, no lead card) has one column the whole width at 1920, 1440, 1024 and
 *    390px, not 60% with the rest left empty.
 * 10. **In the facts column the box decides, not the screen** (PLAN-V40 T4-5), at the three
 *    laptops: under 384px of box (1280 by 800) an office's lease end is under its address and
 *    Growth's numbers are two across; from 384px, beside it and three across. No line of an
 *    office is broken in two.
 * 11. **A long website** (PLAN-V40 T4-5: 80 letters, on the long-name company): it runs onto more
 *    lines, and its open-in-new-tab icon stays on the line of its last letters, right after them,
 *    never on a line of its own.
 * 12. **A Jobs read that fails** (PLAN-V40 T4-5: the server answers a 500), at 1440 by 900 and 390
 *    by 844: the Jobs part says "The jobs couldn't be loaded." in one quiet line where Jobs would
 *    be, with "Try again" (44px under a finger) and no error box; once the server answers, "Try
 *    again" brings the jobs.
 * 13. **The Deal box** (PLAN-V40 T4-5), at 1440 by 900, 390 by 844 and 375 by 667, and in the dialog
 *    at 1440 by 900: with an open deal, "Open deal" is a link; a press anywhere in its box brings
 *    the Deals part into view, clear of the top bar and a phone's bar, with the focus on its
 *    heading, and the next Tab is the first deal's name, a link to our own deal page; the address
 *    keeps no "#".
 * 14. **Activity's honest end** (PLAN-V40 T4-5: a company with more calls in HubSpot than the 20
 *    its record carries), at 1440 by 900 and 390 by 844: "Show all" counts and shows only the
 *    rows no older than the oldest call it has, so no row is out of order; under the whole list,
 *    above "Show less", one quiet line says "Older calls and meetings are in HubSpot.", with the
 *    company's HubSpot link; and a meeting too old for Meetings to list has no "Open Meetings".
 * 15. **"More" on a text taller than the screen** (PLAN-V40 T4-5: an About of 40 sentences), at
 *    1440 by 900 and 390 by 844, by keyboard: the page doesn't move, so the text's first line
 *    stays where it was, with focus on the button; "Less" then shows its first line and the
 *    button.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. With SHOTS, it
 * also saves each size in light, and 1440 by 900 and 390 by 844 in dark. Made-up names only, and
 * nothing is sent anywhere.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build, createServer, preview } from 'vite'

// Playwright is installed for the whole machine, not in this project: Node's own lookup finds it.
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const ROOT = resolve(import.meta.dirname, '..')
const SHOTS = process.env.SHOTS ?? null
const LAPTOPS = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
]
/** Narrower than two columns need, wider than a phone: one column, the facts open. */
const BETWEEN = [
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
]
const PHONES = [
  { width: 390, height: 844 },
  { width: 375, height: 667 },
  { width: 360, height: 740 },
]
/** The size the plan asks to hold the work without scrolling. */
const FIRST_SCREEN = { width: 1440, height: 900 }
/** The app's widest content (`--content-max` in tokens.css). */
const CONTENT_MAX = 1440
/** The dialog's most width (`sm:max-w-3xl` in company-dialog.tsx). */
const DIALOG_MAX = 768
/** A control's smallest size on touch (DESIGN.md "Touch"). */
const TAP = 44
/** How many rows a list shows before "Show all" (`ROWS_SHOWN` in activity-rows.ts). */
const ROWS_SHOWN = 5
/** The top bar's height (`h-14` in shell/top-bar.tsx): it stays at the top of the screen. */
const TOP_BAR = 56
const KEY = '101'
const NAME = 'Northwind Pty Ltd'
/** The page's own box, beside the side menu (`MAIN_ID` in shell/in-frame.ts). */
const MAIN = '#page'
const WORK = ['People', 'Activity', 'Deals', 'Jobs', 'News and research']
const FACTS = ['About', 'Offices', 'Growth', 'Lead Finder']

// Any call that slips past the routes here fails at once, and never reaches a backend.
process.env.API_PROXY_TARGET = 'http://127.0.0.1:9'

const failures = []
function check(ok, words) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${words}`)
  if (!ok) failures.push(words)
}

const near = (a, b, by = 1.5) => Math.abs(a - b) <= by

// The guide's sample company and the ticks, read from the source by Vite (no port, no page).
const source = await createServer({
  root: ROOT,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false },
})
const { ALL_FEATURES } = await source.ssrLoadModule('/src/auth/can.ts')
const { detail } = await source.ssrLoadModule('/src/apps/companies/guide-fixtures.ts')

// The website as people get it: built, then served. Each run builds into a folder of its own, so
// two runs at once can't empty each other's build.
const BUILT = process.env.DIST ? resolve(process.env.DIST) : null
const OUT = BUILT ?? mkdtempSync(join(tmpdir(), 'contour-company-page-'))
if (!BUILT) {
  await build({ root: ROOT, logLevel: 'error', build: { outDir: OUT, emptyOutDir: true } })
}
const server = await preview({
  root: ROOT,
  logLevel: 'error',
  build: { outDir: OUT },
  preview: { host: '127.0.0.1', port: 5313, strictPort: false },
})
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5313/'

/** Someone with every tick: call prep, call notes, Ops and the Lead Finder. */
const ME = {
  auth_required: true,
  user: {
    id: '11111111-2222-3333-4444-555555555555',
    email: 'jo@example.test',
    username: 'jo',
    name: 'Jo Sample',
    position: null,
    role: 'admin',
    apps: ['companies', 'lead_finder', 'ops'],
    features: ALL_FEATURES,
    hubspot: 'linked',
  },
  session: null,
  platform_admin_name: 'Jo Sample',
  first_sign_in: false,
}

const DAY = 86_400_000
const daysFromNow = (days) => new Date(Date.now() + days * DAY).toISOString()
const dayFromNow = (days) => daysFromNow(days).slice(0, 10)

/** A link with no spaces, as a Teams invite pasted into a note has: 340 characters. */
const LONG_LINK = `https://teams.example.test/l/meetup-join/${'a1b2c3d4e5'.repeat(30)}`

function person(id, name, title, phone = null) {
  return { id, name, title, phone, last_activity: null }
}

function meeting(id, title, days, where, changes = {}) {
  return {
    meeting: { id, title, starts_at: daysFromNow(days), where, more_companies: false },
    company_name: NAME,
    form: null,
    group: null,
    mine: true,
    notes_logged: false,
    owner_name: 'Jo Sample',
    typed: false,
    ...changes,
  }
}

function call(id, days, who, outcome, note) {
  return {
    id,
    called_at: daysFromNow(days),
    person: who,
    owner: 'Jo Sample',
    minutes: null,
    outcome,
    note,
    hubspot_url: null,
  }
}

function office(label, street, changes = {}) {
  return {
    label,
    city: label,
    street,
    level: 'Level 5',
    lease_end: null,
    moved_in: null,
    office_m2: null,
    linkedin_staff: null,
    quality: null,
    ...changes,
  }
}

/** The plan's company: 3 people, 2 meetings and 1 call, an About and one office. */
const PLAIN = detail({
  key: KEY,
  name: NAME,
  domain: 'northwind.example.com',
  city: 'Melbourne',
  state: 'VIC',
  industry: 'Financial Services',
  staff: 50,
  linkedin_staff: 51,
  description:
    'Northwind is a made-up financial services firm with one office in Melbourne. It looks after superannuation funds and their members, and has grown through two mergers since 2019. Its people work three days a week in the office.',
  owner: 'Jo Sample',
  lifecycle_stage: 'Lead',
  last_talk: dayFromNow(-3),
  last_talk_note: 'Rang the switchboard. No answer, left a message with reception.',
  next_lease_end: null,
  deal: 'none',
  hubspot_url: 'https://app.hubspot.example/contacts/1/company/101',
  offices: [office('Melbourne', '1 Sample Street', { linkedin_staff: 51 })],
  deals: [],
  notes: [],
  people: [
    person('201', 'Dana Sample', 'Chief Operating Officer', '+61 3 9000 0001'),
    person('202', 'Ravi Sample', 'Chief Executive Officer', '+61 3 9000 0002'),
    person('203', 'Mia Sample', null),
  ],
  calls: [
    call(
      '301',
      -24,
      'Dana Sample',
      'No answer',
      'Rang the switchboard. No answer, left a message with reception.',
    ),
  ],
  meetings: [
    meeting('m1', 'Workplace strategy catch-up', -3, 'online'),
    meeting('m2', 'Intro meeting', -12, 'unknown'),
  ],
  people_status: 'ready',
  lead: null,
  growth: { state: 'none', numbers: null, problem: null },
})

/** A company named like a web address: one word of 35 letters (check 7). */
const LONG_NAME = 'sampleworkplacestrategygroup.com.au'
const LONG = {
  ...PLAIN,
  name: LONG_NAME,
  // One word each, with nowhere to break but inside it: 47 and 64 letters.
  owner: 'samplebusinessdevelopment@northwind.example.com',
  // A website too long for one line of the facts, at every size (check 11): 80 letters.
  domain: 'sampleworkplacestrategygroup.melbourne-and-sydney-office-interiors.example.com.au',
  industry: 'Samplelogisticssupplychainandworkplacestrategyconsultingservices',
}

/** An About far taller than any screen once it is open: 40 sentences (check 15). */
const TALL = {
  ...PLAIN,
  description: Array.from(
    { length: 40 },
    (_, index) =>
      `Sentence ${(index + 1).toString()}: Northwind runs made-up offices and moves its teams between them every few years.`,
  ).join(' '),
}

/** A company with no facts at all: no About, no office, no growth and no lead card (check 9). */
const BARE = {
  ...PLAIN,
  description: null,
  domain: null,
  lifecycle_stage: null,
  state: null,
  // The same as the header's count, so About has nothing to add.
  linkedin_staff: 50,
  offices: [],
}

/** A company with every part, long lists and a long link: the hardest the page has to hold. */
const FULL = {
  ...PLAIN,
  next_lease_end: dayFromNow(200),
  deal: 'open',
  last_talk_note: `Dana sent the invite: ${LONG_LINK}`,
  offices: [
    office('Melbourne', '1 Sample Street', {
      lease_end: dayFromNow(200),
      office_m2: '1200',
      linkedin_staff: 38,
      quality: 'A grade',
    }),
    office('Sydney', '20 Sample Avenue', {
      lease_end: dayFromNow(900),
      office_m2: '450',
      linkedin_staff: 13,
    }),
  ],
  deals: [
    {
      name: 'Northwind Melbourne fit-out',
      stage: 'Qualified Deal',
      state: 'open',
      pipeline: 'Sales Pipeline',
      amount_aud: '1500000',
      close_date: dayFromNow(90),
      owner: 'Jo Sample',
      next_step: 'Site visit with the design team',
      hubspot_url: 'https://app.hubspot.example/contacts/1/deal/501',
      // Our own deal page opens it: its name links there (PLAN-V40 T4-5).
      deal_id: '501',
    },
    {
      name: 'Northwind Sydney refresh',
      stage: 'Closed Lost',
      state: 'lost',
      pipeline: 'Sales Pipeline',
      amount_aud: '250000',
      close_date: dayFromNow(-200),
      owner: 'Jo Sample',
      next_step: null,
      hubspot_url: null,
      deal_id: null,
    },
  ],
  notes: [
    {
      text: 'Northwind to merge with a made-up fund, the combined team moving to one Melbourne office.',
      url: `https://news.example.test/${'northwind-merger-'.repeat(8)}story`,
      date: dayFromNow(-9),
      found_by: 'lead_finder',
    },
    {
      text: 'Its chief executive spoke about a return to the office four days a week.',
      url: null,
      date: dayFromNow(-20),
      found_by: 'call_prep',
    },
  ],
  people: [
    ...PLAIN.people,
    person('204', 'Sam Sample', 'Head of Property and Workplace', '+61 3 9000 0004'),
    person('205', 'Lee Sample', 'Chief Financial Officer'),
    person('206', 'Kim Sample', 'Office Manager', '+61 3 9000 0006'),
    person('207', 'Pat Sample', 'Executive Assistant to the Chief Executive Officer'),
    person('208', 'Alex Sample', 'Facilities Lead'),
  ],
  calls: [
    call('301', -2, 'Dana Sample', 'Connected', `Dana sent the invite: ${LONG_LINK}`),
    call(
      '302',
      -8,
      'Ravi Sample',
      'Connected',
      'Ravi said the board wants one floor instead of two. The lease on Sample Street ends next year, and they would rather move than renew if the numbers work. He asked for two test fits and a rough cost before their March board meeting. Dana runs the project from their side.',
    ),
    call('303', -15, 'Dana Sample', 'No answer', null),
    call('304', -30, 'Sam Sample', 'Left voicemail', 'Left a voicemail about the lease.'),
    call('305', -45, null, 'No answer', null),
  ],
  meetings: [
    meeting('m0', 'Test fit walk-through', 2, 'in_person', { group: 'this_week' }),
    meeting('m1', 'Workplace strategy catch-up', -3, 'online', { notes_logged: true }),
    meeting('m2', 'Intro meeting', -12, 'unknown'),
    meeting('m3', 'First coffee', -60, 'in_person'),
  ],
  growth: {
    state: 'numbers',
    problem: null,
    numbers: {
      source: 'core_signal',
      source_name: 'Core Signal',
      read_at: daysFromNow(-20),
      read_on: dayFromNow(-20),
      headcount_now: 58,
      headcount_12m_ago: 50,
      headcount_change_12m: 16,
      headcount_au: 58,
      au_scope: 'australia',
      headcount_line: [
        { month: '2026-07-01', count: 52 },
        { month: '2026-08-01', count: 54 },
        { month: '2026-09-01', count: 55 },
        { month: '2026-10-01', count: 56 },
        { month: '2026-11-01', count: 58 },
      ],
      open_jobs: 6,
      open_jobs_trend: 'up',
      open_jobs_line: [],
      words: '58 staff, up 16% in 12 months (Core Signal)',
    },
  },
  lead: {
    lead_id: '00000000-0000-4000-8000-000000000001',
    title: 'Lead Finder',
    result: 'good',
    result_label: 'Good lead',
    status: 'new',
    score: 7,
    score_checked: 9,
    found_at: daysFromNow(-20),
    summary:
      'A made-up lead: a merger, a lease that ends next year and a chief executive who wants people back in the office.',
    best_sign: 'Lease ends next year',
    sign_date: dayFromNow(-25),
    link: '/lead-finder/leads/00000000-0000-4000-8000-000000000001',
  },
}

/**
 * A company with more calls than the 20 its record carries (check 14). The list stops at the
 * oldest of those calls and says where the rest are.
 */
const BUSY = {
  ...FULL,
  calls: Array.from({ length: 20 }, (_, index) =>
    call(
      `4${index.toString().padStart(2, '0')}`,
      -(index + 1) * 3,
      'Dana Sample',
      index % 2 === 0 ? 'No answer' : 'Connected',
      index % 4 === 1 ? 'Dana asked for a call back next week.' : null,
    ),
  ),
  calls_more: true,
  meetings: [
    meeting('m1', 'Workplace strategy catch-up', -4, 'online'),
    // Past the days Meetings lists: it has no link to Meetings.
    meeting('m8', 'Lease review', -46, 'in_person', { in_meetings: false }),
    // Older than the oldest call the record carries: left out, so no row is out of order.
    meeting('m9', 'First meeting', -300, 'in_person', { in_meetings: false }),
  ],
  meetings_more: false,
}

/** The full company's jobs in Ops: 2 listed of 25, so the link to the rest shows. */
const JOBS = {
  jobs: [
    {
      id: '3f2b9c1d-0000-4000-8000-000000000001',
      client_name: NAME,
      site_address: 'Level 5, 1 Sample Street, Melbourne',
      stage: 'on_site',
      stage_label: 'On site',
      done: false,
      handover_day: dayFromNow(30),
      late: false,
      days_late: 0,
      over_budget: false,
      status_label: 'On time',
      line: 'On site. Handover due in 30 days. On time.',
      link: '/ops/jobs?job=3f2b9c1d-0000-4000-8000-000000000001',
    },
    {
      id: '3f2b9c1d-0000-4000-8000-000000000002',
      client_name: NAME,
      site_address: '',
      stage: 'design',
      stage_label: 'Design',
      done: false,
      handover_day: null,
      late: true,
      days_late: 4,
      over_budget: false,
      status_label: '4 days late',
      line: 'Design. 4 days late.',
      link: '/ops/jobs?job=3f2b9c1d-0000-4000-8000-000000000002',
    },
  ],
  total: 25,
  can_see: true,
}

/** Call notes' switches, on, so "Log call" is in the phone's bar. */
const NOTE_OPTIONS = {
  enabled: true,
  ai_enabled: false,
  sending_ready: false,
  waiting_for: 'Waiting for HubSpot write access.',
  outcomes: ['Connected', 'No answer'],
  fields: [],
  soft_seconds: 180,
  max_chars: 6000,
  voice_tool: 'browser_model',
}

/** The company as a row of the Companies list, for the dialog. */
function rowOf(company) {
  return {
    key: company.key,
    name: company.name,
    domain: company.domain,
    city: company.city,
    industry: company.industry,
    staff: company.staff,
    owner: company.owner,
    last_talk: company.last_talk,
    next_lease_end: company.next_lease_end,
    deal: company.deal,
    source: company.source,
    lead_result: null,
    lead_score: null,
  }
}

/** True while the server "fails" to read a company's jobs (check 12): it answers a 500. */
const jobsRead = { down: false }

/** Answers the website's API calls for one company. Anything else gets a 404 here. */
function answerWith(company) {
  return async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    if (path === '/auth/me') return json(ME)
    if (path === `/companies/${KEY}`) return json(company)
    if (path === '/companies/call-notes/options') return json(NOTE_OPTIONS)
    if (path === `/client-jobs/by-company/${KEY}`) {
      if (jobsRead.down) {
        return json(
          {
            title: 'Something went wrong',
            status: 500,
            detail: 'Nothing was lost.',
            code: null,
            request_id: 'T4',
          },
          500,
        )
      }
      return json(company === FULL ? JOBS : { jobs: [], total: 0, can_see: true })
    }
    if (path === '/companies') {
      return json({ total: 1, items: [rowOf(company)], leads_shown: false })
    }
    if (path === '/companies/facets') {
      return json({
        cities: [{ value: company.city, count: 1 }],
        owners: [{ value: company.owner, count: 1 }],
        leads_shown: false,
      })
    }
    if (path === '/companies/preps/today') return json([])
    return json(
      {
        title: 'Not found',
        status: 404,
        detail: 'Not in this check.',
        code: null,
        request_id: 'T4',
      },
      404,
    )
  }
}

async function newPage(browser, size, company, theme = 'light') {
  // A finger under a laptop's width, as on a phone and a tablet.
  const touch = size.width < 1024
  const context = await browser.newContext({
    viewport: size,
    colorScheme: theme,
    isMobile: touch,
    hasTouch: touch,
    // The built site has a service worker; the answers here must be the only ones.
    serviceWorkers: 'block',
  })
  await context.addInitScript((dark) => {
    window.localStorage.setItem('lead-finder-theme', dark ? 'dark' : 'light')
  }, theme === 'dark')
  const page = await context.newPage()
  await page.route('**/api/v1/**', answerWith(company))
  return { context, page }
}

/** Waits until the website is the person's: the splash has lifted and nothing moves. */
async function settle(page) {
  await page.evaluate(() => document.fonts.ready)
  // The splash plays over the page as the website opens, then lifts away.
  await page.locator('#splash').waitFor({ state: 'detached', timeout: 30_000 })
  // The motion kit's first frames.
  await page.waitForTimeout(500)
}

async function openPage(page, name = NAME) {
  await page.goto(`${base}companies/${KEY}`, { timeout: 120_000 })
  await page.getByRole('heading', { level: 1, name }).waitFor({ timeout: 60_000 })
  await page.locator('[data-slot=company-view]').waitFor({ timeout: 30_000 })
  await settle(page)
}

/** The Companies page with the company's dialog open, as a click on its row leaves it. */
async function openDialog(page) {
  await page.goto(`${base}companies?company=${KEY}`, { timeout: 120_000 })
  const dialog = page.getByRole('dialog', { name: NAME })
  await dialog.waitFor({ timeout: 60_000 })
  await dialog.locator('[data-slot=company-view]').waitFor({ timeout: 30_000 })
  await settle(page)
}

async function shot(page, name, whole = true) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: whole })
}

/**
 * Where the view's parts are inside `root` (the page's own box, or the dialog), what scrolls
 * sideways or is cut off there, and, with `taps`, every control a finger can't hit in 44px.
 */
function measure(page, root = MAIN, taps = false) {
  return page.evaluate(
    ({ root, taps, tap }) => {
      const doc = document.documentElement
      const inside = document.querySelector(root)
      const view = inside?.querySelector('[data-slot=company-view]')
      if (!inside || !view) return null
      const boxOf = (element) => {
        if (!element) return null
        const rect = element.getBoundingClientRect()
        return {
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        }
      }
      const shown = (element) =>
        !element.closest('.sr-only') &&
        element.checkVisibility({ checkVisibilityCSS: true }) &&
        element.getBoundingClientRect().width > 1 &&
        element.getBoundingClientRect().height > 1
      const nameOf = (element) => {
        const words = (element.getAttribute('aria-label') ?? element.textContent ?? '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 40)
        return `${element.tagName.toLowerCase()} "${words}"`
      }

      // Each part of the view, top to bottom: its name, its column and whether it is folded.
      const parts = [...view.querySelectorAll('section[aria-labelledby]')].map((section) => {
        const title = document.getElementById(section.getAttribute('aria-labelledby') ?? '')
        const fold = section.querySelector('h3 button[aria-expanded]')
        return {
          name: title?.textContent ?? '',
          column: section.closest('[data-slot=company-work]') ? 'work' : 'facts',
          folded: fold ? fold.getAttribute('aria-expanded') === 'false' : null,
          ...boxOf(section),
        }
      })
      const rows = (selector) => [...view.querySelectorAll(selector)].map(boxOf)

      // What runs past the root's edges, and text cut off inside its own box. Not inside a part
      // that scrolls sideways on purpose (`overflow-x-auto`: the months table on a phone).
      const edge = inside.getBoundingClientRect()
      const left = Math.max(edge.left, 0)
      const right = Math.min(edge.right, doc.clientWidth)
      const ON_PURPOSE = '.overflow-x-auto'
      const cut = []
      // A box that scrolls sideways without being asked to, like a dialog's body.
      const sideways = []
      for (const element of [inside, ...inside.querySelectorAll('*')]) {
        if (element.matches(ON_PURPOSE)) continue
        if (!['auto', 'scroll'].includes(getComputedStyle(element).overflowX)) continue
        if (element.scrollWidth > element.clientWidth + 1) sideways.push(nameOf(element))
      }
      for (const element of inside.querySelectorAll('*')) {
        if (!shown(element) || element.parentElement?.closest(ON_PURPOSE)) continue
        // A bar fixed to the screen's edges is measured against the screen, by its own check.
        if (element.closest('[data-slot=prep-bar]')) continue
        const rect = element.getBoundingClientRect()
        if (rect.right > right + 1 || rect.left < left - 1) {
          cut.push(`${nameOf(element)} runs past the edge`)
        } else if (
          ['hidden', 'clip'].includes(getComputedStyle(element).overflowX) &&
          element.scrollWidth > element.clientWidth + 1
        ) {
          cut.push(`${nameOf(element)} is cut off`)
        }
      }

      // What a finger can hit through each control's middle, across and down: it looks up to FAR
      // px each way, to about 1px (as `scripts/phone-home.js` measures it).
      const small = []
      let controls = 0
      if (taps) {
        const CONTROLS =
          'a[href], button, summary, input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [tabindex]:not([tabindex="-1"])'
        const FAR = 60
        const SNAP = 1.25
        const extent = (hits, x, y, dx, dy) => {
          let last = 0
          for (let step = 1; step <= FAR; step += 1) {
            if (hits(document.elementFromPoint(x + dx * step, y + dy * step))) {
              last = step
              continue
            }
            let low = last
            let high = step
            for (let round = 0; round < 4; round += 1) {
              const middle = (low + high) / 2
              if (hits(document.elementFromPoint(x + dx * middle, y + dy * middle))) low = middle
              else high = middle
            }
            return (low + high) / 2
          }
          return FAR
        }
        // A link inside running text keeps the text's height (WCAG's inline exception).
        const inRunningText = (element) => {
          if (element.tagName !== 'A') return false
          for (
            let child = element, up = element.parentElement;
            up;
            child = up, up = up.parentElement
          ) {
            const display = getComputedStyle(up).display
            if (display.includes('flex') || display.includes('grid')) return false
            const words = [...up.childNodes].some(
              (node) =>
                node !== child &&
                (node.nodeType === Node.TEXT_NODE
                  ? (node.textContent ?? '').trim() !== ''
                  : node instanceof HTMLElement &&
                    getComputedStyle(node).display.startsWith('inline') &&
                    (node.textContent ?? '').trim() !== ''),
            )
            if (words) return true
            if (!display.startsWith('inline')) return false
          }
          return false
        }
        const all = [...inside.querySelectorAll(CONTROLS)].filter(
          (element) =>
            shown(element) &&
            !element.matches('[aria-disabled="true"]') &&
            !(
              element.parentElement?.closest(CONTROLS) &&
              shown(element.parentElement.closest(CONTROLS))
            ),
        )
        const startY = window.scrollY
        for (const element of all) {
          if (inRunningText(element)) continue
          element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
          const rect = element.getBoundingClientRect()
          const x = rect.left + rect.width / 2
          const y = rect.top + rect.height / 2
          const hits = (node) => node !== null && element.contains(node)
          controls += 1
          if (!hits(document.elementFromPoint(x, y))) {
            small.push(`${nameOf(element)} can't be hit in its middle`)
            continue
          }
          const side = (found, to) => (Math.abs(found - to) <= SNAP ? to : found)
          const width =
            side(extent(hits, x, y, -1, 0), x - rect.left) +
            side(extent(hits, x, y, 1, 0), rect.right - x)
          const height =
            side(extent(hits, x, y, 0, -1), y - rect.top) +
            side(extent(hits, x, y, 0, 1), rect.bottom - y)
          if (width < tap - 0.5 || height < tap - 0.5) {
            small.push(`${nameOf(element)} ${width.toFixed(1)} by ${height.toFixed(1)}px`)
          }
        }
        window.scrollTo({ top: startY, behavior: 'instant' })
      }

      const bar = document.querySelector('[data-slot=prep-bar]')
      return {
        screen: { width: window.innerWidth, height: window.innerHeight },
        root: boxOf(inside),
        view: boxOf(view),
        work: boxOf(view.querySelector('[data-slot=company-work]')),
        facts: boxOf(view.querySelector('[data-slot=company-facts]')),
        boxes: [...(view.querySelector('[data-slot=company-boxes]')?.children ?? [])].map(boxOf),
        parts,
        people: rows('section[aria-labelledby=company-people] li'),
        activity: rows('[data-slot=activity-row]'),
        quiet: boxOf(view.querySelector('[data-slot=not-on-record]')),
        pageSideways: doc.scrollWidth > doc.clientWidth + 1,
        sideways,
        // The view's top left corner is what a click there hits: nothing lies over its edge.
        leftShown: (() => {
          const corner = (
            view.querySelector('[data-slot=company-boxes]') ?? view
          ).getBoundingClientRect()
          const hit = document.elementFromPoint(corner.left + 2, corner.top + 2)
          return hit !== null && view.contains(hit)
        })(),
        cut,
        small,
        controls,
        bar: bar
          ? {
              ...boxOf(bar),
              position: getComputedStyle(bar).position,
              buttons: [...bar.querySelectorAll('button')].map((button) => ({
                name: (button.textContent ?? '').trim(),
                disabled: button.disabled,
              })),
            }
          : null,
        scrollY: window.scrollY,
        pageHeight: doc.scrollHeight,
      }
    },
    { root, taps, tap: TAP },
  )
}

const namesOf = (found, column) =>
  found.parts.filter((part) => part.column === column).map((part) => part.name.replace(/\(.*$/, ''))

/** Nothing sideways, past the edge or cut off (check 6). */
function checkFits(found, where) {
  check(
    !found.pageSideways && found.sideways.length === 0,
    `${where}: nothing scrolls sideways${found.sideways.length > 0 ? ` (${found.sideways.slice(0, 3).join('; ')})` : ''}`,
  )
  check(
    found.cut.length === 0,
    `${where}: nothing runs past the edge or is cut off${found.cut.length > 0 ? ` (${found.cut.slice(0, 4).join('; ')})` : ''}`,
  )
}

/** The room between two parts of the record (`gap-5` in company-view.tsx). */
const PART_GAP = 20

/**
 * Where the quiet line is (check 9). Side by side: the foot of the left column, right under the
 * work, however tall the facts are. One column: the last thing on the page, after the facts.
 */
function checkQuiet(found, where, columns) {
  const { quiet, work } = found
  if (quiet === null) {
    check(false, `${where}: "Not on record yet" is on the page`)
    return
  }
  if (columns === 2) {
    check(
      near(quiet.left, work.left) &&
        quiet.right <= work.right + 1 &&
        near(quiet.top - work.bottom, PART_GAP),
      `${where}: "Not on record yet" is one line at the foot of the left column, right under the work (${(quiet.top - work.bottom).toFixed(0)}px under it)`,
    )
    return
  }
  const last = Math.max(work.bottom, ...found.parts.map((part) => part.bottom))
  check(
    quiet.top >= last - 1 && quiet.top <= last + PART_GAP + 1 && near(quiet.left, work.left),
    `${where}: "Not on record yet" is the last thing on the page, after the facts (it starts at ${quiet.top.toFixed(0)}px, the last part ends at ${last.toFixed(0)}px)`,
  )
}

/** The parts in the plan's order, each in its column: the work, then the facts. */
function checkOrder(found, where, company, columns) {
  const full = company === FULL
  const work = full ? WORK : ['People', 'Activity']
  const facts = full ? FACTS : ['About', 'Offices']
  check(
    namesOf(found, 'work').join(', ') === work.join(', '),
    `${where}: the work is ${work.join(', ')} (${namesOf(found, 'work').join(', ')})`,
  )
  check(
    namesOf(found, 'facts').join(', ') === facts.join(', '),
    `${where}: the facts are ${facts.join(', ')} (${namesOf(found, 'facts').join(', ')})`,
  )
  checkQuiet(found, where, columns)
}

/** The width of box where an office's lease end goes beside it, and Growth's numbers go three across. */
const BOX_WIDE = 384

/**
 * In the facts column the box decides, not the screen (PLAN-V40 T4-5). Under 384px of box, as at
 * 1280 by 800, an office's lease end is under its address and Growth's numbers are two across,
 * so no line is squeezed into two; from 384px they are side by side and three across.
 */
async function checkBoxDecides(page, where) {
  const found = await page.evaluate(() => {
    const row = document.querySelector('[data-slot=office-row]')
    const numbers = document.querySelector('[data-slot=growth] dl')
    if (!row || !numbers) return null
    return {
      office: row.parentElement.clientWidth,
      direction: getComputedStyle(row).flexDirection,
      growth: numbers.closest('[data-slot=growth]').clientWidth,
      across: getComputedStyle(numbers).gridTemplateColumns.split(' ').length,
      // Each line of an office's left side, and how many lines of text it takes.
      broken: [...document.querySelectorAll('[data-slot=office-row] > div:first-child > span')]
        .filter((line) => line.getClientRects().length > 1)
        .map((line) => line.textContent ?? ''),
    }
  })
  if (!found) {
    check(false, `${where}: the full company has an office and growth numbers`)
    return
  }
  check(
    found.direction === (found.office >= BOX_WIDE ? 'row' : 'column') && found.broken.length === 0,
    `${where}: in a ${found.office.toString()}px box an office's lease end is ${found.office >= BOX_WIDE ? 'beside' : 'under'} its address, and no line of it is broken in two${found.broken.length > 0 ? ` (${found.broken.join('; ')})` : ''}`,
  )
  check(
    found.across === (found.growth >= BOX_WIDE ? 3 : 2),
    `${where}: in a ${found.growth.toString()}px box Growth's numbers are ${found.across.toString()} across`,
  )
}

/** Activity's first rows, then "Show all" (the full company has 8 past rows and one booked). */
async function checkShowAll(page, where) {
  const rows = page.locator('[data-slot=activity-list] [data-slot=activity-row]')
  const before = await rows.count()
  const button = page.getByRole('button', { name: /^Show all\s*8 calls and meetings$/ })
  await button.click()
  const after = await rows.count()
  check(
    before === ROWS_SHOWN && after === 8,
    `${where}: Activity shows ${ROWS_SHOWN.toString()} rows, then "Show all" shows all 8 (${before.toString()}, then ${after.toString()})`,
  )
}

/** Checks 1, 2 and 6 at one laptop size. */
async function checkLaptop(browser, size, company) {
  const label = company === FULL ? 'the full company' : "the plan's company"
  const where = `${size.width.toString()} by ${size.height.toString()}, ${label}`
  const { context, page } = await newPage(browser, size, company)
  try {
    await openPage(page)
    const found = await measure(page)
    if (!found) {
      check(false, `${where}: the company's view is on the page`)
      return
    }
    await shot(
      page,
      `page-${size.width.toString()}x${size.height.toString()}-${company === FULL ? 'full' : 'plain'}`,
    )

    // The four boxes in one row, across the whole view, above both columns.
    const [first] = found.boxes
    const last = found.boxes.at(-1)
    check(
      found.boxes.length === 4 &&
        found.boxes.every((box) => near(box.top, first.top)) &&
        near(first.left, found.view.left) &&
        near(last.right, found.view.right) &&
        last.bottom <= found.work.top,
      `${where}: the four boxes are one row across the top`,
    )
    // Two columns, side by side, about 60% and 40%.
    const share = found.work.width / (found.work.width + found.facts.width)
    check(
      near(found.work.top, found.facts.top) && found.facts.left >= found.work.right + 16,
      `${where}: two columns, the work on the left and the facts on the right`,
    )
    check(
      share > 0.57 && share < 0.63,
      `${where}: the work has about 60% of the width (${(share * 100).toFixed(0)}%, ${found.work.width.toFixed(0)}px and ${found.facts.width.toFixed(0)}px)`,
    )
    // The whole page's width, up to the app's 1440px, and never under the side menu.
    const room = Math.min(found.root.width, CONTENT_MAX)
    check(
      found.view.width >= room - 64 && found.root.width <= CONTENT_MAX + 1,
      `${where}: the page uses its whole width, up to ${CONTENT_MAX.toString()}px (the view is ${found.view.width.toFixed(0)}px of ${found.root.width.toFixed(0)}px)`,
    )
    check(
      found.leftShown && found.view.left >= found.root.left && found.view.right <= found.root.right,
      `${where}: its left edge is on the page, clear of the side menu`,
    )
    checkOrder(found, where, company, 2)
    if (company === FULL) await checkBoxDecides(page, where)
    check(found.bar === null, `${where}: no bar at the bottom on a laptop`)
    checkFits(found, where)

    // Check 2: the plan's company, on the first screen.
    if (company === PLAIN && size.width === FIRST_SCREEN.width) {
      const bottom = found.screen.height
      const people = Math.max(...found.people.map((row) => row.bottom))
      const activity = Math.max(...found.activity.map((row) => row.bottom))
      const facts = Math.max(
        ...found.parts.filter((part) => part.column === 'facts').map((part) => part.bottom),
      )
      check(
        found.scrollY === 0 && found.people.length === 3 && people <= bottom,
        `${where}: its 3 people show without scrolling (they end at ${people.toFixed(0)}px of ${bottom.toString()}px)`,
      )
      check(
        found.activity.length === 3 && activity <= bottom,
        `${where}: its latest activity, 2 meetings and 1 call, shows without scrolling (it ends at ${activity.toFixed(0)}px)`,
      )
      check(
        facts <= bottom,
        `${where}: its facts, About and Offices, show without scrolling (they end at ${facts.toFixed(0)}px)`,
      )
    }
    if (company === FULL) await checkShowAll(page, where)
  } finally {
    await context.close()
  }
}

/** Checks 3 and 6 at a size between a phone and two columns. */
async function checkBetween(browser, size, company) {
  const label = company === FULL ? 'the full company' : "the plan's company"
  const where = `${size.width.toString()} by ${size.height.toString()}, ${label}`
  const { context, page } = await newPage(browser, size, company)
  try {
    await openPage(page)
    const found = await measure(page, MAIN, size.width < 1024 && company === FULL)
    if (!found) {
      check(false, `${where}: the company's view is on the page`)
      return
    }
    await shot(
      page,
      `page-${size.width.toString()}x${size.height.toString()}-${company === FULL ? 'full' : 'plain'}`,
    )
    check(
      found.facts.top >= found.work.bottom && near(found.facts.left, found.work.left),
      `${where}: one column, the work then the facts`,
    )
    check(
      found.parts.every((part) => part.folded === null),
      `${where}: every part is open, with no fold`,
    )
    checkOrder(found, where, company, 1)
    checkFits(found, where)
    if (size.width < 1024 && company === FULL) {
      check(
        found.small.length === 0,
        `${where}: all ${found.controls.toString()} controls are ${TAP.toString()}px or more under a finger${found.small.length > 0 ? ` (${found.small.slice(0, 6).join('; ')})` : ''}`,
      )
    }
  } finally {
    await context.close()
  }
}

/** Checks 4 and 6 on one phone. */
async function checkPhone(browser, size, company) {
  const label = company === FULL ? 'the full company' : "the plan's company"
  const where = `${size.width.toString()} by ${size.height.toString()}, ${label}`
  const { context, page } = await newPage(browser, size, company)
  try {
    await openPage(page)
    const found = await measure(page)
    if (!found) {
      check(false, `${where}: the company's view is on the page`)
      return
    }
    await shot(
      page,
      `page-${size.width.toString()}x${size.height.toString()}-${company === FULL ? 'full' : 'plain'}`,
    )

    // The boxes 2 by 2.
    const tops = [...new Set(found.boxes.map((box) => Math.round(box.top)))]
    check(
      found.boxes.length === 4 &&
        tops.length === 2 &&
        near(found.boxes[0].top, found.boxes[1].top) &&
        near(found.boxes[2].top, found.boxes[3].top),
      `${where}: the four boxes are 2 by 2`,
    )
    // One column, in the order of the work: the boxes, People, Activity, Deals, then the facts.
    const order = found.parts.map((part) => part.name.replace(/\(.*$/, ''))
    const wanted =
      company === FULL ? [...WORK, ...FACTS] : ['People', 'Activity', 'About', 'Offices']
    const stacked = found.parts.every(
      (part, index) => index === 0 || part.top >= found.parts[index - 1].bottom - 1,
    )
    check(
      order.join(', ') === wanted.join(', ') &&
        stacked &&
        found.parts[0].top >= Math.max(...found.boxes.map((box) => box.bottom)) &&
        found.parts.every((part) => near(part.left, found.view.left)),
      `${where}: one column in the order of the work, the boxes then ${wanted.join(', ')} (${order.join(', ')})`,
    )
    const facts = found.parts.filter((part) => part.column === 'facts')
    const work = found.parts.filter((part) => part.column === 'work')
    check(
      facts.length > 0 && facts.every((part) => part.folded === true && part.height <= 60),
      `${where}: the facts are folded closed, a heading each (${facts.map((part) => `${part.name} ${part.height.toFixed(0)}px`).join(', ')})`,
    )
    check(
      work.every((part) => part.folded === null),
      `${where}: the work is open`,
    )
    checkQuiet(found, where, 1)
    // A phone number is one piece: on the next line when it doesn't fit, never broken in two.
    const numbers = await page.evaluate(() =>
      [...document.querySelectorAll('[data-slot=person-phone]')].map((number) => ({
        text: number.textContent ?? '',
        lines: number.getClientRects().length,
      })),
    )
    const broken = numbers.filter((number) => number.lines !== 1)
    check(
      numbers.length > 0 && broken.length === 0,
      `${where}: each of ${numbers.length.toString()} phone numbers is on one line${broken.length > 0 ? ` (${broken.map((number) => number.text).join('; ')})` : ''}`,
    )

    // The bar: fixed at the bottom of the screen, the whole width, with both buttons.
    const barAt = (bar, screen) =>
      bar !== null &&
      bar.position === 'fixed' &&
      near(bar.bottom, screen.height) &&
      near(bar.left, 0) &&
      near(bar.width, screen.width)
    check(
      barAt(found.bar, found.screen) &&
        found.bar.buttons.map((button) => button.name).join(', ') === 'Log call, Prep a call' &&
        found.bar.buttons.every((button) => !button.disabled),
      `${where}: the bar with Log call and Prep a call is fixed at the bottom of the screen`,
    )
    checkFits(found, where)

    // A tap opens a folded part, and another folds it again.
    const about = page.getByRole('button', { name: 'About', exact: true })
    await about.tap()
    const opened = await about.getAttribute('aria-expanded')
    const text = await page.getByText(/^Northwind is a made-up/).isVisible()
    await about.tap()
    const closed = await about.getAttribute('aria-expanded')
    check(
      opened === 'true' && text && closed === 'false',
      `${where}: a tap opens About, and another folds it again`,
    )

    // With every part open: still nothing sideways, and 44px under a finger.
    for (const part of facts) {
      await page.getByRole('button', { name: part.name, exact: true }).tap()
    }
    if (company === FULL) {
      await checkShowAll(page, where)
      await page.getByText('Show the months').tap()
    }
    await page.waitForTimeout(300)
    const open = await measure(page, MAIN, true)
    await shot(
      page,
      `page-${size.width.toString()}x${size.height.toString()}-${company === FULL ? 'full' : 'plain'}-open`,
    )
    check(
      open.parts.every((part) => part.folded !== true),
      `${where}, every part open: each folded part opened`,
    )
    checkFits(open, `${where}, every part open`)
    check(
      open.small.length === 0,
      `${where}, every part open: all ${open.controls.toString()} controls are ${TAP.toString()}px or more under a finger${open.small.length > 0 ? ` (${open.small.slice(0, 6).join('; ')})` : ''}`,
    )

    // At the page's end: the bar hasn't moved, and nothing is under it.
    await page.evaluate(() => {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
    })
    await page.waitForTimeout(200)
    const end = await measure(page)
    // The quiet line is the page's last thing: it ends above the bar too.
    const lastPart = Math.max(end.quiet?.bottom ?? 0, ...end.parts.map((part) => part.bottom))
    check(
      barAt(end.bar, end.screen) && end.scrollY > 0,
      `${where}: the bar stays at the bottom of the screen at the page's end`,
    )
    check(
      lastPart <= end.bar.top + 1,
      `${where}: the page ends above the bar (its last line ends at ${lastPart.toFixed(0)}px, the bar starts at ${end.bar.top.toFixed(0)}px)`,
    )
  } finally {
    await context.close()
  }
}

/** Check 5: the dialog on the Companies page. */
async function checkDialog(browser, size, company) {
  const label = company === FULL ? 'the full company' : "the plan's company"
  const where = `the dialog at ${size.width.toString()} by ${size.height.toString()}, ${label}`
  const phone = size.width < 640
  const { context, page } = await newPage(browser, size, company)
  try {
    await openDialog(page)
    const found = await measure(page, '[role=dialog]')
    if (!found) {
      check(false, `${where}: the company's view is in the dialog`)
      return
    }
    await shot(
      page,
      `dialog-${size.width.toString()}x${size.height.toString()}-${company === FULL ? 'full' : 'plain'}`,
      false,
    )
    if (phone) {
      check(
        near(found.root.width, found.screen.width) && near(found.root.height, found.screen.height),
        `${where}: it fills the screen`,
      )
    } else {
      check(
        found.root.width <= DIALOG_MAX + 1 &&
          found.root.width >= Math.min(DIALOG_MAX, found.screen.width) - 40,
        `${where}: it is ${DIALOG_MAX.toString()}px wide at most (${found.root.width.toFixed(0)}px, its view ${found.view.width.toFixed(0)}px)`,
      )
    }
    check(
      found.facts.top >= found.work.bottom && near(found.facts.left, found.work.left),
      `${where}: one column, the work then the facts`,
    )
    const facts = found.parts.filter((part) => part.column === 'facts')
    check(
      phone
        ? facts.every((part) => part.folded === true)
        : found.parts.every((part) => part.folded === null),
      phone
        ? `${where}: the facts are folded closed, as on the page`
        : `${where}: every part is open, with no fold`,
    )
    checkOrder(found, where, company, 1)
    checkFits(found, where)
  } finally {
    await context.close()
  }
}

/**
 * Where a part's list, its "Show all" button and the focus are (check 8). The screen a reader
 * can use ends at the phone's bar, when there is one.
 */
function placeOf(page, id) {
  return page.evaluate((id) => {
    const section = document.querySelector(`section[aria-labelledby=${id}]`)
    const list = section.querySelector('[data-slot=activity-list]') ?? section.querySelector('ul')
    const rows = [...list.children]
    const button = section.querySelector(`button[aria-controls="${list.id}"]`)
    const active = document.activeElement
    const bar = document.querySelector('[data-slot=prep-bar]')
    const edges = (element) => {
      if (!element) return null
      const rect = element.getBoundingClientRect()
      return { top: rect.top, bottom: rect.bottom }
    }
    return {
      rows: rows.length,
      first: edges(rows[0]),
      sixth: edges(rows[5]),
      heading: edges(section.querySelector('h3')),
      button: edges(button),
      buttonName: (button?.textContent ?? '').trim(),
      buttonFocused: button !== null && active === button,
      // The row that holds focus itself, and the row the focus is somewhere inside.
      activeRow: rows.indexOf(active),
      activeInRow: rows.findIndex((row) => row.contains(active)),
      viewBottom: bar ? bar.getBoundingClientRect().top : window.innerHeight,
    }
  }, id)
}

/** The folded part's heading and its button are both in view, or the button when both can't fit. */
function foldedInView(found) {
  const fits = found.button.bottom - found.heading.top <= found.viewBottom - TOP_BAR
  return (
    found.rows === ROWS_SHOWN &&
    found.buttonFocused &&
    found.buttonName.startsWith('Show all') &&
    found.button.top >= TOP_BAR - 1 &&
    found.button.bottom <= found.viewBottom + 1 &&
    (!fits || found.heading.top >= TOP_BAR - 1)
  )
}

const placeWords = (found) =>
  `the heading at ${found.heading.top.toFixed(0)}px, the button from ${found.button.top.toFixed(0)}px to ${found.button.bottom.toFixed(0)}px, the screen from ${TOP_BAR.toString()}px to ${found.viewBottom.toFixed(0)}px`

/** Check 8: "Show all", "Show less", "More" and "Less" keep the reader's place, at one size. */
async function checkPlaceKept(browser, size) {
  const where = `${size.width.toString()} by ${size.height.toString()}, keeping the place`
  const { context, page } = await newPage(browser, size, FULL)
  try {
    await openPage(page)
    for (const [part, id] of [
      ['People', 'company-people'],
      ['Activity', 'company-activity'],
    ]) {
      const section = page.locator(`section[aria-labelledby=${id}]`)
      // By keyboard: focus the button (the browser brings it into view), then Enter.
      await section.getByRole('button', { name: /^Show all/ }).focus()
      await page.waitForTimeout(100)
      const before = await placeOf(page, id)
      await page.keyboard.press('Enter')
      await page.waitForTimeout(150)
      const opened = await placeOf(page, id)
      check(
        opened.rows === 8 && opened.activeRow === ROWS_SHOWN,
        `${where}, ${part}: "Show all" shows all 8, with focus on the first new row (${opened.rows.toString()} rows, focus on row ${(opened.activeRow + 1).toString()})`,
      )
      // The first new row is where the button was, a row's gap up, measured from the list's top.
      const under =
        opened.sixth !== null &&
        Math.abs(opened.sixth.top - opened.first.top - (before.button.top - before.first.top)) <= 16
      const rowHeight = opened.sixth ? opened.sixth.bottom - opened.sixth.top : 0
      check(
        under &&
          opened.sixth.top >= TOP_BAR - 1 &&
          opened.sixth.bottom <= opened.viewBottom + 1 &&
          Math.abs(opened.first.top - before.first.top) <= rowHeight + 1,
        `${where}, ${part}: the new rows are under the fifth, in view, and the page didn't jump (it moved ${Math.abs(opened.first.top - before.first.top).toFixed(0)}px)`,
      )
      await shot(
        page,
        `place-${size.width.toString()}x${size.height.toString()}-${part.toLowerCase()}-show-all`,
        false,
      )
      await page.keyboard.press('Tab')
      const tabbed = await placeOf(page, id)
      check(
        tabbed.activeInRow >= ROWS_SHOWN,
        `${where}, ${part}: the next Tab stays in the new rows (row ${(tabbed.activeInRow + 1).toString()})`,
      )

      await section.getByRole('button', { name: 'Show less' }).focus()
      await page.waitForTimeout(100)
      await page.keyboard.press('Enter')
      await page.waitForTimeout(150)
      const folded = await placeOf(page, id)
      await shot(
        page,
        `place-${size.width.toString()}x${size.height.toString()}-${part.toLowerCase()}-show-less`,
        false,
      )
      check(
        foldedInView(folded),
        `${where}, ${part}: after "Show less" its heading and the button are in view, with focus on the button (${placeWords(folded)})`,
      )
    }

    // With a pointer: the button is pressed where it is, then jumps up with the list's end.
    const activity = page.locator('section[aria-labelledby=company-activity]')
    await activity.getByRole('button', { name: /^Show all/ }).click()
    await activity.getByRole('button', { name: 'Show less' }).click()
    await page.waitForTimeout(150)
    const clicked = await placeOf(page, 'company-activity')
    check(
      foldedInView(clicked),
      `${where}, Activity: the same after a click on "Show less" (${placeWords(clicked)})`,
    )

    // A long call note: "More", then "Less".
    const more = activity.getByRole('button', { name: /^More\s+of the call note/ }).first()
    await more.focus()
    await page.keyboard.press('Enter')
    await page.waitForTimeout(150)
    const note = () =>
      page.evaluate(() => {
        const button = document.activeElement
        const text = document.getElementById(button?.getAttribute('aria-controls') ?? '')
        const bar = document.querySelector('[data-slot=prep-bar]')
        const edges = (element) => {
          const rect = element.getBoundingClientRect()
          return { top: rect.top, bottom: rect.bottom }
        }
        return button && text
          ? {
              name: (button.textContent ?? '').trim(),
              button: edges(button),
              text: edges(text),
              viewBottom: bar ? bar.getBoundingClientRect().top : window.innerHeight,
            }
          : null
      })
    const longer = await note()
    check(
      longer !== null &&
        longer.name.startsWith('Less') &&
        longer.text.top >= TOP_BAR - 1 &&
        longer.button.bottom <= longer.viewBottom + 1,
      `${where}: after "More" the whole note and its button are in view, with focus on the button`,
    )
    await page.keyboard.press('Enter')
    await page.waitForTimeout(150)
    const shorter = await note()
    check(
      shorter !== null &&
        shorter.name.startsWith('More') &&
        shorter.text.top >= TOP_BAR - 1 &&
        shorter.button.bottom <= shorter.viewBottom + 1,
      `${where}: after "Less" the note's first line and its button are in view, with focus on the button`,
    )
  } finally {
    await context.close()
  }
}

/**
 * Check 15: "More" on a text taller than the screen, at one size. The page stays where it is, so
 * the text's first line stays where the reader was looking; "the least scroll" to the button
 * would show the text's last lines instead. "Less" then shows its first line and the button.
 */
async function checkTallText(browser, size) {
  const where = `${size.width.toString()} by ${size.height.toString()}, "More" on a long About`
  const phone = size.width < 640
  const { context, page } = await newPage(browser, size, TALL)
  try {
    await openPage(page)
    const about = page.locator('section[aria-labelledby=company-about]')
    // On a phone About is folded closed: a tap opens it.
    if (phone) {
      await about.getByRole('button', { name: /^About/ }).tap()
      await page.waitForTimeout(200)
    }
    const read = () =>
      page.evaluate(() => {
        const section = document.querySelector('section[aria-labelledby=company-about]')
        const text = section.querySelector('[data-slot=more-text] > :first-child')
        const button = section.querySelector('[data-slot=more-text] button')
        const bar = document.querySelector('[data-slot=prep-bar]')
        return {
          textTop: text.getBoundingClientRect().top,
          textHeight: text.getBoundingClientRect().height,
          buttonTop: button.getBoundingClientRect().top,
          buttonBottom: button.getBoundingClientRect().bottom,
          name: (button.textContent ?? '').trim(),
          focused: document.activeElement === button,
          scrollY: window.scrollY,
          viewBottom: bar ? bar.getBoundingClientRect().top : window.innerHeight,
        }
      })
    // By keyboard: focus "More" (the browser brings it into view), then Enter.
    await about.getByRole('button', { name: /^More\s*about the company$/ }).focus()
    await page.waitForTimeout(100)
    const before = await read()
    await page.keyboard.press('Enter')
    await page.waitForTimeout(150)
    const after = await read()
    await shot(page, `tall-${size.width.toString()}x${size.height.toString()}-more`, false)
    check(
      after.name.startsWith('Less') &&
        after.focused &&
        after.textHeight > after.viewBottom - TOP_BAR &&
        Math.abs(after.textTop - before.textTop) <= 1 &&
        Math.abs(after.scrollY - before.scrollY) <= 1,
      `${where}: the text is taller than the screen (${after.textHeight.toFixed(0)}px), and its first line stays where it was (${before.textTop.toFixed(0)}px, now ${after.textTop.toFixed(0)}px), with focus on the button`,
    )
    await page.keyboard.press('Enter')
    await page.waitForTimeout(150)
    const folded = await read()
    check(
      folded.name.startsWith('More') &&
        folded.focused &&
        folded.textTop >= TOP_BAR - 1 &&
        folded.buttonBottom <= folded.viewBottom + 1,
      `${where}: after "Less" its first line and the button are in view (the text at ${folded.textTop.toFixed(0)}px, the button down to ${folded.buttonBottom.toFixed(0)}px of ${folded.viewBottom.toFixed(0)}px), with focus on the button`,
    )
  } finally {
    await context.close()
  }
}

/** Check 7: a 35-letter one-word name, at one size. */
async function checkLongName(browser, size) {
  const where = `${size.width.toString()} by ${size.height.toString()}, a 35-letter one-word name`
  const phone = size.width < 640
  const { context, page } = await newPage(browser, size, LONG)
  try {
    await openPage(page, LONG_NAME)
    const found = await measure(page)
    if (!found) {
      check(false, `${where}: the company's view is on the page`)
      return
    }
    await shot(page, `page-${size.width.toString()}x${size.height.toString()}-long-name`)
    const header = await page.evaluate(() => {
      const boxOf = (element) => {
        const rect = element.getBoundingClientRect()
        return { left: rect.left, right: rect.right, height: rect.height }
      }
      const title = document.querySelector('h1')
      return {
        width: document.documentElement.clientWidth,
        title: title ? boxOf(title) : null,
        lineHeight: title ? Number.parseFloat(getComputedStyle(title).lineHeight) : 0,
        buttons: [...document.querySelectorAll('[data-slot=prep-bar] button')].map((button) => ({
          name: (button.textContent ?? '').trim(),
          ...boxOf(button),
        })),
      }
    })
    check(
      header.title !== null && header.title.left >= 0 && header.title.right <= header.width + 1,
      `${where}: the name stays inside the page (it ends at ${header.title?.right.toFixed(0) ?? '?'}px of ${header.width.toString()}px)`,
    )
    if (phone) {
      check(
        header.title !== null && header.title.height > header.lineHeight * 1.5,
        `${where}: the name breaks onto a second line`,
      )
      check(
        found.bar !== null &&
          near(found.bar.left, 0) &&
          near(found.bar.width, found.screen.width) &&
          header.buttons.map((button) => button.name).join(', ') === 'Log call, Prep a call' &&
          header.buttons.every((button) => button.left >= 0 && button.right <= header.width + 1),
        `${where}: the bar is as wide as the screen, with Log call and Prep a call in view`,
      )
    }
    checkFits(found, where)

    // Check 11: the long website runs onto more lines, and its icon stays with its last letters.
    if (phone) await page.getByRole('button', { name: 'About', exact: true }).tap()
    await page.waitForTimeout(300)
    const site = await page.evaluate(() => {
      const link = document.querySelector(
        'section[aria-labelledby=company-about] a[data-slot=source-link]',
      )
      const end = link?.querySelector('[data-slot=source-link-end]')
      const icon = link?.querySelector('svg')
      if (!link || !end || !icon) return null
      const range = document.createRange()
      range.selectNodeContents(end.parentElement)
      const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size
      const [letters] = end.querySelector('span').getClientRects()
      const drawn = icon.getBoundingClientRect()
      const middle = (drawn.top + drawn.bottom) / 2
      return {
        lines,
        pieces: end.getClientRects().length,
        sameLine: middle > letters.top && middle < letters.bottom && drawn.left >= letters.right,
        gap: drawn.left - letters.right,
      }
    })
    await shot(page, `page-${size.width.toString()}x${size.height.toString()}-long-site`, false)
    check(
      site !== null && site.lines >= 2 && site.pieces === 1 && site.sameLine && site.gap < 12,
      `${where}: a long website takes ${site?.lines.toString() ?? '?'} lines, and its icon is on the line of its last letters, right after them`,
    )
    const open = await measure(page)
    checkFits(open, `${where}, the long website in view`)
  } finally {
    await context.close()
  }
}

/** Check 9: a company with no facts has one column, the whole width of the view. */
async function checkNoFacts(browser, size) {
  const where = `${size.width.toString()} by ${size.height.toString()}, a company with no facts`
  const { context, page } = await newPage(browser, size, BARE)
  try {
    await openPage(page)
    const found = await measure(page)
    if (!found) {
      check(false, `${where}: the company's view is on the page`)
      return
    }
    await shot(page, `page-${size.width.toString()}x${size.height.toString()}-no-facts`)
    check(
      found.parts.every((part) => part.column === 'work') && found.facts.width === 0,
      `${where}: no facts are drawn (${found.parts.map((part) => part.name).join(', ')})`,
    )
    check(
      near(found.work.left, found.view.left) && near(found.work.right, found.view.right),
      `${where}: the work takes the whole width (${found.work.width.toFixed(0)}px of ${found.view.width.toFixed(0)}px)`,
    )
    const { quiet, work } = found
    check(
      quiet !== null && near(quiet.top - work.bottom, PART_GAP) && near(quiet.right, work.right),
      `${where}: "Not on record yet" is under the work, as wide as it is`,
    )
    checkFits(found, where)
  } finally {
    await context.close()
  }
}

/**
 * Check 12: the company's jobs can't be read. The Jobs part says so in one quiet line, with "Try
 * again", where Jobs would be; once the server answers, "Try again" brings the jobs.
 */
async function checkJobsFailed(browser, size) {
  const where = `${size.width.toString()} by ${size.height.toString()}, the jobs can't be read`
  const phone = size.width < 640
  jobsRead.down = true
  const { context, page } = await newPage(browser, size, FULL)
  try {
    await openPage(page)
    const failed = page.locator('[data-slot=job-lines-failed]')
    // The website tries twice more by itself first (after 1 s, then 2 s).
    await failed.waitFor({ timeout: 30_000 })
    const found = await measure(page)
    const again = failed.getByRole('button', { name: 'Try again' })
    const button = await again.boundingBox()
    await failed.scrollIntoViewIfNeeded()
    await shot(page, `page-${size.width.toString()}x${size.height.toString()}-jobs-failed`, false)
    check(
      (await failed.getByRole('status').textContent()) === "The jobs couldn't be loaded." &&
        namesOf(found, 'work').join(', ') === WORK.join(', '),
      `${where}: the Jobs part says "The jobs couldn't be loaded.", after Deals (${namesOf(found, 'work').join(', ')})`,
    )
    check(
      button !== null && (!phone || button.height >= TAP - 0.5),
      `${where}: "Try again" is there${phone ? `, ${TAP.toString()}px tall under a finger (${button?.height.toFixed(0) ?? '?'}px)` : ''}`,
    )
    check(
      (await page.getByRole('alert').count()) === 0,
      `${where}: no error box: the rest of the page is fine`,
    )
    checkFits(found, where)

    jobsRead.down = false
    await (phone ? again.tap() : again.click())
    await page.locator('[data-slot=job-lines]').waitFor({ timeout: 30_000 })
    check(
      (await failed.count()) === 0 &&
        (await page.locator('[data-slot=job-lines] li').count()) === JOBS.jobs.length,
      `${where}: once the server answers, "Try again" brings the ${JOBS.jobs.length.toString()} jobs`,
    )
  } finally {
    jobsRead.down = false
    await context.close()
  }
}

/**
 * Check 13: the Deal box of a company with an open deal is a link down to its deals. A press
 * anywhere in the box brings the Deals part into view, clear of the top bar and a phone's bar,
 * and puts the focus on its heading. The address keeps no "#": Back is still one press.
 */
async function checkDealJump(browser, size, inDialog = false) {
  const where = `${inDialog ? 'the dialog at ' : ''}${size.width.toString()} by ${size.height.toString()}, the Deal box`
  const phone = size.width < 640
  const { context, page } = await newPage(browser, size, FULL)
  try {
    await (inDialog ? openDialog(page) : openPage(page))
    const link = page.getByRole('link', { name: 'Open deal. Go to its deals' })
    const place = () =>
      page.evaluate((inDialog) => {
        const root = inDialog ? document.querySelector('[role=dialog]') : document
        const part = root.querySelector('section[aria-labelledby=company-deals]')
        const jump = root.querySelector('[data-slot=deal-jump]')
        const bar = document.querySelector('[data-slot=prep-bar]')
        // The box that scrolls: the dialog's body, or the page.
        let scroller = part.parentElement
        while (scroller && getComputedStyle(scroller).overflowY !== 'auto') {
          scroller = scroller.parentElement
        }
        const frame = scroller?.getBoundingClientRect()
        const box = jump.closest('.relative').getBoundingClientRect()
        return {
          top: part.getBoundingClientRect().top,
          viewTop: inDialog ? frame.top : 56,
          viewBottom: inDialog
            ? frame.bottom
            : bar
              ? bar.getBoundingClientRect().top
              : window.innerHeight,
          scrolled: inDialog ? scroller.scrollTop : window.scrollY,
          focusOn: document.activeElement?.tagName ?? '',
          focusName: (document.activeElement?.textContent ?? '').trim(),
          box: { left: box.left, top: box.top, width: box.width, height: box.height },
          hash: window.location.hash,
          steps: window.history.length,
        }
      }, inDialog)
    const before = await place()
    check(
      (await link.count()) === 1 && (!phone || before.box.height >= TAP),
      `${where}: "Open deal" is a link${phone ? `, and its box is ${before.box.height.toFixed(0)}px tall under a finger` : ''}`,
    )
    // A press in the box's corner, on the word "Deal": the whole box is the link.
    const x = before.box.left + 10
    const y = before.box.top + 10
    await (phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
    await page.waitForTimeout(200)
    const after = await place()
    await shot(
      page,
      `${inDialog ? 'dialog' : 'page'}-${size.width.toString()}x${size.height.toString()}-deal-jump`,
      false,
    )
    check(
      after.scrolled > before.scrolled &&
        after.top >= after.viewTop - 1 &&
        after.top < after.viewBottom - 40,
      `${where}: a press in the box brings Deals into view (its top at ${after.top.toFixed(0)}px, the screen from ${after.viewTop.toFixed(0)}px to ${after.viewBottom.toFixed(0)}px)`,
    )
    check(
      after.focusOn === 'H3' && after.focusName === 'Deals',
      `${where}: the focus is on the Deals heading (${after.focusOn} "${after.focusName}")`,
    )
    check(
      after.hash === '' && after.steps === before.steps,
      `${where}: the address keeps no "#", and Back is still one press`,
    )
    // The next Tab goes into the first deal: its name, a link to our own deal page.
    await page.keyboard.press('Tab')
    const next = await page.evaluate(() => {
      const now = document.activeElement
      return {
        inDeals: now?.closest('section[aria-labelledby=company-deals]') !== null,
        tag: now?.tagName ?? '',
        href: now?.getAttribute('href') ?? '',
      }
    })
    check(
      next.inDeals && next.tag === 'A' && next.href === '/deals/501',
      `${where}: the next Tab is the first deal's link, to its own page (${next.tag} ${next.href})`,
    )
  } finally {
    await context.close()
  }
}

/**
 * Check 14: Activity's honest end. With more calls in HubSpot than the 20 the record carries, the
 * list stops at the oldest of them, and one quiet line under the whole list says where the older
 * ones are. A meeting too old for Meetings to list has no link there.
 */
async function checkHonestEnd(browser, size) {
  const where = `${size.width.toString()} by ${size.height.toString()}, more calls than the record carries`
  const phone = size.width < 640
  const { context, page } = await newPage(browser, size, BUSY)
  try {
    await openPage(page)
    const rows = page.locator('[data-slot=activity-list] [data-slot=activity-row]')
    const older = page.locator('[data-slot=activity-older]')
    check(
      (await rows.count()) === ROWS_SHOWN && (await older.count()) === 0,
      `${where}: folded, Activity shows ${ROWS_SHOWN.toString()} rows and says nothing of older ones yet`,
    )
    // 20 calls and the 2 meetings no older than the oldest call. "Show all" counts those only.
    const all = page.getByRole('button', { name: /^Show all\s*22 calls and meetings$/ })
    await (phone ? all.tap() : all.click())
    await page.waitForTimeout(200)
    check(
      (await rows.count()) === 22 && (await page.getByText('First meeting').count()) === 0,
      `${where}: "Show all" shows the 22 rows it counted, and leaves out the meeting older than the oldest call (${(await rows.count()).toString()} rows)`,
    )
    const place = await page.evaluate(() => {
      const list = document.querySelector('[data-slot=activity-list]')
      const line = document.querySelector('[data-slot=activity-older]')
      const section = list.closest('section')
      const less = section.querySelector(`button[aria-controls="${list.id}"]`)
      const link = line?.querySelector('a[data-slot=source-link]')
      const box = (element) => element?.getBoundingClientRect() ?? null
      return {
        words: line?.querySelector('span')?.textContent ?? '',
        link: (link?.textContent ?? '').replace(/\s+/g, ' ').trim(),
        linkHeight: box(link)?.height ?? 0,
        afterList: line !== null && box(line).top >= box(list).bottom - 1,
        beforeButton: line !== null && box(line).bottom <= box(less).top + 1,
      }
    })
    await older.scrollIntoViewIfNeeded()
    await shot(page, `page-${size.width.toString()}x${size.height.toString()}-older`, false)
    check(
      place.words === 'Older calls and meetings are in HubSpot.' &&
        place.afterList &&
        place.beforeButton,
      `${where}: under the whole list, above "Show less": "${place.words}"`,
    )
    check(
      place.link.startsWith('Open the company in HubSpot') &&
        (!phone || place.linkHeight >= TAP - 0.5),
      `${where}: with the company's HubSpot link for a person who has HubSpot${phone ? ` (${place.linkHeight.toFixed(0)}px tall)` : ''}`,
    )
    const linkOf = (title) =>
      page
        .locator('[data-slot=activity-row]', { hasText: title })
        .getByRole('link', { name: /Open Meetings/ })
        .count()
    check(
      (await linkOf('Workplace strategy catch-up')) === 1 && (await linkOf('Lease review')) === 0,
      `${where}: a meeting Meetings lists has "Open Meetings", and one too old for it has no link`,
    )
    const found = await measure(page)
    checkFits(found, `${where}, the whole list`)
  } finally {
    await context.close()
  }
}

/** With SHOTS: the page in dark, on a laptop and a phone. Nothing is checked. */
async function darkShots(browser) {
  if (!SHOTS) return
  for (const size of [FIRST_SCREEN, PHONES[0]]) {
    const { context, page } = await newPage(browser, size, FULL, 'dark')
    try {
      await openPage(page)
      await shot(page, `page-${size.width.toString()}x${size.height.toString()}-full-dark`)
    } finally {
      await context.close()
    }
  }
}

const browser = await chromium.launch()
try {
  for (const company of [PLAIN, FULL]) {
    for (const size of LAPTOPS) await checkLaptop(browser, size, company)
    for (const size of BETWEEN) await checkBetween(browser, size, company)
    for (const size of PHONES) await checkPhone(browser, size, company)
  }
  for (const size of [FIRST_SCREEN, BETWEEN[1], PHONES[0]]) {
    await checkDialog(browser, size, FULL)
  }
  await checkDialog(browser, FIRST_SCREEN, PLAIN)
  for (const size of [...PHONES, FIRST_SCREEN]) await checkLongName(browser, size)
  for (const size of [FIRST_SCREEN, BETWEEN[0], PHONES[0], PHONES[1]]) {
    await checkPlaceKept(browser, size)
  }
  for (const size of [FIRST_SCREEN, PHONES[0]]) await checkTallText(browser, size)
  for (const size of [LAPTOPS[2], FIRST_SCREEN, BETWEEN[0], PHONES[0]]) {
    await checkNoFacts(browser, size)
  }
  for (const size of [FIRST_SCREEN, PHONES[0]]) await checkJobsFailed(browser, size)
  for (const size of [FIRST_SCREEN, PHONES[0], PHONES[1]]) await checkDealJump(browser, size)
  await checkDealJump(browser, FIRST_SCREEN, true)
  for (const size of [FIRST_SCREEN, PHONES[0]]) await checkHonestEnd(browser, size)
  await darkShots(browser)
} finally {
  await browser.close()
  await server.close()
  await source.close()
  // The run's own build goes with it. A folder given with DIST is the caller's: it stays.
  if (!BUILT) rmSync(OUT, { recursive: true, force: true })
}

if (failures.length > 0) {
  console.log(`\n${failures.length.toString()} check(s) failed.`)
  process.exitCode = 1
} else {
  console.log('\nAll checks passed.')
}
