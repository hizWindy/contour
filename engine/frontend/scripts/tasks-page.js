/**
 * PLAN-V33 T3-4's browser check: the Tasks page and a task's panel.
 *
 *   node scripts/tasks-page.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/tasks-page.js   # and a screenshot of each step there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here,
 * from the tests' tasks, `src/apps/assistant/tasks/fixtures.ts`), on the tests' day (Thursday 19
 * November 2026, Melbourne time), opens /assistant/tasks in Chromium, and checks:
 *
 * 1. at 1440 by 900: the five groups and Done lately; nothing scrolls sideways and nothing is cut
 *    off; a task's panel opens from the right, 576px wide, with the list still beside it; and its
 *    calendar fits;
 * 2. at 1280 by 800 (DESIGN.md checks it too): the list and a task's panel, the same way;
 * 3. on a phone (390 by 844): the same with Done lately open, then a task's sheet from the bottom,
 *    its calendar open, and Assigned by me with its note: nothing scrolls sideways, nothing is cut
 *    off, and every button, box and link-button is at least 44px each way;
 * 4. Plan my day at the top of Mine (PLAN-V41 T3-5), at 1440, 1280, 768, 390 and 360: open the first
 *    time and folded the next, each task's time, words and reason side by side on a wide card and
 *    under each other on a phone, the steps while one is made, and HubSpot not answering.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. With SHOTS, it
 * also saves each step in light, and the list in dark. Nothing is sent anywhere: an API call it
 * doesn't know gets a 404 here, and the dev server's own `/api` proxy points at a closed port while
 * it runs. Made-up names only.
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
const LAPTOP = { width: 1440, height: 900 }
const SMALL_LAPTOP = { width: 1280, height: 800 }
const PHONE = { width: 390, height: 844 }
/** Plan my day's other sizes: a tablet, and the narrowest phone we check. */
const TABLET = { width: 768, height: 1024 }
const SMALL_PHONE = { width: 360, height: 740 }
/** The side panel's width from a tablet up (DESIGN.md "List and detail"). */
const PANEL_WIDTH = 576
/** A fingertip's room, each way (DESIGN.md "Touch"). */
const TAP = 44
/** The calendar's placeholder while its code loads (`tasks/panel.tsx`): h-88 w-67.5, on touch h-102 w-81.5. */
const CALENDAR = { laptop: { width: 270, height: 352 }, phone: { width: 326, height: 408 } }

// Any call that slips past the page's routes fails at once, and never reaches a backend.
process.env.API_PROXY_TARGET = 'http://127.0.0.1:9'

const failures = []
function check(ok, words) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${words}`)
  if (!ok) failures.push(words)
}

/** The calendar is its placeholder's size, so nothing jumps when its code comes in. */
async function calendarFits(page, where, size) {
  const box = await page.locator('[data-slot=calendar]').boundingBox()
  check(
    box !== null &&
      Math.abs(box.width - size.width) <= 1 &&
      Math.abs(box.height - size.height) <= 1,
    `${where}: the calendar is its placeholder's size, ${size.width.toString()} by ${size.height.toString()} (${box ? `${Math.round(box.width).toString()} by ${Math.round(box.height).toString()}` : 'none'})`,
  )
}

