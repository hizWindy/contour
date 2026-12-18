/**
 * PLAN-V33 T5-5's browser check: Home on a phone, and three pages with their own bar at the bottom.
 *
 *   node scripts/phone-home.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/phone-home.js   # and a screenshot of each page there
 *   API_LOG=1 node scripts/phone-home.js            # and each API call it has no answer for
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here,
 * from the tests' made-up data, as a made-up Platform admin with every tick, so every part shows),
 * with the clock on the tests' day (Thursday 19 November 2026, 9 am in Melbourne). It opens four
 * pages on a phone (390 by 844, a touch screen): Home, Today (its Speak bar), a company's page (its
 * "Prep a call" bar) and Start (its "Start run" bar). On each it checks:
 *
 * 1. the phone's parts are there: Home's top row, its big number, its quick actions and "Your
 *    work", and the Menu at the bottom; on the other three, the page's own bar, with the Menu
 *    hidden under it (A2). On Home, nothing moves when the big number comes: Today's answer is
 *    held back a moment, and the parts are measured before and after. And the Strategy meeting's
 *    row says where its week is, in one line, with its count in bold (PLAN-V38's fixes);
 * 2. nothing scrolls sideways, and nothing runs past the screen's edge;
 * 3. nothing at the bottom covers a button: at the end of the page every control sits above the
 *    bar or the Menu, and so does each control the keyboard lands on (Tab, through the page);
 * 4. everything you tap is at least 44 by 44px, the top bar's "Running" sign too (a shared job
 *    runs, so it shows with no number, its narrowest). It measures what a finger can hit through
 *    the middle of each control (so a larger hit area counts, and a part covered by something else
 *    doesn't): a plain box exactly, a larger hit area to about 1px. A control that is smaller but
 *    has a label you can tap passes by its label. Not counted: the breadcrumb's page you're on,
 *    which can't be tapped, "Skip to the page", which shows only for the keyboard, and a link
 *    inside running text, which WCAG lets keep the text's height (it is listed, with why);
 * 5. Back closes a sheet and stays on the page: "Needs you today", "Find a company" and the Menu
 *    on Home, and the Menu from the top bar on a page with its own bar. Inside each sheet open,
 *    nothing scrolls sideways and everything is at least 44px too.
 *
 * Each page is measured once the splash, which plays each time the website opens, has gone.
 *
 * Then, with a mouse, at 1440, 1280, 768 and 640px wide, it checks that no phone part shows on
 * the same four pages. Start's bar isn't one: it follows you under 1024px, on a tablet too.
 *
 * Last, Home for someone who can't open Today (PLAN-V35 T1-4: a made-up person with Companies and
 * the Lead Finder's Results only), on a phone and at 1440px: "Needs you today" shows their
 * projects' items, after the other cards; none of those moves when it comes (the items' answer is
 * held back a moment, and each card is measured before and after; it prints how far "To be
 * developed", under a laptop's cards, moved); there is no box before it comes; and on the phone
 * its controls are at least 44px, in its sheet too.
 *
 * And Home's Strategy meeting card (PLAN-V38 T1-6's review), at 1440, 1280, 768 and 640px, in each
 * phase of the meeting's week: where the week is comes a moment late, and the card is one size
 * before and after, its lines fill their skeleton's room (a sentence that wraps past it is noted),
 * and no other card moves.
 *
 * It prints what it measured, then "All checks passed." and code 0, or the failed checks and code
 * 1. With SHOTS, it also saves each page on the phone in light and dark, each sheet open, and Home
 * at each width. Nothing is sent anywhere: an API call it doesn't know gets a 404 here, and the dev
 * server's own `/api` proxy points at a closed port while it runs. Made-up names only. It takes
 * about a minute.
 */
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'

// Playwright is installed for the whole machine, not in this project: Node's own lookup finds it.
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const ROOT = resolve(import.meta.dirname, '..')
const SHOTS = process.env.SHOTS ?? null
// Not DEBUG: Tailwind's Vite plugin prints its timings when that is set.
const API_LOG = process.env.API_LOG === '1'
const PHONE = { width: 390, height: 844 }
const WIDER = [1440, 1280, 768, 640]
const WIDE_HEIGHT = 900
/** Everything you tap is at least this wide and tall (DESIGN.md "Touch", PLAN-V33 Part 5). */
const TAP = 44
/** Within this much, two measures are the same (the browser rounds to its device pixels). */
const NEAR = 0.5
/** The parts fade and rise in one after another, and a big number rolls: this long at most. */
const SETTLE_MS = 900
/** Tab stops at most, on one page. */
const MOST_TABS = 250
/** The company the company page shows, and the Assistant's tests use: made up. */
const COMPANY_KEY = '301'

// Any call that slips past the page's routes fails at once, and never reaches a backend.
process.env.API_PROXY_TARGET = 'http://127.0.0.1:9'

