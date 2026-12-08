/**
 * The browser check for the Industries card on Start a run (8 Dec 2026): one line, and Change opens
 * the tick list on a spring, like a list opening on an iPhone.
 *
 *   node scripts/start-industries.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/start-industries.js   # and a screenshot of each step there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here, from
 * the tests' run options, `src/apps/lead-finder/start/test-options.ts`, with the ten more
 * industries added), opens /start in Chromium and checks, at 1440 by 900, 1280 by 800 and on a
 * phone (390 by 844):
 *
 * 1. the card is one line: the recommended 5 by name, "Recommended" and Change, and no person named;
 * 2. Change opens the tick list, and the card grows over many frames (a spring, not a jump) to its
 *    content's height; nothing scrolls sideways;
 * 3. Done folds it back, quicker than it opened;
 * 4. with reduced motion, the height changes at once.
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
const SIZES = [
  ['1440', { width: 1440, height: 900 }, false],
  ['1280', { width: 1280, height: 800 }, false],
  ['390', { width: 390, height: 844 }, true],
]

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
  server: { host: '127.0.0.1', port: 5306, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5306/'
const fx = await server.ssrLoadModule('/src/apps/lead-finder/start/test-options.ts')

/** The ten more, as the rules list them (queries.yaml), so the list is its real length. */
const MORE = [
  ['insurance_finance', 'Insurance, super funds and mid-tier finance', ['actuaries', 'underwriters']],
  ['professional_services', 'Professional services and ESG consulting', ['auditors', 'tax advisers']],
  ['ai_data', 'AI and data', ['data scientists', 'data engineers']],
  ['cyber_security', 'Cyber security', ['security analysts', 'security engineers']],
  ['data_centres', 'Data centres', ['data centre engineers', 'electrical engineers']],
  ['fintech_payments', 'Fintech and payments', ['software engineers', 'payments specialists']],
  ['clinical_medtech', 'Clinical research and medtech', ['clinical research associates']],
  ['shared_services', 'Shared services and contact centres', ['customer service consultants']],
  ['major_projects', 'Major projects, like the 2032 Olympic Games', ['project managers']],
  ['mets', 'Mining services and technology (METS)', ['automation engineers']],
].map(([id, label, roles]) => ({ id, label, roles, default: false }))
const RECOMMENDED = fx.INDUSTRIES.map((industry) => ({ ...industry, default: true }))
const OPTIONS = { ...fx.OPTIONS, industries: [...RECOMMENDED, ...MORE] }

const ESTIMATE = {
  valid: true,
  errors: [],
  blocked: null,
  warnings: [],
  slices: 1,
  companies_expected: 10,
  cost_usd_low: '4.40',
  cost_usd_high: '18.60',
  cap_usd: '20.00',
  daily_left_usd: '50.00',
  basis: 'Defaults: no past runs yet',
  over_cap: false,
  target_companies: null,
  target_cost_usd_low: null,
  target_cost_usd_high: null,
  target_note: null,
}

/** Answers the website's API calls: who is signed in, the run options and the estimate. */
async function answer(route) {
  const path = new URL(route.request().url()).pathname.replace(/^\/api\/v1/, '')
  const json = (body, status = 200) => route.fulfill({ status, json: body })
  if (path === '/auth/me') return json({ auth_required: false, user: null, session: null })
  if (path === '/lead-finder/run-options') return json(OPTIONS)
  if (path === '/runs/estimate') return json(ESTIMATE)
  return json(
    { title: 'Not found', status: 404, detail: 'Not in this check.', code: null, request_id: 'IN' },
    404,
  )
}

