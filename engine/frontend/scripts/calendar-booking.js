/**
 * The booking card's browser check (PLAN-V35 T6-4 to T6-8, PLAN-V41 T1-2, T1-3, T1-6 and T2-8 to
 * T2-11): "Book it" and the message that follows a booking to its end, Move and Cancel, the brief
 * before a meeting and "How did it go?" after it, on a laptop by keyboard and on a phone by touch. And
 * how fast it is.
 *
 *   node scripts/calendar-booking.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/calendar-booking.js   # and a screenshot of each step there
 *   DIST=/some/folder node scripts/calendar-booking.js    # the site built there, as people get it
 *   ONLY=speed node scripts/calendar-booking.js           # only the parts named, like ONLY=speed,phone
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here,
 * from the tests' own answers, `src/apps/calendar/booking/fixtures.ts`), from the tests' day and
 * time on (Tuesday 8 December 2026, 10:15 am Melbourne time), opens it in Chromium, and checks:
 *
 * - **keyboard** (1440 by 900): Tab reaches "Book a meeting" and Enter opens the card with the
 *   focus on it. Enter closes the card at once, and a message counts 5 seconds with Undo. A second
 *   Enter at once (a double press) changes nothing, and the meeting is booked once. The week shows
 *   it, marked "Booking…". The focus goes back to the page's button. Esc, and the message's own
 *   Undo, bring the card back with everything typed, and nothing is sent. Move sends one move, with
 *   the focus back on the event. Cancel asks once, with the focus on "Keep it".
 * - **focus** (T2-11): Tab, and Shift+Tab, through the whole card, with the small box of "Speak it"
 *   open, and "How did it go?", at 1440, 1280, 390 and 844 by 390: what has the focus is never under
 *   the row of buttons. In Platform an arrow picks, as it does in Where.
 * - **ends**: how a booking can end. Something to fix brings the card back with its reason. On
 *   another page the message says it, with "Open". A page change in the 5 seconds doesn't stop a
 *   booking. A lost answer says "Not confirmed yet.", and "Try again" books once. A move that
 *   nobody knows about keeps Move and Cancel off, until "Check Calendar" asks Outlook again.
 * - **tabs**: a tab closed in the 5 seconds sends nothing. Another open tab leaves the booking alone
 *   until its moment, then offers it once, with what was typed. Call prep in two tabs, or opened
 *   again after a closed one, books its meeting once.
 * - **outlook**: what my calendar says under When. A clash that comes after the press is next to
 *   Undo. A time that has passed, and Outlook that must be connected again, turn the button off.
 *   While one booking counts, the next card doesn't offer its time, and says so when it is picked.
 *   It says so too of a client meeting that the page shows and Outlook doesn't have (T2-11).
 * - **prep**: a free time in call prep opens the card with the person, the company and the time. The
 *   time is off, as "Booking…", until the booking ends.
 * - **moves**: with slow answers, no part of the card moves as they arrive, on a laptop and a phone.
 * - **panels**: the brief (`?booking=`) and "How did it go?" (`?follow_up=`) open from their
 *   address, fit, and the follow-up sends once after its hold.
 * - **online** (T2-8): the three platforms are seen at once, with Microsoft Teams picked. "Book it"
 *   waits for a Zoom link, a pasted invitation keeps only its link, and a link from another site can
 *   still be booked. "What it's about" is in the invite only with its switch on. An account that
 *   can't make Teams meetings says so at once, and with no Teams link the message waits with "Open
 *   in Outlook". A move can change only the place. The brief has Join. Then the card with all of it
 *   at every size, in light and dark.
 * - **empty** (T2-10): the pointer shows an empty half hour, and a click opens the card on it, also
 *   when the grid has scrolled. A double click opens one card that stays. Nothing opens for a time
 *   that has passed, nor for the click that closes an event's small card. Each day's "Book" is
 *   reached with Tab, is 44px on a tablet and in the list by day, and opens the card on its day. In
 *   Month a click on a day's empty room does.
 * - **deals** (T2-10): the line's fifth fact opens my deals with no next meeting, with one read, and
 *   the page stays on one screen. "Book" opens the card filled in. The deal leaves the list once its
 *   meeting is booked, the fact counts one less, and the focus is on the next deal. Then the list at
 *   every size, in light and dark, and on a phone by touch.
 * - **speak** (T2-9): "Speak it" is the card's first stop with Tab, and opens the mic card over it.
 *   What is said fills the boxes, and the button stays where it was. Nothing can be booked while the
 *   words are read, and a late Enter opens the mic again and books nothing. "Which Jo?" is answered
 *   with one press, and then Enter books. On a phone the small box opens with the focus in it, also
 *   on a double tap, with the button where it was, and words that can't be read come back in it. Then
 *   the small box, and the question, at every size, in light and dark.
 * - **dark**: the words on the card, in the message and on the week are readable (4.5 to 1).
 * - **still**: with reduced motion, the message has no moving bar, and counts in numbers.
 * - **phone** (390 by 844, by touch): the card, the brief and the follow-up are sheets from the
 *   bottom, every control is at least 44px each way, and the message is above the menu. A tap on
 *   Undo sends nothing, a double tap books once, and a toast takes a tap while a sheet is open.
 * - **turned** (T2-11): a phone that is turned on its side, and back, keeps what was typed in the
 *   card, in the small box of "Speak it" and in "How did it go?". Each stays the box it opened as,
 *   and fits both ways.
 * - **sizes**: the card, the message and the message with two buttons at 1280, 768, 375 and 360
 *   wide, in light and dark: nothing scrolls sideways and nothing is cut off.
 * - **assistant**: the Assistant's meeting card, from a command typed into the voice bar (V, then
 *   "Type instead"): the same press, message and Undo, with the platform and what it's about as the
 *   words gave them (T2-9). A move that named no single meeting lists the choices. A cancel has its
 *   own hold in the card. Outlook not connected has no Send. While one booking counts, its message
 *   covers no part of the next card's buttons (at 390, 375 and 360 wide too), and a press on it, or
 *   on its Undo, leaves that card open.
 * - **speed** (1440 by 900): with a server that answers at once, one that takes 0.3 seconds to
 *   check and 2 seconds to book (both of 2 Jan 2027), and one where Outlook takes 2 seconds: from
 *   the press until the card starts to leave (0.05 at most) and is gone (0.25 at most), from
 *   opening until "Book it" can be pressed and the card is ready (0.3 at most), and how long "Book
 *   it" is off after a new time or place (never). It prints the numbers. They need a computer with
 *   nothing else to do: another job on it makes every one of them slower.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. Nothing is sent
 * anywhere: an API call it doesn't know gets a 404 here, and the server's own `/api` proxy points
 * at a closed port while it runs. Made-up names only.
 */
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { cpus, loadavg } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer, preview } from 'vite'

// Playwright is installed for the whole machine, not in this project: Node's own lookup finds it.
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const ROOT = resolve(import.meta.dirname, '..')
const SHOTS = process.env.SHOTS ?? null
const BUILT = process.env.DIST ? resolve(process.env.DIST) : null
const ONLY = process.env.ONLY?.split(',').map((one) => one.trim()) ?? null
const LAPTOP = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }
/** A fingertip's room, each way (DESIGN.md "Touch"). */
const TAP = 44
/** Words against what is behind them (DESIGN.md "Accessibility"). */
const CONTRAST = 4.5
const NOW = new Date('2026-12-08T10:15:00+11:00')
const MELBOURNE = { timezoneId: 'Australia/Melbourne', locale: 'en-AU' }
const NORTHWIND = /^Northwind fit-out meeting/
/** The 5 seconds with Undo, and how long until they are surely over. */
const HOLD_MS = 5000
const PAST_HOLD = 5500
/** The hold and the answer, with room for a slow computer. */
const ENDED = { timeout: 12_000 }
const LONG = { timeout: 30_000 }
/** A press this soon after the last is a double press: nothing takes it (`hold-undo.tsx`). */
const GUARD_MS = 400
/** A closed tab's booking is offered this long after its moment (`on-its-way.ts`). */
const GRACE_MS = 2000

const BOOKED = 'Booked. The invite is on its way.'
const MOVED = 'Moved. Outlook told the guest.'
const FREE = 'Free in your Outlook.'
const NO_LINK = 'Booked, but Outlook gave no Teams link.'

// Any call that slips past the page's routes fails at once, and never reaches a backend.
process.env.API_PROXY_TARGET = 'http://127.0.0.1:9'

