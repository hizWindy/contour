/**
 * PLAN-V41 T2-11's browser check: the Calendar tab's three looks (Calendar, Table and Board) by
 * day, week and month, at every screen size, in light and in dark, and what opens over them.
 * `calendar-week.js` checks the hour grid itself, and `calendar-booking.js` the booking card.
 *
 *   node scripts/calendar-views.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/calendar-views.js   # and a screenshot of each view there
 *   DIST=/some/folder node scripts/calendar-views.js    # the site built there, as people get it
 *   ONLY=views,keys node scripts/calendar-views.js      # some parts: views, facts, switch, keys,
 *                                                       # panels, links, without
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here, from
 * the tests' made-up meetings), on the tests' day and time (Tuesday 8 December 2026, 10:15 am in
 * Melbourne), and checks:
 *
 * 1. views: each look and time at 1440 by 900, 1280 by 800, 768 by 1024, 390 by 844, 375 by 667 and
 *    360 by 740, in light and in dark: nothing scrolls sideways, nothing is cut off, every button is
 *    44px on a touch screen, and no error in the browser's console;
 * 2. facts: the line at the top, Board's counts and Table's filters give the same numbers, and the
 *    words on them are readable (4.5 to 1);
 * 3. switch: from one look to another asks for nothing, and takes 0.1 seconds at most, the first
 *    time in a visit too. The time is checked only with DIST, because the site as Vite serves it
 *    here is slower, and it needs a computer with nothing else to do;
 * 4. keys: N, T, D, W and M, then J, K and Enter in Table and on Board, and Escape back to where
 *    the focus was;
 * 5. panels: a meeting and the Summary open over each look. Back closes the panel and stays on the
 *    page, and a panel closed any other way leaves no step behind it, so it doesn't come back. A
 *    held meeting has my thank-you email;
 * 6. links: a shared link and a reload open the same view, and an old `?week=` still works;
 * 7. without: no Outlook yet, no Meetings tick, a week with no meetings, and the words for each.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. Nothing is sent
 * anywhere, and every name is made up.
 */
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { createServer, preview } from 'vite'

// Playwright is installed for the whole machine, not in this project: Node's own lookup finds it.
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const ROOT = resolve(import.meta.dirname, '..')
const SHOTS = process.env.SHOTS ?? null
const BUILT = process.env.DIST ? resolve(process.env.DIST) : null
const ONLY = process.env.ONLY?.split(',') ?? null
/** Each screen size, and whether it is a touch screen. */
const SIZES = [
  { width: 1440, height: 900, touch: false },
  { width: 1280, height: 800, touch: false },
  { width: 768, height: 1024, touch: true },
  { width: 390, height: 844, touch: true },
  { width: 375, height: 667, touch: true },
  { width: 360, height: 740, touch: true },
]
const [LAPTOP] = SIZES
const PHONE = SIZES[3]
const LOOKS = ['Calendar', 'Table', 'Board']
const TIMES = ['Day', 'Week', 'Month']
/** A look's own part, once it is drawn. */
const PARTS = {
  Calendar: '[data-slot=week-grid], [data-slot=month-grid], [data-slot=week-list]',
  Table: '[data-slot=table-view]',
  Board: '[data-slot=board-view]',
}
/** What opens a client meeting in each look: on a phone the Calendar look's rows have a button. */
const MEETING_IN = {
  laptop: {
    Calendar: '[data-calendar-event][data-step=to_prepare]',
    Table: '[data-slot=table-view] tbody tr a',
    Board: '[data-slot=board-card] a',
  },
  phone: {
    Calendar: 'li[data-step=to_prepare] a[href*="meeting="]',
    Table: '[data-slot=table-view] li a',
    Board: '[data-slot=board-card] a',
  },
}
const SWITCH_MS = 100
const TAP = 44
const CONTRAST = 4.5

// Any call that slips past the page's routes fails at once, and never reaches a backend.
process.env.API_PROXY_TARGET = 'http://127.0.0.1:9'

