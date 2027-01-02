/**
 * PLAN-V35 T6-9's browser check: the Calendar tab's week view, Calendar on Home and in the
 * profile menu, on a laptop and on a phone, in light and in dark. Since PLAN-V41 T2-2 also its
 * three times, with client meetings on them.
 *
 *   node scripts/calendar-week.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/calendar-week.js   # and a screenshot of each step there
 *   DIST=/a/built/site node scripts/calendar-week.js   # the site as `vite build` made it, and how
 *                                                      # long a switch takes
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here,
 * from the tests' week, `src/apps/calendar/fixtures.ts`), on the tests' day and time (Tuesday 8
 * December 2026, 10:15 am Melbourne time), opens /calendar in Chromium, and checks:
 *
 * 1. at 1440 by 900 and 1280 by 800, in light and in dark: the week's heading, its seven days,
 *    every event, today's date marked and the line for now in today's column; two events at the
 *    same time side by side; the grid open on the working day, with the 10:00 am meeting in view;
 *    the grid in the same place and of the same size while the week loads, once it has loaded and
 *    in the next week (nothing on the page moves); the page with no scroll of its own; nothing
 *    sideways or cut off; and the words on an event, on the day marked today and on the page
 *    readable against what is behind them (4.5 to 1);
 * 2. by keyboard, at 1440 by 900: Tab reaches the week's buttons, the grid, each day's "Book", then
 *    each event in order, with a ring to see where it is; J and K move between events; Enter opens
 *    an event's card and Escape closes it, back on the event; the arrow keys scroll the grid;
 * 3. on a phone (390 by 844), in light and in dark: a list a day and no grid, every word on
 *    screen, nothing sideways or cut off, every button at least 44px each way;
 * 4. each state, on a laptop and on a phone: not connected (the Connect prompt, one Navy button),
 *    sign in again, off (no button), Outlook not answering (Try again loads the week), and the
 *    note after a sign-in that was stopped;
 * 5. Outlook on Perth time in a Melbourne browser: the page says which zone the times are in;
 * 6. Home at 1440 by 900: the Calendar card with today's events, of the same size loading and
 *    loaded; Home on a phone: Calendar's row with its line;
 * 7. the profile menu: "Connect Outlook calendar" for someone not connected; who is connected,
 *    and Disconnect, which asks first and says when it is done;
 * 8. for someone with the Meetings tick (PLAN-V41 T2-2), at 1440 by 900 and 1280 by 800, in light
 *    and in dark: Day, Week and Month in the same box, each on one screen, with each client
 *    meeting's step in words and readable; a switch between Day and Week asks for nothing, and takes
 *    0.1 seconds at most (checked only with DIST: the site as Vite serves it here is slower, and it
 *    needs a computer with nothing else to do); "+2 more" opens its day; and the same without
 *    Outlook, with its line.
 *    Then the lists by day at 768, 390 and 360 wide: nothing sideways, and every button 44px.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. Nothing is sent
 * anywhere: an API call it doesn't know gets a 404 here, the dev server's own `/api` proxy points
 * at a closed port while it runs, and Connect is never pressed. Made-up names only.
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
const LAPTOP = { width: 1440, height: 900 }
const SMALL_LAPTOP = { width: 1280, height: 800 }
const PHONE = { width: 390, height: 844 }
const SMALL_PHONE = { width: 360, height: 740 }
const TABLET = { width: 768, height: 1024 }
/** A switch on the page, from the press to the picture, in milliseconds (PLAN-V41 "Speed"). */
const SWITCH_MS = 100
/** A fingertip's room, each way (DESIGN.md "Touch"). */
const TAP = 44
/** Words against what is behind them (DESIGN.md "Accessibility"). */
const CONTRAST = 4.5
const NOW = new Date('2026-12-08T10:15:00+11:00')
const MELBOURNE = { timezoneId: 'Australia/Melbourne', locale: 'en-AU' }
const NORTHWIND = /^Northwind fit-out meeting/

// Any call that slips past the page's routes fails at once, and never reaches a backend.
process.env.API_PROXY_TARGET = 'http://127.0.0.1:9'

