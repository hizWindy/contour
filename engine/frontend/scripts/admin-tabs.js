/**
 * PLAN-V37 Part 3's browser check: Admin without scrolling, and since Al-khair's ask of 10 Dec 2026,
 * without a second line of tabs either: a side list in three groups from 1200px.
 *
 *   node scripts/admin-tabs.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/admin-tabs.js   # and a screenshot of each width there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here, as
 * a made-up Platform admin), opens Admin in Chromium, and checks:
 *
 * 1. Admin's sections at 1280, 1366 and 1440 px wide: a side list on the left, "Admin sections",
 *    with the three groups' headings and all 11 sections in order, each on one line and in view on
 *    the first screen; the open one (Settings) is marked with the tint; the purpose line is beside
 *    it, level with its top, and the section's content under the purpose; nothing scrolls
 *    sideways. At 1024 px: no side list, one "Admin section" list in the landmark instead, and the
 *    purpose line after it. It prints the room each width leaves the section;
 * 2. at 1280 px, each section's link opens its own address, and the tint follows it; the side list
 *    stays in view while a long section (Settings' Runs) scrolls;
 * 3. on a phone (390 by 844, a finger): no side list, one "Admin section" list instead, in the
 *    same landmark, with the three groups, picked by keyboard alone, which opens that section's
 *    address; nothing scrolls sideways;
 * 4. Settings' side list (T3-2, choices 18 and 19, and T3-3's fixes) at 1440 by 900, 1280 by 800
 *    and 1366 by 768: the 16 groups, then "Names the mic learned" and "Set on the server (12)", all
 *    in view on the first screen (the last entry's bottom is inside the window), on the left of
 *    the group, and still in view after the page scrolls down a long group (Runs, with the run
 *    email first); a pick puts the focus on the group's title; a change not saved gives Runs its
 *    dot, and the Save row names Runs while Deals is open; Back returns to the group before; a
 *    refused value opens its group by itself, and Back then returns to the group where Save was
 *    pressed; `?group=calendar` opens Calendar, and the two entries open in the card; on the
 *    phone, one "Settings group" list at the top of the card instead, picked by keyboard.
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
/** From this width the sections are a side list (`NARROW` in admin/index.tsx is 1199px). */
const SIDE_LIST_FROM = 1200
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
const { ADMIN_GROUPS, ADMIN_TABS } = await server.ssrLoadModule('/src/shell/nav.ts')
const { GROUPS } = await server.ssrLoadModule('/src/apps/lead-finder/admin/settings-groups.ts')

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
  strategy_meeting: 'strategy_meeting_quiet_weeks',
  dashboards: 'bd_target_calls',
  calendar: 'calendar_travel_minutes',
  ops: 'ops_won_deal_days',
  finance: 'claims_days_to_repay_target',
  ai_tasks: 'max_tokens_deal_review',
}
const RUNS_KEYS = [
  'lead_finder_notify_emails',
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
/** The values only the server sets, as many as live has (12). */
const SERVER_VALUES = 12
const SETTINGS = {
  daily_left_usd: '120.00',
  fields: [
    ...Object.entries(GROUP_KEYS).map(([group, key]) => field(key, `Sample ${group} setting`)),
    // The run email first (PLAN-V37 T4-2): a list of emails, drawn as chips.
    field('lead_finder_notify_emails', 'Who gets the run email', {
      type: 'emails',
      value: ['jo.sample@contourinteriors.com.au'],
      default: ['jo.sample@contourinteriors.com.au'],
      min: null,
      max: 20,
    }),
    ...RUNS_KEYS.slice(1).map((key, index) =>
      field(key, `Sample runs setting ${String(index + 1)}`),
    ),
    // A setting nobody placed goes under Runs: these make it long, so the page scrolls.
    ...Array.from({ length: 15 }, (_, index) =>
      field(`sample_unplaced_${String(index)}`, `Sample later setting ${String(index + 1)}`),
    ),
    ...Array.from({ length: SERVER_VALUES }, (_, index) =>
      field(
        `server_only_${String(index)}`,
        index === 0 ? 'Sample server value one' : `Sample server value ${String(index + 1)}`,
        { editable: false },
      ),
    ),
  ],
}
/** The server's words for a refused value: the first Runs setting is refused on Save. */
const REFUSED = 'Must be 100 or less.'

function answer(route) {
  const url = new URL(route.request().url())
  const path = url.pathname.replace(/^\/api\/v1/, '')
  const json = (body, status = 200) => route.fulfill({ status, json: body })
  if (path === '/auth/me') return json(ME)
  if (path === '/settings' && route.request().method() === 'PATCH') {
    return json(
      {
        title: "The settings aren't valid",
        status: 422,
        errors: [{ field: 'body.values.run_max_companies', message: REFUSED }],
      },
      422,
    )
  }
  if (path === '/settings') return json(SETTINGS)
  if (path === '/ai/tasks') return json({ days: 30, tasks: [] })
  if (path === '/companies/assistant/learned') return json({ items: [], total: 0 })
  if (path === '/people') return json([])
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

/**
 * The side list: its headings, its links in order, each against the screen, the marked one, and
 * where the purpose line and the section are. Null where the landmark holds no links (the list).
 */
function sideList(page) {
  return page.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="Admin sections"]')
    if (!nav || nav.getBoundingClientRect().width === 0) return null
    const links = [...nav.querySelectorAll('a')]
    // Under 1200px the landmark holds the one list instead: no side list.
    if (links.length === 0) return null
    const box = nav.getBoundingClientRect()
    const view = document.documentElement.clientWidth
    const outside = links
      .filter((link) => {
        const rect = link.getBoundingClientRect()
        return rect.right > view + 1 || rect.bottom > window.innerHeight + 1 || rect.left < 0
      })
      .map((link) => (link.textContent ?? '').trim())
    // One line each: no link is taller than a touch target.
    const wrapped = links
      .filter((link) => link.getBoundingClientRect().height > 44)
      .map((link) => (link.textContent ?? '').trim())
    const current = nav.querySelector('[aria-current=page]')
    const purpose = document.querySelector('[data-slot=admin-purpose]')
    const purposeBox = purpose?.getBoundingClientRect()
    const content = purpose?.nextElementSibling?.getBoundingClientRect()
    return {
      headings: [...nav.querySelectorAll('ul[aria-labelledby]')].map((list) =>
        (
          document.getElementById(list.getAttribute('aria-labelledby') ?? '')?.textContent ?? ''
        ).trim(),
      ),
      labels: links.map((link) => (link.textContent ?? '').trim()),
      outside,
      wrapped,
      count: links.length,
      current: (current?.textContent ?? '').trim(),
      marked: current?.querySelector('[data-slot=admin-section-mark]') !== null,
      purposeBeside:
        purposeBox !== undefined &&
        purposeBox.left >= box.right &&
        Math.abs(purposeBox.top - box.top) <= 8 &&
        (nav.compareDocumentPosition(purpose) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      contentBelow:
        content !== undefined && purposeBox !== undefined && content.top >= purposeBox.bottom,
      room: Math.round(content?.width ?? 0),
      top: Math.round(box.top),
      bottom: Math.round(box.bottom),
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

/** Presses Tab from the top of the page until the focus is on a control whose name starts so. */
async function tabTo(page, name, most = 60) {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
  for (let presses = 0; presses < most; presses += 1) {
    await page.keyboard.press('Tab')
    const now = await focused(page)
    if (now.name.startsWith(name)) return true
  }
  return false
}

const browser = await chromium.launch()
try {
  // 1. The side list at each laptop width, the one list at 1024; no sideways scroll.
  for (const width of WIDTHS) {
    const page = await browser.newPage({ viewport: { width, height: 800 } })
    await page.route('**/api/v1/**', answer)
    await page.goto(`${base}admin/settings`)
    await waitForAdmin(page)
    const side = await sideList(page)
    if (width < SIDE_LIST_FROM) {
      check(side === null, `${String(width)}: no side list`)
      const list = page
        .getByRole('navigation', { name: 'Admin sections' })
        .getByRole('combobox', { name: 'Admin section' })
      check((await list.count()) === 1, `${String(width)}: one "Admin section" list instead`)
      check(
        (await list.textContent())?.includes('Settings') === true,
        `${String(width)}: it shows Settings`,
      )
      const after = await page.evaluate(() => {
        const nav = document.querySelector('nav[aria-label="Admin sections"]')
        const purpose = document.querySelector('[data-slot=admin-purpose]')
        return (
          nav !== null &&
          purpose !== null &&
          (nav.compareDocumentPosition(purpose) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
        )
      })
      check(after, `${String(width)}: the purpose line follows the list`)
    } else if (!side) {
      check(false, `${String(width)}: the side list shows`)
    } else {
      console.log(
        `      ${String(width)}px: the side list runs from ${String(side.top)}px to ${String(side.bottom)}px, and leaves the section ${String(side.room)}px`,
      )
      check(
        side.headings.join(' / ') === ADMIN_GROUPS.map((group) => group.label).join(' / '),
        `${String(width)}: the three groups' headings: ${side.headings.join(', ')}`,
      )
      check(
        side.labels.join(' / ') === ADMIN_TABS.map((tab) => tab.label).join(' / '),
        `${String(width)}: all ${String(ADMIN_TABS.length)} sections, in order (${String(side.count)})`,
      )
      check(
        side.outside.length === 0,
        `${String(width)}: every section is in view on the first screen ${side.outside.join(', ')}`,
      )
      check(
        side.wrapped.length === 0,
        `${String(width)}: each on one line ${side.wrapped.join(', ')}`,
      )
      check(
        side.current === 'Settings' && side.marked,
        `${String(width)}: Settings is marked, with the tint`,
      )
      check(
        side.purposeBeside,
        `${String(width)}: the purpose line is beside it, level with its top`,
      )
      check(side.contentBelow, `${String(width)}: the section's content is under the purpose line`)
    }
    check(!(await sideways(page)), `${String(width)}: the page doesn't scroll sideways`)
    await shot(page, `admin-tabs-${String(width)}`)
    await page.close()
  }

  // 2. Each section opens its own address, and the tint follows.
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
              current?.querySelector('[data-slot=admin-section-mark]') !== null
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
    check(
      wrong.length === 0,
      `1280: each section opens its own address, marked ${wrong.join(', ')}`,
    )
    await page.close()
  }

  // 2b. The side list stays in view while a long section scrolls (Settings' Runs).
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    await page.route('**/api/v1/**', answer)
    await page.goto(`${base}admin/settings?group=runs`)
    await waitForAdmin(page)
    await page.getByRole('navigation', { name: 'Settings groups' }).waitFor()
    await page.mouse.wheel(0, 1500)
    await page.waitForTimeout(400)
    const after = await page.evaluate(() => ({
      scrolled: window.scrollY,
      box: document.querySelector('nav[aria-label="Admin sections"]')?.getBoundingClientRect(),
    }))
    check(
      after.scrolled > 300 &&
        after.box !== undefined &&
        after.box.top >= 0 &&
        after.box.bottom <= 800,
      `1280: the side list stays in view after the page scrolls ${String(Math.round(after.scrolled))}px`,
    )
    await shot(page, 'admin-tabs-1280-scrolled')
    await page.close()
  }

  // 3. A phone: one "Admin section" list, picked by keyboard alone.
  {
    const context = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true })
    const page = await context.newPage()
    await page.route('**/api/v1/**', answer)
    await page.goto(`${base}admin/health`)
    await waitForAdmin(page)
    check((await sideList(page)) === null, 'phone: no side list')
    const list = page
      .getByRole('navigation', { name: 'Admin sections' })
      .getByRole('combobox', { name: 'Admin section' })
    check((await list.count()) === 1, 'phone: one "Admin section" list, in the landmark')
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
        `phone: the list holds every section (${String(await options.count())})`,
      )
      const groups = await page.getByRole('listbox').getByRole('group').count()
      check(groups === ADMIN_GROUPS.length, `phone: in the three groups (${String(groups)})`)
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

  // 4. Settings' side list.
  for (const [width, height] of [
    [1440, 900],
    [1280, 800],
    [1366, 768],
  ]) {
    const page = await browser.newPage({ viewport: { width, height } })
    await page.route('**/api/v1/**', answer)
    await page.goto(`${base}admin/settings`)
    await waitForAdmin(page)
    const list = page.getByRole('navigation', { name: 'Settings groups' })
    const ready = (await list.count()) === 1
    check(ready, `${String(width)}: Settings has its side list`)
    if (ready) {
      const entries = (await list.getByRole('link').allTextContents()).map((entry) => entry.trim())
      const want = [
        ...GROUPS.map((group) => group.label),
        'Names the mic learned',
        `Set on the server (${String(SERVER_VALUES)})`,
      ]
      check(
        entries.join(' / ') === want.join(' / '),
        `${String(width)}: the list holds the ${String(GROUPS.length)} groups, then the two entries (${String(entries.length)})`,
      )
      const fit = await list.evaluate((nav) => {
        const pane = document.querySelector('ul[aria-label="Money"]')
        const box = nav.getBoundingClientRect()
        const links = [...nav.querySelectorAll('a')]
        const last = links[links.length - 1]?.getBoundingClientRect()
        return {
          beside: pane !== null && box.right <= pane.getBoundingClientRect().left,
          top: Math.round(box.top),
          bottom: Math.round(box.bottom),
          height: Math.round(box.height),
          lastBottom: last ? Math.round(last.bottom) : Number.POSITIVE_INFINITY,
          scrolled: window.scrollY,
        }
      })
      console.log(
        `      ${String(width)}x${String(height)}: on the first screen the list runs from ${String(fit.top)} to ${String(fit.bottom)}px (${String(fit.height)}px tall)`,
      )
      check(
        fit.scrolled === 0 && fit.lastBottom <= height,
        `${String(width)}x${String(height)}: the whole list is on the first screen (the last entry ends at ${String(fit.lastBottom)}px of ${String(height)})`,
      )
      check(fit.beside, `${String(width)}: the list sits on the left of the group`)
      // A long group: open Runs, scroll down, and the whole list is in view.
      await list.getByRole('link', { name: 'Runs', exact: true }).click()
      await page.locator('ul[aria-label="Runs"]').waitFor()
      await page.waitForTimeout(300)
      // A pick puts the focus on the group's title, so the next Tab is in the group.
      const title = await page.evaluate(() => {
        const here = document.activeElement
        return here?.tagName === 'H2' ? (here.textContent ?? '').trim() : (here?.tagName ?? '')
      })
      check(
        title === 'Runs',
        `${String(width)}: a pick puts the focus on the group's title (${title})`,
      )
      await page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight)
      })
      await page.waitForTimeout(400)
      const scrolled = await page.evaluate(() => window.scrollY)
      const stays = await list.evaluate((nav) => {
        const view = window.innerHeight
        const rect = nav.getBoundingClientRect()
        return (
          rect.top >= 56 &&
          rect.height > 0 &&
          [...nav.querySelectorAll('a')].every((link) => {
            const one = link.getBoundingClientRect()
            return one.top >= 56 && one.bottom <= view
          })
        )
      })
      check(
        scrolled > 400 && stays,
        `${String(width)}: every entry stays in view while Runs scrolls (down ${String(Math.round(scrolled))}px)`,
      )
      await shot(page, `settings-${String(width)}-runs-scrolled`)
      // A change not saved: Runs gets its dot, and keeps it on another group.
      await page.getByLabel('Sample runs setting 1', { exact: true }).fill('7')
      await list.getByRole('link', { name: 'Deals', exact: true }).click()
      await page.locator('ul[aria-label="Deals"]').waitFor()
      const names = await list
        .getByRole('link')
        .evaluateAll((links) => links.map((link) => (link.textContent ?? '').trim()))
      // Chromium reads the hidden words as a block, with a space before the comma.
      const dotted = list.getByRole('link', { name: /^Runs ?, changes not saved$/ })
      check(
        (await dotted.count()) === 1 &&
          (await dotted.locator('[data-slot=unsaved-dot]').count()) === 1,
        `${String(width)}: Runs shows its dot on Deals (${names.filter((name) => name.includes('not saved')).join(', ')})`,
      )
      check(
        (await page.getByText('1 change in Runs, saved together.', { exact: true }).count()) === 1,
        `${String(width)}: on Deals, the Save row says the change is in Runs`,
      )
      // Back returns to Runs.
      await page.goBack()
      await page.waitForURL((url) => url.searchParams.get('group') === 'runs')
      const marked = await list.locator('[aria-current=page]').textContent()
      check(marked?.startsWith('Runs') === true, `${String(width)}: Back returns to Runs, marked`)
      // A refused value opens its group by itself.
      await list.getByRole('link', { name: 'Money', exact: true }).click()
      await page.locator('ul[aria-label="Money"]').waitFor()
      await page.getByRole('button', { name: 'Save changes' }).click()
      const opened = await page
        .waitForURL((url) => url.searchParams.get('group') === 'runs', { timeout: 5000 })
        .then(() => page.getByText(REFUSED).waitFor({ timeout: 5000 }))
        .then(
          () => true,
          () => false,
        )
      check(
        opened && (await page.getByText(REFUSED).count()) === 1,
        `${String(width)}: a refused value opens Runs, with its words`,
      )
      await shot(page, `settings-${String(width)}-refused`)
      // A new step in the history: Back returns to Money, where Save was pressed.
      await page.goBack()
      const back = await page
        .waitForURL((url) => url.searchParams.get('group') === 'money', { timeout: 5000 })
        .then(
          () => true,
          () => false,
        )
      check(back, `${String(width)}: after a refused value, Back returns to Money`)
      check(!(await sideways(page)), `${String(width)}: Settings doesn't scroll sideways`)
      await page.goto(`${base}admin/settings`)
      await waitForAdmin(page)
      await shot(page, `settings-${String(width)}`)
    }
    await page.close()
  }
  {
    // A link opens its group, and the two entries open in a group's place.
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    await page.route('**/api/v1/**', answer)
    await page.goto(`${base}admin/settings?group=calendar`)
    await waitForAdmin(page)
    const list = page.getByRole('navigation', { name: 'Settings groups' })
    const marked = await list.locator('[aria-current=page]').textContent()
    check(marked?.trim() === 'Calendar', '1280: ?group=calendar opens Calendar')
    await list.getByRole('link', { name: 'Names the mic learned' }).click()
    await page.getByText('No learned names yet.').waitFor({ timeout: 5000 })
    check(true, '1280: "Names the mic learned" opens in the card')
    await list.getByRole('link', { name: /^Set on the server/ }).click()
    await page.getByText('Sample server value one', { exact: true }).waitFor({ timeout: 5000 })
    check(true, '1280: "Set on the server" opens in the card')
    await shot(page, 'settings-1280-server')
    await page.close()
  }
  {
    const context = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true })
    const page = await context.newPage()
    await page.route('**/api/v1/**', answer)
    await page.goto(`${base}admin/settings`)
    await waitForAdmin(page)
    check(
      (await page.getByRole('navigation', { name: 'Settings groups' }).count()) === 0,
      'phone: no side list',
    )
    const list = page.getByRole('combobox', { name: 'Settings group' })
    check((await list.count()) === 1, 'phone: one "Settings group" list')
    if ((await list.count()) === 1) {
      const above = await page.evaluate(() => {
        const pick = document.querySelector('[role=combobox]')
        const first = document.querySelector('ul[aria-label="Money"]')
        return Boolean(
          pick && first && pick.getBoundingClientRect().bottom <= first.getBoundingClientRect().top,
        )
      })
      check(above, "phone: the list is at the top of the card, above the group's rows")
      check(await tabTo(page, 'Settings group'), 'phone: Tab reaches the "Settings group" list')
      await page.keyboard.press('Enter')
      const options = page.getByRole('option')
      await options.first().waitFor()
      check(
        (await options.count()) === GROUPS.length + 2,
        `phone: the list holds every group and the two entries (${String(await options.count())})`,
      )
      await shot(page, 'settings-phone-open')
      await page.waitForTimeout(300)
      let onRuns = false
      for (let step = 0; step < GROUPS.length && !onRuns; step += 1) {
        await page.keyboard.press('ArrowDown')
        await page.waitForTimeout(50)
        onRuns = (await focused(page)).name === 'Runs'
      }
      await page.keyboard.press('Enter')
      const opened = await page
        .waitForURL((url) => url.searchParams.get('group') === 'runs', { timeout: 5000 })
        .then(
          () => true,
          () => false,
        )
      check(onRuns && opened, 'phone: picking Runs by keyboard opens ?group=runs')
    }
    check(!(await sideways(page)), "phone: Settings doesn't scroll sideways")
    await shot(page, 'settings-phone')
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