const failures = []
function check(ok, words) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${words}`)
  if (!ok) failures.push(words)
}

// The made-up answers are read from the source. With DIST this one serves no page.
const where = { host: '127.0.0.1', port: 5337, strictPort: false }
const source = await createServer({
  root: ROOT,
  logLevel: 'error',
  ...(BUILT
    ? { appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false } }
    : { server: where }),
})
const site = BUILT
  ? await preview({ root: ROOT, logLevel: 'error', build: { outDir: BUILT }, preview: where })
  : await source.listen()
const base = site.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5337/'
const fx = await source.ssrLoadModule('/src/apps/calendar/fixtures.ts')
const mx = await source.ssrLoadModule('/src/apps/calendar/fixtures-meetings.ts')
const sx = await source.ssrLoadModule('/src/apps/calendar/fixtures-summary.ts')

const EVERY_TICK = [
  'calendar.book',
  'companies.companies',
  'companies.meetings',
  'companies.call_logs',
]
const ME = {
  auth_required: true,
  user: {
    id: '11111111-2222-3333-4444-555555555555',
    email: 'jo@example.test',
    username: 'jo',
    name: 'Jo Sample',
    position: null,
    role: 'staff',
    hubspot: 'linked',
    apps: ['calendar', 'companies'],
    features: EVERY_TICK,
  },
  session: null,
  platform_admin_name: 'Pat Sample',
  first_sign_in: false,
}

/** A long title, company and place, and a busy day, so wrapping and "+2 more" are checked too. */
const MEETINGS = [
  ...mx.MEETINGS,
  mx.clientMeeting({
    key: 'meeting:9501',
    title: 'Workplace strategy workshop with the facilities and finance teams',
    starts_at: '2026-12-08T22:30:00Z',
    ends_at: '2026-12-09T00:00:00Z',
    company_key: 'company-5',
    company_name: 'Sample Logistics and Warehousing Services Pty Ltd',
    where: 'in_person',
    platform: null,
    place: 'Level 12, 100 Sample Street, Melbourne VIC 3000, the meeting room by the lifts',
    people: ['Sam', 'Priya', 'Pat'],
    more_people: 4,
  }),
  ...[1, 2, 4].map((hour) =>
    mx.clientMeeting({
      key: `meeting:960${hour.toString()}`,
      title: `Fit-out questions ${hour.toString()}`,
      starts_at: `2026-12-10T0${hour.toString()}:00:00Z`,
      ends_at: `2026-12-10T0${hour.toString()}:30:00Z`,
      company_key: 'company-4',
      company_name: 'Sample Health',
    }),
  ),
]

/** My thank-you email for the meeting on Monday (`LOGISTICS_MONDAY`), ready to check. */
const EMAIL = {
  state: 'ready',
  id: '5d0c5b8e-0000-4000-8000-000000000041',
  stage: 2,
  person_name: 'Priya',
  company_name: 'Sample Logistics',
  company_key: 'company-2',
  subject: 'Thank you for your time on Monday 7 December',
  body: `Hi Priya,

Thank you for your time today.

Next steps:
- We'll send you two floor layouts by Friday.