const failures = []
function check(ok, words) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${words}`)
  if (!ok) failures.push(words)
}

const wait = (ms) =>
  new Promise((done) => {
    setTimeout(done, ms)
  })

/** Waits until what is leaving has left. False: it stayed. */
const leaves = (locator) =>
  locator
    .first()
    .waitFor({ state: 'detached', ...ENDED })
    .then(
      () => true,
      () => false,
    )

// PORT picks another port, for a machine where several checks run side by side.
const where = { host: '127.0.0.1', port: Number(process.env.PORT ?? 5261), strictPort: false }
// The made-up answers are read from the source. With DIST this one serves no page.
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
const base = site.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5261/'
const fx = await source.ssrLoadModule('/src/apps/calendar/fixtures.ts')
const bx = await source.ssrLoadModule('/src/apps/calendar/booking/fixtures.ts')
const mx = await source.ssrLoadModule('/src/apps/calendar/fixtures-meetings.ts')
const dx = await source.ssrLoadModule('/src/apps/calendar/fixtures-deals.ts')
const sx = await source.ssrLoadModule('/src/apps/calendar/booking/fixtures-speak.ts')
const cardFx = await source.ssrLoadModule('/src/apps/assistant/card/fixtures.ts')
const companyFx = await source.ssrLoadModule('/src/apps/companies/guide-fixtures.ts')
const { ALL_FEATURES } = await source.ssrLoadModule('/src/auth/can.ts')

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

/** Someone who also sees the Assistant, for the voice bar. */
const ME_WITH_ASSISTANT = {
  ...ME,
  user: {
    ...ME.user,
    features: ['calendar.book', 'companies.meetings', 'companies.call_logs', 'companies.companies'],
  },
}

/** Someone with the Deals tick, for their deals with no next meeting. */
const ME_WITH_DEALS = {
  ...ME,
  user: { ...ME.user, features: ['calendar.book', 'companies.meetings', 'companies.deals'] },
}

/** Someone with every tick, for call prep. */
const ME_WITH_ALL = { ...ME, user: { ...ME.user, role: 'admin', features: ALL_FEATURES } }

/** What the command step answers: only the parts the meeting card reads. */
function commandOut(action, readBack, booking = {}, more = {}) {
  return {
    action,
    read_back: readBack,
    company: null,
    person: null,
    meeting: null,
    note_text: null,
    task: null,
    email: null,
    open: null,
    change: null,
    unsure: null,
    booking: {
      state: 'connected',
      company_id: null,
      contact_id: null,
      who: null,
      day: null,
      day_words: '',
      time: null,
      time_words: '',
      starts_at: null,
      time_zone: 'Australia/Melbourne',
      minutes: null,
      place_kind: null,
      place: null,
      found: null,
      choices: [],
      ...booking,
    },
    ...more,
  }
}

/** The company whose page opens call prep, with Jo to call. */
const COMPANY = companyFx.detail({
  key: bx.COMPANY.id,
  name: bx.COMPANY.name,
  domain: 'northwind.example',
  owner: 'Jo Sample',
  people: [{ id: bx.JO.id, name: bx.JO.name, title: bx.JO.job_title, phone: null }],
})

// --- The fake backend ---------------------------------------------------------------------------

/** A booking while it is being sent, on my list (`state.lists`). */
const SENDING_ID = '0b0b0b0b-1111-2222-3333-000000000000'

/**
 * `state` keeps what changes between requests (the bookings) and every write (`state.wrote`). A
 * check sets the rest: what the draft, the clash and the command answer, how long each answer takes
 * (`state.takes`, in ms), how many bookings' answers are lost on their way back (`state.lose`),
 * which write never arrives at all (`state.drops`), whether my list has a booking from the moment it
 * is sent (`state.lists`, as the real one), whether this account can make Teams meetings, what
 * Outlook adds to a booking (`state.made`), the client meetings, for the checks that need them
 * (`state.meetings`), and my deals with no next meeting (`state.deals`), which bring the line at the
 * top and the client meetings with them. `state.weeks` has what each read of the week asked. As the
 * real one, it takes one guest at one time once, whatever the key.
 */
function newState(changes = {}) {
  return {
    bookings: new Map([
      [bx.BOOKING_ID, bx.NORTHWIND_BOOKING],
      [bx.PAST_BOOKING_ID, bx.PAST_BOOKING],
    ]),
    byKey: new Map(),
    wrote: [],
    draft: null,
    clash: null,
    lose: 0,
    lists: false,
    drops: null,
    weeks: [],
    teamsOk: true,
    made: {},
    meetings: null,
    deals: null,
    /** For the Assistant's checks: who is signed in, the call notes' switches, the command. */
    me: null,
    options: cardFx.options(),
    command: null,
    ...changes,
    takes: { check: 0, clash: 0, times: 0, book: 0, command: 0, ...changes.takes },
  }
}

/** My deals still with no next meeting: one leaves as soon as its company's meeting is booked. */
function dealsOf(state) {
  const met = [...state.byKey.values()].map((id) => state.bookings.get(id).company?.id)
  return state.deals.filter((deal) => !met.includes(deal.company_key))
}

/** The draft says back what it was asked. A move starts from its meeting's own time. */
function draftOf(state, body) {
  if (state.draft) return state.draft(body)
  const teams = { teams_ok: state.teamsOk }
  const moved = state.bookings.get(body.booking_id)
  if (!moved) return bx.draftFor(body, teams)
  const timed = body.starts_at || body.day || body.time
  return bx.draftFor(
    timed ? body : { ...body, starts_at: moved.starts_at },
    { ...teams, company: moved.company, title: moved.title },
    moved,
  )
}

/** The week as Outlook has it by now: what was booked, moved and cancelled here is in it. */
function weekOf(state) {
  const known = fx.EVENTS.flatMap((event) => {
    const booking = state.bookings.get(event.booking_id)
    if (!booking) return [event]
    if (booking.status === 'cancelled') return []
    return [{ ...event, starts_at: booking.starts_at, ends_at: booking.ends_at }]
  })
  const made = [...state.byKey.values()].map((id) => state.bookings.get(id))
  return fx.weekOut([
    ...known,
    ...made
      .filter((booking) => booking.status !== 'cancelled')
      .map((booking) =>
        fx.event({
          id: `e-${booking.id}`,
          title: booking.title,
          starts_at: booking.starts_at,
          ends_at: booking.ends_at,
          place: booking.place,
          booked_here: true,
          booking_id: booking.id,
          company_name: booking.company?.name ?? null,
        }),
      ),
  ])
}

const OUTLOOK_DOWN = {
  title: "Outlook can't be reached",
  status: 503,
  detail: 'Try again in a minute.',
  code: 'outlook_unavailable',
  request_id: 'T1',
}

const alreadyBooked = (stands) => ({
  title: 'Already booked',
  status: 409,
  detail: `You have a meeting with ${stands.contact.name} at that time already: ${stands.when_label}.`,
  code: 'already_booked',
  request_id: 'T1',
})

function answerWith(state) {
  return async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const method = request.method()
    // A page that closed meanwhile wants no answer.
    const answer = (what) => route.fulfill(what).catch(() => undefined)
    const json = (body, status = 200) =>
      answer({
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
          request_id: 'T1',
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
    if (path === '/auth/me') return json(state.me ?? ME)
    if (path === '/companies/call-notes/options') return json(state.options)
    if (path === '/companies/assistant/names') return json({ names: [], places: [] })
    if (path === '/companies/assistant/command' && method === 'POST') {
      state.wrote.push({ what: 'command', body })
      await wait(state.takes.command)
      return state.command ? json(state.command) : missing()
    }
    if (path === `/companies/${COMPANY.key}`) return json(COMPANY)
    if (path === '/companies/preps/today') return json([])
    if (path === '/companies/preps' && method === 'POST')
      return json(
        {
          title: 'Call prep is off',
          status: 409,
          detail: 'Call scripts are off in this check.',
          code: 'prep_off',
          request_id: 'T1',
        },
        409,
      )
    if (path === '/calendar/connection') return json(fx.connectionOut({ teams_ok: state.teamsOk }))
    if (path === '/calendar/week') {
      state.weeks.push(url.search)
      const start = url.searchParams.get('start')
      if (start !== null && start !== fx.THIS_MONDAY) return json(fx.weekOut([], {}, start))
      return json(weekOf(state))
    }
    if (path === '/companies/deals/no-next-meeting' && state.deals) {
      state.wrote.push({ what: 'deals' })
      return json(dx.dealsToMeet(dealsOf(state)))
    }
    if (path === '/companies/meetings/range' && (state.meetings || state.deals)) {
      const range = mx.rangeOf(state.meetings ?? mx.MEETINGS, {
        start: url.searchParams.get('start'),
        days: Number(url.searchParams.get('days') ?? 7),
        who: url.searchParams.get('who') ?? 'mine',
      })
      const waiting = state.deals ? { deals_no_meeting: dealsOf(state).length } : {}
      return json({ ...range, top: { ...range.top, ...waiting } })
    }
    if (path === '/calendar/free-times') {
      await wait(state.takes.times)
      return json(bx.freeTimesOut())
    }
    if (path === '/calendar/clash' && method === 'POST') {
      await wait(state.takes.clash)
      const found = state.clash ? state.clash(body) : bx.clashOut()
      return found === null ? json(OUTLOOK_DOWN, 503) : json(found)
    }
    if (path === '/calendar/bookings/draft' && method === 'POST') {
      await wait(state.takes.check)
      return json(draftOf(state, body ?? {}))
    }
    if (path === '/calendar/bookings' && method === 'GET') {
      if (state.drops === 'list') return route.abort('connectionreset')
      const items = [...state.bookings.values()]
      return json({ items, total: items.length, limit: 100, offset: 0 })
    }
    if (path === '/calendar/bookings' && method === 'POST') {
      if (state.drops === 'book') return route.abort('connectionreset')
      state.wrote.push({ what: 'book', body, at: performance.now() })
      if (state.lists) {
        // As the real server: it is on my list, as being sent, before Outlook is asked.
        const going = { title: body.title, starts_at: body.starts_at, ends_at: body.ends_at }
        const row = bx.bookingOut({ id: SENDING_ID, ...going, status: 'sending', error: null })
        state.bookings.set(SENDING_ID, { ...row, needs_finish: true })
      }
      await wait(state.takes.book)
      state.bookings.delete(SENDING_ID)
      const before = state.byKey.get(body.send_key)
      if (before) return json(state.bookings.get(before))
      const stands = [...state.byKey.values()]
        .map((id) => state.bookings.get(id))
        .find(
          (its) =>
            its.status !== 'cancelled' &&
            its.contact?.id === body.contact_id &&
            Date.parse(its.starts_at) === Date.parse(body.starts_at),
        )
      if (stands) return json(alreadyBooked(stands), 409)
      const made = bx.bookingOut({
        id: `0b0b0b0b-1111-2222-3333-${String(state.byKey.size + 1).padStart(12, '0')}`,
        title: body.title,
        starts_at: body.starts_at,
        ends_at: body.ends_at,
        when_label: bx.whenLabel(body.starts_at),
        source: body.source,
        ...bx.puts(body),
        ...state.made,
      })
      state.bookings.set(made.id, made)
      state.byKey.set(body.send_key, made.id)
      if (state.lose > 0) {
        // The server booked it, and its answer never arrives.
        state.lose -= 1
        return route.abort('connectionreset')
      }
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
    if (state.drops === what) return route.abort('connectionreset')
    state.wrote.push({ what, id, body })
    if (what === 'move') {
      const moved = {
        ...booking,
        status: 'moved',
        starts_at: body.starts_at,
        ends_at: body.ends_at,
        when_label: bx.whenLabel(body.starts_at),
        ...bx.puts(body),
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
    if (what === 'follow-up/skip') {
      const skipped = { ...booking, follow_up: 'skipped' }
      state.bookings.set(id, skipped)
      return json(skipped)
    }
    if (what === 'follow-up/send') {
      const done = { ...booking, follow_up: 'done' }
      state.bookings.set(id, done)
      return json({ status: 'done', detail: null, booking: done })
    }
    return missing()
  }
}

// --- A browser of its own -----------------------------------------------------------------------

/** In the page: the clock says the tests' time, and it runs, since a closed tab's booking waits. */
function shiftClock(shift) {
  const Real = Date
  window.Date = class extends Real {
    constructor(...given) {
      if (given.length === 0) super(Real.now() + shift)
      else super(...given)
    }

    static now() {
      return Real.now() + shift
    }
  }
}

/** Chrome by its own name: a Chromium with no screen isn't one the site trusts to hear speech. */
const CHROME =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'

/** In the page: a stand-in for the browser's speech service. `__say` is what it hears. */
function hearsWords() {
  const started = []
  const soon = (call) => queueMicrotask(() => call?.())
  class Ear {
    start() {
      started.push(this)
      soon(() => this.onstart?.())
    }

    stop() {
      soon(() => this.onend?.())
    }

    abort() {}
  }
  window.SpeechRecognition = Ear
  window.webkitSpeechRecognition = Ear
  window.__say = (words) => {
    const result = Object.assign([{ transcript: words }], { isFinal: true })
    started.at(-1).onresult({ resultIndex: 0, results: [result] })
  }
}

/** One browser: its tabs share what is kept in it, and one fake backend. `ear`: it hears words. */
async function newBrowser(
  browser,
  size,
  { dark = false, phone = false, still = false, mic = false, ear = false, state } = {},
) {
  const context = await browser.newContext({
    permissions: mic || ear ? ['microphone'] : [],
    ...(ear ? { userAgent: CHROME } : {}),
    ...MELBOURNE,
    viewport: size,
    colorScheme: dark ? 'dark' : 'light',
    reducedMotion: still ? 'reduce' : 'no-preference',
    isMobile: phone,
    hasTouch: phone,
    // The built site has a service worker. The answers here must be the only ones.
    serviceWorkers: 'block',
  })
  if (dark) {
    await context.addInitScript(() => {
      window.localStorage.setItem('lead-finder-theme', 'dark')
    })
  }
  if (ear) await context.addInitScript(hearsWords)
  await context.addInitScript(shiftClock, NOW.getTime() - Date.now())
  await context.route('**/api/v1/**', answerWith(state))
  return context
}

/** A page in a browser of its own. `closeAll` closes both. */
async function newPage(browser, size, options) {
  const context = await newBrowser(browser, size, options)
  return context.newPage()
}

const closeAll = (page) => page.context().close()

// --- What a page is checked with ----------------------------------------------------------------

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
        // A row that scrolls sideways on purpose (a segmented control on a phone, DESIGN.md
        // "Touch"): what is past its edge is a swipe away, not cut off.
        const row = element.closest('[role=radiogroup]')
        if (row && row !== element && getComputedStyle(row).overflowX === 'auto') continue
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

/** Waits until the website is the person's: its opening screen has lifted, and the fonts are in. */
async function settled(page) {
  await page.locator('#splash').waitFor({ state: 'detached', ...LONG })
  await page.evaluate(() => document.fonts.ready)
}

/** Opens the Calendar tab. With a card's own address, the card is over the page as it loads. */
async function openCalendar(page, path = 'calendar') {
  await page.goto(`${base}${path}`)
  await settled(page)
  if (path !== 'calendar') return
  await page.getByRole('heading', { level: 1, name: 'Calendar' }).waitFor(LONG)
  await page.getByText('Northwind fit-out meeting').first().waitFor(LONG)
}

/** What has the focus, in a few words. */
function focused(page) {
  return page.evaluate(() => {
    const element = document.activeElement
    if (!element || element === document.body) return ''
    if (element.getAttribute('data-slot') === 'booking-flow') return 'the card'
    // A key drawn on a button ("N") is for the eye only.
    const words = element.cloneNode(true)
    for (const hidden of words.querySelectorAll('[aria-hidden=true]')) hidden.remove()
    return (element.getAttribute('aria-label') ?? words.textContent ?? '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 60)
  })
}

/** Until the focus is on what says these words. */
async function focusOn(page, words) {
  for (const end = Date.now() + 30_000; Date.now() < end; await page.waitForTimeout(50)) {
    if ((await focused(page)) === words) return
  }
  throw new Error(`The focus never came to "${words}": it is on "${await focused(page)}"`)
}

const count = (state, what) => state.wrote.filter((one) => one.what === what).length
const sentOf = (state, what) => state.wrote.filter((one) => one.what === what)
const opener = (page) => page.getByRole('button', { name: 'Book a meeting' })
const bookCard = (page) => page.getByRole('dialog', { name: /^Book a meeting/ })
const bookIt = (card) => card.getByRole('button', { name: /^Book it/ })
const toastOf = (page, words) => page.locator('[data-sonner-toast]').filter({ hasText: words })
const undoOf = (page) => page.locator('[data-sonner-toast]').getByRole('button', { name: 'Undo' })
const said = async (locator) => ((await locator.textContent()) ?? '').replace(/\s+/g, ' ').trim()

/** The card is open, and "Book it" can be pressed: the card's first 0.4 seconds are over too. */
async function cardReady(page, name = /^Book a meeting/, button = /^Book it/) {
  const card = page.getByRole('dialog', { name })
  await card.waitFor(LONG)
  await card.getByRole('button', { name: button }).waitFor(LONG)
  await page.waitForFunction(
    () => !document.querySelector('[role=dialog] [data-slot=booking-actions] button:disabled'),
    undefined,
    LONG,
  )
  await page.waitForTimeout(GUARD_MS + 50)
  return card
}

/** Whether the box's own title is in view: a card taller than its box opens at its top. */
function titleInView(page) {
  return page.evaluate(() => {
    const box = document.querySelector('[role=dialog]:has([data-slot=booking-flow])')
    const title = document.getElementById(box?.getAttribute('aria-labelledby') ?? '')
    if (!title) return false
    const rect = title.getBoundingClientRect()
    const hit = document.elementFromPoint(rect.x + 4, rect.y + rect.height / 2)
    return hit !== null && title.contains(hit)
  })
}

/** The room under the card's buttons, in pixels: they never touch the edge of their box. */
function roomUnderButtons(page) {
  return page.evaluate(() => {
    const row = document.querySelector('[role=dialog] [data-slot=booking-actions]')
    const box = row?.closest('[role=dialog], [data-slot=mic-sheet]')
    if (!row || !box) return 0
    const ends = [...row.querySelectorAll('button')].map(
      (one) => one.getBoundingClientRect().bottom,
    )
    return Math.round(box.getBoundingClientRect().bottom - Math.max(...ends))
  })
}

/** What the card says of my calendar, once it has answered. */
async function calendarSays(page) {
  const line = page.locator('[data-slot=booking-calendar]')
  await page.waitForFunction(
    () =>
      !['none', 'checking'].includes(
        document.querySelector('[data-slot=booking-calendar]')?.dataset.look ?? 'none',
      ),
    undefined,
    LONG,
  )
  return said(line)
}

/** Whether `what` keeps being true until `ms` have passed. */
async function stays(page, ms, what) {
  const until = performance.now() + ms
  while (performance.now() < until) {
    if (!(await what())) return false
    await page.waitForTimeout(100)
  }
  return true
}

// --- The laptop, by keyboard only ---------------------------------------------------------------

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
  check(await titleInView(page), `${at}: it opens at its top, with its title in view`)
  check(
    (await card.getByText('Jo Sample').first().isVisible()) &&
      (await card.getByLabel('Day').inputValue()) === '2026-12-09' &&
      (await card.getByLabel('Time').inputValue()) === '10:00',
    `${at}: the card says who and when`,
  )
  check((await calendarSays(page)) === FREE, `${at}: under When it says that I'm free then`)
  report(`${at}, the booking card`, await measure(page, '[data-slot=booking-dialog]', false), false)
  await shot(page, 'book-1440-1-card')

  await page.keyboard.press('Enter')
  // A double press: the focus is on "Book a meeting" again, and its second Enter lands there.
  await page.keyboard.press('Enter')
  await card.waitFor({ state: 'hidden' })
  const message = toastOf(page, 'Booking Northwind, Wed 9 Dec, 10:00 am')
  await message.waitFor()
  check(
    (await focused(page)) === 'Book a meeting',
    `${at}: Enter closes the card, and the focus is back on "Book a meeting" (${await focused(page)})`,
  )
  await page.waitForTimeout(GUARD_MS + 200)
  check(
    (await bookCard(page).count()) === 0 && (await undoOf(page).isVisible()),
    `${at}: a second Enter at once opens no card and undoes nothing`,
  )
  report(`${at}, the message`, await measure(page, '[data-sonner-toast]', false), false)
  const onItsWay = page.locator('[data-on-its-way=booking]')
  check(
    (await onItsWay.count()) === 1 && (await said(onItsWay)).includes('Booking…'),
    `${at}: the week shows the meeting, marked "Booking…"`,
  )
  check(count(state, 'book') === 0, `${at}: nothing is sent while Undo is there`)
  await shot(page, 'book-1440-2-message')
  await toastOf(page, BOOKED).waitFor(ENDED)
  const [first] = sentOf(state, 'book')
  check(
    count(state, 'book') === 1,
    `${at}: the meeting is booked once (${String(count(state, 'book'))})`,
  )
  check(
    first?.body?.source === 'calendar' && !JSON.stringify(first.body).includes('@'),
    `${at}: what was sent says where it was booked, and carries no email`,
  )
  const booked = page.getByRole('button', { name: /^Contour and Northwind.*Booked here/ })
  await booked.waitFor(ENDED)
  check(
    (await booked.count()) === 1 && (await page.locator('[data-on-its-way]').count()) === 0,
    `${at}: the week then has it once, as booked here`,
  )
  await shot(page, 'book-1440-3-booked')

  // --- Undo by Esc, with everything typed -------------------------------------------------------
  check((await focused(page)) === 'Book a meeting', `${at}: the focus hasn't moved meanwhile`)
  await page.keyboard.press('Enter')
  const again = await cardReady(page)
  await again.getByLabel('Title', { exact: true }).fill('Test fit walk-through')
  await again.getByLabel('Time').fill('14:30')
  await bookIt(again).focus()
  await page.keyboard.press('Enter')
  await again.waitFor({ state: 'hidden' })
  await undoOf(page).waitFor()
  await page.waitForTimeout(600)
  await page.keyboard.press('Escape')
  const back = await cardReady(page)
  const typed = async (card) =>
    (await card.getByLabel('Title', { exact: true }).inputValue()) === 'Test fit walk-through' &&
    (await card.getByLabel('Time').inputValue()) === '14:30'
  check(await typed(back), `${at}: Esc brings the card back with the typed title and time`)
  check(
    (await focused(page)) === 'the card' && (await undoOf(page).count()) === 0,
    `${at}: the focus is on the card again, and the message is gone (${await focused(page)})`,
  )

  // --- Undo by the message's own button ---------------------------------------------------------
  await page.keyboard.press('Enter')
  await back.waitFor({ state: 'hidden' })
  await undoOf(page).waitFor()
  await page.waitForTimeout(GUARD_MS + 100)
  // The toaster's own key, from anywhere on the page.
  await page.keyboard.press('Alt+KeyT')
  for (let presses = 0; presses < 5 && (await focused(page)) !== 'Undo'; presses += 1) {
    await page.keyboard.press('Tab')
  }
  check((await focused(page)) === 'Undo', `${at}: Alt+T and Tab reach the message's Undo`)
  await shot(page, 'book-1440-4-undo-focus')
  await page.keyboard.press('Enter')
  const third = await cardReady(page)
  check(
    (await typed(third)) && (await focused(page)) === 'the card',
    `${at}: Undo brings the card back with everything typed, and the focus on it (${await focused(page)})`,
  )
  await shot(page, 'book-1440-5-back')
  await page.waitForTimeout(PAST_HOLD)
  check(count(state, 'book') === 1, `${at}: after Undo nothing is sent`)
  await page.keyboard.press('Escape')
  await third.waitFor({ state: 'hidden' })
  await focusOn(page, 'Book a meeting')
  check(
    new URL(page.url()).search === '' && (await bookCard(page).count()) === 0,
    `${at}: Esc closes the card, with the focus on "Book a meeting", and the address is plain again`,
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
  await shot(page, 'move-1440-1-card')
  await moving.getByRole('button', { name: 'Fri 11 Dec, 9:30 am' }).focus()
  await page.keyboard.press('Enter')
  await moving.getByRole('button', { name: /^Move it/ }).focus()
  await page.keyboard.press('Enter')
  await moving.waitFor({ state: 'hidden' })
  await toastOf(page, 'Moving Northwind to Fri 11 Dec, 9:30 am').waitFor()
  const movingEvent = page.locator('[data-on-its-way=moving]')
  await movingEvent.waitFor()
  check(
    (await movingEvent.count()) === 1 &&
      (await event.count()) === 1 &&
      (await said(movingEvent)).includes('Moving…'),
    `${at}: the week shows the meeting once, at its new time, marked "Moving…"`,
  )
  check(
    NORTHWIND.test(await focused(page)),
    `${at}: the focus is on the event while it moves (${await focused(page)})`,
  )
  await shot(page, 'move-1440-2-message')
  // Its own card says why Move and Cancel are off. (An Enter at once is the second of a double.)
  await page.waitForTimeout(GUARD_MS)
  await event.focus()
  await page.keyboard.press('Enter')
  await actions.waitFor()
  check(
    (await actions.getByRole('button', { name: /^Moving…/ }).getAttribute('aria-disabled')) ===
      'true',
    `${at}: Move is off meanwhile, and says "Moving…"`,
  )
  await shot(page, 'move-1440-3-off')
  await page.keyboard.press('Escape')
  await actions.waitFor({ state: 'hidden' })
  const stillMoving = (await undoOf(page).count()) === 1
  check(stillMoving, `${at}: an Esc that closes the event's card undoes nothing`)
  await toastOf(page, MOVED).waitFor(ENDED)
  const moved = sentOf(state, 'move')
  check(
    moved.length === 1 && moved[0].id === bx.BOOKING_ID && moved[0].body.starts_at === bx.FRI_930,
    `${at}: Move sends one move, to the free time picked (${String(moved.length)})`,
  )
  await page.waitForFunction(() => !document.querySelector('[data-on-its-way]'), undefined, ENDED)
  check(
    NORTHWIND.test(await focused(page)),
    `${at}: after a move the focus is on the event (${await focused(page)})`,
  )

  // --- Cancel -------------------------------------------------------------------------------------
  await event.focus()
  await page.keyboard.press('Enter')
  await actions.waitFor()
  await actions.getByRole('button', { name: /^Cancel meeting/ }).focus()
  await page.keyboard.press('Enter')
  const box = page.getByRole('alertdialog', { name: 'Cancel this meeting?' })
  await box.waitFor()
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Keep it')
  check(true, `${at}: Cancel asks first, with the focus on "Keep it"`)
  await shot(page, 'cancel-1440')
  await page.keyboard.press('Tab')
  check(
    (await focused(page)) === 'Cancel the meeting',
    `${at}: Tab reaches "Cancel the meeting" (${await focused(page)})`,
  )
  await page.keyboard.press('Enter')
  await toastOf(page, 'Meeting cancelled.').waitFor(ENDED)
  await box.waitFor({ state: 'hidden' })
  check(
    count(state, 'cancel') === 1,
    `${at}: one cancel is sent (${String(count(state, 'cancel'))})`,
  )
  await closeAll(page)
}

// --- How a booking ends -------------------------------------------------------------------------

/** A server that says "That time has passed." of 8:00 in the morning, and takes `ms` to say it. */
function pastAtEight(ms, more = {}) {
  return newState({
    takes: { check: ms },
    draft: (body) =>
      bx.draftFor(
        body,
        body.time === '08:00'
          ? {
              ready: false,
              in_past: true,
              problems: [{ code: 'in_past', words: bx.BOOKING_WORDS.inPast }],
            }
          : {},
      ),
    ...more,
  })
}

/** Opens the card from the page's button with a click, types a time, and presses at once. */
async function bookAt(page, time) {
  await opener(page).click()
  const card = await cardReady(page)
  // This very card: another may be back before it is looked for.
  const itself = await card.elementHandle()
  if (time !== null) await card.getByLabel('Time').fill(time)
  await bookIt(card).click()
  await itself.waitForElementState('hidden')
}

/** To another page, as a person goes: after the moment that takes no second press. */
async function toHome(page) {
  await page.waitForTimeout(GUARD_MS)
  await page.getByRole('link', { name: 'Home', exact: true }).first().click()
  await page.waitForFunction(() => window.location.pathname === '/')
}

/**
 * Tab through a box, from its top to its row of buttons, and back with Shift+Tab: what was under
 * that row when it had the focus, and how many stops there were (T2-11).
 */
async function tabThrough(page, buttons) {
  const under = []
  const stop = async (key) => {
    await page.keyboard.press(key)
    await page.waitForTimeout(30)
    return page.evaluate((buttons) => {
      const one = document.activeElement
      const row = document.querySelector(buttons)
      if (!one || !row || row.contains(one)) return null
      const name = one.labels?.[0]?.textContent ?? one.getAttribute('aria-label') ?? one.textContent
      const rect = one.getBoundingClientRect()
      return {
        name: name.trim().replace(/\s+/g, ' ').slice(0, 30),
        // One that is taller than the room over the buttons is seen from its top.
        under: Math.round(Math.min(rect.bottom, rect.top + 44) - row.getBoundingClientRect().top),
      }
    }, buttons)
  }
  const look = (seen) => {
    if (seen.under > 0) under.push(`${seen.name} by ${seen.under}px`)
  }
  let down = 0
  for (let seen = await stop('Tab'); seen !== null && down < 60; seen = await stop('Tab')) {
    down += 1
    look(seen)
  }
  for (let up = 0; up < down; up += 1) {
    const seen = await stop('Shift+Tab')
    if (seen !== null) look(seen)
  }
  return { under, stops: down }
}

async function clearOfTheButtons(browser) {
  for (const [size, phone] of [
    [LAPTOP, false],
    [{ width: 1280, height: 800 }, false],
    [PHONE, true],
    [{ width: PHONE.height, height: PHONE.width }, true],
  ]) {
    const at = `Tab at ${String(size.width)}`
    const state = newState({ options: cardFx.options({ voice_tool: 'typing' }) })
    const page = await newPage(browser, size, { phone, state })
    await openCalendar(page, 'calendar?book=1')
    const card = await cardReady(page)
    await speakOf(card).click()
    await speakBox(card).fill('On Zoom')
    await card.getByRole('radio', { name: 'Online' }).click()
    // By arrow: to Google Meet, and back to Zoom.
    await card.getByRole('radio', { name: 'Microsoft Teams' }).focus()
    for (const [key, name] of [
      ['ArrowLeft', 'Google Meet'],
      ['ArrowLeft', 'Zoom'],
    ]) {
      await page.keyboard.press(key)
      const platform = card.getByRole('radio', { name })
      check(
        (await platform.getAttribute('aria-checked')) === 'true' &&
          (await platform.evaluate((one) => one === document.activeElement)),
        `${at}: an arrow picks ${name}, with the focus on it`,
      )
    }
    await card.getByLabel('Zoom link').fill(bx.ZOOM_LINK)
    await page.waitForTimeout(500)
    await card.locator('[data-slot=booking-flow]').focus()
    const inCard = await tabThrough(page, '[data-slot=booking-actions]')
    check(
      inCard.stops > 15 && inCard.under.length === 0,
      `${at}: in the card, none of the ${inCard.stops} stops is under "Book it" ${inCard.under.join('; ')}`,
    )
    // To the title, as a person gets there.
    await card.getByLabel('Day', { exact: true }).focus()
    const title = card.getByLabel('Title')
    for (let stop = 0; stop < 24; stop += 1) {
      await page.keyboard.press('Tab')
      if (await title.evaluate((one) => one === document.activeElement)) break
    }
    await page.waitForTimeout(200)
    await shot(page, `focus-${String(size.width)}-title`)

    await page.goto(`${base}calendar?follow_up=${bx.PAST_BOOKING_ID}`)
    const follow = page.getByRole('dialog', { name: /^How did it go\?/ })
    await follow.getByLabel('What happened, in your own words').fill('They want a proposal.')
    await follow.getByRole('button', { name: 'Sort it' }).click()
    await follow.locator('[data-slot=follow-up-card]').waitFor(LONG)
    await page.waitForTimeout(300)
    await follow.focus()
    const inFollowUp = await tabThrough(page, '[data-slot=follow-up-actions]')
    check(
      inFollowUp.stops > 4 && inFollowUp.under.length === 0,
      `${at}: in "How did it go?", none of the ${inFollowUp.stops} stops is under its buttons ${inFollowUp.under.join('; ')}`,
    )
    await closeAll(page)
  }
}

