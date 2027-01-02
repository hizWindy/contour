/**
 * PLAN-V41 T3-1's browser check: Call logs' four tabs, and its Try again list.
 *
 *   node scripts/call-logs-page.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/call-logs-page.js   # and a screenshot of each step there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here,
 * from the tests' people, `src/apps/companies/call-logs/try-again-fixtures.ts`), on the tests' day
 * (Tuesday 5 January 2027, 10:30 am in Melbourne), opens /assistant/call-logs?tab=try-again in
 * Chromium, and checks, at 1440, 1280 and 768 wide and on phones of 390 and 360, in light and in
 * dark:
 *
 * 1. the four tabs are in order, each on screen whole: they wrap to two rows when they don't fit,
 *    and never slide sideways (on the 360px phone they are on two rows);
 * 2. the two groups are in order; nothing scrolls sideways and nothing is cut off; a row's four
 *    buttons are on one line; and with a finger every button and tab is at least 44px each way;
 * 3. by keyboard, at 1440 and on the 390px phone: J moves, Enter opens Log call with the person
 *    picked, Esc puts the focus back on the row; Stop trying takes the row off with the focus on
 *    the next one, and Undo brings it back where it was; Later opens the task card, filled in, and
 *    once Enter has sent it the row says "Task added, due Wed 6 Jan", with the focus on that row;
 * 4. the other states: nobody, a weekend, an account that isn't linked, and a Viewer.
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
const SIZES = [
  { name: '1440', viewport: { width: 1440, height: 900 }, touch: false },
  { name: '1280', viewport: { width: 1280, height: 800 }, touch: false },
  { name: '768', viewport: { width: 768, height: 1024 }, touch: true },
  { name: '390', viewport: { width: 390, height: 844 }, touch: true },
  { name: '360', viewport: { width: 360, height: 780 }, touch: true },
]
/** A fingertip's room, each way (DESIGN.md "Touch"). */
const TAP = 44
const TABS = ['To confirm', 'Try again', 'History', 'Needs a look']
const LIST = '/companies/try-again'
const STOP_ID = '0f3c9a2e-5555-6666-7777-888888888888'

// Any call that slips past the page's routes fails at once, and never reaches a backend.
process.env.API_PROXY_TARGET = 'http://127.0.0.1:9'

