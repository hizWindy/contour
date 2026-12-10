/**
 * The run page's browser check: design 2C (Al-khair's pick of 9 Dec 2026), after PLAN-V36 T3-4.
 *
 *   node scripts/run-page.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/run-page.js   # and a screenshot of each width and state there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here,
 * from a made-up run in Perth), opens the run's page in Chromium, and checks, for a run that is
 * running and one that has ended, at 1440 by 900, 1280 by 800 and on a phone (390 by 844):
 *
 * 1. the cards in order: the story (How the run went), the good leads, The other N and What
 *    happened (design 2C, Al-khair's pick of 9 Dec 2026). On a laptop, the story across the top,
 *    then the good leads with The other and What happened beside them, and the good leads start
 *    on the first screen; on a phone, one column. A short scroll is fine;
 * 2. the funnel adds up, the story gives the cost, the good leads and "Perth · 4 signs · 3
 *    industries", the good leads are ranked, and What happened holds the run's latest events on a
 *    laptop (the last 5 on a phone);
 * 3. by keyboard alone (at 1440 by 900 and on the phone): Tab to each "Show all", Enter opens
 *    its panel (576px from the right on a laptop, 768px for the companies, a sheet from the bottom
 *    on a phone), Esc closes it and the focus is back on the button;
 * 4. an ended run opens no live stream (T3-1), and once the page has settled nothing is moving;
 * 5. nothing scrolls sideways and nothing is cut off, on the page and in the companies' panel,
 *    where a long name wraps and every column shows, City too (Al-khair's look of 9 Dec 2026);
 * 6. at 1280 by 720 with long names and "Found by" lines, the last events scroll inside their
 *    box, and then a keyboard can reach that list to scroll it;
 * 7. on a laptop, What happened ends level with the good leads (Al-khair's ask of 10 Dec 2026:
 *    it was long and out of proportion), with 3 good leads and with 8, each with its why-now
 *    line, where it shows at least 4 events in its room.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. With SHOTS, it
 * also saves each width and state, and the laptop's ended run in dark. Nothing is sent anywhere:
 * an API call it doesn't know gets a 404 here, and the dev server's own `/api` proxy points at a
 * closed port while it runs. Made-up names only.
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
/** One screen's other laptop, where the boxes are narrowest. */
const SMALL_LAPTOP = { width: 1280, height: 800 }
/** Close to the smallest one screen (1280 by 700), for long events. */
const SHORT_LAPTOP = { width: 1280, height: 720 }
const PHONE = { width: 390, height: 844 }
const RUN_ID = '0f3c9a2e-1111-2222-3333-444444444444'
/** The panels its "Show all" buttons open, in the page's order. */
const PANELS = [
  'Progress',
  'What it looked for',
  'Cost',
  'Companies from this run',
  'What happened',
]
/** The page's cards, in order (design 2C, Al-khair's pick of 9 Dec 2026). */
const cards = (state) => [
  state === 'ended' ? 'How the run went' : 'How the run is going',
  '3 good leads',
  state === 'ended' ? 'The other 57' : 'The other 55',
  'What happened',
]

// Any call that slips past the page's routes fails at once, and never reaches a backend.
process.env.API_PROXY_TARGET = 'http://127.0.0.1:9'