/** Booked for a week that isn't on the screen: "Show it" goes there, and Back leaves the page. */
async function inAnotherWeek(browser) {
  for (const [size, phone] of [
    [LAPTOP, false],
    [PHONE, true],
  ]) {
    const at = `booked for next week at ${String(size.width)}`
    const page = await newPage(browser, size, { phone, state: newState() })
    await page.goto(`${base}companies`)
    await settled(page)
    await page.evaluate(() => {
      window.history.pushState(null, '', '/calendar')
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
    })
    await opener(page).waitFor(LONG)
    await opener(page).click()
    const card = await cardReady(page)
    await card.getByLabel('Day', { exact: true }).fill('2026-12-16')
    await bookIt(card).click()
    const done = toastOf(page, BOOKED)
    await done.waitFor(ENDED)
    const show = done.getByRole('button', { name: 'Show it' })
    await shot(page, `ends-${String(size.width)}-show-it`)
    await show.click()
    await page.getByText('Contour and Northwind').first().waitFor(LONG)
    await done.waitFor({ state: 'hidden' })
    check(
      new URL(page.url()).search.includes('week=2026-12-14'),
      `${at}: "Show it" shows the meeting's week, and the message goes`,
    )
    await page.goBack()
    await page.waitForTimeout(500)
    check(
      new URL(page.url()).pathname === '/companies',
      `${at}: one Back is the page before (${new URL(page.url()).pathname})`,
    )
    await closeAll(page)
  }
}

async function theEnds(browser) {
  await inAnotherWeek(browser)
  const at = 'how it ends'

  // --- Something to fix, on the same page: the card comes back ----------------------------------
  const state = pastAtEight(300)
  const page = await newPage(browser, LAPTOP, { state })
  await openCalendar(page)
  await bookAt(page, '08:00')
  const back = bookCard(page)
  await back.getByRole('alert').waitFor()
  check(
    (await said(back.getByRole('alert'))) === `Not booked yet. ${bx.BOOKING_WORDS.inPast}` &&
      (await back.getByLabel('Time').inputValue()) === '08:00',
    `${at}: something to fix brings the card back with its reason, and the time as typed`,
  )
  check(
    (await leaves(undoOf(page))) && (await bookIt(back).isDisabled()),
    `${at}: its button is off, and the message is gone`,
  )
  await shot(page, 'ends-1440-fix')
  await back.getByLabel('Time').fill('15:00')
  await cardReady(page)
  await bookIt(back).click()
  await toastOf(page, BOOKED).waitFor(ENDED)
  check(
    count(state, 'book') === 1 &&
      sentOf(state, 'book')[0].body.starts_at === bx.inMelbourne('2026-12-09', '15:00'),
    `${at}: with another time it is booked once`,
  )
  await closeAll(page)

  // --- Something to fix, on another page: the message says it -------------------------------------
  // Long enough to be on Home first, also where the website is built as it is asked for.
  const lateState = pastAtEight(3000)
  const late = await newPage(browser, LAPTOP, { state: lateState })
  await openCalendar(late)
  await bookAt(late, '08:00')
  await toHome(late)
  const note = toastOf(late, 'Not booked yet.')
  await note.waitFor(ENDED)
  check(
    (await said(note)).includes(bx.BOOKING_WORDS.inPast) && (await bookCard(late).count()) === 0,
    `${at}: on another page the message says it, with no card over the page`,
  )
  await shot(late, 'ends-1440-fix-elsewhere')
  await late.waitForTimeout(GUARD_MS)
  await note.getByRole('button', { name: 'Open' }).click()
  const opened = bookCard(late)
  await opened.getByRole('alert').waitFor()
  await late.waitForTimeout(300)
  check(
    (await opened.getByLabel('Time').inputValue()) === '08:00' &&
      (await focused(late)) === 'the card' &&
      new URL(late.url()).pathname === '/',
    `${at}: "Open" brings the card back right there, with the focus on it (${await focused(late)})`,
  )
  await late.waitForTimeout(PAST_HOLD)
  check(count(lateState, 'book') === 0, `${at}: nothing was sent`)
  await closeAll(late)

  // --- A page change in the 5 seconds ---------------------------------------------------------------
  const goingState = newState()
  const going = await newPage(browser, LAPTOP, { state: goingState })
  await openCalendar(going)
  await bookAt(going, null)
  await toHome(going)
  check(await undoOf(going).isVisible(), `${at}: on another page the message is still there`)
  await shot(going, 'ends-1440-elsewhere')
  const there = toastOf(going, BOOKED)
  await there.waitFor(ENDED)
  check(count(goingState, 'book') === 1, `${at}: a page change doesn't stop the booking`)
  await shot(going, 'ends-1440-booked-elsewhere')
  await there.getByRole('button', { name: 'Open Calendar' }).click()
  await going.waitForFunction(() => window.location.pathname === '/calendar')
  check(true, `${at}: "Open Calendar" goes there`)
  await closeAll(going)

  // --- A lost answer, found again by itself (T1-6) --------------------------------------------------
  const foundState = newState({ lose: 1 })
  const found = await newPage(browser, LAPTOP, { state: foundState })
  await openCalendar(found)
  await bookAt(found, null)
  await toastOf(found, 'Not confirmed yet.').waitFor(ENDED)
  const unknown = performance.now()
  await toastOf(found, BOOKED).waitFor({ timeout: 20_000 })
  check(
    count(foundState, 'book') === 1 && (await found.locator('[data-sonner-toast]').count()) === 1,
    `${at}: a lost answer becomes "Booked." by itself, ${((performance.now() - unknown) / 1000).toFixed(1)} s later, and nothing is sent again`,
  )
  await closeAll(found)

  // --- A lost answer, and my own list can't be read either --------------------------------------------
  const lostState = newState({ lose: 1, drops: 'list' })
  const lost = await newPage(browser, LAPTOP, { state: lostState })
  await openCalendar(lost)
  await bookAt(lost, null)
  const unsure = toastOf(lost, 'Not confirmed yet.')
  await unsure.waitFor(ENDED)
  check(
    (await said(unsure)).includes("Contour didn't hear back.") &&
      !(await said(unsure)).includes('It waits in Calendar.') &&
      (await leaves(lost.locator('[data-on-its-way]'))),
    `${at}: a lost answer says that nobody knows, and nothing is marked as on its way`,
  )
  await shot(lost, 'ends-1440-unsure')
  await unsure.getByRole('button', { name: 'Try again' }).click()
  await toastOf(lost, 'This meeting with Northwind was already booked').waitFor(ENDED)
  const tries = sentOf(lostState, 'book')
  check(
    tries.length === 2 &&
      tries[0].body.send_key === tries[1].body.send_key &&
      lostState.byKey.size === 1,
    `${at}: "Try again" goes under the same key, and one meeting is booked`,
  )
  await shot(lost, 'ends-1440-tried-again')
  await closeAll(lost)

  // --- Nobody knows whether it moved: the way out (T1-6) --------------------------------------------
  const droppedState = newState({ drops: 'move' })
  const dropped = await newPage(browser, LAPTOP, { state: droppedState })
  await openCalendar(dropped)
  const meeting = dropped.getByRole('button', { name: NORTHWIND })
  const actions = dropped.locator('[data-slot=booked-actions]')
  const moveAndCancel = actions.locator('button')
  await meeting.click()
  await actions.getByRole('button', { name: /^Move/ }).click()
  const toMove = await cardReady(dropped, 'Move the meeting', /^Move it/)
  await toMove.getByRole('button', { name: 'Fri 11 Dec, 9:30 am' }).click()
  await toMove.getByRole('button', { name: /^Move it/ }).click()
  const nobodyKnows = toastOf(dropped, 'Not confirmed yet.')
  await nobodyKnows.waitFor(ENDED)
  await meeting.click()
  await actions.waitFor()
  const off = await moveAndCancel.evaluateAll((all) => all.map((one) => one.ariaDisabled))
  check(
    off.join() === 'true,true',
    `${at}: while nobody knows whether it moved, Move and Cancel are off (${off.join()})`,
  )
  await shot(dropped, 'ends-1440-move-unsure')
  await dropped.keyboard.press('Escape')
  await actions.waitFor({ state: 'hidden' })
  await nobodyKnows.getByRole('button', { name: 'Check Calendar' }).click()
  await nobodyKnows.waitFor({ state: 'detached' })
  await dropped.waitForFunction(() => window.location.search === '?week=2026-12-07')
  check(
    droppedState.weeks.at(-1) === '?fresh=true',
    `${at}: "Check Calendar" opens its week and asks Outlook again (${droppedState.weeks.at(-1)})`,
  )
  await meeting.click()
  await actions.waitFor()
  const on = await moveAndCancel.evaluateAll((all) => all.map((one) => one.ariaDisabled))
  check(
    on.length === 2 && on.every((one) => one === null) && (await meeting.count()) === 1,
    `${at}: then the meeting is there once, and can be moved or cancelled`,
  )
  await shot(dropped, 'ends-1440-checked')
  await closeAll(dropped)
}

// --- A tab that closes --------------------------------------------------------------------------

async function inTwoTabs(browser) {
  const at = 'with two tabs'
  const state = newState()
  const context = await newBrowser(browser, LAPTOP, { state })
  const first = await context.newPage()
  await openCalendar(first)
  const second = await context.newPage()
  await openCalendar(second)
  await second.waitForTimeout(1000)
  await first.bringToFront()
  await opener(first).click()
  const card = await cardReady(first)
  await card.getByLabel('Title', { exact: true }).fill('Test fit walk-through')
  await bookIt(card).click()
  const pressed = performance.now()
  await undoOf(first).waitFor()
  await first.waitForTimeout(1000)
  check(
    (await second.locator('[data-sonner-toast]').count()) === 0,
    `${at}: the other tab leaves a booking that still counts down alone`,
  )
  await first.close()
  await second.bringToFront()
  const quiet = await stays(
    second,
    HOLD_MS - (performance.now() - pressed),
    async () => (await second.locator('[data-sonner-toast]').count()) === 0,
  )
  check(quiet, `${at}: with the tab closed, nothing is offered before the 5 seconds are over`)
  const offer = toastOf(second, "Your booking with Northwind wasn't sent.")
  await offer.waitFor({ timeout: GRACE_MS + 5000 })
  const after = (performance.now() - pressed) / 1000
  check(
    count(state, 'book') === 0,
    `${at}: a closed tab sent nothing, and the other one offers the booking ${after.toFixed(1)} s after the press`,
  )
  await shot(second, 'tabs-1440-offer')
  const third = await context.newPage()
  await openCalendar(third)
  await third.waitForTimeout(GRACE_MS + 1000)
  check(
    (await third.locator('[data-sonner-toast]').count()) === 0,
    `${at}: a third tab doesn't offer it again`,
  )
  await third.close()
  await second.bringToFront()
  await offer.getByRole('button', { name: 'Open' }).click()
  const again = await cardReady(second)
  check(
    (await again.getByLabel('Title', { exact: true }).inputValue()) === 'Test fit walk-through',
    `${at}: "Open" brings the card with what was typed`,
  )
  await second.keyboard.press('Enter')
  await toastOf(second, BOOKED).waitFor(ENDED)
  check(
    count(state, 'book') === 1 && sentOf(state, 'book')[0].body.title === 'Test fit walk-through',
    `${at}: it is then booked once`,
  )
  await context.close()
}

/** Call prep twice: one meeting gets one invite, whichever card is pressed (T1-6). */
async function callPrepInTwoTabs(browser) {
  const TIME = 'Thu 10 Dec, 2:00 pm'
  const timeOf = (box, words = 'Book') => box.getByRole('button', { name: `${words} ${TIME}` })

  // --- Both are open before either books ------------------------------------------------------------
  const at = 'call prep in two tabs'
  const state = newState({ me: ME_WITH_ALL })
  const context = await newBrowser(browser, LAPTOP, { state })
  const first = await context.newPage()
  const firstBox = await openPrep(first)
  const second = await context.newPage()
  const secondBox = await openPrep(second)
  await first.bringToFront()
  await timeOf(firstBox).click(LONG)
  await bookIt(await cardReady(first)).click()
  await undoOf(first).waitFor()
  await second.bringToFront()
  await timeOf(secondBox).click(LONG)
  const card = await cardReady(second)
  await bookIt(card).click()
  const why = card.getByRole('alert')
  await why.waitFor()
  check(
    (await said(why)) === 'Not booked yet. This meeting is being booked in another tab.' &&
      (await undoOf(second).count()) === 0,
    `${at}: the second "Book it" sends nothing, and says why (${await said(why)})`,
  )
  await shot(second, 'tabs-1440-being-booked')
  await first.bringToFront()
  await toastOf(first, BOOKED).waitFor(ENDED)
  await second.bringToFront()
  await second.waitForTimeout(PAST_HOLD)
  check(count(state, 'book') === 1, `${at}: one invite goes out (${String(count(state, 'book'))})`)
  await context.close()

  // --- One closed in the 5 seconds: the time's own button opens its card ------------------------------
  const then = 'call prep after a closed tab'
  const leftState = newState({ me: ME_WITH_ALL })
  const left = await newBrowser(browser, LAPTOP, { state: leftState })
  const closing = await left.newPage()
  await timeOf(await openPrep(closing)).click(LONG)
  const typed = await cardReady(closing)
  await typed.getByLabel('Title', { exact: true }).fill('Test fit walk-through')
  await bookIt(typed).click()
  await undoOf(closing).waitFor()
  await closing.close()
  const next = await left.newPage()
  const nextBox = await openPrep(next)
  const offer = toastOf(next, "Your booking with Northwind wasn't sent.")
  await offer.waitFor({ timeout: PAST_HOLD + GRACE_MS + 5000 })
  await timeOf(nextBox).click(LONG)
  const back = await cardReady(next)
  check(
    (await back.getByLabel('Title', { exact: true }).inputValue()) === 'Test fit walk-through' &&
      (await leaves(offer)),
    `${then}: the time itself opens the card that wasn't sent, and the offer goes`,
  )
  await bookIt(back).click()
  await toastOf(next, BOOKED).waitFor(ENDED)
  await next.waitForTimeout(500)
  check(
    count(leftState, 'book') === 1 && (await next.locator('[data-sonner-toast]').count()) === 1,
    `${then}: it is booked once, and nothing offers it again`,
  )
  await left.close()
}

/**
 * The page is reloaded while its booking is being sent. No message follows it any more, so it is in
 * "Bookings to finish" until Outlook has answered. Then it goes by itself, and the week has it.
 */
async function reloadedWhileSent(browser) {
  const at = 'reloaded while it is sent'
  const state = newState({ lists: true, takes: { book: 9000 } })
  const page = await newPage(browser, LAPTOP, { state })
  await openCalendar(page)
  await opener(page).click()
  const card = await cardReady(page)
  await card.getByLabel('Title', { exact: true }).fill('Test fit walk-through')
  await bookIt(card).click()
  while (count(state, 'book') === 0) await page.waitForTimeout(100)
  await page.waitForTimeout(500)
  await page.reload()
  await settled(page)
  const list = page.locator('[data-slot=unfinished-bookings]')
  await list.waitFor(LONG)
  check(
    (await said(list)).startsWith('1 booking to finish'),
    `${at}: it is in "Bookings to finish", and no message says more than is known`,
  )
  await shot(page, 'tabs-1440-reloaded')
  const before = performance.now()
  await list.waitFor({ state: 'hidden', timeout: 30_000 })
  const event = page.getByRole('button', { name: /^Test fit walk-through/ })
  await event.waitFor(LONG)
  check(
    count(state, 'book') === 1,
    `${at}: once Outlook has it, it goes by itself (${((performance.now() - before) / 1000).toFixed(1)} s later), the week has it, and it was sent once`,
  )
  await shot(page, 'tabs-1440-reloaded-booked')
  await closeAll(page)
}

async function theTabs(browser) {
  await inTwoTabs(browser)
  await reloadedWhileSent(browser)
  await callPrepInTwoTabs(browser)
}

// --- What Outlook says --------------------------------------------------------------------------

/** A client meeting in HubSpot only: Outlook calls its time free, and the page behind shows it. */
async function aClientThen(browser) {
  for (const [size, phone] of [
    [LAPTOP, false],
    [PHONE, true],
  ]) {
    const at = `a client meeting then, at ${String(size.width)}`
    const state = newState({
      me: ME_WITH_ALL,
      // One more at the time of a free one: Thursday at 2:00 pm.
      meetings: [
        ...mx.MEETINGS,
        mx.clientMeeting({ key: 'meeting:9021', starts_at: bx.THU_2, ends_at: bx.THU_3 }),
      ],
    })
    const page = await newPage(browser, size, { phone, state })
    await openCalendar(page, 'calendar?book=2026-12-10T11:00')
    const card = await cardReady(page)
    const line = card.locator('[data-slot=booking-calendar]')
    const words = 'You have Sample Labs at 11:00 am then. You can still book this.'
    await line.getByText('Sample Labs').waitFor(LONG)
    // Outlook has answered by now.
    await page.waitForTimeout(500)
    const times = await card.locator('[data-slot=booking-free-times] button').allInnerTexts()
    check(
      (await said(line)) === words && (await bookIt(card).isVisible()),
      `${at}: the card says which client (${await said(line)})`,
    )
    check(
      times.length === 2 && !times.includes('Thu 10 Dec, 2:00 pm'),
      `${at}: the time of another one isn't offered (${times.join('; ')})`,
    )
    await line.scrollIntoViewIfNeeded()
    await shot(page, `outlook-${String(size.width)}-client`)
    await card.getByRole('button', { name: 'Fri 11 Dec, 9:30 am' }).click()
    await line.getByText(FREE).waitFor(LONG)
    await shot(page, `outlook-${String(size.width)}-free`)
    await closeAll(page)
  }
}

async function whatOutlookSays(browser) {
  await aClientThen(browser)
  const at = 'my calendar at 1440'

  // --- A clash, under When --------------------------------------------------------------------------
  const clashState = newState({ clash: () => bx.clashOut([bx.REVIEW_CLASH]) })
  const clashPage = await newPage(browser, LAPTOP, { state: clashState })
  await openCalendar(clashPage, 'calendar?book=1')
  const clashing = await cardReady(clashPage)
  check(
    (await calendarSays(clashPage)) ===
      'You have another meeting at 10:30 am. Design review. You can still book it.' &&
      (await bookIt(clashing).isEnabled()),
    `${at}: a clash says what else is on then, and "Book it" stays on`,
  )
  await shot(clashPage, 'outlook-1440-clash')
  await closeAll(clashPage)

  // --- A clash that comes after the press: next to Undo -----------------------------------------
  const lateState = newState({
    takes: { clash: 2000 },
    clash: () => bx.clashOut([bx.REVIEW_CLASH]),
  })
  const late = await newPage(browser, LAPTOP, { state: lateState })
  await openCalendar(late)
  await opener(late).click()
  const card = await cardReady(late)
  check(
    (await card.locator('[data-slot=booking-calendar]').getAttribute('data-look')) === 'checking' &&
      (await bookIt(card).isEnabled()),
    `${at}: "Book it" is on while Outlook still thinks`,
  )
  await shot(late, 'outlook-1440-checking')
  await bookIt(card).click()
  const message = toastOf(late, 'You have another meeting at 10:30 am.')
  await message.waitFor()
  check(
    await undoOf(late).isVisible(),
    `${at}: a clash that comes after the press is in the message, next to Undo`,
  )
  await shot(late, 'outlook-1440-late-clash')
  await toastOf(late, BOOKED).waitFor(ENDED)
  check(count(lateState, 'book') === 1, `${at}: it doesn't stop the booking`)
  await closeAll(late)

  // --- A time that has passed -------------------------------------------------------------------------
  const pastState = newState({
    draft: () =>
      bx.draftOut({
        ready: false,
        in_past: true,
        problems: [{ code: 'in_past', words: bx.BOOKING_WORDS.inPast }],
      }),
  })
  const pastPage = await newPage(browser, LAPTOP, { state: pastState })
  await openCalendar(pastPage, 'calendar?book=1')
  const past = bookCard(pastPage)
  await past.getByText(bx.BOOKING_WORDS.inPast).waitFor(LONG)
  check(
    await bookIt(past).isDisabled(),
    `${at}: a time that has passed is said in the server's words, and the button is off`,
  )
  await pastPage.waitForTimeout(GUARD_MS)
  await pastPage.keyboard.press('Enter')
  await pastPage.waitForTimeout(300)
  check(
    (await undoOf(pastPage).count()) === 0 && (await past.isVisible()),
    `${at}: Enter on a card that can't be sent starts nothing`,
  )
  await shot(pastPage, 'outlook-1440-past')
  await closeAll(pastPage)

  // --- Outlook must be connected again ----------------------------------------------------------
  const againPage = await newPage(browser, LAPTOP, {
    state: newState({ clash: () => bx.reconnectFirst() }),
  })
  await openCalendar(againPage, 'calendar?book=1')
  const again = bookCard(againPage)
  await again.getByText(bx.BOOKING_WORDS.connectAgain).waitFor(LONG)
  check(
    (await bookIt(again).isDisabled()) &&
      (await again.getByRole('button', { name: 'Connect Outlook calendar' }).isVisible()),
    `${at}: Outlook that must be connected again is said with the way to, and the button is off`,
  )
  await shot(againPage, 'outlook-1440-reconnect')
  await closeAll(againPage)

  // --- Outlook doesn't answer -------------------------------------------------------------------------
  const downPage = await newPage(browser, LAPTOP, { state: newState({ clash: () => null }) })
  await openCalendar(downPage, 'calendar?book=1')
  const down = await cardReady(downPage)
  check(
    (await calendarSays(downPage)) === "Outlook didn't answer, so your calendar wasn't checked." &&
      (await bookIt(down).isEnabled()),
    `${at}: Outlook that doesn't answer is said, and "Book it" stays on`,
  )
  await shot(downPage, 'outlook-1440-down')
  await closeAll(downPage)
  await whileOneCounts(browser)
}