const failures = []
function check(ok, words) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${words}`)
  if (!ok) failures.push(words)
}
function note(words) {
  console.log(`      ${words}`)
}

const server = await createServer({
  root: ROOT,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 5304, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5304/'
const load = (path) => server.ssrLoadModule(path)

// The tests' own made-up data, so the pages look as they do in the tests.
const { ALL_FEATURES } = await load('/src/auth/can.ts')
const day = await load('/src/apps/assistant/today/fixtures.ts')
const { picksPage } = await load('/src/apps/research/test-accounts.ts')
const { reportPage, reportRow, runningRow } = await load('/src/apps/research/test-reports.ts')
const { dealPage } = await load('/src/apps/deals/fixtures.ts')
const board = await load('/src/apps/dashboards/fixtures.ts')
const card = await load('/src/apps/assistant/card/fixtures.ts')
const { detail } = await load('/src/apps/companies/guide-fixtures.ts')
const { OPTIONS } = await load('/src/apps/lead-finder/start/test-options.ts')

const ME = {
  auth_required: true,
  user: {
    id: '11111111-2222-3333-4444-555555555555',
    email: 'jo@example.test',
    username: 'jo',
    name: 'Jo Sample',
    position: null,
    role: 'platform_admin',
    apps: ['lead_finder', 'companies', 'dashboards'],
    features: ALL_FEATURES,
  },
  session: null,
}

/** A full day: tasks overdue and due today, a meeting soon, calls to confirm and a deal step. */
const TODAY = day.today({ deal_steps: [day.step()] })

/** Northwind's page: the guide's test company, with made-up names only. */
const COMPANY = detail({
  key: COMPANY_KEY,
  name: 'Northwind Pty Ltd',
  domain: 'northwind.example',
  city: 'Melbourne',
  state: 'VIC',
  owner: 'Jo Sample',
  offices: [],
  deals: [
    {
      name: 'Northwind fitout',
      stage: 'Qualified Deal',
      state: 'open',
      pipeline: null,
      amount_aud: '1500000',
      close_date: '2027-03-01',
      owner: 'Jo Sample',
      next_step: 'Site visit',
      hubspot_url: null,
    },
  ],
  calls: [
    {
      id: '901',
      called_at: '2026-10-01T01:00:00Z',
      person: 'Sam Example',
      owner: 'Jo Sample',
      minutes: 7,
      outcome: 'Connected',
      note: 'The lease ends next year.',
      hubspot_url: null,
    },
  ],
})

/** "9 leads worth a look": the Lead Finder's facets, with only the results counted. */
const FACETS = {
  city: [],
  created: { min: null, max: null },
  hubspot_status: [],
  industry: [],
  industry_group: [],
  office_m2: { min: null, max: null },
  origin: [],
  result: [
    { value: 'pass', count: 7 },
    { value: 'director_review', count: 2 },
  ],
  runs: [],
  score: { min: null, max: null },
  status: [],
  tier: [],
  trigger: [],
}

/** What a run would cost, on Start. */
const ESTIMATE = {
  valid: true,
  errors: [],
  blocked: null,
  warnings: [],
  slices: 1,
  companies_expected: 10,
  cost_usd_low: '4.40',
  cost_usd_high: '25.60',
  cap_usd: '20.00',
  daily_left_usd: '50.00',
  basis: 'Defaults: no past runs yet',
  over_cap: false,
  target_companies: null,
  target_cost_usd_low: null,
  target_cost_usd_high: null,
  target_note: null,
}

/** The answers, by method and path (without `/api/v1` and the query). */
const ANSWERS = {
  'GET /auth/me': ME,
  // Only a shared job runs, so the top bar's sign shows "Running" with no number, its smallest
  // (PLAN-V36 T5-3): check 4 measures it at 44 by 44px on every page.
  'GET /running': {
    yours: [],
    running: 0,
    shared: [
      {
        job: 'core.hubspot_sync',
        title: 'Copy HubSpot',
        status: 'running',
        started_at: '2026-11-18T22:00:00Z',
        by_hand: false,
        link: '/companies',
      },
    ],
    shared_running: 1,
    everyone: null,
    everyone_running: 0,
  },
  'GET /companies/assistant/today': TODAY,
  'GET /companies/assistant/names': { names: [] },
  'GET /companies/accounts/picks': picksPage(),
  'GET /companies/deals': dealPage(),
  'GET /companies/research/reports': reportPage([reportRow(), runningRow()]),
  'GET /companies/preps/today': [
    {
      id: 'c1f0a0de-1111-2222-3333-444444444444',
      company_key: COMPANY_KEY,
      company_name: 'Northwind Pty Ltd',
      kind: 'person',
      person_name: 'Sam Example',
      status: 'ready',
      created_at: '2026-11-18T21:30:00Z',
    },
  ],
  'GET /companies/call-notes/options': card.options(),
  'GET /companies/call-notes/summary': { logged_today: 1, needs_look: 1, to_confirm: 3 },
  'GET /companies/call-notes': { items: [card.note()], total: 1 },
  'GET /companies/meetings': {
    items: [],
    linked: true,
    meetings_state: 'ready',
    sentence: null,
    syncing: false,
    team_state: 'ready',
    total: 0,
    who: 'all',
  },
  [`GET /companies/${COMPANY_KEY}`]: COMPANY,
  'GET /dashboards': board.listOf([board.OVERVIEW_MODULE, board.BD_MODULE, board.SALES_MODULE]),
  // The Strategy meeting's week (PLAN-V38 T1-5): its Home card and Status updates' count. The
  // next meeting is on Tuesday 24 Nov at 9:00 am, and 2 of my actions are due this week.
  'GET /strategy-meeting/now': {
    phase: 'otherwise',
    meeting_on: '2026-11-24',
    meeting_at: '2026-11-23T22:00:00Z',
    meeting_open: false,
    projects: 18,
    ready: 12,
    people: 6,
    people_ready: 4,
    mine: 2,
    mine_ready: 1,
    to_check: 0,
    minutes_to_send: false,
    my_actions_this_week: 2,
    can_run: true,
    ready_words: 'Ready means updated, or nothing new since the last update.',
    // This quarter's key projects, BD and CR: A$3.3M (Part 7).
    quarter_cents: 330_000_000,
  },
  'GET /lead-finder/leads/facets': FACETS,
  'GET /lead-finder/run-options': OPTIONS,
  'GET /runs': { items: [], total: 0 },
  'GET /runs/summary': {
    since: '2026-10-21',
    total_cost_usd: '12.50',
    total_runs: 2,
    days: [{ date: '2026-11-19', runs: 2, cost_usd: '12.50' }],
  },
  'POST /runs/estimate': ESTIMATE,
}

/** Answers the website's API calls from the table above, and a 404 for the rest. */
async function answer(route) {
  const request = route.request()
  const path = new URL(request.url()).pathname.replace(/^\/api\/v1/, '')
  const body = ANSWERS[`${request.method()} ${path}`]
  if (body !== undefined) return route.fulfill({ status: 200, json: body })
  if (API_LOG) console.log(`      (no answer: ${request.method()} ${path})`)
  return route.fulfill({
    status: 404,
    json: { title: 'Not found', status: 404, detail: 'Not in this check.', code: null },
  })
}

/** The four pages: where each is, its main heading, and its own bar at the bottom of a phone. */
const PAGES = [
  { name: 'Home', path: '/', heading: /^Good (morning|afternoon|evening)/, bar: null },
  { name: 'Today', path: '/assistant', heading: 'Today', bar: 'speak-bar' },
  {
    name: 'the company page',
    path: `/companies/${COMPANY_KEY}`,
    heading: 'Northwind Pty Ltd',
    bar: 'prep-bar',
  },
  { name: 'Start', path: '/start', heading: 'Start a run', bar: 'start-bar' },
]

/**
 * The phone's own parts, which never show from 640px up: a selector, and its words if they matter.
 */
const PHONE_PARTS = [
  { name: "Home's top row", selector: '[data-slot="home-row"]' },
  { name: 'the Menu at the bottom', selector: '[data-slot="bottom-menu"]' },
  { name: 'the quick actions', selector: '[data-slot="action-square"]' },
  {
    name: "Home's big number",
    selector: '[aria-label$="need you today"], [aria-label$="needs you today"]',
  },
  { name: '"Your work"', selector: 'h2', text: 'Your work' },
  { name: "Today's Speak bar", selector: '[data-slot="speak-bar"]' },
  { name: 'the company page\'s "Prep a call" bar', selector: '[data-slot="prep-bar"]' },
]
/** The parts Home shows on a phone (the first five above). */
const HOME_PARTS = 5

async function open(page, where, phone) {
  await page.goto(`${base}${where.path.slice(1)}`)
  await page.getByRole('heading', { level: 1, name: where.heading }).waitFor({ timeout: 60_000 })
  if (where.name === 'Home') {
    // A phone's "Your work", or a laptop's cards.
    const ready = phone
      ? page.getByRole('region', { name: 'Your work' }).getByRole('link')
      : page.getByRole('region', { name: 'Runs and cost' })
    await ready.first().waitFor()
  }
  if (where.name === 'Start') {
    await page.getByRole('button', { name: 'Start run' }).waitFor()
  }
  await splashGone(page)
  await page.waitForTimeout(SETTLE_MS)
}

/**
 * The splash (`src/pwa/splash/`) plays over the page each time the website opens, and lifts away
 * in about 2.4 seconds: until then no tap reaches the page, so nothing is measured before it goes.
 */
async function splashGone(page) {
  await page.locator('#splash').waitFor({ state: 'detached', timeout: 30_000 })
}

async function newPage(browser, viewport, phone, dark = false) {
  // A rep in Melbourne: the greeting, the date and the times as they see them.
  const context = await browser.newContext({
    viewport,
    isMobile: phone,
    hasTouch: phone,
    colorScheme: dark ? 'dark' : 'light',
    timezoneId: 'Australia/Melbourne',
    locale: 'en-AU',
  })
  if (dark) {
    await context.addInitScript(() => {
      window.localStorage.setItem('lead-finder-theme', 'dark')
    })
  }
  const page = await context.newPage()
  // The tests' day: the meeting at 10 am is soon, and the overdue task is overdue.
  await page.clock.setFixedTime(day.TEST_NOW)
  await page.route('**/api/v1/**', answer)
  page.on('pageerror', (error) => {
    check(false, `no error on the page: ${error.message}`)
  })
  return page
}

/** A file name from words: "the company page" is "the-company-page". */
function fileName(words) {
  return words.replace(/[^a-z0-9]+/gi, '-').toLowerCase()
}

/** The screen as it is, or the whole page (where nothing is fixed at the bottom). */
async function shot(page, name, fullPage = false) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${fileName(name)}.png`), fullPage })
}