/** Clicks the card's button by its name and follows the box's height, frame by frame. */
function follow(page, name) {
  return page.evaluate(async (name) => {
    const box = document.querySelector('[data-slot=smooth-height]')
    const button = [...document.querySelectorAll('button')].find(
      (element) => element.textContent.trim() === name,
    )
    if (!box || !button) return null
    const heights = [box.getBoundingClientRect().height]
    const start = performance.now()
    button.click()
    await new Promise((done) => {
      const step = () => {
        heights.push(box.getBoundingClientRect().height)
        if (performance.now() - start < 900) requestAnimationFrame(step)
        else done()
      }
      requestAnimationFrame(step)
    })
    const content = box.firstElementChild?.getBoundingClientRect().height ?? 0
    return { heights, content, sideways: document.documentElement.scrollWidth > window.innerWidth }
  }, name)
}

/** How a height moved: the frames strictly between its start and end, and the frames to settle. */
function moved(trace) {
  const from = trace.heights[0]
  const to = trace.heights.at(-1)
  const low = Math.min(from, to) + 1
  const high = Math.max(from, to) - 1
  const between = trace.heights.filter((height) => height > low && height < high).length
  const settle = trace.heights.findIndex((height) => Math.abs(height - to) <= 0.5)
  return { from, to, between, settle }
}

const browser = await chromium.launch()
try {
  for (const [name, viewport, touch] of SIZES) {
    for (const still of [false, true]) {
      const context = await browser.newContext({
        viewport,
        hasTouch: touch,
        reducedMotion: still ? 'reduce' : 'no-preference',
      })
      const page = await context.newPage()
      await page.route('**/api/v1/**', answer)
      await page.goto(`${base}start`)
      const title = page.locator('[data-slot=card-title]', { hasText: /^Industries$/ })
      await title.waitFor({ timeout: 30_000 })
      const card = title.locator('xpath=ancestor::*[@data-slot="card"][1]')
      // The page eases in.
      await page.waitForTimeout(600)
      const where = still ? `${name}, reduced motion` : name

      if (!still) {
        const line = await card.getByRole('list', { name: 'Picked industries' }).innerText()
        check(
          RECOMMENDED.every((industry) => line.includes(industry.label)),
          `${where}: the one line names the recommended 5`,
        )
        check(
          (await card.getByText('Recommended', { exact: true }).count()) === 1,
          `${where}: it says they are the recommended set`,
        )
        check(!(await card.innerText()).includes('Levi'), `${where}: no person is named`)
        if (SHOTS) {
          mkdirSync(SHOTS, { recursive: true })
          await card.screenshot({ path: join(SHOTS, `industries-${name}-closed.png`) })
        }
      }

      const opening = await follow(page, 'Change')
      check(opening !== null, `${where}: Change and the card's box are there`)
      if (!opening) continue
      const grow = moved(opening)
      check(
        Math.abs(grow.to - opening.content) <= 1,
        `${where}: open, the card fits its tick list (${Math.round(grow.to).toString()}px for ${Math.round(opening.content).toString()}px)`,
      )
      check(grow.to > grow.from + 100, `${where}: the card grew for the tick list`)
      check(!opening.sideways, `${where}: nothing scrolls sideways`)
      if (still) {
        check(grow.between === 0, `${where}: the height changes at once (${grow.between.toString()} frames between)`)
      } else {
        check(grow.between >= 8, `${where}: the card grows over many frames, not in one jump (${grow.between.toString()})`)
      }
      check(
        (await card.getByRole('checkbox').count()) === RECOMMENDED.length + MORE.length,
        `${where}: every industry has a tick`,
      )
      if (SHOTS && !still) {
        await page.waitForTimeout(200)
        await card.screenshot({ path: join(SHOTS, `industries-${name}-open.png`) })
      }

      const closing = await follow(page, 'Done')
      if (!closing) continue
      const shrink = moved(closing)
      check(
        Math.abs(shrink.to - closing.content) <= 1 && shrink.to < shrink.from - 100,
        `${where}: Done folds it back to one line`,
      )
      if (!still) {
        check(
          shrink.settle < grow.settle,
          `${where}: closing is quicker than opening (${shrink.settle.toString()} frames to ${grow.settle.toString()})`,
        )
      }
      await context.close()
    }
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