/** One booking counts, and the next card is opened at once: its hour is never offered twice (T1-6). */
async function whileOneCounts(browser) {
  const wednesday = 'Wed 9 Dec, 10:00 am'
  for (const [size, phone] of [
    [LAPTOP, false],
    [PHONE, true],
  ]) {
    const at = `the next card at ${String(size.width)}`
    let client = {}
    const state = newState({ draft: (body) => bx.draftFor(body, client) })
    const page = await newPage(browser, size, { phone, dark: phone, state })
    await openCalendar(page)
    await opener(page).click()
    const first = await cardReady(page)
    const offered = (card) => card.locator('[data-slot=booking-free-times] button').allInnerTexts()
    await first.getByRole('button', { name: wednesday }).click()
    check(
      (await offered(first)).length === 3 && (await calendarSays(page)) === FREE,
      `${at}: the first card offers 3 free times`,
    )
    await bookIt(first).click()
    await first.waitFor({ state: 'hidden' })
    await page.waitForTimeout(GUARD_MS)
    client = { company: LABS, contact: bx.SAM }
    await opener(page).click()
    const next = await cardReady(page)
    // Another client, at the very same time.
    await next.getByLabel('Time').fill('11:00')
    await next.getByText('Sam Sample').first().waitFor(LONG)
    await next.getByLabel('Time').fill('10:00')
    const line = next.locator('[data-slot=booking-calendar]')
    await line.getByText('You can still book this.').waitFor(LONG)
    const times = await offered(next)
    check(
      times.length === 2 && !times.includes(wednesday) && (await undoOf(page).isVisible()),
      `${at}: while that one counts, its time isn't offered (${times.join('; ')})`,
    )
    check(
      (await said(line)) === "You're booking Northwind at 10:00 am. You can still book this." &&
        (await line.getAttribute('data-look')) === 'clash' &&
        (await bookIt(next).isEnabled()),
      `${at}: the card says so at that time, and "Book it" stays on (${await said(line)})`,
    )
    await readable(page, `${at}: its line`, ['[data-slot=booking-calendar] span'])
    await line.scrollIntoViewIfNeeded()
    await shot(page, `outlook-${String(size.width)}-own-clash`)
    await closeAll(page)
    await bothCount(browser, size, phone)
  }
}

/** Two bookings count down at once: both messages show whole, and each has its own Undo. */
async function bothCount(browser, size, phone) {
  const at = `two that count at ${String(size.width)}`
  const state = newState()
  const page = await newPage(browser, size, { phone, state })
  await openCalendar(page)
  for (const time of ['11:00', '15:00']) {
    state.takes.check = 0
    await opener(page).click()
    const card = await cardReady(page)
    // The server is slow to check the new time, so the first can still be undone at the second.
    state.takes.check = 9000
    await card.getByLabel('Time').fill(time)
    await bookIt(card).click()
    await card.waitFor({ state: 'hidden' })
    await page.waitForTimeout(GUARD_MS)
  }
  await page.waitForTimeout(500)
  const undos = await undoOf(page).all()
  const free = await Promise.all(undos.map(isFree))
  const tops = await Promise.all(undos.map((one) => one.boundingBox()))
  check(
    undos.length === 2 && free.every(Boolean) && Math.abs(tops[0].y - tops[1].y) > 60,
    `${at}: both messages show whole, each with its Undo`,
  )
  await shot(page, `outlook-${String(size.width)}-both`)
  // The older one: it couldn't be reached before.
  await undos[1].click()
  const back = bookCard(page)
  await back.waitFor(LONG)
  // Its own message fades.
  await page.waitForTimeout(600)
  check(
    (await back.getByLabel('Time').inputValue()) === '11:00' && (await undoOf(page).count()) === 1,
    `${at}: Undo on the older one brings that card back, and the other goes on`,
  )
  await closeAll(page)
}

// --- Call prep ----------------------------------------------------------------------------------

/** Opens call prep for Northwind. Jo is the only person there, so the call is with Jo. */
async function openPrep(page) {
  await page.goto(`${base}companies/${COMPANY.key}?prep=1`)
  await settled(page)
  const box = page.getByRole('region', { name: 'Free times' })
  await box.waitFor(LONG)
  return box
}

/**
 * Follows each part of the card, in every frame, from before it opens: how far any of them moves,
 * in pixels, and which one. Measured inside the box, so its own way in doesn't count.
 */
function followParts(page, ms) {
  return page.evaluate((ms) => {
    window.__moved = new Promise((done) => {
      const first = new Map()
      let most = { px: 0, part: 'nothing' }
      let from = null
      const note = (part, at) => {
        if (!first.has(part)) first.set(part, at)
        const px = Math.abs(at - first.get(part))
        if (px > most.px) most = { px, part }
      }
      const look = () => {
        const box = document.querySelector('[role=dialog]:has([data-slot=booking-flow])')
        if (box) {
          from ??= performance.now()
          note('the card itself', box.offsetHeight)
          for (const one of box.querySelectorAll(
            'label, [role=radiogroup], [data-slot=booking-invite]',
          )) {
            let at = 0
            for (let up = one; up && up !== box; up = up.offsetParent) at += up.offsetTop
            const isInvite = one.dataset.slot === 'booking-invite'
            note(isInvite ? 'the invite' : one.textContent.trim().slice(0, 30), at)
          }
        }
        if (from !== null && performance.now() - from > ms) done({ ...most, parts: first.size })
        else requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
  }, ms)
}

/** The answers come one by one, slowly: nothing on the card makes room for them. */
async function nothingMoves(browser) {
  for (const [at, size, phone] of [
    ['from call prep at 1440', LAPTOP, false],
    ['from call prep on a phone', PHONE, true],
  ]) {
    const state = newState({
      me: ME_WITH_ALL,
      takes: { check: 400, times: 900, clash: 1600 },
      clash: () => bx.clashOut([bx.REVIEW_CLASH]),
    })
    const page = await newPage(browser, size, { phone, state })
    const box = await openPrep(page)
    const time = box.getByRole('button', { name: 'Book Thu 10 Dec, 2:00 pm' })
    await time.waitFor(LONG)
    await followParts(page, 3000)
    await (phone ? time.tap() : time.click())
    const { px, part, parts } = await page.evaluate(() => window.__moved)
    check(
      (await calendarSays(page)).startsWith('You have another meeting at 10:30 am.') &&
        parts > 5 &&
        px <= 1,
      `${at}: nothing on the card moves as the answers arrive (${String(px)}px at most: ${part})`,
    )
    await closeAll(page)
  }
}

async function fromCallPrep(browser) {
  const at = 'from call prep at 1440'
  const state = newState({ me: ME_WITH_ALL })
  const page = await newPage(browser, LAPTOP, { state })
  const box = await openPrep(page)
  const time = box.getByRole('button', { name: 'Book Thu 10 Dec, 2:00 pm' })
  await time.click(LONG)
  const card = await cardReady(page)
  check(
    (await card.getByText('Jo Sample').first().isVisible()) &&
      (await card.getByLabel('Day').inputValue()) === '2026-12-10' &&
      (await card.getByLabel('Time').inputValue()) === '14:00',
    `${at}: a free time opens the card with the person and that time`,
  )
  await shot(page, 'prep-1440-card')
  await page.keyboard.press('Enter')
  await card.waitFor({ state: 'hidden' })
  await undoOf(page).waitFor()
  const off = box.getByRole('button', { name: 'Booking… Thu 10 Dec, 2:00 pm' })
  await page.waitForTimeout(GUARD_MS + 100)
  check(
    (await off.getAttribute('aria-disabled')) === 'true' &&
      (await focused(page)).startsWith('Booking…'),
    `${at}: that time is off and says "Booking…", with the focus still on it (${await focused(page)})`,
  )
  await shot(page, 'prep-1440-booking')
  // Playwright won't click what is off, and a person might.
  await off.click({ force: true })
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  check((await bookCard(page).count()) === 0, `${at}: a second press on it opens nothing`)
  await toastOf(page, BOOKED).waitFor(ENDED)
  check(
    count(state, 'book') === 1 && sentOf(state, 'book')[0].body.source === 'call_prep',
    `${at}: it is booked once, as call prep's`,
  )
  await shot(page, 'prep-1440-booked')
  await closeAll(page)
}

/** The names of the visible buttons and links in `row` that something lies over. */
async function coveredIn(row) {
  const covered = []
  for (const one of await row.locator('button, a').all()) {
    if ((await one.isVisible()) && !(await isFree(one))) covered.push(await one.innerText())
  }
  return covered.map((name) => name.replace(/\s+/g, ' ').trim())
}

/**
 * Right after a booking from call prep a rep logs the call. The message lies over none of the
 * panel's own buttons, in call prep or in the Log call view that follows, from the press until long
 * after "Booked.", on a laptop and on a phone.
 */
async function thenLogTheCall(browser) {
  for (const [size, touch] of [
    [LAPTOP, false],
    [{ width: 1280, height: 800 }, false],
    [{ width: 1024, height: 768 }, true],
    [PHONE, true],
    [{ width: 375, height: 667 }, true],
  ]) {
    const at = `call prep at ${String(size.width)} by ${String(size.height)}`
    const press = (one) => (touch ? one.tap(LONG) : one.click(LONG))
    const page = await newPage(browser, size, {
      phone: touch,
      state: newState({ me: ME_WITH_ALL }),
    })
    const box = await openPrep(page)
    await press(box.getByRole('button', { name: 'Book Thu 10 Dec, 2:00 pm' }))
    const card = await cardReady(page)
    await followMessages(page, 1200)
    await press(bookIt(card))
    await undoOf(page).waitFor()
    const places = await page.evaluate(() => window.__places)
    check(
      places.length === 1,
      `${at}: the message comes up in one place as the card leaves (${places.join(', ')}px)`,
    )
    const panel = page.getByRole('dialog')
    const foot = panel.locator('div.border-t', {
      has: page.getByRole('button', { name: 'Copy script' }),
    })
    const logCall = foot.last().getByRole('button', { name: /^Log call/ })
    const name = `prep-${String(size.width)}`
    await shot(page, `${name}-log-call`)
    const covered = await coveredIn(foot.last())
    check(
      (await logCall.isVisible()) && covered.length === 0,
      `${at}: while it counts, the message covers none of the panel's buttons (${covered.join(', ') || 'none'})`,
    )
    await press(logCall)
    const save = panel.getByRole('button', { name: /^Save and next/ })
    await save.waitFor(LONG)
    await page.waitForTimeout(700)
    await shot(page, `${name}-save-and-next`)
    check(
      (await undoOf(page).isVisible()) && (await isFree(save)),
      `${at}: nor "Save and next", in the Log call view that opens`,
    )
    await toastOf(page, BOOKED).waitFor(ENDED)
    await page.waitForTimeout(400)
    check(await isFree(save), `${at}: nor does "Booked."`)
    await closeAll(page)
  }
}

// --- The brief, and "How did it go?" ------------------------------------------------------------

async function thePanels(browser) {
  const at = 'the panels at 1440'
  const briefState = newState()
  const briefPage = await newPage(browser, LAPTOP, { state: briefState })
  await openCalendar(briefPage, `calendar?booking=${bx.BOOKING_ID}`)
  const brief = briefPage.getByRole('dialog', { name: /^Before the meeting/ })
  await brief.waitFor(LONG)
  await brief.getByText('Built from saved data. No AI wrote this.').waitFor(LONG)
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

  await briefPage.goto(`${base}calendar?follow_up=${bx.PAST_BOOKING_ID}`)
  const follow = briefPage.getByRole('dialog', { name: /^How did it go\?/ })
  await follow.waitFor(LONG)
  const answer = follow.getByLabel('What happened, in your own words')
  await answer.waitFor(LONG)
  await briefPage.waitForFunction(() => document.activeElement?.tagName === 'TEXTAREA')
  await briefPage.keyboard.type('Went well, they want a proposal by Friday.')
  await follow.getByRole('button', { name: 'Sort it' }).focus()
  await briefPage.keyboard.press('Enter')
  await follow.locator('[data-slot=follow-up-card]').waitFor(LONG)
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
  await toastOf(briefPage, 'Follow-up sent to HubSpot.').waitFor(ENDED)
  check(
    count(briefState, 'follow-up/send') === 1 && count(briefState, 'follow-up/sort') === 1,
    `${at}: the follow-up is sorted once and sent once`,
  )
  await closeAll(briefPage)
}

// --- Online: the platforms, their links, and what it's about (T2-8) -----------------------------

const ABOUT = 'Show the two test fits. Ask about the lease.'
/** Zoom's whole invitation, as a person copies it. */
const ZOOM_INVITATION = `Jo Sample is inviting you to a Zoom meeting.\n\nJoin: ${bx.ZOOM_LINK}\n\nMeeting ID: 812 3456 7890`

const onlineOf = (card) => card.getByRole('radio', { name: 'Online' })
const platformOf = (card, name) => card.getByRole('radio', { name })
const aboutOf = (card) => card.getByLabel(/^What it's about/)
const inviteOf = (page) => page.locator('[data-slot=booking-invite]')
const notesOf = (page) => page.locator('[data-slot=booking-where-notes]')

/** The card with "Online" picked. */
async function onlineCard(page) {
  await openCalendar(page)
  await opener(page).click()
  const card = await cardReady(page)
  await onlineOf(card).click()
  await card.getByRole('radiogroup', { name: 'Platform' }).waitFor()
  return card
}

/** Pastes words into the box that has the focus, as a person does. */
function paste(page, words) {
  return page.evaluate((words) => {
    const data = new DataTransfer()
    data.setData('text', words)
    document.activeElement?.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
  }, words)
}

/** The brief of the booking that was just made, from its event on the week. */
async function briefOf(page) {
  await page
    .getByRole('button', { name: /^Contour and Northwind.*Booked here/ })
    .first()
    .click(ENDED)
  await page
    .locator('[data-slot=booked-actions]')
    .getByRole('link', { name: /^Brief/ })
    .click()
  const brief = page.getByRole('dialog', { name: /^Before the meeting/ })
  await brief.getByText('Built from saved data. No AI wrote this.').waitFor(LONG)
  return brief
}

/** How many rows these take. */
const rowsTaken = (all) =>
  all.evaluateAll(
    (each) => new Set(each.map((one) => Math.round(one.getBoundingClientRect().top))).size,
  )

async function onTeams(browser) {
  const at = 'on Teams at 1440'
  const state = newState()
  const page = await newPage(browser, LAPTOP, { state })
  const card = await onlineCard(page)
  const platforms = card.getByRole('radiogroup', { name: 'Platform' }).getByRole('radio')
  check(
    (await platforms.count()) === 3 &&
      (await platformOf(card, 'Microsoft Teams').getAttribute('aria-checked')) === 'true' &&
      (await said(card)).includes('Makes its own link'),
    `${at}: "Online" shows three platforms, and Microsoft Teams is picked and makes its own link`,
  )
  await page.waitForTimeout(600)
  const inView = await platforms.evaluateAll((all) =>
    all.every((one) => {
      const box = one.getBoundingClientRect()
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      return one.contains(hit)
    }),
  )
  check(inView, `${at}: all three are in view at once`)
  check((await rowsTaken(platforms)) === 1, `${at}: they are in one row`)
  await aboutOf(card).fill(ABOUT)
  check(
    (await card.getByText('Only your team sees this.').isVisible()) &&
      !(await said(inviteOf(page))).includes(ABOUT),
    `${at}: what it's about isn't in the invite by itself`,
  )
  await card.getByText('Add it to the invite').click()
  await inviteOf(page).getByText(`What it's about: ${ABOUT}`).waitFor(LONG)
  check(true, `${at}: with its switch on, the invite shows it as the client will see it`)
  await shot(page, 'online-1440-1-teams')
  await bookIt(card).click()
  await toastOf(page, BOOKED).waitFor(ENDED)
  const [sent] = sentOf(state, 'book')
  check(
    count(state, 'book') === 1 &&
      sent.body.online_with === 'teams' &&
      !sent.body.join_url &&
      sent.body.about === ABOUT &&
      sent.body.about_in_invite === true,
    `${at}: it is booked once, on Teams, with what it's about`,
  )
  const brief = await briefOf(page)
  const joins = brief.getByRole('link', { name: /^Join/ })
  check(
    (await joins.getAttribute('href')) === bx.TEAMS_LINK &&
      (await joins.getAttribute('target')) === '_blank' &&
      (await brief.getByText(ABOUT).isVisible()),
    `${at}: its brief has Join, in a new tab, and what it's about`,
  )
  await page.waitForTimeout(600)
  await shot(page, 'online-1440-2-brief')
  await closeAll(page)
}

async function onZoom(browser) {
  const at = 'on Zoom at 1440'
  const state = newState()
  const page = await newPage(browser, LAPTOP, { state })
  const card = await onlineCard(page)
  await platformOf(card, 'Zoom').click()
  await notesOf(page).getByText('Paste the Zoom link, or pick Microsoft Teams.').waitFor(LONG)
  check(await bookIt(card).isDisabled(), `${at}: "Book it" waits for the link, and says so`)
  const link = card.getByLabel('Zoom link')
  await link.focus()
  await paste(page, ZOOM_INVITATION)
  await page.waitForFunction(
    () => !document.querySelector('[role=dialog] [data-slot=booking-actions] button:disabled'),
    undefined,
    LONG,
  )
  check(
    (await link.inputValue()) === bx.ZOOM_LINK && (await said(notesOf(page))) === '',
    `${at}: a pasted invitation keeps only its link (${await link.inputValue()})`,
  )
  const other = 'https://video.example.test/j/1'
  await link.fill(other)
  await notesOf(page).getByText("This link isn't on Zoom's own site.").waitFor(LONG)
  check(await bookIt(card).isEnabled(), `${at}: a link from another site can still be booked`)
  await shot(page, 'online-1440-3-zoom')
  await bookIt(card).click()
  await toastOf(page, BOOKED).waitFor(ENDED)
  const [sent] = sentOf(state, 'book')
  check(
    count(state, 'book') === 1 && sent.body.online_with === 'zoom' && sent.body.join_url === other,
    `${at}: it is booked once, with the link that was there`,
  )
  await closeAll(page)
}

/** An account that can't make Teams meetings, and Outlook's answer with no link. */
async function withNoTeamsLink(browser) {
  const at = 'with no Teams link at 1440'
  const state = newState({ teamsOk: false, made: bx.NO_TEAMS_LINK, takes: { check: 1500 } })
  const page = await newPage(browser, LAPTOP, { state })
  // Nothing outside is asked for: the tab that "Open in Outlook" opens gets an empty page.
  await page
    .context()
    .route('https://outlook.office.com/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>Outlook</title>' }),
    )
  const card = await onlineCard(page)
  const line = notesOf(page).getByText("Your Outlook account can't make Teams meetings", {
    exact: false,
  })
  await line.waitFor({ timeout: 1000 })
  check(true, `${at}: the card says so at once, before the server's check`)
  await page.waitForTimeout(300)
  await followParts(page, 2000)
  const { px, part } = await page.evaluate(() => window.__moved)
  check(
    px <= 1 && (await said(inviteOf(page))).includes('Online, on Microsoft Teams'),
    `${at}: nothing moves as the check arrives (${String(px)}px at most: ${part})`,
  )
  await shot(page, 'online-1440-4-no-teams')
  await bookIt(card).click()
  const message = toastOf(page, NO_LINK)
  await message.waitFor(ENDED)
  const outlook = message.getByRole('link', { name: /^Open in Outlook/ })
  const waits = await stays(page, 8000, () => outlook.isVisible())
  check(
    waits && (await outlook.getAttribute('target')) === '_blank',
    `${at}: it is booked, and the message waits with "Open in Outlook"`,
  )
  await readable(page, `${at}: the message`, [
    '[data-sonner-toast] [data-title]',
    '[data-sonner-toast] [data-slot=booking-message] span:not(.sr-only)',
    '[data-sonner-toast] a',
  ])
  await shot(page, 'online-1440-5-no-link')
  const [tab] = await Promise.all([page.context().waitForEvent('page'), outlook.click()])
  await tab.waitForLoadState()
  check(
    tab.url() === bx.bookingOut().outlook_link && (await tab.title()) === 'Outlook',
    `${at}: it opens the meeting in Outlook, in a new tab`,
  )
  await tab.close()
  await message.waitFor({ state: 'hidden' })
  check(count(state, 'book') === 1, `${at}: the message goes once it is used, and booked once`)
  const brief = await briefOf(page)
  check(
    (await brief.getByText('Outlook gave no Teams link.').isVisible()) &&
      (await brief.getByRole('link', { name: /^Join/ }).count()) === 0,
    `${at}: the brief says it too, and has no Join`,
  )
  await closeAll(page)
}

/** Only the place of a booked meeting changes: from their office to online, at the same time. */
async function movedOnline(browser) {
  const at = 'a move of the place at 1440'
  const state = newState()
  const page = await newPage(browser, LAPTOP, { state })
  await openCalendar(page)
  await page.getByRole('button', { name: NORTHWIND }).click()
  await page.locator('[data-slot=booked-actions]').getByRole('button', { name: /^Move/ }).click()
  const card = page.getByRole('dialog', { name: 'Move the meeting' })
  await card.getByRole('button', { name: /^Move it/ }).waitFor(LONG)
  await onlineOf(card).click()
  await cardReady(page, 'Move the meeting', /^Move it/)
  await shot(page, 'online-1440-6-move')
  await card.getByRole('button', { name: /^Move it/ }).click()
  await toastOf(page, MOVED).waitFor(ENDED)
  const moves = sentOf(state, 'move')
  check(
    moves.length === 1 &&
      moves[0].body.starts_at === bx.NORTHWIND_BOOKING.starts_at &&
      moves[0].body.place_kind === 'online' &&
      moves[0].body.online_with === 'teams',
    `${at}: one move is sent, to Teams, at the same time`,
  )
  await closeAll(page)
}

/** The tallest the card gets: Zoom with its box and a line, and what it's about in the invite. */
async function onlineAtEverySize(browser) {
  for (const size of [LAPTOP, PHONE, ...SIZES]) {
    for (const dark of [false, true]) {
      const touch = size.width < 1024
      const at = `online at ${String(size.width)} by ${String(size.height)}${dark ? ' in dark' : ''}`
      const name = `online-${String(size.width)}${dark ? '-dark' : ''}`
      const page = await newPage(browser, size, { phone: touch, dark, state: newState() })
      const card = await onlineCard(page)
      await platformOf(card, 'Zoom').click()
      await card.getByLabel('Zoom link').fill('https://video.example.test/j/1')
      await notesOf(page).getByText("This link isn't on Zoom's own site.").waitFor(LONG)
      await page.waitForTimeout(600)
      await shot(page, `${name}-where`)
      await aboutOf(card).fill(ABOUT)
      await card.getByText('Add it to the invite').click()
      await inviteOf(page).getByText(`What it's about: ${ABOUT}`).waitFor(LONG)
      const box = (await page.locator('[data-slot=bottom-sheet]').count())
        ? '[data-slot=bottom-sheet]'
        : '[data-slot=booking-dialog]'
      report(at, await measure(page, box, touch), touch)
      await readable(page, `${at}: the platforms and the lines`, [
        '[data-slot=option-card][aria-checked=true] span + span',
        '[data-slot=option-card][aria-checked=false] span + span',
        '[data-slot=booking-where-notes] p',
      ])
      await shot(page, `${name}-about`)
      await closeAll(page)
    }
  }
}

async function onlineMeetings(browser) {
  await onTeams(browser)
  await onZoom(browser)
  await withNoTeamsLink(browser)
  await movedOnline(browser)
  await onlineAtEverySize(browser)
}

// --- An empty time ------------------------------------------------------------------------------

/** A little under the line of a time, in the middle of its day on the grid, on the screen. */
async function placeOf(page, day, time) {
  const [hours, minutes] = time.split(':').map(Number)
  const box = await page.locator(`[data-slot=week-grid] [data-day="${day}"]`).boundingBox()
  return [box.x + box.width / 2, box.y + (hours + minutes / 60) * (box.height / 24) + 5]
}

/** What the pointer shows on an empty half hour, or null. */
async function markOf(page) {
  await page.waitForTimeout(100)
  const mark = page.locator('[data-slot=empty-time]')
  return (await mark.count()) ? said(mark) : null
}

/** The day and the time in the open card's boxes. */
async function whenOn(page) {
  const card = bookCard(page)
  await card.waitFor(LONG)
  await card.locator('[data-slot=booking-actions]').waitFor(LONG)
  return `${await card.getByLabel('Day', { exact: true }).inputValue()} ${await card.getByLabel('Time', { exact: true }).inputValue()}`.trim()
}

const dayButton = (page, day) => page.getByRole('button', { name: `Book on ${day}` })
const cardGone = (page) => bookCard(page).waitFor({ state: 'detached', ...LONG })

async function byPointer(browser) {
  const at = 'an empty time at 1440'
  const state = newState()
  const page = await newPage(browser, LAPTOP, { state })
  await openCalendar(page)
  await page
    .locator('[data-slot=empty-times]')
    .first()
    .waitFor({ state: 'attached', ...LONG })

  await page.mouse.move(...(await placeOf(page, '2026-12-07', '14:00')))
  check((await markOf(page)) === null, `${at}: a day that has passed shows nothing`)
  await page.mouse.click(...(await placeOf(page, '2026-12-07', '14:00')))
  await page.mouse.click(...(await placeOf(page, '2026-12-08', '8:30')))
  await page.waitForTimeout(400)
  check(
    (await bookCard(page).count()) === 0,
    `${at}: a click on a time that has passed opens nothing`,
  )

  await page.mouse.move(...(await placeOf(page, '2026-12-11', '14:20')))
  const mark = await markOf(page)
  check(
    mark === 'Book 2:00 pm',
    `${at}: the pointer shows the half hour it is on (${String(mark)})`,
  )
  await readable(page, `${at}: it`, ['[data-slot=empty-time] span'])
  await shot(page, 'empty-pointer')
  await page.mouse.dblclick(...(await placeOf(page, '2026-12-11', '14:20')))
  const when = await whenOn(page)
  check(when === '2026-12-11 14:00', `${at}: a click opens the card on it (${when})`)
  check(
    await stays(page, 1000, async () => (await bookCard(page).count()) === 1),
    `${at}: after a double click the card stays`,
  )
  await shot(page, 'empty-card')
  await page.keyboard.press('Escape')
  await cardGone(page)
  await focusOn(page, 'Week of 7 to 13 December 2026, hour by hour')
  check(true, `${at}: Escape closes it, and the focus is back on the grid`)
  await page.waitForTimeout(GUARD_MS)

  // The grid scrolls in its own box: what is under the pointer then is another time.
  await page.mouse.move(...(await placeOf(page, '2026-12-11', '13:00')))
  await page.mouse.wheel(0, 300)
  await page.waitForTimeout(400)
  await page.mouse.move(...(await placeOf(page, '2026-12-10', '17:30')))
  const later = await markOf(page)
  check(
    later === 'Book 5:30 pm',
    `${at}: on a grid that has scrolled it is right too (${String(later)})`,
  )

  await page.mouse.wheel(0, -2000)
  await page.waitForTimeout(400)
  await page.mouse.wheel(0, 330)
  await page.waitForTimeout(400)
  await page.getByRole('button', { name: /^Team stand-up/ }).click()
  await page.getByRole('dialog').waitFor(LONG)
  await page.mouse.click(...(await placeOf(page, '2026-12-11', '11:30')))
  await page.getByRole('dialog').waitFor({ state: 'detached', ...LONG })
  await page.waitForTimeout(400)
  check(
    (await bookCard(page).count()) === 0,
    `${at}: a click that closes an event's small card opens nothing`,
  )

  await page.mouse.click(...(await placeOf(page, '2026-12-11', '11:30')))
  const card = await cardReady(page)
  check((await whenOn(page)) === '2026-12-11 11:30', `${at}: the next click opens the card`)
  await bookIt(card).click()
  await toastOf(page, BOOKED).waitFor(ENDED)
  const [sent] = sentOf(state, 'book')
  check(
    count(state, 'book') === 1 &&
      Date.parse(sent.body.starts_at) === Date.parse('2026-12-11T00:30:00Z'),
    `${at}: that half hour is what is booked (${String(sent?.body.starts_at)})`,
  )
  await closeAll(page)
}

async function byDayButton(browser) {
  const at = "a day's own Book at 1440"
  const page = await newPage(browser, LAPTOP, { state: newState() })
  await openCalendar(page)
  const button = dayButton(page, 'Wednesday 9 December')
  await button.waitFor({ state: 'attached', ...LONG })
  const shown = () => button.evaluate((one) => Number(getComputedStyle(one).opacity))
  check((await shown()) === 0, `${at}: seven of them don't fill the row: it waits for the focus`)
  await page.getByRole('button', { name: /^Sync/ }).focus()
  let steps = 0
  while ((await focused(page)) !== 'Book on Wednesday 9 December' && steps < 12) {
    await page.keyboard.press('Tab')
    steps += 1
  }
  await page.waitForTimeout(300)
  check((await shown()) === 1, `${at}: Tab reaches it, and it shows (${String(steps)} presses)`)
  await shot(page, 'empty-day-focus')
  await page.keyboard.press('Enter')
  const when = await whenOn(page)
  check(when === '2026-12-09', `${at}: Enter opens the card on that day, with no time (${when})`)
  const card = bookCard(page)
  await card.getByText('What time? Pick the time.').waitFor(LONG)
  check(await bookIt(card).isDisabled(), `${at}: it asks for the time first`)
  await shot(page, 'empty-day-card')
  await page.keyboard.press('Escape')
  await cardGone(page)
  await focusOn(page, 'Book on Wednesday 9 December')
  check(true, `${at}: Escape closes it, and the focus is back on that day`)

  await openCalendar(page, 'calendar?time=month')
  const day = page.locator('[data-slot=month-grid] [data-day="2026-12-16"]')
  await day.waitFor(LONG)
  await page.waitForFunction(
    () => !document.querySelector('[data-slot=month-grid][aria-busy]'),
    undefined,
    LONG,
  )
  const box = await day.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 12)
  await page.waitForTimeout(150)
  check(
    await day.locator('[data-slot=empty-day]').isVisible(),
    `${at}: in Month the pointer shows "Book" on a day`,
  )
  await shot(page, 'empty-month')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 12)
  const on = await whenOn(page)
  check(on === '2026-12-16', `${at}: in Month a click on a day's empty room opens it (${on})`)
  await closeAll(page)
}