/** On a phone, the screen at the top of the page and at its end, where the bottom matters. */
async function phoneShots(page, name) {
  if (!SHOTS) return
  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  })
  await shot(page, `${name} top`)
  await page.evaluate(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
  })
  await page.waitForTimeout(300)
  await shot(page, `${name} end`)
  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  })
}

/**
 * What the page measures, in the browser. `within`: a CSS selector to measure inside only (an
 * open sheet), or null for the whole page.
 */
function measure({ within, tap, near }) {
  const CONTROLS = [
    'a[href]',
    'button',
    'input:not([type="hidden"])',
    'select',
    'textarea',
    'summary',
    '[role="button"]',
    '[role="link"]',
    '[role="tab"]',
    '[role="checkbox"]',
    '[role="radio"]',
    '[role="switch"]',
    '[role="menuitem"]',
    '[role="option"]',
    '[role="combobox"]',
    '[role="slider"]',
    '[tabindex]:not([tabindex="-1"])',
  ].join(', ')
  const root = within ? document.querySelector(within) : document.body
  const doc = document.documentElement
  const width = doc.clientWidth

  const nameOf = (element) => {
    const labelledBy = (element.getAttribute('aria-labelledby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
    const words = [
      element.getAttribute('aria-label'),
      element.textContent,
      labelledBy,
      [...(element.labels ?? [])].map((label) => label.textContent).join(' '),
      element.getAttribute('placeholder'),
    ]
      .map((one) => (one ?? '').replace(/\s+/g, ' ').trim())
      .find((one) => one !== '')
      ?.slice(0, 40)
    const slot = element.getAttribute('data-slot')
    return `${element.tagName.toLowerCase()}${slot ? `[${slot}]` : ''} "${words ?? ''}"`
  }
  const shown = (element) =>
    !element.closest('.sr-only') &&
    element.checkVisibility({ checkVisibilityCSS: true }) &&
    element.getBoundingClientRect().width > 1 &&
    element.getBoundingClientRect().height > 1

  // Each control a finger can tap, once: a control inside another taps the outer one. Not the
  // breadcrumb's page you're on, which is a link that can't be tapped (`aria-disabled`).
  const controls = [...root.querySelectorAll(CONTROLS)].filter(
    (element) =>
      shown(element) &&
      !element.matches('[role="link"][aria-disabled="true"]') &&
      !(element.parentElement?.closest(CONTROLS) && shown(element.parentElement.closest(CONTROLS))),
  )

  // The parts fixed or stuck at the bottom of the screen: the Menu, or a page's own bar.
  const bottomParts = () => {
    const parts = []
    for (const element of document.body.querySelectorAll('*')) {
      if (parts.some((part) => part.contains(element))) continue
      const style = getComputedStyle(element)
      if (style.position !== 'fixed' && style.position !== 'sticky') continue
      const rect = element.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1 || !element.checkVisibility()) continue
      if (rect.bottom < window.innerHeight - 2 || rect.top < window.innerHeight / 2) continue
      parts.push(element)
    }
    return parts
  }
  const overlap = (one, other) =>
    Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > 1 &&
    Math.min(one.right, other.right) - Math.max(one.left, other.left) > 1

  // 1. What scrolls sideways, or runs past the screen's edge (outside a part that scrolls or
  // clips on purpose, like a table).
  const clipped = (element) => {
    for (let up = element.parentElement; up && up !== root; up = up.parentElement) {
      if (getComputedStyle(up).overflowX !== 'visible') return true
    }
    return false
  }
  const past = []
  for (const element of root.querySelectorAll('*')) {
    const rect = element.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) continue
    if (rect.right <= width + 1 && rect.left >= -1) continue
    if (!shown(element) || clipped(element)) continue
    past.push(nameOf(element))
  }
  const box = within ? root : doc
  const sideways = box.scrollWidth > box.clientWidth + 1

  // 2. At the end of the page, is a control under the bar or the Menu?
  const startY = window.scrollY
  window.scrollTo({ top: doc.scrollHeight, behavior: 'instant' })
  const parts = within ? [] : bottomParts()
  const covered = []
  for (const element of controls) {
    if (parts.some((part) => part.contains(element))) continue
    const rect = element.getBoundingClientRect()
    if (rect.bottom <= 0 || rect.top >= window.innerHeight) continue
    if (parts.some((part) => overlap(rect, part.getBoundingClientRect()))) {
      covered.push(nameOf(element))
    }
  }

  // 3. What a finger can hit through each control's middle, across and down, with its label. It
  // looks up to FAR px each way, so 120px is "120 or more". The browser finds what is under a
  // point to about 1px, so an edge found within SNAP px of the box's own edge is that edge: a
  // plain 44px button measures 44px. A larger hit area (like a checkbox's) is measured to 1px.
  const STEP = 1
  const FAR = 60
  const SNAP = 1.25
  const extent = (hits, x, y, dx, dy) => {
    let last = 0
    for (let step = STEP; step <= FAR; step += STEP) {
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
  const hitArea = (element, from) => {
    const labels = [...(element.labels ?? [])]
    const hits = (node) =>
      node !== null && (element.contains(node) || labels.some((label) => label.contains(node)))
    const rect = from.getBoundingClientRect()
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    if (!hits(document.elementFromPoint(x, y))) return null
    const side = (found, edge) => (Math.abs(found - edge) <= SNAP ? edge : found)
    return {
      width:
        side(extent(hits, x, y, -1, 0), x - rect.left) +
        side(extent(hits, x, y, 1, 0), rect.right - x),
      height:
        side(extent(hits, x, y, 0, -1), y - rect.top) +
        side(extent(hits, x, y, 0, 1), rect.bottom - y),
    }
  }
  const sizeOf = (one) =>
    `${one.width >= FAR * 2 ? `${(FAR * 2).toString()}+` : one.width.toFixed(1)} by ${one.height >= FAR * 2 ? `${(FAR * 2).toString()}+` : one.height.toFixed(1)}px`
  // A link inside running text, like "See the report for more.": WCAG's target size rules let it
  // keep the text's height (their inline exception), so it isn't measured, only listed. It is a
  // link laid out as text, not as an item of a flex or grid row, with words beside it in its
  // block. A link alone on its line, or among a few words in a flex row, is measured.
  const inRunningText = (element) => {
    if (element.tagName !== 'A') return false
    for (let child = element, up = element.parentElement; up; child = up, up = up.parentElement) {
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

  const small = []
  const byLabel = []
  const unreachable = []
  const onFocus = []
  const inText = []
  let measured = 0
  let smallest = null
  for (const element of controls) {
    if (inRunningText(element)) {
      inText.push(nameOf(element))
      continue
    }
    element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
    // Off the screen even then, like "Skip to the page": it shows only for the keyboard.
    const rect = element.getBoundingClientRect()
    if (
      rect.bottom <= 0 ||
      rect.top >= window.innerHeight ||
      rect.right <= 0 ||
      rect.left >= window.innerWidth
    ) {
      onFocus.push(nameOf(element))
      continue
    }
    const area = hitArea(element, element)
    if (!area) {
      unreachable.push(nameOf(element))
      continue
    }
    measured += 1
    const fits = (one) => one.width >= tap - near && one.height >= tap - near
    if (!smallest || Math.min(area.width, area.height) < smallest.least) {
      smallest = {
        least: Math.min(area.width, area.height),
        size: sizeOf(area),
        name: nameOf(element),
      }
    }
    if (fits(area)) continue
    const label = [...(element.labels ?? [])]
      .map((one) => hitArea(element, one))
      .find((one) => one && fits(one))
    if (label) byLabel.push(`${nameOf(element)} ${sizeOf(area)}, its label ${sizeOf(label)}`)
    else small.push(`${nameOf(element)} ${sizeOf(area)}`)
  }
  window.scrollTo({ top: startY, behavior: 'instant' })

  return {
    controls: controls.length,
    measured,
    smallest,
    small,
    byLabel,
    unreachable,
    onFocus,
    inText,
    sideways,
    past,
    covered,
    parts: parts.map((part) => part.getAttribute('data-slot') ?? part.tagName.toLowerCase()),
    pageHeight: doc.scrollHeight,
  }
}

/** Which of the phone's parts show now, by name. */
function phoneParts(parts) {
  const shows = (element) =>
    element.checkVisibility({ checkVisibilityCSS: true }) &&
    element.getBoundingClientRect().height > 0
  return parts
    .filter(({ selector, text }) =>
      [...document.querySelectorAll(selector)].some(
        (element) => shows(element) && (text === undefined || element.textContent?.trim() === text),
      ),
    )
    .map(({ name }) => name)
}

/** Checks one measure, and prints it. */
function report(at, found) {
  check(!found.sideways, `${at}: nothing scrolls sideways`)
  check(
    found.past.length === 0,
    `${at}: nothing runs past the screen's edge${found.past.length > 0 ? `: ${found.past.slice(0, 4).join('; ')}` : ''}`,
  )
  check(
    found.small.length === 0,
    `${at}: all ${found.measured.toString()} controls you tap are at least ${TAP.toString()} by ${TAP.toString()}px${found.small.length > 0 ? `, but ${found.small.join('; ')}` : ''}`,
  )
  if (found.smallest) note(`the smallest: ${found.smallest.name}, ${found.smallest.size}`)
  for (const line of found.byLabel) note(`by its label: ${line}`)
  for (const line of found.onFocus) note(`shows only for the keyboard: ${line}`)
  for (const line of found.inText) {
    note(`not measured, a link inside running text (WCAG lets it keep the text's height): ${line}`)
  }
  check(
    found.unreachable.length === 0,
    `${at}: the middle of every control can be tapped${found.unreachable.length > 0 ? `, but not ${found.unreachable.join('; ')}` : ''}`,
  )
}

/**
 * Tabs through the page, and finds each control the keyboard lands on under a part fixed at the
 * bottom. Returns how many it landed on, and those under it.
 */
async function tabThrough(page) {
  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
  const seen = new Set()
  const under = []
  let stops = 0
  for (let press = 0; press < MOST_TABS; press += 1) {
    await page.keyboard.press('Tab')
    const where = await page.evaluate(() => {
      const element = document.activeElement
      if (!element || element === document.body) return null
      const id =
        element.id ||
        `${element.tagName}:${[...document.querySelectorAll('*')].indexOf(element).toString()}`
      const rect = element.getBoundingClientRect()
      const parts = [...document.body.querySelectorAll('*')].filter((one) => {
        const style = getComputedStyle(one)
        if (style.position !== 'fixed' && style.position !== 'sticky') return false
        const box = one.getBoundingClientRect()
        return (
          box.height > 0 &&
          box.bottom >= window.innerHeight - 2 &&
          box.top >= window.innerHeight / 2 &&
          one.checkVisibility()
        )
      })
      const hidden = parts.some((part) => {
        if (part.contains(element)) return false
        const box = part.getBoundingClientRect()
        return (
          Math.min(rect.bottom, box.bottom) - Math.max(rect.top, box.top) > 1 &&
          Math.min(rect.right, box.right) - Math.max(rect.left, box.left) > 1
        )
      })
      const words = (element.getAttribute('aria-label') ?? element.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 40)
      return { id, hidden, name: `${element.tagName.toLowerCase()} "${words}"` }
    })
    if (!where) continue
    if (seen.has(where.id)) break
    seen.add(where.id)
    stops += 1
    if (where.hidden) under.push(where.name)
  }
  return { stops, under }
}

/** Holds Today's answer back until the returned function is called. */
async function holdToday(page) {
  let release = () => undefined
  const held = new Promise((resolve) => {
    release = resolve
  })
  // The last route added is asked first.
  await page.route('**/api/v1/companies/assistant/today', async (route) => {
    await held
    await answer(route)
  })
  return release
}

/** Where Needs you today and the quick actions sit, and how tall the card is. */
async function homeLayout(page) {
  const card = await page.getByRole('region', { name: 'Needs you today' }).boundingBox()
  const actions = await page.getByRole('region', { name: 'Quick actions' }).boundingBox()
  return { top: card?.y ?? 0, height: card?.height ?? 0, actions: actions?.y ?? 0 }
}

/** Someone who can't open Today: Companies and the Lead Finder's Results, no Assistant tick. */
const NO_TODAY = {
  ...ME,
  user: {
    ...ME.user,
    role: 'staff',
    apps: ['lead_finder', 'companies'],
    features: ['lead_finder.results', 'companies.companies'],
  },
}

/**
 * Someone who sees Reporting alone (PLAN-V35 T1-5): a project that isn't among the phone's quick
 * actions. They get the card at every width, a phone's too.
 */
const REPORTING_ONLY = {
  ...ME,
  user: { ...ME.user, role: 'staff', apps: ['dashboards'], features: ['dashboards.bd'] },
}

/** What a made-up project, "sample", adds to Today for them: two to do, two that wait. */
const ITEMS = {
  items: [
    day.item({ due_at: '2026-11-18T21:30:00Z', button: 'Fix it' }),
    day.item({
      id: 'sample:report',
      kind: 'weekly_report',
      title: 'Send the weekly report',
      line: 'For the week to Fri 13 Nov',
      link: '/sample/report',
    }),
    day.waitingItem(),
    day.waitingItem({
      id: 'sample:statement',
      title: 'Card statement to code',
      count: null,
      link: '/sample/statement',
    }),
  ],
}

/** The most the server sends: 5 to do and 5 that wait. Every one shows (PLAN-V35 T1-5). */
const TEN_ITEMS = {
  items: [
    ...ITEMS.items.slice(0, 2),
    ...['Finish the handover', 'Check the quote', 'Add the site photos'].map((title, index) =>
      day.item({
        id: `sample:todo-${index.toString()}`,
        title,
        line: null,
        link: `/sample/todo-${index.toString()}`,
      }),
    ),
    ...ITEMS.items.slice(2),
    ...['Old variations', 'Jobs with no manager', 'Timesheets to sign'].map((title, index) =>
      day.waitingItem({
        id: `sample:wait-${index.toString()}`,
        title,
        count: index + 2,
        link: `/sample/wait-${index.toString()}`,
      }),
    ),
  ],
}

/** Every titled card of Home, by its title: where it is and how tall. */
function homeParts(page) {
  return page.evaluate(() =>
    Object.fromEntries(
      [
        ...document.querySelectorAll(
          '[role=region][aria-labelledby], [data-slot=card][aria-labelledby]',
        ),
      ].map((part) => {
        const rect = part.getBoundingClientRect()
        const title = document.getElementById(part.getAttribute('aria-labelledby') ?? '')
        return [
          title?.textContent?.trim() ?? '',
          { top: rect.top + window.scrollY, height: rect.height },
        ]
      }),
    ),
  )
}

/**
 * Where the meeting's week is in each phase Home's Strategy meeting card has words for, on the
 * tests' day (Thursday 19 Nov, 9 am in Melbourne): what each changes in the answer above.
 */
const NOW_PHASES = [
  [
    'the day before',
    {
      phase: 'day_before',
      meeting_on: '2026-11-20',
      meeting_at: '2026-11-19T22:00:00Z',
      to_check: 2,
    },
  ],
  [
    'the day before, with none of mine',
    { phase: 'day_before', meeting_on: '2026-11-20', meeting_at: '2026-11-19T22:00:00Z', mine: 0 },
  ],
  ['on the day', { phase: 'day', meeting_on: '2026-11-19', meeting_at: '2026-11-18T23:00:00Z' }],
  ['after, until the minutes are sent', { phase: 'after', minutes_to_send: true }],
  ['the rest of the week', {}],
]

/**
 * Home's Strategy meeting card: how tall it is, the room its lines take under its title, and how
 * many lines the row's sentence takes (1 while it loads).
 */
function strategyCard(page) {
  return page.evaluate(() => {
    const card = document.querySelector('[data-slot=card][aria-labelledby="home-strategy-meeting"]')
    const head = card?.firstElementChild
    const last = card?.lastElementChild
    if (!card || !head || !last) return null
    const sentence = card.querySelector('[data-slot="now-line"] .font-semibold')
    const lineHeight = sentence ? Number.parseFloat(getComputedStyle(sentence).lineHeight) : 0
    return {
      height: card.getBoundingClientRect().height,
      lines: last.getBoundingClientRect().bottom - head.getBoundingClientRect().bottom,
      sentenceLines:
        sentence && lineHeight > 0
          ? Math.round(sentence.getBoundingClientRect().height / lineHeight)
          : 1,
    }
  })
}

/**
 * Home at `width`, in each phase: where the meeting's week is comes only when let go, and the
 * Strategy meeting's card is measured with its skeleton and with its lines.
 */
async function strategyCardHolds(browser, width) {
  for (const [phase, changes] of NOW_PHASES) {
    const at = `Home at ${width.toString()}px, the Strategy meeting's card ${phase}`
    const page = await newPage(browser, { width, height: WIDE_HEIGHT }, false)
    let release = () => undefined
    const held = new Promise((resolve) => {
      release = resolve
    })
    // The last route added is asked first.
    await page.route('**/api/v1/strategy-meeting/now', async (route) => {
      await held
      const now = { ...ANSWERS['GET /strategy-meeting/now'], ...changes }
      await route.fulfill({ status: 200, json: now })
    })
    await open(page, PAGES[0], false)
    await page.locator('[aria-labelledby="home-strategy-meeting"] [role=status]').waitFor()
    const before = { parts: await homeParts(page), card: await strategyCard(page) }
    release()
    await page.locator('[data-slot="now-line"]').waitFor()
    await page.waitForTimeout(SETTLE_MS)
    const after = { parts: await homeParts(page), card: await strategyCard(page) }
    const sentence = (await page.locator('[data-slot="now-line"]').innerText()).replace(/\s+/g, ' ')
    const was = before.card
    const is = after.card
    check(
      was !== null && is !== null && Math.abs(is.height - was.height) <= 1,
      `${at}: one size while it loads and with its lines (${was?.height.toFixed(1) ?? '?'}px tall, then ${is?.height.toFixed(1) ?? '?'}px: "${sentence}")`,
    )
    if (is !== null && is.sentenceLines > 1) {
      // The room is two lines. A sentence that wraps takes more: no card moves while a taller
      // card beside it sets the row's height (the check above), but it would if none did.
      note(
        `${at}: the sentence takes ${is.sentenceLines.toString()} lines here, so the lines are ${(is.lines - (was?.lines ?? 0)).toFixed(1)}px past their room`,
      )
    } else {
      check(
        was !== null && is !== null && Math.abs(is.lines - was.lines) <= 1,
        `${at}: its lines fill their skeleton's room (${was?.lines.toFixed(1) ?? '?'}px, then ${is?.lines.toFixed(1) ?? '?'}px)`,
      )
    }
    const moved = Object.entries(before.parts)
      .filter(([title, box]) => {
        const now = after.parts[title]
        return !now || Math.abs(now.top - box.top) > 1 || Math.abs(now.height - box.height) > 1
      })
      .map(([title]) => title)
    check(
      moved.length === 0,
      `${at}: no card on Home moves when it comes${moved.length > 0 ? `, but ${moved.join(', ')}` : ''}`,
    )
    await page.context().close()
  }
}

/** Where "To be developed" starts, under a laptop's cards, or null on a phone. */
/**
 * The Strategy meeting's row in "Your work" says where its week is, as Home's card does: this
 * check's week has 2 of my actions due, so "**2 actions** are yours this week", in one line.
 */
async function strategyRowSays(page, at) {
  const row = page
    .getByRole('region', { name: 'Your work' })
    .getByRole('link', { name: 'Strategy meeting' })
  const line = row.locator('[data-slot="status-line"]')
  const words = await line
    .textContent({ timeout: 10_000 })
    .then((text) => text?.trim() ?? null)
    .catch(() => null)
  const expected = '2 actions are yours this week'
  check(
    words === expected,
    `${at}: the Strategy meeting's row says "${words ?? 'nothing'}" (expected "${expected}")`,
  )
  if (words === null) return
  const bold = await line.locator('strong').textContent()
  const box = await line.boundingBox()
  const height = box?.height ?? 0
  check(
    bold === '2 actions' && height > 0 && height <= 21,
    `${at}: its count is bold ("${bold ?? ''}") and the line is one line (${height.toFixed(1)}px tall)`,
  )
}

function plannedTop(page) {
  return page.evaluate(() => {
    const title = [...document.querySelectorAll('h2')].find(
      (one) => one.textContent?.trim() === 'To be developed',
    )
    return title ? title.getBoundingClientRect().top + window.scrollY : null
  })
}

/**
 * Home for someone who can't open Today (PLAN-V35 T1-4): their items come late, after the other
 * cards, and none of those moves. Every item shows, with no count of "more" (T1-5). `who`: the
 * person, the name of a card of theirs on a laptop, and a word for the report.
 */
async function openHomeItems(browser, viewport, phone, who = {}) {
  const { me = NO_TODAY, firstCard = 'Lead Finder', items = ITEMS, label = '' } = who
  const at = `Home without Today${label} ${phone ? 'on a phone' : `at ${viewport.width.toString()}px`}`
  const count = items.items.length
  const page = await newPage(browser, viewport, phone)
  let release = () => undefined
  const held = new Promise((resolve) => {
    release = resolve
  })
  let askedToday = 0
  // The last routes added are asked first.
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, json: me }))
  await page.route('**/api/v1/companies/assistant/today*', async (route) => {
    askedToday += 1
    await answer(route)
  })
  await page.route('**/api/v1/today/items', async (route) => {
    await held
    await route.fulfill({ status: 200, json: items })
  })
  await page.goto(base)
  await page.getByRole('heading', { level: 1 }).waitFor({ timeout: 60_000 })
  await page
    .getByRole('region', { name: phone ? 'Your work' : firstCard })
    .getByRole('link')
    .first()
    .waitFor()
  await splashGone(page)
  await page.waitForTimeout(SETTLE_MS)
  const before = await homeParts(page)
  const plannedBefore = await plannedTop(page)
  check(
    !('Needs you today' in before) && (await page.getByText('Needs you today').count()) === 0,
    `${at}: no "Needs you today", and no box for it, before the items come`,
  )
  release()
  const card = page.getByRole('region', { name: 'Needs you today' })
  await card.waitFor()
  await page.waitForTimeout(SETTLE_MS)
  const after = await homeParts(page)
  const plannedAfter = await plannedTop(page)
  if (plannedBefore !== null && plannedAfter !== null) {
    // Under the cards, not one of them: it moves when the card starts a new row of the grid, as
    // it does for the Assistant's late card.
    note(
      `${at}: "To be developed", under the cards, moved ${Math.round(plannedAfter - plannedBefore).toString()}px`,
    )
  }
  const moved = Object.entries(before).filter(
    ([title, was]) =>
      Math.abs((after[title]?.top ?? -1) - was.top) > 1 ||
      Math.abs((after[title]?.height ?? -1) - was.height) > 1,
  )
  check(
    moved.length === 0,
    `${at}: none of the ${Object.keys(before).length.toString()} other cards moves when it comes${moved.length > 0 ? `, but ${moved.map(([title]) => title).join(', ')}` : ''}`,
  )
  check('Needs you today' in after, `${at}: "Needs you today" shows once the items come`)
  const below = Object.entries(after).filter(
    ([title, part]) =>
      title !== 'Needs you today' && part.top > (after['Needs you today']?.top ?? 0) + 1,
  )
  check(
    below.length === 0,
    `${at}: it comes after the other cards${below.length > 0 ? `, but before ${below.map(([title]) => title).join(', ')}` : ''}`,
  )
  check(askedToday === 0, `${at}: Today is never asked (${askedToday.toString()} requests)`)
  if (phone) {
    report(at, await page.evaluate(measure, { within: null, tap: TAP, near: NEAR }))
    await card.scrollIntoViewIfNeeded()
    await shot(page, `${at} card`)
    await backCloses(
      page,
      at,
      'Needs you today',
      () => page.getByRole('button', { name: /needs? you today$/ }).click(),
      '/',
    )
    // The sheet again: every item is in it, each with one button, and nothing says "more".
    await page.getByRole('button', { name: /needs? you today$/ }).click()
    const sheet = page.getByRole('dialog', { name: 'Needs you today' })
    await sheet.waitFor()
    await page.waitForTimeout(SETTLE_MS)
    const rows = await sheet.getByRole('listitem').count()
    const links = await sheet.getByRole('listitem').getByRole('link').count()
    check(
      rows === count && links === count,
      `${at}: the sheet lists all ${count.toString()} items, each with one button (${rows.toString()} rows, ${links.toString()} buttons)`,
    )
    check(
      !/\bmore\b/.test((await sheet.textContent()) ?? ''),
      `${at}: the sheet has no "more" line`,
    )
    // The last one can be reached: the sheet scrolls when they don't all fit.
    const last = sheet.getByRole('listitem').last().getByRole('link')
    await last.scrollIntoViewIfNeeded()
    const lastBox = await last.boundingBox()
    const sheetBox = await page.locator('[data-slot="bottom-sheet"]').boundingBox()
    check(
      lastBox !== null &&
        sheetBox !== null &&
        lastBox.y >= sheetBox.y &&
        lastBox.y + lastBox.height <= Math.min(sheetBox.y + sheetBox.height, viewport.height) + 1,
      `${at}: the last item's button can be reached in the sheet`,
    )
    if (count > 4) await shot(page, `${at} sheet end`)
  } else {
    const rows = await card.getByRole('listitem').count()
    const links = await card.getByRole('listitem').getByRole('link').count()
    check(
      rows === count && links === count,
      `${at}: all ${count.toString()} items are rows, each a link (${rows.toString()} rows, ${links.toString()} links)`,
    )
    check(!/\bmore\b/.test((await card.textContent()) ?? ''), `${at}: the card has no "more" line`)
    await shot(page, at, true)
  }
  await page.context().close()
}

/** Opens a sheet, measures inside it, then Back: it closes, and the page stays. */
async function backCloses(page, at, name, openIt, path) {
  await openIt()
  const sheet = page.getByRole('dialog', { name })
  await sheet.waitFor()
  await page.waitForTimeout(SETTLE_MS)
  const inside = await page.evaluate(measure, {
    within: '[data-slot="bottom-sheet"]',
    tap: TAP,
    near: NEAR,
  })
  report(`${at}, "${name}" open`, inside)
  await shot(page, `${at} ${name}`)
  await page.goBack()
  await sheet.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => undefined)
  const closed = !(await sheet.isVisible())
  const stays = new URL(page.url()).pathname === path
  check(
    closed && stays,
    `${at}: Back closes "${name}", and the page stays (${new URL(page.url()).pathname})`,
  )
  await page.waitForTimeout(SETTLE_MS)
}

