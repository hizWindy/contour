/**
 * PLAN-V33 T4-5's browser check: Today as a bento, on a laptop and on a phone.
 *
 *   node scripts/today-page.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/today-page.js   # and a screenshot of each step there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here,
 * from the tests' busy day, `src/apps/assistant/today/fixtures.ts`, and the tests' picks), on the
 * tests' day and time (Thursday 19 November 2026, 9:00 am Melbourne time), opens /assistant in
 * Chromium, and checks:
 *
 * 1. at 1440 by 900 and 1280 by 800: the tiles in order (My week's strip the whole width first,
 *    then Next up, Your day, Tasks, Waiting on you, Worth a call this month); Your day beside Next
 *    up, Worth a call wide and last;
 *    nothing scrolls sideways and nothing is cut off; Next up, with its main button, shows
 *    without a scroll; and a task's panel opens from the right, 576px wide, with the tiles still
 *    beside it;
 * 2. on a phone (390 by 844): Next up first, then My week as a tile the whole width (its title
 *    on top) with the small number tiles side by side under it, the Assistant's five pages as tabs
 *    at the top, Next up and its main button above the pinned Speak bar without a scroll, nothing
 *    sideways or cut off, every button, box, link-button and tab at least 44px each way, and a
 *    task as a sheet from the bottom;
 * 3. on smaller phones (375 by 667 and 360 by 740), and with a long task first in Next up at all
 *    three phone sizes: Next up's main button above the Speak bar without a scroll, its title in
 *    two lines at most, and nothing sideways or cut off;
 * 4. with what a made-up project adds to Today (PLAN-V35 T1-4), at 1440 by 900 and on a phone: its
 *    late item leads Next up with its own word on the main button, its waiting item is a row of
 *    Waiting on you with its button, and nothing is sideways, cut off or under 44px;
 * 5. with this morning's first calls (PLAN-V35 T5-3), at 1440 by 900, 1280 by 800 and on a phone:
 *    the First calls tile the whole width after the small tiles and before Worth a call, which
 *    takes the next row; each call's company, why now and first line; AI's words marked; the server's note when
 *    our own rules wrote the lines; J reaches a call, and Enter opens the company's call prep;
 *    Prep a call opens call prep with "Today's first line" in it, on a laptop and on a phone; and
 *    nothing is sideways, cut off or under 44px. Every other step runs with no first calls, so
 *    the bento's shape without them is checked there;
 * 6. that a tile is as tall as what it holds (PLAN-V41 T1-4), on seven made-up days (a busy one, one
 *    meeting with one tomorrow, one meeting and none tomorrow, five meetings, no meetings, no
 *    meetings with many things waiting, and nothing at all), at 1440 by 900, 1280 by 800, on a
 *    tablet (768 by 1024) and on a phone: no tile has more than 80px of blank space in one piece.
 *    With no meetings, on a laptop and a tablet, Your day is one line across the page, 72px tall
 *    at most, with the next meeting and "Book a meeting", and Next up takes the width; tomorrow's
 *    meetings open under the line. On a phone the tiles keep their order. With many things waiting,
 *    the first 5 show, then "Show all 14": on a laptop the gap under the shorter of Tasks and
 *    Waiting on you is 240px at most, and on a phone each of the two takes the whole width;
 * 7. that the page doesn't jump as it loads (PLAN-V41 T1-4): on a second visit, on a laptop and on
 *    a phone, every tile and every button of the header is where its loading shape was, also when
 *    Next up went on to another thing on the last visit. Another person signing in on the same
 *    computer gets the usual shape.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1 (about 5 minutes).
 * With SHOTS, it also saves each width in light, and in dark. Nothing is sent anywhere: an API
 * call it doesn't know gets a 404 here, and the dev server's own `/api` proxy points at a closed
 * port while it runs. Made-up names only.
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
const TABLET = { width: 768, height: 1024 }
const PHONE = { width: 390, height: 844 }
/** Smaller phones: an iPhone SE's window, and a small Android's. */
const SMALL_PHONES = [
  { width: 375, height: 667 },
  { width: 360, height: 740 },
]
/** The side panel's width from a tablet up (DESIGN.md "List and detail"). */
const PANEL_WIDTH = 576
/** A fingertip's room, each way (DESIGN.md "Touch"). */
const TAP = 44
/** The most blank space a tile may have in one piece (PLAN-V41 T1-4). */
const MAX_BLANK = 80
/** Your day with no meetings is one line across the page, at most this tall (PLAN-V41 T1-4). */
const MAX_LINE = 72
/** The most empty page under the shorter of two tiles side by side (PLAN-V41 T1-6). */
const MAX_BESIDE = 240
const NOW = new Date('2026-11-19T09:00:00+11:00')
/** A rep's browser, in Melbourne: the greeting reads the browser's own hour, as Home's does. */
const MELBOURNE = { timezoneId: 'Australia/Melbourne', locale: 'en-AU' }
// My week is a strip above every tile on a laptop, and a tile under Next up on a phone (Al-khair's
// asks of 20 Dec 2026).
const LAPTOP_ORDER = ['my-week', 'next-up', 'your-day', 'tasks', 'waiting', 'worth']
const PHONE_ORDER = ['next-up', 'my-week', 'tasks', 'waiting', 'your-day', 'worth']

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
  server: { host: '127.0.0.1', port: 5305, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5305/'
const fx = await server.ssrLoadModule('/src/apps/assistant/today/fixtures.ts')
const accounts = await server.ssrLoadModule('/src/apps/research/test-accounts.ts')

const ME = {
  auth_required: true,
  user: {
    id: '11111111-2222-3333-4444-555555555555',
    email: 'jo@example.test',
    username: 'jo',
    name: 'Jo Sample',
    position: null,
    role: 'staff',
    apps: ['companies'],
    features: [
      'companies.companies',
      'companies.call_logs',
      'companies.call_prep',
      'companies.meetings',
      'companies.research',
      'companies.deals',
    ],
  },
  session: null,
  platform_admin_name: 'Al Sample',
  first_sign_in: false,
}

/** The same person with the Calendar tick, who may book a meeting. */
const BOOKS = { ...ME, user: { ...ME.user, features: [...ME.user.features, 'calendar.book'] } }
/** Someone else, signing in on the same computer. */
const SAM = {
  ...ME,
  user: { ...ME.user, id: '66666666-7777-8888-9999-000000000000', username: 'sam', name: 'Sam' },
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

/** A long company name and subject, so the tiles' wrapping is checked too. */
const LONG_COMPANY = { key: '302', name: 'Northwind Logistics Australia Holdings Pty Ltd' }

/** A busy day: every tile full, with long words, a meeting done and one later today. */
function busyDay() {
  const day = fx.bentoDay()
  const [first, ...rest] = day.tasks
  return fx.bentoDay({
    tasks: [
      ...(first ? [first] : []),
      fx.task({
        id: 't4',
        subject: 'Send the updated floor plan and the furniture schedule to the facilities manager',
        kind: 'email',
        group: 'overdue',
        due: '2026-11-18',
        due_at: '2026-11-18T09:00:00+11:00',
        company: LONG_COMPANY,
      }),
      ...rest,
      fx.task({
        id: 't5',
        subject: 'Book the site visit',
        kind: 'todo',
        group: 'today',
        overdue: false,
        due: '2026-11-19',
        due_at: '2026-11-19T09:00:00+11:00',
        company: fx.VITERA,
      }),
    ],
    meetings: [
      fx.meeting({
        id: 'm0',
        title: 'Lease options walk-through',
        starts_at: '2026-11-19T08:00:00+11:00',
        ends_at: '2026-11-19T08:45:00+11:00',
        company: LONG_COMPANY,
        pre_read: 'ready',
        form: {
          id: '0f3c9a2e-1111-2222-3333-666666666666',
          status: 'sent',
          sent_at: '2026-11-18T09:00:00+11:00',
          sent_count: 2,
          sent_names: ['Sam Sample'],
        },
      }),
      ...day.meetings,
      fx.meeting({
        id: 'm3',
        title: 'Workplace strategy',
        starts_at: '2026-11-19T15:00:00+11:00',
        ends_at: '2026-11-19T16:00:00+11:00',
        company: fx.NORTHWIND,
        // Being written: the server says so only for a pre-read it has (`pre_read_state`).
        pre_read: 'drafting',
        form: {
          id: '0f3c9a2e-1111-2222-3333-777777777777',
          status: 'drafting',
          sent_at: null,
          sent_count: 0,
          sent_names: [],
        },
      }),
    ],
    deal_steps: [...(day.deal_steps ?? []), fx.amberStep()],
  })
}

/** The busy day, with a long task first in Next up: on a phone its title shows in 2 lines. */
function longTitleDay() {
  const day = busyDay()
  return {
    ...day,
    tasks: [
      fx.task({
        id: 't9',
        subject:
          'Send the updated floor plan, the furniture schedule and the revised quote to the facilities manager before the board meets',
        kind: 'call',
        group: 'overdue',
        due: '2026-11-16',
        due_at: '2026-11-16T09:00:00+11:00',
        company: LONG_COMPANY,
        context: fx.context(),
      }),
      ...day.tasks,
    ],
  }
}

/**
 * The busy day with no overdue task, and what a made-up project adds (PLAN-V35 T1-4): a late item,
 * which leads Next up, one with no due time, and one that waits on me.
 */
function itemsDay() {
  const day = busyDay()
  return {
    ...day,
    tasks: day.tasks.filter((task) => task.group !== 'overdue'),
    items: [
      fx.item({ due_at: '2026-11-18T21:30:00Z', button: 'Fix it' }),
      fx.item({
        id: 'sample:report',
        kind: 'weekly_report',
        title: 'Send the weekly report',
        line: 'For the week to Fri 13 Nov',
        link: '/sample/report',
      }),
      fx.waitingItem(),
    ],
  }
}

/** What the items' checks read off the page: Next up's item, and the waiting item's row. */
function itemsOnPage(page) {
  return page.evaluate(() => {
    const next = document.querySelector('[data-slot=next-up-item]')
    const row = document.querySelector(
      '[data-tile=waiting] [data-row="item:sample:claims_to_approve"]',
    )
    return {
      kind: next?.getAttribute('data-kind') ?? null,
      main: next?.querySelector('[data-next-up-main]')?.textContent ?? null,
      waiting: row?.textContent ?? null,
      button: row?.querySelector('a[data-slot=button]')?.getAttribute('href') ?? null,
    }
  })
}

/** The items' checks, at `at`. */
async function itemsShow(page, at) {
  const seen = await itemsOnPage(page)
  check(
    seen.kind === 'item' && (seen.main ?? '').startsWith('Fix it'),
    `${at}: the project's late item leads Next up, with its own word (${seen.main ?? 'none'})`,
  )
  check(
    (seen.waiting ?? '').includes('Claims to approve') && seen.button === '/sample/approve',
    `${at}: its waiting item is a row of Waiting on you, with its button (${seen.button ?? 'none'})`,
  )
  // The one with no due time is behind the day's own things: a row too, not off the page.
  await everyItemShows(page, at, itemsDay())
}

/**
 * The busy day, whose three first things fill Next up's tile, with the most a project can add
 * (PLAN-V35 T1-5): 5 items for Next up and 5 that wait. The tile has no room for any of them.
 */
function fullDay() {
  const todo = ['Fix the claim sent back', 'Finish the handover', 'Check the quote'].map(
    (title, index) =>
      fx.item({
        id: `sample:todo-${index.toString()}`,
        title,
        line: index === 0 ? 'Add the receipt for the taxi' : null,
        link: `/sample/todo-${index.toString()}`,
        // The second is due at 1:00 pm, in 4 hours.
        due_at: index === 1 ? '2026-11-19T13:00:00+11:00' : null,
      }),
  )
  const waits = ['Claims to approve', 'Old variations', 'Jobs with no manager'].map(
    (title, index) =>
      fx.waitingItem({
        id: `sample:wait-${index.toString()}`,
        title,
        count: index + 2,
        link: `/sample/wait-${index.toString()}`,
      }),
  )
  return {
    ...busyDay(),
    items: [
      ...todo,
      fx.item({ id: 'sample:todo-3', title: 'Add the site photos', line: null, link: '/sample/3' }),
      fx.item({ id: 'sample:todo-4', title: 'Sign the timesheet', line: null, link: '/sample/4' }),
      ...waits,
      // As Finance sends them (PLAN-V35 T3-6): the card statement is one thing whose title holds
      // its own number, and a title that says its number can come with the count too.
      fx.waitingItem({
        id: 'sample:wait-3',
        title: 'Card statement: 37 lines to code, due Mon',
        count: null,
      }),
      fx.waitingItem({ id: 'sample:wait-4', title: '3 claims to approve', count: 3 }),
    ],
  }
}

/**
 * Every item the server sent is on Today, once (PLAN-V35 T1-5): on Next up's tile, or a row of
 * Waiting on you, in the server's order, each with its one button.
 */
async function everyItemShows(page, at, day) {
  // A long list shows its first 5 rows, and the rest after one press (PLAN-V41 T1-6).
  const all = page.locator('[data-tile=waiting]').getByRole('button', { name: /^Show all \d+/ })
  if ((await all.count()) === 1) await all.click()
  const seen = await page.evaluate(() => ({
    tile: document.querySelector('[data-tile=next-up]')?.textContent ?? '',
    rows: [...document.querySelectorAll('[data-tile=waiting] [data-row^="item:"]')].map((row) => ({
      id: row.getAttribute('data-row'),
      shows: row.getBoundingClientRect().height > 0,
      buttons: row.querySelectorAll('a[data-slot=button]').length,
      says: document.getElementById(row.getAttribute('aria-labelledby') ?? '')?.textContent ?? '',
    })),
  }))
  const rowIds = seen.rows.map((row) => row.id)
  const places = day.items.map((item) => ({
    title: item.title,
    tile: seen.tile.includes(item.title),
    rows: rowIds.filter((id) => id === `item:${item.id}`).length,
  }))
  const wrong = places.filter((place) => (place.tile ? 1 : 0) + place.rows !== 1)
  check(
    wrong.length === 0,
    `${at}: each of the ${day.items.length.toString()} items is on Today once${wrong.length > 0 ? `, but not ${wrong.map((place) => place.title).join(', ')}` : ''}`,
  )
  const sent = day.items.map((item) => `item:${item.id}`).filter((id) => rowIds.includes(id))
  check(
    rowIds.join() === sent.join(),
    `${at}: Waiting on you's ${rowIds.length.toString()} item rows are in the server's order`,
  )
  check(
    seen.rows.every((row) => row.shows && row.buttons === 1),
    `${at}: each item row shows, with its one button`,
  )
  // A row says its number once (PLAN-V35 T3-6): the count leads a title with no number, and a
  // title that says its own number stands alone.
  const twice = seen.rows.filter((row) => /^([\d,]+)\s+\1(\s|$)/.test(row.says))
  // The full day's rows, where they are on the page: a count first, and the two as Finance sends.
  const said = {
    'item:sample:wait-0': '2 Claims to approve',
    'item:sample:wait-3': 'Card statement: 37 lines to code, due Mon',
    'item:sample:wait-4': '3 claims to approve',
  }
  const full = day.items.some((item) => item.id === 'sample:wait-4')
  const other = seen.rows.filter((row) => full && row.id in said && said[row.id] !== row.says)
  check(
    twice.length === 0 && other.length === 0,
    `${at}: each item row says its number once${twice.length + other.length > 0 ? `, but not "${[...twice, ...other].map((row) => row.says).join('", "')}"` : ''}`,
  )
}

/** The busy day with this morning's first calls (PLAN-V35 T5-3): two by AI, one by our rules. */
function firstCallsDay() {
  return { ...busyDay(), first_calls: fx.firstCalls() }
}

/** The same, picked and written by our own rules: the server's note, and no first line. */
function codeCallsDay() {
  return {
    ...busyDay(),
    first_calls: fx.firstCalls({
      ai_written: false,
      note: 'AI is off, so these were picked by our own rules.',
      picks: [
        fx.codeFirstCall({ company: LONG_COMPANY }),
        fx.codeFirstCall({ company: fx.SAMPLE, kinds: ['late_task'] }),
      ],
    }),
  }
}

/** What the First calls tile says, read off the page. */
function firstCallsOnPage(page) {
  return page.evaluate(() => {
    const tile = document.querySelector('[data-tile=first-calls]')
    const rows = [...(tile?.querySelectorAll('article[data-row^="first-call:"]') ?? [])]
    return {
      title: tile?.querySelector('h2, h3')?.textContent ?? null,
      note: tile?.querySelector('[data-slot=first-calls-note]')?.textContent ?? null,
      words: tile?.textContent ?? '',
      rows: rows.map((row) => ({
        id: row.getAttribute('data-row'),
        words: row.textContent ?? '',
        quote: row.querySelector('blockquote')?.textContent ?? null,
        serif: row.querySelector('blockquote')
          ? getComputedStyle(row.querySelector('blockquote')).fontFamily
          : null,
        prep: row.querySelector('a[data-slot=button]')?.getAttribute('href') ?? null,
        main: row.querySelector('a[data-slot=button]')?.textContent ?? null,
        log: [...row.querySelectorAll('button')].some((one) =>
          (one.textContent ?? '').startsWith('Log a call'),
        ),
      })),
    }
  })
}

/** The first calls' words and marks, at `at`, on the day with AI's lines. */
async function firstCallsShow(page, at) {
  const seen = await firstCallsOnPage(page)
  check(
    seen.rows.map((row) => row.id).join() === 'first-call:201,first-call:202,first-call:301',
    `${at}: the three first calls, the best first (${seen.rows.map((row) => row.id).join(', ')})`,
  )
  const [sample, , northwind] = seen.rows
  check(
    sample !== undefined &&
      sample.words.includes('Sample Logistics Pty Ltd') &&
      sample.words.includes('The fit-out quote has waited since 2 Nov') &&
      sample.words.includes("Today's first line") &&
      (sample.quote ?? '').includes('I said I would come back on the fit-out quote'),
    `${at}: a call says its company, why now and today's first line`,
  )
  check(
    sample !== undefined &&
      sample.words.includes('Written by AI') &&
      northwind !== undefined &&
      !northwind.words.includes('Written by AI') &&
      northwind.quote === null &&
      seen.words.includes('Written by AI. Check it before you use it.'),
    `${at}: AI's words are marked, and a call picked by our own rules has no mark and no line`,
  )
  check(
    seen.rows.every(
      (row) =>
        row.prep === `/companies/${(row.id ?? '').replace('first-call:', '')}?prep=1` &&
        (row.main ?? '').startsWith('Prep a call') &&
        row.log,
    ),
    `${at}: each call has Log a call, and Prep a call opens its call prep (${seen.rows.map((row) => row.prep ?? 'none').join(', ')})`,
  )
  check(
    seen.note === null && seen.words.includes('Picked today at 6:50 am.'),
    `${at}: no note with AI's lines, and when they were picked`,
  )
}

/** A laptop with first calls, at this size. */
async function firstCallsLaptopAt(browser, size) {
  const sized = `${size.width.toString()}x${size.height.toString()}`
  const at = `at ${sized}, first calls`
  const page = await browser.newPage({ ...MELBOURNE, viewport: size })
  await page.route('**/api/v1/**', answerWith(firstCallsDay()))
  await open(page)
  const order = [...LAPTOP_ORDER.slice(0, -1), 'first-calls', 'worth']
  check(
    JSON.stringify(await tiles(page)) === JSON.stringify(order),
    `${at}: the tiles, in order (${(await tiles(page)).join(', ')})`,
  )
  const placed = await boxes(page)
  const calls = placed['first-calls']
  const week = placed['my-week']
  const worth = placed.worth
  const next = placed['next-up']
  const tasks = placed.tasks
  check(
    calls !== undefined &&
      week !== undefined &&
      next !== undefined &&
      tasks !== undefined &&
      week.y + week.height <= next.y &&
      Math.abs(week.width - calls.width) < 1 &&
      Math.abs(calls.x - next.x) < 1 &&
      calls.y >= tasks.y + tasks.height,
    `${at}: My week's strip is first, and First calls takes the whole row under the small tiles`,
  )
  check(
    calls !== undefined &&
      worth !== undefined &&
      next !== undefined &&
      worth.y >= calls.y + calls.height &&
      Math.abs(worth.x - next.x) < 1 &&
      Math.abs(worth.width - calls.width) < 1 &&
      Object.values(placed).every((one) => one.y <= worth.y),
    `${at}: Worth a call takes the whole next row, and is still last`,
  )
  await firstCallsShow(page, at)
  await nextUpShows(page, at)
  report(at, await measure(page, '#page', false), false)
  await shot(page, `today-${sized}-first-calls`)

  // J walks down to the first call; Enter opens that company's call prep.
  let reached = false
  for (let press = 0; press < 30 && !reached; press += 1) {
    await page.keyboard.press('j')
    reached = await page.evaluate(
      () => document.activeElement?.getAttribute('data-row') === 'first-call:201',
    )
  }
  check(reached, `${at}: J reaches the first call`)
  await page.keyboard.press('Enter')
  await page.waitForURL(/\/companies\/201\?prep=1$/, { timeout: 10_000 }).catch(() => null)
  check(
    new URL(page.url()).pathname + new URL(page.url()).search === '/companies/201?prep=1',
    `${at}: Enter on a call opens its call prep (${new URL(page.url()).pathname}${new URL(page.url()).search})`,
  )
  await page.close()
}

/** Picked by our own rules: the server's note, no AI mark and no first line. */
async function codeCallsShow(page, at) {
  const seen = await firstCallsOnPage(page)
  check(
    seen.note === 'AI is off, so these were picked by our own rules.',
    `${at}: the server's note shows (${seen.note ?? 'none'})`,
  )
  check(
    seen.rows.length === 2 &&
      !seen.words.includes('Written by AI') &&
      seen.rows.every((row) => row.quote === null),
    `${at}: no AI mark and no first line on calls our own rules picked`,
  )
}

// --- Call prep, for "Prep a call" on a first call (PLAN-V35 T5-3) ----------------------------------

/** Sample Logistics as its company page and call prep read it: our HubSpot copy, made up. */
const PREP_PERSON = { id: '901', name: 'Jo Sample', title: 'Head of Operations' }
const PREP_CALL = {
  id: '951',
  called_at: '2026-11-02T01:00:00Z',
  person: 'Jo Sample',
  owner: 'Pat Sample',
  minutes: 7,
  outcome: 'Connected',
  note: 'Wants the fit-out quote before the board meets.',
  hubspot_url: null,
}

function prepCompany() {
  return {
    key: '201',
    source: 'hubspot',
    name: 'Sample Logistics Pty Ltd',
    domain: null,
    website: null,
    city: 'Perth',
    state: 'WA',
    industry: 'Logistics',
    staff: 300,
    linkedin_staff: null,
    description: null,
    owner: 'Pat Sample',
    lifecycle_stage: 'Opportunity',
    last_talk: '2026-11-02',
    last_talk_note: null,
    next_lease_end: '2027-03-31',
    deal: 'open',
    hubspot_url: null,
    offices: [],
    deals: [],
    notes: [],
    people: [{ ...PREP_PERSON, phone: null, last_activity: '2026-11-02' }],
    calls: [PREP_CALL],
    people_status: 'ready',
    lead: null,
    relationship: null,
  }
}

function prepFacts(person) {
  return {
    company_key: '201',
    company_name: 'Sample Logistics Pty Ltd',
    city: 'Perth',
    industry: 'Logistics',
    staff: 300,
    owner: 'Pat Sample',
    deal: 'open',
    next_lease_end: '2027-03-31',
    last_talk: '2026-11-02',
    hubspot_url: null,
    person: person ? PREP_PERSON : null,
    phone: '(08) 9000 0000',
    last_call: PREP_CALL,
    facts: [],
    people: [{ ...PREP_PERSON, phone: null, last_activity: '2026-11-02' }],
    people_status: 'ready',
    prep_enabled: true,
    names_ok: true,
    prep_cap_usd: '0.25',
  }
}

/** Call prep's answer for Sample Logistics, one of today's first calls: its line rides along. */
function prepAnswer() {
  const line = (text) => ({ text, sources: ['F1'] })
  return {
    id: 'aaaaaaaa-1111-2222-3333-444444444444',
    company_key: '201',
    company_name: 'Sample Logistics Pty Ltd',
    person: PREP_PERSON,
    kind: 'person',
    trigger: 'person',
    status: 'ready',
    stage: 3,
    error: null,
    script: {
      still_there: 'yes',
      still_there_note: line('Jo Sample is still Head of Operations.'),
      news: [],
      opener: [line('Hi Jo, we spoke on 2 Nov about the fit-out quote.')],
      why_now: [line('The Perth lease ends in March 2027.')],
      questions: [{ ...line('Are you planning to renew or move?'), follow_ups: [] }],
      if_they_say: [],
      goal: line('Book a site visit in Perth.'),
      dropped: 0,
    },
    sources: [{ id: 'F1', kind: 'hubspot', label: 'HubSpot: Perth office', url: null, date: null }],
    web_checked: true,
    reused: false,
    made_by: 'Jo Sample',
    created_at: '2026-11-18T22:00:00Z',
    finished_at: '2026-11-18T22:00:09Z',
    first_call: {
      first_line: fx.firstCall().first_line,
      why_now: fx.firstCall().why_now,
      ai_written: true,
    },
  }
}

/** "Prep a call" on the first of today's first calls: call prep opens with Today's first line. */
async function prepOpensAt(browser, size, mobile) {
  const sized = `${size.width.toString()}x${size.height.toString()}`
  const at = `${mobile ? 'on a phone' : `at ${sized}`}, Prep a call on a first call`
  const page = await browser.newPage({
    ...MELBOURNE,
    viewport: size,
    isMobile: mobile,
    hasTouch: mobile,
  })
  await page.route('**/api/v1/**', answerWith(firstCallsDay()))
  await open(page)
  await page.locator('[data-row="first-call:201"] a[data-slot=button]').click()
  const part = page.locator('[data-slot=todays-first-line]')
  const came = await part
    .waitFor({ timeout: 30_000 })
    .then(() => true)
    .catch(() => false)
  check(
    came && new URL(page.url()).pathname === '/companies/201',
    `${at}: one click opens the company's call prep with Today's first line (${new URL(page.url()).pathname}${new URL(page.url()).search})`,
  )
  if (came) {
    await page.waitForTimeout(500)
    const seen = await part.evaluate((section) => {
      const rect = section.getBoundingClientRect()
      const scroller = section.closest('.overflow-y-auto')
      const before = scroller?.querySelector('[aria-label="Quick look"], section')
      return {
        title: section.querySelector('h3')?.textContent ?? null,
        quote: section.querySelector('blockquote')?.textContent ?? null,
        words: section.textContent ?? '',
        shows: rect.height > 0 && rect.right <= window.innerWidth + 1 && rect.left >= -1,
        afterLook: before
          ? Boolean(before.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING)
          : false,
      }
    })
    check(
      seen.title === "Today's first line" &&
        (seen.quote ?? '').includes('I said I would come back on the fit-out quote') &&
        seen.words.includes('Why today: The fit-out quote has waited since 2 Nov') &&
        seen.words.includes('Written by AI. Check it before you use it.'),
      `${at}: it says the line, why today, and that AI wrote it (${seen.title ?? 'none'})`,
    )
    check(seen.shows && seen.afterLook, `${at}: it shows, under the quick look`)
    await shot(page, `prep-first-line-${sized}`, false)
  }
  await page.close()
}

// --- A tile is as tall as what it holds (PLAN-V41 T1-4) ------------------------------------------

/** One short meeting, at this hour. */
function meetingAt(id, hour, day = 'today') {
  const on = day === 'today' ? '2026-11-19' : '2026-11-20'
  return fx.meeting({
    id,
    day,
    company: fx.NORTHWIND,
    starts_at: `${on}T${hour}:00:00+11:00`,
    ends_at: `${on}T${hour}:45:00+11:00`,
  })
}

/** The busy day's work with these meetings. The next one after today is Northwind's, 1 December. */
function dayWith(meetings) {
  return { ...busyDay(), meetings, next_meeting: fx.nextMeeting() }
}

/** No meeting today and two tomorrow, folded under the line. */
function tomorrowDay() {
  return {
    ...dayWith([meetingAt('m2', '10', 'tomorrow'), meetingAt('m3', '14', 'tomorrow')]),
    next_meeting: fx.nextMeeting({ starts_at: '2026-11-20T10:00:00+11:00' }),
  }
}

/** Nothing at all: no task, no meeting, nothing waiting, and no company worth a call. */
function emptyDay() {
  return fx.today({
    parts: ['tasks', 'meetings', 'pre_reads', 'calls', 'deals'],
    tasks: [],
    meetings: [],
    pre_reads: [],
    calls: { to_confirm: 0, needs_look: 0 },
    deals: [],
    my_week: fx.week(),
    next_meeting: { state: 'none', meeting: null },
  })
}

const NO_PICKS = { ...accounts.picksPage(), items: [], total: 0 }

/**
 * The made-up days: a name, its name in the shots, and what it holds. `line`: what Your day says
 * with no meetings. `quiet`: nothing in Next up and no company worth a call.
 */
const DAYS = [
  { name: 'a busy day', shot: 'busy', day: busyDay },
  { name: 'one meeting', shot: 'one-meeting', day: () => fx.bentoDay() },
  {
    name: 'one meeting and none tomorrow',
    shot: 'one-short',
    day: () => dayWith([meetingAt('m1', '10')]),
  },
  {
    name: 'five meetings',
    shot: 'five-meetings',
    day: () =>
      dayWith([
        ...['09', '10', '11', '14', '16'].map((hour) => meetingAt(`m${hour}`, hour)),
        meetingAt('t10', '10', 'tomorrow'),
      ]),
  },
  {
    name: 'no meetings',
    shot: 'no-meetings',
    day: () => dayWith([]),
    line: 'No meetings today. Next: Tue 1 Dec, 10:00 am, Northwind Pty Ltd.',
  },
  {
    name: 'no meetings and many things waiting',
    shot: 'many-waiting',
    day: () => ({ ...fullDay(), ...dayWith([]), items: fullDay().items }),
    line: 'No meetings today. Next: Tue 1 Dec, 10:00 am, Northwind Pty Ltd.',
    many: true,
  },
  {
    name: 'nothing at all',
    shot: 'nothing',
    day: emptyDay,
    line: 'No meetings today, and none in the next 2 weeks.',
    quiet: true,
  },
]

/**
 * Each tile's height, and its biggest piece of blank space: between two things it shows, or under
 * the last one. What shows is its words, icons and buttons, and the lines drawn across it.
 */
function tileFits(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-slot=today-tile]')].map((tile) => {
      const box = tile.getBoundingClientRect()
      const drawn = []
      const walker = document.createTreeWalker(tile, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const words = node.nodeType === Node.TEXT_NODE
        const element = words ? node.parentElement : node
        if (!element || element.closest('.sr-only, [inert]')) continue
        if (words) {
          if (!node.textContent?.trim()) continue
          const range = document.createRange()
          range.selectNodeContents(node)
          drawn.push(...range.getClientRects())
        } else if (element.matches('svg, button, a[data-slot=button]')) {
          drawn.push(element.getBoundingClientRect())
        }
      }
      let end = box.top
      let above = 0
      for (const rect of drawn.filter((one) => one.height > 0).sort((a, b) => a.top - b.top)) {
        above = Math.max(above, rect.top - end)
        end = Math.max(end, rect.bottom)
      }
      return {
        name: tile.getAttribute('data-tile'),
        height: Math.round(box.height),
        width: Math.round(box.width),
        foot: Math.round(box.bottom - end),
        blank: Math.round(Math.max(above, box.bottom - end)),
      }
    }),
  )
}