async function emptyByTouch(browser) {
  for (const dark of [false, true]) {
    const tone = dark ? ' in dark' : ''
    const at = `an empty time on a tablet${tone}`
    const page = await newPage(
      browser,
      { width: 1180, height: 820 },
      {
        phone: true,
        dark,
        state: newState(),
      },
    )
    await openCalendar(page)
    await dayButton(page, 'Friday 11 December').waitFor(LONG)
    const small = await smallDayButtons(page)
    check(
      small.length === 0,
      `${at}: each day's Book is at least 44px each way ${small.join('; ')}`,
    )
    await readable(page, `${at}: it`, ['[data-slot=book-day]'])
    await shot(page, `empty-tablet${dark ? '-dark' : ''}`)
    await page.touchscreen.tap(...(await placeOf(page, '2026-12-11', '11:40')))
    const when = await whenOn(page)
    check(when === '2026-12-11 11:30', `${at}: a tap opens the card on its half hour (${when})`)
    await closeAll(page)
  }
  for (const size of [{ width: 768, height: 1024 }, PHONE, { width: 360, height: 740 }]) {
    for (const dark of [false, true]) {
      const at = `the days' list at ${String(size.width)}${dark ? ' in dark' : ''}`
      const page = await newPage(browser, size, { phone: true, dark, state: newState() })
      await openCalendar(page)
      await dayButton(page, 'Friday 11 December').waitFor(LONG)
      const small = await smallDayButtons(page)
      check(
        small.length === 0,
        `${at}: each day's Book is at least 44px each way ${small.join('; ')}`,
      )
      report(at, await measure(page, '[data-slot=week-list]', false), false)
      await readable(page, `${at}: it`, ['[data-slot=book-day]'])
      await dayButton(page, 'Tuesday 8 December').scrollIntoViewIfNeeded()
      await shot(page, `empty-list-${String(size.width)}${dark ? '-dark' : ''}`)
      await dayButton(page, 'Friday 11 December').tap()
      const when = await whenOn(page)
      check(when === '2026-12-11', `${at}: a tap opens the card on that day (${when})`)
      await closeAll(page)
    }
  }
}

/** Each day's "Book" that a finger could miss. */
function smallDayButtons(page) {
  return page.locator('[data-slot=book-day]').evaluateAll(
    (all, tap) =>
      all
        .map((one) => one.getBoundingClientRect())
        .filter((rect) => rect.width < tap - 0.5 || rect.height < tap - 0.5)
        .map((rect) => `${String(Math.round(rect.width))}x${String(Math.round(rect.height))}`),
    TAP,
  )
}

async function emptyTimes(browser) {
  await byPointer(browser)
  await byDayButton(browser)
  await emptyByTouch(browser)
}

// --- Deals with no next meeting -----------------------------------------------------------------

const DEALS_LIST = '[data-slot=no-next-meeting-panel]'
const factOf = (page, words) =>
  page.locator('[data-slot=at-a-glance]').getByRole('link', { name: words })
const dealBook = (page, company) =>
  page.locator(DEALS_LIST).getByRole('button', { name: new RegExp(`^Book ${company}`) })

/** The tab with my client meetings in it, so the line at the top is there too. */
async function openWithLine(page, path = 'calendar') {
  await page.goto(`${base}${path}`)
  await settled(page)
  await page.locator('[data-slot=at-a-glance]').waitFor({ state: 'attached', ...LONG })
}

/** The line's rows: how many, and how far each starts from the line's own left edge. */
function rowsOf(page) {
  return page.locator('[data-slot=at-a-glance]').evaluate((line) => {
    const left = line.getBoundingClientRect().left
    const rows = new Map()
    for (const fact of line.querySelectorAll('li > a')) {
      const rect = fact.getBoundingClientRect()
      const top = Math.round(rect.top + rect.height / 2)
      if (!rows.has(top)) rows.set(top, Math.round(rect.left - left))
    }
    return [...rows.values()]
  })
}

async function dealsByKeyboard(browser) {
  const at = 'my deals at 1440'
  const state = newState({ me: ME_WITH_DEALS, deals: dx.DEALS_TO_MEET_NOW })
  const page = await newPage(browser, LAPTOP, { state })
  await openWithLine(page)
  const fact = factOf(page, '3 deals with no next meeting')
  await fact.waitFor(LONG)
  check((await rowsOf(page)).length === 1, `${at}: the line's five facts are in one row`)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.waitForTimeout(300)
  check((await rowsOf(page)).length === 1, `${at}: and at 1280`)
  await page.setViewportSize(LAPTOP)
  check(count(state, 'deals') === 0, `${at}: the page asks for no list`)
  await fact.hover()
  await page.waitForTimeout(500)
  check(count(state, 'deals') === 1, `${at}: on the way to the link the list is asked for`)

  await fact.focus()
  await page.keyboard.press('Enter')
  const list = page.locator(DEALS_LIST)
  await dealBook(page, 'Northwind').waitFor(LONG)
  await page.waitForTimeout(500)
  check(count(state, 'deals') === 1, `${at}: one read for the way there and the list`)
  check((await list.locator('li').count()) === 3, `${at}: it has the three deals`)
  check(
    await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight),
    `${at}: the page beside it stays on one screen`,
  )
  await shot(page, 'deals-list')

  let steps = 0
  while (!(await focused(page)).startsWith('Book Northwind') && steps < 8) {
    await page.keyboard.press('Tab')
    steps += 1
  }
  await page.keyboard.press('Enter')
  const card = await cardReady(page)
  const when = await whenOn(page)
  check(
    when === '2026-12-09 10:00' && (await card.getByText('Jo Sample').count()) > 0,
    `${at}: Book opens the card on the deal's person and time (${when})`,
  )
  await shot(page, 'deals-card')
  await page.keyboard.press('Enter')
  await cardGone(page)
  const busy = list.getByRole('button', { name: 'Booking… Northwind' })
  await busy.waitFor(LONG)
  check((await focused(page)) === 'Booking… Northwind', `${at}: the focus is back on its button`)
  await page.waitForTimeout(GUARD_MS + 50)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  check((await bookCard(page).count()) === 0, `${at}: on its way, a press opens no second card`)
  await shot(page, 'deals-booking')
  await toastOf(page, BOOKED).waitFor(ENDED)
  await busy.waitFor({ state: 'detached', ...LONG })
  check((await list.locator('li').count()) === 2, `${at}: booked, the deal leaves the list`)
  check(
    (await focused(page)).startsWith('Book Sample Logistics'),
    `${at}: the focus is on the next deal (${await focused(page)})`,
  )
  const [sent] = sentOf(state, 'book')
  check(
    count(state, 'book') === 1 && sent.body.company_id === bx.COMPANY.id,
    `${at}: one meeting was booked`,
  )
  await factOf(page, '2 deals with no next meeting').waitFor(LONG)
  check(true, `${at}: the line counts one less`)
  await shot(page, 'deals-left')
  await page.keyboard.press('Escape')
  await list.waitFor({ state: 'detached', ...LONG })
  await focusOn(page, '2 deals with no next meeting')
  check(
    new URL(page.url()).searchParams.get('deals') === null,
    `${at}: Escape closes it, with the focus back on the fact and the address clean`,
  )
  await closeAll(page)
}

async function dealsByTouch(browser) {
  for (const size of [PHONE, { width: 360, height: 740 }]) {
    for (const dark of [false, true]) {
      const at = `my deals at ${String(size.width)}${dark ? ' in dark' : ''}`
      const state = newState({ me: ME_WITH_DEALS, deals: dx.DEALS_TO_MEET_NOW })
      const page = await newPage(browser, size, { phone: true, dark, state })
      await openWithLine(page)
      const fact = factOf(page, '3 to book')
      await fact.waitFor(LONG)
      const rows = await rowsOf(page)
      check(
        rows.length === 2 && rows.every((left) => left === 0),
        `${at}: the line is two rows, and both start at its edge (${rows.join(', ')})`,
      )
      await fact.tap()
      await dealBook(page, 'Northwind').waitFor(LONG)
      await page.waitForTimeout(600)
      report(at, await measure(page, DEALS_LIST, true), true)
      const names = await page
        .locator(`${DEALS_LIST} h3 a`)
        .evaluateAll((all) => all.map((one) => one.getBoundingClientRect().height))
      check(
        names.every((height) => height >= TAP - 0.5),
        `${at}: a deal's name is 44px tall to a finger (${names.join(', ')})`,
      )
      await readable(page, `${at}: it`, [
        `${DEALS_LIST} h3 a`,
        `${DEALS_LIST} li .text-caption`,
        `${DEALS_LIST} [data-slot=times-note] p`,
      ])
      await shot(page, `deals-${String(size.width)}${dark ? '-dark' : ''}`)
      await dealBook(page, 'Northwind').tap()
      await cardReady(page)
      check((await whenOn(page)) === '2026-12-09 10:00', `${at}: a tap on Book opens the card`)
      await page.goBack()
      await cardGone(page)
      await page.waitForTimeout(400)
      check(
        (await page.locator(DEALS_LIST).count()) === 1,
        `${at}: Back closes the card, and the list stays`,
      )
      await page.goBack()
      await page.locator(DEALS_LIST).waitFor({ state: 'detached', ...LONG })
      check(
        new URL(page.url()).search === '',
        `${at}: Back closes the list (${new URL(page.url()).search})`,
      )
      await closeAll(page)
    }
  }
}