Kind regards,
Jo`,
  edited: false,
  ai_written: true,
  source: 'From your notes of the meeting on 7 Dec',
  left_out: 'Left out: money.',
  error: null,
  can_try_again: false,
}

const PROBLEM = { title: 'Not found', status: 404, detail: 'Not in this check.', code: null }

/** The made-up backend. `state`: `features`, `connection`, `week`, `meetings`; it counts `calls`. */
function answerWith(state) {
  return async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const asked = url.searchParams
    const json = (body, status = 200) =>
      route.fulfill({
        status,
        contentType: status >= 400 ? 'application/problem+json' : 'application/json',
        body: JSON.stringify(body),
      })
    if (path === '/calendar/week' || path.endsWith('/range')) state.calls = (state.calls ?? 0) + 1
    if (path === '/auth/me') {
      return json({ ...ME, user: { ...ME.user, features: state.features ?? EVERY_TICK } })
    }
    if (path === '/calendar/connection') return json(state.connection ?? fx.connectionOut())
    if (path === '/calendar/week') {
      const week = state.week ?? fx.weekOut()
      const start = asked.get('start') ?? undefined
      const days = Number(asked.get('days') ?? 7)
      const other = fx.weekOut(
        [],
        { state: week.state, error: week.error, time_zone: week.time_zone },
        start,
        days,
      )
      const inside = (event) => event.starts_at < other.ends_at && event.ends_at > other.starts_at
      return json({ ...other, events: week.events.filter(inside) })
    }
    if (path === '/companies/meetings/range') {
      return json(
        mx.rangeOf(state.meetings ?? MEETINGS, {
          start: asked.get('start'),
          days: Number(asked.get('days') ?? 7),
          who: asked.get('who') ?? 'mine',
        }),
      )
    }
    if (path === '/companies/week-summary') return json(sx.summaryOut())
    if (path === '/companies/meetings/thank-you') {
      const its = asked.get('meeting_id') === mx.LOGISTICS_MONDAY.meeting_id
      return json(its ? EMAIL : { ...EMAIL, state: 'none', id: null, subject: null, body: null })
    }
    return json(PROBLEM, 404)
  }
}

const browser = await chromium.launch()

/** A page of this size, on the tests' day, with its console's errors in `page.problems`. */
async function newPage(size, { dark = false, state = {} } = {}) {
  const page = await browser.newPage({
    timezoneId: 'Australia/Melbourne',
    locale: 'en-AU',
    viewport: { width: size.width, height: size.height },
    colorScheme: dark ? 'dark' : 'light',
    isMobile: size.touch,
    hasTouch: size.touch,
    serviceWorkers: 'block',
  })
  page.problems = []
  page.on('pageerror', (error) => page.problems.push(error.message))
  page.on('console', (message) => {
    const text = message.text()
    // The browser says so itself of each call this check doesn't answer (a 404).
    if (message.type() === 'error' && !text.startsWith('Failed to load resource')) {
      page.problems.push(text.slice(0, 200))
    }
  })
  await page.addInitScript(
    (theme) => {
      window.localStorage.setItem('lead-finder-theme', theme)
    },
    dark ? 'dark' : 'light',
  )
  await page.clock.setFixedTime(new Date(fx.NOW))
  await page.route('**/api/v1/**', answerWith(state))
  return page
}

async function open(page, address = 'calendar') {
  await page.goto(`${base}${address}`)
  await page.getByRole('heading', { level: 1, name: 'Calendar' }).waitFor({ timeout: 60_000 })
  await page.locator('#splash').waitFor({ state: 'detached', timeout: 30_000 })
}

/** Waits until a look is drawn with its meetings, and nothing on it moves. */
async function settled(page, look) {
  await page.locator(PARTS[look]).first().waitFor({ timeout: 30_000 })
  await page.waitForFunction(
    () => !document.querySelector('#page [aria-busy=true], #page [data-slot=skeleton]'),
    null,
    { timeout: 30_000 },
  )
  await page.waitForTimeout(350)
}

const choose = (page, name) => page.getByRole('radio', { name, exact: false }).first().click()

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true })
}

/** What scrolls sideways, what is cut off, and each control too small for a finger. */
function measure(page, root, touch) {
  return page.evaluate(
    ({ root, touch, tap }) => {
      const box = [...document.querySelectorAll(root)].at(-1)
      const width = document.documentElement.clientWidth
      const cut = []
      const small = []
      const named = (element) =>
        `${element.tagName.toLowerCase()} "${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`
      for (const element of box ? box.querySelectorAll('*') : []) {
        if (element.closest('.sr-only, [inert], [aria-hidden=true]')) continue
        const rect = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        if (rect.width === 0 || rect.height === 0 || style.visibility === 'hidden') continue
        if (style.position === 'absolute' && rect.width <= 1 && rect.height <= 1) continue
        // Words cut on purpose have the whole of them in a tooltip, or in their own panel.
        const meant = style.textOverflow === 'ellipsis' || element.closest('[title]')
        const clips = ['hidden', 'clip'].includes(style.overflowX)
        if (rect.right > width + 1 || rect.left < -1) cut.push(`${named(element)} is past the edge`)
        else if (clips && !meant && element.scrollWidth > element.clientWidth + 1)
          cut.push(`${named(element)} is cut off`)
        const control = element.matches(
          'button, input, select, textarea, [role=radio], [role=checkbox], a[href]',
        )
        // A link inside a sentence is as tall as its line; one on its own is a button.
        const inWords = element.matches('a') && style.display === 'inline'
        if (touch && control && !inWords && (rect.height < tap - 0.5 || rect.width < tap - 0.5)) {
          small.push(`${named(element)} ${Math.round(rect.width)}x${Math.round(rect.height)}`)
        }
      }
      return {
        found: Boolean(box),
        sideways: document.documentElement.scrollWidth > window.innerWidth,
        cut,
        small,
      }
    },
    { root, touch, tap: TAP },
  )
}