/** The made-up days at this size: no tall empty tile, and Your day one line with no meetings. */
async function fitsAt(browser, size, mobile = false) {
  const sized = `${size.width.toString()}x${size.height.toString()}`
  const phone = size.width < 640
  for (const { name, shot: shotName, day, line = null, quiet = false, many = false } of DAYS) {
    const at = `at ${sized}, ${name}`
    const page = await browser.newPage({
      ...MELBOURNE,
      viewport: size,
      isMobile: mobile,
      hasTouch: mobile,
    })
    await page.route(
      '**/api/v1/**',
      answerWith(day(), { me: BOOKS, ...(quiet ? { picks: NO_PICKS } : {}) }),
    )
    await open(page, { quiet })
    const fits = await tileFits(page)
    const said = fits
      .map(
        (one) => `${one.name ?? '?'} ${one.height.toString()}px, blank ${one.blank.toString()}px`,
      )
      .join('; ')
    check(
      fits.length > 0 && fits.every((one) => one.blank <= MAX_BLANK),
      `${at}: no tile has more than ${MAX_BLANK.toString()}px of blank space (${said})`,
    )
    if (phone) {
      const order = PHONE_ORDER.filter((tile) => !quiet || tile !== 'worth')
      check(
        JSON.stringify(fits.map((one) => one.name)) === JSON.stringify(order),
        `${at}: the tiles keep their order (${fits.map((one) => one.name ?? '?').join(', ')})`,
      )
    }
    if (line !== null) await lineShows(page, at, fits, line, phone)
    report(at, await measure(page, '#page', mobile), mobile)
    await shot(page, `fits-${sized}-${shotName}`)
    if (many) {
      await manyWaiting(page, at, phone)
      await shot(page, `fits-${sized}-${shotName}-open`)
    }
    await page.close()
  }
}