async function dealsToBook(browser) {
  await dealsByKeyboard(browser)
  for (const size of [
    { width: 1280, height: 800 },
    { width: 768, height: 1024 },
  ]) {
    for (const dark of [false, true]) {
      const at = `my deals at ${String(size.width)}${dark ? ' in dark' : ''}`
      const state = newState({ me: ME_WITH_DEALS, deals: dx.DEALS_TO_MEET_NOW })
      const page = await newPage(browser, size, { dark, state })
      await openWithLine(page, 'calendar?deals=no-next-meeting')
      await dealBook(page, 'Northwind').waitFor(LONG)
      await page.waitForTimeout(500)
      report(at, await measure(page, DEALS_LIST, false), false)
      const rows = await rowsOf(page)
      check(
        rows.every((left) => left === 0),
        `${at}: every row of the line starts at its edge (${rows.join(', ')})`,
      )
      await shot(page, `deals-${String(size.width)}${dark ? '-dark' : ''}`)
      await closeAll(page)
    }
  }
  await dealsByTouch(browser)
}

// --- "Speak it" (T2-9) --------------------------------------------------------------------------

const speakOf = (card) => card.getByRole('button', { name: 'Speak it' })
const speakLine = (page) => page.locator('[data-slot=speak-line]')
const speakBox = (card) => card.getByRole('textbox', { name: /^Who, when, where/ })
const fillItIn = (card) => card.getByRole('button', { name: 'Fill it in' })
const micCard = (page) => page.getByRole('dialog', { name: 'Speak now' })
/** One of the 22 lines of the tests: its words, and what the command step answers. */
const spokenAs = (start) => {
  const one = sx.SPOKEN.find((row) => row.words.startsWith(start))
  // The tests' form has "Add it to the invite" on. Here it is off, as on a new card, so its line
  // has nothing to say of it.
  return { ...one, says: one.says.replace(' “Add it to the invite” is off now.', '') }
}

/** Says it into the mic card, from "Speak it", which has the focus. Enter is its Done. */
async function sayIt(page, words) {
  await page.keyboard.press('Enter')
  await micCard(page).waitFor(LONG)
  await page.waitForTimeout(600)
  await page.evaluate((words) => window.__say(words), words)
  await micCard(page).getByText(words).first().waitFor(LONG)
  await shot(page, `speak-1440-mic-${words.split(' ')[0].toLowerCase()}`)
  await page.keyboard.press('Enter')
}

/** What the card holds of what was said. The guest's name comes with the server's check of them. */
async function heldBy(card) {
  const guest = card.getByText('Jo Sample').first()
  return {
    who: await guest.waitFor({ timeout: 5000 }).then(
      () => true,
      () => false,
    ),
    when: `${await card.getByLabel('Day').inputValue()} ${await card.getByLabel('Time').inputValue()}`,
    teams: (await platformOf(card, 'Microsoft Teams').getAttribute('aria-checked')) === 'true',
    about: await aboutOf(card).inputValue(),
  }
}
const ALL_OF_IT = { who: true, when: '2026-12-15 10:00', teams: true, about: 'The test fit' }
const sameAs = (one, other) => JSON.stringify(one) === JSON.stringify(other)

async function spokenByKeyboard(browser) {
  const at = '"Speak it" on a laptop'
  const all = spokenAs('Book Jo Sample')
  const state = newState({
    draft: sx.spokenDraft,
    command: all.answer,
    takes: { command: 1200 },
  })
  const page = await newPage(browser, LAPTOP, { ear: true, state })
  await openCalendar(page)
  await page.keyboard.press('n')
  const card = await cardReady(page)
  await page.keyboard.press('Tab')
  check(
    (await focused(page)) === 'Speak it',
    `${at}: it is the card's first stop with Tab (${await focused(page)})`,
  )
  const before = await speakOf(card).boundingBox()
  await sayIt(page, all.words)
  await speakLine(page).getByText('Working it out').waitFor(LONG)
  await micCard(page).waitFor({ state: 'detached', ...LONG })
  check(
    (await bookIt(card).isDisabled()) && (await focused(page)) === 'Speak it',
    `${at}: while the words are read nothing can be booked, and the focus is on it (${await focused(page)})`,
  )
  await speakLine(page).getByText(all.says).waitFor(LONG)
  const held = await heldBy(card)
  check(sameAs(held, ALL_OF_IT), `${at}: one sentence fills the card (${JSON.stringify(held)})`)
  const after = await speakOf(card).boundingBox()
  check(
    before.x === after.x && before.y === after.y,
    `${at}: the button stays where it was as the boxes fill`,
  )
  check(
    sameAs(sentOf(state, 'command')[0].body, {
      text: all.words,
      source: 'mic',
      is_booking: true,
    }),
    `${at}: the words go up as a booking, and nothing else does`,
  )
  await page.waitForTimeout(600)
  report(`${at}, filled in`, await measure(page, '[data-slot=booking-dialog]', false), false)
  await shot(page, 'speak-1440-filled')

  await page.keyboard.press('Enter')
  await micCard(page).waitFor(LONG)
  await page.waitForTimeout(600)
  await page.keyboard.press('Escape')
  await micCard(page).waitFor({ state: 'detached', ...LONG })
  await page.waitForTimeout(PAST_HOLD)
  check(
    count(state, 'book') === 0 && (await focused(page)) === 'Speak it',
    `${at}: a late Enter opens the mic again and books nothing. Esc puts it away, and the card stays`,
  )

  // --- "Which Jo?" ----------------------------------------------------------------------------------
  const asks = spokenAs('Jo at Northwind')
  state.command = asks.answer
  await sayIt(page, asks.words)
  const list = card.getByRole('list', { name: asks.asks })
  await list.waitFor(LONG)
  check(
    (await list.getByRole('button').count()) === 2 && (await bookIt(card).isDisabled()),
    `${at}: "Which Jo?" lists both, and nothing can be booked before one is picked`,
  )
  await shot(page, 'speak-1440-which-after')
  for (let stops = 0; stops < 6 && !(await focused(page)).startsWith('Jo North'); stops += 1) {
    await page.keyboard.press('Tab')
  }
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await list.waitFor({ state: 'detached' })
  await page.waitForTimeout(GUARD_MS + 200)
  check(
    (await card.isVisible()) && (await focused(page)) === 'the card',
    `${at}: a double Enter on one picks it and books nothing, with the focus on the card (${await focused(page)})`,
  )
  await page.keyboard.press('Enter')
  await toastOf(page, BOOKED).waitFor(ENDED)
  const booked = sentOf(state, 'book')
  check(
    booked.length === 1 &&
      booked[0].body.contact_id === sx.JO_NORTH.id &&
      booked[0].body.online_with === 'teams' &&
      booked[0].body.about === ALL_OF_IT.about,
    `${at}: then Enter books it, once, with all that was said`,
  )
  await closeAll(page)
}

/** Where the button is on each frame from now on, in `window.__tops`: one place when it stays. */
function followButton(button, ms) {
  return button.evaluate((button, ms) => {
    window.__tops = new Promise((done) => {
      const tops = new Set()
      const from = performance.now()
      const look = () => {
        tops.add(Math.round(button.getBoundingClientRect().top))
        if (performance.now() - from > ms) done([...tops])
        else requestAnimationFrame(look)
      }
      look()
    })
  }, ms)
}

async function spokenByTouch(browser) {
  const at = '"Speak it" on a phone'
  const all = spokenAs('Book Jo Sample')
  const state = newState({ draft: sx.spokenDraft })
  const page = await newPage(browser, PHONE, { phone: true, state })
  await openCalendar(page)
  await opener(page).tap()
  const card = await cardReady(page)
  await page.waitForTimeout(400)
  const where = await speakOf(card).boundingBox()
  await followButton(speakOf(card), 600)
  // A finger's double tap: in one place, and it waits for nothing.
  for (let tap = 0; tap < 2; tap += 1) {
    await page.touchscreen.tap(where.x + where.width / 2, where.y + where.height / 2)
  }
  await page.waitForTimeout(600)
  check(
    (await speakBox(card).count()) === 1 &&
      (await speakBox(card).evaluate((box) => box === document.activeElement)),
    `${at}: a double tap opens the small box, which stays with the focus in it`,
  )
  const places = await page.evaluate(() => window.__tops)
  check(
    places.length === 1,
    `${at}: the button stays where it was as the small box opens (${places.join(', ')}px)`,
  )
  // The command step has no answer yet: the words come back, with why.
  await page.keyboard.insertText(all.words)
  await fillItIn(card).tap()
  await page.waitForFunction(
    () => document.querySelector('[data-slot=speak-line] svg') !== null,
    undefined,
    LONG,
  )
  check(
    (await speakBox(card).inputValue()) === all.words,
    `${at}: words that can't be read come back in it ("${await said(speakLine(page))}")`,
  )
  state.command = all.answer
  await fillItIn(card).tap()
  await speakLine(page).getByText(all.says).waitFor(LONG)
  const held = await heldBy(card)
  check(sameAs(held, ALL_OF_IT), `${at}: read again, they fill the card (${JSON.stringify(held)})`)
  check(
    (await speakBox(card).count()) === 0 && (await speakLine(page).isVisible()),
    `${at}: the small box is away, and the line says what was filled in`,
  )
  await shot(page, 'speak-390-filled')
  await page.waitForTimeout(PAST_HOLD)
  check(count(state, 'book') === 0, `${at}: nothing is booked by it`)
  await closeAll(page)
}

async function spokenAtEverySize(browser) {
  const asks = spokenAs('Jo at Northwind')
  for (const size of [LAPTOP, PHONE, ...SIZES]) {
    for (const dark of [false, true]) {
      const touch = size.width < 1024
      const at = `"Speak it" at ${String(size.width)} by ${String(size.height)}${dark ? ' in dark' : ''}`
      const name = `speak-${String(size.width)}${dark ? '-dark' : ''}`
      const options = cardFx.options({ voice_tool: 'typing' })
      const state = newState({ draft: sx.spokenDraft, command: asks.answer, options })
      const page = await newPage(browser, size, { phone: touch, dark, state })
      await openCalendar(page)
      await opener(page).click()
      const card = await cardReady(page)
      await speakOf(card).click()
      await speakBox(card).fill(asks.words)
      await page.waitForTimeout(600)
      const box = (await page.locator('[data-slot=bottom-sheet]').count())
        ? '[data-slot=bottom-sheet]'
        : '[data-slot=booking-dialog]'
      report(`${at}, the small box`, await measure(page, box, touch), touch)
      await shot(page, `${name}-box`)
      await page.keyboard.press('Enter')
      await card.getByRole('list', { name: asks.asks }).waitFor(LONG)
      await page.waitForTimeout(600)
      report(`${at}, the question`, await measure(page, box, touch), touch)
      await readable(page, `${at}: the line, the question and its choices`, [
        '[data-slot=speak-line] span',
        '[data-slot=booking-asks] p',
        '[data-slot=booking-asks] li span span',
        '[data-slot=booking-asks] li span span + span',
      ])
      await shot(page, `${name}-which`)
      await closeAll(page)
    }
  }
}

async function spokenTo(browser) {
  await spokenByKeyboard(browser)
  await spokenByTouch(browser)
  await spokenAtEverySize(browser)
}

// --- Dark, and light: the words against what is behind them -------------------------------------

async function readable(page, at, selectors) {
  const contrast = await contrastOf(page, selectors)
  const weak = contrast.filter((one) => one.ratio === null || one.ratio < CONTRAST)
  check(
    weak.length === 0,
    `${at} can be read (${contrast.map((one) => String(one.ratio ?? 0)).join(', ')} to 1) ${weak.map((one) => one.selector).join('; ')}`,
  )
}

async function inDark(browser) {
  for (const dark of [true, false]) {
    const at = `in ${dark ? 'dark' : 'light'} at 1440`
    const name = dark ? 'dark' : 'light'
    const state = newState({
      takes: { clash: 1500 },
      clash: () => bx.clashOut([bx.REVIEW_CLASH]),
    })
    const page = await newPage(browser, LAPTOP, { dark, state })
    await openCalendar(page)
    await opener(page).click()
    const card = await cardReady(page)
    await readable(page, `${at}: "Checking your calendar."`, [
      '[data-slot=booking-calendar] span + span',
    ])
    await calendarSays(page)
    await readable(page, `${at}: the card's words`, [
      '[data-slot=booking-dialog] h2',
      '[data-slot=booking-dialog] [data-slot=dialog-description]',
      '[data-slot=booking-card] h3',
      '[data-slot=booking-card] label',
      '[data-slot=booking-when] p',
      '[data-slot=booking-calendar] span',
      '[data-slot=booking-invite]',
    ])
    await shot(page, `dark-1440-${name}-card`)
    await card.getByLabel('Time').fill('15:00')
    await bookIt(card).click()
    await toastOf(page, 'You have another meeting at 10:30 am.').waitFor(ENDED)
    await page.waitForTimeout(400)
    await readable(page, `${at}: the message and the week's mark`, [
      '[data-sonner-toast] [data-title]',
      '[data-sonner-toast] [data-slot=booking-message] span:not(.sr-only)',
      '[data-sonner-toast] [data-slot=booking-seconds]',
      '[data-sonner-toast] [data-slot=hold-undo]',
      '[data-on-its-way] span',
    ])
    await shot(page, `dark-1440-${name}-message`)
    await undoOf(page).click()
    await cardReady(page)
    await closeAll(page)
  }
}

// --- Reduced motion -----------------------------------------------------------------------------

async function standingStill(browser) {
  const at = 'with reduced motion'
  const state = newState()
  const page = await newPage(browser, LAPTOP, { still: true, state })
  await openCalendar(page)
  await bookAt(page, null)
  await undoOf(page).waitFor()
  const seconds = page.locator('[data-slot=booking-seconds]')
  const before = Number(await said(seconds))
  await page.waitForTimeout(2200)
  const later = Number(await said(seconds))
  check(
    (await page.locator('[data-slot=countdown-bar]').count()) === 0 && later < before,
    `${at}: the message has no moving bar, and counts in numbers (${String(before)}, then ${String(later)})`,
  )
  await shot(page, 'still-1440-message')
  await page.keyboard.press('Escape')
  await cardReady(page)
  await page.waitForTimeout(PAST_HOLD)
  check(count(state, 'book') === 0, `${at}: Esc undoes it, and nothing is sent`)
  await closeAll(page)
}

// --- The phone, by touch ------------------------------------------------------------------------

/** Whether the message is above everything at the foot of the page, where a thumb presses. */
function messageOnTop(page) {
  return page.evaluate(() => {
    const undo = document.querySelector('[data-sonner-toast] button')
    if (!undo) return false
    const box = undo.getBoundingClientRect()
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
    return hit?.closest('button') === undo && box.bottom <= window.innerHeight
  })
}

async function byTouch(browser) {
  const at = 'on a phone by touch'
  const state = newState()
  const page = await newPage(browser, PHONE, { phone: true, state })
  await openCalendar(page)
  await opener(page).tap()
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
  await shot(page, 'phone-390-1-card')

  // --- A tap on Undo ------------------------------------------------------------------------------
  await page.locator('[data-slot=booking-flow]').evaluate((flow) => {
    flow.closest('.overflow-y-auto')?.scrollTo(0, flow.scrollHeight)
  })
  await shot(page, 'phone-390-2-card-end')
  await bookIt(card).tap()
  await card.waitFor({ state: 'hidden' })
  await undoOf(page).waitFor()
  await page.waitForTimeout(600)
  report(`${at}, the message`, await measure(page, '[data-sonner-toast]', true), true)
  check(await messageOnTop(page), `${at}: nothing covers the message's Undo`)
  check(
    (await page.locator('[data-slot=week-list]').getByText('Booking…').count()) === 1,
    `${at}: the day list shows the meeting, marked "Booking…"`,
  )
  await shot(page, 'phone-390-3-message')
  await undoOf(page).tap()
  const back = await cardReady(page)
  await page.waitForTimeout(PAST_HOLD)
  check(count(state, 'book') === 0, `${at}: a tap on Undo sends nothing, and the card is back`)

  // --- A double tap: its second one lands on the page under the sheet -----------------------------
  await bookIt(back).scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)
  const spot = await bookIt(back).boundingBox()
  await bookIt(back).tap()
  if (spot) await page.touchscreen.tap(spot.x + spot.width / 2, spot.y + spot.height / 2)
  await back.waitFor({ state: 'hidden' })
  await undoOf(page).waitFor()
  check(
    (await bookCard(page).count()) === 0 && new URL(page.url()).pathname === '/calendar',
    `${at}: a second tap at once opens nothing and goes nowhere`,
  )
  const toast = toastOf(page, BOOKED)
  await toast.waitFor(ENDED)
  check(
    count(state, 'book') === 1,
    `${at}: a double tap books once (${String(count(state, 'book'))})`,
  )
  await shot(page, 'phone-390-4-booked')

  // --- A toast takes a tap while a sheet is open, and the sheet stays -----------------------------
  await opener(page).tap()
  const second = await cardReady(page)
  await page.waitForTimeout(300)
  if (await toast.isVisible()) {
    const box = await toast.boundingBox()
    const top = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-sonner-toast]') !== null,
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    )
    check(top, `${at}: with a sheet open, a tap on the toast reaches the toast`)
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForTimeout(400)
    check(await second.isVisible(), `${at}: a tap on the toast doesn't close the sheet`)
  } else {
    check(false, `${at}: the toast was still there when the sheet opened again`)
  }
  await sheet.getByRole('button', { name: 'Close' }).tap()
  await second.waitFor({ state: 'hidden' })

  // --- A booked event: Brief, Move and Cancel, each a fingertip's size ------------------------------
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
  await closeAll(page)

  // --- The brief and the follow-up ----------------------------------------------------------------
  const more = newState()
  const panel = await newPage(browser, PHONE, { phone: true, state: more })
  await panel.goto(`${base}calendar?booking=${bx.BOOKING_ID}`)
  const brief = panel.getByRole('dialog', { name: /^Before the meeting/ })
  await brief.getByText('Built from saved data. No AI wrote this.').waitFor(LONG)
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
  await answer.waitFor(LONG)
  await settled(panel)
  await answer.fill('Went well, they want a proposal by Friday.')
  await follow.getByRole('button', { name: 'Sort it' }).tap()
  await follow.locator('[data-slot=follow-up-card]').waitFor(LONG)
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
  await toastOf(panel, 'Follow-up sent to HubSpot.').waitFor(ENDED)
  check(count(more, 'follow-up/send') === 1, `${at}: the follow-up is sent once`)
  await closeAll(panel)
}

// --- Back, on a phone ---------------------------------------------------------------------------

/**
 * On a phone a box over Calendar is a step in the browser's history, and the address says which box
 * is open. So after every way one closes, one Back goes to the page before, and never opens the box
 * again, or an empty one (T1-6).
 */