const server = await createServer({
  root: ROOT,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 5304, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5304/'
const fx = await server.ssrLoadModule('/src/apps/assistant/tasks/fixtures.ts')

const ME = {
  auth_required: true,
  user: {
    id: '11111111-2222-3333-4444-555555555555',
    email: 'sam@example.test',
    username: 'sam',
    name: fx.ME.name,
    position: null,
    role: 'staff',
    apps: ['companies'],
    features: ['companies.companies', 'companies.call_logs', 'companies.meetings'],
  },
  session: null,
  platform_admin_name: 'Al Sample',
  first_sign_in: false,
}

const OPTIONS = {
  enabled: true,
  ai_enabled: true,
  sending_ready: true,
  waiting_for: null,
  outcomes: ['Connected', 'No answer'],
  fields: [],
  soft_seconds: 180,
  max_chars: 6000,
  voice_tool: 'browser_service',
}

/** A long subject and company, so a row's wrapping is checked too. */
const LONG = fx.item({
  id: 't6',
  subject: 'Send the updated floor plan and the furniture schedule to the facilities manager',
  kind: 'email',
  group: 'later',
  due: '2026-12-14',
  due_at: '2026-12-14T09:00:00+11:00',
  company: { key: '302', name: 'Northwind Logistics Australia Holdings Pty Ltd' },
})

function viewOf(view) {
  if (view === 'team') {
    return fx.tasks({
      view,
      team_state: 'ready',
      tasks: [fx.teammateTask(), ...fx.openTasks().slice(2)],
      done: [],
    })
  }
  if (view === 'assigned') {
    return fx.tasks({ view, tasks: [fx.teammateTask()], done: [] })
  }
  const open = fx.openTasks()
  return fx.tasks({ tasks: [...open.slice(0, 4), LONG, ...open.slice(4)] })
}

/** My plan for today, as the next page opened is told it. The first checks are of a day without. */
let plan = fx.noPlan()

/** A plan with long words in it: a subject and a company that wrap. */
function longPlan(change = {}) {
  const made = fx.dayPlan(change)
  const email = made.items[1].task
  email.subject = LONG.subject
  email.company_name = LONG.company.name
  email.reason = 'Northwind Logistics meets you tomorrow morning, and asked for both by then.'
  return made
}

/** Answers the website's API calls: who is signed in, the tasks, my plan, and one task's panel. */
async function answer(route) {
  const url = new URL(route.request().url())
  const path = url.pathname.replace(/^\/api\/v1/, '')
  const json = (body, status = 200) => route.fulfill({ status, json: body })
  if (path === '/auth/me') return json(ME)
  if (path === '/companies/call-notes/options') return json(OPTIONS)
  if (path === '/companies/assistant/tasks') return json(viewOf(url.searchParams.get('view')))
  if (path === '/companies/day-plan') return json(plan)
  const one = /^\/companies\/assistant\/tasks\/([^/]+)$/.exec(path)
  if (one) {
    const all = [...viewOf('mine').tasks, ...viewOf('mine').done, fx.teammateTask()]
    const task = all.find((item) => item.id === one[1])
    if (task) return json(fx.panelOf(task))
  }
  return json(
    { title: 'Not found', status: 404, detail: 'Not in this check.', code: null, request_id: 'T3' },
    404,
  )
}

async function open(page, search = '') {
  // The tests' day, so the groups and the due lines read as the tests have them.
  await page.clock.setFixedTime(new Date('2026-11-19T09:00:00+11:00'))
  await page.goto(`${base}assistant/tasks${search}`)
  await page.getByRole('heading', { level: 1, name: 'Tasks' }).waitFor({ timeout: 30_000 })
  await page.locator('[data-slot=task-group]').first().waitFor({ timeout: 30_000 })
  // The splash plays over the page as the website opens, then lifts away.
  await page.locator('#splash').waitFor({ state: 'detached', timeout: 30_000 })
  // Fades in.
  await page.waitForTimeout(500)
}

/**
 * What scrolls sideways or is cut off, inside `root` (the page, or a panel), and every control
 * under 44px each way (counted only where `taps` is asked for: a phone).
 */
function measure(page, root, taps) {
  return page.evaluate(
    ({ root, taps, tap }) => {
      const box = document.querySelector(root)
      const width = document.documentElement.clientWidth
      const cut = []
      const small = []
      const named = (element) =>
        `${element.tagName.toLowerCase()} "${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`
      for (const element of box ? box.querySelectorAll('*') : []) {
        if (element.closest('.sr-only, [inert], [aria-hidden=true]')) continue
        const rect = element.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0) continue
        const style = getComputedStyle(element)
        const clips = ['hidden', 'clip'].includes(style.overflowX)
        if (rect.right > width + 1 || rect.left < -1)
          cut.push(`${named(element)} runs past the edge`)
        else if (clips && element.scrollWidth > element.clientWidth + 1)
          cut.push(`${named(element)} is cut off`)
        const control = element.matches(
          'button, input, select, textarea, [role=radio], [role=checkbox], a[data-slot=button]',
        )
        if (taps && control && (rect.height < tap - 0.5 || rect.width < tap - 0.5)) {
          small.push(`${named(element)} is ${Math.round(rect.width)}x${Math.round(rect.height)}`)
        }
      }
      return {
        found: Boolean(box),
        sideways: document.documentElement.scrollWidth > window.innerWidth,
        cut,
        small,
      }
    },
    { root, taps, tap: TAP },
  )
}

function report(at, fit, taps) {
  check(fit.found, `${at}: the part is there`)
  check(!fit.sideways, `${at}: nothing scrolls sideways`)
  check(fit.cut.length === 0, `${at}: nothing is cut off ${fit.cut.slice(0, 3).join('; ')}`)
  if (taps) {
    check(
      fit.small.length === 0,
      `${at}: every control is at least ${TAP.toString()}px each way ${fit.small.slice(0, 4).join('; ')}`,
    )
  }
}

/**
 * Saves the page: all of it, or only the window while a panel or a sheet is open (a whole-page
 * shot stretches the window, and a panel fixed to it with it).
 */
async function shot(page, name, whole = true) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: whole })
}