/** One line for a view that is right, or what is wrong with it. */
function report(at, fit, problems) {
  const wrong = [
    ...(fit.found ? [] : ["it isn't there"]),
    ...(fit.sideways ? ['it scrolls sideways'] : []),
    ...fit.cut.slice(0, 3),
    ...fit.small.slice(0, 4).map((words) => `under ${TAP.toString()}px: ${words}`),
    ...problems.splice(0),
  ]
  check(wrong.length === 0, `${at}${wrong.length > 0 ? `: ${wrong.join('; ')}` : ''}`)
}

const sizeWords = ({ width, height }) => `${width.toString()}x${height.toString()}`

/** How readable the words of each of these parts are: the smallest ratio of any that is there. */
function contrastOf(page, selectors) {
  return page.evaluate((selectors) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const context = canvas.getContext('2d', { willReadFrequently: true })
    const rgba = (colour) => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = colour
      context.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data
      return [r, g, b, a / 255]
    }
    const over = (top, under) => [
      ...[0, 1, 2].map((at) => top[at] * top[3] + under[at] * (1 - top[3])),
      1,
    ]
    const light = (colour) => {
      const [r, g, b] = colour.slice(0, 3).map((value) => {
        const share = value / 255
        return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const ratioOf = (element) => {
      const layers = []
      for (let at = element; at; at = at.parentElement) {
        const colour = rgba(getComputedStyle(at).backgroundColor)
        if (colour[3] > 0) layers.push(colour)
        if (colour[3] === 1) break
      }
      const back = layers.reverse().reduce((seen, layer) => over(layer, seen), [255, 255, 255, 1])
      const front = over(rgba(getComputedStyle(element).color), back)
      const [high, low] = [light(front), light(back)].sort((a, b) => b - a)
      return Math.round(((high + 0.05) / (low + 0.05)) * 100) / 100
    }
    return selectors.map((selector) => {
      const ratios = [...document.querySelectorAll(selector)].map(ratioOf)
      return { selector, ratio: ratios.length > 0 ? Math.min(...ratios) : null }
    })
  }, selectors)
}

// --- 1. Each look and time at each size, in light and in dark --------------------------------------

async function views() {
  for (const size of SIZES) {
    for (const dark of [false, true]) {
      const page = await newPage(size, { dark })
      await open(page)
      for (const look of LOOKS) {
        await choose(page, look)
        for (const time of TIMES) {
          await choose(page, time)
          await settled(page, look)
          const name = `${look}, ${time}, ${sizeWords(size)}${dark ? ', dark' : ''}`
          report(name, await measure(page, '#page', size.touch), page.problems)
          await shot(page, name.toLowerCase().replace(/[^a-z0-9]+/g, '-'))
        }
      }
      await page.close()
    }
  }
}

// --- 2. The same numbers everywhere ----------------------------------------------------------------

/** The line at the top, as words. */
const topLine = async (page) =>
  ((await page.locator('[data-slot=at-a-glance]').innerText()) ?? '').replace(/\s+/g, ' ')

async function facts() {
  for (const dark of [false, true]) {
    const at = `the facts${dark ? ', dark' : ''}`
    const page = await newPage(LAPTOP, { dark })
    await open(page, 'calendar?look=board&time=week')
    await settled(page, 'Board')
    const { top } = mx.rangeOf(MEETINGS, {})
    const counts = await page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll('[data-slot=board-list]')].map((list) => [
          list.getAttribute('data-list'),
          Number(list.querySelector('h3 [aria-hidden]')?.textContent ?? 'NaN'),
        ]),
      ),
    )
    const line = await topLine(page)
    check(
      counts.to_prepare === top.pre_reads_missing &&
        counts.needs_follow_up === top.follow_ups_waiting,
      `${at}: Board counts ${JSON.stringify(counts)}, and the server says ${top.pre_reads_missing.toString()} to prepare and ${top.follow_ups_waiting.toString()} to follow up`,
    )
    check(
      [top.this_week, top.pre_reads_missing, top.follow_ups_waiting].every((count) =>
        line.includes(count.toString()),
      ),
      `${at}: the line at the top says the same ("${line}")`,
    )
    await choose(page, 'Table')
    await settled(page, 'Table')
    for (const [filter, count] of [
      ['Needs a pre-read', top.pre_reads_missing],
      ['Needs follow-up', top.follow_ups_waiting],
    ]) {
      await page.getByRole('button', { name: filter }).click()
      await page.waitForTimeout(300)
      const rows = await page.locator('[data-slot=table-view] tbody tr').count()
      check(rows === count, `${at}: Table's "${filter}" has ${rows.toString()} rows`)
    }
    const words = await contrastOf(page, [
      '[data-slot=at-a-glance] *',
      '[data-slot=table-view] td',
      '[data-slot=table-view] th',
      '[data-slot=meeting-step]',
    ])
    check(
      words.every((one) => one.ratio === null || one.ratio >= CONTRAST),
      `${at}: the words are readable (${words.map((one) => (one.ratio ?? 'none').toString()).join(', ')} to 1)`,
    )
    await page.close()
  }
}