/** Your day with no meetings: what it says, "Book a meeting", and one line across a wide page. */
async function lineShows(page, at, fits, words, phone) {
  const yourDay = page.locator('[data-tile=your-day]')
  const said = (await yourDay.locator('p').first().innerText()).trim()
  check(said === words, `${at}: Your day says "${words}" (${said})`)
  const book = yourDay.getByRole('link', { name: 'Book a meeting' })
  const to = (await book.count()) === 1 ? await book.getAttribute('href') : null
  check(
    to === '/calendar?book=1',
    `${at}: "Book a meeting" opens Calendar's card (${to ?? 'none'})`,
  )
  if (phone) return
  const day = fits.find((one) => one.name === 'your-day')
  const next = fits.find((one) => one.name === 'next-up')
  check(
    day !== undefined && day.height <= MAX_LINE,
    `${at}: Your day is one line, at most ${MAX_LINE.toString()}px tall (${day ? `${day.height.toString()}px` : 'none'})`,
  )
  check(
    day !== undefined && next !== undefined && day.width === next.width,
    `${at}: Your day runs across the page, and Next up takes the width (${day ? `${day.width.toString()}px` : 'none'} and ${next ? `${next.width.toString()}px` : 'none'})`,
  )
}

/**
 * Many things waiting (PLAN-V41 T1-6): the first 5 show, then "Show all 14". On a laptop that
 * keeps Waiting on you about as tall as Tasks beside it. On a phone each of the two takes the
 * whole width, in the same order, so neither has an empty column under it. "Show all" puts the
 * focus on the first new row, and "Show less" folds them again.
 */
