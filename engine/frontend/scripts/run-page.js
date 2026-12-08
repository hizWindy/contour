/**
 * PLAN-V36 T3-4's browser check: the run page's bento, short first.
 *
 *   node scripts/run-page.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/run-page.js   # and a screenshot of each width and state there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here,
 * from a made-up run in Perth), opens the run's page in Chromium, and checks, for a run that is
 * running and one that has ended, at 1440 by 900 and on a phone (390 by 844):
 *
 * 1. the five boxes in order: Progress, Companies from this run, Cost, What it looked for, What
 *    happened. On a laptop, two to a row and What happened across both; on a phone, one column;
 * 2. each box's one line: the line that adds up, the results, the good leads, "Perth · 4 signs ·
 *    3 industries", and the last 5 events;
 * 3. by keyboard alone: Tab to each box's "Show all", Enter opens its panel (576px from the right
 *    on a laptop, 768px for the companies, a sheet from the bottom on a phone), Esc closes it and
 *    the focus is back on the button;
 * 4. an ended run opens no live stream (T3-1), and once the page has settled nothing is moving;
 * 5. nothing scrolls sideways and nothing is cut off.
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
const PHONE = { width: 390, height: 844 }
const RUN_ID = '0f3c9a2e-1111-2222-3333-444444444444'
const BOXES = ['Progress', 'Companies from this run', 'Cost', 'What it looked for', 'What happened']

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

/** Answers the website's API calls for a run in this state, and counts the live streams asked. */
function answerFor(state, seen) {
  return async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    if (path === '/auth/me') return json({ auth_required: false, user: null, session: null })
    if (path === `/runs/${RUN_ID}`) return json(run(state))
    if (path === `/runs/${RUN_ID}/log`) {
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
      return json({ total: COMPANIES.length, items: COMPANIES.map((name, i) => lead(i, name)) })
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

async function open(page, state) {
  await page.goto(`${base}runs/${RUN_ID}`)
  await page.getByRole('heading', { level: 1, name: 'Run 0f3c9a2e' }).waitFor({ timeout: 30_000 })
  await page.getByText(/^Sample Minerals: Watch/).waitFor()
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
    return {
      boxes,
      sideways: document.documentElement.scrollWidth > window.innerWidth,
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
  for (const box of BOXES) {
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
    [PHONE, true],
  ]) {
    for (const state of ['running', 'ended']) {
      const at = `${phone ? 'phone' : '1440'}-${state}`
      const seen = { streams: 0 }
      const page = await browser.newPage(
        phone ? { viewport: size, isMobile: true, hasTouch: true } : { viewport: size },
      )
      await page.route('**/api/v1/**', answerFor(state, seen))
      await open(page, state)
      const fit = await measure(page)
      check(
        fit.boxes.map((box) => box.title).join(' / ') === BOXES.join(' / '),
        `${at}: the boxes in order: ${fit.boxes.map((box) => box.title).join(', ')}`,
      )
      const [progress, companies, cost, looked, happened] = fit.boxes
      if (progress && companies && cost && looked && happened) {
        if (phone) {
          const stacked = fit.boxes.every(
            (box, index) => index === 0 || box.top >= (fit.boxes[index - 1]?.bottom ?? 0) - 1,
          )
          check(stacked, `${at}: one column, in the same order`)
        } else {
          check(
            progress.top === companies.top && cost.top === looked.top,
            `${at}: two boxes to a row`,
          )
          check(
            happened.width > progress.width * 1.8,
            `${at}: What happened runs across both columns`,
          )
        }
        const tally =
          state === 'running'
            ? 'Found 60 · Left out 18 · Researched 40 · Waiting 2 · Good leads 3'
            : 'Found 60 · Left out 18 · Researched 42 · Good leads 3'
        check(fit.tally === tally, `${at}: Progress says "${fit.tally ?? ''}"`)
        check(
          companies.text.includes('Pass2') && companies.text.includes('Not now9'),
          `${at}: Companies gives the results in one line`,
        )
        check(
          cost.text.includes('US$19.45 of US$30.00 cap') &&
            cost.text.includes('Good leads (Pass or Director review): 3, US$6.48 each'),
          `${at}: Cost gives the spend against the cap, and the good leads`,
        )
        check(
          looked.text.includes('Perth · 4 signs · 3 industries'),
          `${at}: What it looked for says "Perth · 4 signs · 3 industries"`,
        )
        const shown = await page
          .getByRole('list', { name: 'Run events' })
          .getByRole('listitem')
          .count()
        check(shown === 5, `${at}: What happened shows the last 5 events (${String(shown)})`)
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
      await panels(page, at, phone)
      await page.close()
    }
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