// --- 3. From one look to another -------------------------------------------------------------------

/** From the press to the frame after the other look is on the page, in milliseconds. */
function switchLook(page, name, part) {
  return page.evaluate(
    async ({ name, part }) => {
      const radio = [...document.querySelectorAll('[role=radio]')].find((one) =>
        one.textContent?.startsWith(name),
      )
      const start = performance.now()
      radio.click()
      await new Promise((done) => {
        const look = () => {
          if (document.querySelector(part)) requestAnimationFrame(() => done())
          else requestAnimationFrame(look)
        }
        requestAnimationFrame(look)
      })
      return performance.now() - start
    },
    { name, part },
  )
}

async function switches() {
  const state = {}
  const page = await newPage(LAPTOP, { state })
  await open(page)
  await settled(page, 'Calendar')
  // The other looks' code comes while the page is quiet. None of them has been drawn yet, so the
  // first time of each is its first in this visit.
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(500)
  const before = state.calls
  const times = { Table: [], Board: [], Calendar: [] }
  for (let round = 0; round < 3; round += 1) {
    for (const look of ['Table', 'Board', 'Calendar']) {
      times[look].push(Math.round(await switchLook(page, look, PARTS[look])))
      await page.waitForTimeout(250)
    }
  }
  const words = Object.entries(times)
    .map(([look, ms]) => `${look} ${ms.join(', ')}`)
    .join('; ')
  if (BUILT) {
    check(
      Object.values(times).every((ms) => Math.max(...ms) <= SWITCH_MS),
      `a switch of look, in milliseconds: ${words}`,
    )
  } else console.log(`      a switch of look, in milliseconds (not checked without DIST): ${words}`)
  check(state.calls === before, 'a switch of look asks for nothing')
  await page.close()
}