async function manyWaiting(page, at, phone) {
  const seen = () =>
    page.evaluate(() => {
      const box = (name) => {
        const rect = document.querySelector(`[data-tile=${name}]`)?.getBoundingClientRect()
        return rect ? { top: rect.top, bottom: rect.bottom, width: rect.width } : null
      }
      const rows = [...document.querySelectorAll('[data-tile=waiting] [data-row]')]
      return {
        tasks: box('tasks'),
        waiting: box('waiting'),
        week: box('my-week'),
        rows: rows.length,
        // The first new row has the focus once all of them show.
        onNew: rows[5] !== undefined && document.activeElement === rows[5],
      }
    })
  const button = page.locator('[data-tile=waiting]').getByRole('button', { name: /^Show / })
  const shut = await seen()
  const said = (await button.count()) === 1 ? (await button.innerText()).trim() : 'no button'
  check(
    shut.rows === 5 && /^Show all \d+ things waiting on you$/.test(said.replace(/\s+/g, ' ')),
    `${at}: Waiting on you shows its first 5 rows, then "Show all" with how many (${shut.rows.toString()} rows, "${said.replace(/\s+/g, ' ')}")`,
  )
  const { tasks, waiting, week } = shut
  if (!tasks || !waiting || !week) {
    check(false, `${at}: My week, Tasks and Waiting on you are on the page`)
    return
  }
  const beside = Math.abs(tasks.top - waiting.top) < 1
  const gap = Math.round(Math.abs(tasks.bottom - waiting.bottom))
  if (phone) {
    check(
      !beside &&
        tasks.bottom < waiting.top &&
        tasks.width === week.width &&
        waiting.width === week.width,
      `${at}: Tasks, then Waiting on you, each take the whole width (${Math.round(tasks.width).toString()}px and ${Math.round(waiting.width).toString()}px of ${Math.round(week.width).toString()}px)`,
    )
  } else {
    check(
      beside && gap <= MAX_BESIDE,
      `${at}: the gap under the shorter of Tasks and Waiting on you is at most ${MAX_BESIDE.toString()}px (${gap.toString()}px)`,
    )
  }
  await button.click()
  const open = await seen()
  const less = (await button.innerText()).trim()
  check(
    open.rows > 6 && open.onNew && less === 'Show less',
    `${at}: "Show all" shows the rest, with the focus on the first of them (${open.rows.toString()} rows, "${less}")`,
  )
  report(`${at}, all of Waiting on you`, await measure(page, '#page', phone), phone)
  await button.click()
  const again = await seen()
  check(again.rows === 5, `${at}: "Show less" folds them again (${again.rows.toString()} rows)`)
  await button.click()
}

