/**
 * PLAN-V37 Part 3's browser check: Admin without scrolling.
 *
 *   node scripts/admin-tabs.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/admin-tabs.js   # and a screenshot of each width there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here, as
 * a made-up Platform admin), opens Admin in Chromium, and checks:
 *
 * 1. Admin's tabs (T3-1, choice 17) at 1024, 1280, 1366 and 1440 px wide: every tab is in view,
 *    the row never scrolls sideways (it wraps onto a second line where it doesn't fit), the open
 *    tab is the one marked, and the purpose line follows the tabs. It prints what the tabs need
 *    and the room the row has, and how many lines they take;
 * 2. at 1280 px, each tab's link opens its own address, and the underline follows it;
 * 3. on a phone (390 by 844, a finger): no tab row, one "Admin section" list instead, picked by
 *    keyboard alone, which opens that tab's address; nothing scrolls sideways.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. Nothing is sent
 * anywhere: an API call it doesn't know gets a 404 here, and the dev server's own `/api` proxy
 * points at a closed port while it runs. Made-up names only.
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
const WIDTHS = [1024, 1280, 1366, 1440]
const PHONE = { width: 390, height: 844 }

// Any call that slips past the routes here fails at once, and never reaches a backend.
process.env.API_PROXY_TARGET = 'http://127.0.0.1:9'

const failures = []
function check(ok, words) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${words}`)
  if (!ok) failures.push(words)
}

const server = await createServer({
  root: ROOT,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 5311, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5311/'
const { ALL_FEATURES } = await server.ssrLoadModule('/src/auth/can.ts')
const { ADMIN_TABS } = await server.ssrLoadModule('/src/shell/nav.ts')

const ME = {
  auth_required: true,
  user: {
    id: '11111111-2222-3333-4444-555555555555',
    email: 'jo.sample@contourinteriors.com.au',
    username: 'jo.sample',
    name: 'Jo Sample',
    position: null,
    role: 'platform_admin',
    apps: ['lead_finder', 'companies', 'dashboards'],
    features: ALL_FEATURES,
  },
  session: null,
}

/** A made-up setting in each group, Runs with many (a long group), and a few set on the server. */
function field(key, label, changes = {}) {
  return {
    key,
    label,
    description: `${label} for the check. A second sentence shows with the details.`,
    type: 'int',
    value: 5,
    default: 5,
    min: 0,
    max: 100,
    choices: null,
    editable: true,
    overridden: false,
    nullable: false,
    ...changes,
  }
}
const GROUP_KEYS = {
  money: 'run_cap_usd',
  claude: 'claude_people_concurrency',
  ai_helpers: 'ai_weekly_report_cap_usd',
  why: 'why_now_enabled',
  prep: 'prep_max_searches',
  research: 'research_reuse_days',
  sources: 'source_pages_per_day',
  notes: 'today_quiet_days',
  deals: 'deal_review_reuse_days',
  dashboards: 'bd_target_calls',
  calendar: 'calendar_travel_minutes',
  ops: 'ops_won_deal_days',
  finance: 'claims_days_to_repay_target',
  ai_tasks: 'max_tokens_deal_review',
}
const RUNS_KEYS = [
  'run_max_companies',
  'target_companies_default',
  'discovery_max_sweeps',
  'company_max_searches',
  'searches_per_request',
  'fetches_per_request',
  'slice_max_searches',
  'run_company_concurrency',
  'run_discover_concurrency',
  'max_concurrent_runs',
  'memory_fresh_days',
  'match_fuzzy_min',
  'match_profile_min',
  'hubspot_quiet_months',
  'lead_finder_goal_good_leads',
]
const SETTINGS = {
  daily_left_usd: '120.00',
  fields: [
    ...Object.entries(GROUP_KEYS).map(([group, key]) => field(key, `Sample ${group} setting`)),
    ...RUNS_KEYS.map((key, index) => field(key, `Sample runs setting ${String(index + 1)}`)),
    ...['Sample server value one', 'Sample server value two'].map((label, index) =>
      field(`server_only_${String(index)}`, label, { editable: false }),
    ),
  ],
}

