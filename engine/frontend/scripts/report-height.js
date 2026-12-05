/**
 * PLAN-V32 T3-4's browser check: the Research report, read as a brief, asks for little scroll
 * (choice 31), and a phone shows all of it (choice 32).
 *
 *   node scripts/report-height.js                   # from engine/frontend
 *   SHOTS=/some/folder node scripts/report-height.js   # and a screenshot of each page there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here,
 * from the tests' made-up reports in `src/apps/research/test-reports.ts`), opens a report's page
 * in Chromium, and checks:
 *
 * 1. at 1280 by 800, the page is at most 1,400px tall (TBC; the plan expects about 1,180px), for
 *    the fullest report (Northwind in HubSpot: who to call, Growth and In HubSpot) and for the
 *    same company not in HubSpot, with the side panel beside the left column;
 * 2. at 390 by 844 (a phone), nothing scrolls sideways or sticks out of the screen, no text is cut
 *    off, and the side panel sits under the answer row, above the left column;
 * 3. at both widths, the code has the two columns in the order the screen shows them, so Tab and
 *    a screen reader meet them where the eye does (the user check of 5 Dec 2026).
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
const LAPTOP = { width: 1280, height: 800 }
const PHONE = { width: 390, height: 844 }
/** The most the page may be at 1280px wide (choice 31, TBC). */
const MOST = 1400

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
const fx = await server.ssrLoadModule('/src/apps/research/test-reports.ts')

const REPORTS = {
  'in HubSpot': fx.inHubSpot(),
  'not in HubSpot': fx.reportOut(),
}

/** Answers the website's API calls with this report. */
function answerWith(report) {
  return async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    if (path === '/auth/me') return json(fx.SIGN_IN_OFF)
    if (path === `/companies/research/reports/${fx.REPORT_ID}`) return json(report)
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

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true })
}

/** Opens the report's page with this answer, and waits for its brief and its fonts. */
async function open(page, report) {
  await page.route('**/api/v1/**', answerWith(report))
  await page.goto(`${base}research/${fx.REPORT_ID}`)
  await page.getByRole('region', { name: 'The answer' }).waitFor({ timeout: 30_000 })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(700)
}

/** Where the brief's boxes are, and the page's size against the window's. */
function measure(page) {
  return page.evaluate(() => {
    const box = (element) => {
      const rect = element?.getBoundingClientRect()
      return rect
        ? { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right }
        : null
    }
    const side = document.querySelector('[data-slot=report-side]')
    // The other column: after the side panel in the code on a phone, before it on a laptop.
    const left = [...(side?.parentElement?.children ?? [])].find((part) => part !== side) ?? null
    // Anything that sticks out of the window at the right, but a screen reader's own words.
    const out = [...document.querySelectorAll('body *')]
      .filter((element) => {
        const rect = element.getBoundingClientRect()
        if (rect.width === 0 || element.closest('.sr-only')) return false
        return rect.right > window.innerWidth + 0.5
      })
      .map((element) => element.dataset.slot ?? element.tagName.toLowerCase())
    // Text cut off with an ellipsis.
    const cut = [...document.querySelectorAll('.truncate')]
      .filter((element) => element.scrollWidth > element.clientWidth + 1)
      .map((element) => element.textContent)
    return {
      height: document.documentElement.scrollHeight,
      width: document.documentElement.scrollWidth,
      view: window.innerWidth,
      answer: box(document.querySelector('[data-slot=report-answer]')),
      side: box(side),
      left: box(left),
      // Whether the left column comes after the side panel in the code (what Tab follows).
      sideFirst: Boolean(
        side && left && side.compareDocumentPosition(left) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
      out,
      cut,
    }
  })
}

const browser = await chromium.launch()
try {
  for (const [name, report] of Object.entries(REPORTS)) {
    const page = await browser.newPage({ viewport: LAPTOP })
    await open(page, report)
    const fit = await measure(page)
    check(fit.height <= MOST, `${name} at 1280x800: page ${fit.height}px, at most ${MOST}px`)
    check(
      Boolean(fit.side && fit.left && fit.side.left >= fit.left.right),
      `${name} at 1280x800: the side panel is beside the left column`,
    )
    check(!fit.sideFirst, `${name} at 1280x800: the keyboard meets the left column first`)
    check(fit.width <= fit.view, `${name} at 1280x800: nothing scrolls sideways`)
    await shot(page, `report-${name.replaceAll(' ', '-')}-1280`)
    await page.close()
  }

  for (const [name, report] of Object.entries(REPORTS)) {
    const phone = await browser.newPage({ viewport: PHONE, isMobile: true, hasTouch: true })
    await open(phone, report)
    // Both folds open too: the longest the page gets.
    for (const fold of ['How we scored it', 'All sources']) {
      await phone.getByRole('button', { name: fold }).click()
    }
    await phone.waitForTimeout(400)
    const fit = await measure(phone)
    check(
      fit.width <= fit.view && fit.out.length === 0,
      `${name} on a phone: nothing scrolls sideways (page ${fit.width}px, window ${fit.view}px)` +
        (fit.out.length > 0 ? `; sticks out: ${[...new Set(fit.out)].join(', ')}` : ''),
    )
    check(
      fit.cut.length === 0,
      `${name} on a phone: no text cut off` +
        (fit.cut.length > 0 ? `: ${fit.cut.join(' | ')}` : ''),
    )
    check(
      Boolean(
        fit.answer &&
        fit.side &&
        fit.left &&
        fit.side.top >= fit.answer.bottom &&
        fit.left.top >= fit.side.bottom,
      ),
      `${name} on a phone: the side panel is under the answer row, the left column under it`,
    )
    check(fit.sideFirst, `${name} on a phone: the keyboard meets the side panel first`)
    console.log(`      page ${fit.height}px tall on a phone, folds open`)
    await shot(phone, `report-${name.replaceAll(' ', '-')}-phone`)
    await phone.close()
  }
} finally {
  await browser.close()
  await server.close()
}

if (failures.length > 0) {
  console.log(`\n${failures.length.toString()} check(s) failed.`)
  process.exit(1)
}
console.log('\nAll checks passed.')
