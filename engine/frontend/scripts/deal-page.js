/**
 * PLAN-V32 T2-4 and T2-6's browser check: a deal's page that starts with the action. PLAN-V40
 * Part 3 adds the verdict block, the gaps, Ask {owner} and the Deals list's scores and orders.
 *
 *   node scripts/deal-page.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/deal-page.js   # and a screenshot of each width there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here,
 * from the tests' sample deal and its review, `src/apps/deals/fixtures.ts`), opens the deal's page
 * in Chromium, and checks:
 *
 * 1. at 1280 by 800, the page is at most 1,300px tall (T2-4, TBC at the look), the header's facts
 *    fit one line, "Do this week"'s halves sit side by side, and so do the left column and the
 *    side panel;
 * 2. at 1440 by 900, the same, side by side;
 * 3. on a phone (390 by 844, T2-6): the halves and the columns stack in the same order, the side
 *    panel after the left column; nothing scrolls sideways and nothing is cut off, with the bottom's
 *    three parts closed and then open;
 * 4. at each size (PLAN-V40 T3-1 to T3-3): the verdict's row has the rating word and both scores;
 *    the gaps' one line has "Send to Priya", whose dialog shows the task's body and fits the
 *    window (nothing is sent); and "Ask Priya" sits in the left column;
 * 5. the Deals list (T3-4), at 1440 by 900 (a table) and on a phone (cards): both scores on every
 *    row, the Order menu's four orders, "Lowest admin first" and "Lowest engagement first" each
 *    reorder the rows and stay in the address, and nothing scrolls sideways.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. With SHOTS, it
 * also saves each width in light and dark. Nothing is sent anywhere: an API call it doesn't know
 * gets a 404 here, and the dev server's own `/api` proxy points at a closed port while it runs.
 * Made-up names only.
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
/** The page's most height at 1280px wide (T2-4, TBC at the look). */
const MOST_HEIGHT = 1300
const LAPTOPS = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]
const PHONE = { width: 390, height: 844 }
const NAME = 'Northwind Logistics Sydney office'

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
  server: { host: '127.0.0.1', port: 5302, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5302/'
const fx = await server.ssrLoadModule('/src/apps/deals/fixtures.ts')
const { makeWrite } = await server.ssrLoadModule('/src/components/hubspot/test-write.ts')
const DEAL = fx.sampleDeal()
const DEAL_ID = DEAL.deal.deal_id
/** The Deals list's rows (T3-4): newest first, Admin 50, 30 and 90, Engagement 10, not known and 60. */
const ROWS = [fx.RED, fx.AMBER, fx.GREEN]

/** The lowest score first, one not known last (the backend's `sort=admin` and `engagement`). */
function byScore(name) {
  return (a, b) => {
    const one = a.scores?.[name].value ?? null
    const two = b.scores?.[name].value ?? null
    if (one === two) return 0
    if (one === null) return 1
    if (two === null) return -1
    return one - two
  }
}

/** One page of the list, in the order asked for. */
function listPage(search) {
  const sort = search.get('sort')
  const items = sort === 'admin' || sort === 'engagement' ? ROWS.toSorted(byScore(sort)) : ROWS
  const count = (rating) => ROWS.filter((row) => row.rating === rating).length
  return {
    owner: search.get('owner') ?? 'me',
    owner_name: null,
    sentence: null,
    items,
    total: items.length,
    counts: { red: count('red'), amber: count('amber'), green: count('green') },
    groups: fx.groupsOf(ROWS),
    limit: 50,
    offset: 0,
    checked_on: fx.CHECKED_ON,
  }
}

/** Send to {owner}'s check (T3-2): the task in words and its write, previewed. Never sent. */
function gapsPreview() {
  const { gaps } = DEAL
  const base = makeWrite()
  return {
    gaps: gaps.items,
    task: gaps.task,
    write: makeWrite({
      app: 'companies',
      subject: 'task:1',
      plan: {
        ...base.plan,
        kind: 'task',
        action: 'create',
        company_id: DEAL.deal.company_key,
        company_name: DEAL.deal.company_name,
        deal_id: DEAL_ID,
        fields: [],
        tasks: [`To-do: ${gaps.task.subject}, due 2 Dec 2026, for ${gaps.task.owner}`],
        warnings: [],
      },
    }),
  }
}

/** Answers the website's API calls: the sample deal, for this deal and the ones around it. */
async function answer(route) {
  const url = new URL(route.request().url())
  const path = url.pathname.replace(/^\/api\/v1/, '')
  const json = (body, status = 200) => route.fulfill({ status, json: body })
  const method = route.request().method()
  if (path === '/auth/me') return json({ auth_required: false, user: null, session: null })
  if (path === '/companies/deals/owners') return json(fx.OWNERS)
  if (path === '/companies/deals' && method === 'GET') return json(listPage(url.searchParams))
  if (path === `/companies/deals/${DEAL_ID}/gaps/preview` && method === 'POST') {
    return json(gapsPreview())
  }
  if (/^\/companies\/deals\/[^/]+$/.test(path)) return json(DEAL)
  return json(
    { title: 'Not found', status: 404, detail: 'Not in this check.', code: null, request_id: 'T2' },
    404,
  )
}

async function open(page) {
  await page.goto(`${base}deals/${DEAL_ID}?owner=me`)
  await page.getByRole('heading', { level: 1, name: NAME }).waitFor({ timeout: 30_000 })
  await page.getByRole('region', { name: 'Verdict' }).waitFor()
  // Fades in.
  await page.waitForTimeout(500)
}

/** Where each part is, and what scrolls or is cut off. */
function measure(page) {
  return page.evaluate(() => {
    const box = (selector) => {
      const element = document.querySelector(selector)
      if (!element) return null
      const rect = element.getBoundingClientRect()
      return {
        top: rect.top + window.scrollY,
        bottom: rect.bottom + window.scrollY,
        left: rect.left,
      }
    }
    const line = document.querySelector('[data-slot=deal-line]')
    const lineHeight = line ? Number.parseFloat(getComputedStyle(line).lineHeight) : 0
    // A part past the window's right edge, or text cut off inside its box. Screen-reader-only
    // text is 1px wide on purpose.
    const width = document.documentElement.clientWidth
    const cut = []
    for (const element of document.querySelectorAll('[data-slot=deal-page] *')) {
      if (element.closest('.sr-only')) continue
      const rect = element.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue
      const style = getComputedStyle(element)
      const clips = ['hidden', 'clip'].includes(style.overflowX)
      const name = `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''} "${(element.textContent ?? '').trim().slice(0, 40)}"`
      if (rect.right > width + 1 || rect.left < -1) cut.push(`${name} runs past the edge`)
      else if (clips && element.scrollWidth > element.clientWidth + 1)
        cut.push(`${name} is cut off`)
    }
    return {
      height: document.documentElement.scrollHeight,
      sideways: document.documentElement.scrollWidth > window.innerWidth,
      lineRows:
        line && lineHeight > 0 ? Math.round(line.getBoundingClientRect().height / lineHeight) : 0,
      verdict: box('[data-slot=deal-verdict]'),
      week: box('[data-slot=deal-week]'),
      gaps: box('[data-slot=deal-gaps]'),
      action: box('[data-half=action]'),
      since: box('[data-half=since]'),
      left: box('[data-slot=deal-left]'),
      side: box('aside[aria-label="About the deal"]'),
      bottom: box('[data-slot=deal-bottom]'),
      cut,
    }
  })
}

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true })
}

