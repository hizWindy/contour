/**
 * PLAN-V35 T6-4 to T6-8's browser check: the booking card, Move and Cancel, the brief before a
 * meeting and "How did it go?" after it, on a laptop by keyboard and on a phone by touch.
 *
 *   node scripts/calendar-booking.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/calendar-booking.js   # and a screenshot of each step there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here,
 * from the tests' own answers, `src/apps/calendar/booking/fixtures.ts`), on the tests' day and
 * time (Tuesday 8 December 2026, 10:15 am Melbourne time), opens /calendar in Chromium, and
 * checks:
 *
 * 1. at 1440 by 900, by keyboard only: Tab reaches "Book a meeting" and Enter opens the card with
 *    the focus on it; nothing in it is cut off; Enter starts the 5-second hold with the focus on
 *    Undo; a second Enter at once (a double press) changes nothing and the meeting is booked once;
 *    the focus goes back to the page's button; Undo after a moment sends nothing; Esc closes;
 *    a clash shows and the button stays on; a time that has passed turns the button off;
 * 2. Move and Cancel on a booked event by keyboard: one move and one cancel, "Keep it" focused
 *    first, and the focus back on the event after each;
 * 3. the brief (`?booking=`) and "How did it go?" (`?follow_up=`): each opens from its address,
 *    fits, and the follow-up sends once after its hold;
 * 4. in dark: the card's words are readable against what is behind them (4.5 to 1);
 * 5. with reduced motion: the hold has no moving bar, and counts in words;
 * 6. on a phone (390 by 844), by touch: the card, the brief and the follow-up are sheets from the
 *    bottom, nothing sideways or cut off, every control at least 44px each way; a tap on Undo
 *    after a moment sends nothing; "Book it" books once; and a toast takes a tap while a sheet is
 *    open, without closing the sheet.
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
const LAPTOP = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }
/** A fingertip's room, each way (DESIGN.md "Touch"). */
const TAP = 44
/** Words against what is behind them (DESIGN.md "Accessibility"). */
const CONTRAST = 4.5
const NOW = new Date('2026-12-08T10:15:00+11:00')
const MELBOURNE = { timezoneId: 'Australia/Melbourne', locale: 'en-AU' }
const NORTHWIND = /^Northwind fit-out meeting/
/** The hold, and a little more. */
const HOLD = 8000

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
  server: { host: '127.0.0.1', port: 5261, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5261/'
const fx = await server.ssrLoadModule('/src/apps/calendar/fixtures.ts')
const bx = await server.ssrLoadModule('/src/apps/calendar/booking/fixtures.ts')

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
    features: ['calendar.book', 'companies.meetings'],
  },
  session: null,
  platform_admin_name: 'Pat Sample',
  first_sign_in: false,
}

const CLASH = [
  {
    title: 'Design review',
    starts_at: '2026-12-08T23:30:00Z',
    ends_at: '2026-12-09T00:30:00Z',
    label: '10:30 to 11:30 am',
    travel: false,
  },
]

/**
 * The fake backend. `state` keeps what changes between requests (the bookings) and every write
 * (`state.wrote`), and `state.draft` can change what the draft answers.
 */