function answer(route) {
  const url = new URL(route.request().url())
  const path = url.pathname.replace(/^\/api\/v1/, '')
  const json = (body, status = 200) => route.fulfill({ status, json: body })
  if (path === '/auth/me') return json(ME)
  if (path === '/settings') return json(SETTINGS)
  if (path === '/ai/tasks') return json({ days: 30, tasks: [] })
  if (path === '/companies/assistant/learned') return json({ items: [], total: 0 })
  return json(
    { title: 'Not found', status: 404, detail: 'Not in this check.', code: null, request_id: 'A3' },
    404,
  )
}

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

/** The tab row: what its tabs need, the room it has, its lines, and each tab against the screen. */
function tabRow(page) {
  return page.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="Admin sections"]')
    if (!nav || nav.getBoundingClientRect().width === 0) return null
    const links = [...nav.querySelectorAll('a')]
    const style = getComputedStyle(nav)
    const gap = Number.parseFloat(style.columnGap) || 0
    const widths = links.map((link) => link.getBoundingClientRect().width)
    const room =
      nav.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
    const view = document.documentElement.clientWidth
    const rows = new Set(links.map((link) => Math.round(link.getBoundingClientRect().top))).size
    const outside = links
      .filter((link) => {
        const rect = link.getBoundingClientRect()
        const box = nav.getBoundingClientRect()
        return rect.left < box.left - 1 || rect.right > box.right + 1 || rect.right > view + 1
      })
      .map((link) => (link.textContent ?? '').trim())
    const current = nav.querySelector('[aria-current=page]')
    const purpose = document.querySelector('[data-slot=admin-purpose]')
    return {
      needed: Math.round(widths.reduce((sum, width) => sum + width, 0) + gap * (links.length - 1)),
      room: Math.round(room),
      rows,
      scrolls: nav.scrollWidth > nav.clientWidth + 1,
      outside,
      count: links.length,
      current: (current?.textContent ?? '').trim(),
      underline: current?.querySelector('[data-slot=tab-indicator]') !== null,
      purposeAfter:
        purpose !== null &&
        (nav.compareDocumentPosition(purpose) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      top: Math.round(nav.getBoundingClientRect().bottom),
    }
  })
}

function sideways(page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  )
}

async function waitForAdmin(page) {
  await page.getByRole('heading', { level: 1, name: 'Admin' }).waitFor({ timeout: 30_000 })
  await page.waitForTimeout(500)
}

/** What the focus is on: its role or tag, and its name. */
function focused(page) {
  return page.evaluate(() => {
    const element = document.activeElement
    if (!element || element === document.body) return { role: 'none', name: '' }
    const labelled = element.getAttribute('aria-labelledby')
    const label =
      element.getAttribute('aria-label') ??
      (labelled
        ? labelled
            .split(' ')
            .map((id) => document.getElementById(id)?.textContent ?? '')
            .join(' ')
        : null) ??
      element.textContent ??
      ''
    return {
      role: element.getAttribute('role') ?? element.tagName.toLowerCase(),
      name: label.trim().replace(/\s+/g, ' '),
    }
  })
}