// --- 4. The keyboard -------------------------------------------------------------------------------

async function keys() {
  const page = await newPage(LAPTOP)
  await open(page)
  await settled(page, 'Calendar')
  const chosen = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('[role=radio][aria-checked=true]')].map((one) =>
        (one.textContent ?? '').replace(/[A-Z]$/, ''),
      ),
    )
  const pressed = []
  for (const key of ['d', 'm', 'w']) {
    await page.keyboard.press(key)
    await page.waitForTimeout(200)
    pressed.push((await chosen())[1])
  }
  check(
    pressed.join() === 'Day,Month,Week',
    `by keyboard: D, M and W set the time (${pressed.join(', ')})`,
  )
  const days = () => page.locator('#calendar-days .sr-only').textContent()
  const thisWeek = await days()
  await page.getByRole('button', { name: 'Next week' }).click()
  await page.waitForTimeout(300)
  const nextWeek = await days()
  await page.keyboard.press('t')
  await page.waitForTimeout(300)
  check(
    nextWeek !== thisWeek && (await days()) === thisWeek,
    `by keyboard: T goes back to this week (from ${nextWeek ?? ''} to ${(await days()) ?? ''})`,
  )
  await page.keyboard.press('n')
  const card = page.getByRole('dialog')
  await card.waitFor()
  await page.keyboard.press('Escape')
  await card.waitFor({ state: 'detached' })
  check(true, 'by keyboard: N opens the booking card, and Escape closes it')

  for (const look of ['Table', 'Board']) {
    await choose(page, look)
    await settled(page, look)
    await page.getByRole('heading', { level: 1, name: 'Calendar' }).click()
    const here = () =>
      page.evaluate(() => {
        const element = document.activeElement
        const style = element ? getComputedStyle(element) : null
        return {
          name: (element?.getAttribute('aria-label') ?? element?.textContent ?? '').trim(),
          inLook: Boolean(element?.closest('[data-slot=table-view], [data-slot=board-view]')),
          ring: Boolean(element?.matches(':focus-visible')) && style?.outlineStyle !== 'none',
        }
      })
    await page.keyboard.press('j')
    const first = await here()
    await page.keyboard.press('j')
    const second = await here()
    await page.keyboard.press('k')
    const back = await here()
    check(
      first.inLook && second.inLook && first.name !== second.name && back.name === first.name,
      `by keyboard, ${look}: J goes to the next meeting and K back ("${first.name.slice(0, 40)}", "${second.name.slice(0, 40)}")`,
    )
    check(first.ring && second.ring, `by keyboard, ${look}: the meeting with the focus has a ring`)
    await page.keyboard.press('Enter')
    await card.waitFor()
    await page.waitForTimeout(300)
    await page.keyboard.press('Escape')
    await card.waitFor({ state: 'detached' })
    await page.waitForTimeout(200)
    const after = await here()
    check(
      after.name === first.name,
      `by keyboard, ${look}: Enter opens it, and Escape comes back to it ("${after.name.slice(0, 40)}")`,
    )
  }
  check(page.problems.length === 0, `by keyboard: no error ${page.problems.join('; ')}`)
  await page.close()
}

// --- 5. What opens over the looks ------------------------------------------------------------------