async function backOnAPhone(browser) {
  const at = 'Back on a phone'
  const close = (page) =>
    page.locator('[data-slot=bottom-sheet]').getByRole('button', { name: 'Close' }).last().tap()
  const aTapAbove = (page) => page.touchscreen.tap(PHONE.width / 2, 20)
  const openBrief = async (page) => {
    const brief = page.getByRole('dialog', { name: /^Before the meeting/ })
    await brief.getByText('Built from saved data. No AI wrote this.').waitFor(LONG)
    await page.waitForTimeout(500)
    return brief
  }
  const friday = mx.LABS_LAST_FRIDAY
  const ways = [
    {
      name: 'the booking card, after "Book it"',
      to: '?book=1',
      does: async (page) => {
        const card = await cardReady(page)
        await watchFrom(page, 'gone')
        await bookIt(card).tap()
        const { leaves, gone } = await watched(page)
        // It never waits for the step. (The limits of a quiet computer are in the speed part.)
        check(
          gone <= GONE_MAX + 100,
          `${at}: the card starts to leave after ${seconds(leaves)} s, and is gone after ${seconds(gone)} s`,
        )
        check(
          await undoOf(page).isVisible(),
          `${at}: and the 5 seconds run, with Undo in the message`,
        )
      },
    },
    { name: 'its X', to: '?book=1', does: async (page) => (await cardReady(page), close(page)) },
    {
      name: 'its Esc',
      to: '?book=1',
      does: async (page) => (await cardReady(page), page.keyboard.press('Escape')),
    },
    {
      name: 'a tap above it',
      to: '?book=1',
      does: async (page) => (await cardReady(page), aTapAbove(page)),
    },
    {
      name: '"Book a meeting" on the page, then "Book it"',
      to: '',
      does: async (page) => {
        await page.getByText('Northwind fit-out meeting').first().waitFor(LONG)
        await opener(page).tap()
        await bookIt(await cardReady(page)).tap()
      },
    },
    {
      name: 'the brief, its Move, and the card that opens',
      to: `?booking=${bx.BOOKING_ID}`,
      does: async (page) => {
        const brief = await openBrief(page)
        await brief.getByRole('button', { name: 'Move' }).tap()
        await cardReady(page, /^Move the meeting/, /^Move it/)
        await page.waitForTimeout(600)
        check(
          (await page.getByRole('dialog').count()) === 1 && (await focused(page)) === 'the card',
          `${at}: Move in the brief closes the brief, and opens the card with the focus on it (${await focused(page)})`,
        )
        await close(page)
      },
    },
    {
      name: 'the brief, its Cancel, and "Keep it"',
      to: `?booking=${bx.BOOKING_ID}`,
      does: async (page) => {
        const brief = await openBrief(page)
        await brief.getByRole('button', { name: 'Cancel' }).tap()
        const keep = page.getByRole('button', { name: 'Keep it' })
        await keep.waitFor(LONG)
        await page.waitForTimeout(600)
        await keep.tap()
      },
    },
    {
      name: '"How did it go?", skipped',
      to: `?follow_up=${bx.PAST_BOOKING_ID}`,
      does: async (page) => {
        const follow = page.getByRole('dialog', { name: /^How did it go\?/ })
        await follow.getByLabel('What happened, in your own words').waitFor(LONG)
        await page.waitForTimeout(500)
        await follow.getByRole('button', { name: "Don't ask again" }).tap()
        await toastOf(page, 'Closed. Nothing was sent to HubSpot.').waitFor(ENDED)
      },
    },
    {
      name: '"How did it go?", sent',
      to: `?follow_up=${bx.PAST_BOOKING_ID}`,
      does: async (page) => {
        const follow = page.getByRole('dialog', { name: /^How did it go\?/ })
        const answer = follow.getByLabel('What happened, in your own words')
        await answer.waitFor(LONG)
        await page.waitForTimeout(500)
        await answer.fill('Went well, they want a proposal by Friday.')
        await follow.getByRole('button', { name: 'Sort it' }).tap()
        await follow.locator('[data-slot=follow-up-card]').waitFor(LONG)
        // Send takes no press for its first 0.4 seconds, so a double press on "Sort it" sends nothing.
        await page.waitForTimeout(600)
        await follow.getByRole('button', { name: /^Send to HubSpot/ }).tap()
        await toastOf(page, 'Follow-up sent to HubSpot.').waitFor(ENDED)
      },
    },
    {
      name: "a meeting's panel, its Log meeting, and that panel's X",
      to: `?meeting=${friday.key}&on=2026-12-04`,
      does: async (page) => {
        const panel = page.getByRole('dialog', { name: friday.company_name })
        const log = panel.getByRole('button', { name: /^Log meeting/ })
        await log.waitFor(LONG)
        await page.waitForTimeout(500)
        await log.tap()
        const logging = page.getByRole('dialog', { name: /^Log meeting/ })
        await logging.waitFor(LONG)
        await page.waitForTimeout(600)
        await logging.getByRole('button', { name: 'Close' }).tap()
      },
    },
  ]
  for (const { name, to, does } of ways) {
    const state = newState({ me: ME_WITH_ALL, meetings: mx.MEETINGS })
    const page = await newPage(browser, PHONE, { phone: true, state })
    // The page before, in the same history.
    await page.goto(`${base}companies/${COMPANY.key}`)
    await settled(page)
    await page.goto(`${base}calendar${to}`)
    await settled(page)
    await does(page)
    await page.waitForFunction(() => !document.querySelector('[role=dialog], [role=alertdialog]'))
    await page.waitForTimeout(700)
    const left = new URL(page.url())
    check(
      left.pathname === '/calendar' && !/book=|booking=|follow_up=|meeting=/.test(left.search),
      `${at}: ${name}: the address is Calendar's own again (${left.pathname}${left.search})`,
    )
    await page.goBack()
    await page.waitForTimeout(700)
    const now = new URL(page.url())
    check(
      now.pathname === `/companies/${COMPANY.key}` &&
        (await page.locator('[role=dialog], [role=alertdialog]').count()) === 0,
      `${at}: ${name}: one Back is the page before, with nothing open (${now.pathname}${now.search})`,
    )
    await closeAll(page)
  }
}

// --- A phone that is turned ------------------------------------------------------------------------

/** Each box keeps what was typed, stays the box it opened as, and fits both ways (T2-11). */
async function turned(browser) {
  const side = { width: PHONE.height, height: PHONE.width }
  for (const [first, then] of [
    [PHONE, side],
    [side, PHONE],
  ]) {
    const at = `opened at ${String(first.width)} and turned to ${String(then.width)}`
    const all = spokenAs('Book Jo Sample')
    const state = newState({
      draft: sx.spokenDraft,
      command: all.answer,
      // Opened on its side it is a laptop's card, which has the small box only where voice is typed.
      options: cardFx.options(first === PHONE ? {} : { voice_tool: 'typing' }),
    })
    const page = await newPage(browser, first, { phone: true, state })
    const turnAndMeasure = async (box, field, typed, name) => {
      const kind = await box.getAttribute('data-slot')
      await page.setViewportSize(then)
      await page.waitForTimeout(400)
      check(
        (await field.inputValue()) === typed && (await box.getAttribute('data-slot')) === kind,
        `${at}, ${name}: what was typed stays, in the same box (${kind})`,
      )
      report(`${at}, ${name}`, await measure(page, '[role=dialog]', true), true)
      await field.scrollIntoViewIfNeeded()
      await page.waitForTimeout(200)
      check(await isFree(field), `${at}, ${name}: the box that was typed in can be seen`)
      await shot(page, `turned-${String(then.width)}-${name.split(' ').at(-1)}`)
    }

    await openCalendar(page, 'calendar?book=1')
    const card = await cardReady(page)
    await speakOf(card).tap()
    await speakBox(card).fill(all.words)
    await turnAndMeasure(card, speakBox(card), all.words, 'the small box')
    check(
      await speakBox(card).evaluate((one) => one === document.activeElement),
      `${at}, the small box: the focus stays in it`,
    )
    await fillItIn(card).tap()
    await speakLine(page).getByText(all.says).waitFor(LONG)
    const held = await heldBy(card)
    check(sameAs(held, ALL_OF_IT), `${at}: its words fill the card there (${JSON.stringify(held)})`)
    await page.setViewportSize(first)
    await page.waitForTimeout(400)
    const title = card.getByLabel('Title')
    await title.fill('Ideas for level 3')
    await turnAndMeasure(card, title, 'Ideas for level 3', 'the card')
    check(await isFree(bookIt(card)), `${at}: "Book it" stays in view`)
    await card.evaluate((box) => {
      const part = [...box.querySelectorAll('*'), box].find(
        (one) => one.scrollHeight > one.clientHeight + 40,
      )
      part?.scrollTo(0, 0)
    })
    await page.waitForTimeout(200)
    await shot(page, `turned-${String(then.width)}-top`)
    await bookIt(card).tap()
    await toastOf(page, BOOKED).waitFor(ENDED)
    check(
      sentOf(state, 'book').length === 1 &&
        sentOf(state, 'book')[0].body.title === 'Ideas for level 3',
      `${at}: it is booked once, with the title that was typed`,
    )

    await page.setViewportSize(first)
    await page.goto(`${base}calendar?follow_up=${bx.PAST_BOOKING_ID}`)
    const follow = page.getByRole('dialog', { name: /^How did it go\?/ })
    const answer = follow.getByLabel('What happened, in your own words')
    await answer.waitFor(LONG)
    await settled(page)
    await answer.fill('They want a proposal by Friday.')
    await turnAndMeasure(follow, answer, 'They want a proposal by Friday.', 'the follow-up')
    await closeAll(page)
  }
}

async function onAPhone(browser) {
  await byTouch(browser)
  await backOnAPhone(browser)
}

// --- Every other size ---------------------------------------------------------------------------

const SIZES = [
  { width: 1280, height: 800 },
  { width: 768, height: 1024 },
  { width: 375, height: 667 },
  { width: 360, height: 740 },
]

/** The longest words the card and the message have to hold. */
const LONG_NAMES = {
  company: { id: '9002', name: 'Sample Logistics Pty Ltd' },
  contact: { ...bx.SAM, email: 'sam.sample@sample-logistics-melbourne.example' },
  title: 'Contour and Sample Logistics Pty Ltd',
  outside_hours: true,
}

async function everySize(browser) {
  for (const size of SIZES) {
    for (const dark of [false, true]) {
      const touch = size.width < 1024
      const at = `at ${String(size.width)} by ${String(size.height)}${dark ? ' in dark' : ''}`
      const name = `size-${String(size.width)}${dark ? '-dark' : ''}`
      const state = newState({
        draft: (body) => bx.draftFor(body, LONG_NAMES),
        clash: () => bx.clashOut([bx.REVIEW_CLASH]),
      })
      const page = await newPage(browser, size, { phone: touch, dark, state })
      await openCalendar(page)
      await opener(page).click()
      const card = await cardReady(page)
      await calendarSays(page)
      await page.waitForTimeout(300)
      const box = (await page.locator('[data-slot=bottom-sheet]').count())
        ? '[data-slot=bottom-sheet]'
        : '[data-slot=booking-dialog]'
      report(`${at}, the card`, await measure(page, box, touch), touch)
      check(await titleInView(page), `${at}: it opens at its top, with its title in view`)
      const room = await roomUnderButtons(page)
      check(room >= 8, `${at}: its buttons keep room under them (${String(room)}px)`)
      check(
        await bookIt(card).evaluate((button) => {
          const rect = button.getBoundingClientRect()
          return rect.top >= 0 && rect.bottom <= window.innerHeight
        }),
        `${at}: "Book it" is in view without scrolling`,
      )
      await shot(page, `${name}-card`)
      await card.getByLabel('Time').fill('11:00')
      await bookIt(card).click()
      await toastOf(page, 'You have another meeting at 10:30 am.').waitFor(ENDED)
      await page.waitForTimeout(400)
      report(`${at}, the message`, await measure(page, '[data-sonner-toast]', touch), touch)
      check(await messageOnTop(page), `${at}: nothing covers the message's Undo`)
      await shot(page, `${name}-message`)
      await undoOf(page).click()
      const back = await cardReady(page)
      check(count(state, 'book') === 0, `${at}: Undo sends nothing`)
      // Nobody knows how it ended: the message with the most to hold, and two buttons.
      state.drops = 'book'
      await bookIt(back).click()
      const unsure = toastOf(page, 'Not confirmed yet.')
      await unsure.waitFor(ENDED)
      await page.waitForTimeout(400)
      report(
        `${at}, a message with two buttons`,
        await measure(page, '[data-sonner-toast]', touch),
        touch,
      )
      check(await messageOnTop(page), `${at}: nothing covers its buttons`)
      await shot(page, `${name}-unsure`)
      await unsure.getByRole('button', { name: 'Check Calendar' }).click()
      await unsure.waitFor({ state: 'detached' })
      await closeAll(page)
    }
  }
}

// --- The Assistant's card -----------------------------------------------------------------------

/** A meeting the Assistant can name: the week's Northwind meeting, and one more. */
const HIT = {
  id: bx.BOOKING_ID,
  title: 'Contour and Northwind',
  when_label: 'Tue 8 Dec, 10:00 am',
  starts_at: bx.NORTHWIND_BOOKING.starts_at,
  ends_at: bx.NORTHWIND_BOOKING.ends_at,
  time_zone: 'Australia/Melbourne',
  company_id: bx.COMPANY.id,
  company_name: bx.COMPANY.name,
  contact_id: bx.JO.id,
  contact_name: bx.JO.name,
  place: 'Level 3, 1 Sample Street',
  place_kind: 'their_office',
}
const OTHER_HIT = {
  ...HIT,
  id: bx.PAST_BOOKING_ID,
  title: 'Contour and Sample Logistics Pty Ltd',
  when_label: 'Fri 11 Dec, 9:30 am',
  company_id: '9002',
  company_name: 'Sample Logistics Pty Ltd',
  contact_name: 'Pat Sample',
  place: null,
  place_kind: 'online',
}
const BOOK_WORDS = 'Book a meeting with Jo Sample at Northwind on Wed 9 Dec at 10:00 am.'

/** The next client's, asked for while the first one counts. */
const NEXT_WORDS = 'Book a meeting with Sam Sample at Sample Labs on Thu 10 Dec at 2:00 pm.'
const LABS = { id: '9003', name: 'Sample Labs' }

/** Whether a press near either end of a button, and in its middle, lands on it. */
function isFree(button) {
  return button.evaluate((one) => {
    const box = one.getBoundingClientRect()
    return [0.06, 0.5, 0.94].every((share) => {
      const hit = document.elementFromPoint(box.x + box.width * share, box.y + box.height / 2)
      return hit !== null && one.contains(hit)
    })
  })
}