/** With no meeting today, tomorrow's are one click away, under the line. */
async function tomorrowOpens(browser, size, mobile) {
  const sized = `${size.width.toString()}x${size.height.toString()}`
  const at = `at ${sized}, no meetings today and two tomorrow`
  const page = await browser.newPage({
    ...MELBOURNE,
    viewport: size,
    isMobile: mobile,
    hasTouch: mobile,
  })
  await page.route('**/api/v1/**', answerWith(tomorrowDay(), { me: BOOKS }))
  await open(page)
  const yourDay = page.locator('[data-tile=your-day]')
  const shut = await yourDay.boundingBox()
  const before = await yourDay.locator('article').count()
  await yourDay.getByRole('button', { name: 'Tomorrow: 2 meetings' }).click()
  await page.waitForTimeout(400)
  const after = await yourDay.locator('article').count()
  check(
    before === 0 && after === 2,
    `${at}: "Tomorrow: 2 meetings" opens them under the line (${before.toString()}, then ${after.toString()})`,
  )
  if (!mobile) {
    check(
      shut !== null && shut.height <= MAX_LINE,
      `${at}: shut, Your day is still one line (${shut ? Math.round(shut.height).toString() : 'none'}px)`,
    )
  }
  report(at, await measure(page, '#page', mobile), mobile)
  await yourDay.scrollIntoViewIfNeeded()
  await shot(page, `fits-${sized}-tomorrow-open`, false)
  await page.close()
}