async function panels() {
  for (const size of [LAPTOP, PHONE]) {
    for (const dark of [false, true]) {
      const at = `a held meeting, ${sizeWords(size)}${dark ? ', dark' : ''}`
      const page = await newPage(size, { dark })
      await open(page, `calendar?meeting=${encodeURIComponent(mx.LOGISTICS_MONDAY.key)}`)
      const email = page.getByRole('dialog').getByRole('region', { name: 'Thank-you email' })
      await email.waitFor()
      await page.waitForTimeout(700)
      const written = await email.getByRole('textbox', { name: 'Subject' }).inputValue()
      check(written === EMAIL.subject, `${at}: its panel has my thank-you email`)
      report(at, await measure(page, '[role=dialog]', size.touch), page.problems)
      await shot(page, `panel-email-${sizeWords(size)}${dark ? '-dark' : ''}`.replace(/ /g, '-'))
      await page.close()
    }
    for (const look of LOOKS) {
      const at = `${look}, ${sizeWords(size)}`
      const page = await newPage(size)
      await open(page, `calendar?look=${look.toLowerCase()}&time=week`)
      await settled(page, look)
      const address = () => page.evaluate(() => window.location.pathname + window.location.search)
      const before = await address()
      // The router's own count of the browser's history.
      const place = () => page.evaluate(() => window.history.state?.idx)
      const start = await place()
      const box = page.getByRole('dialog')
      const openers = {
        'a meeting': page.locator(MEETING_IN[size.touch ? 'phone' : 'laptop'][look]).first(),
        'the Summary': page.getByRole('button', { name: 'Summary' }),
      }
      for (const [name, opener] of Object.entries(openers)) {
        await opener.click()
        await box.waitFor()
        await page.waitForTimeout(700)
        report(`${at}: ${name}`, await measure(page, '[role=dialog]', size.touch), page.problems)
        await shot(page, `panel-${at} ${name}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'))
        // A meeting's own card on the calendar is no panel: it has no step in the history.
        if (size.touch || look !== 'Calendar' || name !== 'a meeting') {
          await page.goBack()
          await box.waitFor({ state: 'detached' })
          check((await address()) === before, `${at}: Back closes ${name}, and stays on the page`)
          await opener.click()
          await box.waitFor()
          await page.waitForTimeout(400)
        }
        // A meeting's own card on the calendar has no Close: a press outside it, or Escape, does it.
        const close = box.getByRole('button', { name: 'Close' }).first()
        if ((await close.count()) > 0) await close.click()
        else {
          await page.keyboard.press('Escape')
          await page.waitForTimeout(400)
          // A tooltip that opened with the card takes the first press for itself.
          const once = (await box.count()) === 0
          check(once, `${at}: one Escape closes ${name}`)
          if (!once) await page.keyboard.press('Escape')
        }
        await box.waitFor({ state: 'detached' })
        await page.waitForTimeout(300)
        check(
          (await address()) === before && (await place()) === start,
          `${at}: closing ${name} leaves the address as it was, and no step behind it`,
        )
      }
      await page.close()
    }
  }
}

// --- 6. Links and reloads --------------------------------------------------------------------------

async function links() {
  const page = await newPage(LAPTOP)
  const seen = async () =>
    page.evaluate(() => ({
      on: [...document.querySelectorAll('[role=radio][aria-checked=true]')]
        .slice(0, 2)
        .map((one) => (one.textContent ?? '').replace(/[A-Z]$/, '')),
      days: document.querySelector('#calendar-days .sr-only')?.textContent ?? '',
    }))
  for (const [address, look, expected] of [
    ['calendar?look=table&time=month&month=2027-01', 'Table', ['Table', 'Month', 'January 2027']],
    [
      'calendar?look=board&time=day&day=2026-12-10',
      'Board',
      ['Board', 'Day', 'Thursday 10 December 2026'],
    ],
    ['calendar?week=2026-12-14', 'Calendar', ['Calendar', 'Week', '14 to 20 December 2026']],
  ]) {
    await open(page, address)
    await settled(page, look)
    const first = await seen()
    await page.reload()
    await settled(page, look)
    const again = await seen()
    check(
      [...first.on, first.days].join() === expected.join() &&
        JSON.stringify(again) === JSON.stringify(first),
      `a link to ${address} opens ${[...first.on, first.days].join(', ')}, also after a reload`,
    )
  }
  // The browser keeps the last choice, and a plain address opens on it. A shared link isn't one.
  await open(page)
  await settled(page, 'Calendar')
  await choose(page, 'Board')
  await settled(page, 'Board')
  await choose(page, 'Month')
  await settled(page, 'Board')
  await open(page)
  await settled(page, 'Board')
  check(
    (await seen()).on.join() === 'Board,Month',
    `a plain address opens on the last choice (${(await seen()).on.join(', ')})`,
  )
  await page.close()
}

// --- 7. Without Outlook, the tick, or any meeting --------------------------------------------------

async function without() {
  for (const size of [LAPTOP, PHONE]) {
    const at = sizeWords(size)
    const page = await newPage(size, {
      state: { connection: fx.NOT_CONNECTED, week: fx.noWeek('not_connected') },
    })
    for (const look of LOOKS) {
      await open(page, `calendar?look=${look.toLowerCase()}&time=week`)
      await settled(page, look)
      const meetings = await page.getByText('Sample Logistics').count()
      const connect = await page.getByRole('button', { name: /^Connect Outlook/ }).count()
      const book = await page.getByRole('button', { name: /^Book a meeting/ }).count()
      check(
        meetings > 0 && connect === 1 && book === 0,
        `no Outlook, ${look}, ${at}: client meetings show, with Connect Outlook and nothing to book with`,
      )
      report(`no Outlook, ${look}, ${at}`, await measure(page, '#page', size.touch), page.problems)
      await shot(page, `no-outlook-${look.toLowerCase()}-${size.width.toString()}`)
    }
    await page.close()

    const none = await newPage(size, { state: { meetings: [] } })
    for (const look of ['Table', 'Board']) {
      await open(none, `calendar?look=${look.toLowerCase()}&time=week`)
      await settled(none, look)
      const words = (await none.locator(PARTS[look]).innerText()).replace(/\s+/g, ' ')
      const book = await none.getByRole('button', { name: /^Book a meeting/ }).count()
      // Board says it list by list, and a phone shows one list at a time.
      const empty =
        look === 'Table'
          ? ['No client meetings this week']
          : ['Nothing to prepare', 'Nothing ready yet', 'No follow-ups waiting'].slice(
              0,
              size.touch ? 1 : 3,
            )
      check(
        empty.every((one) => words.includes(one)) && book >= 1,
        `no meetings, ${look}, ${at}: it says so, and a meeting can be booked ("${words.slice(0, 120)}")`,
      )
      report(`no meetings, ${look}, ${at}`, await measure(none, '#page', size.touch), none.problems)
      await shot(none, `no-meetings-${look.toLowerCase()}-${size.width.toString()}`)
    }
    await none.close()

    const noTick = await newPage(size, { state: { features: ['calendar.book'] } })
    await open(noTick, 'calendar?look=board&time=week')
    await settled(noTick, 'Calendar')
    const offered = await noTick.evaluate(() =>
      [...document.querySelectorAll('[role=radio]')].map((one) => one.textContent ?? ''),
    )
    const extras =
      (await noTick.locator('[data-slot=at-a-glance]').count()) +
      (await noTick.getByRole('button', { name: 'Summary' }).count())
    check(
      offered.length === 3 && extras === 0,
      `no Meetings tick, ${at}: only the Calendar look, with no line at the top and no Summary (${offered.join(', ')})`,
    )
    report(`no Meetings tick, ${at}`, await measure(noTick, '#page', size.touch), noTick.problems)
    await shot(noTick, `no-meetings-tick-${size.width.toString()}`)
    await noTick.close()
  }
}

const PART_LIST = { views, facts, switch: switches, keys, panels, links, without }
try {
  for (const [name, run] of Object.entries(PART_LIST)) {
    if (ONLY && !ONLY.includes(name)) continue
    console.log(`\n${name}`)
    await run()
  }
} finally {
  await browser.close()
  if (BUILT) await site.close()
  await source.close()
}

if (failures.length > 0) {
  console.log(`\n${failures.length.toString()} check(s) failed.`)
  for (const failure of failures) console.log(`  ${failure}`)
  process.exitCode = 1
} else {
  console.log('\nAll checks passed.')
}