/** In the page, for `ms`: how far up the messages start, in every frame that has one. */
function followMessages(page, ms) {
  return page.evaluate((ms) => {
    window.__places = new Promise((done) => {
      const places = new Set()
      const from = performance.now()
      const look = () => {
        const list = document.querySelector('[data-sonner-toaster]')
        if (list?.querySelector('[data-sonner-toast]')) {
          places.add(Math.round(window.innerHeight - list.getBoundingClientRect().bottom))
        }
        if (performance.now() - from > ms) done([...places])
        else requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
  }, ms)
}

/** Types a command into the voice bar: V (or the top bar's button), "Type instead", Enter. */
async function typeCommand(page, words, touch = false) {
  if (touch)
    await page
      .getByRole('button', { name: /^Speak/ })
      .first()
      .tap()
  else await page.keyboard.press('v')
  const typeInstead = page.getByRole('button', { name: 'Type instead' })
  await typeInstead.waitFor(LONG)
  if (touch) await typeInstead.tap()
  else await typeInstead.click()
  const box = page.getByRole('textbox', { name: 'Type what to do' })
  await box.waitFor()
  await box.fill(words)
  await box.press('Enter')
}

async function inTheAssistant(browser) {
  const at = "the Assistant's card at 1440"
  const state = newState({ me: ME_WITH_ASSISTANT })
  const page = await newPage(browser, LAPTOP, { state, mic: true })
  await openCalendar(page)
  await page.waitForTimeout(1000)

  // --- Book ---------------------------------------------------------------------------------------
  state.command = commandOut('book_meeting', BOOK_WORDS, {
    company_id: bx.COMPANY.id,
    contact_id: bx.JO.id,
    day: '2026-12-09',
    day_words: 'Wednesday',
    time: '10:00',
    time_words: '10',
    starts_at: bx.WED_10,
    place_kind: 'online',
    online_with: 'teams',
    about: 'The test fit',
    unplaced: 'Bring the samples',
  })
  await typeCommand(page, 'Jo at Northwind Wednesday 10 on Teams, the test fit, bring the samples')
  const card = await cardReady(page, BOOK_WORDS)
  await page.waitForTimeout(300)
  check(
    (await focused(page)) === 'the card',
    `${at}: a typed command opens the card, with the focus on it (${await focused(page)})`,
  )
  check(await titleInView(page), `${at}: what was understood, its title, is in view`)
  const room = await roomUnderButtons(page)
  check(room >= 8, `${at}: its buttons keep room under them (${String(room)}px)`)
  check(
    (await card.getByText('Jo Sample').first().isVisible()) &&
      (await card.getByLabel('Time').inputValue()) === '10:00',
    `${at}: the card says who and when, as the words gave them`,
  )
  const about = await aboutOf(card).inputValue()
  check(
    (await platformOf(card, 'Microsoft Teams').getAttribute('aria-checked')) === 'true' &&
      about === 'The test fit\nBring the samples',
    `${at}: the platform and what it's about too, with the words that had no box (${JSON.stringify(about)})`,
  )
  const platforms = card.getByRole('radiogroup', { name: 'Platform' }).getByRole('radio')
  check((await rowsTaken(platforms)) === 1, `${at}: the three platforms are in one row`)
  check(
    (await speakOf(card).count()) === 0,
    `${at}: it was spoken already, so it has no "Speak it"`,
  )
  report(`${at}, book`, await measure(page, '[data-slot=mic-sheet]', false), false)
  await shot(page, 'assistant-book-1440')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await card.waitFor({ state: 'hidden' })
  await undoOf(page).waitFor()
  await page.waitForTimeout(GUARD_MS + 200)
  check(
    (await undoOf(page).isVisible()) && count(state, 'book') === 0,
    `${at}: Enter closes the card, the message counts, and a second Enter at once changes nothing`,
  )
  await shot(page, 'assistant-book-1440-message')
  await page.keyboard.press('Escape')
  const back = await cardReady(page)
  check(
    (await back.getByText('Jo Sample').first().isVisible()) &&
      (await back.getByLabel('Time').inputValue()) === '10:00' &&
      (await focused(page)) === 'the card',
    `${at}: Undo brings the card back with who and when, and the focus on it (${await focused(page)})`,
  )
  await shot(page, 'assistant-book-1440-back')
  await page.keyboard.press('Enter')
  await toastOf(page, BOOKED).waitFor(ENDED)
  const booked = sentOf(state, 'book')
  check(
    booked.length === 1 &&
      booked[0].body.source === 'assistant' &&
      booked[0].body.online_with === 'teams' &&
      booked[0].body.about === about,
    `${at}: one booking is sent, as the Assistant's, with both (${booked.length.toString()})`,
  )

  // --- A move that named no single meeting ----------------------------------------------------------
  state.command = commandOut(
    'move_meeting',
    'Move a meeting to Thu 10 Dec at 2:00 pm.',
    {
      day: '2026-12-10',
      time: '14:00',
      starts_at: bx.THU_2,
      choices: [HIT, OTHER_HIT],
    },
    { unsure: 'You have 2 meetings booked. Pick one.' },
  )
  await page.waitForTimeout(600)
  await typeCommand(page, 'Move my meeting to Thursday at 2')
  const moving = page.getByRole('dialog', { name: 'Move a meeting to Thu 10 Dec at 2:00 pm.' })
  const list = moving.getByRole('group', { name: 'You have 2 meetings booked. Pick one.' })
  await list.waitFor(LONG)
  await page.waitForTimeout(700)
  check(
    (await list.getByRole('button').count()) === 2 &&
      (await moving.getByRole('button', { name: /^Move it/ }).count()) === 0,
    `${at}: a move that named no single meeting lists both, with no Send`,
  )
  check(
    (await focused(page)).startsWith('Contour and Northwind'),
    `${at}: the focus is on the first choice (${await focused(page)})`,
  )
  await shot(page, 'assistant-move-which-1440')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await cardReady(page, 'Move a meeting to Thu 10 Dec at 2:00 pm.', /^Move it/)
  check(
    count(state, 'move') === 0 && (await focused(page)) === 'the card',
    `${at}: the pick sends nothing, and opens that meeting's card with the focus on it`,
  )
  await page.keyboard.press('Enter')
  await moving.waitFor({ state: 'hidden' })
  await toastOf(page, MOVED).waitFor(ENDED)
  const moved = sentOf(state, 'move')
  check(
    moved.length === 1 &&
      moved[0].id === bx.PAST_BOOKING_ID &&
      moved[0].body.starts_at === bx.THU_2,
    `${at}: the one picked is the one moved, once`,
  )

  // --- A cancel: its hold stays in the card -------------------------------------------------------
  state.command = commandOut(
    'cancel_meeting',
    'Cancel Contour and Northwind, Tue 8 Dec, 10:00 am.',
    {
      company_id: bx.COMPANY.id,
      found: HIT,
    },
  )
  await page.waitForTimeout(600)
  await typeCommand(page, 'Cancel my Northwind meeting')
  const cancelling = page.getByRole('dialog', { name: /^Cancel Contour and Northwind/ })
  await cancelling.getByRole('button', { name: 'Cancel the meeting' }).waitFor(LONG)
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Keep it')
  check(true, `${at}: a cancel opens with the focus on "Keep it"`)
  // The card fades in, and Enter does nothing in its first half second.
  await page.waitForTimeout(700)
  report(`${at}, cancel`, await measure(page, '[data-slot=mic-sheet]', false), false)
  await shot(page, 'assistant-cancel-1440')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await cancelling.getByRole('button', { name: 'Undo' }).waitFor()
  await page.keyboard.press('Escape')
  await cancelling.getByRole('button', { name: 'Cancel the meeting' }).waitFor()
  await page.waitForTimeout(PAST_HOLD)
  check(
    count(state, 'cancel') === 0 && (await cancelling.isVisible()),
    `${at}: Esc in the hold cancels nothing, and the card stays`,
  )
  await page.keyboard.press('Escape')
  await cancelling.waitFor({ state: 'hidden' })

  // --- Outlook not connected ----------------------------------------------------------------------
  const words = 'Connect your Outlook calendar first, on the Calendar tab.'
  state.command = commandOut('book_meeting', words, { state: 'not_connected' })
  await page.waitForTimeout(600)
  await typeCommand(page, 'Meeting with Jo at Northwind tomorrow at 10')
  const stopped = page.getByRole('dialog', { name: words })
  await stopped.getByRole('button', { name: 'Close' }).waitFor(LONG)
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Close')
  await page.waitForTimeout(700)
  check(
    (await stopped.getByRole('button', { name: /^Book it/ }).count()) === 0 &&
      (await stopped.getByRole('button', { name: 'Open Calendar' }).isVisible()),
    `${at}: with Outlook not connected it says the server's words, with Close and no Send`,
  )
  await shot(page, 'assistant-not-connected-1440')
  await page.keyboard.press('Escape')
  await stopped.waitFor({ state: 'hidden' })
  check(count(state, 'book') === 1, `${at}: nothing more was booked`)
  await closeAll(page)

  // --- On a phone ---------------------------------------------------------------------------------
  const onPhone = "the Assistant's card on a phone"
  const phoneState = newState({ me: ME_WITH_ASSISTANT })
  phoneState.command = commandOut('book_meeting', BOOK_WORDS, {
    company_id: bx.COMPANY.id,
    contact_id: bx.JO.id,
    day: '2026-12-09',
    time: '10:00',
    starts_at: bx.WED_10,
    place_kind: 'their_office',
  })
  const phone = await newPage(browser, PHONE, { phone: true, state: phoneState, mic: true })
  await openCalendar(phone)
  await phone.waitForTimeout(1000)
  await typeCommand(phone, 'Meeting with Jo at Northwind Wednesday 10', true)
  const small = await cardReady(phone, BOOK_WORDS)
  await phone.waitForTimeout(300)
  report(`${onPhone}, book`, await measure(phone, '[data-slot=mic-sheet]', true), true)
  check(await titleInView(phone), `${onPhone}: what was understood, its title, is in view`)
  const smallRoom = await roomUnderButtons(phone)
  check(smallRoom >= 8, `${onPhone}: its buttons keep room under them (${String(smallRoom)}px)`)
  // The four places sit two by two on a phone (T6-10): all four inside the card, none to swipe to.
  const places = await phone.evaluate(() => {
    const row = document.querySelector('[data-slot=mic-sheet] [role=radiogroup]')
    const chosen = row?.querySelector('[role=radio][aria-checked=true]')
    if (!row || !chosen) return null
    const frame = row.getBoundingClientRect()
    const rect = chosen.getBoundingClientRect()
    const all = [...row.querySelectorAll('[role=radio]')].map((radio) =>
      radio.getBoundingClientRect(),
    )
    return {
      inView: rect.left >= frame.left - 1 && rect.right <= frame.right + 1,
      scrolls: row.scrollWidth > row.clientWidth + 1,
      inside: frame.right <= document.documentElement.clientWidth,
      allInside: all.every((one) => one.left >= frame.left - 1 && one.right <= frame.right + 1),
      rows: new Set(all.map((one) => Math.round(one.top))).size,
    }
  })
  check(
    places !== null && places.inView && places.inside && places.allInside && !places.scrolls,
    `${onPhone}: all four places are inside the card, with nothing to swipe to (${String(places?.rows)} rows)`,
  )
  await shot(phone, 'assistant-book-390')
  // Its row has two buttons, one under the other: the highest there is (T2-11).
  await small.locator('[data-slot=booking-flow]').focus()
  const inSmall = await tabThrough(phone, '[data-slot=booking-actions]')
  check(
    inSmall.stops > 8 && inSmall.under.length === 0,
    `${onPhone}: by keyboard, none of its ${inSmall.stops} stops is under its buttons ${inSmall.under.join('; ')}`,
  )
  await bookIt(small).tap()
  await small.waitFor({ state: 'hidden' })
  await undoOf(phone).waitFor()
  await phone.waitForTimeout(600)
  await undoOf(phone).tap()
  const again = await cardReady(phone)
  await phone.waitForTimeout(PAST_HOLD)
  check(
    count(phoneState, 'book') === 0 && (await again.getByLabel('Time').inputValue()) === '10:00',
    `${onPhone}: a tap on Undo sends nothing, and the card is back`,
  )
  await shot(phone, 'assistant-book-390-back')
  await phone.locator('[data-slot=bottom-sheet]').getByRole('button', { name: 'Close' }).tap()
  await again.waitFor({ state: 'hidden' })
  await closeAll(phone)
}

/** The next card, while the first booking's message is there (T1-6). */
async function besideAMessage(browser) {
  for (const [size, touch] of [
    [PHONE, true],
    [{ width: 375, height: 667 }, true],
    [{ width: 360, height: 740 }, true],
    [LAPTOP, false],
  ]) {
    const at = `the Assistant's next card at ${String(size.width)} by ${String(size.height)}`
    const state = newState({
      me: ME_WITH_ASSISTANT,
      draft: (body) =>
        bx.draftFor(body, body.company_id === LABS.id ? { company: LABS, contact: bx.SAM } : {}),
    })
    const page = await newPage(browser, size, { phone: touch, state, mic: true })
    const press = (x, y) => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
    await openCalendar(page)
    await page.waitForTimeout(1000)
    state.command = commandOut('book_meeting', BOOK_WORDS, {
      company_id: bx.COMPANY.id,
      contact_id: bx.JO.id,
      day: '2026-12-09',
      time: '10:00',
      starts_at: bx.WED_10,
      place_kind: 'their_office',
    })
    await typeCommand(page, 'Meeting with Jo at Northwind Wednesday 10', touch)
    const first = await cardReady(page, BOOK_WORDS)
    // The server is slow to check the new time, so Undo is still there as the next card opens.
    state.takes.check = 10_000
    await first.getByLabel('Time').fill('11:00')
    await followMessages(page, 1200)
    await bookIt(first).click()
    await undoOf(page).waitFor()
    await page.waitForTimeout(600)
    const places = await page.evaluate(() => window.__places)
    check(
      places.length === 1,
      `${at}: the first one's message comes up in one place as its card leaves (${places.join(', ')}px)`,
    )
    state.takes.check = 0
    state.command = commandOut('book_meeting', NEXT_WORDS, {
      company_id: LABS.id,
      contact_id: bx.SAM.id,
      day: '2026-12-10',
      time: '14:00',
      starts_at: bx.THU_2,
      place_kind: 'their_office',
    })
    await typeCommand(page, 'Meeting with Sam at Sample Labs Thursday at 2', touch)
    const next = await cardReady(page, NEXT_WORDS)
    const message = toastOf(page, 'Booking Northwind')
    check(
      (await undoOf(page).isVisible()) &&
        (await isFree(bookIt(next))) &&
        (await isFree(next.getByRole('button', { name: 'Cancel' }))),
      `${at}: the message with its Undo covers no part of "Cancel" and "Book it"`,
    )
    await shot(page, `assistant-next-${String(size.width)}`)
    const words = await message.boundingBox()
    await press(words.x + 48, words.y + words.height / 2)
    await page.waitForTimeout(400)
    check(
      (await next.isVisible()) && (await undoOf(page).isVisible()),
      `${at}: a press on the message's words leaves the card open`,
    )
    const undo = await undoOf(page).boundingBox()
    await press(undo.x + undo.width / 2, undo.y + undo.height / 2)
    // Calendar's own card. The one under it is named by what was understood.
    const back = await cardReady(page, /^Book a meeting$/)
    const under = page.locator('[data-slot=mic-sheet]')
    check(
      (await back.getByLabel('Time').inputValue()) === '11:00' &&
        (await under.count()) === 1 &&
        count(state, 'book') === 0,
      `${at}: Undo brings the first card back over it, and nothing is sent`,
    )
    await shot(page, `assistant-next-${String(size.width)}-undone`)
    await back.getByRole('button', { name: 'Close' }).click()
    await back.waitFor({ state: 'hidden' })
    await bookIt(await cardReady(page, NEXT_WORDS)).click()
    await toastOf(page, BOOKED).waitFor(ENDED)
    const sent = sentOf(state, 'book')
    check(
      sent.length === 1 && sent[0].body.contact_id === bx.SAM.id,
      `${at}: it is still there after that, and is booked once`,
    )
    await closeAll(page)
  }
}

async function theAssistant(browser) {
  await inTheAssistant(browser)
  await besideAMessage(browser)
}

// --- How fast it is -----------------------------------------------------------------------------

const ROUNDS = Number(process.env.ROUNDS ?? 7)
/** What the plan asks (PLAN-V41 "Speed and size, before and after"), in ms. */
const LEAVES_MAX = 50
const GONE_MAX = 250
const READY_MAX = 300

/**
 * In the page, from the next press of a key or the mouse: looks at the booking card in every frame,
 * and keeps the first moment each thing is so. From the press itself, as the browser has it. It
 * ends when `last` is so.
 *
 * The card's way out isn't looked at frame by frame: a look is up to one frame late, and a frame is
 * slow on a computer with no graphics card. The browser itself knows both moments: when the fade
 * began (`startTime`, on the same clock), and when the card left the page.
 */
function watchFrom(page, last) {
  return page.evaluate((last) => {
    const LOOKS = {
      // The card on its way in.
      shown: ({ card }) => card !== null,
      pressable: ({ button }) => button !== null && !button.disabled,
      // And with everything a person checks before they press: the email, the day and the time.
      ready: ({ card, button }) =>
        button !== null &&
        !button.disabled &&
        /@/.test(card.textContent) &&
        [...card.querySelectorAll('input[type=date], input[type=time]')].every((one) => one.value),
    }
    const box = () => document.querySelector('[role=dialog]:has([data-slot=booking-flow])')
    const old = box()
    window.__watched = new Promise((done) => {
      const first = {}
      let pressed = null
      /** The card's own fade, once it is on its way out. Null: it hasn't begun. */
      const fadeBegan = () =>
        old?.dataset.state === 'closed'
          ? (old.getAnimations().find((one) => one.startTime !== null)?.startTime ?? null)
          : null
      if (old !== null) {
        new MutationObserver((_, watcher) => {
          if (old.isConnected) return
          watcher.disconnect()
          if (pressed !== null) first.gone = performance.now() - pressed
        }).observe(document.body, { childList: true, subtree: true })
      }
      const onPress = (event) => {
        pressed ??= event.timeStamp
      }
      document.addEventListener('pointerdown', onPress, { capture: true, once: true })
      document.addEventListener('keydown', onPress, { capture: true, once: true })
      const look = () => {
        if (pressed !== null) {
          const at = performance.now() - pressed
          const card = box()
          const button =
            card?.querySelector('[data-slot=booking-actions] button:last-child') ?? null
          for (const [name, is] of Object.entries(LOOKS)) {
            if (first[name] === undefined && is({ card, button })) first[name] = at
          }
          const began = first.leaves === undefined ? fadeBegan() : null
          if (began !== null) first.leaves = began - pressed
          if (first[last] !== undefined || at > 20_000) {
            // One that left without a fade began to leave as it went.
            if (first.gone !== undefined) first.leaves ??= first.gone
            done(first)
            return
          }
        }
        requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
  }, last)
}

const watched = (page) => page.evaluate(() => window.__watched)

/** How long "Book it" is off after `change`, in ms, counted in every frame for `ms`. */
async function offAfter(page, change, ms) {
  await page.evaluate((ms) => {
    window.__off = new Promise((done) => {
      const from = performance.now()
      let before = from
      let off = 0
      const look = () => {
        const now = performance.now()
        const button = document.querySelector('[data-slot=booking-actions] button:last-child')
        if (!button || button.disabled) off += now - before
        before = now
        if (now - from >= ms) done(off)
        else requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
  }, ms)
  await change()
  return page.evaluate(() => window.__off)
}

const middle = (all) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)]
const seconds = (ms) => (ms / 1000).toFixed(3)

/** The servers, and how long each takes to answer, in ms. */
const SERVERS = [
  { name: 'answers at once', takes: {} },
  {
    name: '0.3 s to check, 2 s to book',
    takes: { check: 300, clash: 300, times: 300, book: 2000 },
  },
  { name: 'Outlook takes 2 s', takes: { clash: 2000, times: 2000 } },
]

/** Opens the card, changes its time and place, presses, and undoes: the numbers of one server. */
async function timesWith(browser, { name, takes }) {
  const at = `speed, ${name}`
  const state = newState({ takes, me: ME_WITH_ALL })
  const page = await newPage(browser, LAPTOP, { state })
  const found = { leaves: [], gone: [], unread: [], opening: [], time: [], place: [], prep: [] }

  // --- From call prep: the button that opens the card knows the person and the time ----------------
  const box = await openPrep(page)
  const slot = box.getByRole('button', { name: 'Book Thu 10 Dec, 2:00 pm' })
  await slot.waitFor(LONG)
  const ready = []
  for (let round = 0; round < ROUNDS; round += 1) {
    await slot.hover()
    await page.waitForTimeout(300)
    await watchFrom(page, 'ready')
    await slot.click()
    const open = await watched(page)
    found.prep.push(open.pressable)
    ready.push(open.ready)
    const card = await cardReady(page)
    await page.keyboard.press('Escape')
    await card.waitFor({ state: 'hidden' })
  }

  // --- From Calendar ------------------------------------------------------------------------------
  await openCalendar(page)
  await page.waitForTimeout(1000)
  for (let round = 0; round < ROUNDS; round += 1) {
    await opener(page).focus()
    await page.waitForTimeout(300)
    await watchFrom(page, 'ready')
    await page.keyboard.press('Enter')
    const open = await watched(page)
    found.opening.push(open.pressable)
    const card = await cardReady(page)
    found.time.push(
      await offAfter(page, () => card.getByLabel('Time').fill(round % 2 ? '14:00' : '15:00'), 1500),
    )
    found.place.push(
      await offAfter(
        page,
        () => card.getByRole('radio', { name: round % 2 ? 'Our office' : 'Online' }).click(),
        1500,
      ),
    )
    // The press that the plan times: everything on the card has been checked.
    await bookIt(card).focus()
    await watchFrom(page, 'gone')
    await page.keyboard.press('Enter')
    const press = await watched(page)
    found.leaves.push(press.leaves)
    found.gone.push(press.gone)
    await page.waitForTimeout(GUARD_MS)
    await page.keyboard.press('Escape')
    // And one right after a new time: its check has only just gone out.
    const back = await cardReady(page)
    await back.getByLabel('Time').fill(round % 2 ? '11:30' : '16:30')
    await bookIt(back).focus()
    await watchFrom(page, 'gone')
    await page.keyboard.press('Enter')
    found.unread.push((await watched(page)).gone)
    await page.waitForTimeout(GUARD_MS)
    await page.keyboard.press('Escape')
    const last = await cardReady(page)
    await page.keyboard.press('Escape')
    await last.waitFor({ state: 'hidden' })
  }
  check(count(state, 'book') === 0, `${at}: ${String(ROUNDS * 2)} presses undone, and nothing sent`)

  // --- One that goes to its end -------------------------------------------------------------------
  await opener(page).click()
  const card = await cardReady(page)
  const pressed = performance.now()
  await bookIt(card).click()
  await toastOf(page, BOOKED).waitFor(ENDED)
  const ended = performance.now() - pressed
  const [sent] = sentOf(state, 'book')
  check(
    count(state, 'book') === 1 && sent.at - pressed >= HOLD_MS - 50,
    `${at}: one booking is sent, ${((sent.at - pressed) / 1000).toFixed(1)} s after the press, and it is booked at ${(ended / 1000).toFixed(1)} s`,
  )
  await closeAll(page)

  check(
    middle(found.leaves) <= LEAVES_MAX && middle(found.gone) <= GONE_MAX,
    `${at}: the card starts to leave ${seconds(middle(found.leaves))} s after the press, and is gone at ${seconds(middle(found.gone))} s (at most ${seconds(LEAVES_MAX)} and ${seconds(GONE_MAX)})`,
  )
  check(
    middle(ready) <= READY_MAX || takes.check > 0,
    `${at}: from call prep the card is ready ${seconds(middle(ready))} s after the press`,
  )
  check(
    Math.max(...found.time, ...found.place) === 0,
    `${at}: a new time or place never turns "Book it" off (${seconds(Math.max(...found.time, ...found.place))} s at most)`,
  )
  return { name, ready, ...found }
}

const ROWS = [
  ['leaves', 'Press "Book it", and the card starts to leave'],
  ['gone', 'Press "Book it", and the card is gone'],
  ['unread', 'The same, right after a new time was typed'],
  ['opening', '"Book a meeting", and "Book it" can be pressed'],
  ['prep', 'A free time in call prep, and "Book it" can be pressed'],
  ['ready', 'The same, with the email, the day and the time on the card'],
  ['time', '"Book it" is off after a new time'],
  ['place', '"Book it" is off after a new place'],
]

async function howFast(browser) {
  const [before] = loadavg()
  const all = []
  for (const one of SERVERS) all.push(await timesWith(browser, one))
  console.log(
    `\nSeconds, the middle of ${String(ROUNDS)} and the slowest (${BUILT ? 'the built site' : 'the dev server'}, 1440 by 900).`,
  )
  // Windows always says 0 here.
  console.log(
    `The computer had ${before.toFixed(1)} jobs to run for its ${String(cpus().length)} processors as it started.`,
  )
  for (const [what, words] of ROWS) {
    console.log(`  ${words}`)
    for (const server of all) {
      console.log(
        `    ${server.name.padEnd(28)} ${seconds(middle(server[what]))}   ${seconds(Math.max(...server[what]))}`,
      )
    }
  }
  console.log('')
}

// --- Everything, in order -----------------------------------------------------------------------

const PARTS = {
  keyboard: byKeyboard,
  focus: clearOfTheButtons,
  ends: theEnds,
  tabs: theTabs,
  outlook: whatOutlookSays,
  prep: async (browser) => {
    await fromCallPrep(browser)
    await thenLogTheCall(browser)
  },
  moves: nothingMoves,
  panels: thePanels,
  online: onlineMeetings,
  empty: emptyTimes,
  deals: dealsToBook,
  speak: spokenTo,
  dark: inDark,
  still: standingStill,
  phone: onAPhone,
  turned,
  sizes: everySize,
  assistant: theAssistant,
  speed: howFast,
}

const browser = await chromium.launch({
  // The voice bar asks for a mic as it opens: a made-up one, with no prompt. Nothing is recorded.
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
})
try {
  for (const [name, part] of Object.entries(PARTS)) {
    if (ONLY === null || ONLY.includes(name)) await part(browser)
  }
} finally {
  await browser.close()
  await source.close()
  if (BUILT) await new Promise((done) => site.httpServer.close(done))
}

if (failures.length > 0) {
  console.log(`\n${failures.length.toString()} check(s) failed.`)
  for (const failure of failures) console.log(`  ${failure}`)
  process.exitCode = 1
} else {
  console.log('\nAll checks passed.')
}