const failures = []
function check(ok, words) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${words}`)
  if (!ok) failures.push(words)
}

// The made-up answers are read from the source. With DIST this one serves no page.
const where = { host: '127.0.0.1', port: 5335, strictPort: false }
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
const base = site.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5335/'
const fx = await source.ssrLoadModule('/src/apps/calendar/fixtures.ts')
const mx = await source.ssrLoadModule('/src/apps/calendar/fixtures-meetings.ts')

/** The ticks of someone who has client meetings on Calendar too. */
const WITH_MEETINGS = [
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
    apps: ['calendar', 'companies'],
    features: ['calendar.book', 'companies.companies'],
  },
  session: null,
  platform_admin_name: 'Pat Sample',
  first_sign_in: false,
}

/** A long title, a long place and a long client, so the boxes' and rows' wrapping is checked too. */
const LONG = fx.event({
  id: 'e-long',
  title: 'Workplace strategy workshop with the facilities and finance teams',
  starts_at: '2026-12-09T03:00:00Z', // Wednesday 2:00 to 3:30 pm
  ends_at: '2026-12-09T04:30:00Z',
  place: 'Sample Logistics Pty Ltd, Level 12, 100 Sample Street, Melbourne',
  booked_here: true,
  booking_id: '0b0b0b0b-1111-2222-3333-444444444444',
  company_name: 'Sample Logistics Pty Ltd',
})
const WEEK = fx.weekOut([...fx.EVENTS, LONG])

/** A busy Thursday: five client meetings, so a month has "+2 more" on that day. */
const MEETINGS = [
  ...mx.MEETINGS,
  ...[1, 2, 4, 5].map((hour) =>
    mx.clientMeeting({
      key: `meeting:95${hour.toString().padStart(2, '0')}`,
      title: `Fit-out questions ${hour.toString()}`,
      starts_at: `2026-12-10T0${hour.toString()}:00:00Z`,
      ends_at: `2026-12-10T0${hour.toString()}:30:00Z`,
      company_name: hour % 2 === 0 ? 'Sample Logistics' : 'Sample Health',
    }),
  ),
]

/**
 * The fake backend. `state` can change between requests: `week` (an answer, or a function of the
 * week asked for), `connection`, and `hold` (a promise the week waits for, to see it loading).
 */
function answerWith(state) {
  return async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const method = request.method()
    const json = (body, status = 200) =>
      route.fulfill({
        status,
        contentType: status >= 400 ? 'application/problem+json' : 'application/json',
        body: JSON.stringify(body),
      })
    state.calls =
      (state.calls ?? 0) + (path.startsWith('/calendar/week') || path.includes('/range') ? 1 : 0)
    if (path === '/auth/me') {
      return json(state.features ? { ...ME, user: { ...ME.user, features: state.features } } : ME)
    }
    if (path === '/calendar/connection') {
      if (method === 'DELETE') {
        state.connection = fx.NOT_CONNECTED
        state.week = fx.noWeek('not_connected')
        state.deleted = (state.deleted ?? 0) + 1
        return json(fx.NOT_CONNECTED)
      }
      return json(state.connection ?? fx.connectionOut())
    }
    if (path === '/calendar/week') {
      if (state.hold) await state.hold
      const start = url.searchParams.get('start')
      const week = typeof state.week === 'function' ? state.week(start) : (state.week ?? WEEK)
      if (week === 'down') {
        return json(
          {
            title: "Outlook didn't answer",
            status: 503,
            detail: "Outlook didn't answer just now. Try again in a minute.",
            code: 'outlook_unavailable',
            request_id: 'T6',
          },
          503,
        )
      }
      const days = Number(url.searchParams.get('days') ?? 7)
      if (
        typeof state.week !== 'function' &&
        ((start !== null && start !== fx.THIS_MONDAY) || days !== 7)
      ) {
        const other = fx.weekOut(
          [],
          { state: week.state, error: week.error, time_zone: week.time_zone },
          start ?? undefined,
          days,
        )
        return json({
          ...other,
          events: week.events.filter(
            (event) => event.starts_at < other.ends_at && event.ends_at > other.starts_at,
          ),
        })
      }
      return json(week)
    }
    if (path === '/companies/meetings/range') {
      if (state.hold) await state.hold
      return json(
        mx.rangeOf(state.meetings ?? MEETINGS, {
          start: url.searchParams.get('start'),
          days: Number(url.searchParams.get('days') ?? 7),
          who: url.searchParams.get('who') ?? 'mine',
        }),
      )
    }
    return json(
      {
        title: 'Not found',
        status: 404,
        detail: 'Not in this check.',
        code: null,
        request_id: 'T6',
      },
      404,
    )
  }
}

async function newPage(browser, size, { dark = false, phone = false, state = {} } = {}) {
  const page = await browser.newPage({
    ...MELBOURNE,
    viewport: size,
    colorScheme: dark ? 'dark' : 'light',
    isMobile: phone,
    hasTouch: phone,
  })
  if (dark) {
    await page.addInitScript(() => {
      window.localStorage.setItem('lead-finder-theme', 'dark')
    })
  }
  await page.route('**/api/v1/**', answerWith(state))
  await page.clock.setFixedTime(NOW)
  return page
}

/** What scrolls sideways or is cut off inside `root`, and every control under 44px (a phone). */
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
        // Words kept for a screen reader only at this width (a 1px box) are not cut off.
        if (style.position === 'absolute' && rect.width <= 1 && rect.height <= 1) continue
        const clips = ['hidden', 'clip'].includes(style.overflowX)
        // An event's box cuts its words on purpose: all of them are in its name and its card.
        const truncates = style.textOverflow === 'ellipsis' || element.closest('[title]')
        if (rect.right > width + 1 || rect.left < -1)
          cut.push(`${named(element)} runs past the edge`)
        else if (clips && !truncates && element.scrollWidth > element.clientWidth + 1)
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
  check(fit.found, `${at}: the page is there`)
  check(!fit.sideways, `${at}: nothing scrolls sideways`)
  check(fit.cut.length === 0, `${at}: nothing is cut off ${fit.cut.slice(0, 3).join('; ')}`)
  if (taps) {
    check(
      fit.small.length === 0,
      `${at}: every control is at least ${TAP.toString()}px each way ${fit.small.slice(0, 4).join('; ')}`,
    )
  }
}

/** Where a part is once it is still: a card glides in, for longer on a busy computer. */
async function stillBox(part) {
  let last = await part.boundingBox()
  for (let tries = 0; tries < 20; tries += 1) {
    await part.page().waitForTimeout(300)
    const now = await part.boundingBox()
    if (same(last, now)) break
    last = now
  }
  return last
}

async function shot(page, name, whole = true) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: whole })
}

/** Where a part is on the page, rounded, or null when it isn't there. */
function boxOf(page, selector) {
  return page.evaluate((selector) => {
    const element = document.querySelector(selector)
    if (!element) return null
    const rect = element.getBoundingClientRect()
    return {
      x: Math.round(rect.x),
      y: Math.round(rect.y + window.scrollY),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    }
  }, selector)
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const words = (box) =>
  box
    ? `${box.width.toString()}x${box.height.toString()} at ${box.x.toString()},${box.y.toString()}`
    : 'none'

/**
 * How readable each of these parts' words are against what is behind them: the smallest ratio of
 * a part's own colour to the first solid colour behind it. The browser paints each colour, so
 * any way of writing a colour is read the same.
 */
function contrastOf(page, selectors) {
  return page.evaluate((selectors) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    const context = canvas.getContext('2d', { willReadFrequently: true })
    const rgba = (colour) => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = colour
      context.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data
      return { r, g, b, a: a / 255 }
    }
    const over = (top, under) => ({
      r: top.r * top.a + under.r * (1 - top.a),
      g: top.g * top.a + under.g * (1 - top.a),
      b: top.b * top.a + under.b * (1 - top.a),
      a: 1,
    })
    const light = ({ r, g, b }) => {
      const part = (value) => {
        const share = value / 255
        return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4
      }
      return 0.2126 * part(r) + 0.7152 * part(g) + 0.0722 * part(b)
    }
    /** What is behind an element: its own and its parents' colours, laid over each other. */
    const behind = (element) => {
      const layers = []
      for (let at = element; at; at = at.parentElement) {
        const colour = rgba(getComputedStyle(at).backgroundColor)
        if (colour.a > 0) layers.push(colour)
        if (colour.a === 1) break
      }
      let seen = { r: 255, g: 255, b: 255, a: 1 }
      for (const layer of layers.reverse()) seen = over(layer, seen)
      return seen
    }
    return selectors.map((selector) => {
      const element = document.querySelector(selector)
      if (!element) return { selector, ratio: null }
      const back = behind(element)
      const front = over(rgba(getComputedStyle(element).color), back)
      const [high, low] = [light(front), light(back)].sort((a, b) => b - a)
      return { selector, ratio: Math.round(((high + 0.05) / (low + 0.05)) * 100) / 100 }
    })
  }, selectors)
}

async function openCalendar(page, path = 'calendar') {
  await page.goto(`${base}${path}`)
  await page.getByRole('heading', { level: 1, name: 'Calendar' }).waitFor({ timeout: 30_000 })
  // The splash plays over the page as the website opens, then lifts away.
  await page.locator('#splash').waitFor({ state: 'detached', timeout: 30_000 })
}

/** The days on the screen, in whole words, as a screen reader hears them. */
const DAYS = '#calendar-days'

/** The grid's checks at one size, in light or in dark. */
async function gridAt(browser, size, dark) {
  const at = `at ${size.width.toString()}x${size.height.toString()}${dark ? ', dark' : ''}`
  let release
  const state = {
    hold: new Promise((done) => {
      release = done
    }),
  }
  const page = await newPage(browser, size, { dark, state })
  await openCalendar(page)

  // --- While the week loads: the grid's own shape -----------------------------------------------
  const grid = page.locator('[data-slot=week-grid]')
  await grid.waitFor()
  await page.waitForTimeout(400)
  const loading = {
    grid: await boxOf(page, '[data-slot=week-grid]'),
    title: await boxOf(page, DAYS),
    busy: await grid.getAttribute('aria-busy'),
    blocks: await page.locator('[data-slot=pending-block]').count(),
  }
  check(
    loading.busy === 'true' && loading.blocks > 0,
    `${at}: while the week loads, the grid's own shape shows with still grey blocks (${loading.blocks.toString()})`,
  )
  await shot(page, `calendar-${size.width.toString()}${dark ? '-dark' : ''}-loading`)
  state.hold = null
  release()

  // --- The week ---------------------------------------------------------------------------------
  await page.getByRole('button', { name: NORTHWIND }).waitFor({ timeout: 30_000 })
  await page.waitForTimeout(300)
  const loaded = {
    grid: await boxOf(page, '[data-slot=week-grid]'),
    title: await boxOf(page, DAYS),
  }
  check(
    same(loading.grid, loaded.grid) && same(loading.title, loaded.title),
    `${at}: nothing moved when the week came (the grid is ${words(loaded.grid)}, and was ${words(loading.grid)})`,
  )
  const seen = await page.evaluate(() => {
    const scroller = document.querySelector('[data-slot=week-grid]')
    const frame = scroller.getBoundingClientRect()
    const head = scroller.querySelector('.sticky').getBoundingClientRect()
    const rectOf = (name) => {
      const button = [...document.querySelectorAll('[data-calendar-event]')].find((item) =>
        (item.getAttribute('aria-label') ?? '').startsWith(name),
      )
      return button ? button.getBoundingClientRect() : null
    }
    const northwind = rectOf('Northwind fit-out meeting')
    const review = rectOf('Design review')
    const line = document.querySelector('[data-slot=now-line]')
    return {
      title: document.querySelector('#calendar-days .sr-only')?.textContent,
      days: scroller.querySelectorAll('h3').length,
      events: document.querySelectorAll('[data-calendar-event]').length,
      today: [...document.querySelectorAll('[data-today]')].map((node) => node.textContent),
      nowDay: line?.closest('[data-day]')?.getAttribute('data-day') ?? null,
      scrollTop: scroller.scrollTop,
      inView:
        northwind !== null && northwind.top >= head.bottom - 1 && northwind.bottom <= frame.bottom,
      sideBySide:
        northwind !== null &&
        review !== null &&
        northwind.right <= review.left + 1 &&
        Math.abs(northwind.width - review.width) < 2 &&
        review.top > northwind.top &&
        review.top < northwind.bottom,
      pageScrolls: document.documentElement.scrollHeight > window.innerHeight + 1,
      legend: [...document.querySelectorAll('[data-mark]')].map((node) =>
        node.getAttribute('data-mark'),
      ),
    }
  })
  check(
    seen.title === '7 to 13 December 2026' && seen.days === 7 && seen.events === 8,
    `${at}: the week's heading, its seven days and every event (${seen.title ?? 'none'}, ${seen.days.toString()} days, ${seen.events.toString()} events)`,
  )
  check(
    same(seen.today, ['8']) && seen.nowDay === '2026-12-08',
    `${at}: today's date is marked, and the line for now is in today's column (${seen.today.join(', ')}; ${seen.nowDay ?? 'none'})`,
  )
  check(seen.sideBySide, `${at}: two events at the same time sit side by side`)
  check(
    seen.scrollTop === 7 * 48 - 12 && seen.inView,
    `${at}: the grid opens an hour before the working day, with the 10:00 am meeting in view (scrolled ${seen.scrollTop.toString()}px)`,
  )
  check(!seen.pageScrolls, `${at}: the page has no scroll of its own: the week is on one screen`)
  check(
    same(seen.legend, ['booked', 'tentative', 'free']),
    `${at}: what each mark means is under the week (${seen.legend.join(', ')})`,
  )
  report(at, await measure(page, '#page', false), false)

  const contrast = await contrastOf(page, [
    '[data-calendar-event][data-booked]',
    '[data-calendar-event]:not([data-booked]):not([data-free]):not([data-tentative])',
    '[data-calendar-event][data-free]',
    '[data-calendar-event][data-tentative]',
    '[data-today]',
    DAYS,
    '[data-mark=booked]',
  ])
  const weak = contrast.filter((one) => one.ratio === null || one.ratio < CONTRAST)
  check(
    weak.length === 0,
    `${at}: the words on each kind of event, on today and under the week are readable (${contrast.map((one) => (one.ratio ?? 0).toString()).join(', ')} to 1)`,
  )
  await shot(page, `calendar-${size.width.toString()}${dark ? '-dark' : ''}`)

  // --- The next week: the same grid, empty ------------------------------------------------------
  await page.getByRole('button', { name: 'Next week' }).click()
  await page.getByRole('heading', { level: 2, name: '14 to 20 December 2026' }).waitFor()
  await page.getByText('Nothing in your Outlook this week.').waitFor()
  const next = {
    grid: await boxOf(page, '[data-slot=week-grid]'),
    title: await boxOf(page, DAYS),
  }
  check(
    same(next.grid, loaded.grid) && next.title?.y === loaded.title?.y,
    `${at}: the next week is in the same grid, in the same place (${words(next.grid)})`,
  )
  check(
    new URL(page.url()).searchParams.get('week') === '2026-12-14' &&
      (await page.locator('[data-today]').count()) === 0,
    `${at}: the week is in the address, and no day is marked today in another week`,
  )
  await shot(page, `calendar-${size.width.toString()}${dark ? '-dark' : ''}-empty`)
  await page.getByRole('button', { name: 'Today' }).click()
  await page.getByRole('button', { name: NORTHWIND }).waitFor()
  check(
    new URL(page.url()).search === '' &&
      (await page.getByRole('button', { name: 'Today' }).isDisabled()),
    `${at}: Today comes back, with a plain address`,
  )
  return page
}