function newState() {
  return {
    bookings: new Map([
      [bx.BOOKING_ID, bx.NORTHWIND_BOOKING],
      [bx.PAST_BOOKING_ID, bx.PAST_BOOKING],
    ]),
    byKey: new Map(),
    wrote: [],
    draft: null,
  }
}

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
    const missing = () =>
      json(
        {
          title: 'Not found',
          status: 404,
          detail: 'Not in this check.',
          code: null,
          request_id: 'T6',
        },
        404,
      )
    let body = null
    if (method === 'POST') {
      try {
        body = request.postDataJSON()
      } catch {
        body = null
      }
    }
    if (path === '/auth/me') return json(ME)
    if (path === '/calendar/connection') return json(fx.connectionOut())
    if (path === '/calendar/week') {
      const start = url.searchParams.get('start')
      if (start !== null && start !== fx.THIS_MONDAY) return json(fx.weekOut([], {}, start))
      return json(fx.weekOut())
    }
    if (path === '/calendar/free-times') return json(bx.freeTimesOut())
    if (path === '/calendar/bookings/draft' && method === 'POST') {
      if (state.draft) return json(state.draft(body ?? {}))
      if (body?.starts_at) {
        const minutes = body.minutes ?? 60
        return json(
          bx.draftOut({
            starts_at: body.starts_at,
            ends_at: new Date(Date.parse(body.starts_at) + minutes * 60_000).toISOString(),
            minutes,
          }),
        )
      }
      return json(bx.draftOut())
    }
    if (path === '/calendar/bookings' && method === 'GET') {
      const items = [...state.bookings.values()]
      return json({ items, total: items.length, limit: 100, offset: 0 })
    }
    if (path === '/calendar/bookings' && method === 'POST') {
      state.wrote.push({ what: 'book', body })
      const before = state.byKey.get(body.send_key)
      if (before) return json(state.bookings.get(before))
      const made = bx.bookingOut({
        title: body.title,
        starts_at: body.starts_at,
        ends_at: body.ends_at,
        place_kind: body.place_kind,
        place: body.place ?? null,
        source: body.source,
      })
      state.bookings.set(made.id, made)
      state.byKey.set(body.send_key, made.id)
      return json(made, 201)
    }
    const one = /^\/calendar\/bookings\/([^/]+)(?:\/(.+))?$/.exec(path)
    if (!one) return missing()
    const [, id, what = ''] = one
    const booking = state.bookings.get(id)
    if (!booking) return missing()
    if (method === 'GET' && what === '') return json(booking)
    if (method === 'GET' && what === 'brief')
      return json(bx.briefOut({ booking: { ...booking, meeting_form_id: bx.FORM_ID } }))
    if (method !== 'POST') return missing()
    state.wrote.push({ what, id, body })
    if (what === 'move') {
      const moved = {
        ...booking,
        status: 'moved',
        starts_at: body.starts_at,
        ends_at: body.ends_at,
        when_label: 'Fri 11 Dec, 9:30 am to 10:30 am',
      }
      state.bookings.set(id, moved)
      return json(moved)
    }
    if (what === 'cancel') {
      const cancelled = { ...booking, status: 'cancelled', cancelled_at: '2026-12-07T23:20:00Z' }
      state.bookings.set(id, cancelled)
      return json(cancelled)
    }
    if (what === 'follow-up/sort') return json(bx.followUpCard({ booking_id: id }))
    if (what === 'follow-up/send') {
      const done = { ...booking, follow_up: 'done' }
      state.bookings.set(id, done)
      return json({ status: 'done', detail: null, booking: done })
    }
    return missing()
  }
}