const browser = await chromium.launch()
try {
  // 1. On a phone.
  for (const where of PAGES) {
    const at = `${where.name} on a phone`
    const page = await newPage(browser, PHONE, true)
    const release = where.bar === null ? await holdToday(page) : null
    await open(page, where, true)
    if (release) {
      // Nothing moves when the big number comes.
      const before = await homeLayout(page)
      release()
      await page.getByRole('button', { name: /needs? you today$/ }).waitFor()
      await page.waitForTimeout(SETTLE_MS)
      const after = await homeLayout(page)
      const moved = Math.max(
        Math.abs(after.top - before.top),
        Math.abs(after.height - before.height),
        Math.abs(after.actions - before.actions),
      )
      check(
        moved <= 1,
        `${at}: nothing moves when the big number comes (the card ${before.height.toFixed(1)}px tall while it loads, ${after.height.toFixed(1)}px with it; the quick actions ${before.actions.toFixed(1)}px down, then ${after.actions.toFixed(1)}px)`,
      )
    }
    const shows = await page.evaluate(phoneParts, PHONE_PARTS)
    if (where.bar === null) {
      for (const { name } of PHONE_PARTS.slice(0, HOME_PARTS)) {
        check(shows.includes(name), `${at}: ${name} shows`)
      }
      await strategyRowSays(page, at)
    } else {
      const bar = await page.locator(`[data-slot="${where.bar}"]`).isVisible()
      check(bar, `${at}: its own bar shows (${where.bar})`)
      check(
        !shows.includes('the Menu at the bottom'),
        `${at}: the Menu at the bottom hides under the page's bar`,
      )
    }
    const found = await page.evaluate(measure, { within: null, tap: TAP, near: NEAR })
    note(
      `${at}: ${found.pageHeight.toString()}px tall, ${found.controls.toString()} controls, at the bottom: ${found.parts.join(', ') || 'nothing'}`,
    )
    report(at, found)
    // The top bar's sign, where the page has one (PLAN-V36 T5-3): 44px wide with no number too.
    const sign = page.getByRole('button', { name: 'Running', exact: true })
    if (await sign.isVisible()) {
      const box = await sign.boundingBox()
      const size = box ? `${box.width.toFixed(1)} by ${box.height.toFixed(1)}px` : 'not measured'
      check(
        box !== null && box.width >= TAP && box.height >= TAP,
        `${at}: the "Running" sign is at least ${TAP.toString()} by ${TAP.toString()}px (${size})`,
      )
    } else {
      note(`${at}: no "Running" sign on this page`)
    }
    check(
      found.covered.length === 0,
      `${at}: at the end of the page, nothing at the bottom covers a control${found.covered.length > 0 ? `, but it covers ${found.covered.join('; ')}` : ''}`,
    )
    const tabs = await tabThrough(page)
    check(
      tabs.under.length === 0,
      `${at}: none of the ${tabs.stops.toString()} controls the keyboard lands on is under the bottom${tabs.under.length > 0 ? `, but ${tabs.under.join('; ')}` : ''}`,
    )
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      window.scrollTo({ top: 0, behavior: 'instant' })
    })
    await phoneShots(page, `phone ${where.name}`)

    // Back closes a sheet.
    if (where.name === 'Home') {
      await backCloses(
        page,
        at,
        'Needs you today',
        () => page.getByRole('button', { name: /needs? you today$/ }).click(),
        where.path,
      )
      await backCloses(
        page,
        at,
        'Find a company',
        () => page.getByRole('button', { name: 'Find a company' }).click(),
        where.path,
      )
      await backCloses(
        page,
        at,
        'Menu',
        () => page.locator('[data-slot="bottom-menu"] button').click(),
        where.path,
      )
    } else if (where.name === 'the company page') {
      await backCloses(
        page,
        at,
        'Menu',
        () => page.locator('[data-menu-button]').click(),
        where.path,
      )
    }
    await page.context().close()

    if (SHOTS) {
      const dark = await newPage(browser, PHONE, true, true)
      await open(dark, where, true)
      await phoneShots(dark, `phone ${where.name} dark`)
      await dark.context().close()
    }
  }

  // 2. Wider, with a mouse: no phone part.
  for (const width of WIDER) {
    for (const where of PAGES) {
      const page = await newPage(browser, { width, height: WIDE_HEIGHT }, false)
      await open(page, where, false)
      const shows = await page.evaluate(phoneParts, PHONE_PARTS)
      check(
        shows.length === 0,
        `${where.name} at ${width.toString()}px: no phone part shows${shows.length > 0 ? `, but ${shows.join(', ')}` : ''}`,
      )
      if (where.name === 'Home') await shot(page, `home ${width.toString()}`, true)
      await page.context().close()
    }
  }

  // 3. Home for someone who can't open Today: their projects' items (PLAN-V35 T1-4).
  await openHomeItems(browser, PHONE, true)
  await openHomeItems(browser, { width: 1440, height: WIDE_HEIGHT }, false)
  // The same answer at every width for someone who sees Reporting alone (T1-5).
  const reportingOnly = { me: REPORTING_ONLY, firstCard: 'Reporting', label: ', Reporting only,' }
  await openHomeItems(browser, PHONE, true, reportingOnly)
  for (const width of [1280, 1440]) {
    await openHomeItems(browser, { width, height: WIDE_HEIGHT }, false, reportingOnly)
  }
  // The most the server sends, 10 items: every one shows, and the phone's sheet scrolls.
  const ten = { items: TEN_ITEMS, label: ', 10 items,' }
  await openHomeItems(browser, PHONE, true, ten)
  await openHomeItems(browser, { width: 1440, height: WIDE_HEIGHT }, false, ten)

  // 4. Home's Strategy meeting card: one size before and after its lines come (T1-6's review).
  for (const width of WIDER) {
    await strategyCardHolds(browser, width)
  }
} finally {
  await browser.close()
  await server.close()
}

if (failures.length > 0) {
  console.log(`\n${failures.length.toString()} check(s) failed.`)
  process.exitCode = 1
} else {
  console.log('\nAll checks passed.')
}