// --- The page doesn't jump as it loads (PLAN-V41 T1-4) -------------------------------------------

/** Where each tile (or its loading shape) and each of the header's buttons is, on the page. */
function spots(page, slot) {
  return page.evaluate((slot) => {
    const at = (element) => {
      const rect = element.getBoundingClientRect()
      return [rect.x, rect.y + window.scrollY, rect.width, rect.height]
    }
    return Object.fromEntries([
      // Every button has its look in `data-variant` (Sync's slot is its tooltip's).
      ...[...document.querySelectorAll('[data-slot=page-header] [data-variant]')].map(
        (button, index) => [`button ${(index + 1).toString()}`, at(button)],
      ),
      ...[...document.querySelectorAll(`[data-slot=${slot}]`)].map((tile) => [
        tile.getAttribute('data-tile') ?? '?',
        at(tile),
      ]),
    ])
  }, slot)
}

/**
 * One visit in this browser, with Today's answer held back: where everything is while it loads,
 * then once the tiles are there.
 */
async function visit(context, me, day) {
  const page = await context.newPage()
  let release = () => undefined
  const held = new Promise((done) => {
    release = done
  })
  const answer = answerWith(day, { me })
  await page.route('**/api/v1/**', async (route) => {
    if (new URL(route.request().url()).pathname.endsWith('/assistant/today')) await held
    return answer(route)
  })
  await page.clock.setFixedTime(NOW)
  await page.goto(`${base}assistant`)
  await page.locator('#splash').waitFor({ state: 'detached', timeout: 15_000 })
  await page.locator('[data-slot=today-pending]').first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(500)
  const loading = await spots(page, 'today-pending')
  return {
    page,
    loading,
    async answered() {
      release()
      await page.locator('[data-slot=today-tiles]').waitFor({ timeout: 30_000 })
      await page.waitForTimeout(500)
      return spots(page, 'today-tile')
    },
  }
}

/**
 * On a second visit nothing moves as Today answers, and another person gets the usual shape.
 * `act`: what the person does on the first visit, before they leave.
 */
async function arrivesStill(browser, size, mobile, name, day, act = async () => undefined) {
  const sized = `${size.width.toString()}x${size.height.toString()}`
  const at = `at ${sized}, ${name}, loading`
  const context = await browser.newContext({
    ...MELBOURNE,
    viewport: size,
    isMobile: mobile,
    hasTouch: mobile,
  })
  const first = await visit(context, BOOKS, day)
  await first.answered()
  await act(first.page)
  await first.page.close()

  const second = await visit(context, BOOKS, day)
  await shot(second.page, `loading-${sized}-${name.replace(/[^a-z0-9]+/gi, '-')}`, false)
  const there = await second.answered()
  const moved = Object.entries(there).flatMap(([what, spot]) => {
    const was = second.loading[what]
    if (!was) return [`${what} wasn't there`]
    const by = Math.max(...spot.map((value, index) => Math.abs(value - was[index])))
    return by > 1 ? [`${what} by ${Math.round(by).toString()}px`] : []
  })
  check(
    Object.keys(there).length > 5 && moved.length === 0,
    `${at}: a second visit's tiles and buttons are where their loading shapes were (${moved.join('; ') || `${Object.keys(there).length.toString()} checked`})`,
  )
  await second.page.close()

  const other = await visit(context, SAM, day)
  const names = Object.keys(other.loading).filter((what) => !/^(button |tools)/.test(what))
  check(
    names.length === 5 && other.loading['next-up']?.[3] !== there['next-up']?.[3],
    `${at}: another person on the same computer gets the usual shape (${names.join(', ')})`,
  )
  // Its answer too, so the held request doesn't go on to the dev server as the page closes.
  await other.answered()
  await other.page.close()
  await context.close()
}

/** A day whose "Then:" holds a task: for the phone's sheet. */
function taskDay() {
  return fx.bentoDay({ meetings: [], deal_steps: [] })
}

/** The task's panel, as `GET /assistant/tasks/{id}` sends it: Today's task, mine to change. */
function panelOf(task) {
  return {
    task: { ...task, owner: { id: '1', name: 'Jo Sample' }, can_change: true },
    note: null,
    contact: null,
    deal: null,
  }
}

function answerWith(day, { me = ME, picks = accounts.picksPage() } = {}) {
  return async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    if (path === '/auth/me') return json(me)
    if (path === '/companies/call-notes/options') return json(OPTIONS)
    if (path === '/companies/assistant/today') return json(day)
    if (path === '/companies/accounts/picks') return json(picks)
    // Call prep, for "Prep a call" on a first call: Sample Logistics, from made-up facts.
    if (path === '/companies/201') return json(prepCompany())
    if (path === '/companies/201/facts') {
      return json(prepFacts(url.searchParams.has('contact_id')))
    }
    if (path === '/companies/preps/today') return json([])
    if (path === '/companies/preps' && route.request().method() === 'POST') {
      return json(prepAnswer(), 202)
    }
    if (path.startsWith('/companies/preps/')) return json(prepAnswer())
    const one = /^\/companies\/assistant\/tasks\/([^/]+)$/.exec(path)
    if (one) {
      const task = day.tasks.find((item) => item.id === one[1])
      if (task) return json(panelOf(task))
    }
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

/** Today, once its tiles are there. `quiet`: a day with nothing in Next up or Worth a call. */
async function open(page, { quiet = false } = {}) {
  // The tests' day and time, so Next up, the now line and the due lines read as the tests have them.
  await page.clock.setFixedTime(NOW)
  await page.goto(`${base}assistant`)
  // The splash plays as the website opens (`src/pwa/splash/`), then lifts away: the checks and
  // the shots see the page, not the splash.
  await page.locator('#splash').waitFor({ state: 'detached', timeout: 15_000 })
  await page.locator('[data-slot=today-tiles] [data-tile=next-up]').waitFor({ timeout: 30_000 })
  if (!quiet) {
    await page.locator('[data-tile=worth] article').first().waitFor({ timeout: 30_000 })
    // Log a call comes with the call notes' switches; then the tiles fade in.
    await page.locator('[data-next-up-main]').waitFor({ timeout: 30_000 })
  }
  await page.waitForTimeout(500)
}

/** The tiles on screen, in the page's order. */
function tiles(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-slot=today-tile]')].map((tile) =>
      tile.getAttribute('data-tile'),
    ),
  )
}

/** Where each tile is on screen, by its name. */
function boxes(page) {
  return page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('[data-slot=today-tile]')].map((tile) => {
        const rect = tile.getBoundingClientRect()
        return [
          tile.getAttribute('data-tile'),
          { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right },
        ]
      }),
    ),
  )
}

/**
 * What scrolls sideways or is cut off, inside `root`, and every control under 44px each way
 * (counted only where `taps` is asked for: a phone).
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
        // A badge cuts its words on purpose, with all of them on hover and for a screen reader.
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

/** Next up and its main button show without a scroll, above the phone's Speak bar. */
async function nextUpShows(page, at) {
  const seen = await page.evaluate(() => {
    const rect = (element) => (element ? element.getBoundingClientRect() : null)
    const bar = document.querySelector('[data-slot=speak-bar]')
    const main = rect(document.querySelector('[data-next-up-main]'))
    return {
      tile: rect(document.querySelector('[data-tile=next-up]')),
      main: main ? { top: main.top, bottom: main.bottom } : null,
      end: bar && !bar.hidden ? bar.getBoundingClientRect().top : window.innerHeight,
      scrolled: window.scrollY,
    }
  })
  check(
    seen.scrolled === 0 &&
      seen.tile !== null &&
      seen.tile.top >= 0 &&
      seen.main !== null &&
      seen.main.bottom <= seen.end,
    `${at}: Next up and its main button show without a scroll (the button ends at ${seen.main ? Math.round(seen.main.bottom).toString() : 'none'}px, the room at ${Math.round(seen.end).toString()}px)`,
  )
}

