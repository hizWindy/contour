/**
 * PLAN-V31 T4-1's browser check: each report fits a laptop's screen (choice 28).
 *
 *   node scripts/one-screen.js                 # from engine/frontend
 *   SHOTS=/some/folder node scripts/one-screen.js   # and a screenshot of each screen there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here,
 * from the tests' made-up reports, with long names and 8 rows in Do next), opens the BD and Sales
 * pipelines in Chromium, and checks:
 *
 * 1. no vertical scroll at 1280 by 800 and at 1440 by 900, and says which card, if any, scrolls
 *    inside instead;
 * 2. "See all 8" opens the side panel with all 8 rows, and the side chart opens on a click, with
 *    the page still not scrolling;
 * 3. the BD pipeline's past weekly reports (PLAN-V35 T5-2) open as a tab and scroll inside the
 *    card, and one that isn't sent says "Not sent";
 * 4. a phone (390 by 844) scrolls, with the weekly reports as a card that fits its width.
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
const LAPTOPS = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]
const PHONE = { width: 390, height: 844 }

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
  server: { host: '127.0.0.1', port: 5301, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5301/'
const fx = await server.ssrLoadModule('/src/apps/dashboards/fixtures.ts')
const weekly = await server.ssrLoadModule('/src/apps/assistant/weekly/fixtures.ts')

/** Long names, as a big client's records have them. */
const LONG = [
  'Northwind Harbour Logistics and Cold Storage Services Pty Ltd',
  'Sample Logistics Pty Ltd as trustee for the Sample Family Trust',
  'Bluegum Sample Engineering, Construction and Facilities Management',
  'Sample Systems Australia and New Zealand Holdings Pty Limited',
]

function renamed(row, index) {
  const name = LONG[index % LONG.length]
  const id = `9${index.toString()}`
  return {
    ...row,
    key: `${row.kind}:${id}`,
    company: { ...row.company, hubspot_id: id, name },
    deal_id: row.deal_id ? `d-9${index.toString()}` : row.deal_id,
    deal: row.deal ? { ...row.deal, name: `${name} - Level 12 fitout and relocation` } : row.deal,
  }
}

/** 8 rows, the most the server sends, each with a long name. */
function eight(rows) {
  return Array.from({ length: 8 }, (_, index) => renamed(rows[index % rows.length], index))
}

const BD = {
  ...fx.BD,
  do_next: eight(fx.BD.do_next),
  charts: fx.BD.charts.map((chart) =>
    chart.kind === 'bars'
      ? {
          ...chart,
          bars: [
            ...chart.bars,
            { ...chart.bars[1], key: '7003', label: 'Alexandra Sample-Worthington', you: false },
            { ...chart.bars[1], key: '7004', label: 'Jo Sample', you: false },
          ],
        }
      : chart,
  ),
}
const SALES = { ...fx.SALES, do_next: eight(fx.SALES.do_next) }
const REPORTS = { bd: BD, sales: SALES, overview: fx.OVERVIEW }
const LIST = fx.listOf([fx.OVERVIEW_MODULE, fx.BD_MODULE, fx.SALES_MODULE])

/** Everyone's past weekly reports (PLAN-V35 T5-2): four weeks, five people each, long names. */
const PEOPLE = [
  'Jo Sample',
  'Pat Sample',
  'Alexandra Sample-Worthington',
  'Sam Sample',
  'Al Sample',
]
const TEAM_WEEKS = weekly.teamWeeks({
  weeks: ['2026-12-07', '2026-11-30', '2026-11-23', '2026-11-16'].map((week_start) =>
    weekly.teamWeek({
      week_start,
      reports: PEOPLE.map((person, index) =>
        weekly.teamReport({ id: `${week_start}-${index.toString()}`, person, sent: index !== 1 }),
      ),
    }),
  ),
  total: 9,
})

/** Answers the website's API calls from the samples above. */
async function answer(route) {
  const url = new URL(route.request().url())
  const path = url.pathname.replace(/^\/api\/v1/, '')
  const json = (body, status = 200) => route.fulfill({ status, json: body })
  if (path === '/auth/me') return json({ auth_required: false, user: null, session: null })
  if (path === '/dashboards') return json(LIST)
  if (path === '/dashboards/bd/weekly-reports') return json(TEAM_WEEKS)
  const report = /^\/dashboards\/([a-z_]+)$/.exec(path)?.[1]
  if (report && report in REPORTS) return json(REPORTS[report])
  return json(
    { title: 'Not found', status: 404, detail: 'Not in this check.', code: null, request_id: 'T4' },
    404,
  )
}

