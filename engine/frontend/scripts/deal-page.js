/**
 * PLAN-V32 T2-4 and T2-6's browser check: a deal's page that starts with the action.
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
 *    three parts closed and then open.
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
const DEAL = fx.sampleDeal()
const DEAL_ID = DEAL.deal.deal_id

/** Answers the website's API calls: the sample deal, for this deal and the ones around it. */
async function answer(route) {
  const url = new URL(route.request().url())
  const path = url.pathname.replace(/^\/api\/v1/, '')
  const json = (body, status = 200) => route.fulfill({ status, json: body })
  if (path === '/auth/me') return json({ auth_required: false, user: null, session: null })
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