/**
 * A phone's My week (Al-khair's second ask of 20 Dec 2026): a tile under Next up and its buttons,
 * the whole width of the number tiles, its title on top of its numbers, and Tasks and Waiting on
 * you under it.
 */
async function weekTileShows(page, at) {
  const seen = await page.evaluate(() => {
    const rect = (element) => (element ? element.getBoundingClientRect() : null)
    const week = document.querySelector('[data-tile=my-week]')
    return {
      week: rect(week),
      title: rect(week?.querySelector('h2') ?? null),
      first: rect(week?.querySelector('[data-week-line]') ?? null),
      tools: rect(document.querySelector('[data-slot=today-tools]')),
      next: rect(document.querySelector('[data-tile=next-up]')),
      tasks: rect(document.querySelector('[data-tile=tasks]')),
      waiting: rect(document.querySelector('[data-tile=waiting]')),
    }
  })
  const { week, title, first, tools, next, tasks, waiting } = seen
  check(
    week !== null &&
      next !== null &&
      tools !== null &&
      week.top > next.bottom &&
      week.top > tools.bottom &&
      tasks !== null &&
      waiting !== null &&
      tasks.top > week.bottom &&
      Math.abs(week.left - tasks.left) < 1 &&
      Math.abs(week.right - waiting.right) < 1,
    `${at}: My week sits under Next up and its buttons, the whole width of Tasks and Waiting on you, above them`,
  )
  check(
    title !== null && first !== null && title.bottom <= first.top,
    `${at}: My week's title is on top of its numbers`,
  )
}

/** Next up's title, in lines: at most 2 on a phone. */
function titleLines(page) {
  return page.evaluate(() => {
    const title = document.querySelector('[data-slot=next-up-title]')
    if (!title) return null
    const line = Number.parseFloat(getComputedStyle(title).lineHeight)
    return Math.round(title.getBoundingClientRect().height / line)
  })
}

/**
 * Saves the page: all of it, or only the window while a panel or a sheet is open (a whole-page
 * shot stretches the window, and a panel fixed to it with it). For a whole page the window is made
 * as tall as the page: Playwright's own `fullPage` makes it 1px tall for a moment, so the page
 * scrolls and its tasks are drawn while they slide back.
 */
async function shot(page, name, whole = true) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  const path = join(SHOTS, `${name}.png`)
  const size = page.viewportSize()
  if (!whole || size === null) {
    await page.screenshot({ path })
    return
  }
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  await page.setViewportSize({ width: size.width, height: Math.max(height, size.height) })
  await page.waitForTimeout(400)
  await page.screenshot({ path })
  await page.setViewportSize(size)
  await page.waitForTimeout(400)
}

/** A laptop's checks, at this size. */
async function laptopAt(browser, size) {
  const at = `at ${size.width.toString()}x${size.height.toString()}`
  const page = await browser.newPage({ ...MELBOURNE, viewport: size })
  await page.route('**/api/v1/**', answerWith(busyDay()))
  await open(page)
  check(
    JSON.stringify(await tiles(page)) === JSON.stringify(LAPTOP_ORDER),
    `${at}: the tiles, in order (${(await tiles(page)).join(', ')})`,
  )
  const placed = await boxes(page)
  const next = placed['next-up']
  const day = placed['your-day']
  const worth = placed.worth
  check(
    next !== undefined && day !== undefined && day.x > next.right && Math.abs(day.y - next.y) < 1,
    `${at}: Your day sits beside Next up`,
  )
  check(
    next !== undefined && day !== undefined && day.width < next.width,
    `${at}: Next up is the wide one`,
  )
  check(
    worth !== undefined &&
      Object.values(placed).every((one) => one.y <= worth.y) &&
      next !== undefined &&
      worth.width >= next.width - 1,
    `${at}: Worth a call this month is wide and last`,
  )
  await nextUpShows(page, at)
  // The 3 pm meeting's pre-read is being written: its row opens it, and never offers a new one.
  const later = page.locator('[data-tile=your-day] [data-row="meeting:m3"]')
  const opens = await later.getByRole('link', { name: /^Open the pre-read/ }).count()
  const drafts = await later.getByRole('button', { name: /^Draft the pre-read/ }).count()
  check(
    opens === 1 && drafts === 0,
    `${at}: a pre-read being written opens from its meeting's row (Open ${opens.toString()}, Draft ${drafts.toString()})`,
  )
  report(`${at}, the tiles`, await measure(page, '#page', false), false)
  await shot(page, `today-${size.width.toString()}x${size.height.toString()}`)

  // A task opens Part 3's panel, with the tiles still beside it.
  await page
    .locator('[data-tile=tasks]')
    .getByRole('button', { name: /^Email: Send the updated/ })
    .click()
  const panel = page.locator('[data-slot=task-panel]')
  await panel.waitFor()
  await page.waitForTimeout(500)
  const box = await panel.boundingBox()
  check(
    box !== null &&
      Math.abs(box.width - PANEL_WIDTH) < 1 &&
      Math.abs(box.x + box.width - size.width) < 1,
    `${at}: a task's panel is ${PANEL_WIDTH.toString()}px wide, at the right (${box ? `${Math.round(box.width).toString()}px at ${Math.round(box.x).toString()}` : 'none'})`,
  )
  const nextBox = await page.locator('[data-tile=next-up]').boundingBox()
  check(
    nextBox !== null && box !== null && nextBox.x + 100 < box.x,
    `${at}: the tiles still show beside the panel`,
  )
  report(`${at}, the panel`, await measure(page, '[data-slot=task-panel]', false), false)
  await shot(page, `today-${size.width.toString()}x${size.height.toString()}-panel`, false)
  await page.close()
}

/** A phone's first screen, at this size: Next up's main button above Speak, and its title. */
async function phoneAt(browser, size, day, name, more = null) {
  const sized = `${size.width.toString()}x${size.height.toString()}`
  const at = `on a phone at ${sized}, ${name}`
  const page = await browser.newPage({
    ...MELBOURNE,
    viewport: size,
    isMobile: true,
    hasTouch: true,
  })
  await page.route('**/api/v1/**', answerWith(day))
  await open(page)
  await nextUpShows(page, at)
  await weekTileShows(page, at)
  if (more) await more(page, at)
  const lines = await titleLines(page)
  check(
    lines !== null && lines >= 1 && lines <= 2,
    `${at}: Next up's title is 2 lines at most (${lines === null ? 'none' : lines.toString()})`,
  )
  report(at, await measure(page, '#page', true), true)
  await shot(page, `today-${sized}-${name.replace(/[^a-z0-9]+/gi, '-')}`, more !== null)
  await page.close()
}