const browser = await chromium.launch()
try {
  // 1. Every tab in view at each laptop width, with no sideways scroll.
  for (const width of WIDTHS) {
    const page = await browser.newPage({ viewport: { width, height: 800 } })
    await page.route('**/api/v1/**', answer)
    await page.goto(`${base}admin/settings`)
    await waitForAdmin(page)
    const row = await tabRow(page)
    if (!row) {
      check(false, `${String(width)}: the tab row shows`)
      await page.close()
      continue
    }
    console.log(
      `      ${String(width)}px: the tabs need ${String(row.needed)}px, the row has ${String(row.room)}px, ${String(row.rows)} line(s), the content starts at ${String(row.top)}px`,
    )
    check(
      row.count === ADMIN_TABS.length,
      `${String(width)}: all ${String(ADMIN_TABS.length)} tabs (${String(row.count)})`,
    )
    check(!row.scrolls, `${String(width)}: the tab row doesn't scroll sideways`)
    check(
      row.outside.length === 0,
      `${String(width)}: every tab is in view ${row.outside.join(', ')}`,
    )
    check(
      row.current === 'Settings' && row.underline,
      `${String(width)}: Settings is marked, with the underline`,
    )
    check(row.purposeAfter, `${String(width)}: the purpose line follows the tabs`)
    check(!(await sideways(page)), `${String(width)}: the page doesn't scroll sideways`)
    await shot(page, `admin-tabs-${String(width)}`)
    await page.close()
  }

  // 2. Each tab opens its own address, and the underline follows.
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    await page.route('**/api/v1/**', answer)
    await page.goto(`${base}admin/health`)
    await waitForAdmin(page)
    const nav = page.getByRole('navigation', { name: 'Admin sections' })
    const wrong = []
    for (const tab of ADMIN_TABS) {
      await nav.getByRole('link', { name: tab.label, exact: true }).click()
      await page.waitForURL((url) => url.pathname === tab.to)
      // A tab's page comes in its own file: the mark moves once it is there.
      const marked = await page
        .waitForFunction(
          (label) => {
            const current = document.querySelector(
              'nav[aria-label="Admin sections"] [aria-current=page]',
            )
            return (
              (current?.textContent ?? '').trim() === label &&
              current?.querySelector('[data-slot=tab-indicator]') !== null
            )
          },
          tab.label,
          { timeout: 10_000 },
        )
        .then(
          () => true,
          () => false,
        )
      if (!marked) wrong.push(tab.label)
    }
    check(wrong.length === 0, `1280: each tab opens its own address, marked ${wrong.join(', ')}`)
    await page.close()
  }

  // 3. A phone: one "Admin section" list, picked by keyboard alone.
  {
    const context = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true })
    const page = await context.newPage()
    await page.route('**/api/v1/**', answer)
    await page.goto(`${base}admin/health`)
    await waitForAdmin(page)
    check((await tabRow(page)) === null, 'phone: no tab row')
    const list = page.getByRole('combobox', { name: 'Admin section' })
    check((await list.count()) === 1, 'phone: one "Admin section" list')
    if ((await list.count()) === 1) {
      check((await list.textContent())?.includes('Health') === true, 'phone: it shows Health')
      const box = await list.boundingBox()
      check(
        box !== null && box.height >= 44 && box.x >= 0 && box.x + box.width <= PHONE.width,
        `phone: the list is in view and ${String(Math.round(box?.height ?? 0))}px tall`,
      )
      await list.focus()
      await page.keyboard.press('Enter')
      const options = page.getByRole('option')
      await options.first().waitFor()
      check(
        (await options.count()) === ADMIN_TABS.length,
        `phone: the list holds every tab (${String(await options.count())})`,
      )
      await shot(page, 'admin-tabs-phone-open')
      // Down to People, then Enter.
      await page.waitForTimeout(300)
      let onPeople = false
      for (let step = 0; step < ADMIN_TABS.length && !onPeople; step += 1) {
        await page.keyboard.press('ArrowDown')
        await page.waitForTimeout(50)
        onPeople = (await focused(page)).name === 'People'
      }
      await page.keyboard.press('Enter')
      const opened = await page
        .waitForURL((url) => url.pathname === '/admin/people', { timeout: 5000 })
        .then(
          () => true,
          () => false,
        )
      check(onPeople && opened, 'phone: picking People by keyboard opens /admin/people')
    }
    check(!(await sideways(page)), "phone: the page doesn't scroll sideways")
    await shot(page, 'admin-tabs-phone')
    await context.close()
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