/**
 * The verdict's row, the gaps with Send to Priya, and Ask Priya (PLAN-V40 T3-1 to T3-3). The
 * dialog is opened, checked and closed with Escape: nothing is sent.
 */
async function partThree(page, at) {
  const verdict = page.getByRole('region', { name: 'Verdict' })
  const row = verdict.locator('[data-slot=verdict-row]')
  const words = (await row.textContent()) ?? ''
  check(
    words.includes('Off track') && words.includes('Admin 70') && words.includes('Engagement 35'),
    `${at}: the verdict's row has the rating word and both scores`,
  )
  const gaps = page.locator('[data-slot=deal-gaps]')
  const line = (await gaps.getByRole('heading', { level: 2 }).textContent()) ?? ''
  check(line.startsWith('HubSpot needs 4 fixes'), `${at}: the gaps' one line, "${line}"`)
  const send = gaps.getByRole('button', { name: 'Send to Priya' })
  check(await send.isVisible(), `${at}: "Send to Priya" on the gaps' line`)
  await send.click()
  const dialog = page.getByRole('alertdialog')
  const body = dialog.locator('[data-slot=gaps-task-body]')
  await body.waitFor({ timeout: 10_000 })
  const box = await dialog.boundingBox()
  const width = page.viewportSize()?.width ?? 0
  check(
    (await body.isVisible()) &&
      (await dialog.getByRole('button', { name: 'Send to Priya' }).isEnabled()),
    `${at}: Send to Priya's dialog shows the task's body, ready to send`,
  )
  check(
    box !== null && box.x >= 0 && box.x + box.width <= width + 1,
    `${at}: Send to Priya's dialog fits the window`,
  )
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  const ask = page.locator('[data-slot=deal-left]').getByRole('region', { name: 'Ask Priya' })
  check(await ask.isVisible(), `${at}: "Ask Priya" in the left column`)
}