const failures = []
function check(ok, words) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${words}`)
  if (!ok) failures.push(words)
}

const CAPS = {
  run_cap_usd: '30.00',
  max_companies: 60,
  company_cap_usd: '2.50',
  discovery_cap_usd: '8.00',
}

const COUNTS = {
  slices: 4,
  slices_done: 4,
  slices_failed: 0,
  candidates: 75,
  unique: 60,
  chosen: 42,
  researched: 42,
  skipped: 33,
  failed: 0,
  by_result: { pass: 2, director_review: 1, watch: 30, drop: 9 },
  resumes: 0,
  goal: null,
  good: 3,
  by_source: {},
  target: null,
  sweeps: 1,
  sweeps_done: 1,
  topped_up: 0,
  found: 60,
  left_out: 18,
  failed_saved: 0,
}

function run(state) {
  const ended = state === 'ended'
  return {
    id: RUN_ID,
    app: 'lead_finder',
    mode: 'discovery',
    status: ended ? 'done' : 'running',
    params: {
      cities: ['Perth'],
      triggers: ['lease_ending', 'fast_growth', 'new_ceo', 'merger_or_takeover'],
      industries: ['energy_transition', 'defence', 'critical_minerals'],
      since_days: 30,
    },
    caps: CAPS,
    rules_version: 'r1',
    prompt_versions: 'p1',
    cost_usd: '19.450000',
    web_searches: 640,
    claude_requests: 329,
    counts: ended ? COUNTS : { ...COUNTS, researched: 40 },
    stop_reason: null,
    error: null,
    error_id: null,
    schedule_id: null,
    waiting_ahead: null,
    cancel_requested_at: null,
    created_at: '2026-12-08T01:00:00Z',
    started_at: '2026-12-08T01:00:01Z',
    finished_at: ended ? '2026-12-08T01:42:31Z' : null,
    goal_leads: null,
    good_leads: 3,
    leads_by_source: { web: 42, property_daily: 0, arealytics: 0 },
  }
}

const COMPANIES = [
  'Northwind Logistics Sydney office',
  'ABC Logistics',
  'Kent Town Legal',
  'Harbour Foods',
  'Sample Energy',
  'Sample Defence Systems',
  'Sample Minerals',
]

function event(seq, type, data) {
  return { seq, type, created_at: '2026-12-08T01:10:00Z', data }
}

const LOG = [
  event(1, 'run_started', { mode: 'discovery', caps: CAPS, rules_version: 'r1' }),
  event(2, 'company_skipped', { name: 'An unnamed office', reason: 'no usable name' }),
  event(3, 'merged', { candidates: 75, unique: 60 }),
  event(4, 'company_skipped', { name: '18 companies', reason: 'already in HubSpot', count: 18 }),
  event(5, 'problem', { message: 'One search came back empty: Perth, new CEO.' }),
  ...COMPANIES.map((name, index) =>
    event(6 + index, 'company_done', {
      name,
      result: index < 2 ? 'pass' : 'watch',
      score: 80 - index * 5,
      cost_usd: '0.40',
    }),
  ),
]
const FINISHED = event(13, 'run_finished', { status: 'done', cost_usd: '19.45', counts: COUNTS })

/** Long names, as a big client's records have them, each with what found it (PLAN-V34 T2-4). */
const LONG_NAMES = [
  'Northwind Harbour Logistics and Cold Storage Services Pty Ltd',
  'Sample Logistics Pty Ltd as trustee for the Sample Family Trust',
  'Bluegum Sample Engineering, Construction and Facilities Management',
  'Kent Town Legal and Sample Advisory Partners (Western Australia)',
]
const LONG_LOG = [
  ...LOG.slice(0, 5),
  ...LONG_NAMES.flatMap((name, index) => [
    event(6 + index * 2, 'company_started', {
      name,
      found_by: 'Energy transition, Perth, and a new contract in the critical minerals sector',
    }),
    event(7 + index * 2, 'company_done', { name, result: 'watch', score: 60, cost_usd: '0.40' }),
  ]),
]
const LONG_FINISHED = { ...FINISHED, seq: 6 + LONG_NAMES.length * 2 }

function lead(index, company) {
  return {
    id: `1111111${String(index)}-2222-3333-4444-555555555555`,
    company,
    result: index < 2 ? 'pass' : 'watch',
    tier: index < 2 ? 'A' : 'C',
    score: 80 - index * 5,
    city: 'Perth',
    cost_usd: '0.40',
    confidence: 'medium',
    excluded: null,
    has_property: false,
  }
}

/** The companies' panel: the companies above, and a ranked one with a long name and the widest result. */
const LEADS = [
  ...COMPANIES.map((name, index) => lead(index, name)),
  {
    ...lead(COMPANIES.length, LONG_NAMES[0]),
    result: 'director_review',
    tier: 'B',
    score: 68,
  },
]

/** Eight good leads, each with its why-now line, as Al-khair's run of 10 Dec 2026 had. */
const EIGHT = [
  'Northwind Logistics',
  'Sample Energy',
  'Bluegum Sample Engineering',
  'Kent Town Legal',
  'Harbour Foods',
  'Sample Minerals',
  'Sample Defence Systems',
  'ABC Logistics',
].map((name, index) => ({
  ...lead(index, name),
  result: index === 4 ? 'director_review' : 'pass',
  tier: index < 3 ? 'A' : 'B',
  score: 90 - index * 3,
  trigger_label: 'Lease ending',
  trigger_date: '2026-11-20',
  reason: `${name} is hiring 40 people in Perth and its lease ends next year, its annual report says.`,
}))
const EIGHT_COUNTS = {
  ...COUNTS,
  researched: 51,
  chosen: 51,
  left_out: 21,
  by_result: { pass: 7, director_review: 1, watch: 17, drop: 26 },
  good: 8,
}

/**
 * Answers the website's API calls for a run in this state, and counts the live streams asked.
 * `long`: an ended run whose last events have long names and "Found by" lines. `eight`: an ended
 * run with 8 good leads.
 */
function answerFor(state, seen, long = false, eight = false) {
  return async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    if (path === '/auth/me') return json({ auth_required: false, user: null, session: null })
    if (path === `/runs/${RUN_ID}`) {
      if (eight) return json({ ...run(state), counts: EIGHT_COUNTS, good_leads: 8 })
      return json(run(state))
    }
    if (path === `/runs/${RUN_ID}/log`) {
      if (long) return json({ items: [...LONG_LOG, LONG_FINISHED], last_seq: LONG_FINISHED.seq })
      return json({ items: [...LOG, FINISHED], last_seq: FINISHED.seq })
    }
    if (path === `/runs/${RUN_ID}/events`) {
      seen.streams += 1
      // The stream's events once; a reconnect after them gets none, and waits a minute to retry.
      const after = Number(url.searchParams.get('after') ?? '0')
      const sent = LOG.filter((item) => item.seq > after)
      const progress = event(20, 'progress', {
        cost_usd: '19.450000',
        web_searches: 640,
        claude_requests: 329,
        counts: { ...COUNTS, researched: 40 },
      })
      const body = ['retry: 60000', '']
      for (const item of after < progress.seq ? [...sent, progress] : []) {
        body.push(`id: ${String(item.seq)}`, `data: ${JSON.stringify(item)}`, '')
      }
      return route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' },
        body: `${body.join('\n')}\n`,
      })
    }
    if (path === '/lead-finder/leads') {
      const items = eight ? [...EIGHT, ...LEADS.slice(2, 7)] : LEADS
      return json({ total: items.length, items })
    }
    if (path === '/lead-finder/leads/marks') {
      return json({
        total: LEADS.length,
        would_call: 2,
        would_not_call: 1,
        not_marked: LEADS.length - 3,
        no_reason: 1,
        reasons: [],
      })
    }
    if (path === '/searches/totals') {
      return json({
        run_id: RUN_ID,
        requests: 329,
        web_searches: 640,
        cost_usd: '19.45',
        steps: [
          { step: 'discover', requests: 29, web_searches: 40, cost_usd: '1.45' },
          { step: 'search:property', requests: 300, web_searches: 600, cost_usd: '18.00' },
        ],
      })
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
}

const server = await createServer({
  root: ROOT,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 5304, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5304/'

async function open(page, state, long = false) {
  await page.goto(`${base}runs/${RUN_ID}`)
  await page.getByRole('heading', { level: 1, name: 'Run 0f3c9a2e' }).waitFor({ timeout: 30_000 })
  await page
    .getByText(long ? /^Kent Town Legal and Sample/ : /^Sample Minerals: Watch/)
    .first()
    .waitFor()
  if (state === 'running') await page.getByText('Researched 40').first().waitFor()
  // The page's own fade in, then nothing moves.
  await page.waitForTimeout(600)
}

/** Each box: its title, where it is, and its one line. */
function measure(page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth
    const boxes = [...document.querySelectorAll('[data-box]')].map((box) => {
      const rect = box.getBoundingClientRect()
      return {
        title: box.querySelector('h2')?.textContent ?? '',
        top: Math.round(rect.top + window.scrollY),
        bottom: Math.round(rect.bottom + window.scrollY),
        left: Math.round(rect.left),
        width: Math.round(rect.width),
        text: (box.textContent ?? '').replace(/\s+/g, ' '),
      }
    })
    const cut = []
    for (const element of document.querySelectorAll('main *')) {
      // Words only for screen readers (`sr-only`, or `max-sm:sr-only` on a phone) are 1px on purpose.
      const rect = element.getBoundingClientRect()
      if (rect.width <= 1 || rect.height <= 1) continue
      const style = getComputedStyle(element)
      const clips = ['hidden', 'clip'].includes(style.overflowX)
      const name = `${element.tagName.toLowerCase()} "${(element.textContent ?? '').trim().slice(0, 40)}"`
      if (rect.right > width + 1 || rect.left < -1) cut.push(`${name} runs past the edge`)
      else if (clips && element.scrollWidth > element.clientWidth + 1)
        cut.push(`${name} is cut off`)
    }
    const moving = document
      .getAnimations()
      .filter((animation) => animation.playState === 'running').length
    const events = document.querySelector('ol[aria-label="Run events"]')
    return {
      boxes,
      sideways: document.documentElement.scrollWidth > window.innerWidth,
      // The page scrolls when it is taller than the screen.
      scrolls: document.documentElement.scrollHeight > window.innerHeight + 1,
      height: document.documentElement.scrollHeight,
      events: events
        ? {
            inside: events.scrollHeight > events.clientHeight + 1,
            focusable: events.tabIndex === 0,
            // The events whose whole line is inside the box's room.
            inView: [...events.querySelectorAll('li')].filter((item) => {
              const box = events.getBoundingClientRect()
              const rect = item.getBoundingClientRect()
              return rect.height > 0 && rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1
            }).length,
          }
        : null,
      cut,
      moving,
      tally: document.querySelector('[data-slot=run-tally]')?.textContent?.replace(/\s+/g, ' '),
    }
  })
}

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true })
}

/** Tabs from the top of the page to a button, as a keyboard does. */
async function tabTo(page, name) {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
  for (let step = 0; step < 120; step++) {
    await page.keyboard.press('Tab')
    const here = await page.evaluate(() => {
      const element = document.activeElement
      return element ? `${element.textContent ?? ''}`.replace(/\s+/g, ' ').trim() : ''
    })
    if (here === name) return true
  }
  return false
}

/** Opens each box's panel by keyboard, checks where it is, closes it with Esc. */
async function panels(page, at, phone) {
  for (const box of PANELS) {
    const label = box === 'What happened' ? 'Show the full log' : 'Show all'
    const name = `${label}, ${box}`
    const reached = await tabTo(page, name)
    check(reached, `${at}: Tab reaches "${name}"`)
    if (!reached) continue
    await page.keyboard.press('Enter')
    const panel = page.getByRole('dialog', { name: box })
    await panel.waitFor()
    await page.waitForTimeout(450)
    const rect = await panel.boundingBox()
    const view = page.viewportSize()
    if (rect && view) {
      if (phone) {
        check(
          Math.abs(rect.y + rect.height - view.height) < 2 && rect.width >= view.width - 1,
          `${at}: "${box}" opens as a sheet from the bottom`,
        )
      } else {
        const wide = box === 'Companies from this run' ? 768 : 576
        check(
          Math.abs(rect.x + rect.width - view.width) < 2 && Math.abs(rect.width - wide) < 2,
          `${at}: "${box}" opens ${String(wide)}px wide from the right (${String(Math.round(rect.width))}px)`,
        )
      }
    }
    if (box === 'Companies from this run') {
      // The tables fit the panel: a long name wraps, and nothing scrolls sideways or is cut off.
      await panel.getByRole('table', { name: 'Ranked leads' }).waitFor()
      const fits = await panel.evaluate((dialog) => {
        const edge = dialog.getBoundingClientRect().right
        const tables = dialog.querySelectorAll('table').length
        const sideways = [...dialog.querySelectorAll('*')].filter((element) => {
          if (element.getBoundingClientRect().width <= 1) return false
          const style = getComputedStyle(element)
          const scrolls = ['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowX)
          return scrolls && element.scrollWidth > element.clientWidth + 1
        }).length
        const heads = [...dialog.querySelectorAll('th')]
          .filter((head) => head.getBoundingClientRect().width > 1)
          .map((head) => ({
            name: (head.textContent ?? '').trim(),
            cut: head.getBoundingClientRect().right > edge + 1,
          }))
        return { tables, sideways, heads }
      })
      check(
        fits.tables > 0 && fits.sideways === 0,
        `${at}: the companies' tables fit their panel, with no sideways scroll (${String(fits.sideways)})`,
      )
      if (!phone) {
        const city = fits.heads.find((head) => head.name === 'City')
        check(
          city !== undefined && !fits.heads.some((head) => head.cut),
          `${at}: every column shows in full, City too`,
        )
      }
      if (SHOTS) await shot(page, `run-${at}-companies`)
    }
    if (SHOTS && box === 'Progress') await shot(page, `run-${at}-panel`)
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'detached' })
    await page.waitForTimeout(200)
    const back = await page.evaluate(() =>
      `${document.activeElement?.textContent ?? ''}`.replace(/\s+/g, ' ').trim(),
    )
    check(back === name, `${at}: Esc closes "${box}" and the focus is back on its button`)
  }
}