async function newPage(browser, size, { dark = false, phone = false, still = false, state } = {}) {
  const page = await browser.newPage({
    ...MELBOURNE,
    viewport: size,
    colorScheme: dark ? 'dark' : 'light',
    reducedMotion: still ? 'reduce' : 'no-preference',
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
        // Words kept for a screen reader only (a 1px box) are not cut off.
        if (style.position === 'absolute' && rect.width <= 1 && rect.height <= 1) continue
        const clips = ['hidden', 'clip'].includes(style.overflowX)
        const truncates = style.textOverflow === 'ellipsis' || element.closest('[title]')
        if (rect.right > width + 1 || rect.left < -1)
          cut.push(`${named(element)} runs past the edge`)
        else if (clips && !truncates && element.scrollWidth > element.clientWidth + 1)
          cut.push(`${named(element)} is cut off`)
        const control = element.matches(
          'button, input:not([type=hidden]), select, textarea, [role=radio], [role=switch], a[data-slot=button]',
        )
        // A control's own label or row may give it the room: the tap lands on either.
        const room = control ? (element.closest('label') ?? element) : element
        const area = room.getBoundingClientRect()
        if (taps && control && (area.height < tap - 0.5 || area.width < tap - 0.5)) {
          small.push(`${named(element)} is ${Math.round(area.width)}x${Math.round(area.height)}`)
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
  check(fit.found, `${at}: it is there`)
  check(!fit.sideways, `${at}: nothing scrolls sideways`)
  check(fit.cut.length === 0, `${at}: nothing is cut off ${fit.cut.slice(0, 3).join('; ')}`)
  if (taps) {
    check(
      fit.small.length === 0,
      `${at}: every control is at least ${TAP.toString()}px each way ${fit.small.slice(0, 6).join('; ')}`,
    )
  }
}

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

/** How readable these parts' words are against what is behind them (see `calendar-week.js`). */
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

/** Opens the Calendar tab. With a card's own address, the card is over the page as it loads. */
async function openCalendar(page, path = 'calendar') {
  await page.goto(`${base}${path}`)
  if (path !== 'calendar') return
  await page.getByRole('heading', { level: 1, name: 'Calendar' }).waitFor({ timeout: 30_000 })
  await page.getByRole('button', { name: NORTHWIND }).waitFor({ timeout: 30_000 })
}

/** What has the focus, in a few words. */
function focused(page) {
  return page.evaluate(() => {
    const element = document.activeElement
    if (!element) return ''
    return (
      element.getAttribute('data-slot') === 'booking-flow'
        ? 'the card'
        : (element.getAttribute('aria-label') ?? element.textContent ?? '')
    )
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 60)
  })
}

const count = (state, what) => state.wrote.filter((one) => one.what === what).length
const bookCard = (page) => page.getByRole('dialog', { name: /^Book a meeting/ })
const toastOf = (page, words) => page.locator('[data-sonner-toast]').filter({ hasText: words })

/** The card is open, and its draft has answered. */
async function cardReady(page, name = /^Book a meeting/, button = /^Book it/) {
  const card = page.getByRole('dialog', { name })
  await card.waitFor({ timeout: 30_000 })
  await card.getByRole('button', { name: button }).waitFor({ timeout: 30_000 })
  await page.waitForFunction(
    () => !document.querySelector('[role=dialog] [data-slot=booking-actions] button:disabled'),
    undefined,
    { timeout: 30_000 },
  )
  return card
}

/** The laptop, by keyboard only. */
async function byKeyboard(browser) {
  const at = 'by keyboard at 1440'
  const state = newState()
  const page = await newPage(browser, LAPTOP, { state })
  await openCalendar(page)

  // --- Book: Tab, Enter, Enter ------------------------------------------------------------------
  await page.getByRole('heading', { level: 1, name: 'Calendar' }).click()
  let reached = false
  for (let presses = 0; presses < 30 && !reached; presses += 1) {
    await page.keyboard.press('Tab')
    reached = (await focused(page)) === 'Book a meeting'
  }
  check(reached, `${at}: Tab reaches "Book a meeting"`)
  await page.keyboard.press('Enter')
  const card = await cardReady(page)
  check(
    (await focused(page)) === 'the card',
    `${at}: the card opens with the focus on it (${await focused(page)})`,
  )
  check(
    (await card.getByText('Jo Sample').first().isVisible()) &&
      (await card.getByLabel('Day').inputValue()) === '2026-12-09' &&
      (await card.getByLabel('Time').inputValue()) === '10:00',
    `${at}: the card says who and when`,
  )
  report(`${at}, the booking card`, await measure(page, '[data-slot=booking-dialog]', false), false)
  await shot(page, 'booking-card-1440')

  await page.keyboard.press('Enter')
  await card.getByRole('button', { name: 'Undo' }).waitFor()
  check((await focused(page)) === 'Undo', `${at}: Enter starts the hold, with the focus on Undo`)
  // A double press: the second Enter lands on Undo, and must change nothing.
  await page.keyboard.press('Enter')
  check(
    await card.getByRole('button', { name: 'Undo' }).isVisible(),
    `${at}: a second Enter at once changes nothing: the hold goes on`,
  )
  await shot(page, 'booking-card-1440-hold')
  await toastOf(page, 'Meeting booked.').waitFor({ timeout: HOLD })
  await card.waitFor({ state: 'hidden' })
  check(
    count(state, 'book') === 1,
    `${at}: the meeting is booked once (${count(state, 'book').toString()})`,
  )
  check(
    state.wrote[0]?.body?.source === 'calendar' && !JSON.stringify(state.wrote).includes('@'),
    `${at}: what was sent says where it was booked, and carries no email`,
  )
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Book a meeting')
  check(true, `${at}: the focus is back on "Book a meeting"`)

  // --- Undo after a moment, then Esc ------------------------------------------------------------
  await page.keyboard.press('Enter')
  const again = await cardReady(page)
  await page.keyboard.press('Enter')
  await again.getByRole('button', { name: 'Undo' }).waitFor()
  await page.waitForTimeout(600)
  await page.keyboard.press('Enter')
  await again.getByRole('button', { name: /^Book it/ }).waitFor()
  await page.waitForTimeout(5500)
  check(count(state, 'book') === 1, `${at}: Undo after a moment sends nothing`)
  check(
    (await focused(page)) === 'the card',
    `${at}: after Undo the focus is on the card again (${await focused(page)})`,
  )
  await page.keyboard.press('Escape')
  await again.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Book a meeting')
  check(
    new URL(page.url()).search === '',
    `${at}: Esc closes the card, and the address is plain again`,
  )

  // --- Move ---------------------------------------------------------------------------------------
  const event = page.getByRole('button', { name: NORTHWIND })
  await event.focus()
  await page.keyboard.press('Enter')
  const actions = page.locator('[data-slot=booked-actions]')
  await actions.waitFor()
  await actions.getByRole('button', { name: /^Move/ }).focus()
  await page.keyboard.press('Enter')
  const moving = await cardReady(page, 'Move the meeting', /^Move it/)
  await moving.getByRole('button', { name: 'Fri 11 Dec, 9:30 am' }).focus()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(600)
  await moving.getByRole('button', { name: /^Move it/ }).focus()
  await page.keyboard.press('Enter')
  await moving.getByRole('button', { name: 'Undo' }).waitFor()
  await page.keyboard.press('Enter')
  await toastOf(page, 'Meeting moved.').waitFor({ timeout: HOLD })
  await moving.waitFor({ state: 'hidden' })
  const moved = state.wrote.filter((one) => one.what === 'move')
  check(
    moved.length === 1 && moved[0].id === bx.BOOKING_ID && moved[0].body.starts_at === bx.FRI_930,
    `${at}: Move sends one move, to the free time picked (${moved.length.toString()})`,
  )
  await page.waitForFunction(
    () => document.activeElement?.getAttribute('data-calendar-event') !== null,
    undefined,
    { timeout: 5000 },
  )
  check(NORTHWIND.test(await focused(page)), `${at}: after a move the focus is back on the event`)

  // --- Cancel -------------------------------------------------------------------------------------
  await page.keyboard.press('Enter')
  await actions.waitFor()
  await actions.getByRole('button', { name: /^Cancel meeting/ }).focus()
  await page.keyboard.press('Enter')
  const box = page.getByRole('alertdialog', { name: 'Cancel this meeting?' })
  await box.waitFor()
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Keep it')
  check(true, `${at}: Cancel asks first, with the focus on "Keep it"`)
  await shot(page, 'booking-cancel-1440')
  await page.keyboard.press('Tab')
  check(
    (await focused(page)) === 'Cancel the meeting',
    `${at}: Tab reaches "Cancel the meeting" (${await focused(page)})`,
  )
  await page.keyboard.press('Enter')
  await toastOf(page, 'Meeting cancelled.').waitFor({ timeout: HOLD })
  await box.waitFor({ state: 'hidden' })
  check(
    count(state, 'cancel') === 1,
    `${at}: one cancel is sent (${count(state, 'cancel').toString()})`,
  )
  await page.close()

  // --- A clash, and a time that has passed, each from the card's own address -------------------
  const clashState = newState()
  clashState.draft = () => bx.draftOut({ clashes: CLASH })
  const clashPage = await newPage(browser, LAPTOP, { state: clashState })
  await openCalendar(clashPage, 'calendar?book=1')
  const clashing = await cardReady(clashPage)
  const clash = clashing.locator('[data-slot=booking-clash]')
  await clash.waitFor()
  check(
    ((await clash.textContent()) ?? '').includes('Design review, 10:30 to 11:30 am') &&
      (await clashing.getByRole('button', { name: /^Book it/ }).isEnabled()),
    `${at}: a clash says what it clashes with, and the button stays on`,
  )
  await shot(clashPage, 'booking-card-1440-clash')
  await clashPage.close()

  const pastState = newState()
  pastState.draft = () =>
    bx.draftOut({
      ready: false,
      in_past: true,
      problems: [{ code: 'in_past', words: bx.BOOKING_WORDS.inPast }],
    })
  const pastPage = await newPage(browser, LAPTOP, { state: pastState })
  await openCalendar(pastPage, 'calendar?book=1')
  const past = bookCard(pastPage)
  await past.getByText(bx.BOOKING_WORDS.inPast).waitFor({ timeout: 30_000 })
  check(
    await past.getByRole('button', { name: /^Book it/ }).isDisabled(),
    `${at}: a time that has passed is said in the server's words, and the button is off`,
  )
  await pastPage.keyboard.press('Enter')
  await pastPage.waitForTimeout(300)
  check(
    (await past.getByRole('button', { name: 'Undo' }).count()) === 0,
    `${at}: Enter on a card that can't be sent starts nothing`,
  )
  await pastPage.close()

  // --- The brief ----------------------------------------------------------------------------------
  const briefState = newState()
  const briefPage = await newPage(browser, LAPTOP, { state: briefState })
  await openCalendar(briefPage, `calendar?booking=${bx.BOOKING_ID}`)
  const brief = briefPage.getByRole('dialog', { name: /^Before the meeting/ })
  await brief.waitFor({ timeout: 30_000 })
  await brief.getByText('Built from saved data. No AI wrote this.').waitFor({ timeout: 30_000 })
  check(
    (await brief
      .getByText('Their lease ends in June. They want to see two floor plans.')
      .isVisible()) && (await brief.getByRole('link', { name: 'Open the pre-read' }).isVisible()),
    `${at}: the brief opens from its address, with the last contact and the pre-read's link`,
  )
  // The panel slides in from the side: it is measured once it is in place.
  await briefPage.waitForTimeout(600)
  report(`${at}, the brief`, await measure(briefPage, '[data-slot=brief-panel]', false), false)
  await shot(briefPage, 'booking-brief-1440')
  await briefPage.keyboard.press('Escape')
  await brief.waitFor({ state: 'hidden' })
  check(
    new URL(briefPage.url()).search === '',
    `${at}: Esc closes the brief, and the address is plain again`,
  )

  // --- How did it go? -----------------------------------------------------------------------------
  await briefPage.goto(`${base}calendar?follow_up=${bx.PAST_BOOKING_ID}`)
  const follow = briefPage.getByRole('dialog', { name: /^How did it go\?/ })
  await follow.waitFor({ timeout: 30_000 })
  const answer = follow.getByLabel('What happened, in your own words')
  await answer.waitFor({ timeout: 30_000 })
  await briefPage.waitForFunction(() => document.activeElement?.tagName === 'TEXTAREA')
  await briefPage.keyboard.type('Went well, they want a proposal by Friday.')
  await follow.getByRole('button', { name: 'Sort it' }).focus()
  await briefPage.keyboard.press('Enter')
  await follow.locator('[data-slot=follow-up-card]').waitFor({ timeout: 30_000 })
  await briefPage.waitForTimeout(600)
  report(
    `${at}, "How did it go?"`,
    await measure(briefPage, '[data-slot=follow-up-panel]', false),
    false,
  )
  await shot(briefPage, 'booking-follow-up-1440')
  await follow.getByRole('button', { name: /^Send to HubSpot/ }).focus()
  await briefPage.keyboard.press('Enter')
  await follow.getByRole('button', { name: 'Undo' }).waitFor()
  await briefPage.keyboard.press('Enter')
  check(
    await follow.getByRole('button', { name: 'Undo' }).isVisible(),
    `${at}: on "How did it go?" a second Enter at once changes nothing`,
  )
  await toastOf(briefPage, 'Follow-up sent to HubSpot.').waitFor({ timeout: HOLD })
  check(
    count(briefState, 'follow-up/send') === 1 && count(briefState, 'follow-up/sort') === 1,
    `${at}: the follow-up is sorted once and sent once`,
  )
  await briefPage.close()
}

/** In dark: the card's words against what is behind them. */
async function inDark(browser) {
  const at = 'in dark at 1440'
  const state = newState()
  state.draft = () => bx.draftOut({ clashes: CLASH })
  const page = await newPage(browser, LAPTOP, { dark: true, state })
  await openCalendar(page, 'calendar?book=1')
  const card = await cardReady(page)
  await card.locator('[data-slot=booking-clash]').waitFor()
  await page.waitForTimeout(400)
  const contrast = await contrastOf(page, [
    '[data-slot=booking-dialog] h2',
    '[data-slot=booking-dialog] [data-slot=dialog-description]',
    '[data-slot=booking-card] h3',
    '[data-slot=booking-card] label',
    '[data-slot=booking-clash]',
    '[data-slot=booking-invite]',
  ])
  const weak = contrast.filter((one) => one.ratio === null || one.ratio < CONTRAST)
  check(
    weak.length === 0,
    `${at}: the card's words are readable (${contrast.map((one) => (one.ratio ?? 0).toString()).join(', ')} to 1) ${weak.map((one) => one.selector).join('; ')}`,
  )
  await shot(page, 'booking-card-1440-dark')
  await page.close()
}

/** With reduced motion: no moving bar, and the seconds in words. */
async function standingStill(browser) {
  const at = 'with reduced motion'
  const state = newState()
  const page = await newPage(browser, LAPTOP, { still: true, state })
  await openCalendar(page, 'calendar?book=1')
  const card = await cardReady(page)
  await card.getByRole('button', { name: /^Book it/ }).click()
  await card.getByRole('button', { name: 'Undo' }).waitFor()
  const hold = card.locator('[data-slot=booking-hold]')
  check(
    (await card.locator('[data-slot=countdown-bar]').count()) === 0 &&
      /Booking in \d s\./.test((await hold.textContent()) ?? ''),
    `${at}: the hold has no moving bar, and counts the seconds in words`,
  )
  await page.keyboard.press('Escape')
  await card.getByRole('button', { name: /^Book it/ }).waitFor()
  await page.waitForTimeout(5500)
  check(count(state, 'book') === 0, `${at}: Esc in the hold sends nothing`)
  await page.close()
}

/** The phone, by touch. */
async function byTouch(browser) {
  const at = 'on a phone by touch'
  const state = newState()
  const page = await newPage(browser, PHONE, { phone: true, state })
  await page.goto(`${base}calendar`)
  await page.getByRole('heading', { level: 1, name: 'Calendar' }).waitFor({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Book a meeting' }).tap()
  const card = await cardReady(page)
  const sheet = page.locator('[data-slot=bottom-sheet]')
  await page.waitForTimeout(500)
  const place = await sheet.boundingBox()
  check(
    place !== null &&
      Math.abs(place.y + place.height - PHONE.height) <= 1 &&
      place.width === PHONE.width,
    `${at}: the booking card is a sheet from the bottom, as wide as the screen`,
  )
  report(`${at}, the booking card`, await measure(page, '[data-slot=bottom-sheet]', true), true)
  await shot(page, 'booking-card-390')

  const bookIt = card.getByRole('button', { name: /^Book it/ })
  await bookIt.scrollIntoViewIfNeeded()
  await bookIt.tap()
  const undo = card.getByRole('button', { name: 'Undo' })
  await undo.waitFor()
  await page.waitForTimeout(600)
  await undo.tap()
  await bookIt.waitFor()
  await page.waitForTimeout(5500)
  check(count(state, 'book') === 0, `${at}: a tap on Undo sends nothing`)

  // A double tap: the second one lands where Undo now is, and changes nothing.
  const spot = await bookIt.boundingBox()
  await bookIt.tap()
  await undo.waitFor()
  if (spot) await page.touchscreen.tap(spot.x + spot.width / 2, spot.y + spot.height / 2)
  check(await undo.isVisible(), `${at}: a second tap at once changes nothing: the hold goes on`)
  await shot(page, 'booking-card-390-hold')
  const toast = toastOf(page, 'Meeting booked.')
  await toast.waitFor({ timeout: HOLD })
  await card.waitFor({ state: 'hidden' })
  check(
    count(state, 'book') === 1,
    `${at}: "Book it" books once (${count(state, 'book').toString()})`,
  )

  // A toast takes a tap while a sheet is open, and the sheet stays.
  await page.getByRole('button', { name: 'Book a meeting' }).tap()
  const second = await cardReady(page)
  await page.waitForTimeout(400)
  const still = await toast.isVisible()
  if (still) {
    const where = await toast.boundingBox()
    const top = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-sonner-toast]') !== null,
      { x: where.x + where.width / 2, y: where.y + where.height / 2 },
    )
    check(top, `${at}: with a sheet open, a tap on the toast reaches the toast`)
    await page.touchscreen.tap(where.x + where.width / 2, where.y + where.height / 2)
    await page.waitForTimeout(400)
    check(await second.isVisible(), `${at}: a tap on the toast doesn't close the sheet`)
  } else {
    check(false, `${at}: the toast was still there when the sheet opened again`)
  }
  await sheet.getByRole('button', { name: 'Close' }).tap()
  await second.waitFor({ state: 'hidden' })

  // A booked event: Brief, Move and Cancel, each a fingertip's size.
  // On a phone the week is a list, and a booked event's row carries them.
  const actions = page.locator('[data-slot=booked-actions]').first()
  await actions.waitFor()
  const sizes = await actions.evaluate((node) =>
    [...node.querySelectorAll('a, button')].map((one) => {
      const rect = one.getBoundingClientRect()
      return { name: one.textContent?.trim() ?? '', width: rect.width, height: rect.height }
    }),
  )
  check(
    sizes.length === 3 && sizes.every((one) => one.height >= TAP - 0.5 && one.width >= TAP - 0.5),
    `${at}: Brief, Move and Cancel on an event are each at least ${TAP.toString()}px (${sizes.map((one) => `${one.name} ${Math.round(one.width).toString()}x${Math.round(one.height).toString()}`).join(', ')})`,
  )
  await page.close()

  // --- The brief and the follow-up ----------------------------------------------------------------
  const more = newState()
  const panel = await newPage(browser, PHONE, { phone: true, state: more })
  await panel.goto(`${base}calendar?booking=${bx.BOOKING_ID}`)
  const brief = panel.getByRole('dialog', { name: /^Before the meeting/ })
  await brief.getByText('Built from saved data. No AI wrote this.').waitFor({ timeout: 30_000 })
  await panel.waitForTimeout(500)
  check(
    (await brief.getAttribute('data-slot')) === 'bottom-sheet',
    `${at}: the brief is a sheet from the bottom`,
  )
  report(`${at}, the brief`, await measure(panel, '[data-slot=bottom-sheet]', true), true)
  await shot(panel, 'booking-brief-390')

  await panel.goto(`${base}calendar?follow_up=${bx.PAST_BOOKING_ID}`)
  const follow = panel.getByRole('dialog', { name: /^How did it go\?/ })
  const answer = follow.getByLabel('What happened, in your own words')
  await answer.waitFor({ timeout: 30_000 })
  await answer.fill('Went well, they want a proposal by Friday.')
  await follow.getByRole('button', { name: 'Sort it' }).tap()
  await follow.locator('[data-slot=follow-up-card]').waitFor({ timeout: 30_000 })
  await panel.waitForTimeout(500)
  check(
    (await follow.getAttribute('data-slot')) === 'bottom-sheet',
    `${at}: "How did it go?" is a sheet from the bottom`,
  )
  report(`${at}, "How did it go?"`, await measure(panel, '[data-slot=bottom-sheet]', true), true)
  await shot(panel, 'booking-follow-up-390')
  const send = follow.getByRole('button', { name: /^Send to HubSpot/ })
  await send.scrollIntoViewIfNeeded()
  await send.tap()
  await follow.getByRole('button', { name: 'Undo' }).waitFor()
  await toastOf(panel, 'Follow-up sent to HubSpot.').waitFor({ timeout: HOLD })
  check(count(more, 'follow-up/send') === 1, `${at}: the follow-up is sent once`)
  await panel.close()
}

const browser = await chromium.launch()
try {
  await byKeyboard(browser)
  await inDark(browser)
  await standingStill(browser)
  await byTouch(browser)
} finally {
  await browser.close()
  await server.close()
}

if (failures.length > 0) {
  console.log(`\n${failures.length.toString()} check(s) failed.`)
  for (const failure of failures) console.log(`  ${failure}`)
  process.exitCode = 1
} else {
  console.log('\nAll checks passed.')
}