/** The keyboard, through the week view. */
async function keyboard(page) {
  const at = 'by keyboard'
  // Tab starts from where the last press was: the page's title, above the week's buttons.
  await page.getByRole('heading', { level: 1, name: 'Calendar' }).click()
  const names = []
  let ringed = true
  for (let press = 0; press < 60; press += 1) {
    await page.keyboard.press('Tab')
    const here = await page.evaluate(() => {
      const element = document.activeElement
      if (!element || element === document.body) return null
      const style = getComputedStyle(element)
      return {
        name: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? '',
        event: element.hasAttribute('data-calendar-event'),
        inPage: Boolean(element.closest('#page')),
        ring: element.matches(':focus-visible') && style.outlineStyle !== 'none',
      }
    })
    if (!here?.inPage) continue
    names.push(here.name)
    if (here.event && !here.ring) ringed = false
    if (names.filter((name) => name.startsWith('Focus time')).length > 0) break
  }
  const order = [
    'Book a meeting',
    // The Time switch is one stop, on the time that is chosen.
    'Week',
    'Previous week',
    'Next week',
    'Sync',
    'Week of 7 to 13 December 2026, hour by hour',
    // Each day's own button, from today on (T2-10).
    'Book on Tuesday 8 December',
    'Book on Wednesday 9 December',
    'Book on Thursday 10 December',
    'Book on Friday 11 December',
    'Book on Saturday 12 December',
    'Book on Sunday 13 December',
    'Site visit day',
    'Team stand-up',
    'Northwind fit-out meeting',
    'Design review',
    'Call back Sample Logistics Pty Ltd',
    'Lunch with Pat Sample',
    'Workplace strategy workshop',
    'Focus time',
  ]
  const reached = order.every((name, index) => (names[index] ?? '').startsWith(name))
  check(
    reached && names.length === order.length,
    `${at}: Tab reaches the page's buttons, the grid, each day's Book, then each event in order (${names.map((name) => name.split(',')[0]).join(' > ')})`,
  )
  check(ringed, `${at}: each event shows a ring while it has the focus`)

  // J and K, from the last event back to the Northwind meeting.
  const focused = () =>
    page.evaluate(() => (document.activeElement?.getAttribute('aria-label') ?? '').split(',')[0])
  await page.keyboard.press('k')
  const back = await focused()
  await page.keyboard.press('j')
  const forward = await focused()
  check(
    back.startsWith('Workplace strategy workshop') && forward === 'Focus time',
    `${at}: K goes to the event before and J to the next (${back}; ${forward})`,
  )
  for (let press = 0; press < 5; press += 1) await page.keyboard.press('k')
  const onNorthwind = await focused()
  const visible = await page.evaluate(() => {
    const scroller = document.querySelector('[data-slot=week-grid]').getBoundingClientRect()
    const rect = document.activeElement.getBoundingClientRect()
    return rect.top >= scroller.top && rect.bottom <= scroller.bottom
  })
  check(
    onNorthwind === 'Northwind fit-out meeting' && visible,
    `${at}: the event with the focus is in view (${onNorthwind})`,
  )

  // Enter opens its card; Escape closes it, back on the event.
  await page.keyboard.press('Enter')
  const card = page.getByRole('dialog')
  await card.waitFor()
  const text = (await card.textContent()) ?? ''
  check(
    text.includes('Tuesday 8 December, 10:00 to 11:00 am') &&
      text.includes('Level 3, 1 Sample Street') &&
      text.includes('Booked here for Northwind'),
    `${at}: Enter opens the event's card, with when, where and who it was booked for`,
  )
  const cardFit = await page.evaluate(() => {
    const rect = document.querySelector('[role=dialog]').getBoundingClientRect()
    return rect.left >= 0 && rect.right <= window.innerWidth && rect.bottom <= window.innerHeight
  })
  check(cardFit, `${at}: the card is all on screen`)
  await shot(page, 'calendar-1440-card', false)
  await page.keyboard.press('Escape')
  await card.waitFor({ state: 'detached' })
  check(
    (await focused()) === 'Northwind fit-out meeting',
    `${at}: Escape closes the card, and the focus is back on the event`,
  )

  // The grid itself takes the focus, and the arrow keys scroll it.
  await page.locator('[data-slot=week-grid]').focus()
  const before = await page.evaluate(
    () => document.querySelector('[data-slot=week-grid]').scrollTop,
  )
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(300)
  const after = await page.evaluate(() => document.querySelector('[data-slot=week-grid]').scrollTop)
  check(
    after > before,
    `${at}: the arrow keys scroll the grid (${before.toString()} to ${after.toString()}px)`,
  )
}