const browser = await chromium.launch()
try {
  for (const [size, phone] of [
    [LAPTOP, false],
    [SMALL_LAPTOP, false],
    [PHONE, true],
  ]) {
    for (const state of ['running', 'ended']) {
      const at = `${phone ? 'phone' : String(size.width)}-${state}`
      const seen = { streams: 0 }
      const page = await browser.newPage(
        phone ? { viewport: size, isMobile: true, hasTouch: true } : { viewport: size },
      )
      await page.route('**/api/v1/**', answerFor(state, seen))
      await open(page, state)
      const fit = await measure(page)
      const want = cards(state)
      check(
        fit.boxes.map((box) => box.title).join(' / ') === want.join(' / '),
        `${at}: the cards in order: ${fit.boxes.map((box) => box.title).join(', ')}`,
      )
      const [story, good, other, happened] = fit.boxes
      if (story && good && other && happened) {
        if (phone) {
          const stacked = fit.boxes.every(
            (box, index) => index === 0 || box.top >= (fit.boxes[index - 1]?.bottom ?? 0) - 1,
          )
          check(stacked, `${at}: one column, in the same order`)
        } else {
          check(
            good.top > story.bottom &&
              good.left === story.left &&
              other.top === good.top &&
              other.left > good.left + good.width &&
              happened.left === other.left &&
              happened.top > other.bottom,
            `${at}: the story, then the good leads with The other and What happened beside them`,
          )
          check(
            good.top < size.height,
            `${at}: the good leads start on the first screen (at ${String(good.top)}px of ${String(size.height)})`,
          )
          check(
            Math.abs(good.bottom - happened.bottom) <= 1,
            `${at}: What happened ends level with the good leads (${String(happened.bottom)}px and ${String(good.bottom)}px)`,
          )
        }
        const tally =
          state === 'running'
            ? 'Found 60 · Left out 18 · Researched 40 · Waiting 2 · Good leads 3'
            : 'Found 60 · Left out 18 · Researched 42 · Good leads 3'
        check(fit.tally === tally, `${at}: the funnel adds up: "${fit.tally ?? ''}"`)
        check(
          story.text.includes('US$19.45 of US$30.00 cap') &&
            story.text.includes('Good leads (Pass or Director review): 3, US$6.48 each') &&
            story.text.includes('Perth · 4 signs · 3 industries'),
          `${at}: the story gives the cost against the cap, the good leads and what it looked for`,
        )
        check(
          good.text.includes('Northwind') && other.text.includes('Watch30'),
          `${at}: the good leads are ranked, and the rest are in their groups`,
        )
        const shown = await page
          .getByRole('list', { name: 'Run events' })
          .getByRole('listitem')
          .count()
        // A phone shows the last 5; a laptop holds every event of this run (up to 30), newest
        // first, and its room decides how many show.
        const all = state === 'ended' ? LOG.length + 1 : LOG.length
        check(
          shown === (phone ? 5 : all),
          `${at}: What happened ${phone ? 'shows the last 5 events' : `holds the run's ${String(all)} events`} (${String(shown)})`,
        )
      }
      if (state === 'ended') {
        check(seen.streams === 0, `${at}: an ended run opens no live stream`)
      } else {
        check(seen.streams > 0, `${at}: a running run opens its live stream`)
      }
      check(fit.moving === 0, `${at}: once settled, nothing is moving (${String(fit.moving)})`)
      check(!fit.sideways, `${at}: nothing scrolls sideways`)
      check(fit.cut.length === 0, `${at}: nothing is cut off ${fit.cut.slice(0, 3).join('; ')}`)
      await shot(page, `run-${at}`)
      if (size !== SMALL_LAPTOP) await panels(page, at, phone)
      await page.close()
    }
  }

  // A short laptop and long events: the page still fits, and the events scroll inside their box.
  {
    const at = '1280x720-long'
    const page = await browser.newPage({ viewport: SHORT_LAPTOP })
    await page.route('**/api/v1/**', answerFor('ended', { streams: 0 }, true))
    await open(page, 'ended', true)
    const fit = await measure(page)
    check(fit.events?.inside === true, `${at}: the last events scroll inside their box`)
    check(fit.events?.focusable === true, `${at}: a keyboard can reach the events to scroll them`)
    check(!fit.sideways, `${at}: nothing scrolls sideways`)
    await shot(page, `run-${at}`)
    await page.close()
  }

  // Eight good leads with their why-now lines: What happened ends level with them, and shows
  // at least 4 events in its room (Al-khair's ask of 10 Dec 2026).
  for (const size of [SMALL_LAPTOP, LAPTOP]) {
    const at = `${String(size.width)}-eight`
    const page = await browser.newPage({ viewport: size })
    await page.route('**/api/v1/**', answerFor('ended', { streams: 0 }, false, true))
    await open(page, 'ended')
    await page.getByRole('heading', { name: '8 good leads' }).waitFor()
    await page.getByText('ABC Logistics').first().waitFor()
    await page.waitForTimeout(300)
    const fit = await measure(page)
    const [, good, other, happened] = fit.boxes
    if (good && other && happened) {
      check(
        other.top === good.top && Math.abs(good.bottom - happened.bottom) <= 1,
        `${at}: What happened ends level with the 8 good leads (${String(happened.bottom)}px and ${String(good.bottom)}px)`,
      )
    } else {
      check(false, `${at}: the cards show`)
    }
    check(
      (fit.events?.inView ?? 0) >= 4,
      `${at}: What happened shows at least 4 events in its room (${String(fit.events?.inView ?? 0)})`,
    )
    check(!fit.sideways, `${at}: nothing scrolls sideways`)
    check(fit.cut.length === 0, `${at}: nothing is cut off ${fit.cut.slice(0, 3).join('; ')}`)
    await shot(page, `run-${at}`)
    await page.close()
  }

  // Dark, for the look: the ended run on a laptop, saved only.
  if (SHOTS) {
    const page = await browser.newPage({ viewport: LAPTOP, colorScheme: 'dark' })
    await page.addInitScript(() => {
      window.localStorage.setItem('lead-finder-theme', 'dark')
    })
    await page.route('**/api/v1/**', answerFor('ended', { streams: 0 }))
    await open(page, 'ended')
    await shot(page, 'run-1440-ended-dark')
    await page.close()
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