/** Both scores on every row, the Order menu, and what scrolls (T3-4). */
async function theList(page, at) {
  // Each row's first link is the deal's name.
  const names = () =>
    page
      .getByRole('list', { name: 'Deals' })
      .locator('li[data-row-id]')
      .evaluateAll((rows) => rows.map((row) => row.querySelector('a')?.textContent ?? ''))
  await page.goto(`${base}deals?owner=me`)
  await page.getByRole('list', { name: 'Deals' }).waitFor({ timeout: 30_000 })
  const scores = await page.locator('[data-slot=row-scores]').allTextContents()
  check(
    scores.length === 3 &&
      scores.every((one) => /^Admin \d+ · Engagement (\d+|not known)$/.test(one)),
    `${at}: both scores on every row (${scores.join('; ')})`,
  )
  const order = page.getByRole('combobox', { name: 'Order' })
  await order.click()
  const options = await page.getByRole('option').allTextContents()
  check(
    options.join(', ') === 'Newest first, By rating, Lowest admin first, Lowest engagement first',
    `${at}: the Order menu's orders (${options.join(', ')})`,
  )
  await page.getByRole('option', { name: 'Lowest admin first' }).click()
  await page.waitForURL(/sort=admin/)
  await page.waitForTimeout(400)
  const admin = await names()
  check(
    admin.join(', ') === 'Sample Logistics new office, Northwind fitout, Sample Foods refit',
    `${at}: Lowest admin first (${admin.join(', ')})`,
  )
  await order.click()
  await page.getByRole('option', { name: 'Lowest engagement first' }).click()
  await page.waitForURL(/sort=engagement/)
  await page.waitForTimeout(400)
  const engagement = await names()
  check(
    engagement.join(', ') === 'Northwind fitout, Sample Foods refit, Sample Logistics new office',
    `${at}: Lowest engagement first (${engagement.join(', ')})`,
  )
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  )
  check(!sideways, `${at}: the list doesn't scroll sideways`)
}

/** Opens each of the bottom's closed parts. */
async function openBottom(page) {
  for (const name of ['Suggested email', /^All checks/, /^All HubSpot fields/]) {
    await page.getByRole('button', { name }).click()
  }
  await page.waitForTimeout(400)
}