/** How long a press takes to show: from the press to the second frame after what it changes. */
function switchTime(page, name) {
  return page.evaluate(async (name) => {
    const radio = [...document.querySelectorAll('[role=radio]')].find((one) =>
      one.textContent?.startsWith(name),
    )
    const start = performance.now()
    radio.click()
    await new Promise((done) => {
      const look = () => {
        if (radio.getAttribute('aria-checked') === 'true') requestAnimationFrame(() => done())
        else requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
    return performance.now() - start
  }, name)
}

/** Day, Week and Month with client meetings, at one laptop's size (PLAN-V41 T2-2). */
async function timesAt(browser, size, dark) {
  const at = `with client meetings, at ${size.width.toString()}x${size.height.toString()}${dark ? ', dark' : ''}`
  const tag = `${size.width.toString()}${dark ? '-dark' : ''}`
  let release
  const state = {
    features: WITH_MEETINGS,
    hold: new Promise((done) => {
      release = done
    }),
  }
  const page = await newPage(browser, size, { dark, state })
  const problems = []
  page.on('pageerror', (error) => problems.push(error.message))
  await openCalendar(page)
  await page.locator('[data-slot=week-grid]').waitFor()
  await page.waitForTimeout(400)
  const loading = await boxOf(page, '[data-slot=week-grid]')
  state.hold = null
  release()
  await page.locator('[data-calendar-event][data-step=to_prepare]').first().waitFor()
  await page.waitForTimeout(300)
  const week = await boxOf(page, '[data-slot=week-grid]')
  const oneScreen = () =>
    page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)
  check(
    same(loading, week) && (await oneScreen()),
    `${at}: the week is on one screen, in the box it loaded in (${words(week)}, and was ${words(loading)})`,
  )
  const steps = await page.evaluate(() =>
    [...document.querySelectorAll('[data-calendar-event][data-step]')].map((box) => ({
      step: box.getAttribute('data-step'),
      name: box.getAttribute('aria-label') ?? '',
    })),
  )
  const WORDS = {
    to_prepare: 'To prepare',
    ready: 'Ready',
    needs_follow_up: 'Needs follow-up',
    done: 'Done',
  }
  check(
    steps.length > 5 && steps.every(({ step, name }) => name.endsWith(WORDS[step] ?? '?')),
    `${at}: each client meeting says its step in words (${steps.length.toString()} of them)`,
  )
  const contrast = await contrastOf(
    page,
    Object.keys(WORDS).map((step) => `[data-calendar-event][data-step=${step}] span:last-child`),
  )
  check(
    contrast.every((one) => one.ratio !== null && one.ratio >= CONTRAST),
    `${at}: the step on each box is readable (${contrast.map((one) => (one.ratio ?? 0).toString()).join(', ')} to 1)`,
  )
  report(at, await measure(page, '#page', false), false)
  await shot(page, `calendar-meetings-${tag}-week`)

  // The same days are here already: nothing is asked for, and the picture changes at once.
  const before = state.calls
  const times = []
  for (const name of ['Day', 'Week', 'Day', 'Week', 'Day']) times.push(await switchTime(page, name))
  const day = await boxOf(page, '[data-slot=week-grid]')
  check(
    (BUILT === null || Math.max(...times) <= SWITCH_MS) && state.calls === before,
    `${at}: a switch between Day and Week takes ${times.map((ms) => Math.round(ms).toString()).join(', ')}ms${BUILT === null ? ' (not checked without DIST)' : ''}, and asks for nothing`,
  )
  check(
    same(day, week) && (await oneScreen()),
    `${at}: the day is in the same box, on one screen (${words(day)})`,
  )
  await shot(page, `calendar-meetings-${tag}-day`)

  await page.keyboard.press('m')
  await page.locator('[data-slot=month-grid]:not([aria-busy])').waitFor()
  await page.waitForTimeout(300)
  const month = await boxOf(page, '[data-slot=month-grid]')
  check(
    same(month, week) && (await oneScreen()),
    `${at}: the month is in the same box, on one screen (${words(month)})`,
  )
  const cells = await page.evaluate(() =>
    [...document.querySelectorAll('[data-slot=month-grid] li[data-day]')].map((cell) => ({
      day: cell.getAttribute('data-day'),
      lines: cell.querySelectorAll('ul > li').length,
      more: cell.querySelector('[data-slot=month-more]')?.textContent ?? null,
    })),
  )
  const thursday = cells.find((cell) => cell.day === '2026-12-10')
  check(
    cells.length === 35 && cells.every((cell) => cell.lines <= 3) && thursday?.lines === 3,
    `${at}: five weeks, and three events a day at most (${cells.length.toString()} days)`,
  )
  check(
    (thursday?.more ?? '').startsWith('+3 more'),
    `${at}: a busy day says how many more there are (${thursday?.more ?? 'nothing'})`,
  )
  report(`${at}, month`, await measure(page, '#page', false), false)
  await shot(page, `calendar-meetings-${tag}-month`)
  await page.locator('[data-slot=month-more]').first().click()
  await page.getByRole('heading', { level: 2, name: 'Thursday 10 December 2026' }).waitFor()
  check(
    new URL(page.url()).searchParams.get('day') === '2026-12-10',
    `${at}: "+3 more" opens that day, and the address says so`,
  )
  await shot(page, `calendar-meetings-${tag}-busy-day`)
  check(problems.length === 0, `${at}: nothing broke on the page ${problems.join('; ')}`)
  await page.close()

  // Without Outlook: client meetings and the one line, still on one screen.
  const without = await newPage(browser, size, {
    dark,
    state: {
      features: WITH_MEETINGS,
      connection: fx.NOT_CONNECTED,
      week: fx.noWeek('not_connected'),
    },
  })
  await openCalendar(without)
  await without.locator('[data-calendar-event][data-step=to_prepare]').first().waitFor()
  await without.waitForTimeout(300)
  const line = (await without.locator('[data-slot=calendar-line]').textContent()) ?? ''
  const navy = await without.locator('#page [data-slot=button][data-variant=default]').count()
  const scrolls = await without.evaluate(
    () => document.documentElement.scrollHeight > window.innerHeight + 1,
  )
  check(
    line === 'Connect Outlook to see the rest of your week.' && navy === 1 && !scrolls,
    `${at}, without Outlook: one line, one Navy button, and one screen ("${line}")`,
  )
  await shot(without, `calendar-meetings-${tag}-no-outlook`)
  await without.close()
}

/** The lists by day with client meetings, on a phone or a tablet (PLAN-V41 T2-2). */
async function listsAt(browser, size, dark) {
  const at = `with client meetings, ${size.width.toString()} wide${dark ? ', dark' : ''}`
  const page = await newPage(browser, size, {
    dark,
    phone: true,
    state: { features: WITH_MEETINGS },
  })
  for (const [time, name] of [
    ['week', '7 to 13 December 2026'],
    ['day', 'Tuesday 8 December 2026'],
    ['month', 'December 2026'],
  ]) {
    await openCalendar(page, `calendar?look=calendar&time=${time}`)
    await page.locator('ol[data-slot=week-list] li[data-step]').first().waitFor({ timeout: 30_000 })
    await page.waitForTimeout(300)
    const label = await page.locator('ol[data-slot=week-list]').getAttribute('aria-label')
    check(
      label === name && (await page.locator('[data-slot=month-grid]').count()) === 0,
      `${at}: ${time} is a list by day, and no grid (${label ?? 'none'})`,
    )
    report(`${at}, ${time}`, await measure(page, '#page', true), true)
    await shot(page, `calendar-meetings-${size.width.toString()}${dark ? '-dark' : ''}-${time}`)
  }
  await page.close()
}

/** A phone's list, in light or in dark. */
async function phoneAt(browser, dark) {
  const at = `on a phone${dark ? ', dark' : ''}`
  const page = await newPage(browser, PHONE, { dark, phone: true })
  await openCalendar(page)
  const list = page.locator('ol[data-slot=week-list]')
  await list.waitFor({ timeout: 30_000 })
  await page.waitForTimeout(300)
  const seen = await page.evaluate(() => {
    const list = document.querySelector('ol[data-slot=week-list]')
    const booked = list.querySelector('li[data-booked]')
    return {
      grid: Boolean(document.querySelector('[data-slot=week-grid]')),
      days: [...list.querySelectorAll('h3')].map((head) => head.firstElementChild?.textContent),
      today: [...list.querySelectorAll('[data-today]')].map(
        (mark) => mark.closest('h3')?.firstElementChild?.textContent,
      ),
      booked: booked?.textContent ?? '',
      rows: list.querySelectorAll('ul > li').length,
      empty: [...list.querySelectorAll('p')].map((line) => line.textContent),
    }
  })
  check(
    !seen.grid && seen.days.length === 7 && seen.days[0] === 'Monday 7 December',
    `${at}: a list a day, Monday first, and no grid (${seen.days.length.toString()} days)`,
  )
  check(
    same(seen.today, ['Tuesday 8 December']),
    `${at}: today is marked, in words (${seen.today.join(', ')})`,
  )
  check(
    seen.rows === 8 &&
      seen.booked.includes('10:00 to 11:00 am') &&
      seen.booked.includes('Level 3, 1 Sample Street') &&
      seen.booked.includes('Booked here') &&
      seen.booked.includes('for Northwind'),
    `${at}: every event is a row with its time, name, place and marks on screen (${seen.rows.toString()} rows)`,
  )
  check(
    seen.empty.includes('Nothing on Saturday.') && seen.empty.includes('Nothing on Sunday.'),
    `${at}: a day with nothing says so`,
  )
  report(at, await measure(page, '#page', true), true)
  const contrast = await contrastOf(page, [
    'ol[data-slot=week-list] li[data-booked] .text-accent-ink',
    'ol[data-slot=week-list] [data-today]',
    'ol[data-slot=week-list] ul > li .text-muted-foreground',
  ])
  const weak = contrast.filter((one) => one.ratio === null || one.ratio < CONTRAST)
  check(
    weak.length === 0,
    `${at}: "Booked here", today and the times are readable (${contrast.map((one) => (one.ratio ?? 0).toString()).join(', ')} to 1)`,
  )
  await shot(page, `calendar-phone${dark ? '-dark' : ''}`)
  await page.close()
}

/** One state of the tab, at one size. */
async function stateAt(browser, size, phone, name, state, look) {
  const at = `${phone ? 'on a phone' : `at ${size.width.toString()}x${size.height.toString()}`}, ${name}`
  const page = await newPage(browser, size, { phone, state })
  await openCalendar(page, state.path ?? 'calendar')
  await look(page, at)
  report(at, await measure(page, '#page', phone), phone)
  await shot(
    page,
    `calendar-${phone ? 'phone' : size.width.toString()}-${name.replace(/[^a-z0-9]+/gi, '-')}`,
  )
  await page.close()
}

const STATES = [
  [
    'not connected',
    () => ({ connection: fx.NOT_CONNECTED, week: fx.noWeek('not_connected') }),
    async (page, at) => {
      await page
        .getByRole('heading', { name: 'Connect your Outlook calendar to see your week here.' })
        .waitFor()
      const navy = await page.locator('#page [data-slot=button][data-variant=default]').count()
      const connect = await page.getByRole('button', { name: 'Connect Outlook calendar' }).count()
      check(
        connect === 1 && navy === 1 && (await page.locator('[data-slot=week-grid]').count()) === 0,
        `${at}: the Connect prompt, with the page's one Navy button and no grid`,
      )
    },
  ],
  [
    'sign in again',
    () => ({ connection: fx.RECONNECT, week: fx.noWeek('reconnect') }),
    async (page, at) => {
      await page.getByRole('heading', { name: 'Sign in to Microsoft again.' }).waitFor()
      check(
        (await page.getByText(fx.SERVER_WORDS.reconnect).count()) === 1 &&
          (await page.getByRole('button', { name: 'Connect Outlook calendar' }).count()) === 1,
        `${at}: the server's words, with Connect`,
      )
    },
  ],
  [
    'off',
    () => ({ connection: fx.OFF, week: fx.noWeek('off') }),
    async (page, at) => {
      await page.getByRole('heading', { name: "Calendar isn't set up yet." }).waitFor()
      check(
        (await page.locator('#page button').count()) === 0,
        `${at}: plain words, and no button that couldn't work`,
      )
    },
  ],
  [
    'Outlook not answering',
    () => ({ week: 'down' }),
    async (page, at) => {
      await page.getByText("Your week couldn't be loaded.").waitFor()
      check(
        (await page.getByText(/Outlook didn't answer just now/).count()) === 1,
        `${at}: it says Outlook didn't answer, in the server's words`,
      )
      await shot(page, `calendar-${at.replace(/[^a-z0-9]+/gi, '-')}`)
      await page.unrouteAll({ behavior: 'wait' })
      await page.route('**/api/v1/**', answerWith({}))
      await page.getByRole('button', { name: 'Try again' }).click()
      const shown =
        page.viewportSize().width >= 1024
          ? page.getByRole('button', { name: NORTHWIND })
          : page.locator('ol[data-slot=week-list] li[data-booked]').first()
      await shown.waitFor({ timeout: 30_000 })
      check(true, `${at}: Try again loads the week`)
    },
  ],
  [
    'a sign-in that was stopped',
    () => ({
      connection: fx.NOT_CONNECTED,
      week: fx.noWeek('not_connected'),
      path: 'calendar?outlook=cancelled',
    }),
    async (page, at) => {
      const note = page.locator('[data-slot=return-note]')
      await note.waitFor()
      await page.getByRole('button', { name: 'Connect Outlook calendar' }).waitFor()
      const place = await page.evaluate(() => {
        const note = document.querySelector('[data-slot=return-note]').getBoundingClientRect()
        const prompt = document.querySelector('[data-slot=empty-state]').getBoundingClientRect()
        return note.bottom <= prompt.top
      })
      check(
        ((await note.textContent()) ?? '').includes('You stopped the Microsoft sign-in.') &&
          place &&
          new URL(page.url()).search === '',
        `${at}: the note says so above the prompt, and the address is clean`,
      )
    },
  ],
]

const browser = await chromium.launch()
try {
  // --- The grid: two laptops, light and dark ----------------------------------------------------
  const first = await gridAt(browser, LAPTOP, false)
  await keyboard(first)
  await first.close()
  await (await gridAt(browser, LAPTOP, true)).close()
  await (await gridAt(browser, SMALL_LAPTOP, false)).close()
  await (await gridAt(browser, SMALL_LAPTOP, true)).close()

  // --- A phone: the list, light and dark --------------------------------------------------------
  await phoneAt(browser, false)
  await phoneAt(browser, true)

  // --- Someone with the Meetings tick: the three times, and the lists ---------------------------
  for (const size of [LAPTOP, SMALL_LAPTOP]) {
    await timesAt(browser, size, false)
    await timesAt(browser, size, true)
  }
  await listsAt(browser, TABLET, false)
  await listsAt(browser, PHONE, true)
  await listsAt(browser, SMALL_PHONE, false)

  // --- Each state, on a laptop and on a phone ---------------------------------------------------
  for (const [name, state, look] of STATES) {
    await stateAt(browser, LAPTOP, false, name, state(), look)
    await stateAt(browser, PHONE, true, name, state(), look)
  }

  // --- Outlook on Perth time, in a Melbourne browser --------------------------------------------
  const perth = await newPage(browser, LAPTOP, {
    state: {
      week: fx.weekOut(fx.EVENTS, {
        time_zone: fx.PERTH,
        starts_at: '2026-12-06T16:00:00Z',
        ends_at: '2026-12-13T16:00:00Z',
      }),
    },
  })
  await openCalendar(perth)
  await perth.getByRole('button', { name: NORTHWIND }).waitFor({ timeout: 30_000 })
  const zone = (await perth.locator('[data-slot=zone-note]').textContent()) ?? ''
  const perthName =
    (await perth.getByRole('button', { name: NORTHWIND }).getAttribute('aria-label')) ?? ''
  check(
    zone === "Times are in Perth time (AWST), your Outlook's time zone." &&
      perthName.includes('7:00 to 8:00 am'),
    `Outlook on Perth time: the page says which zone, and the times are Perth's (${zone})`,
  )
  await shot(perth, 'calendar-1440-perth')
  await perth.close()

  // --- Home ---------------------------------------------------------------------------------------
  let releaseHome
  const homeState = {
    hold: new Promise((done) => {
      releaseHome = done
    }),
  }
  const home = await newPage(browser, LAPTOP, { state: homeState })
  await home.goto(base)
  const card = home.getByRole('region', { name: 'Calendar' })
  await card.waitFor({ timeout: 30_000 })
  await card.getByRole('status').waitFor()
  const cardLoading = await stillBox(card)
  homeState.hold = null
  releaseHome()
  await card.getByRole('heading', { level: 3, name: 'Today' }).waitFor({ timeout: 30_000 })
  const cardLoaded = await stillBox(card)
  const rows = await card.getByRole('listitem').count()
  const cardWords = (await card.textContent()) ?? ''
  check(
    rows === 3 &&
      cardWords.includes('Northwind fit-out meeting') &&
      cardWords.includes('Booked here'),
    `Home at 1440x900: the Calendar card lists today's next events, with the one booked here (${rows.toString()} rows)`,
  )
  check(
    cardLoading !== null &&
      cardLoaded !== null &&
      Math.round(cardLoading.height) === Math.round(cardLoaded.height) &&
      Math.round(cardLoading.y) === Math.round(cardLoaded.y),
    `Home at 1440x900: the card is the same size loading and loaded (${Math.round(cardLoading?.height ?? 0).toString()}px, then ${Math.round(cardLoaded?.height ?? 0).toString()}px)`,
  )
  check(
    (await home.getByRole('region', { name: 'To be developed' }).getByText('Calendar').count()) ===
      0,
    'Home at 1440x900: Calendar is no longer under "To be developed"',
  )
  report('Home at 1440x900', await measure(home, '#page', false), false)
  await shot(home, 'calendar-home-1440')

  // The profile menu, connected: who, and Disconnect, which asks first.
  await home
    .getByRole('button', { name: /Jo Sample/ })
    .first()
    .click()
  const menu = home.getByRole('menu')
  await menu.getByRole('menuitem', { name: 'Disconnect Outlook calendar' }).waitFor()
  const who = (await menu.locator('[data-slot=outlook-state]').textContent()) ?? ''
  check(
    who === 'Outlook connected as jo.sample@example.test',
    `the profile menu: who is connected (${who})`,
  )
  await shot(home, 'calendar-menu-connected', false)
  await menu.getByRole('menuitem', { name: 'Disconnect Outlook calendar' }).click()
  const ask = home.getByRole('alertdialog', { name: 'Disconnect your Outlook calendar?' })
  await ask.waitFor()
  check(
    (homeState.deleted ?? 0) === 0,
    'the profile menu: Disconnect asks first, and sends nothing yet',
  )
  await shot(home, 'calendar-menu-disconnect', false)
  await ask.getByRole('button', { name: 'Disconnect' }).click()
  await home.getByText('Outlook calendar disconnected.').waitFor()
  await ask.waitFor({ state: 'detached' })
  await card.getByRole('button', { name: 'Connect Outlook calendar' }).waitFor()
  check(
    homeState.deleted === 1,
    'the profile menu: Disconnect says when it is done, and Home’s card asks to connect',
  )
  await home
    .getByRole('button', { name: /Jo Sample/ })
    .first()
    .click()
  await home.getByRole('menuitem', { name: 'Connect Outlook calendar' }).waitFor()
  check(true, 'the profile menu: "Connect Outlook calendar" for someone not connected')
  await shot(home, 'calendar-menu-connect', false)
  await home.close()

  // Home on a phone: Calendar's row, with its line.
  const phoneHome = await newPage(browser, PHONE, { phone: true })
  await phoneHome.goto(base)
  const row = phoneHome.locator('a[href="/calendar"]').filter({ hasText: 'Calendar' }).first()
  await row.waitFor({ timeout: 30_000 })
  await row.locator('[data-slot=status-line]').waitFor({ timeout: 30_000 })
  const line = (await row.locator('[data-slot=status-line]').textContent()) ?? ''
  check(line === '3 events left today', `Home on a phone: Calendar's row says "${line}"`)
  report('Home on a phone', await measure(phoneHome, '#page', true), true)
  await shot(phoneHome, 'calendar-home-phone')
  await phoneHome.close()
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