const browser = await chromium.launch()
try {
  // --- Laptops -------------------------------------------------------------------------------
  await laptopAt(browser, LAPTOP)
  await laptopAt(browser, SMALL_LAPTOP)
  await fitsAt(browser, LAPTOP)
  await fitsAt(browser, SMALL_LAPTOP)
  await tomorrowOpens(browser, LAPTOP, false)
  await arrivesStill(browser, LAPTOP, false, 'no meetings', dayWith([]))
  await arrivesStill(
    browser,
    LAPTOP,
    false,
    'a step put off on the last visit',
    { ...dayWith([]), tasks: [] },
    async (page) => {
      await page
        .locator('[data-tile=next-up]')
        .getByRole('button', { name: /^Not now/ })
        .click()
      await page.waitForTimeout(600)
    },
  )
  await arrivesStill(browser, SMALL_LAPTOP, false, 'a busy day', busyDay())

  // --- A tablet ------------------------------------------------------------------------------
  await fitsAt(browser, TABLET, true)

  // --- A phone -------------------------------------------------------------------------------
  const phone = await browser.newPage({
    ...MELBOURNE,
    viewport: PHONE,
    isMobile: true,
    hasTouch: true,
  })
  await phone.route('**/api/v1/**', answerWith(busyDay()))
  await open(phone)
  check(
    JSON.stringify(await tiles(phone)) === JSON.stringify(PHONE_ORDER),
    `on a phone: the tiles, in order (${(await tiles(phone)).join(', ')})`,
  )
  const placed = await boxes(phone)
  const tasks = placed.tasks
  const waiting = placed.waiting
  check(
    tasks !== undefined &&
      waiting !== undefined &&
      Math.abs(tasks.y - waiting.y) < 1 &&
      waiting.x > tasks.right,
    'on a phone: Tasks and Waiting on you sit side by side under Next up',
  )
  const tabs = await phone.evaluate(() =>
    [...document.querySelectorAll('nav[aria-label=Assistant] a')].map((link) => {
      const rect = link.getBoundingClientRect()
      return {
        words: link.textContent,
        height: rect.height,
        current: link.getAttribute('aria-current'),
      }
    }),
  )
  check(
    JSON.stringify(tabs.map((tab) => tab.words)) ===
      JSON.stringify(['Today', 'Tasks', 'Meetings', 'Call logs', 'Weekly report']) &&
      tabs.every((tab) => tab.height >= TAP - 0.5) &&
      tabs[0]?.current === 'page',
    `on a phone: the five pages as tabs at the top, each ${TAP.toString()}px tall, Today marked (${tabs.map((tab) => `${tab.words ?? ''} ${Math.round(tab.height).toString()}px`).join(', ')})`,
  )
  await nextUpShows(phone, 'on a phone')
  await weekTileShows(phone, 'on a phone')
  report('on a phone, the tiles', await measure(phone, '#page', true), true)
  await shot(phone, 'today-phone')
  await phone.close()

  // Smaller phones, and a long task first in Next up at each phone size.
  for (const size of SMALL_PHONES) await phoneAt(browser, size, busyDay(), 'the busy day')
  for (const size of [PHONE, ...SMALL_PHONES]) {
    await phoneAt(browser, size, longTitleDay(), 'a long task')
  }
  await fitsAt(browser, PHONE, true)
  await tomorrowOpens(browser, PHONE, true)
  await arrivesStill(browser, PHONE, true, 'a busy day', busyDay())

  // What a made-up project adds to Today (PLAN-V35 T1-4): on a laptop, then on a phone.
  const itemsPage = await browser.newPage({ ...MELBOURNE, viewport: LAPTOP })
  await itemsPage.route('**/api/v1/**', answerWith(itemsDay()))
  await open(itemsPage)
  await itemsShow(itemsPage, "at 1440x900, a project's items")
  await nextUpShows(itemsPage, "at 1440x900, a project's items")
  report("at 1440x900, a project's items", await measure(itemsPage, '#page', false), false)
  await shot(itemsPage, 'today-1440x900-items')
  await itemsPage.close()
  await phoneAt(browser, PHONE, itemsDay(), "a project's items", itemsShow)

  // The tile full of other things, and 5 + 5 items: every one is on Today (PLAN-V35 T1-5).
  for (const size of [LAPTOP, SMALL_LAPTOP]) {
    const at = `at ${size.width.toString()}x${size.height.toString()}, 10 items behind a full tile`
    const fullPage = await browser.newPage({ ...MELBOURNE, viewport: size })
    await fullPage.route('**/api/v1/**', answerWith(fullDay()))
    await open(fullPage)
    await everyItemShows(fullPage, at, fullDay())
    report(at, await measure(fullPage, '#page', false), false)
    await shot(fullPage, `today-${size.width.toString()}x${size.height.toString()}-10-items`)
    await fullPage.close()
  }
  await phoneAt(browser, PHONE, fullDay(), '10 items behind a full tile', (page, at) =>
    everyItemShows(page, at, fullDay()),
  )

  // This morning's first calls (PLAN-V35 T5-3): on laptops, then on a phone, then our own rules'.
  await firstCallsLaptopAt(browser, LAPTOP)
  await firstCallsLaptopAt(browser, SMALL_LAPTOP)
  await phoneAt(browser, PHONE, firstCallsDay(), 'first calls', async (page, at) => {
    const order = [...PHONE_ORDER.slice(0, -1), 'first-calls', 'worth']
    check(
      JSON.stringify(await tiles(page)) === JSON.stringify(order),
      `${at}: the tiles, in order (${(await tiles(page)).join(', ')})`,
    )
    await firstCallsShow(page, at)
  })
  for (const size of SMALL_PHONES) await phoneAt(browser, size, firstCallsDay(), 'first calls')
  await prepOpensAt(browser, LAPTOP, false)
  await prepOpensAt(browser, PHONE, true)
  const codePage = await browser.newPage({ ...MELBOURNE, viewport: LAPTOP })
  await codePage.route('**/api/v1/**', answerWith(codeCallsDay()))
  await open(codePage)
  await codeCallsShow(codePage, "at 1440x900, our own rules' calls")
  report("at 1440x900, our own rules' calls", await measure(codePage, '#page', false), false)
  await shot(codePage, 'today-1440x900-first-calls-code')
  await codePage.close()
  await phoneAt(browser, PHONE, codeCallsDay(), "our own rules' calls", codeCallsShow)

  // A task as a sheet, from "Then:".
  const sheetPage = await browser.newPage({
    ...MELBOURNE,
    viewport: PHONE,
    isMobile: true,
    hasTouch: true,
  })
  await sheetPage.route('**/api/v1/**', answerWith(taskDay()))
  await open(sheetPage)
  await sheetPage
    .locator('[data-slot=next-up-then]')
    .getByRole('button', { name: /Email the floor plan/ })
    .click()
  const sheet = sheetPage.locator('[data-slot=bottom-sheet]')
  await sheet.waitFor()
  await sheetPage.waitForTimeout(500)
  const sheetBox = await sheet.boundingBox()
  check(
    sheetBox !== null && Math.abs(sheetBox.y + sheetBox.height - PHONE.height) < 2,
    'on a phone: a task opens as a sheet from the bottom',
  )
  report('on a phone, the sheet', await measure(sheetPage, '[data-slot=bottom-sheet]', true), true)
  await shot(sheetPage, 'today-phone-sheet', false)
  await sheetPage.close()

  // Dark, for the look: the same page, saved only.
  if (SHOTS) {
    for (const [size, name, mobile, day] of [
      [LAPTOP, 'today-1440x900-dark', false, busyDay()],
      [PHONE, 'today-phone-dark', true, busyDay()],
      [LAPTOP, 'today-1440x900-first-calls-dark', false, firstCallsDay()],
      [PHONE, 'today-phone-first-calls-dark', true, firstCallsDay()],
      [LAPTOP, 'today-1440x900-no-meetings-dark', false, dayWith([])],
      [SMALL_LAPTOP, 'today-1280x800-one-meeting-dark', false, fx.bentoDay()],
      [PHONE, 'today-phone-no-meetings-dark', true, dayWith([])],
    ]) {
      const page = await browser.newPage({
        ...MELBOURNE,
        viewport: size,
        colorScheme: 'dark',
        isMobile: mobile,
        hasTouch: mobile,
      })
      await page.addInitScript(() => {
        window.localStorage.setItem('lead-finder-theme', 'dark')
      })
      await page.route('**/api/v1/**', answerWith(day, { me: BOOKS }))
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