const browser = await chromium.launch()
try {
  for (const size of LAPTOPS) {
    const page = await browser.newPage({ viewport: size })
    await page.route('**/api/v1/**', answer)
    await open(page)
    const at = `${size.width.toString()}x${size.height.toString()}`
    const fit = await measure(page)
    if (size.width === 1280) {
      check(
        fit.height <= MOST_HEIGHT,
        `at ${at}: the page is ${fit.height.toString()}px tall, at most ${MOST_HEIGHT.toString()}px`,
      )
    } else {
      console.log(`      at ${at}: the page is ${fit.height.toString()}px tall`)
    }
    check(fit.lineRows === 1, `at ${at}: the header's facts fit ${fit.lineRows.toString()} line`)
    check(
      fit.verdict && fit.week && fit.week.top >= fit.verdict.bottom - 1,
      `at ${at}: the verdict above "Do this week"`,
    )
    check(
      fit.gaps &&
        fit.left &&
        fit.gaps.top >= fit.week.bottom - 1 &&
        Math.abs(fit.gaps.top - fit.left.top) < 2,
      `at ${at}: the gaps' line under "Do this week", at the head of the left column`,
    )
    check(
      fit.action && fit.since && Math.abs(fit.action.top - fit.since.top) < 2,
      `at ${at}: "Do this week" and "Since your last contact" side by side`,
    )
    check(
      fit.left && fit.side && Math.abs(fit.left.top - fit.side.top) < 2,
      `at ${at}: the left column and the side panel side by side`,
    )
    check(!fit.sideways, `at ${at}: nothing scrolls sideways`)
    check(fit.cut.length === 0, `at ${at}: nothing is cut off ${fit.cut.slice(0, 3).join('; ')}`)
    await shot(page, `deal-${at}`)
    await partThree(page, `at ${at}`)
    if (size.width === 1440) await theList(page, `the list at ${at}`)
    await page.close()
  }

  const phone = await browser.newPage({ viewport: PHONE, isMobile: true, hasTouch: true })
  await phone.route('**/api/v1/**', answer)
  await open(phone)
  const tall = await measure(phone)
  check(
    tall.verdict && tall.week && tall.week.top >= tall.verdict.bottom - 1,
    'on a phone: the verdict above "Do this week"',
  )
  check(
    tall.action && tall.since && tall.since.top >= tall.action.bottom - 1,
    'on a phone: "Since your last contact" under "Do this week"\'s action',
  )
  check(
    tall.week && tall.left && tall.left.top >= tall.week.bottom - 1,
    'on a phone: the left column after "Do this week"',
  )
  check(
    tall.left && tall.side && tall.side.top >= tall.left.bottom - 1,
    'on a phone: the side panel after the left column',
  )
  check(
    tall.side && tall.bottom && tall.bottom.top >= tall.side.bottom - 1,
    "on a phone: the bottom's parts after the side panel",
  )
  check(!tall.sideways, 'on a phone: nothing scrolls sideways')
  check(tall.cut.length === 0, `on a phone: nothing is cut off ${tall.cut.slice(0, 3).join('; ')}`)
  await shot(phone, 'deal-phone')
  await openBottom(phone)
  const opened = await measure(phone)
  check(!opened.sideways, "on a phone, the bottom's parts open: nothing scrolls sideways")
  check(
    opened.cut.length === 0,
    `on a phone, the bottom's parts open: nothing is cut off ${opened.cut.slice(0, 3).join('; ')}`,
  )
  await shot(phone, 'deal-phone-open')
  await partThree(phone, 'on a phone')
  await theList(phone, 'the list on a phone')
  await phone.close()

  // Dark, for the look: the same page, saved only.
  if (SHOTS) {
    for (const [size, name] of [
      [LAPTOPS[0], 'deal-1280x800-dark'],
      [PHONE, 'deal-phone-dark'],
    ]) {
      const page = await browser.newPage({ viewport: size, colorScheme: 'dark' })
      await page.addInitScript(() => {
        window.localStorage.setItem('lead-finder-theme', 'dark')
      })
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