/** The page's height against the window's, and any card that scrolls inside. */
function measure(page) {
  return page.evaluate(() => {
    const inside = [
      ...document.querySelectorAll('[data-slot=tabs-content], [data-slot=do-next] ul'),
    ].filter((box) => box.scrollHeight > box.clientHeight + 1)
    return {
      height: document.documentElement.scrollHeight,
      view: window.innerHeight,
      inside: inside.map((box) => box.closest('[data-slot]')?.dataset.slot ?? box.tagName),
    }
  })
}

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

/** Opens a report and waits for its answer, and for the bars to have grown. */
async function open(page, key) {
  await page.goto(`${base}reporting/${key}`)
  await page.getByRole('region', { name: REPORTS[key].question }).waitFor({ timeout: 30_000 })
  await page.waitForTimeout(700)
}

const browser = await chromium.launch()
try {
  for (const size of LAPTOPS) {
    const page = await browser.newPage({ viewport: size })
    await page.route('**/api/v1/**', answer)
    const at = `${size.width.toString()}x${size.height.toString()}`
    for (const key of ['bd', 'sales']) {
      await open(page, key)
      const fit = await measure(page)
      check(fit.height <= fit.view, `${key} at ${at}: page ${fit.height}px, window ${fit.view}px`)
      if (fit.inside.length > 0) console.log(`      scrolls inside: ${fit.inside.join(', ')}`)
      await shot(page, `${key}-${at}`)

      // "See all 8" opens every row in the side panel.
      await page.getByRole('button', { name: 'See all 8' }).click()
      const panel = page.getByRole('dialog', { name: /^Do next/ })
      await panel.waitFor()
      const rows = await panel.locator('[data-item]').count()
      check(rows === 8, `${key} at ${at}: See all 8 opens the side panel, ${rows} rows`)
      // The panel slides in over 250ms.
      await page.waitForTimeout(400)
      await shot(page, `${key}-${at}-see-all`)
      await page.keyboard.press('Escape')
      await panel.waitFor({ state: 'hidden' })

      // The side chart opens on a click, and the page still fits.
      const side = REPORTS[key].charts[1]
      await page.getByRole('tab', { name: side.title }).click()
      await page.getByRole('group', { name: side.title }).waitFor()
      await page.waitForTimeout(500)
      const after = await measure(page)
      check(
        after.height <= after.view,
        `${key} at ${at}: side chart open on a click, page ${after.height}px`,
      )
      if (after.inside.length > 0) console.log(`      scrolls inside: ${after.inside.join(', ')}`)
      await shot(page, `${key}-${at}-side`)

      // The BD pipeline's past weekly reports open as a tab, and scroll inside the card.
      if (key === 'bd') {
        await page.getByRole('tab', { name: 'Weekly reports' }).click()
        const weeks = page.getByRole('group', { name: 'Weekly reports' })
        await weeks.getByRole('heading', { name: '7 Dec to 13 Dec' }).waitFor()
        await weeks
          .getByRole('button', { name: /^Jo Sample/ })
          .first()
          .click()
        await weeks.getByText('What went well this week?').first().waitFor()
        await page.waitForTimeout(300)
        const open = await measure(page)
        check(
          open.height <= open.view,
          `bd at ${at}: weekly reports open in a tab, page ${open.height}px`,
        )
        check(
          open.inside.includes('tabs-content'),
          `bd at ${at}: the weekly reports scroll inside the card`,
        )
        const notSent = await weeks.locator('[data-sent=false]').first().innerText()
        check(/Not sent/.test(notSent), `bd at ${at}: a report that isn't sent says "Not sent"`)
        await shot(page, `bd-${at}-weekly-reports`)
      }
    }
    await page.close()
  }

  // A phone keeps the page that scrolls.
  const phone = await browser.newPage({ viewport: PHONE, isMobile: true, hasTouch: true })
  await phone.route('**/api/v1/**', answer)
  await open(phone, 'bd')
  const tall = await measure(phone)
  await phone.evaluate(() => {
    window.scrollTo(0, 600)
  })
  const moved = await phone.evaluate(() => window.scrollY)
  check(tall.height > tall.view && moved > 0, `bd on a phone scrolls: page ${tall.height}px`)
  // On a phone the past weekly reports are a card of their own, and nothing is wider than the page.
  const card = phone.getByRole('region', { name: 'Weekly reports' })
  await card.getByRole('heading', { name: '7 Dec to 13 Dec' }).waitFor()
  await card.scrollIntoViewIfNeeded()
  const wide = await phone.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  )
  check(!wide, 'bd on a phone: the weekly reports card fits the width')
  await shot(phone, 'bd-phone-weekly-reports')
  await shot(phone, 'bd-phone')
  await phone.close()
} finally {
  await browser.close()
  await server.close()
}

if (failures.length > 0) {
  console.log(`\n${failures.length.toString()} check(s) failed.`)
  process.exit(1)
}
console.log('\nAll checks passed.')