/** The group titles on screen, in order. */
function groups(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-slot=task-group] h2')].map(
      (heading) => heading.firstChild?.textContent ?? '',
    ),
  )
}

const browser = await chromium.launch()
try {
  // --- A laptop ------------------------------------------------------------------------------
  const laptop = await browser.newPage({ viewport: LAPTOP })
  await laptop.route('**/api/v1/**', answer)
  await open(laptop)
  check(
    JSON.stringify(await groups(laptop)) ===
      JSON.stringify(['Overdue', 'Today', 'This week', 'Later', 'No date']),
    'at 1440x900: the five groups, in order',
  )
  await laptop.getByRole('button', { name: 'Done lately (1)' }).click()
  await laptop.waitForTimeout(300)
  report('at 1440x900, the list', await measure(laptop, '#page', false), false)
  await shot(laptop, 'tasks-1440x900')

  await laptop.getByRole('button', { name: 'Call: Call about the quote' }).click()
  const panel = laptop.locator('[data-slot=task-panel]')
  await panel.waitFor()
  await laptop.getByText('Ask about the second floor.').waitFor()
  await laptop.waitForTimeout(500)
  const placed = await panel.boundingBox()
  check(
    placed !== null &&
      Math.abs(placed.width - PANEL_WIDTH) < 1 &&
      Math.abs(placed.x + placed.width - LAPTOP.width) < 1,
    `at 1440x900: the panel is ${PANEL_WIDTH.toString()}px wide, at the right (${placed ? `${Math.round(placed.width)}px at ${Math.round(placed.x)}` : 'none'})`,
  )
  const listShows = await laptop.getByRole('heading', { level: 2, name: /^Overdue/ }).boundingBox()
  check(
    listShows !== null && placed !== null && listShows.x + 100 < placed.x,
    'at 1440x900: the list still shows beside the panel',
  )
  report('at 1440x900, the panel', await measure(laptop, '[data-slot=task-panel]', false), false)
  await laptop.getByRole('button', { name: /^Pick a day/ }).click()
  await laptop.getByRole('grid').waitFor()
  await calendarFits(laptop, 'at 1440x900', CALENDAR.laptop)
  report(
    'at 1440x900, the panel with its calendar',
    await measure(laptop, '[data-slot=task-panel]', false),
    false,
  )
  await shot(laptop, 'tasks-1440x900-panel', false)
  await laptop.close()

  // --- A smaller laptop ----------------------------------------------------------------------
  const small = await browser.newPage({ viewport: SMALL_LAPTOP })
  await small.route('**/api/v1/**', answer)
  await open(small)
  await small.getByRole('button', { name: 'Done lately (1)' }).click()
  await small.waitForTimeout(300)
  report('at 1280x800, the list', await measure(small, '#page', false), false)
  await small.getByRole('button', { name: 'Call: Call about the quote' }).click()
  const smallPanel = small.locator('[data-slot=task-panel]')
  await smallPanel.waitFor()
  await small.getByText('Ask about the second floor.').waitFor()
  await small.waitForTimeout(500)
  const smallPlaced = await smallPanel.boundingBox()
  check(
    smallPlaced !== null &&
      Math.abs(smallPlaced.width - PANEL_WIDTH) < 1 &&
      Math.abs(smallPlaced.x + smallPlaced.width - SMALL_LAPTOP.width) < 1,
    `at 1280x800: the panel is ${PANEL_WIDTH.toString()}px wide, at the right`,
  )
  report('at 1280x800, the panel', await measure(small, '[data-slot=task-panel]', false), false)
  await shot(small, 'tasks-1280x800-panel', false)
  await small.close()

  // --- A phone -------------------------------------------------------------------------------
  const phone = await browser.newPage({ viewport: PHONE, isMobile: true, hasTouch: true })
  await phone.route('**/api/v1/**', answer)
  await open(phone)
  await phone.getByRole('button', { name: 'Done lately (1)' }).click()
  await phone.waitForTimeout(300)
  report('on a phone, the list', await measure(phone, '#page', true), true)
  await shot(phone, 'tasks-phone')

  await phone.getByRole('button', { name: 'Call: Call about the quote' }).click()
  const sheet = phone.locator('[data-slot=bottom-sheet]')
  await sheet.waitFor()
  await phone.getByText('Ask about the second floor.').waitFor()
  await phone.waitForTimeout(500)
  report('on a phone, the sheet', await measure(phone, '[data-slot=bottom-sheet]', true), true)
  await phone.getByRole('button', { name: /^Pick a day/ }).click()
  await phone.getByRole('grid').waitFor()
  await phone.waitForTimeout(300)
  await calendarFits(phone, 'on a phone', CALENDAR.phone)
  report(
    'on a phone, the sheet with its calendar',
    await measure(phone, '[data-slot=bottom-sheet]', true),
    true,
  )
  await shot(phone, 'tasks-phone-sheet', false)
  await phone.close()

  const assigned = await browser.newPage({ viewport: PHONE, isMobile: true, hasTouch: true })
  await assigned.route('**/api/v1/**', answer)
  await open(assigned, '?view=assigned')
  await assigned.getByText(/^Tasks you gave through Contour\./).waitFor()
  report('on a phone, Assigned by me', await measure(assigned, '#page', true), true)
  await shot(assigned, 'tasks-phone-assigned')
  await assigned.close()

  // --- Plan my day ---------------------------------------------------------------------------
  const section = '[data-slot=day-plan]'
  for (const [size, name, mobile] of [
    [LAPTOP, '1440x900', false],
    [SMALL_LAPTOP, '1280x800', false],
    [TABLET, '768x1024', true],
    [PHONE, '390x844', true],
    [SMALL_PHONE, '360x740', true],
  ]) {
    plan = longPlan()
    const page = await browser.newPage({ viewport: size, isMobile: mobile, hasTouch: mobile })
    await page.route('**/api/v1/**', answer)
    await open(page)
    await page.locator(section).getByText('You promised an answer by today.').waitFor()
    report(`at ${name}, Plan my day`, await measure(page, '#page', mobile), mobile)
    const row = page.locator(`${section} [data-slot=open-task]`).first()
    const reason = page.locator(section).getByText('You promised an answer by today.')
    const [words, why] = [
      await row.getByText('Call about the quote').boundingBox(),
      await reason.boundingBox(),
    ]
    const beside = words !== null && why !== null && Math.abs(words.y - why.y) < 12
    check(
      beside === size.width > 1000,
      `at ${name}: a task's reason is ${size.width > 1000 ? 'beside' : 'under'} its words`,
    )
    await shot(page, `plan-${name}`)
    // Seen once: folded from the next visit that day, with what comes next.
    await open(page)
    await page
      .locator(section)
      .getByText(/^Next: 9:00 am/)
      .waitFor()
    check(
      (await page.locator(`${section} article`).count()) === 0,
      `at ${name}: it is folded the next time that day`,
    )
    report(`at ${name}, Plan my day folded`, await measure(page, section, mobile), mobile)
    await shot(page, `plan-${name}-folded`)
    await page.close()
  }

  for (const [name, next, words] of [
    ['making', longPlan({ state: 'making', can_plan: false, stage: 1 }), 'Putting them in order'],
    [
      'missing',
      fx.dayPlan({
        ai_written: false,
        tasks_missing: true,
        notes: ["HubSpot is slow right now, so your tasks aren't in this plan."],
        items: fx.dayPlan().items.filter((item) => item.kind !== 'task'),
        did_not_fit: [],
      }),
      'Free',
    ],
    [
      'asking',
      fx.noPlan({ state: 'none', can_plan: true, plans_left: 6 }),
      "Today isn't planned yet.",
    ],
  ]) {
    for (const [size, at, mobile] of [
      [SMALL_LAPTOP, '1280x800', false],
      [SMALL_PHONE, '360x740', true],
    ]) {
      plan = next
      const page = await browser.newPage({ viewport: size, isMobile: mobile, hasTouch: mobile })
      await page.route('**/api/v1/**', answer)
      await open(page)
      await page.locator(section).getByText(words).first().waitFor()
      report(`at ${at}, Plan my day, ${name}`, await measure(page, section, mobile), mobile)
      await shot(page, `plan-${at}-${name}`)
      await page.close()
    }
  }

  // Dark, for the look: the same page, saved only.
  if (SHOTS) {
    for (const [size, name, mobile] of [
      [LAPTOP, 'tasks-1440x900-dark', false],
      [PHONE, 'tasks-phone-dark', true],
    ]) {
      const page = await browser.newPage({
        viewport: size,
        colorScheme: 'dark',
        isMobile: mobile,
        hasTouch: mobile,
      })
      await page.addInitScript(() => {
        window.localStorage.setItem('lead-finder-theme', 'dark')
      })
      plan = longPlan()
      await page.route('**/api/v1/**', answer)
      await open(page)
      await shot(page, name)
      await page.close()
    }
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