const failures = []
function check(ok, words) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${words}`)
  if (!ok) failures.push(words)
}

const server = await createServer({
  root: ROOT,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 5321, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5321/'
const fx = await server.ssrLoadModule('/src/apps/companies/call-logs/try-again-fixtures.ts')
const card = await server.ssrLoadModule('/src/apps/assistant/card/fixtures.ts')
const NOW = new Date(fx.NOW)

/** A long name, place and line, so a row's wrapping is checked too. */
const LONG = fx.person({
  key: 'contact:505',
  contact_id: '505',
  person_name: 'Priya Sample-Northwind',
  company_key: '205',
  company_name: 'Northwind Logistics Australia Holdings Pty Ltd',
  last_outcome: 'Left live message',
  last_note: 'She is away until the third week of January. Her colleague said to ring after that.',
  tries: 5,
  words: 'You tried 3 times in the afternoon and twice at midday. Try a morning.',
  good_now: false,
  city: null,
})
const PEOPLE = [...fx.PEOPLE.slice(0, 3), LONG, ...fx.PEOPLE.slice(3)]

function me(role) {
  return {
    auth_required: true,
    user: {
      id: '11111111-2222-3333-4444-555555555555',
      email: 'sam@example.test',
      username: 'sam',
      name: 'Sam',
      position: null,
      role,
      apps: ['companies'],
      features: [
        'companies.companies',
        'companies.call_logs',
        'companies.call_prep',
        'companies.meetings',
      ],
    },
    session: null,
    platform_admin_name: 'Al Sample',
    first_sign_in: false,
  }
}

const OPTIONS = {
  enabled: true,
  ai_enabled: true,
  sending_ready: true,
  waiting_for: null,
  outcomes: ['Connected', 'No answer', 'Left voicemail', 'Busy'],
  fields: [],
  soft_seconds: 180,
  max_chars: 6000,
  voice_tool: 'browser_service',
}

/**
 * A fake server for one page: it keeps who was taken off the list, as the real one does, and counts
 * the tasks sent.
 */
function serverFor({ people = PEOPLE, whole = null, role = 'staff' } = {}) {
  const state = { people: [...people], off: null, stops: 0, undos: 0, tasks: 0 }
  const answer = async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const method = request.method()
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    if (path === '/auth/me') return json(me(role))
    if (path === '/companies/call-notes/options') return json(OPTIONS)
    if (path === '/companies/call-notes/summary') {
      return json({ to_confirm: 2, needs_look: 1, logged_today: 3, needs_company: 0 })
    }
    if (path === '/companies/call-notes' && method === 'GET') return json({ total: 0, items: [] })
    // The task card's preview. Nothing is sent.
    if (`/api/v1${path}` === card.API.taskPreview) return json(card.write())
    if (`/api/v1${path}` === card.API.tasks && method === 'POST') {
      state.tasks += 1
      return json(card.write({ status: 'done' }))
    }
    if (path === LIST) {
      if (whole) return json(whole)
      const limit = Number(url.searchParams.get('limit'))
      const offset = Number(url.searchParams.get('offset'))
      return json(fx.tryAgain(state.people, { limit, offset }))
    }
    if (path === `${LIST}/stops` && method === 'POST') {
      state.stops += 1
      const body = request.postDataJSON()
      const place = state.people.findIndex((one) =>
        body.contact_id ? one.contact_id === body.contact_id : one.company_key === body.company_key,
      )
      state.off = { one: state.people[place], place }
      state.people = state.people.filter((_, index) => index !== place)
      return json({ id: STOP_ID }, 201)
    }
    if (path === `${LIST}/stops/${STOP_ID}` && method === 'DELETE') {
      state.undos += 1
      state.people = state.people.toSpliced(state.off.place, 0, state.off.one)
      return route.fulfill({ status: 204 })
    }
    return json(
      {
        title: 'Not found',
        status: 404,
        detail: 'Not in this check.',
        code: null,
        request_id: 'T3',
      },
      404,
    )
  }
  return { state, answer }
}

async function newPage(browser, size, dark, fake) {
  const page = await browser.newPage({
    viewport: size.viewport,
    colorScheme: dark ? 'dark' : 'light',
    isMobile: size.touch,
    hasTouch: size.touch,
  })
  if (dark) {
    await page.addInitScript(() => {
      window.localStorage.setItem('lead-finder-theme', 'dark')
    })
  }
  await page.route('**/api/v1/**', fake.answer)
  return page
}

async function open(page, ready) {
  await page.clock.setFixedTime(NOW)
  await page.goto(`${base}assistant/call-logs?tab=try-again`)
  await page.getByRole('heading', { level: 1, name: 'Call logs' }).waitFor({ timeout: 60_000 })
  await ready(page).waitFor({ timeout: 30_000 })
  // The splash plays over the page as the website opens, then lifts away.
  await page.locator('#splash').waitFor({ state: 'detached', timeout: 30_000 })
  await page.waitForTimeout(500)
}

const listOf = (page) => page.getByRole('group', { name: 'Who to ring again' })
const goodNow = (page) => page.getByRole('list', { name: 'Good time now' })

/** Where the tabs are: their names, how many rows they take, and whether any slides or is cut. */
function tabs(page) {
  return page.evaluate(() => {
    const list = document.querySelector(
      '[role=tablist][aria-label="Your calls by where they stand"]',
    )
    const all = [...list.querySelectorAll('[role=tab]')]
    const edge = list.getBoundingClientRect()
    return {
      names: all.map((tab) => tab.firstChild.textContent.trim()),
      rows: new Set(all.map((tab) => Math.round(tab.getBoundingClientRect().top))).size,
      slides: list.scrollWidth > list.clientWidth + 1,
      out: all.filter((tab) => {
        const box = tab.getBoundingClientRect()
        return box.left < edge.left - 1 || box.right > edge.right + 1
      }).length,
    }
  })
}

/** What scrolls sideways or is cut off inside `root`, and every control under 44px each way. */
function measure(page, root) {
  return page.evaluate(
    ({ root, tap }) => {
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
        if (control && (rect.height < tap - 0.5 || rect.width < tap - 0.5)) {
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
    { root, tap: TAP },
  )
}

function report(at, fit, touch) {
  check(fit.found, `${at}: the part is there`)
  check(!fit.sideways, `${at}: nothing scrolls sideways`)
  check(fit.cut.length === 0, `${at}: nothing is cut off ${fit.cut.slice(0, 3).join('; ')}`)
  if (touch) {
    check(
      fit.small.length === 0,
      `${at}: every control is at least ${TAP.toString()}px each way ${fit.small.slice(0, 4).join('; ')}`,
    )
  }
}

/**
 * Saves the page: all of it, or only the window while a panel is open. All of it is a window as
 * tall as the page, left to settle: a whole-page shot of Playwright's stretches the window as it is
 * taken, and the rows and the tabs' line, which glide to their place, are caught on the way.
 */
async function shot(page, name, whole = true) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  const path = join(SHOTS, `${name}.png`)
  const size = page.viewportSize()
  if (whole) {
    const height = await page.evaluate(() => document.documentElement.scrollHeight)
    await page.setViewportSize({ width: size.width, height: Math.max(height, size.height) })
    await page.waitForTimeout(700)
  }
  await page.screenshot({ path })
  if (whole) await page.setViewportSize(size)
}

/** A row's button, by its word and its row: Chromium puts a space before the hidden ", Jo Sample". */
function rowButton(page, word, who) {
  return page.getByRole('button', { name: new RegExp(`^${word} ?, ${who}$`) })
}

/** Who is in a group, in order. */
function names(page, title) {
  return page.evaluate((title) => {
    const heading = [...document.querySelectorAll('[data-slot=try-again-group] h2')].find(
      (one) => one.textContent === title,
    )
    const group = heading?.closest('[data-slot=try-again-group]')
    return [...(group?.querySelectorAll('[data-row]') ?? [])]
      .filter((row) => !row.closest('[inert]'))
      .map((row) => row.querySelector('p').textContent)
  }, title)
}

/** How many lines a row's buttons take. */
function buttonLines(page, key) {
  return page.evaluate((key) => {
    const buttons = document.querySelectorAll(`[data-row="${key}"] [data-slot=button]`)
    return new Set([...buttons].map((one) => Math.round(one.getBoundingClientRect().top))).size
  }, key)
}

/** How tall a row is. */
function rowHeight(page, key) {
  return page.evaluate(
    (key) => document.querySelector(`[data-row="${key}"]`).getBoundingClientRect().height,
    key,
  )
}

/** The row with the focus, by who it is. */
function focused(page) {
  return page.evaluate(() => {
    const row = document.activeElement?.closest('[data-row]')
    return row ? row.querySelector('p').textContent : document.activeElement?.tagName
  })
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

const browser = await chromium.launch()
try {
  for (const dark of [false, true]) {
    for (const size of SIZES) {
      const at = `${size.name}${dark ? ' dark' : ''}`
      const fake = serverFor()
      const page = await newPage(browser, size, dark, fake)
      await open(page, goodNow)
      const row = await tabs(page)
      check(same(row.names, TABS), `${at}: the four tabs, in order (${row.names.join(', ')})`)
      check(!row.slides && row.out === 0, `${at}: the tabs don't slide, and each is whole`)
      if (size.name === '360') check(row.rows === 2, `${at}: the tabs are on two rows`)
      if (size.viewport.width >= 768) check(row.rows === 1, `${at}: the tabs are on one row`)
      check(
        same(await names(page, 'Good time now'), ['Jo Sample, Sample Logistics', 'Sample Labs']),
        `${at}: who to ring now is first`,
      )
      check(
        same(await names(page, 'Another time'), [
          'Sam, Northwind',
          'Priya Sample-Northwind, Northwind Logistics Australia Holdings Pty Ltd',
          'Priya, Sample Health',
        ]),
        `${at}: then the others, in the server's order`,
      )
      report(at, await measure(page, '#page'), size.touch)
      const lines = await buttonLines(page, 'contact:501')
      check(lines === 1, `${at}: a row's four buttons are on one line (${lines.toString()})`)
      await shot(page, `try-again-${size.name}${dark ? '-dark' : ''}`)
      await page.close()
    }
  }

  // --- By keyboard -----------------------------------------------------------------------------
  for (const size of SIZES.filter((one) => ['1440', '390'].includes(one.name))) {
    const at = `${size.name}, by keyboard`
    const fake = serverFor()
    const page = await newPage(browser, size, false, fake)
    await open(page, goodNow)
    await page.keyboard.press('j')
    check((await focused(page)) === 'Jo Sample, Sample Logistics', `${at}: J goes to the first row`)
    await page.keyboard.press('Enter')
    const panel = page.getByRole('dialog', { name: 'Log call' })
    await panel.waitFor()
    await panel.getByText('Jo Sample, Office manager · Sample Logistics').waitFor()
    await page.waitForTimeout(500)
    check(
      (await panel.getByText('Who was the call with?').count()) === 0,
      `${at}: Enter opens Log call with Jo picked, and doesn't ask who it was with`,
    )
    await shot(page, `log-call-${size.name}`, false)
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'detached' })
    await page.waitForTimeout(200)
    check((await focused(page)) === 'Jo Sample, Sample Logistics', `${at}: Esc goes back to Jo`)

    await rowButton(page, 'Stop trying', 'Jo Sample, Sample Logistics').focus()
    await page.keyboard.press('Enter')
    await page.getByText('Stopped trying Jo Sample.').waitFor()
    await page.waitForTimeout(500)
    check(same(await names(page, 'Good time now'), ['Sample Labs']), `${at}: Jo is off the list`)
    check((await focused(page)) === 'Sample Labs', `${at}: the focus is on the next person`)
    check(fake.state.stops === 1, `${at}: saved once`)
    await shot(page, `stopped-${size.name}`, false)
    await page.getByRole('button', { name: 'Undo' }).click()
    await page.getByText('Undone. Jo Sample is back on the list.').waitFor()
    await page.waitForTimeout(500)
    check(
      same(await names(page, 'Good time now'), ['Jo Sample, Sample Logistics', 'Sample Labs']),
      `${at}: Undo puts Jo back where they were`,
    )
    check(fake.state.undos === 1, `${at}: undone once`)

    await rowButton(page, 'Later', 'Jo Sample, Sample Logistics').click()
    await page.getByText('Follow up with Jo Sample').first().waitFor({ timeout: 30_000 })
    await page.waitForTimeout(600)
    check(true, `${at}: Later opens the task card, filled in`)
    await shot(page, `later-${size.name}`, false)
    const tall = await rowHeight(page, 'contact:501')
    await page.keyboard.press('Enter')
    // After the card's 5 seconds.
    await page.getByText('Task added, due Wed 6 Jan', { exact: true }).waitFor({ timeout: 30_000 })
    check(fake.state.tasks === 1, `${at}: Enter sends one task, and Jo's row says so`)
    if (size.name === '1440') {
      check((await rowHeight(page, 'contact:501')) === tall, `${at}: the row is as tall as before`)
    }
    const on = await focused(page)
    check(on === 'Jo Sample, Sample Logistics', `${at}: the focus is on Jo's row (${on})`)
    check(
      await rowButton(page, 'Later', 'Jo Sample, Sample Logistics').isVisible(),
      `${at}: Later can still be pressed`,
    )
    await shot(page, `task-added-${size.name}`, false)
    await page.close()
  }

  // --- The other states ------------------------------------------------------------------------
  const states = [
    [
      'nobody',
      { people: [] },
      (page) => page.getByRole('heading', { name: 'Nobody to try again.' }),
    ],
    [
      'weekend',
      { whole: fx.tryAgain([], { weekend: true }) },
      (page) => page.getByRole('heading', { name: "It's the weekend." }),
    ],
    [
      'not-linked',
      { whole: fx.NOT_LINKED },
      (page) => page.getByText("Your account isn't linked to a HubSpot user yet", { exact: false }),
    ],
    ['viewer', { role: 'viewer' }, goodNow],
  ]
  for (const size of SIZES.filter((one) => ['1440', '360'].includes(one.name))) {
    for (const [name, start, ready] of states) {
      const page = await newPage(browser, size, false, serverFor(start))
      await open(page, ready)
      report(`${size.name}, ${name}`, await measure(page, '#page'), size.touch)
      if (name === 'viewer') {
        check(
          (await listOf(page).getByRole('button').count()) === 0,
          `${size.name}, a Viewer: the list has no buttons`,
        )
      }
      await shot(page, `${name}-${size.name}`)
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
