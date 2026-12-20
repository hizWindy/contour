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
 *    the bento's shape without them is checked there.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. With SHOTS, it
 * also saves each width in light, and in dark. Nothing is sent anywhere: an API call it doesn't
 * know gets a 404 here, and the dev server's own `/api` proxy points at a closed port while it
 * runs. Made-up names only.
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
/** Smaller phones: an iPhone SE's window, and a small Android's. */
const SMALL_PHONES = [
  { width: 375, height: 667 },
  { width: 360, height: 740 },
]
/** The side panel's width from a tablet up (DESIGN.md "List and detail"). */
const PANEL_WIDTH = 576
/** A fingertip's room, each way (DESIGN.md "Touch"). */
const TAP = 44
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

function answerWith(day) {
  return async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    if (path === '/auth/me') return json(ME)
    if (path === '/companies/call-notes/options') return json(OPTIONS)
    if (path === '/companies/assistant/today') return json(day)
    if (path === '/companies/accounts/picks') return json(accounts.picksPage())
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

async function open(page) {
  // The tests' day and time, so Next up, the now line and the due lines read as the tests have them.
  await page.clock.setFixedTime(NOW)
  await page.goto(`${base}assistant`)
  // The splash plays as the website opens (`src/pwa/splash/`), then lifts away: the checks and
  // the shots see the page, not the splash.
  await page.locator('#splash').waitFor({ state: 'detached', timeout: 15_000 })
  await page.locator('[data-tile=next-up]').waitFor({ timeout: 30_000 })
  await page.locator('[data-tile=worth] article').first().waitFor({ timeout: 30_000 })
  // Log a call comes with the call notes' switches; then the tiles fade in.
  await page.locator('[data-next-up-main]').waitFor({ timeout: 30_000 })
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
 * shot stretches the window, and a panel fixed to it with it).
 */
async function shot(page, name, whole = true) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: whole })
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
      await page.route('**/api/v1/**', answerWith(day))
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
